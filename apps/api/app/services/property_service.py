"""Business logic for T-18 Owner property APIs, visibility enforcement, and public projections."""

from __future__ import annotations

import math
import re
import secrets
from datetime import UTC, datetime
from typing import cast
from uuid import UUID

from fastapi import status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.permissions import is_owner_approved
from app.db.models import (
    Property,
    PropertyImage,
    PropertyLocation,
    RoomConfiguration,
    User,
)
from app.db.repositories import host_application_repo, property_repo
from app.schemas.property import (
    FoodPolicy,
    GenderPolicy,
    OwnerPropertyDetailResponse,
    OwnerPropertyLocationResponse,
    PropertyAmenitiesRequest,
    PropertyBasicStepRequest,
    PropertyCreateRequest,
    PropertyHouseRulesRequest,
    PropertyImageResponse,
    PropertyLocationRequest,
    PropertyStatus,
    PropertyStepUpdateRequest,
    PropertyVerificationStatus,
    PublicPropertyDetailResponse,
    RoomConfigurationCreateRequest,
    RoomConfigurationResponse,
    RoomConfigurationUpdateRequest,
    SharingType,
    SmokingPolicy,
    VisitorPolicy,
)

_EDITABLE_STATUSES = frozenset({"draft", "changes_requested", "rejected"})
_SLUG_RE = re.compile(r"[^a-z0-9]+")
_MAX_SLUG_ATTEMPTS = 6


def _slugify_name(name: str) -> str:
    slug = _SLUG_RE.sub("-", name.lower()).strip("-")
    if not slug:
        slug = "property"
    return slug[:80].strip("-") or "property"


def _is_slug_unique_violation(exc: IntegrityError) -> bool:
    orig = getattr(exc, "orig", None)
    sqlstate = getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None)
    if sqlstate != "23505":
        return False
    driver_error = getattr(orig, "__cause__", None)
    constraint = getattr(driver_error, "constraint_name", None) or getattr(
        orig, "constraint_name", None
    )
    return bool(constraint == "uq_properties_slug")


def _resolve_public_coordinates(payload: PropertyLocationRequest) -> tuple[float, float]:
    if payload.show_exact_location:
        return payload.latitude, payload.longitude

    if payload.public_latitude is not None and payload.public_longitude is not None:
        # Angular distance handles the poles and the antimeridian.
        dlat = math.radians(payload.public_latitude - payload.latitude)
        dlon = math.radians(payload.public_longitude - payload.longitude)
        hav = math.sin(dlat / 2) ** 2 + math.cos(math.radians(payload.latitude)) * (
            math.cos(math.radians(payload.public_latitude)) * math.sin(dlon / 2) ** 2
        )
        if hav >= math.sin(math.radians(0.001) / 2) ** 2:
            return payload.public_latitude, payload.public_longitude

    lat = round(payload.latitude, 2)
    if abs(lat - payload.latitude) < 0.001:
        lat += -0.01 if lat > 0 else 0.01
    return lat, round(payload.longitude, 2)


def _to_room_response(room: RoomConfiguration) -> RoomConfigurationResponse:
    return RoomConfigurationResponse(
        id=room.id,
        property_id=room.property_id,
        sharing_type=cast(SharingType, room.sharing_type),
        description=room.description,
        monthly_rent=room.monthly_rent,
        security_deposit=room.security_deposit,
        additional_charges=room.additional_charges,
        total_beds=room.total_beds,
        available_beds=room.available_beds,
        is_active=room.is_active,
        created_at=room.created_at,
        updated_at=room.updated_at,
    )


def _to_image_response(img: PropertyImage) -> PropertyImageResponse:
    return PropertyImageResponse(
        id=img.id,
        property_id=img.property_id,
        cloudinary_public_id=img.cloudinary_public_id,
        url=img.url,
        alt_text=img.alt_text,
        sort_order=img.sort_order,
        is_cover=img.is_cover,
        is_active=img.is_active,
    )


