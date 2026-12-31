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
    HostApplication,
    Institution,
    Property,
    PropertyImage,
    PropertyLocation,
    RoomConfiguration,
    User,
)
from app.db.repositories import host_application_repo, property_repo, report_repo
from app.schemas.property import (
    AdminPropertyDetailResponse,
    AdminPropertyModerationRequest,
    AdminPropertyQueueResponse,
    AdminPropertyQueueSummary,
    AdminPropertyVerificationRequest,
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
    PublicPropertyAmenityResponse,
    PublicPropertyDetailResponse,
    PublicPropertySearchAmenity,
    PublicPropertySearchCoverImage,
    PublicPropertySearchItem,
    PublicPropertySearchLocation,
    PublicPropertySearchQuery,
    PublicPropertySearchResponse,
    PublicPropertySearchSharingPrice,
    RoomConfigurationCreateRequest,
    RoomConfigurationResponse,
    RoomConfigurationUpdateRequest,
    SharingType,
    SmokingPolicy,
    VisitorPolicy,
)
from app.services import email_service, notification_service
from app.services.admin_overview_service import shown_name
from app.services.geo_service import haversine_distance_km

_EDITABLE_STATUSES = frozenset({"draft", "changes_requested"})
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
        review_version=prop.review_version,
        submitted_at=prop.submitted_at,
        reviewed_at=prop.reviewed_at,
        review_notes=prop.review_notes,
        rejection_reason=prop.rejection_reason,
        suspension_reason=prop.suspension_reason,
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


def _institution_distance_fields(
    inst: Institution, distance_km: float, *, is_exact: bool
) -> tuple[float, bool, str]:
    """Shared T-24/T-27 straight-line distance fields and label (never road distance)."""
    dist_km = round(distance_km, 4)
    suffix = "straight-line" if is_exact else "straight-line, approximate"
    return dist_km, not is_exact, f"{dist_km:.1f} km from {inst.name} ({suffix})"


async def _resolve_distance_institution(
    session: AsyncSession, institution_id: UUID | None
) -> Institution | None:
    """Validate an optional institution selection exactly as public search does."""
    if institution_id is None:
        return None
    inst = await property_repo.get_active_institution(session, institution_id)
    if inst is None:
        raise AppError(
            code="INVALID_INSTITUTION",
            message="Selected institution is invalid or inactive.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"institution_id": "Selected institution is invalid or inactive."},
        )
    return inst


def _to_public_detail_response(
    loaded: property_repo.PropertyDetailProjection,
    inst: Institution | None,
    *,
    is_preview: bool,
) -> PublicPropertyDetailResponse:
    prop = loaded.prop
    loc = loaded.location
    dist_km: float | None = None
    dist_approx: bool | None = None
    dist_label: str | None = None
    if (
        inst is not None
        and inst.latitude is not None
        and inst.longitude is not None
        and loc is not None
    ):
        dist_km, dist_approx, dist_label = _institution_distance_fields(
            inst,
            haversine_distance_km(
                float(inst.latitude),
                float(inst.longitude),
                loc.public_latitude,
                loc.public_longitude,
            ),
            is_exact=bool(loc.is_exact_location),
        )
    return PublicPropertyDetailResponse(
        id=prop.id,
        name=prop.name,
        slug=prop.slug,
        category_id=prop.category_id,
        category_name=loaded.category_name,
        description=prop.description,
        gender_policy=cast(GenderPolicy | None, prop.gender_policy),
        food_policy=cast(FoodPolicy | None, prop.food_policy),
        visitor_policy=cast(VisitorPolicy | None, prop.visitor_policy),
        curfew_time=prop.curfew_time,
        smoking_policy=cast(SmokingPolicy | None, prop.smoking_policy),
        verification_status=cast(PropertyVerificationStatus, prop.verification_status),
        published_at=prop.published_at,
        last_availability_update_at=prop.last_availability_update_at,
        updated_at=prop.updated_at,
        location=loc,
        rooms=[_to_room_response(room) for room in loaded.rooms],
        images=[_to_image_response(img) for img in loaded.images],
        amenity_ids=loaded.amenity_ids,
        amenities=[
            PublicPropertyAmenityResponse(id=aid, name=aname, icon=aicon)
            for aid, aname, aicon in loaded.amenities
        ],
        distance_km=dist_km,
        distance_is_approximate=dist_approx,
        distance_label=dist_label,
        rating_avg=loaded.rating_avg,
        rating_count=loaded.rating_count,
        is_preview=is_preview,
    )


