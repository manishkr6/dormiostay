"""PostgreSQL repository helpers for T-28 saved properties (tenant bookmarks).

Every statement runs under the caller's transaction-local tenant identity; the forced RLS
policies on `saved_properties` already restrict rows to that tenant, and each query also names
the tenant explicitly so a context mistake can only ever return fewer rows, never another
tenant's.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import cast
from uuid import UUID

from sqlalchemy import DateTime, column, func, select, table, text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Property
from app.db.repositories.property_repo import public_visibility_clause

SAVED_PROPERTIES = table(
    "saved_properties",
    column("user_id", PGUUID(as_uuid=True)),
    column("property_id", PGUUID(as_uuid=True)),
    column("saved_at", DateTime(timezone=True)),
)

# Only the key columns are inserted; `saved_at` is always the server default (the runtime INSERT
# grant covers only these two columns). ON CONFLICT keeps a duplicate insert harmless even if the
# caller's serialization were bypassed.
_INSERT_SAVED_SQL = text(
    """
    INSERT INTO public.saved_properties (user_id, property_id)
    VALUES (CAST(:user_id AS uuid), CAST(:property_id AS uuid))
    ON CONFLICT (user_id, property_id) DO NOTHING
    """
)


async def acquire_tenant_saved_lock(session: AsyncSession, user_id: UUID) -> None:
    """Serialize one tenant's concurrent saves until commit (limit check plus insert)."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:lock_key))"),
        {"lock_key": f"saved_properties:{user_id}"},
    )


async def is_publicly_visible(session: AsyncSession, property_id: UUID) -> bool:
    """True when the listing passes the authoritative public visibility predicate."""
    found = await session.scalar(
        select(Property.id).where(Property.id == property_id, public_visibility_clause())
    )
    return found is not None


async def list_publicly_visible_ids(
    session: AsyncSession, property_ids: Sequence[UUID]
) -> set[UUID]:
    """Return the subset of `property_ids` that is publicly visible (T-27 detail parity)."""
    if not property_ids:
        return set()
    rows = await session.scalars(
        select(Property.id).where(
            Property.id == func.any(list(property_ids)), public_visibility_clause()
        )
    )
    return set(rows.all())


async def is_saved(session: AsyncSession, user_id: UUID, property_id: UUID) -> bool:
    found = await session.scalar(
        select(SAVED_PROPERTIES.c.property_id).where(
            SAVED_PROPERTIES.c.user_id == user_id,
            SAVED_PROPERTIES.c.property_id == property_id,
        )
    )
    return found is not None


async def count_saved(session: AsyncSession, user_id: UUID) -> int:
    total = await session.scalar(
        select(func.count())
        .select_from(SAVED_PROPERTIES)
        .where(SAVED_PROPERTIES.c.user_id == user_id)
    )
    return int(total or 0)


async def insert_saved(session: AsyncSession, user_id: UUID, property_id: UUID) -> bool:
    """Insert one bookmark; returns False when it already existed."""
    result = await session.execute(
        _INSERT_SAVED_SQL, {"user_id": str(user_id), "property_id": str(property_id)}
    )
    return bool(getattr(result, "rowcount", 0))


async def delete_saved(session: AsyncSession, user_id: UUID, property_id: UUID) -> bool:
    """Delete one bookmark whatever the listing's state; returns False when none existed."""
    result = await session.execute(
        SAVED_PROPERTIES.delete().where(
            SAVED_PROPERTIES.c.user_id == user_id,
            SAVED_PROPERTIES.c.property_id == property_id,
        )
    )
    return bool(getattr(result, "rowcount", 0))


async def list_saved(session: AsyncSession, user_id: UUID) -> list[tuple[UUID, datetime]]:
    """All of a tenant's bookmarks, newest first; ties break on the property id."""
    rows = await session.execute(
        select(SAVED_PROPERTIES.c.property_id, SAVED_PROPERTIES.c.saved_at)
        .where(SAVED_PROPERTIES.c.user_id == user_id)
        .order_by(SAVED_PROPERTIES.c.saved_at.desc(), SAVED_PROPERTIES.c.property_id.asc())
    )
    return [(cast(UUID, row[0]), cast(datetime, row[1])) for row in rows.all()]
