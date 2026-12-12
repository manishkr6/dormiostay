"""PostgreSQL repository helpers for T-18 properties, rooms, locations, and visibility."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import ColumnElement, and_, delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import (
    Amenity,
    HostApplication,
    Location,
    Property,
    PropertyAmenity,
    PropertyCategory,
    PropertyImage,
    PropertyLocation,
    RoomConfiguration,
    User,
)
from app.db.repositories.host_application_repo import (
    acquire_owner_application_lock,
    insert_audit_as_system,
)
from app.schemas.property import PropertyStatus, PublicPropertyLocationResponse


def public_visibility_clause() -> ColumnElement[bool]:
    """Authoritative public listing visibility predicate (T-18 + inherited T-17).

    Combines listing moderation status (`approved`) with live Owner eligibility
    (`users.role = 'owner'`, `users.status = 'active'`, `host_applications.status = 'approved'`).
    Future public search (T-24), property detail (T-27), homepage (T-25), and
    SEO/sitemap consumers must reuse this predicate.
    """
    return and_(
        Property.status == "approved",
        func.dormiostay_is_eligible_owner(Property.owner_id).is_(True),
    )


async def get_active_category(session: AsyncSession, category_id: UUID) -> PropertyCategory | None:
    stmt = select(PropertyCategory).where(
        PropertyCategory.id == category_id,
        PropertyCategory.is_active.is_(True),
    )
    return cast(PropertyCategory | None, await session.scalar(stmt))


async def get_active_location(session: AsyncSession, location_id: UUID) -> Location | None:
    stmt = select(Location).where(
        Location.id == location_id,
        Location.is_active.is_(True),
    )
    return cast(Location | None, await session.scalar(stmt))


async def list_active_amenities_by_ids(
    session: AsyncSession, amenity_ids: Sequence[UUID]
) -> list[Amenity]:
    if not amenity_ids:
        return []
    stmt = select(Amenity).where(
        Amenity.id.in_(list(amenity_ids)),
        Amenity.is_active.is_(True),
    )
    return list((await session.scalars(stmt)).all())


async def insert_property_savepoint(session: AsyncSession, prop: Property) -> None:
    async with session.begin_nested():
        session.add(prop)
        await session.flush()


async def get_owner_property(
    session: AsyncSession,
    property_id: UUID,
    owner_id: UUID,
    *,
    for_update: bool = False,
) -> Property | None:
    stmt = select(Property).where(
        Property.id == property_id,
        Property.owner_id == owner_id,
    )
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return cast(Property | None, await session.scalar(stmt))


async def load_owner_property_full(
    session: AsyncSession,
    property_id: UUID,
    owner_id: UUID,
) -> Property | None:
    stmt = (
        select(Property)
        .options(
            selectinload(Property.location),
            selectinload(Property.rooms),
            selectinload(Property.images),
            selectinload(Property.amenities),
        )
        .where(
            Property.id == property_id,
            Property.owner_id == owner_id,
        )
        .execution_options(populate_existing=True)
    )
    return cast(Property | None, await session.scalar(stmt))


async def list_owner_properties_full(
    session: AsyncSession,
    owner_id: UUID,
) -> list[Property]:
    stmt = (
        select(Property)
        .options(
            selectinload(Property.location),
            selectinload(Property.rooms),
            selectinload(Property.images),
            selectinload(Property.amenities),
        )
        .where(Property.owner_id == owner_id)
        .order_by(Property.created_at.desc())
        .execution_options(populate_existing=True)
    )
    return list((await session.scalars(stmt)).all())


async def get_property_location(
    session: AsyncSession, property_id: UUID, *, for_update: bool = False
) -> PropertyLocation | None:
    stmt = select(PropertyLocation).where(PropertyLocation.property_id == property_id)
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    return cast(PropertyLocation | None, await session.scalar(stmt))


async def get_room_for_update(
    session: AsyncSession, property_id: UUID, room_id: UUID
) -> RoomConfiguration | None:
    stmt = (
        select(RoomConfiguration)
        .where(
            RoomConfiguration.id == room_id,
            RoomConfiguration.property_id == property_id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return cast(RoomConfiguration | None, await session.scalar(stmt))


async def replace_property_amenities(
    session: AsyncSession,
    property_id: UUID,
    amenity_ids: Sequence[UUID],
) -> None:
    await session.execute(delete(PropertyAmenity).where(PropertyAmenity.property_id == property_id))
    for amenity_id in amenity_ids:
        session.add(PropertyAmenity(property_id=property_id, amenity_id=amenity_id))
    await session.flush()


async def get_public_visible_property_by_slug(
    session: AsyncSession,
    slug: str,
) -> (
    tuple[
        Property,
        PublicPropertyLocationResponse | None,
        list[RoomConfiguration],
        list[PropertyImage],
        list[UUID],
    ]
    | None
):
    """Fetch a single publicly visible property using explicit public-safe projections."""
    prop_stmt = select(Property).where(Property.slug == slug, public_visibility_clause())
    prop = cast(Property | None, await session.scalar(prop_stmt))
    if prop is None:
        return None

    loc_stmt = text("SELECT * FROM public.dormiostay_public_location(CAST(:pid AS uuid))")
    loc_row = (await session.execute(loc_stmt, {"pid": prop.id})).first()
    public_loc = (
        PublicPropertyLocationResponse(
            location_id=cast(UUID, loc_row.location_id),
            public_address_text=cast(str, loc_row.public_address_text),
            public_latitude=cast(float, loc_row.public_latitude),
            public_longitude=cast(float, loc_row.public_longitude),
            landmark=cast(str | None, loc_row.landmark),
        )
        if loc_row is not None
        else None
    )

    rooms_stmt = (
        select(RoomConfiguration)
        .where(
            RoomConfiguration.property_id == prop.id,
            RoomConfiguration.is_active.is_(True),
        )
        .order_by(RoomConfiguration.monthly_rent.asc(), RoomConfiguration.created_at.asc())
    )
    rooms = list((await session.scalars(rooms_stmt)).all())

    images_stmt = (
        select(PropertyImage)
        .where(
            PropertyImage.property_id == prop.id,
            PropertyImage.is_active.is_(True),
        )
        .order_by(PropertyImage.sort_order.asc(), PropertyImage.created_at.asc())
    )
    images = list((await session.scalars(images_stmt)).all())

    amenities_stmt = select(PropertyAmenity.amenity_id).where(
        PropertyAmenity.property_id == prop.id
    )
    amenity_ids = list((await session.scalars(amenities_stmt)).all())

    return prop, public_loc, rooms, images, amenity_ids


async def touch_property_availability_timestamp(
    session: AsyncSession, prop: Property, now: datetime
) -> None:
    prop.last_availability_update_at = now
    await session.flush()


async def list_active_images_for_update(
    session: AsyncSession, property_id: UUID
) -> list[PropertyImage]:
    stmt = (
        select(PropertyImage)
        .where(
            PropertyImage.property_id == property_id,
            PropertyImage.is_active.is_(True),
        )
        .order_by(PropertyImage.sort_order.asc(), PropertyImage.created_at.asc())
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return list((await session.scalars(stmt)).all())


async def get_active_image_for_update(
    session: AsyncSession, property_id: UUID, image_id: UUID
) -> PropertyImage | None:
    stmt = (
        select(PropertyImage)
        .where(
            PropertyImage.id == image_id,
            PropertyImage.property_id == property_id,
            PropertyImage.is_active.is_(True),
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return cast(PropertyImage | None, await session.scalar(stmt))


async def get_image_by_public_id(
    session: AsyncSession, property_id: UUID, public_id: str
) -> PropertyImage | None:
    stmt = select(PropertyImage).where(
        PropertyImage.property_id == property_id,
        PropertyImage.cloudinary_public_id == public_id,
    )
    return cast(PropertyImage | None, await session.scalar(stmt))


async def clear_property_cover_image(session: AsyncSession, property_id: UUID) -> None:
    stmt = (
        select(PropertyImage)
        .where(
            PropertyImage.property_id == property_id,
            PropertyImage.is_active.is_(True),
            PropertyImage.is_cover.is_(True),
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    for img in (await session.scalars(stmt)).all():
        img.is_cover = False
    await session.flush()


async def record_listing_submission(
    session: AsyncSession, prop: Property, *, client_ip: str | None
) -> None:
    """Bind exactly one audit insert before leaving the authenticated Owner context."""
    event_id = uuid4()
    bound = await session.scalar(
        text("""
            SELECT set_config('app.listing_submission',
                concat_ws('/', p.owner_id, p.id, CAST(:event AS uuid)), true)
            FROM public.properties p
            WHERE current_setting('app.role', true) = 'owner'
              AND p.owner_id = public.dormiostay_current_user_id()
              AND p.id = :property_id AND p.owner_id = :owner_id
              AND public.dormiostay_is_eligible_owner(p.owner_id)
        """),
        {"event": event_id, "property_id": prop.id, "owner_id": prop.owner_id},
    )
    if bound is None:
        raise RuntimeError("Listing submission requires the locked Owner context")
    await insert_audit_as_system(
        session,
        event_id=event_id,
        actor_id=prop.owner_id,
        action="property.submitted",
        target_type="property",
        target_id=prop.id,
        before={"status": prop.status, "review_version": prop.review_version},
        after={"status": "pending_review", "review_version": prop.review_version + 1},
        ip=client_ip,
    )


async def acquire_property_moderation_lock(session: AsyncSession, property_id: UUID) -> None:
    """Serialize concurrent submit/moderation/verification operations on one property."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtext('property-mod:' || :property_id))"),
        {"property_id": str(property_id)},
    )


