"""Business logic and audit logging for T-15 master data."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.models import Amenity, Institution, Location, PropertyCategory
from app.db.repositories import master_data_repo
from app.schemas.master_data import (
    LOCATION_LEVEL_ORDER,
    AmenityAdminResponse,
    AmenityCreateRequest,
    AmenityPublicResponse,
    AmenityUpdateRequest,
    InstitutionAdminResponse,
    InstitutionCreateRequest,
    InstitutionPublicResponse,
    InstitutionUpdateRequest,
    LocationAdminResponse,
    LocationCreateRequest,
    LocationPublicResponse,
    LocationUpdateRequest,
    PropertyCategoryAdminResponse,
    PropertyCategoryCreateRequest,
    PropertyCategoryPublicResponse,
    PropertyCategoryUpdateRequest,
)


def _loc_snapshot(loc: Location) -> dict[str, Any]:
    return {
        "id": str(loc.id),
        "name": loc.name,
        "type": loc.type,
        "parent_id": str(loc.parent_id) if loc.parent_id else None,
        "latitude": loc.latitude,
        "longitude": loc.longitude,
        "aliases": list(loc.aliases or []),
        "display_order": loc.display_order,
        "is_active": loc.is_active,
    }


def _inst_snapshot(inst: Institution) -> dict[str, Any]:
    return {
        "id": str(inst.id),
        "name": inst.name,
        "aliases": list(inst.aliases or []),
        "location_id": str(inst.location_id),
        "latitude": inst.latitude,
        "longitude": inst.longitude,
        "is_active": inst.is_active,
    }


def _amenity_snapshot(amenity: Amenity) -> dict[str, Any]:
    return {
        "id": str(amenity.id),
        "name": amenity.name,
        "icon": amenity.icon,
        "is_active": amenity.is_active,
    }


def _category_snapshot(category: PropertyCategory) -> dict[str, Any]:
    return {
        "id": str(category.id),
        "name": category.name,
        "is_active": category.is_active,
    }


def _mutation_action(prefix: str, *, before_active: bool, after_active: bool) -> str:
    if before_active and not after_active:
        return f"{prefix}.deactivate"
    if not before_active and after_active:
        return f"{prefix}.reactivate"
    return f"{prefix}.update"


async def _validate_location_hierarchy(
    session: AsyncSession,
    *,
    location_id: UUID | None,
    loc_type: str,
    parent_id: UUID | None,
) -> None:
    if loc_type == "country" and parent_id is not None:
        raise AppError(
            code="INVALID_LOCATION_HIERARCHY",
            message="A country location cannot have a parent.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    if parent_id is None:
        return
    if location_id is not None and parent_id == location_id:
        raise AppError(
            code="INVALID_LOCATION_HIERARCHY",
            message="A location cannot be its own parent.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    parent = await master_data_repo.get_location_by_id(session, parent_id)
    if parent is None:
        raise AppError(
            code="INVALID_LOCATION_PARENT",
            message="Referenced parent location was not found.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    if LOCATION_LEVEL_ORDER[parent.type] >= LOCATION_LEVEL_ORDER[loc_type]:
        raise AppError(
            code="INVALID_LOCATION_HIERARCHY",
            message=(
                f"Parent location type '{parent.type}' must be higher in the hierarchy "
                f"than '{loc_type}'."
            ),
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    if location_id is not None:
        visited: set[UUID] = {location_id}
        cursor: UUID | None = parent.id
        while cursor is not None:
            if cursor in visited:
                raise AppError(
                    code="CIRCULAR_LOCATION_HIERARCHY",
                    message="Circular location parent relationship is not allowed.",
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                )
            visited.add(cursor)
            ancestor = await master_data_repo.get_location_by_id(session, cursor)
            cursor = ancestor.parent_id if ancestor is not None else None


async def list_public_locations(session: AsyncSession) -> list[LocationPublicResponse]:
    rows = await master_data_repo.list_locations(session, active_only=True)
    return [LocationPublicResponse.model_validate(row) for row in rows]


async def list_admin_locations(session: AsyncSession) -> list[LocationAdminResponse]:
    rows = await master_data_repo.list_locations(session, active_only=False)
    return [LocationAdminResponse.model_validate(row) for row in rows]


async def create_location(
    session: AsyncSession,
    *,
    actor_id: UUID,
    payload: LocationCreateRequest,
    ip: str | None,
) -> LocationAdminResponse:
    await master_data_repo.lock_catalog_writes(session)
    await _validate_location_hierarchy(
        session, location_id=None, loc_type=payload.type, parent_id=payload.parent_id
    )
    dup = await master_data_repo.find_duplicate_location(
        session, name=payload.name, loc_type=payload.type, parent_id=payload.parent_id
    )
    if dup is not None:
        raise AppError(
            code="DUPLICATE_LOCATION",
            message="A location with this name and type already exists under the selected parent.",
            status_code=status.HTTP_409_CONFLICT,
        )

    loc = Location(
        name=payload.name,
        type=payload.type,
        parent_id=payload.parent_id,
        latitude=payload.latitude,
        longitude=payload.longitude,
        aliases=payload.aliases,
        display_order=payload.display_order,
        is_active=payload.is_active,
    )
    session.add(loc)
    await session.flush()
    await session.refresh(loc)

    await master_data_repo.append_master_data_audit(
        session,
        actor_id=actor_id,
        action="location.create",
        target_type="location",
        target_id=loc.id,
        before=None,
        after=_loc_snapshot(loc),
        ip=ip,
    )
    return LocationAdminResponse.model_validate(loc)


async def update_location(
    session: AsyncSession,
    *,
    actor_id: UUID,
    location_id: UUID,
    payload: LocationUpdateRequest,
    ip: str | None,
) -> LocationAdminResponse:
    await master_data_repo.lock_catalog_writes(session)
    loc = await master_data_repo.get_location_by_id(session, location_id, for_update=True)
    if loc is None:
        raise AppError(
            code="LOCATION_NOT_FOUND",
            message="Location was not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    before = _loc_snapshot(loc)
    fields = payload.model_fields_set
    new_name = payload.name if "name" in fields and payload.name is not None else loc.name
    new_type = payload.type if "type" in fields and payload.type is not None else loc.type
    new_parent = payload.parent_id if "parent_id" in fields else loc.parent_id
    new_lat = payload.latitude if "latitude" in fields else loc.latitude
    new_lng = payload.longitude if "longitude" in fields else loc.longitude

    if (new_lat is None) != (new_lng is None):
        raise AppError(
            code="INVALID_COORDINATES",
            message="Latitude and longitude must both be provided or both omitted.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    await _validate_location_hierarchy(
        session, location_id=loc.id, loc_type=new_type, parent_id=new_parent
    )
    if new_type != loc.type:
        child_types = await master_data_repo.child_location_types(session, loc.id)
        if any(LOCATION_LEVEL_ORDER[t] <= LOCATION_LEVEL_ORDER[new_type] for t in child_types):
            raise AppError(
                code="INVALID_LOCATION_HIERARCHY",
                message="The new location type conflicts with an existing child.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
    dup = await master_data_repo.find_duplicate_location(
        session,
        name=new_name,
        loc_type=new_type,
        parent_id=new_parent,
        exclude_id=loc.id,
    )
    if dup is not None:
        raise AppError(
            code="DUPLICATE_LOCATION",
            message="A location with this name and type already exists under the selected parent.",
            status_code=status.HTTP_409_CONFLICT,
        )

    before_active = loc.is_active
    loc.name = new_name
    loc.type = new_type
    loc.parent_id = new_parent
    loc.latitude = new_lat
    loc.longitude = new_lng
    if "aliases" in fields and payload.aliases is not None:
        loc.aliases = payload.aliases
    if "display_order" in fields and payload.display_order is not None:
        loc.display_order = payload.display_order
    if "is_active" in fields and payload.is_active is not None:
        loc.is_active = payload.is_active

    await session.flush()
    await session.refresh(loc)

    await master_data_repo.append_master_data_audit(
        session,
        actor_id=actor_id,
        action=_mutation_action(
            "location", before_active=before_active, after_active=loc.is_active
        ),
        target_type="location",
        target_id=loc.id,
        before=before,
        after=_loc_snapshot(loc),
        ip=ip,
    )
    return LocationAdminResponse.model_validate(loc)


async def list_public_institutions(session: AsyncSession) -> list[InstitutionPublicResponse]:
    rows = await master_data_repo.list_institutions(session, active_only=True)
    return [InstitutionPublicResponse.model_validate(row) for row in rows]


async def list_admin_institutions(session: AsyncSession) -> list[InstitutionAdminResponse]:
    rows = await master_data_repo.list_institutions(session, active_only=False)
    return [InstitutionAdminResponse.model_validate(row) for row in rows]


async def create_institution(
    session: AsyncSession,
    *,
    actor_id: UUID,
    payload: InstitutionCreateRequest,
    ip: str | None,
) -> InstitutionAdminResponse:
    await master_data_repo.lock_catalog_writes(session)
    loc = await master_data_repo.get_location_by_id(session, payload.location_id)
    if loc is None:
        raise AppError(
            code="INVALID_INSTITUTION_LOCATION",
            message="Referenced location was not found.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    dup = await master_data_repo.find_duplicate_institution(
        session, name=payload.name, location_id=payload.location_id
    )
    if dup is not None:
        raise AppError(
            code="DUPLICATE_INSTITUTION",
            message="An institution with this name already exists in the selected location.",
            status_code=status.HTTP_409_CONFLICT,
        )

    inst = Institution(
        name=payload.name,
        aliases=payload.aliases,
        location_id=payload.location_id,
        latitude=payload.latitude,
        longitude=payload.longitude,
        is_active=payload.is_active,
    )
    session.add(inst)
    await session.flush()
    await session.refresh(inst)

    await master_data_repo.append_master_data_audit(
        session,
        actor_id=actor_id,
        action="institution.create",
        target_type="institution",
        target_id=inst.id,
        before=None,
        after=_inst_snapshot(inst),
        ip=ip,
    )
    return InstitutionAdminResponse.model_validate(inst)


async def update_institution(
    session: AsyncSession,
    *,
    actor_id: UUID,
    institution_id: UUID,
    payload: InstitutionUpdateRequest,
    ip: str | None,
) -> InstitutionAdminResponse:
    await master_data_repo.lock_catalog_writes(session)
    inst = await master_data_repo.get_institution_by_id(session, institution_id, for_update=True)
    if inst is None:
        raise AppError(
            code="INSTITUTION_NOT_FOUND",
            message="Institution was not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    before = _inst_snapshot(inst)
    fields = payload.model_fields_set
    new_name = payload.name if "name" in fields and payload.name is not None else inst.name
    new_loc_id = (
        payload.location_id
        if "location_id" in fields and payload.location_id is not None
        else inst.location_id
    )
    new_lat = payload.latitude if "latitude" in fields else inst.latitude
    new_lng = payload.longitude if "longitude" in fields else inst.longitude

    if (new_lat is None) != (new_lng is None):
        raise AppError(
            code="INVALID_COORDINATES",
            message="Latitude and longitude must both be provided or both omitted.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    if new_loc_id != inst.location_id:
        loc = await master_data_repo.get_location_by_id(session, new_loc_id)
        if loc is None:
            raise AppError(
                code="INVALID_INSTITUTION_LOCATION",
                message="Referenced location was not found.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )

    dup = await master_data_repo.find_duplicate_institution(
        session, name=new_name, location_id=new_loc_id, exclude_id=inst.id
    )
    if dup is not None:
        raise AppError(
            code="DUPLICATE_INSTITUTION",
            message="An institution with this name already exists in the selected location.",
            status_code=status.HTTP_409_CONFLICT,
        )

    before_active = inst.is_active
    inst.name = new_name
    inst.location_id = new_loc_id
    inst.latitude = new_lat
    inst.longitude = new_lng
    if "aliases" in fields and payload.aliases is not None:
        inst.aliases = payload.aliases
    if "is_active" in fields and payload.is_active is not None:
        inst.is_active = payload.is_active

    await session.flush()
    await session.refresh(inst)

    await master_data_repo.append_master_data_audit(
        session,
        actor_id=actor_id,
        action=_mutation_action(
            "institution", before_active=before_active, after_active=inst.is_active
        ),
        target_type="institution",
        target_id=inst.id,
        before=before,
        after=_inst_snapshot(inst),
        ip=ip,
    )
    return InstitutionAdminResponse.model_validate(inst)


async def list_public_amenities(session: AsyncSession) -> list[AmenityPublicResponse]:
    rows = await master_data_repo.list_amenities(session, active_only=True)
    return [AmenityPublicResponse.model_validate(row) for row in rows]


async def list_admin_amenities(session: AsyncSession) -> list[AmenityAdminResponse]:
    rows = await master_data_repo.list_amenities(session, active_only=False)
    return [AmenityAdminResponse.model_validate(row) for row in rows]


async def create_amenity(
    session: AsyncSession,
    *,
    actor_id: UUID,
    payload: AmenityCreateRequest,
    ip: str | None,
) -> AmenityAdminResponse:
    await master_data_repo.lock_catalog_writes(session)
    if await master_data_repo.find_duplicate_amenity(session, name=payload.name) is not None:
        raise AppError(
            code="DUPLICATE_AMENITY",
            message="An amenity with this name already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )
    amenity = Amenity(name=payload.name, icon=payload.icon, is_active=payload.is_active)
    session.add(amenity)
    try:
        await session.flush()
    except IntegrityError as exc:
        raise AppError(
            code="DUPLICATE_AMENITY",
            message="An amenity with this name already exists.",
            status_code=status.HTTP_409_CONFLICT,
        ) from exc
    await session.refresh(amenity)

    await master_data_repo.append_master_data_audit(
        session,
        actor_id=actor_id,
        action="amenity.create",
        target_type="amenity",
        target_id=amenity.id,
        before=None,
        after=_amenity_snapshot(amenity),
        ip=ip,
    )
    return AmenityAdminResponse.model_validate(amenity)


async def update_amenity(
    session: AsyncSession,
    *,
    actor_id: UUID,
    amenity_id: UUID,
    payload: AmenityUpdateRequest,
    ip: str | None,
) -> AmenityAdminResponse:
    await master_data_repo.lock_catalog_writes(session)
    amenity = await master_data_repo.get_amenity_by_id(session, amenity_id, for_update=True)
    if amenity is None:
        raise AppError(
            code="AMENITY_NOT_FOUND",
            message="Amenity was not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    before = _amenity_snapshot(amenity)
    fields = payload.model_fields_set
    new_name = payload.name if "name" in fields and payload.name is not None else amenity.name
    if (
        await master_data_repo.find_duplicate_amenity(session, name=new_name, exclude_id=amenity.id)
        is not None
    ):
        raise AppError(
            code="DUPLICATE_AMENITY",
            message="An amenity with this name already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )

    before_active = amenity.is_active
    amenity.name = new_name
    if "icon" in fields:
        amenity.icon = payload.icon
    if "is_active" in fields and payload.is_active is not None:
        amenity.is_active = payload.is_active

    try:
        await session.flush()
    except IntegrityError as exc:
        raise AppError(
            code="DUPLICATE_AMENITY",
            message="An amenity with this name already exists.",
            status_code=status.HTTP_409_CONFLICT,
        ) from exc
    await session.refresh(amenity)

    await master_data_repo.append_master_data_audit(
        session,
        actor_id=actor_id,
        action=_mutation_action(
            "amenity", before_active=before_active, after_active=amenity.is_active
        ),
        target_type="amenity",
        target_id=amenity.id,
        before=before,
        after=_amenity_snapshot(amenity),
        ip=ip,
    )
    return AmenityAdminResponse.model_validate(amenity)


async def list_public_property_categories(
    session: AsyncSession,
) -> list[PropertyCategoryPublicResponse]:
    rows = await master_data_repo.list_property_categories(session, active_only=True)
    return [PropertyCategoryPublicResponse.model_validate(row) for row in rows]


async def list_admin_property_categories(
    session: AsyncSession,
) -> list[PropertyCategoryAdminResponse]:
    rows = await master_data_repo.list_property_categories(session, active_only=False)
    return [PropertyCategoryAdminResponse.model_validate(row) for row in rows]


async def create_property_category(
    session: AsyncSession,
    *,
    actor_id: UUID,
    payload: PropertyCategoryCreateRequest,
    ip: str | None,
) -> PropertyCategoryAdminResponse:
    await master_data_repo.lock_catalog_writes(session)
    if (
        await master_data_repo.find_duplicate_property_category(session, name=payload.name)
        is not None
    ):
        raise AppError(
            code="DUPLICATE_PROPERTY_CATEGORY",
            message="A property category with this name already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )
    category = PropertyCategory(name=payload.name, is_active=payload.is_active)
    session.add(category)
    try:
        await session.flush()
    except IntegrityError as exc:
        raise AppError(
            code="DUPLICATE_PROPERTY_CATEGORY",
            message="A property category with this name already exists.",
            status_code=status.HTTP_409_CONFLICT,
        ) from exc
    await session.refresh(category)

    await master_data_repo.append_master_data_audit(
        session,
        actor_id=actor_id,
        action="property_category.create",
        target_type="property_category",
        target_id=category.id,
        before=None,
        after=_category_snapshot(category),
        ip=ip,
    )
    return PropertyCategoryAdminResponse.model_validate(category)


async def update_property_category(
    session: AsyncSession,
    *,
    actor_id: UUID,
    category_id: UUID,
    payload: PropertyCategoryUpdateRequest,
    ip: str | None,
) -> PropertyCategoryAdminResponse:
    await master_data_repo.lock_catalog_writes(session)
    category = await master_data_repo.get_property_category_by_id(
        session, category_id, for_update=True
    )
    if category is None:
        raise AppError(
            code="PROPERTY_CATEGORY_NOT_FOUND",
            message="Property category was not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    before = _category_snapshot(category)
    fields = payload.model_fields_set
    new_name = payload.name if "name" in fields and payload.name is not None else category.name
    if (
        await master_data_repo.find_duplicate_property_category(
            session, name=new_name, exclude_id=category.id
        )
        is not None
    ):
        raise AppError(
            code="DUPLICATE_PROPERTY_CATEGORY",
            message="A property category with this name already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )

    before_active = category.is_active
    category.name = new_name
    if "is_active" in fields and payload.is_active is not None:
        category.is_active = payload.is_active

    try:
        await session.flush()
    except IntegrityError as exc:
        raise AppError(
            code="DUPLICATE_PROPERTY_CATEGORY",
            message="A property category with this name already exists.",
            status_code=status.HTTP_409_CONFLICT,
        ) from exc
    await session.refresh(category)

    await master_data_repo.append_master_data_audit(
        session,
        actor_id=actor_id,
        action=_mutation_action(
            "property_category", before_active=before_active, after_active=category.is_active
        ),
        target_type="property_category",
        target_id=category.id,
        before=before,
        after=_category_snapshot(category),
        ip=ip,
    )
    return PropertyCategoryAdminResponse.model_validate(category)