async def get_public_property_by_slug(
    session: AsyncSession,
    slug: str,
    institution_id: UUID | None = None,
) -> PublicPropertyDetailResponse | None:
    """Return a public-safe property projection if and only if listing & owner are eligible.

    An invalid or inactive `institution_id` is rejected (422) before the listing is read, so the
    response never depends on whether a hidden listing exists.
    """
    inst = await _resolve_distance_institution(session, institution_id)
    loaded = await property_repo.get_public_visible_property_by_slug(session, slug)
    if loaded is None:
        return None
    return _to_public_detail_response(loaded, inst, is_preview=False)


async def get_preview_property_by_slug(
    session: AsyncSession,
    slug: str,
    viewer: User,
    institution_id: UUID | None = None,
) -> PublicPropertyDetailResponse | None:
    """Owner/Admin preview of a non-public listing using the same public-safe projection.

    The session must carry the viewer's verified Owner or Admin RLS context. An Owner sees only
    their own listing and only while their account and host application are live-approved; an
    Admin sees any listing. Callers fall back to the uniform 404 when this returns None.
    """
    inst = await _resolve_distance_institution(session, institution_id)
    if viewer.role == "owner":
        if not await is_owner_approved(session, viewer.id):
            return None
        loaded = await property_repo.get_preview_property_by_slug(session, slug, owner_id=viewer.id)
    elif viewer.role == "admin":
        loaded = await property_repo.get_preview_property_by_slug(session, slug, owner_id=None)
    else:
        return None
    if loaded is None:
        return None
    return _to_public_detail_response(loaded, inst, is_preview=True)


def _to_public_search_item(
    row: property_repo.PublicSearchRow, inst: Institution | None
) -> PublicPropertySearchItem:
    """Shared public card projection (T-24 search results and T-28 saved list)."""
    prop = row.prop
    loc_model: PublicPropertySearchLocation | None = None
    if (
        row.location_id is not None
        and row.public_address_text is not None
        and row.public_latitude is not None
        and row.public_longitude is not None
        and row.show_exact_location is not None
    ):
        loc_model = PublicPropertySearchLocation(
            location_id=row.location_id,
            location_name=row.location_name or "",
            public_address_text=row.public_address_text,
            public_latitude=row.public_latitude,
            public_longitude=row.public_longitude,
            landmark=row.landmark,
            is_exact_location=row.show_exact_location,
        )

    cover_model: PublicPropertySearchCoverImage | None = (
        PublicPropertySearchCoverImage(url=row.cover_image[0], alt_text=row.cover_image[1])
        if row.cover_image is not None
        else None
    )

    dist_km: float | None = None
    dist_approx: bool | None = None
    dist_label: str | None = None
    if row.distance_km is not None and inst is not None:
        dist_km, dist_approx, dist_label = _institution_distance_fields(
            inst, row.distance_km, is_exact=bool(row.show_exact_location)
        )

    return PublicPropertySearchItem(
        id=prop.id,
        name=prop.name,
        slug=prop.slug,
        category_id=prop.category_id,
        category_name=row.category_name,
        gender_policy=cast(GenderPolicy | None, prop.gender_policy),
        verification_status=cast(PropertyVerificationStatus, prop.verification_status),
        published_at=prop.published_at,
        updated_at=prop.updated_at,
        last_availability_update_at=prop.last_availability_update_at,
        starting_monthly_rent=row.starting_monthly_rent,
        matching_available_beds=row.room_stats.matching_available_beds,
        total_available_beds=row.room_stats.total_available_beds,
        sharing_types=[cast(SharingType, st) for st in row.room_stats.sharing_types],
        sharing_prices=[
            PublicPropertySearchSharingPrice(
                sharing_type=cast(SharingType, st),
                monthly_rent=rent,
            )
            for st, rent in row.room_stats.sharing_prices
        ],
        location=loc_model,
        cover_image=cover_model,
        images=[
            PublicPropertySearchCoverImage(url=url, alt_text=alt_text)
            for url, alt_text in (row.images or ([row.cover_image] if row.cover_image else []))
        ],
        amenities=[
            PublicPropertySearchAmenity(id=aid, name=aname, icon=aicon)
            for aid, aname, aicon in row.amenities
        ],
        distance_km=dist_km,
        distance_is_approximate=dist_approx,
        distance_label=dist_label,
    )


