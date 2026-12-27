"""Reads the email outbox for the Admin delivery page.

An Admin's own database context sees only the status view, without a recipient. After the MFA check
of `require_admin`, this repository reads as `system` in a read-only transaction. It names every
column: subject, bodies, metadata, provider message ID and raw error text are never selected.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import set_session_identity

# PostgreSQL reduces the stored error to a fixed code, so its text never reaches the API process.
_ERROR_CODE = """
    CASE
        WHEN o.last_error IS NULL THEN NULL
        WHEN o.last_error LIKE '[DEV MODE]%' THEN 'SIMULATED_NOT_SENT'
        WHEN o.last_error LIKE 'Provider authentication error:%' THEN 'PROVIDER_AUTH_FAILED'
        WHEN o.last_error LIKE 'Max attempts (%' THEN 'MAX_ATTEMPTS_REACHED'
        WHEN o.last_error LIKE 'Transient error (%): HTTP 429%' THEN 'PROVIDER_RATE_LIMITED'
        WHEN o.last_error LIKE 'Transient error (%): Brevo network%' THEN 'PROVIDER_UNREACHABLE'
        WHEN o.last_error LIKE 'Transient error (%' THEN 'PROVIDER_UNAVAILABLE'
        WHEN o.last_error LIKE 'Permanent error: EMAIL_FROM_ADDRESS%' THEN 'SENDER_NOT_CONFIGURED'
        WHEN o.last_error LIKE 'Permanent error:%' THEN 'PROVIDER_REJECTED'
        ELSE CASE substring(o.last_error FROM '^Brevo delivery failure: ([a-z_]+) [(]')
            WHEN 'hard_bounce' THEN 'HARD_BOUNCE'
            WHEN 'soft_bounce' THEN 'SOFT_BOUNCE'
            WHEN 'bounce' THEN 'BOUNCED'
            WHEN 'blocked' THEN 'BLOCKED'
            WHEN 'spam' THEN 'MARKED_AS_SPAM'
            WHEN 'invalid_email' THEN 'INVALID_ADDRESS'
            WHEN 'error' THEN 'DELIVERY_ERROR'
            ELSE 'UNKNOWN_ERROR'
        END
    END
"""

# The unique index on lower(email) allows at most one account for each address.
_FROM = """
    FROM public.email_outbox o
    LEFT JOIN public.users u ON lower(u.email) = lower(o.recipient)
    LEFT JOIN public.user_profiles p ON p.user_id = u.id
"""


def _like(term: str) -> str:
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def read_email_status(
    session: AsyncSession,
    *,
    admin_id: UUID,
    status: str | None,
    category_tags: list[str] | None,
    exclude_category: bool,
    search: str | None,
    search_event_tags: list[str],
    limit: int,
    offset: int,
) -> tuple[list[dict[str, Any]], int, dict[str, Any], list[int]]:
    """Return the page, its total, the whole-outbox summary and 24 hourly send counts."""
    where: list[str] = []
    params: dict[str, Any] = {}
    if status:
        where.append("o.status = :status")
        params["status"] = status
    if category_tags is not None:
        known = "coalesce(o.tags[1], '') = ANY(CAST(:category_tags AS text[]))"
        where.append(f"NOT {known}" if exclude_category else known)
        params["category_tags"] = category_tags
    if search:
        where.append("""(
            o.recipient ILIKE :search OR p.full_name ILIKE :search
            OR (nullif(btrim(p.full_name), '') IS NULL AND o.recipient_name ILIKE :search)
            OR coalesce(o.tags[2], '') = ANY(CAST(:event_tags AS text[]))
        )""")
        params["search"] = _like(search)
        params["event_tags"] = search_event_tags
    clause = f"WHERE {' AND '.join(where)}" if where else ""

    await session.execute(text("SET TRANSACTION READ ONLY"))
    await set_session_identity(session, role="system")
    rows = (
        await session.execute(
            text(f"""
                SELECT o.id, o.status, o.tags, o.attempts, o.max_attempts, o.created_at,
                       o.send_after, o.sent_at, o.delivered_at, o.failed_at,
                       o.recipient AS email,
                       coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(o.recipient_name), ''))
                           AS full_name,
                       u.role, p.avatar_url, {_ERROR_CODE} AS error_code
                {_FROM} {clause}
                ORDER BY o.created_at DESC, o.id DESC
                LIMIT :limit OFFSET :offset
            """),
            {**params, "limit": limit, "offset": offset},
        )
    ).mappings()
    items = [dict(row) for row in rows]
    total = int(await session.scalar(text(f"SELECT count(*) {_FROM} {clause}"), params) or 0)
    summary = (
        await session.execute(
            text("""
                SELECT now() AS generated_at,
                    count(*) FILTER (WHERE status = 'queued') AS queued,
                    count(*) FILTER (WHERE status = 'sending') AS sending,
                    count(*) FILTER (WHERE status = 'accepted_by_provider')
                        AS accepted_by_provider,
                    count(*) FILTER (WHERE status = 'delivered') AS delivered,
                    count(*) FILTER (WHERE status = 'failed') AS failed,
                    count(*) FILTER (WHERE status = 'delivered'
                        AND delivered_at > now() - interval '24 hours') AS delivered_24h,
                    count(*) FILTER (WHERE status = 'failed'
                        AND failed_at > now() - interval '24 hours') AS failed_24h,
                    min(created_at) FILTER (WHERE status = 'queued') AS oldest_queued_at,
                    count(*) FILTER (WHERE status = 'queued'
                        AND created_at < now() - interval '30 minutes') AS stale_queued
                FROM public.email_outbox
            """)
        )
    ).mappings()
    summary_row = dict(summary.one())
    hourly = await session.scalars(
        text("""
            SELECT count(o.id)
            FROM generate_series(23, 0, -1) AS age(hours)
            LEFT JOIN public.email_outbox o
                ON o.sent_at > now() - (age.hours + 1) * interval '1 hour'
                AND o.sent_at <= now() - age.hours * interval '1 hour'
                AND coalesce(o.provider_message_id, '') NOT LIKE 'dev-%'
            GROUP BY age.hours ORDER BY age.hours DESC
        """)
    )
    hourly_sends = [int(count) for count in hourly]
    await set_session_identity(session, role="admin", user_id=admin_id)
    return items, total, summary_row, hourly_sends
