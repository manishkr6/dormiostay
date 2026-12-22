"""PostgreSQL repository for T-31 notifications and Admin status-only email summary."""

from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Notification
from app.db.repositories import visit_repo
from app.db.session import set_session_identity


async def insert_notification_as_system(
    session: AsyncSession,
    *,
    actor_id: UUID | None,
    restore_role: Literal["tenant", "owner", "admin", "system"],
    user_id: UUID,
    event_type: str,
    title: str,
    body: str,
    link: str | None = None,
    property_id: UUID | None = None,
    email_outbox_id: UUID | None = None,
    dedupe_key: str | None = None,
) -> UUID | None:
    """Insert a notification under system RLS context inside the caller's transaction.

    Uses ON CONFLICT (dedupe_key) DO NOTHING when dedupe_key is provided so retries or
    idempotent paths never create duplicate notifications.
    """
    await set_session_identity(session, role="system", user_id=None)
    stmt = pg_insert(Notification).values(
        user_id=user_id,
        type=event_type,
        title=title,
        body=body,
        link=link,
        property_id=property_id,
        email_outbox_id=email_outbox_id,
        dedupe_key=dedupe_key,
    )
    if dedupe_key is not None:
        stmt = stmt.on_conflict_do_nothing(
            index_elements=[Notification.dedupe_key],
            index_where=Notification.dedupe_key.is_not(None),
        )
    inserted_id: UUID | None = await session.scalar(stmt.returning(Notification.id))
    await set_session_identity(session, role=restore_role, user_id=actor_id)
    return inserted_id


async def fetch_visit_notification_context(
    session: AsyncSession,
    *,
    actor_id: UUID,
    restore_role: Literal["tenant", "owner"],
    visit_id: UUID,
    property_id: UUID,
    tenant_id: UUID,
) -> dict[str, object] | None:
    """Fetch owner/tenant emails, names, property name, and tenant visibility under system RLS."""
    await set_session_identity(session, role="system", user_id=None)
    try:
        row = (
            (
                await session.execute(
                    text("""
                    SELECT
                        p.owner_id,
                        p.name AS property_name,
                        ou.email AS owner_email,
                        COALESCE(ha.legal_name, op.full_name) AS owner_name,
                        tu.email AS tenant_email,
                        tp.full_name AS tenant_name
                    FROM public.properties p
                    JOIN public.users ou ON ou.id = p.owner_id
                    LEFT JOIN public.host_applications ha ON ha.owner_id = p.owner_id
                    LEFT JOIN public.user_profiles op ON op.user_id = p.owner_id
                    JOIN public.users tu ON tu.id = :tenant_id
                    LEFT JOIN public.user_profiles tp ON tp.user_id = :tenant_id
                    WHERE p.id = :property_id
                """),
                    {"property_id": property_id, "tenant_id": tenant_id},
                )
            )
            .mappings()
            .first()
        )
        if row is None:
            return None
        tenant_visible = await visit_repo.is_publicly_visible_property(session, property_id)
        return {**dict(row), "is_tenant_visible": tenant_visible, "visit_id": visit_id}
    finally:
        await set_session_identity(session, role=restore_role, user_id=actor_id)


async def list_notifications_for_caller(
    session: AsyncSession,
    *,
    unread_only: bool = False,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int, int]:
    """List notifications visible to the current caller with LEFT JOIN property name under RLS."""
    where_clause = "WHERE n.read_at IS NULL" if unread_only else ""
    rows = (
        await session.execute(
            text(f"""
                SELECT
                    n.id,
                    n.type,
                    n.title,
                    n.body,
                    n.link,
                    n.property_id,
                    p.name AS property_name,
                    n.read_at,
                    n.created_at
                FROM public.notifications n
                LEFT JOIN public.properties p ON p.id = n.property_id
                {where_clause}
                ORDER BY n.created_at DESC, n.id DESC
                LIMIT :limit OFFSET :offset
            """),
            {"limit": limit, "offset": offset},
        )
    ).mappings()
    items = [dict(row) for row in rows]

    total_stmt = select(func.count(Notification.id))
    if unread_only:
        total_stmt = total_stmt.where(Notification.read_at.is_(None))
    total = int(await session.scalar(total_stmt) or 0)

    unread_count = int(
        await session.scalar(
            select(func.count(Notification.id)).where(Notification.read_at.is_(None))
        )
        or 0
    )
    return items, total, unread_count


async def get_unread_count_for_caller(session: AsyncSession) -> int:
    """Return unread notification count for the current caller under RLS."""
    return int(
        await session.scalar(
            select(func.count(Notification.id)).where(Notification.read_at.is_(None))
        )
        or 0
    )


async def get_notification_read_state(
    session: AsyncSession, notification_id: UUID
) -> tuple[bool, bool]:
    """Return (exists_for_caller, is_already_read) under caller RLS."""
    row = (
        await session.execute(
            text("""
                SELECT read_at
                FROM public.notifications
                WHERE id = :notification_id
            """),
            {"notification_id": notification_id},
        )
    ).first()
    if row is None:
        return False, False
    return True, row[0] is not None


async def mark_notification_read(session: AsyncSession, notification_id: UUID) -> None:
    """Mark one unread notification as read; WHERE read_at IS NULL avoids immutability trigger."""
    await session.execute(
        text("""
            UPDATE public.notifications
            SET read_at = now(), updated_at = now()
            WHERE id = :notification_id AND read_at IS NULL
        """),
        {"notification_id": notification_id},
    )


async def mark_all_notifications_read(session: AsyncSession) -> None:
    """Mark all unread notifications for the caller as read."""
    await session.execute(
        text("""
            UPDATE public.notifications
            SET read_at = now(), updated_at = now()
            WHERE read_at IS NULL
        """)
    )


async def list_admin_email_outbox_summary(
    session: AsyncSession,
    *,
    status_filter: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    """List status-only outbox rows from the security_barrier view under Admin RLS."""
    where_clause = "WHERE status = :status" if status_filter else ""
    params: dict[str, Any] = {"limit": limit, "offset": offset}
    if status_filter:
        params["status"] = status_filter

    rows = (
        await session.execute(
            text(f"""
                SELECT id, status, created_at, tags
                FROM public.admin_email_outbox_summary
                {where_clause}
                ORDER BY created_at DESC, id DESC
                LIMIT :limit OFFSET :offset
            """),
            params,
        )
    ).mappings()

    count_params: dict[str, Any] = {"status": status_filter} if status_filter else {}
    total = int(
        await session.scalar(
            text(f"SELECT count(*) FROM public.admin_email_outbox_summary {where_clause}"),
            count_params,
        )
        or 0
    )
    return [dict(row) for row in rows], total