async def project_public_cards_by_id(
    session: AsyncSession, property_ids: list[UUID]
) -> dict[UUID, PublicPropertySearchItem]:
    """Public card projections for the given listings that are publicly visible right now.

    Reuses the T-24 search projection unchanged (no filters, no institution distance) restricted
    to `property_ids`; listings that are not publicly visible are simply absent from the result.
    """
    if not property_ids:
        return {}
    rows, _ = await property_repo.search_public_properties(
        session,
        target_location_ids=None,
        location_scores=None,
        institution_coords=None,
        min_rent=None,
        max_rent=None,
        sharing_type=None,
        gender_policy=None,
        amenity_ids=None,
        available_only=False,
        verified_only=False,
        sort="recent",
        page=1,
        page_size=len(property_ids),
        property_ids=property_ids,
    )
    return {row.prop.id: _to_public_search_item(row, None) for row in rows}


async def search_public_properties(
    session: AsyncSession,
    query: PublicPropertySearchQuery,
) -> PublicPropertySearchResponse:
    """Search approved, owner-eligible properties with public-safe projections."""
    # T-26: every response to an area-constrained request confirms the applied area (canonical
    # text), including the empty early returns below; ordinary requests omit the field.
    applied_bbox = query.bbox.canonical if query.bbox is not None else None
    subtree_ids: set[UUID] | None = None
    if query.location_id is not None:
        subtree_ids = await property_repo.resolve_active_location_subtree_ids(
            session, query.location_id
        )
        if subtree_ids is None:
            raise AppError(
                code="INVALID_LOCATION",
                message="Selected location is invalid or inactive.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                fields={"location_id": "Selected location is invalid or inactive."},
            )

    inst = None
    institution_coords: tuple[float, float] | None = None
    if query.institution_id is not None:
        inst = await property_repo.get_active_institution(session, query.institution_id)
        if inst is None:
            raise AppError(
                code="INVALID_INSTITUTION",
                message="Selected institution is invalid or inactive.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                fields={"institution_id": "Selected institution is invalid or inactive."},
            )
        if inst.latitude is None or inst.longitude is None:
            if query.sort == "distance":
                raise AppError(
                    code="INSTITUTION_COORDINATES_MISSING",
                    message=(
                        "Distance sorting is unavailable because the selected "
                        "institution has no coordinates configured."
                    ),
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    fields={
                        "institution_id": (
                            "Selected institution does not have coordinates configured."
                        )
                    },
                )
        else:
            institution_coords = (float(inst.latitude), float(inst.longitude))

    if query.amenities:
        active_count = await property_repo.count_active_amenities_by_ids(session, query.amenities)
        if active_count != len(query.amenities):
            raise AppError(
                code="INVALID_AMENITY",
                message="One or more selected amenities are invalid or inactive.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                fields={"amenities": "One or more selected amenities are invalid or inactive."},
            )

    query_scores: dict[UUID, float] | None = None
    if query.location_query is not None:
        query_scores = await property_repo.resolve_location_query_subtree_scores(
            session, query.location_query
        )
    if query.areas:
        area_scores: dict[UUID, float] = {}
        for area in query.areas:
            matches = await property_repo.resolve_location_query_subtree_scores(session, area)
            for lid, score in matches.items():
                area_scores[lid] = max(score, area_scores.get(lid, 0.0))
        # Any area may match; a location_query beside them narrows the result further.
        query_scores = (
            area_scores
            if query_scores is None
            else {lid: score for lid, score in query_scores.items() if lid in area_scores}
        )

    target_location_ids: list[UUID] | None = None
    location_scores: dict[UUID, float] | None = None
    if subtree_ids is not None and query_scores is not None:
        # Combined location_id + location_query intersects the active subtree with text matches.
        matched_ids = subtree_ids & set(query_scores.keys())
        if not matched_ids:
            return PublicPropertySearchResponse(
                items=[],
                total=0,
                page=query.page,
                page_size=query.page_size,
                applied_bbox=applied_bbox,
            )
        target_location_ids = list(matched_ids)
        location_scores = {lid: query_scores[lid] for lid in matched_ids}
    elif subtree_ids is not None:
        target_location_ids = list(subtree_ids)
    elif query_scores is not None:
        if not query_scores:
            return PublicPropertySearchResponse(
                items=[],
                total=0,
                page=query.page,
                page_size=query.page_size,
                applied_bbox=applied_bbox,
            )
        target_location_ids = list(query_scores.keys())
        location_scores = query_scores

    rows, total = await property_repo.search_public_properties(
        session,
        target_location_ids=target_location_ids,
        location_scores=location_scores,
        institution_coords=institution_coords,
        min_rent=query.min_rent,
        max_rent=query.max_rent,
        sharing_type=query.sharing_type,
        gender_policy=query.gender_policy,
        amenity_ids=query.amenities,
        available_only=query.available_only,
        verified_only=query.verified_only,
        sort=query.sort,
        page=query.page,
        page_size=query.page_size,
        bbox=(
            (query.bbox.west, query.bbox.south, query.bbox.east, query.bbox.north)
            if query.bbox is not None
            else None
        ),
    )

    items = [_to_public_search_item(row, inst) for row in rows]

    return PublicPropertySearchResponse(
        items=items,
        total=total,
        page=query.page,
        page_size=query.page_size,
        applied_bbox=applied_bbox,
    )


