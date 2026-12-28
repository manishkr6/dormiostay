"""Read-only PostgreSQL repository for the T-33 Admin overview and audit log viewer."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import ColumnElement, and_, case, column, func, or_, select, table
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.db.models import AuditLog, HostApplication, Property, Report, User, UserProfile, Visit
from app.db.repositories.property_repo import public_visibility_clause
from app.db.repositories.report_repo import OPEN_STATUSES

SCHEDULED_VISIT_STATUSES = ("accepted", "confirmed", "completed")

# The same Admin-only projection as the Email status page: no recipient, subject or body.
_EMAIL_SUMMARY = table("admin_email_outbox_summary", column("status"), schema="public")

# `audit_logs.ip` is deliberately never selected.
_AUDIT_COLUMNS = (
    AuditLog.id,
    AuditLog.created_at,
    AuditLog.actor_id,
    AuditLog.action,
    AuditLog.target_type,
    AuditLog.target_id,
    AuditLog.reason,
    AuditLog.before,
    AuditLog.after,
)


async def get_overview_counts(
    session: AsyncSession, *, week_start: datetime, week_end: datetime
) -> dict[str, int]:
    """Read all six counts in one statement, so that they describe the same moment."""
    scheduled = func.coalesce(Visit.proposed_datetime, Visit.requested_datetime)
    counts = {
        "pending_hosts": select(func.count(HostApplication.id)).where(
            HostApplication.status == "submitted"
        ),
        "pending_listings": select(func.count(Property.id)).where(
            Property.status == "pending_review"
        ),
        "open_reports": select(func.count(Report.id)).where(Report.status.in_(OPEN_STATUSES)),
        "visits_this_week": select(func.count(Visit.id)).where(
            Visit.status.in_(SCHEDULED_VISIT_STATUSES),
            scheduled >= week_start,
            scheduled < week_end,
        ),
        "live_listings": select(func.count(Property.id)).where(public_visibility_clause()),
        "failed_emails": select(func.count())
        .select_from(_EMAIL_SUMMARY)
        .where(_EMAIL_SUMMARY.c.status == "failed"),
    }
    row = await session.execute(
        select(*(stmt.scalar_subquery().label(name) for name, stmt in counts.items()))
    )
    return {name: int(value) for name, value in row.mappings().one().items()}


async def list_audit_entries(
    session: AsyncSession,
    *,
    limit: int,
    offset: int = 0,
    with_accounts: bool = False,
    actor_role: str | None = None,
    actor_id: UUID | None = None,
    action: str | None = None,
    target_type: str | None = None,
    target_id: UUID | None = None,
    created_from: datetime | None = None,
    created_before: datetime | None = None,
) -> Sequence[Any]:
    """Return one page, newest first. The page is chosen before the accounts are joined.

    `with_accounts` adds the contact fields of the actor and of a targeted account, in the same
    statement. Each account column is named here, so no credential column can be selected.
    """
    page = (
        select(*_AUDIT_COLUMNS)
        .where(
            *_filters(
                actor_role=actor_role,
                actor_id=actor_id,
                action=action,
                target_type=target_type,
                target_id=target_id,
                created_from=created_from,
                created_before=created_before,
            )
        )
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(limit)
        .offset(offset)
        .subquery()
    )
    stmt = (
        select(page, User.role.label("actor_role"), UserProfile.full_name.label("actor_name"))
        .select_from(page)
        .outerjoin(User, User.id == page.c.actor_id)
        .outerjoin(UserProfile, UserProfile.user_id == page.c.actor_id)
        .order_by(page.c.created_at.desc(), page.c.id.desc())
    )
    if with_accounts:
        target, target_profile = aliased(User), aliased(UserProfile)
        stmt = (
            stmt.add_columns(
                User.email.label("actor_email"),
                UserProfile.phone.label("actor_phone"),
                UserProfile.avatar_url.label("actor_avatar_url"),
                target.id.label("target_user_id"),
                target.role.label("target_user_role"),
                target.email.label("target_user_email"),
                target_profile.full_name.label("target_user_name"),
                target_profile.avatar_url.label("target_user_avatar_url"),
            )
            .outerjoin(target, and_(page.c.target_type == "user", target.id == page.c.target_id))
            .outerjoin(target_profile, target_profile.user_id == target.id)
        )
    return (await session.execute(stmt)).mappings().all()


async def count_audit_entries(session: AsyncSession, *, cap: int | None, **filters: Any) -> int:
    """Count matching entries, and stop reading once `cap` of them are found (T-46).

    Only a filter with both a first and a last date may leave out the cap.
    """
    matches = select(AuditLog.id).where(*_filters(**filters)).limit(cap).subquery()
    stmt = select(func.count()).select_from(matches)
    return int(await session.scalar(stmt) or 0)


async def summarize_audit_entries(
    session: AsyncSession, *, unit: Literal["hour", "day"], **filters: Any
) -> Sequence[Any]:
    """Count matching entries by IST hour or day, category, actor role and recovery-code use.

    The categories are those of `auditCategory` in the Web app, with every kind of review,
    account and catalogue event together as `moderation`.
    """
    labelled = (
        select(
            func.date_trunc(unit, func.timezone("Asia/Kolkata", AuditLog.created_at)).label(
                "bucket"
            ),
            case(
                (or_(AuditLog.actor_id.is_(None), AuditLog.action.endswith(".seed")), "system"),
                (AuditLog.action.regexp_match("^admin[_.]"), "security"),
                else_="moderation",
            ).label("category"),
            func.coalesce(User.role, "system").label("role"),
            (AuditLog.action == "admin_recovery_code_used").label("recovery"),
        )
        .select_from(AuditLog)
        .outerjoin(User, User.id == AuditLog.actor_id)
        .where(*_filters(**filters))
        .subquery()
    )
    columns = labelled.c.bucket, labelled.c.category, labelled.c.role, labelled.c.recovery
    stmt = select(*columns, func.count().label("events")).group_by(*columns)
    return (await session.execute(stmt)).mappings().all()


def _filters(
    *,
    actor_role: str | None,
    actor_id: UUID | None,
    action: str | None,
    target_type: str | None,
    target_id: UUID | None,
    created_from: datetime | None,
    created_before: datetime | None,
) -> list[ColumnElement[bool]]:
    where: list[ColumnElement[bool]] = []
    if actor_role == "system":
        where.append(AuditLog.actor_id.is_(None))
    elif actor_role is not None:
        where.append(AuditLog.actor_id.in_(select(User.id).where(User.role == actor_role)))
    if actor_id is not None:
        where.append(AuditLog.actor_id == actor_id)
    if action is not None:
        where.append(AuditLog.action == action)
    if target_type is not None:
        where.append(AuditLog.target_type == target_type)
    if target_id is not None:
        where.append(AuditLog.target_id == target_id)
    if created_from is not None:
        where.append(AuditLog.created_at >= created_from)
    if created_before is not None:
        where.append(AuditLog.created_at < created_before)
    return where
