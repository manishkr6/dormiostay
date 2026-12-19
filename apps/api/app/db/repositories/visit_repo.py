"""PostgreSQL repository for T-29 visit requests and append-only visit_events."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import func, insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Property, RoomConfiguration, Visit, VisitEvent


async def is_publicly_visible_property(session: AsyncSession, property_id: UUID) -> bool:
    """Return True iff the property is approved and owned by an eligible owner."""
    stmt = (
        select(Property.id)
        .where(
            Property.id == property_id,
            Property.status == "approved",
            text("public.dormiostay_is_eligible_owner(properties.owner_id) IS TRUE"),
        )
        .limit(1)
    )
    return (await session.scalar(stmt)) is not None


async def is_active_room_for_property(
    session: AsyncSession, property_id: UUID, room_configuration_id: UUID
) -> bool:
    """Return True iff the room configuration belongs to property_id and is active."""
    stmt = (
        select(RoomConfiguration.id)
        .where(
            RoomConfiguration.id == room_configuration_id,
            RoomConfiguration.property_id == property_id,
            RoomConfiguration.is_active.is_(True),
        )
        .limit(1)
    )
    return (await session.scalar(stmt)) is not None


async def insert_visit(
    session: AsyncSession,
    *,
    property_id: UUID,
    room_configuration_id: UUID | None,
    tenant_id: UUID,
    requested_datetime: datetime,
    message: str | None,
) -> Visit:
    """Insert a pending Visit inside the caller's transaction.

    The INSERT names only the columns the runtime role may insert (0011 column grant). A plain
    ORM `add()` would also send NULL for every unset nullable column (and `status`), which the
    least-privilege grant rejects. The server default supplies `status = 'pending'`. The 0011
    `record_visit_event` trigger writes the matching `create` event in the same statement (D7).
    """
    visit: Visit = (
        await session.scalars(
            insert(Visit)
            .values(
                id=uuid4(),
                property_id=property_id,
                room_configuration_id=room_configuration_id,
                tenant_id=tenant_id,
                requested_datetime=requested_datetime,
                message=message,
            )
            .returning(Visit)
        )
    ).one()
    return visit


async def get_visit_for_update(session: AsyncSession, visit_id: UUID) -> Visit | None:
    """Lock and return a visible Visit row with FOR UPDATE."""
    stmt = select(Visit).where(Visit.id == visit_id).with_for_update()
    result: Visit | None = await session.scalar(stmt)
    return result


async def bind_visit_event_note(session: AsyncSession, note: str | None) -> None:
    """Bind the optional note for the next visit status change in this transaction.

    The runtime role cannot insert `visit_events`; the 0011 `record_visit_event` trigger writes
    the event for the status change, reading and clearing this transaction-local binding (D7).
    """
    await session.execute(
        text("SELECT set_config('app.visit_event_note', :note, true)"),
        {"note": note or ""},
    )


async def fetch_visit_details_by_ids(
    session: AsyncSession, visit_ids: list[UUID]
) -> dict[UUID, dict[str, Any]]:
    """Fetch property metadata, participant contact projection, and events for visible visits.

    Returns one entry per visit the caller can read. A tenant keeps their visit after its listing
    stops being visible to them; the listing's name, slug and room type, and the Owner's phone,
    are then None. `p` is read under the caller's own RLS, so it decides that visibility.
    """
    if not visit_ids:
        return {}

    rows = (
        await session.execute(
            text("""
                SELECT
                    v.id AS visit_id,
                    p.name AS property_name,
                    p.slug AS property_slug,
                    rc.sharing_type AS room_sharing_type,
                    CASE WHEN p.id IS NOT NULL THEN vp.owner_phone END AS owner_phone,
                    vp.tenant_name AS tenant_name
                FROM public.visits v
                LEFT JOIN public.properties p ON p.id = v.property_id
                LEFT JOIN public.room_configurations rc ON rc.id = v.room_configuration_id
                LEFT JOIN LATERAL public.dormiostay_visit_participants(v.id) vp ON true
                WHERE v.id = ANY(:visit_ids)
            """),
            {"visit_ids": visit_ids},
        )
    ).mappings()

    details: dict[UUID, dict[str, Any]] = {
        row["visit_id"]: {
            "property_name": row["property_name"],
            "property_slug": row["property_slug"],
            "room_sharing_type": row["room_sharing_type"],
            "owner_phone": row["owner_phone"],
            "tenant_name": row["tenant_name"],
            "events": [],
        }
        for row in rows
    }

    event_stmt = (
        select(VisitEvent)
        .where(VisitEvent.visit_id.in_(visit_ids))
        .order_by(VisitEvent.created_at.asc(), VisitEvent.id.asc())
    )
    events = (await session.scalars(event_stmt)).all()
    for ev in events:
        if ev.visit_id in details:
            details[ev.visit_id]["events"].append(ev)

    return details


async def list_visits(
    session: AsyncSession,
    *,
    status_filter: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[Visit], int]:
    """List visits visible under caller RLS, newest first, with total count."""
    base_where = []
    if status_filter is not None:
        base_where.append(Visit.status == status_filter)

    total = (await session.scalar(select(func.count(Visit.id)).where(*base_where))) or 0
    stmt = (
        select(Visit)
        .where(*base_where)
        .order_by(Visit.created_at.desc(), Visit.id.desc())
        .limit(limit)
        .offset(offset)
    )
    visits = list((await session.scalars(stmt)).all())
    return visits, int(total)