async def _validate_property_ready_for_submission(session: AsyncSession, prop: Property) -> None:
    """Validate all authoritative persisted listing sections before moderation submission."""
    missing: list[str] = []
    if not prop.name or len(prop.name.strip()) < 3:
        missing.append("property name")
    if await property_repo.get_active_category(session, prop.category_id) is None:
        missing.append("active category")
    if prop.location is None:
        missing.append("location and address")
    else:
        if await property_repo.get_active_location(session, prop.location.location_id) is None:
            missing.append("active city/area location")
        if not prop.location.private_full_address.strip():
            missing.append("private full address")
        if not prop.location.public_address_text.strip():
            missing.append("public address summary")
    active_rooms = [r for r in prop.rooms if r.is_active]
    if not active_rooms:
        missing.append("at least one active room configuration")
    if (
        prop.gender_policy is None
        or prop.food_policy is None
        or prop.visitor_policy is None
        or prop.smoking_policy is None
    ):
        missing.append("house rules (gender, food, visitor, and smoking policies)")
    active_images = [img for img in prop.images if img.is_active]
    if not active_images:
        missing.append("at least one active photo")
    elif not any(img.is_cover for img in active_images):
        missing.append("a cover photo")
    if any(not img.alt_text.strip() for img in active_images):
        missing.append("alt text for each active photo")

    if missing:
        raise AppError(
            code="LISTING_INCOMPLETE",
            message="Complete all required listing sections before submitting: "
            + ", ".join(missing)
            + ".",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )


