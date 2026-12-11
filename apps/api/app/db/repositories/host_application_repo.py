"""PostgreSQL repository helpers for T-16 host applications and verification documents."""

from __future__ import annotations

from typing import Any, cast
from uuid import UUID, uuid4

from sqlalchemy import insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AuditLog, HostApplication, Location, VerificationDocument
from app.db.session import set_session_identity


async def acquire_owner_application_lock(session: AsyncSession, owner_id: UUID) -> None:
    """Serialize concurrent host-application writes for the same owner within a transaction."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:lock_key))"),
        {"lock_key": f"host_application:{owner_id}"},
    )


async def get_by_owner_id(
    session: AsyncSession,
    owner_id: UUID,
    *,
    for_update: bool = False,
) -> HostApplication | None:
    stmt = select(HostApplication).where(HostApplication.owner_id == owner_id)
    if for_update:
        stmt = stmt.with_for_update()
    return cast(HostApplication | None, await session.scalar(stmt))


async def get_status_by_owner_id(session: AsyncSession, owner_id: UUID) -> str | None:
    stmt = select(HostApplication.status).where(HostApplication.owner_id == owner_id).limit(1)
    return cast(str | None, await session.scalar(stmt))


async def list_documents_by_application_id(
    session: AsyncSession, application_id: UUID
) -> list[VerificationDocument]:
    stmt = (
        select(VerificationDocument)
        .where(VerificationDocument.application_id == application_id)
        .order_by(VerificationDocument.created_at.asc(), VerificationDocument.id.asc())
    )
    return list((await session.scalars(stmt)).all())


async def get_active_location_by_id(session: AsyncSession, location_id: UUID) -> Location | None:
    stmt = select(Location).where(Location.id == location_id, Location.is_active.is_(True))
    return cast(Location | None, await session.scalar(stmt))


async def get_document_by_storage_key(
    session: AsyncSession, storage_key: str
) -> VerificationDocument | None:
    stmt = select(VerificationDocument).where(VerificationDocument.storage_key == storage_key)
    return cast(VerificationDocument | None, await session.scalar(stmt))


async def insert_audit_as_system(
    session: AsyncSession,
    *,
    actor_id: UUID,
    action: str,
    target_type: str,
    target_id: UUID,
    before: dict[str, Any] | None,
    after: dict[str, Any] | None,
    reason: str | None = None,
    ip: str | None = None,
) -> None:
    """Write an audit_logs row under system RLS context inside the enclosing transaction."""
    await set_session_identity(session, role="system", user_id=None)
    await session.execute(
        insert(AuditLog)
        .values(
            id=uuid4(),
            actor_id=actor_id,
            action=action,
            target_type=target_type,
            target_id=target_id,
            before=before,
            after=after,
            reason=reason,
            ip=ip,
        )
        .inline()
    )
    await set_session_identity(session, role="owner", user_id=actor_id)
