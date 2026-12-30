"""PostgreSQL repository helpers for T-18 properties, rooms, locations, and visibility."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, cast
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    ColumnElement,
    Float,
    Text,
    and_,
    bindparam,
    case,
    column,
    delete,
    func,
    literal,
    or_,
    select,
    table,
    text,
    true,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only, selectinload

from app.db.models import (
    Amenity,
    HostApplication,
    Institution,
    Location,
    Property,
    PropertyAmenity,
    PropertyCategory,
    PropertyImage,
    PropertyLocation,
    RoomConfiguration,
    User,
    UserProfile,
)
from app.db.repositories.host_application_repo import (
    acquire_owner_application_lock,
    insert_audit_as_system,
)
from app.schemas.property import (
    GenderPolicy,
    PropertySearchSort,
    PropertyStatus,
    PublicPropertyLocationResponse,
    SharingType,
)

EARTH_RADIUS_KM = 6371.0088

PUBLIC_PROPERTY_LOCATIONS_VIEW = table(
    "public_property_locations",
    column("property_id", PGUUID(as_uuid=True)),
    column("location_id", PGUUID(as_uuid=True)),
    column("public_address_text", Text),
    column("public_latitude", Float),
    column("public_longitude", Float),
    column("show_exact_location", Boolean),
    column("landmark", Text),
)


@dataclass(frozen=True)
class PublicSearchRoomStats:
    """Per-property room pricing and availability aggregate for search cards."""

    total_available_beds: int
    matching_available_beds: int
    sharing_types: list[str]
    sharing_prices: list[tuple[str, int]] = field(default_factory=list)


@dataclass(frozen=True)
class PublicSearchRow:
    """Single paginated public search hit assembled by the repository."""

    prop: Property
    category_name: str
    location_id: UUID | None
    location_name: str | None
    public_address_text: str | None
    public_latitude: float | None
    public_longitude: float | None
    show_exact_location: bool | None
    landmark: str | None
    starting_monthly_rent: int | None
    distance_km: float | None
    room_stats: PublicSearchRoomStats
    cover_image: tuple[str, str] | None
    amenities: list[tuple[UUID, str, str | None]]
    images: list[tuple[str, str]] = field(default_factory=list)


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


@dataclass(frozen=True)
class PropertyDetailProjection:
    """Public-safe property detail rows (T-27) shared by public reads and Owner/Admin previews."""

    prop: Property
    category_name: str | None
    location: PublicPropertyLocationResponse | None
    rooms: list[RoomConfiguration]
    images: list[PropertyImage]
    amenity_ids: list[UUID]
    amenities: list[tuple[UUID, str, str | None]]
    rating_avg: float | None = None
    rating_count: int = 0


def _public_location_response(row: Any) -> PublicPropertyLocationResponse:
    return PublicPropertyLocationResponse(
        location_id=cast(UUID, row.location_id),
        public_address_text=cast(str, row.public_address_text),
        public_latitude=float(row.public_latitude),
        public_longitude=float(row.public_longitude),
        landmark=cast(str | None, row.landmark),
        location_name=cast(str | None, row.location_name),
        is_exact_location=bool(row.show_exact_location),
    )


async def get_detail_rating(session: AsyncSession, property_id: UUID) -> tuple[float | None, int]:
    rating_row = (
        (
            await session.execute(
                text("""
                SELECT
                    COUNT(*)::int AS rating_count,
                    ROUND(AVG(rating)::numeric, 1)::float AS rating_avg
                FROM public.property_reviews
                WHERE property_id = :property_id
                  AND status = 'published'
                  AND deleted_at IS NULL
            """),
                {"property_id": property_id},
            )
        )
        .mappings()
        .one()
    )
    rating_count = int(rating_row["rating_count"] or 0)
    rating_avg = (
        float(rating_row["rating_avg"])
        if rating_count > 0 and rating_row["rating_avg"] is not None
        else None
    )

    return rating_avg, rating_count


async def _load_detail_children(
    session: AsyncSession,
    prop: Property,
    location: PublicPropertyLocationResponse | None,
) -> PropertyDetailProjection:
    """Load the public-safe child rows of one listing under the caller's RLS context.

    Only active rooms and active photographs are returned (T-18 rules); amenities are limited to
    active catalog entries, exactly as public search cards show them.
    """
    category_name = cast(
        str | None,
        await session.scalar(
            select(PropertyCategory.name).where(PropertyCategory.id == prop.category_id)
        ),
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

    named_stmt = (
        select(Amenity.id, Amenity.name, Amenity.icon)
        .join(PropertyAmenity, PropertyAmenity.amenity_id == Amenity.id)
        .where(PropertyAmenity.property_id == prop.id, Amenity.is_active.is_(True))
        .order_by(Amenity.name.asc(), Amenity.id.asc())
    )
    amenities = [
        (cast(UUID, row[0]), cast(str, row[1]), cast(str | None, row[2]))
        for row in (await session.execute(named_stmt)).all()
    ]

    rating_avg, rating_count = await get_detail_rating(session, prop.id)

    return PropertyDetailProjection(
        prop=prop,
        category_name=category_name,
        location=location,
        rooms=rooms,
        images=images,
        amenity_ids=amenity_ids,
        amenities=amenities,
        rating_avg=rating_avg,
        rating_count=rating_count,
    )


async def get_public_visible_property_by_slug(
    session: AsyncSession,
    slug: str,
) -> PropertyDetailProjection | None:
    """Fetch one publicly visible listing through the authoritative public projections.

    Visibility is the shared `public_visibility_clause()`; the location comes only from the
    security-barrier `public_property_locations` view (T-24), which exposes public coordinates
    and the exact/approximate flag but never the private address or hidden exact point.
    """
    prop_stmt = select(Property).where(Property.slug == slug, public_visibility_clause())
    prop = cast(Property | None, await session.scalar(prop_stmt))
    if prop is None:
        return None

    ppl = PUBLIC_PROPERTY_LOCATIONS_VIEW
    loc_stmt = (
        select(
            ppl.c.location_id,
            ppl.c.public_address_text,
            ppl.c.public_latitude,
            ppl.c.public_longitude,
            ppl.c.show_exact_location,
            ppl.c.landmark,
            Location.name.label("location_name"),
        )
        .select_from(ppl)
        .outerjoin(Location, Location.id == ppl.c.location_id)
        .where(ppl.c.property_id == prop.id)
    )
    loc_row = (await session.execute(loc_stmt)).first()
    location = _public_location_response(loc_row) if loc_row is not None else None
    return await _load_detail_children(session, prop, location)


async def get_preview_property_by_slug(
    session: AsyncSession,
    slug: str,
    *,
    owner_id: UUID | None,
) -> PropertyDetailProjection | None:
    """Load a listing for an authorized Owner (own listing) or Admin (`owner_id=None`) preview.

    Runs under the caller's Owner or Admin RLS context, which already limits Owners to their own
    rows. Only the public location columns are selected, so the preview uses the same public-safe
    projection as the public page: never `private_full_address`, `latitude` or `longitude`.
    """
    prop_stmt = select(Property).where(Property.slug == slug)
    if owner_id is not None:
        prop_stmt = prop_stmt.where(Property.owner_id == owner_id)
    prop = cast(Property | None, await session.scalar(prop_stmt))
    if prop is None:
        return None
    loc_stmt = (
        select(
            PropertyLocation.location_id,
            PropertyLocation.public_address_text,
            PropertyLocation.public_latitude,
            PropertyLocation.public_longitude,
            PropertyLocation.show_exact_location,
            PropertyLocation.landmark,
            Location.name.label("location_name"),
        )
        .outerjoin(Location, Location.id == PropertyLocation.location_id)
        .where(PropertyLocation.property_id == prop.id)
    )
    loc_row = (await session.execute(loc_stmt)).first()
    location = _public_location_response(loc_row) if loc_row is not None else None
    return await _load_detail_children(session, prop, location)


@dataclass(frozen=True)
class PublicViewTarget:
    """Minimal identity of a publicly visible listing for T-27 view counting."""

    property_id: UUID
    owner_id: UUID


async def get_public_view_target(session: AsyncSession, slug: str) -> PublicViewTarget | None:
    """Resolve a slug to a publicly visible listing (guest context) without loading content."""
    row = (
        await session.execute(
            select(Property.id, Property.owner_id).where(
                Property.slug == slug, public_visibility_clause()
            )
        )
    ).first()
    if row is None:
        return None
    return PublicViewTarget(property_id=cast(UUID, row[0]), owner_id=cast(UUID, row[1]))


# Raw SQL on purpose: an ORM/Core UPDATE of `properties` would apply the `updated_at` onupdate
# default and so change listing freshness. This statement changes `view_count` only. It re-checks
# the public visibility rule (approved listing, live eligible Owner) at write time, so a listing
# hidden or moderated after the read is never counted, and it never counts the listing's Owner.
_INCREMENT_PUBLIC_VIEW_SQL = text(
    """
    UPDATE public.properties
       SET view_count = view_count + 1
     WHERE id = CAST(:property_id AS uuid)
       AND status = 'approved'
       AND public.dormiostay_is_eligible_owner(owner_id) IS TRUE
       AND owner_id IS DISTINCT FROM CAST(:viewer_id AS uuid)
       AND view_count < 2147483647
    RETURNING view_count
    """
)


async def increment_public_view_count(
    session: AsyncSession, property_id: UUID, *, viewer_id: UUID | None
) -> int | None:
    """Increment one publicly visible listing's counter; returns the new value or None."""
    result = await session.execute(
        _INCREMENT_PUBLIC_VIEW_SQL,
        {"property_id": str(property_id), "viewer_id": str(viewer_id) if viewer_id else None},
    )
    value = result.scalar_one_or_none()
    return int(value) if value is not None else None