def _to_admin_detail_response(
    prop: Property,
    owner: User,
    owner_name: str | None,
    host_app: HostApplication | None,
) -> AdminPropertyDetailResponse:
    rooms = sorted(prop.rooms, key=lambda r: (not r.is_active, r.monthly_rent, r.created_at))
    images = sorted(
        [img for img in prop.images if img.is_active],
        key=lambda img: (img.sort_order, img.created_at),
    )
    amenity_ids = [item.amenity_id for item in prop.amenities]
    return AdminPropertyDetailResponse(
        id=prop.id,
        owner_id=prop.owner_id,
        owner_email=owner.email,
        owner_name=shown_name(owner_name),
        owner_account_status=owner.status,
        owner_application_status=host_app.status if host_app else None,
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
        review_version=prop.review_version,
        submitted_at=prop.submitted_at,
        reviewed_at=prop.reviewed_at,
        reviewed_by=prop.reviewed_by,
        review_notes=prop.review_notes,
        rejection_reason=prop.rejection_reason,
        suspension_reason=prop.suspension_reason,
        verified_by=prop.verified_by,
        verified_at=prop.verified_at,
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


async def submit_owner_property(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    *,
    client_ip: str | None = None,
) -> OwnerPropertyDetailResponse:
    """Validate and submit a complete Owner property draft for Admin moderation (T-22)."""
    await property_repo.acquire_property_moderation_lock(session, property_id)
    await _require_live_approved_owner(session, owner)
    locked = await property_repo.get_owner_property(session, property_id, owner.id, for_update=True)
    if locked is None:
        raise AppError(
            code="PROPERTY_NOT_FOUND",
            message="Property not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if locked.status not in _EDITABLE_STATUSES:
        raise AppError(
            code="INVALID_PROPERTY_STATUS_TRANSITION",
            message=(f"Property in '{locked.status}' status cannot be submitted for review."),
            status_code=status.HTTP_409_CONFLICT,
        )

    prop = await property_repo.load_owner_property_full(session, property_id, owner.id)
    if prop is None:
        raise AppError(
            code="PROPERTY_NOT_FOUND",
            message="Property not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    await _validate_property_ready_for_submission(session, prop)

    await property_repo.record_listing_submission(session, prop, client_ip=client_ip)

    loaded = await property_repo.load_owner_property_full(session, prop.id, owner.id)
    assert loaded is not None
    return _to_owner_detail_response(loaded)


async def list_admin_properties(
    session: AsyncSession,
    *,
    status_filter: PropertyStatus | None,
    page: int,
    page_size: int,
) -> AdminPropertyQueueResponse:
    rows, total = await property_repo.list_admin_properties(
        session, status_filter=status_filter, page=page, page_size=page_size
    )
    items = [
        AdminPropertyQueueSummary(
            id=prop.id,
            owner_id=prop.owner_id,
            owner_email=owner.email,
            owner_name=shown_name(owner_name),
            owner_account_status=owner.status,
            owner_application_status=host_app.status if host_app else None,
            name=prop.name,
            slug=prop.slug,
            category_id=prop.category_id,
            status=cast(PropertyStatus, prop.status),
            verification_status=cast(PropertyVerificationStatus, prop.verification_status),
            review_version=prop.review_version,
            submitted_at=prop.submitted_at,
            reviewed_at=prop.reviewed_at,
            updated_at=prop.updated_at,
            room_count=room_count,
            image_count=image_count,
        )
        for prop, owner, owner_name, host_app, room_count, image_count in rows
    ]
    return AdminPropertyQueueResponse(items=items, total=total, page=page, page_size=page_size)


async def get_admin_property_detail(
    session: AsyncSession,
    *,
    property_id: UUID,
) -> AdminPropertyDetailResponse:
    loaded = await property_repo.get_admin_property_detail(session, property_id)
    if loaded is None:
        raise AppError(
            code="PROPERTY_NOT_FOUND",
            message="Property not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    prop, owner, owner_name, host_app = loaded
    return _to_admin_detail_response(prop, owner, owner_name, host_app)


def _eligible_listing_owner(owner: User, application: HostApplication | None) -> bool:
    return (
        owner.role == "owner"
        and owner.status == "active"
        and application is not None
        and application.status == "approved"
    )


async def moderate_admin_property(
    session: AsyncSession,
    *,
    admin_user: User,
    property_id: UUID,
    payload: AdminPropertyModerationRequest,
    client_ip: str | None = None,
    report_id: UUID | None = None,
) -> AdminPropertyDetailResponse:
    """Apply an Admin moderation decision with concurrency version guard, audit, and email.

    Suspend (hide) and restore also append a T-32 moderation_actions row; `report_id` links a hide
    to the report it resolves. Nothing sent to the Owner mentions a report.
    """
    await property_repo.acquire_property_moderation_lock(session, property_id)
    loaded = await property_repo.get_admin_property_detail(session, property_id, for_update=True)
    if loaded is None:
        raise AppError(
            code="PROPERTY_NOT_FOUND",
            message="Property not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    prop, owner, owner_name, host_app = loaded

    if prop.owner_id == admin_user.id:
        raise AppError(
            code="SELF_REVIEW_FORBIDDEN",
            message="Administrators cannot moderate their own property listing.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    if prop.review_version != payload.expected_review_version:
        raise AppError(
            code="STALE_PROPERTY_STATE",
            message=(
                "Listing was updated since you opened it. Refresh and review the latest state."
            ),
            status_code=status.HTTP_409_CONFLICT,
        )

    prev_status = prop.status
    prev_version = prop.review_version
    prev_notes = prop.review_notes
    prev_rejection = prop.rejection_reason
    prev_suspension = prop.suspension_reason
    now = datetime.now(UTC)

    if payload.action == "approve":
        if prop.status != "pending_review":
            raise AppError(
                code="INVALID_PROPERTY_STATUS_TRANSITION",
                message="Only pending_review listings can be approved.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if not _eligible_listing_owner(owner, host_app):
            raise AppError(
                code="OWNER_NOT_APPROVED",
                message="Cannot approve a listing whose owner is not active and host-approved.",
                status_code=status.HTTP_409_CONFLICT,
            )
        await _validate_property_ready_for_submission(session, prop)
        prop.status = "approved"
        prop.published_at = prop.published_at or now
        prop.review_notes = payload.notes
        prop.rejection_reason = None
        prop.suspension_reason = None
    elif payload.action == "request_changes":
        if prop.status not in {"pending_review", "approved"}:
            raise AppError(
                code="INVALID_PROPERTY_STATUS_TRANSITION",
                message="Changes can only be requested for pending_review or approved listings.",
                status_code=status.HTTP_409_CONFLICT,
            )
        prop.status = "changes_requested"
        prop.review_notes = payload.notes
        prop.rejection_reason = None
        prop.suspension_reason = None
    elif payload.action == "reject":
        if prop.status not in {"pending_review", "changes_requested"}:
            raise AppError(
                code="INVALID_PROPERTY_STATUS_TRANSITION",
                message="Only pending_review or changes_requested listings can be rejected.",
                status_code=status.HTTP_409_CONFLICT,
            )
        prop.status = "rejected"
        prop.rejection_reason = payload.notes
        prop.review_notes = payload.notes
        prop.suspension_reason = None
    elif payload.action == "restore":
        # Back to the Owner for edits; publication still needs a new submission and approval.
        if prop.status != "suspended":
            raise AppError(
                code="INVALID_PROPERTY_STATUS_TRANSITION",
                message="Only suspended listings can be restored.",
                status_code=status.HTTP_409_CONFLICT,
            )
        prop.status = "changes_requested"
        prop.review_notes = payload.notes
        prop.rejection_reason = None
        prop.suspension_reason = None
    else:
        if prop.status != "approved":
            raise AppError(
                code="INVALID_PROPERTY_STATUS_TRANSITION",
                message="Only approved listings can be suspended.",
                status_code=status.HTTP_409_CONFLICT,
            )
        prop.status = "suspended"
        prop.suspension_reason = payload.notes

    prop.reviewed_by = admin_user.id
    prop.reviewed_at = now
    prop.review_version = prop.review_version + 1
    await session.flush()
    await session.refresh(prop)

    await host_application_repo.insert_audit_as_system(
        session,
        actor_id=admin_user.id,
        action=f"property.{payload.action}",
        target_type="property",
        target_id=prop.id,
        before={
            "status": prev_status,
            "review_version": prev_version,
            "review_notes": prev_notes,
            "rejection_reason": prev_rejection,
            "suspension_reason": prev_suspension,
        },
        after={
            "status": prop.status,
            "review_version": prop.review_version,
            "review_notes": prop.review_notes,
            "rejection_reason": prop.rejection_reason,
            "suspension_reason": prop.suspension_reason,
        },
        reason=payload.notes,
        ip=client_ip,
        restore_role="admin",
    )

    if payload.action in ("suspend", "restore"):
        await report_repo.insert_moderation_action(
            session,
            admin_id=admin_user.id,
            report_id=report_id,
            action="hide_listing" if payload.action == "suspend" else "restore_listing",
            target_type="listing",
            target_id=prop.id,
            internal_note=payload.internal_note,
            user_facing_reason=payload.notes,
        )

    decision = "restored" if payload.action == "restore" else prop.status
    await _queue_listing_decision(
        session, prop, owner, host_app, admin_user, decision, payload.notes
    )
    return _to_admin_detail_response(prop, owner, owner_name, host_app)


async def update_admin_property_verification(
    session: AsyncSession,
    *,
    admin_user: User,
    property_id: UUID,
    payload: AdminPropertyVerificationRequest,
    client_ip: str | None = None,
) -> AdminPropertyDetailResponse:
    """Award or remove the DormioStay Verified badge with a separate audit entry."""
    await property_repo.acquire_property_moderation_lock(session, property_id)
    loaded = await property_repo.get_admin_property_detail(session, property_id, for_update=True)
    if loaded is None:
        raise AppError(
            code="PROPERTY_NOT_FOUND",
            message="Property not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    prop, owner, owner_name, host_app = loaded

    if prop.owner_id == admin_user.id:
        raise AppError(
            code="SELF_REVIEW_FORBIDDEN",
            message="Administrators cannot verify their own property listing.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    if prop.review_version != payload.expected_review_version:
        raise AppError(
            code="STALE_PROPERTY_STATE",
            message=(
                "Listing was updated since you opened it. Refresh and review the latest state."
            ),
            status_code=status.HTTP_409_CONFLICT,
        )

    prev_ver = prop.verification_status
    prev_ver_by = str(prop.verified_by) if prop.verified_by else None
    prev_version = prop.review_version
    now = datetime.now(UTC)

    if payload.action == "award":
        if prop.status != "approved":
            raise AppError(
                code="INVALID_PROPERTY_STATUS_TRANSITION",
                message="Only approved listings can receive the Verified badge.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if not _eligible_listing_owner(owner, host_app):
            raise AppError(
                code="OWNER_NOT_APPROVED",
                message="The listing Owner must be active and host-approved to award Verified.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if prop.verification_status == "verified":
            raise AppError(
                code="ALREADY_VERIFIED",
                message="This listing already has the Verified badge.",
                status_code=status.HTTP_409_CONFLICT,
            )
        prop.verification_status = "verified"
        prop.verified_by = admin_user.id
        prop.verified_at = now
    else:
        if prop.verification_status != "verified":
            raise AppError(
                code="NOT_VERIFIED",
                message="This listing does not currently have the Verified badge.",
                status_code=status.HTTP_409_CONFLICT,
            )
        prop.verification_status = "unverified"
        prop.verified_by = None
        prop.verified_at = None

    prop.review_version = prop.review_version + 1
    await session.flush()
    await session.refresh(prop)

    await host_application_repo.insert_audit_as_system(
        session,
        actor_id=admin_user.id,
        action=f"property.verification_{payload.action}",
        target_type="property",
        target_id=prop.id,
        before={
            "verification_status": prev_ver,
            "verified_by": prev_ver_by,
            "review_version": prev_version,
        },
        after={
            "verification_status": prop.verification_status,
            "verified_by": str(prop.verified_by) if prop.verified_by else None,
            "review_version": prop.review_version,
        },
        reason=payload.reason,
        ip=client_ip,
        restore_role="admin",
    )

    await _queue_listing_decision(
        session, prop, owner, host_app, admin_user, f"verification_{payload.action}", payload.reason
    )
    return _to_admin_detail_response(prop, owner, owner_name, host_app)


async def _queue_listing_decision(
    session: AsyncSession,
    prop: Property,
    owner: User,
    host_app: HostApplication | None,
    admin_user: User,
    decision: str,
    notes: str | None,
) -> None:
    recipient_name = host_app.legal_name if host_app else None
    subject, html_body, text_body = email_service.build_property_moderation_email(
        recipient_name=recipient_name,
        property_name=prop.name,
        decision=decision,
        notes=notes,
    )
    outbox_id = await notification_service._try_queue_email_in_savepoint(
        session,
        actor_id=admin_user.id,
        restore_role="admin",
        recipient=owner.email,
        recipient_name=recipient_name,
        subject=subject,
        html_content=html_body,
        text_content=text_body,
        tags=["property_moderation", f"property_{decision}"],
        metadata={
            "property_id": str(prop.id),
            "decision": decision,
            "review_version": str(prop.review_version),
            "owner_id": str(owner.id),
        },
    )
    await notification_service.notify_listing_decision(
        session,
        admin_id=admin_user.id,
        owner_id=owner.id,
        property_id=prop.id,
        property_name=prop.name,
        decision=decision,
        review_version=prop.review_version,
        email_outbox_id=outbox_id,
    )