async def list_admin_properties(
    session: AsyncSession,
    *,
    status_filter: PropertyStatus | None,
    page: int,
    page_size: int,
) -> tuple[list[tuple[Property, User, HostApplication | None, int, int]], int]:
    """List properties for Admin moderation queue with owner & counts."""
    count_stmt = select(func.count(Property.id))
    if status_filter is not None:
        count_stmt = count_stmt.where(Property.status == status_filter)
    total = int((await session.scalar(count_stmt)) or 0)

    room_count_sq = (
        select(
            RoomConfiguration.property_id.label("property_id"),
            func.count(RoomConfiguration.id).label("room_count"),
        )
        .where(RoomConfiguration.is_active.is_(True))
        .group_by(RoomConfiguration.property_id)
        .subquery()
    )
    image_count_sq = (
        select(
            PropertyImage.property_id.label("property_id"),
            func.count(PropertyImage.id).label("image_count"),
        )
        .where(PropertyImage.is_active.is_(True))
        .group_by(PropertyImage.property_id)
        .subquery()
    )

    stmt = (
        select(
            Property,
            User,
            HostApplication,
            func.coalesce(room_count_sq.c.room_count, 0),
            func.coalesce(image_count_sq.c.image_count, 0),
        )
        .join(User, User.id == Property.owner_id)
        .outerjoin(HostApplication, HostApplication.owner_id == User.id)
        .outerjoin(room_count_sq, room_count_sq.c.property_id == Property.id)
        .outerjoin(image_count_sq, image_count_sq.c.property_id == Property.id)
        .order_by(
            Property.submitted_at.desc().nulls_last(),
            Property.updated_at.desc(),
            Property.id.desc(),
        )
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    if status_filter is not None:
        stmt = stmt.where(Property.status == status_filter)

    rows = (await session.execute(stmt)).all()
    items = [
        (
            cast(Property, row[0]),
            cast(User, row[1]),
            cast(HostApplication | None, row[2]),
            int(row[3] or 0),
            int(row[4] or 0),
        )
        for row in rows
    ]
    return items, total


async def get_admin_property_detail(
    session: AsyncSession,
    property_id: UUID,
    *,
    for_update: bool = False,
) -> tuple[Property, User, HostApplication | None] | None:
    stmt = (
        select(Property, User, HostApplication)
        .join(User, User.id == Property.owner_id)
        .outerjoin(HostApplication, HostApplication.owner_id == User.id)
        .options(
            selectinload(Property.location),
            selectinload(Property.rooms),
            selectinload(Property.images),
            selectinload(Property.amenities),
        )
        .where(Property.id == property_id)
    )
    if for_update:
        owner_id = await session.scalar(select(Property.owner_id).where(Property.id == property_id))
        if owner_id is None:
            return None
        await acquire_owner_application_lock(session, owner_id)
        stmt = stmt.with_for_update(of=Property).execution_options(populate_existing=True)
    row = (await session.execute(stmt)).first()
    if row is None:
        return None
    return (
        cast(Property, row[0]),
        cast(User, row[1]),
        cast(HostApplication | None, row[2]),
    )