def _to_owner_location_response(
    loc: PropertyLocation | None,
) -> OwnerPropertyLocationResponse | None:
    if loc is None:
        return None
    return OwnerPropertyLocationResponse(
        id=loc.id,
        property_id=loc.property_id,
        location_id=loc.location_id,
        private_full_address=loc.private_full_address,
        public_address_text=loc.public_address_text,
        latitude=loc.latitude,
        longitude=loc.longitude,
        public_latitude=loc.public_latitude,
        public_longitude=loc.public_longitude,
        show_exact_location=loc.show_exact_location,
        landmark=loc.landmark,
        created_at=loc.created_at,
        updated_at=loc.updated_at,
    )


def _to_owner_detail_response(prop: Property) -> OwnerPropertyDetailResponse:
    rooms = sorted(prop.rooms, key=lambda r: (not r.is_active, r.monthly_rent, r.created_at))
    images = sorted(
        [img for img in prop.images if img.is_active],
        key=lambda img: (img.sort_order, img.created_at),
    )
    amenity_ids = [item.amenity_id for item in prop.amenities]
    return OwnerPropertyDetailResponse(
        id=prop.id,
        owner_id=prop.owner_id,
        name=prop.name,
        slug=prop.slug,
        category_id=prop.category_id,
        description=prop.description,
        gender_policy=cast(GenderPolicy | None, prop.gender_policy),
        food_policy=cast(FoodPolicy | None, prop.food_policy),
        visitor_policy=cast(VisitorPolicy | None, prop.visitor_policy),
        curfew_time=prop.curfew_time,
        smoking_policy=cast(SmokingPolicy | None, prop.smoking_policy),
        status=cast(PropertyStatus, prop.status),
        verification_status=cast(PropertyVerificationStatus, prop.verification_status),
        published_at=prop.published_at,
        last_availability_update_at=prop.last_availability_update_at,
        view_count=prop.view_count,
        created_at=prop.created_at,
        updated_at=prop.updated_at,
        location=_to_owner_location_response(prop.location),
        rooms=[_to_room_response(room) for room in rooms],
        images=[_to_image_response(img) for img in images],
        amenity_ids=amenity_ids,
    )