# The day is the IST date of the transaction, like every other calendar day the product shows. The
# upsert takes the row lock, so concurrent views of one listing are all counted.
_RECORD_DAILY_VIEW_SQL = text(
    """
    INSERT INTO public.listing_daily_views AS daily (property_id, view_date, view_count)
    VALUES (CAST(:property_id AS uuid), (now() AT TIME ZONE 'Asia/Kolkata')::date, 1)
    ON CONFLICT (property_id, view_date) DO UPDATE SET view_count = daily.view_count + 1
    """
)


async def record_daily_view(session: AsyncSession, property_id: UUID) -> None:
    """Add one view to the listing's current IST day, in the caller's counting transaction."""
    await session.execute(_RECORD_DAILY_VIEW_SQL, {"property_id": str(property_id)})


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
) -> tuple[list[tuple[Property, User, str | None, HostApplication | None, int, int]], int]:
    """List properties for Admin moderation queue with owner, owner name & counts."""
    order = (
        Property.submitted_at.desc().nulls_last(),
        Property.updated_at.desc(),
        Property.id.desc(),
    )
    count_stmt = select(func.count(Property.id))
    page_stmt = select(Property.id)
    if status_filter is not None:
        count_stmt = count_stmt.where(Property.status == status_filter)
        page_stmt = page_stmt.where(Property.status == status_filter)
    total = int((await session.scalar(count_stmt)) or 0)

    # Choose the page first, so that rooms and images are counted only for its listings. Joining
    # grouped counts instead made PostgreSQL recount both tables for every matching listing.
    page_ids = page_stmt.order_by(*order).offset((page - 1) * page_size).limit(page_size).subquery()
    room_count = (
        select(func.count(RoomConfiguration.id))
        .where(
            RoomConfiguration.property_id == Property.id,
            RoomConfiguration.is_active.is_(True),
        )
        .scalar_subquery()
    )
    image_count = (
        select(func.count(PropertyImage.id))
        .where(PropertyImage.property_id == Property.id, PropertyImage.is_active.is_(True))
        .scalar_subquery()
    )
    stmt = (
        select(Property, User, UserProfile.full_name, HostApplication, room_count, image_count)
        .join(page_ids, page_ids.c.id == Property.id)
        .join(User, User.id == Property.owner_id)
        .outerjoin(UserProfile, UserProfile.user_id == User.id)
        .outerjoin(HostApplication, HostApplication.owner_id == User.id)
        .order_by(*order)
    )

    rows = (await session.execute(stmt)).all()
    items = [
        (
            cast(Property, row[0]),
            cast(User, row[1]),
            cast(str | None, row[2]),
            cast(HostApplication | None, row[3]),
            int(row[4] or 0),
            int(row[5] or 0),
        )
        for row in rows
    ]
    return items, total


