"""PostgreSQL repository for T-23 Owner dashboard reads and atomic availability updates."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Date, cast, func, insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    AuditLog,
    ListingDailyView,
    Property,
    PropertyImage,
    PropertyLocation,
    RoomConfiguration,
    Visit,
)
from app.db.session import set_session_identity

STALE_AVAILABILITY_DAYS = 14
ATTENTION_ITEM_LIMIT = 25


async def get_owner_listing_counts(session: AsyncSession, owner_id: UUID) -> dict[str, int]:
    """Return real per-status property counts for the authenticated Owner."""
    stmt = (
        select(Property.status, func.count(Property.id))
        .where(Property.owner_id == owner_id)
        .group_by(Property.status)
    )
    rows = (await session.execute(stmt)).all()
    counts: dict[str, int] = {
        "draft": 0,
        "pending_review": 0,
        "changes_requested": 0,
        "approved": 0,
        "rejected": 0,
        "suspended": 0,
        "archived": 0,
    }
    total = 0
    for status_val, cnt in rows:
        cnt_int = int(cnt)
        if status_val in counts:
            counts[status_val] = cnt_int
        total += cnt_int
    counts["total"] = total
    return counts


async def get_owner_pending_visit_count(session: AsyncSession, owner_id: UUID) -> int:
    """Return total pending visit requests across all properties owned by owner_id."""
    stmt = (
        select(func.count(Visit.id))
        .join(Property, Property.id == Visit.property_id)
        .where(Property.owner_id == owner_id, Visit.status == "pending")
    )
    return int((await session.scalar(stmt)) or 0)


async def list_stale_availability_attention(
    session: AsyncSession, owner_id: UUID, cutoff: datetime
) -> list[tuple[UUID, str, datetime | None]]:
    """Return bounded approved listings with null or >14-day-old availability."""
    stmt = (
        select(Property.id, Property.name, Property.last_availability_update_at)
        .where(
            Property.owner_id == owner_id,
            Property.status == "approved",
            (Property.last_availability_update_at.is_(None))
            | (Property.last_availability_update_at < cutoff),
        )
        .order_by(
            Property.last_availability_update_at.asc().nulls_first(),
            Property.updated_at.desc(),
        )
        .limit(ATTENTION_ITEM_LIMIT)
    )
    return [(r[0], r[1], r[2]) for r in (await session.execute(stmt)).all()]


async def list_pending_visits_attention(
    session: AsyncSession, owner_id: UUID
) -> list[tuple[UUID, str, int]]:
    """Return bounded properties with pending visit requests, highest count first."""
    cnt = func.count(Visit.id).label("pending_count")
    stmt = (
        select(Property.id, Property.name, cnt)
        .join(Visit, Visit.property_id == Property.id)
        .where(Property.owner_id == owner_id, Visit.status == "pending")
        .group_by(Property.id, Property.name)
        .order_by(cnt.desc(), Property.name.asc())
        .limit(ATTENTION_ITEM_LIMIT)
    )
    return [(r[0], r[1], int(r[2])) for r in (await session.execute(stmt)).all()]


async def list_changes_requested_attention(
    session: AsyncSession, owner_id: UUID
) -> list[tuple[UUID, str, str | None]]:
    """Return bounded changes_requested listings for the Owner."""
    stmt = (
        select(Property.id, Property.name, Property.review_notes)
        .where(Property.owner_id == owner_id, Property.status == "changes_requested")
        .order_by(Property.reviewed_at.desc().nulls_last(), Property.updated_at.desc())
        .limit(ATTENTION_ITEM_LIMIT)
    )
    return [(r[0], r[1], r[2]) for r in (await session.execute(stmt)).all()]


async def list_owner_dashboard_properties(
    session: AsyncSession,
    owner_id: UUID,
    *,
    limit: int,
    offset: int,
    property_id: UUID | None = None,
) -> list[tuple[Property, str | None]]:
    """Return one page of Owner properties (or the one selected) with public_address_text."""
    stmt = (
        select(Property, PropertyLocation.public_address_text)
        .outerjoin(PropertyLocation, PropertyLocation.property_id == Property.id)
        .where(Property.owner_id == owner_id)
        .order_by(Property.updated_at.desc(), Property.id.asc())
        .limit(limit)
        .offset(offset)
    )
    if property_id is not None:
        stmt = stmt.where(Property.id == property_id)
    return [(r[0], r[1]) for r in (await session.execute(stmt)).all()]


async def list_active_rooms_for_properties(
    session: AsyncSession, owner_id: UUID, property_ids: list[UUID]
) -> dict[UUID, list[RoomConfiguration]]:
    """Batch-load active rooms for those of property_ids that owner_id owns.

    Approved listings of other Owners are publicly readable under RLS, so ownership is
    correlated here rather than assumed from the caller's ids.
    """
    if not property_ids:
        return {}
    stmt = (
        select(RoomConfiguration)
        .join(Property, Property.id == RoomConfiguration.property_id)
        .where(
            Property.owner_id == owner_id,
            RoomConfiguration.property_id.in_(property_ids),
            RoomConfiguration.is_active.is_(True),
        )
        .order_by(RoomConfiguration.monthly_rent.asc(), RoomConfiguration.created_at.asc())
    )
    rooms = (await session.scalars(stmt)).all()
    grouped: dict[UUID, list[RoomConfiguration]] = {pid: [] for pid in property_ids}
    for room in rooms:
        grouped.setdefault(room.property_id, []).append(room)
    return grouped


async def get_pending_visit_counts_for_properties(
    session: AsyncSession, owner_id: UUID, property_ids: list[UUID]
) -> dict[UUID, int]:
    """Batch-load pending visit counts for those of property_ids that owner_id owns."""
    if not property_ids:
        return {}
    stmt = (
        select(Visit.property_id, func.count(Visit.id))
        .join(Property, Property.id == Visit.property_id)
        .where(
            Property.owner_id == owner_id,
            Visit.property_id.in_(property_ids),
            Visit.status == "pending",
        )
        .group_by(Visit.property_id)
    )
    rows = (await session.execute(stmt)).all()
    return {r[0]: int(r[1]) for r in rows}


async def get_cover_image_urls(
    session: AsyncSession, owner_id: UUID, property_ids: list[UUID]
) -> dict[UUID, str]:
    """Batch-load the active cover photo of those of property_ids that owner_id owns."""
    if not property_ids:
        return {}
    stmt = (
        select(PropertyImage.property_id, PropertyImage.url)
        .join(Property, Property.id == PropertyImage.property_id)
        .where(
            Property.owner_id == owner_id,
            PropertyImage.property_id.in_(property_ids),
            PropertyImage.is_cover.is_(True),
            PropertyImage.is_active.is_(True),
        )
    )
    return {r[0]: r[1] for r in (await session.execute(stmt)).all()}


async def get_daily_view_totals(
    session: AsyncSession, owner_id: UUID, first_day: date, last_day: date
) -> dict[date, int]:
    """Return views per IST day over all listings of owner_id; days without views are absent."""
    stmt = (
        select(ListingDailyView.view_date, func.sum(ListingDailyView.view_count))
        .join(Property, Property.id == ListingDailyView.property_id)
        .where(
            Property.owner_id == owner_id,
            ListingDailyView.view_date.between(first_day, last_day),
        )
        .group_by(ListingDailyView.view_date)
    )
    return {r[0]: int(r[1]) for r in (await session.execute(stmt)).all()}


async def get_property_view_totals(
    session: AsyncSession, owner_id: UUID, first_day: date, last_day: date
) -> list[tuple[UUID, int]]:
    """Return views per listing of owner_id in the period, most viewed first."""
    total = func.sum(ListingDailyView.view_count)
    stmt = (
        select(ListingDailyView.property_id, total)
        .join(Property, Property.id == ListingDailyView.property_id)
        .where(
            Property.owner_id == owner_id,
            ListingDailyView.view_date.between(first_day, last_day),
        )
        .group_by(ListingDailyView.property_id)
        .order_by(total.desc(), ListingDailyView.property_id)
    )
    return [(r[0], int(r[1])) for r in (await session.execute(stmt)).all()]


async def get_daily_visit_totals(
    session: AsyncSession, owner_id: UUID, start: datetime, end: datetime
) -> list[tuple[date, UUID, int]]:
    """Visit requests per IST day of creation and listing in [start, end), whatever their status."""
    day = cast(func.timezone("Asia/Kolkata", Visit.created_at), Date).label("day")
    stmt = (
        select(day, Visit.property_id, func.count(Visit.id))
        .join(Property, Property.id == Visit.property_id)
        .where(Property.owner_id == owner_id, Visit.created_at >= start, Visit.created_at < end)
        .group_by(day, Visit.property_id)
    )
    return [(r[0], r[1], int(r[2])) for r in (await session.execute(stmt)).all()]


async def get_owned_room_property_id(
    session: AsyncSession, room_id: UUID, owner_id: UUID
) -> UUID | None:
    """Resolve parent property_id for an owned active room without acquiring locks."""
    stmt = (
        select(RoomConfiguration.property_id)
        .join(Property, Property.id == RoomConfiguration.property_id)
        .where(
            RoomConfiguration.id == room_id,
            RoomConfiguration.is_active.is_(True),
            Property.owner_id == owner_id,
        )
        .limit(1)
    )
    result: UUID | None = await session.scalar(stmt)
    return result


async def get_owned_active_room(
    session: AsyncSession, property_id: UUID, room_id: UUID, owner_id: UUID
) -> RoomConfiguration | None:
    """Read an owned active room after the parent Property FOR UPDATE lock is held."""
    stmt = (
        select(RoomConfiguration)
        .join(Property, Property.id == RoomConfiguration.property_id)
        .where(
            RoomConfiguration.id == room_id,
            RoomConfiguration.property_id == property_id,
            RoomConfiguration.is_active.is_(True),
            Property.owner_id == owner_id,
        )
        .execution_options(populate_existing=True)
    )
    result: RoomConfiguration | None = await session.scalar(stmt)
    return result


async def apply_room_availability_update(
    session: AsyncSession,
    *,
    owner_id: UUID,
    property_id: UUID,
    room: RoomConfiguration,
    available_beds: int,
    expected_updated_at_iso: str,
    client_ip: str | None = None,
) -> tuple[RoomConfiguration, Property]:
    """Atomically write the audit row and trigger-enforced availability/freshness update."""
    event_id = uuid4()
    binding = f"{owner_id}/{room.id}/{event_id}"
    before: dict[str, Any] = {
        "property_id": str(property_id),
        "available_beds": room.available_beds,
        "total_beds": room.total_beds,
        "expected_updated_at": expected_updated_at_iso,
    }
    after: dict[str, Any] = {
        "property_id": str(property_id),
        "available_beds": available_beds,
    }
    await session.execute(
        text("SELECT pg_catalog.set_config('app.availability_update', :binding, true)"),
        {"binding": binding},
    )
    await set_session_identity(session, role="system", user_id=None)
    try:
        await session.execute(
            insert(AuditLog)
            .values(
                id=event_id,
                actor_id=owner_id,
                action="room.availability_updated",
                target_type="room_configuration",
                target_id=room.id,
                before=before,
                after=after,
                ip=client_ip,
            )
            .inline()
        )
    except BaseException:
        await session.rollback()
        raise
    else:
        await set_session_identity(session, role="owner", user_id=owner_id)

    await session.refresh(room)
    refreshed_prop = await session.scalar(select(Property).where(Property.id == property_id))
    assert refreshed_prop is not None
    await session.refresh(refreshed_prop)
    return room, refreshed_prop


def stale_cutoff(now: datetime) -> datetime:
    """Return the UTC cutoff for strictly older than 14 days."""
    return now - timedelta(days=STALE_AVAILABILITY_DAYS)