async def _require_live_approved_owner(session: AsyncSession, owner: User) -> None:
    await host_application_repo.acquire_owner_application_lock(session, owner.id)
    if not await is_owner_approved(session, owner.id):
        raise AppError(
            code="OWNER_NOT_APPROVED",
            message="Only active, approved owners may manage properties.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


async def lock_editable_owner_property(
    session: AsyncSession, owner: User, property_id: UUID
) -> Property:
    return await _lock_editable_owner_property(session, owner, property_id)


async def _lock_editable_owner_property(
    session: AsyncSession, owner: User, property_id: UUID
) -> Property:
    await _require_live_approved_owner(session, owner)
    prop = await property_repo.get_owner_property(session, property_id, owner.id, for_update=True)
    if prop is None:
        raise AppError(
            code="PROPERTY_NOT_FOUND",
            message="Property not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if prop.status == "pending_review":
        raise AppError(
            code="PROPERTY_UNDER_REVIEW",
            message="Listings under review cannot be edited until review is complete.",
            status_code=status.HTTP_409_CONFLICT,
        )
    if prop.status not in _EDITABLE_STATUSES:
        raise AppError(
            code="PROPERTY_LOCKED",
            message="This listing cannot be edited in its current status.",
            status_code=status.HTTP_409_CONFLICT,
        )
    return prop


async def _validate_category(session: AsyncSession, category_id: UUID) -> None:
    if await property_repo.get_active_category(session, category_id) is None:
        raise AppError(
            code="INVALID_CATEGORY",
            message="Selected property category is invalid or inactive.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"category_id": "Selected property category is invalid or inactive."},
        )


async def list_own_properties(
    session: AsyncSession, owner: User
) -> list[OwnerPropertyDetailResponse]:
    props = await property_repo.list_owner_properties_full(session, owner.id)
    return [_to_owner_detail_response(prop) for prop in props]


async def get_own_property(
    session: AsyncSession, owner: User, property_id: UUID
) -> OwnerPropertyDetailResponse:
    prop = await property_repo.load_owner_property_full(session, property_id, owner.id)
    if prop is None:
        raise AppError(
            code="PROPERTY_NOT_FOUND",
            message="Property not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return _to_owner_detail_response(prop)


async def create_property_draft(
    session: AsyncSession,
    owner: User,
    payload: PropertyCreateRequest,
) -> OwnerPropertyDetailResponse:
    await _require_live_approved_owner(session, owner)
    await _validate_category(session, payload.category_id)

    base_slug = _slugify_name(payload.name)
    created: Property | None = None
    for attempt in range(_MAX_SLUG_ATTEMPTS):
        candidate_slug = base_slug if attempt == 0 else f"{base_slug}-{secrets.token_hex(3)}"
        prop = Property(
            owner_id=owner.id,
            name=payload.name,
            slug=candidate_slug,
            category_id=payload.category_id,
            description=payload.description,
            status="draft",
            verification_status="unverified",
            view_count=0,
        )
        try:
            await property_repo.insert_property_savepoint(session, prop)
            created = prop
            break
        except IntegrityError as exc:
            if not _is_slug_unique_violation(exc):
                raise
            if attempt == _MAX_SLUG_ATTEMPTS - 1:
                raise AppError(
                    code="SLUG_GENERATION_FAILED",
                    message="Could not allocate a unique property slug. Please retry.",
                    status_code=status.HTTP_409_CONFLICT,
                ) from exc

    assert created is not None
    loaded = await property_repo.load_owner_property_full(session, created.id, owner.id)
    assert loaded is not None
    return _to_owner_detail_response(loaded)


async def _apply_basic_step(
    session: AsyncSession, prop: Property, payload: PropertyBasicStepRequest
) -> None:
    if payload.category_id is not None:
        await _validate_category(session, payload.category_id)
        prop.category_id = payload.category_id
    if payload.name is not None:
        prop.name = payload.name
    if "description" in payload.model_fields_set:
        prop.description = payload.description
    await session.flush()


async def _apply_house_rules_step(
    session: AsyncSession, prop: Property, payload: PropertyHouseRulesRequest
) -> None:
    fields = payload.model_fields_set
    if "gender_policy" in fields:
        prop.gender_policy = payload.gender_policy
    if "food_policy" in fields:
        prop.food_policy = payload.food_policy
    if "visitor_policy" in fields:
        prop.visitor_policy = payload.visitor_policy
    if "curfew_time" in fields:
        prop.curfew_time = payload.curfew_time
    if "smoking_policy" in fields:
        prop.smoking_policy = payload.smoking_policy
    await session.flush()


async def _apply_location_step(
    session: AsyncSession, prop: Property, payload: PropertyLocationRequest
) -> None:
    if await property_repo.get_active_location(session, payload.location_id) is None:
        raise AppError(
            code="INVALID_LOCATION",
            message="Selected location is invalid or inactive.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"location_id": "Selected location is invalid or inactive."},
        )

    existing = await property_repo.get_property_location(session, prop.id, for_update=True)
    if existing is not None:
        retained: dict[str, object] = {}
        if "show_exact_location" not in payload.model_fields_set:
            retained["show_exact_location"] = existing.show_exact_location
        if "landmark" not in payload.model_fields_set:
            retained["landmark"] = existing.landmark
        if (
            not {"public_latitude", "public_longitude"}.intersection(payload.model_fields_set)
            and existing.latitude == payload.latitude
            and existing.longitude == payload.longitude
        ):
            retained.update(
                public_latitude=existing.public_latitude, public_longitude=existing.public_longitude
            )
        payload = payload.model_copy(update=retained)
    if not payload.has_safe_public_address():
        raise AppError(
            code="INVALID_PUBLIC_ADDRESS",
            message="Public location must omit the private address.",
            status_code=422,
        )
    pub_lat, pub_lon = _resolve_public_coordinates(payload)
    if existing is None:
        existing = PropertyLocation(
            property_id=prop.id,
            location_id=payload.location_id,
            private_full_address=payload.private_full_address,
            public_address_text=payload.public_address_text,
            latitude=payload.latitude,
            longitude=payload.longitude,
            public_latitude=pub_lat,
            public_longitude=pub_lon,
            show_exact_location=payload.show_exact_location,
            landmark=payload.landmark,
        )
        session.add(existing)
    else:
        existing.location_id = payload.location_id
        existing.private_full_address = payload.private_full_address
        existing.public_address_text = payload.public_address_text
        existing.latitude = payload.latitude
        existing.longitude = payload.longitude
        existing.public_latitude = pub_lat
        existing.public_longitude = pub_lon
        existing.show_exact_location = payload.show_exact_location
        existing.landmark = payload.landmark
    await session.flush()


async def _apply_amenities_step(
    session: AsyncSession, prop: Property, payload: PropertyAmenitiesRequest
) -> None:
    deduped_ids = list(dict.fromkeys(payload.amenity_ids))
    active_amenities = await property_repo.list_active_amenities_by_ids(session, deduped_ids)
    found_ids = {item.id for item in active_amenities}
    missing = [str(item_id) for item_id in deduped_ids if item_id not in found_ids]
    if missing:
        raise AppError(
            code="INVALID_AMENITIES",
            message="One or more selected amenities are invalid or inactive.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"amenity_ids": "Contains invalid or inactive amenity IDs."},
        )
    await property_repo.replace_property_amenities(session, prop.id, deduped_ids)


async def update_property_step(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    payload: PropertyStepUpdateRequest,
) -> OwnerPropertyDetailResponse:
    prop = await _lock_editable_owner_property(session, owner, property_id)
    if payload.step == "basic":
        assert payload.basic is not None
        await _apply_basic_step(session, prop, payload.basic)
    elif payload.step == "rules":
        assert payload.rules is not None
        await _apply_house_rules_step(session, prop, payload.rules)
    elif payload.step == "location":
        assert payload.location is not None
        await _apply_location_step(session, prop, payload.location)
    elif payload.step == "amenities":
        assert payload.amenities is not None
        await _apply_amenities_step(session, prop, payload.amenities)

    loaded = await property_repo.load_owner_property_full(session, prop.id, owner.id)
    assert loaded is not None
    return _to_owner_detail_response(loaded)


async def update_property_house_rules(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    payload: PropertyHouseRulesRequest,
) -> OwnerPropertyDetailResponse:
    prop = await _lock_editable_owner_property(session, owner, property_id)
    await _apply_house_rules_step(session, prop, payload)
    loaded = await property_repo.load_owner_property_full(session, prop.id, owner.id)
    assert loaded is not None
    return _to_owner_detail_response(loaded)


async def upsert_property_location(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    payload: PropertyLocationRequest,
) -> OwnerPropertyDetailResponse:
    prop = await _lock_editable_owner_property(session, owner, property_id)
    await _apply_location_step(session, prop, payload)
    loaded = await property_repo.load_owner_property_full(session, prop.id, owner.id)
    assert loaded is not None
    return _to_owner_detail_response(loaded)


async def set_property_amenities(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    payload: PropertyAmenitiesRequest,
) -> OwnerPropertyDetailResponse:
    prop = await _lock_editable_owner_property(session, owner, property_id)
    await _apply_amenities_step(session, prop, payload)
    loaded = await property_repo.load_owner_property_full(session, prop.id, owner.id)
    assert loaded is not None
    return _to_owner_detail_response(loaded)


async def add_room_configuration(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    payload: RoomConfigurationCreateRequest,
) -> RoomConfigurationResponse:
    prop = await _lock_editable_owner_property(session, owner, property_id)
    room = RoomConfiguration(
        property_id=prop.id,
        sharing_type=payload.sharing_type,
        description=payload.description,
        monthly_rent=payload.monthly_rent,
        security_deposit=payload.security_deposit,
        additional_charges=payload.additional_charges,
        total_beds=payload.total_beds,
        available_beds=payload.available_beds,
        is_active=True,
    )
    session.add(room)
    await session.flush()
    await property_repo.touch_property_availability_timestamp(session, prop, datetime.now(UTC))
    await session.refresh(room)
    return _to_room_response(room)


async def update_room_configuration(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    room_id: UUID,
    payload: RoomConfigurationUpdateRequest,
) -> RoomConfigurationResponse:
    prop = await _lock_editable_owner_property(session, owner, property_id)
    room = await property_repo.get_room_for_update(session, prop.id, room_id)
    if room is None:
        raise AppError(
            code="ROOM_NOT_FOUND",
            message="Room configuration not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    fields = payload.model_fields_set
    new_total = payload.total_beds if payload.total_beds is not None else room.total_beds
    new_avail = (
        payload.available_beds if payload.available_beds is not None else room.available_beds
    )
    if new_avail > new_total:
        raise AppError(
            code="INVALID_BED_COUNT",
            message="available_beds cannot exceed total_beds.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"available_beds": "available_beds cannot exceed total_beds."},
        )

    if payload.sharing_type is not None:
        room.sharing_type = payload.sharing_type
    if "description" in fields:
        room.description = payload.description
    if payload.monthly_rent is not None:
        room.monthly_rent = payload.monthly_rent
    if payload.security_deposit is not None:
        room.security_deposit = payload.security_deposit
    if "additional_charges" in fields:
        room.additional_charges = payload.additional_charges
    room.total_beds = new_total
    room.available_beds = new_avail
    if payload.is_active is not None:
        room.is_active = payload.is_active

    await session.flush()
    await property_repo.touch_property_availability_timestamp(session, prop, datetime.now(UTC))
    await session.refresh(room)
    return _to_room_response(room)


async def remove_room_configuration(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    room_id: UUID,
) -> RoomConfigurationResponse:
    prop = await _lock_editable_owner_property(session, owner, property_id)
    room = await property_repo.get_room_for_update(session, prop.id, room_id)
    if room is None:
        raise AppError(
            code="ROOM_NOT_FOUND",
            message="Room configuration not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    room.is_active = False
    room.available_beds = 0
    await session.flush()
    await property_repo.touch_property_availability_timestamp(session, prop, datetime.now(UTC))
    await session.refresh(room)
    return _to_room_response(room)


async def get_public_property_by_slug(
    session: AsyncSession,
    slug: str,
) -> PublicPropertyDetailResponse | None:
    """Return a public-safe property projection if and only if listing & owner are eligible."""
    loaded = await property_repo.get_public_visible_property_by_slug(session, slug)
    if loaded is None:
        return None
    prop, public_loc, rooms, images, amenity_ids = loaded
    return PublicPropertyDetailResponse(
        id=prop.id,
        name=prop.name,
        slug=prop.slug,
        category_id=prop.category_id,
        description=prop.description,
        gender_policy=cast(GenderPolicy | None, prop.gender_policy),
        food_policy=cast(FoodPolicy | None, prop.food_policy),
        visitor_policy=cast(VisitorPolicy | None, prop.visitor_policy),
        curfew_time=prop.curfew_time,
        smoking_policy=cast(SmokingPolicy | None, prop.smoking_policy),
        verification_status=cast(PropertyVerificationStatus, prop.verification_status),
        published_at=prop.published_at,
        last_availability_update_at=prop.last_availability_update_at,
        location=public_loc,
        rooms=[_to_room_response(room) for room in rooms],
        images=[_to_image_response(img) for img in images],
        amenity_ids=amenity_ids,
    )