async def get_admin_property_detail(
    session: AsyncSession,
    property_id: UUID,
    *,
    for_update: bool = False,
) -> tuple[Property, User, str | None, HostApplication | None] | None:
    stmt = (
        select(Property, User, UserProfile.full_name, HostApplication)
        .join(User, User.id == Property.owner_id)
        .outerjoin(UserProfile, UserProfile.user_id == User.id)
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
        cast(str | None, row[2]),
        cast(HostApplication | None, row[3]),
    )


def _escape_like_pattern(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def get_active_institution(
    session: AsyncSession,
    institution_id: UUID,
) -> Institution | None:
    """Return an active institution from the authoritative catalog."""
    stmt = select(Institution).where(
        Institution.id == institution_id,
        Institution.is_active.is_(True),
    )
    return cast(Institution | None, await session.scalar(stmt))


async def count_active_amenities_by_ids(
    session: AsyncSession,
    amenity_ids: Sequence[UUID],
) -> int:
    """Count how many supplied amenity UUIDs exist and are active."""
    if not amenity_ids:
        return 0
    stmt = select(func.count(Amenity.id)).where(
        Amenity.id.in_(list(amenity_ids)),
        Amenity.is_active.is_(True),
    )
    return int((await session.scalar(stmt)) or 0)


async def resolve_active_location_subtree_ids(
    session: AsyncSession,
    location_id: UUID,
) -> set[UUID] | None:
    """Resolve an active location and all active descendant locations, or None if invalid."""
    rows = (
        await session.execute(
            text("""
                WITH RECURSIVE loc_tree AS (
                    SELECT id
                    FROM public.locations
                    WHERE id = CAST(:root_id AS uuid)
                      AND is_active IS TRUE
                    UNION
                    SELECT child.id
                    FROM public.locations child
                    JOIN loc_tree lt ON child.parent_id = lt.id
                    WHERE child.is_active IS TRUE
                )
                SELECT id FROM loc_tree
            """),
            {"root_id": location_id},
        )
    ).scalars()
    ids = set(rows.all())
    return ids if ids else None


async def resolve_location_query_subtree_scores(
    session: AsyncSession,
    query_text: str,
) -> dict[UUID, float]:
    """Match active locations via case-insensitive/pg_trgm name+alias search and expand children."""
    # Lower word_similarity_threshold from PG default 0.6 to 0.35 so small typos in
    # multi-word aliases (e.g. 'tadng' vs 'Upper Tadong') still use ix_locations_aliases_trgm.
    await session.execute(
        text("SELECT set_config('pg_trgm.word_similarity_threshold', '0.35', true)")
    )
    like_pat = f"%{_escape_like_pattern(query_text)}%"
    rows = (
        await session.execute(
            text("""
                WITH RECURSIVE matched_roots AS (
                    SELECT
                        l.id,
                        CAST(
                            GREATEST(
                                CASE WHEN lower(l.name) = lower(:q) THEN 2.0 ELSE 0.0 END,
                                CASE WHEN EXISTS (
                                    SELECT 1 FROM unnest(l.aliases) AS a
                                    WHERE lower(a) = lower(:q)
                                ) THEN 1.9 ELSE 0.0 END,
                                CASE WHEN l.name ILIKE :like_pat ESCAPE '\\' THEN 1.5 ELSE 0.0 END,
                                CASE WHEN public.dormiostay_alias_text(l.aliases)
                                    ILIKE :like_pat ESCAPE '\\' THEN 1.4 ELSE 0.0 END,
                                similarity(l.name, :q),
                                word_similarity(:q, public.dormiostay_alias_text(l.aliases))
                            ) AS double precision
                        ) AS match_score
                    FROM public.locations l
                    WHERE l.is_active IS TRUE
                      AND (
                          l.name ILIKE :like_pat ESCAPE '\\'
                          OR public.dormiostay_alias_text(l.aliases) ILIKE :like_pat ESCAPE '\\'
                          OR l.name % :q
                          OR :q <% public.dormiostay_alias_text(l.aliases)
                      )
                ),
                expanded AS (
                    SELECT id AS location_id, match_score, ARRAY[id] AS path
                    FROM matched_roots
                    UNION ALL
                    SELECT
                        child.id AS location_id,
                        CAST(e.match_score * 0.9 AS double precision) AS match_score,
                        e.path || child.id
                    FROM public.locations child
                    JOIN expanded e ON child.parent_id = e.location_id
                    WHERE child.is_active IS TRUE
                      AND NOT child.id = ANY(e.path)
                )
                SELECT location_id, max(match_score) AS best_score
                FROM expanded
                GROUP BY location_id
            """),
            {"q": query_text, "like_pat": like_pat},
        )
    ).all()
    return {cast(UUID, row[0]): float(row[1]) for row in rows}


def _matching_room_conditions(
    *,
    min_rent: int | None,
    max_rent: int | None,
    sharing_type: SharingType | None,
    available_only: bool,
) -> list[ColumnElement[bool]]:
    conds: list[ColumnElement[bool]] = [RoomConfiguration.is_active.is_(True)]
    if min_rent is not None:
        conds.append(RoomConfiguration.monthly_rent >= min_rent)
    if max_rent is not None:
        conds.append(RoomConfiguration.monthly_rent <= max_rent)
    if sharing_type is not None:
        conds.append(RoomConfiguration.sharing_type == sharing_type)
    if available_only:
        conds.append(RoomConfiguration.available_beds > 0)
    return conds


async def search_public_properties(
    session: AsyncSession,
    *,
    target_location_ids: Sequence[UUID] | None,
    location_scores: dict[UUID, float] | None,
    institution_coords: tuple[float, float] | None,
    min_rent: int | None,
    max_rent: int | None,
    sharing_type: SharingType | None,
    gender_policy: GenderPolicy | None,
    amenity_ids: Sequence[UUID] | None,
    available_only: bool,
    verified_only: bool,
    sort: PropertySearchSort,
    page: int,
    page_size: int,
    bbox: tuple[float, float, float, float] | None = None,
    property_ids: Sequence[UUID] | None = None,
) -> tuple[list[PublicSearchRow], int]:
    """Execute public property search enforcing approved-only visibility and public projections.

    `bbox` (west, south, east, north) restricts candidates to listings whose *public* projected
    coordinates lie inside the area, edges inclusive, before totals and pagination. Listings
    without a public location row cannot match an area constraint.

    `property_ids` (internal, T-28 saved list) restricts candidates to those listings and keeps a
    listing whose category is no longer readable (an empty `category_name`), so the projected set
    equals the T-27 detail visibility rule exactly. Public search never passes it.
    """
    ppl = PUBLIC_PROPERTY_LOCATIONS_VIEW.alias("ppl")
    room_conds = _matching_room_conditions(
        min_rent=min_rent,
        max_rent=max_rent,
        sharing_type=sharing_type,
        available_only=available_only,
    )
    has_room_filters = (
        min_rent is not None or max_rent is not None or sharing_type is not None or available_only
    )
    offset = (page - 1) * page_size
    need_ppl_in_main = (
        bbox is not None
        or target_location_ids is not None
        or location_scores is not None
        or sort == "distance"
        or (sort == "relevance" and institution_coords is not None)
    )
    need_rent_in_main = has_room_filters or sort in ("price_asc", "price_desc")

    # Fetch each candidate's public location row through a per-property LATERAL lookup.
    # OFFSET 0 keeps the security-barrier view from being flattened into a free join: with
    # stale planner statistics (e.g. right after a bulk load) the planner otherwise re-ran the
    # view's Owner-eligibility scan once per candidate (an N x N nested loop). The view's
    # approved-only and eligible-Owner predicates are unchanged; at most one row matches
    # because property_locations.property_id is unique.
    ppl_lat = (
        select(
            ppl.c.location_id,
            ppl.c.public_address_text,
            ppl.c.public_latitude,
            ppl.c.public_longitude,
            ppl.c.show_exact_location,
            ppl.c.landmark,
        )
        .where(ppl.c.property_id == Property.id)
        .offset(0)
        .lateral("ppl_lat")
    )

    cand_select = (
        select(
            Property.id.label("prop_id"),
            Property.verification_status.label("verification_status"),
            Property.published_at.label("published_at"),
            Property.updated_at.label("updated_at"),
            (
                PropertyCategory.name
                if property_ids is None
                else func.coalesce(PropertyCategory.name, literal("", Text))
            ).label("category_name"),
            (
                ppl_lat.c.location_id if need_ppl_in_main else literal(None, PGUUID(as_uuid=True))
            ).label("location_id"),
            (Location.name if need_ppl_in_main else literal(None, Text)).label("location_name"),
            (ppl_lat.c.public_address_text if need_ppl_in_main else literal(None, Text)).label(
                "public_address_text"
            ),
            (ppl_lat.c.public_latitude if need_ppl_in_main else literal(None, Float)).label(
                "public_latitude"
            ),
            (ppl_lat.c.public_longitude if need_ppl_in_main else literal(None, Float)).label(
                "public_longitude"
            ),
            (ppl_lat.c.show_exact_location if need_ppl_in_main else literal(None, Boolean)).label(
                "show_exact_location"
            ),
            (ppl_lat.c.landmark if need_ppl_in_main else literal(None, Text)).label("landmark"),
        )
        .select_from(Property)
        .join(
            PropertyCategory,
            PropertyCategory.id == Property.category_id,
            isouter=property_ids is not None,
        )
        .where(
            *([Property.id == func.any(list(property_ids))] if property_ids is not None else []),
            Property.status == "approved",
            or_(
                func.current_setting("app.role", True) == "guest",
                func.dormiostay_is_eligible_owner(Property.owner_id).is_(True),
            ),
            *([Property.gender_policy == gender_policy] if gender_policy is not None else []),
            *([Property.verification_status == "verified"] if verified_only else []),
        )
    )

    if target_location_ids is not None or bbox is not None:
        cand_select = cand_select.join(ppl_lat, true()).outerjoin(
            Location, Location.id == ppl_lat.c.location_id
        )
        if target_location_ids is not None:
            cand_select = cand_select.where(
                ppl_lat.c.location_id == func.any(list(target_location_ids))
            )
        if bbox is not None:
            west, south, east, north = bbox
            cand_select = cand_select.where(
                ppl_lat.c.public_latitude.between(south, north),
                ppl_lat.c.public_longitude.between(west, east),
            )
    elif need_ppl_in_main:
        cand_select = cand_select.outerjoin(ppl_lat, true()).outerjoin(
            Location, Location.id == ppl_lat.c.location_id
        )

    candidates = cand_select.cte("candidates").prefix_with("MATERIALIZED")

    room_rent_lat = (
        select(
            func.min(RoomConfiguration.monthly_rent).label("starting_monthly_rent"),
        )
        .where(RoomConfiguration.property_id == candidates.c.prop_id, *room_conds)
        .lateral("room_rent_lat")
    )

    dist_expr: ColumnElement[float | None]
    if need_ppl_in_main and institution_coords is not None:
        inst_lat, inst_lon = institution_coords
        dlat = func.radians(candidates.c.public_latitude - inst_lat) / 2.0
        dlon = func.radians(candidates.c.public_longitude - inst_lon) / 2.0
        a_raw = func.pow(func.sin(dlat), 2) + (
            func.cos(func.radians(inst_lat))
            * func.cos(func.radians(candidates.c.public_latitude))
            * func.pow(func.sin(dlon), 2)
        )
        a_clamped = func.least(1.0, func.greatest(0.0, a_raw))
        haversine_sql = (
            EARTH_RADIUS_KM
            * 2.0
            * func.atan2(
                func.sqrt(a_clamped),
                func.sqrt(func.greatest(0.0, 1.0 - a_clamped)),
            )
        )
        dist_expr = case(
            (
                candidates.c.public_latitude.is_(None) | candidates.c.public_longitude.is_(None),
                None,
            ),
            else_=haversine_sql,
        )
    else:
        dist_expr = literal(None, Float)

    outer_conds: list[ColumnElement[bool]] = []
    if amenity_ids:
        unique_aids = list(dict.fromkeys(amenity_ids))
        outer_conds.append(
            cast(
                ColumnElement[bool],
                text(
                    "NOT EXISTS ("
                    "SELECT 1 FROM unnest(CAST(:req_amenity_ids AS uuid[])) AS req(aid) "
                    "WHERE NOT EXISTS ("
                    "SELECT 1 FROM public.property_amenities pa "
                    "WHERE pa.property_id = candidates.prop_id AND pa.amenity_id = req.aid"
                    ")"
                    ")"
                ).bindparams(
                    bindparam(
                        "req_amenity_ids", value=unique_aids, type_=ARRAY(PGUUID(as_uuid=True))
                    )
                ),
            )
        )

    stmt = (
        select(
            candidates.c.prop_id,
            candidates.c.category_name,
            candidates.c.location_id,
            candidates.c.location_name,
            candidates.c.public_address_text,
            candidates.c.public_latitude,
            candidates.c.public_longitude,
            candidates.c.show_exact_location,
            candidates.c.landmark,
            (
                room_rent_lat.c.starting_monthly_rent if need_rent_in_main else literal(None, Float)
            ).label("starting_monthly_rent"),
            dist_expr.label("distance_km"),
            func.count().over().label("total_count"),
        )
        .select_from(candidates)
        .where(*outer_conds)
    )

    if need_rent_in_main:
        stmt = stmt.outerjoin(room_rent_lat, text("true"))
        if has_room_filters:
            stmt = stmt.where(room_rent_lat.c.starting_monthly_rent.is_not(None))

    loc_score_col: ColumnElement[float] | None = None
    if location_scores:
        score_tv = (
            func.unnest(
                bindparam(
                    "loc_score_ids",
                    value=list(location_scores.keys()),
                    type_=ARRAY(PGUUID(as_uuid=True)),
                ),
                bindparam(
                    "loc_score_vals",
                    value=list(location_scores.values()),
                    type_=ARRAY(Float),
                ),
            )
            .table_valued("loc_id", "score", name="lscore")
            .render_derived()
        )
        stmt = stmt.outerjoin(score_tv, score_tv.c.loc_id == candidates.c.location_id)
        loc_score_col = score_tv.c.score

    verified_rank = case((candidates.c.verification_status == "verified", 0), else_=1)
    order_clauses: list[ColumnElement[Any]] = []
    if sort == "price_asc":
        order_clauses.extend(
            [
                room_rent_lat.c.starting_monthly_rent.asc().nulls_last(),
                candidates.c.published_at.desc().nulls_last(),
                candidates.c.updated_at.desc(),
                candidates.c.prop_id.asc(),
            ]
        )
    elif sort == "price_desc":
        order_clauses.extend(
            [
                room_rent_lat.c.starting_monthly_rent.desc().nulls_last(),
                candidates.c.published_at.desc().nulls_last(),
                candidates.c.updated_at.desc(),
                candidates.c.prop_id.asc(),
            ]
        )
    elif sort == "recent":
        order_clauses.extend(
            [
                candidates.c.updated_at.desc(),
                candidates.c.published_at.desc().nulls_last(),
                candidates.c.prop_id.asc(),
            ]
        )
    elif sort == "distance":
        order_clauses.extend(
            [
                dist_expr.asc().nulls_last(),
                verified_rank.asc(),
                candidates.c.published_at.desc().nulls_last(),
                candidates.c.prop_id.asc(),
            ]
        )
    else:
        if loc_score_col is not None:
            order_clauses.append(loc_score_col.desc().nulls_last())
        order_clauses.append(verified_rank.asc())
        if institution_coords is not None:
            order_clauses.append(dist_expr.asc().nulls_last())
        order_clauses.extend(
            [
                candidates.c.published_at.desc().nulls_last(),
                candidates.c.updated_at.desc(),
                candidates.c.prop_id.asc(),
            ]
        )

    stmt = stmt.order_by(*order_clauses).offset(offset).limit(page_size)
    page_rows = (await session.execute(stmt)).all()
    if not page_rows:
        if offset == 0:
            return [], 0
        count_stmt = (
            select(func.count(candidates.c.prop_id)).select_from(candidates).where(*outer_conds)
        )
        if has_room_filters:
            count_stmt = count_stmt.where(
                select(1)
                .where(RoomConfiguration.property_id == candidates.c.prop_id, *room_conds)
                .exists()
            )
        total = int((await session.scalar(count_stmt)) or 0)
        return [], total

    total = int(page_rows[0][11] or 0)
    page_pids = [cast(UUID, row[0]) for row in page_rows]
    props_by_id: dict[UUID, Property] = {
        p.id: p
        for p in (
            await session.scalars(
                select(Property)
                .options(
                    load_only(
                        Property.id,
                        Property.name,
                        Property.slug,
                        Property.category_id,
                        Property.gender_policy,
                        Property.verification_status,
                        Property.published_at,
                        Property.updated_at,
                        Property.last_availability_update_at,
                        raiseload=True,
                    )
                )
                .where(Property.id == func.any(page_pids))
            )
        ).all()
    }

    page_locs_by_pid: dict[
        UUID, tuple[UUID, str | None, str, float, float, bool, str | None, float | None]
    ] = {}
    if not need_ppl_in_main:
        # Load the 12 page locations one property at a time (unnest + LATERAL ... OFFSET 0).
        # With stale planner statistics, `property_id = ANY(...)` against the security-barrier
        # view scanned and Owner-eligibility-checked every approved property; the per-ID lookup
        # evaluates the unchanged view predicates only for the selected page rows.
        page_ids = (
            func.unnest(
                bindparam("page_location_pids", value=page_pids, type_=ARRAY(PGUUID(as_uuid=True)))
            )
            .table_valued("pid", name="page_ids")
            .render_derived()
        )
        page_ppl = (
            select(
                ppl.c.property_id,
                ppl.c.location_id,
                ppl.c.public_address_text,
                ppl.c.public_latitude,
                ppl.c.public_longitude,
                ppl.c.show_exact_location,
                ppl.c.landmark,
            )
            .where(ppl.c.property_id == page_ids.c.pid)
            .offset(0)
            .lateral("page_ppl")
        )
        inst_dist_expr: ColumnElement[float | None]
        if institution_coords is not None:
            inst_lat, inst_lon = institution_coords
            dlat = func.radians(page_ppl.c.public_latitude - inst_lat) / 2.0
            dlon = func.radians(page_ppl.c.public_longitude - inst_lon) / 2.0
            a_raw = func.pow(func.sin(dlat), 2) + (
                func.cos(func.radians(inst_lat))
                * func.cos(func.radians(page_ppl.c.public_latitude))
                * func.pow(func.sin(dlon), 2)
            )
            a_clamped = func.least(1.0, func.greatest(0.0, a_raw))
            inst_dist_expr = case(
                (
                    page_ppl.c.public_latitude.is_(None) | page_ppl.c.public_longitude.is_(None),
                    None,
                ),
                else_=(
                    EARTH_RADIUS_KM
                    * 2.0
                    * func.atan2(
                        func.sqrt(a_clamped),
                        func.sqrt(func.greatest(0.0, 1.0 - a_clamped)),
                    )
                ),
            )
        else:
            inst_dist_expr = literal(None, Float)
        loc_page_stmt = (
            select(
                page_ppl.c.property_id,
                page_ppl.c.location_id,
                Location.name,
                page_ppl.c.public_address_text,
                page_ppl.c.public_latitude,
                page_ppl.c.public_longitude,
                page_ppl.c.show_exact_location,
                page_ppl.c.landmark,
                inst_dist_expr,
            )
            .select_from(page_ids)
            .join(page_ppl, true())
            .outerjoin(Location, Location.id == page_ppl.c.location_id)
        )
        for l_row in (await session.execute(loc_page_stmt)).all():
            page_locs_by_pid[cast(UUID, l_row[0])] = (
                cast(UUID, l_row[1]),
                cast(str | None, l_row[2]),
                cast(str, l_row[3]),
                float(l_row[4]),
                float(l_row[5]),
                bool(l_row[6]),
                cast(str | None, l_row[7]),
                float(l_row[8]) if l_row[8] is not None else None,
            )

    match_case = and_(*room_conds) if has_room_filters else RoomConfiguration.is_active.is_(True)
    room_stats_stmt = (
        select(
            RoomConfiguration.property_id,
            func.coalesce(func.sum(RoomConfiguration.available_beds), 0).label("total_beds"),
            func.coalesce(func.sum(RoomConfiguration.available_beds).filter(match_case), 0).label(
                "matching_beds"
            ),
            func.array_agg(func.distinct(RoomConfiguration.sharing_type)).label("sharing_types"),
            func.min(RoomConfiguration.monthly_rent).filter(match_case).label("min_match_rent"),
        )
        .where(
            RoomConfiguration.property_id == func.any(page_pids),
            RoomConfiguration.is_active.is_(True),
        )
        .group_by(RoomConfiguration.property_id)
    )
    sharing_order = {"single": 0, "double": 1, "triple": 2, "four": 3}
    sharing_price_stmt = (
        select(
            RoomConfiguration.property_id,
            RoomConfiguration.sharing_type,
            func.min(RoomConfiguration.monthly_rent).label("min_rent"),
        )
        .where(
            RoomConfiguration.property_id == func.any(page_pids),
            RoomConfiguration.is_active.is_(True),
        )
        .group_by(RoomConfiguration.property_id, RoomConfiguration.sharing_type)
    )
    prices_by_pid: dict[UUID, list[tuple[str, int]]] = {pid: [] for pid in page_pids}
    for p_row in (await session.execute(sharing_price_stmt)).all():
        pid = cast(UUID, p_row[0])
        if p_row[2] is not None:
            prices_by_pid.setdefault(pid, []).append((str(p_row[1]), int(p_row[2])))
    for pid_prices in prices_by_pid.values():
        pid_prices.sort(key=lambda item: sharing_order.get(item[0], 99))

    stats_by_pid: dict[UUID, PublicSearchRoomStats] = {}
    min_rent_by_pid: dict[UUID, int | None] = {}
    for r_row in (await session.execute(room_stats_stmt)).all():
        pid = cast(UUID, r_row[0])
        sorted_sharing = sorted(
            [str(s) for s in (r_row[3] or [])],
            key=lambda s: sharing_order.get(s, 99),
        )
        stats_by_pid[pid] = PublicSearchRoomStats(
            total_available_beds=int(r_row[1] or 0),
            matching_available_beds=int(r_row[2] or 0),
            sharing_types=sorted_sharing,
            sharing_prices=prices_by_pid.get(pid, []),
        )
        min_rent_by_pid[pid] = int(r_row[4]) if r_row[4] is not None else None

    images_stmt = (
        select(PropertyImage.property_id, PropertyImage.url, PropertyImage.alt_text)
        .where(
            PropertyImage.property_id == func.any(page_pids),
            PropertyImage.is_active.is_(True),
        )
        .order_by(
            PropertyImage.property_id.asc(),
            PropertyImage.is_cover.desc(),
            PropertyImage.sort_order.asc(),
            PropertyImage.created_at.asc(),
        )
    )
    images_by_pid: dict[UUID, list[tuple[str, str]]] = {pid: [] for pid in page_pids}
    for c_row in (await session.execute(images_stmt)).all():
        pid = cast(UUID, c_row[0])
        pid_images = images_by_pid.setdefault(pid, [])
        if len(pid_images) < 8:
            pid_images.append((cast(str, c_row[1]), cast(str, c_row[2])))
    covers_by_pid: dict[UUID, tuple[str, str]] = {
        pid: imgs[0] for pid, imgs in images_by_pid.items() if imgs
    }

    amenities_stmt = (
        select(PropertyAmenity.property_id, Amenity.id, Amenity.name, Amenity.icon)
        .join(Amenity, Amenity.id == PropertyAmenity.amenity_id)
        .where(
            PropertyAmenity.property_id == func.any(page_pids),
            Amenity.is_active.is_(True),
        )
        .order_by(PropertyAmenity.property_id.asc(), Amenity.name.asc(), Amenity.id.asc())
    )
    amenities_by_pid: dict[UUID, list[tuple[UUID, str, str | None]]] = {
        pid: [] for pid in page_pids
    }
    for a_row in (await session.execute(amenities_stmt)).all():
        amenities_by_pid[cast(UUID, a_row[0])].append(
            (cast(UUID, a_row[1]), cast(str, a_row[2]), cast(str | None, a_row[3]))
        )

    empty_stats = PublicSearchRoomStats(
        total_available_beds=0, matching_available_beds=0, sharing_types=[]
    )
    results: list[PublicSearchRow] = []
    for row in page_rows:
        prop = props_by_id[cast(UUID, row[0])]
        if need_ppl_in_main:
            loc_id = cast(UUID | None, row[2])
            loc_name = cast(str | None, row[3])
            pub_addr = cast(str | None, row[4])
            pub_lat = cast(float | None, row[5])
            pub_lon = cast(float | None, row[6])
            show_exact = cast(bool | None, row[7])
            landmark = cast(str | None, row[8])
            dist_km = float(row[10]) if row[10] is not None else None
        else:
            page_loc = page_locs_by_pid.get(prop.id)
            if page_loc is not None:
                loc_id, loc_name, pub_addr, pub_lat, pub_lon, show_exact, landmark, dist_km = (
                    page_loc
                )
            else:
                loc_id = loc_name = pub_addr = pub_lat = pub_lon = show_exact = landmark = None
                dist_km = None

        starting_rent = (
            int(row[9])
            if need_rent_in_main and row[9] is not None
            else min_rent_by_pid.get(prop.id)
        )
        results.append(
            PublicSearchRow(
                prop=prop,
                category_name=cast(str, row[1]),
                location_id=loc_id,
                location_name=loc_name,
                public_address_text=pub_addr,
                public_latitude=pub_lat,
                public_longitude=pub_lon,
                show_exact_location=show_exact,
                landmark=landmark,
                starting_monthly_rent=starting_rent,
                distance_km=dist_km,
                room_stats=stats_by_pid.get(prop.id, empty_stats),
                cover_image=covers_by_pid.get(prop.id),
                images=images_by_pid.get(prop.id, []),
                amenities=amenities_by_pid.get(prop.id, []),
            )
        )
    return results, total
