"""PostgreSQL repository helpers for T-16 host applications and verification documents."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Literal, cast
from uuid import UUID, uuid4

from sqlalchemy import func, insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AuditLog, HostApplication, Location, User, VerificationDocument
from app.db.repositories import session_repo
from app.db.session import set_session_identity
from app.services import email_service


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
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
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
    event_id: UUID | None = None,
    restore_role: Literal["owner", "admin"] = "owner",
) -> None:
    """Write an audit_logs row under system RLS context inside the enclosing transaction."""
    await set_session_identity(session, role="system", user_id=None)
    try:
        await session.execute(
            insert(AuditLog)
            .values(
                id=event_id or uuid4(),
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
    except BaseException:
        await session.rollback()
        raise
    else:
        await set_session_identity(session, role=restore_role, user_id=actor_id)


async def queue_email_as_system(
    session: AsyncSession,
    *,
    actor_id: UUID,
    recipient: str,
    subject: str,
    html_content: str,
    text_content: str,
    recipient_name: str | None = None,
    tags: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
    restore_role: Literal["tenant", "owner", "admin"] = "admin",
) -> UUID:
    """Queue a transactional outbox email under system RLS context inside the transaction."""
    await set_session_identity(session, role="system", user_id=None)
    item = email_service.queue_email(
        session,
        recipient=recipient,
        subject=subject,
        html_content=html_content,
        text_content=text_content,
        recipient_name=recipient_name,
        tags=tags,
        metadata=metadata,
    )
    await session.flush()
    await set_session_identity(session, role=restore_role, user_id=actor_id)
    return item.id


async def revoke_sessions_as_system(
    session: AsyncSession,
    *,
    actor_id: UUID,
    owner_id: UUID,
    reason: str = "admin_suspended",
    restore_role: Literal["owner", "admin"] = "admin",
) -> int:
    """Revoke all active sessions for a suspended owner under system RLS context."""
    await set_session_identity(session, role="system", user_id=None)
    try:
        revoked = await session_repo.revoke_all_user_sessions(
            session, owner_id, revoked_at=datetime.now(UTC), reason=reason
        )
    except BaseException:
        await session.rollback()
        raise
    else:
        await set_session_identity(session, role=restore_role, user_id=actor_id)

    return revoked


async def list_admin_applications(
    session: AsyncSession,
    *,
    status_filter: str | None,
    page: int,
    page_size: int,
) -> tuple[list[tuple[HostApplication, User, int]], int]:
    """List host applications for Admin review with deterministic ordering."""
    doc_counts = (
        select(
            VerificationDocument.application_id.label("application_id"),
            func.count(VerificationDocument.id).label("doc_count"),
        )
        .group_by(VerificationDocument.application_id)
        .subquery()
    )

    count_stmt = select(func.count(HostApplication.id))
    stmt = (
        select(
            HostApplication,
            User,
            func.coalesce(doc_counts.c.doc_count, 0).label("doc_count"),
        )
        .join(User, User.id == HostApplication.owner_id)
        .outerjoin(doc_counts, doc_counts.c.application_id == HostApplication.id)
    )
    if status_filter is not None:
        count_stmt = count_stmt.where(HostApplication.status == status_filter)
        stmt = stmt.where(HostApplication.status == status_filter)

    total = int(await session.scalar(count_stmt) or 0)
    stmt = (
        stmt.order_by(HostApplication.updated_at.desc(), HostApplication.id.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = [(row[0], row[1], int(row[2])) for row in (await session.execute(stmt)).all()]
    return rows, total


async def get_owner_id_by_application_id(
    session: AsyncSession, application_id: UUID
) -> UUID | None:
    """Fetch only the owner_id scalar for lock ordering without populating the ORM identity map."""
    stmt = select(HostApplication.owner_id).where(HostApplication.id == application_id).limit(1)
    return cast(UUID | None, await session.scalar(stmt))


async def get_admin_application_by_id(
    session: AsyncSession,
    application_id: UUID,
    *,
    for_update: bool = False,
) -> tuple[HostApplication, User] | None:
    """Fetch a host application and its owner user for Admin review."""
    stmt = (
        select(HostApplication, User)
        .join(User, User.id == HostApplication.owner_id)
        .where(HostApplication.id == application_id)
    )
    if for_update:
        stmt = stmt.with_for_update(of=HostApplication).execution_options(populate_existing=True)
    row = (await session.execute(stmt)).first()
    if row is None:
        return None
    return cast(HostApplication, row[0]), cast(User, row[1])


async def get_account_for_update(
    session: AsyncSession, user_id: UUID, *, roles: tuple[str, ...]
) -> User | None:
    """Lock a Tenant or Owner row for suspension or reactivation.

    NO KEY UPDATE still serializes with login (FOR UPDATE) and other status changes, but lets a
    concurrent decision insert a notification for this user without a deadlock.
    """
    stmt = (
        select(User)
        .where(User.id == user_id, User.role.in_(roles))
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )
    return cast(User | None, await session.scalar(stmt))


async def get_verification_document_by_id(
    session: AsyncSession, document_id: UUID
) -> VerificationDocument | None:
    """Fetch a verification document record by ID."""
    stmt = (
        select(VerificationDocument)
        .join(HostApplication, HostApplication.id == VerificationDocument.application_id)
        .where(
            VerificationDocument.id == document_id,
            HostApplication.status.in_(("submitted", "needs_info")),
        )
        .with_for_update(read=True, of=HostApplication)
    )
    return cast(VerificationDocument | None, await session.scalar(stmt))
