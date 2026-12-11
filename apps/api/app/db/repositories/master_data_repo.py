"""SQLAlchemy repository for T-15 master data and transactional audit logging."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import func, insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Amenity, AuditLog, Institution, Location, PropertyCategory
from app.db.session import set_session_identity


async def lock_catalog_writes(session: AsyncSession) -> None:
    """Serialize low-volume Admin and seed mutations before reading catalog state."""
    await session.execute(text("SELECT pg_advisory_xact_lock(145113, 15)"))


async def child_location_types(session: AsyncSession, parent_id: UUID) -> list[str]:
    stmt = select(Location.type).where(Location.parent_id == parent_id).distinct()
    return list((await session.scalars(stmt)).all())


async def list_locations(session: AsyncSession, *, active_only: bool) -> list[Location]:
    stmt = select(Location).order_by(
        Location.display_order.asc(), Location.name.asc(), Location.id.asc()
    )
    if active_only:
        stmt = stmt.where(Location.is_active.is_(True))
    return list((await session.execute(stmt)).scalars().all())


async def get_location_by_id(
    session: AsyncSession, location_id: UUID, *, for_update: bool = False
) -> Location | None:
    stmt = select(Location).where(Location.id == location_id)
    if for_update:
        stmt = stmt.with_for_update()
    return (await session.execute(stmt)).scalar_one_or_none()


async def find_duplicate_location(
    session: AsyncSession,
    *,
    name: str,
    loc_type: str,
    parent_id: UUID | None,
    exclude_id: UUID | None = None,
) -> Location | None:
    stmt = select(Location).where(
        func.lower(Location.name) == name.lower(),
        Location.type == loc_type,
        Location.parent_id.is_(None) if parent_id is None else Location.parent_id == parent_id,
    )
    if exclude_id is not None:
        stmt = stmt.where(Location.id != exclude_id)
    return (await session.execute(stmt)).scalar_one_or_none()


async def list_institutions(session: AsyncSession, *, active_only: bool) -> list[Institution]:
    stmt = select(Institution).order_by(Institution.name.asc(), Institution.id.asc())
    if active_only:
        stmt = stmt.where(Institution.is_active.is_(True))
    return list((await session.execute(stmt)).scalars().all())


async def get_institution_by_id(
    session: AsyncSession, institution_id: UUID, *, for_update: bool = False
) -> Institution | None:
    stmt = select(Institution).where(Institution.id == institution_id)
    if for_update:
        stmt = stmt.with_for_update()
    return (await session.execute(stmt)).scalar_one_or_none()


async def find_duplicate_institution(
    session: AsyncSession,
    *,
    name: str,
    location_id: UUID,
    exclude_id: UUID | None = None,
) -> Institution | None:
    stmt = select(Institution).where(
        func.lower(Institution.name) == name.lower(),
        Institution.location_id == location_id,
    )
    if exclude_id is not None:
        stmt = stmt.where(Institution.id != exclude_id)
    return (await session.execute(stmt)).scalar_one_or_none()


async def list_amenities(session: AsyncSession, *, active_only: bool) -> list[Amenity]:
    stmt = select(Amenity).order_by(Amenity.name.asc(), Amenity.id.asc())
    if active_only:
        stmt = stmt.where(Amenity.is_active.is_(True))
    return list((await session.execute(stmt)).scalars().all())


async def get_amenity_by_id(
    session: AsyncSession, amenity_id: UUID, *, for_update: bool = False
) -> Amenity | None:
    stmt = select(Amenity).where(Amenity.id == amenity_id)
    if for_update:
        stmt = stmt.with_for_update()
    return (await session.execute(stmt)).scalar_one_or_none()


async def find_duplicate_amenity(
    session: AsyncSession, *, name: str, exclude_id: UUID | None = None
) -> Amenity | None:
    stmt = select(Amenity).where(func.lower(Amenity.name) == name.lower())
    if exclude_id is not None:
        stmt = stmt.where(Amenity.id != exclude_id)
    return (await session.execute(stmt)).scalar_one_or_none()


async def list_property_categories(
    session: AsyncSession, *, active_only: bool
) -> list[PropertyCategory]:
    stmt = select(PropertyCategory).order_by(PropertyCategory.name.asc(), PropertyCategory.id.asc())
    if active_only:
        stmt = stmt.where(PropertyCategory.is_active.is_(True))
    return list((await session.execute(stmt)).scalars().all())


async def get_property_category_by_id(
    session: AsyncSession, category_id: UUID, *, for_update: bool = False
) -> PropertyCategory | None:
    stmt = select(PropertyCategory).where(PropertyCategory.id == category_id)
    if for_update:
        stmt = stmt.with_for_update()
    return (await session.execute(stmt)).scalar_one_or_none()


async def find_duplicate_property_category(
    session: AsyncSession, *, name: str, exclude_id: UUID | None = None
) -> PropertyCategory | None:
    stmt = select(PropertyCategory).where(func.lower(PropertyCategory.name) == name.lower())
    if exclude_id is not None:
        stmt = stmt.where(PropertyCategory.id != exclude_id)
    return (await session.execute(stmt)).scalar_one_or_none()


async def append_master_data_audit(
    session: AsyncSession,
    *,
    actor_id: UUID,
    action: str,
    target_type: str,
    target_id: UUID,
    before: dict[str, Any] | None,
    after: dict[str, Any] | None,
    ip: str | None,
    seed: bool = False,
) -> None:
    """Append an audit log row in the same transaction under system RLS identity."""
    await set_session_identity(session, role="system", user_id=None)
    await session.execute(
        insert(AuditLog)
        .inline()
        .values(
            actor_id=None if seed else actor_id,
            action=action,
            target_type=target_type,
            target_id=target_id,
            before=before,
            after=after,
            ip=ip,
        )
    )
    # On failure the caller rolls back, clearing both transaction-local settings.
    await set_session_identity(session, role="admin", user_id=actor_id)
