"""T-33 Admin overview counts and the redacted, read-only audit log."""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping
from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.repositories import admin_overview_repo
from app.schemas.admin_overview import (
    AUDIT_TOTAL_CAP,
    AdminOverviewCounts,
    AdminOverviewResponse,
    AuditAccount,
    AuditActor,
    AuditActorDetail,
    AuditLogDetailEntry,
    AuditLogEntry,
    AuditLogListResponse,
    AuditLogQuery,
)

RECENT_ACTIVITY_LIMIT = 10
_IST = ZoneInfo("Asia/Kolkata")
_ROLE_LABELS = {"tenant": "Tenant", "owner": "Owner", "admin": "Admin"}
# A profile name is free text. Anything here means that it may hold contact details instead.
_PHONE_DIGITS = 7
_CONTACT_LIKE = re.compile(
    r"@"
    r"|://|\b(?:tel|sms|callto|mailto|whatsapp|skype)\s*:"
    r"|\bwww\."
    r"|\bt\.me\b|[\w-]{2,}\.(?:com|net|org|in|co|io|me|info|app|dev|biz|xyz|link)\b"
    r"|\d{1,3}(?:\s*\.\s*\d{1,3}){3}"  # IPv4
    r"|:[0-9a-f]{0,4}:",  # every IPv6 form has two colons with at most one group between them
    re.IGNORECASE,
)

_CATALOG_FIELDS = frozenset({"id", "name", "is_active"})
# D5: the only `before`/`after` fields the API returns, by target type. Everything else is
# dropped, including fields that a future audit writer adds. Free-text moderation notes are left
# out because `reason` already carries the text of the decision.
AUDIT_SNAPSHOT_FIELDS: dict[str, frozenset[str]] = {
    "amenity": _CATALOG_FIELDS | {"icon"},
    "host_application": frozenset({"status", "city_location_id", "submitted_at"}),
    "institution": _CATALOG_FIELDS | {"aliases", "location_id", "latitude", "longitude"},
    "location": _CATALOG_FIELDS
    | {"type", "parent_id", "latitude", "longitude", "aliases", "display_order"},
    "property": frozenset({"status", "review_version", "verification_status", "verified_by"}),
    "property_category": _CATALOG_FIELDS,
    "report": frozenset({"status", "review_version", "decision"}),
    "room_configuration": frozenset({"property_id", "available_beds", "total_beds"}),
    "user": frozenset({"status", "sessions_revoked"}),
    "verification_document": frozenset(
        {"application_id", "owner_id", "doc_type", "content_type", "size_bytes", "status"}
    ),
}


def ist_week(now: datetime) -> tuple[datetime, datetime, date]:
    """Return [Monday 00:00, next Monday 00:00) in IST, and that Monday's date."""
    today = now.astimezone(_IST).date()
    monday = today - timedelta(days=today.weekday())
    return _ist_midnight(monday), _ist_midnight(monday + timedelta(days=7)), monday


def _ist_midnight(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=_IST).astimezone(UTC)


def redact_snapshot(target_type: str, snapshot: object) -> dict[str, Any] | None:
    """Keep only allowlisted fields, at every nesting level. Unknown target types keep none."""
    if not isinstance(snapshot, dict):
        return None
    allowed = AUDIT_SNAPSHOT_FIELDS.get(target_type, frozenset())
    kept: dict[str, Any] = _keep_allowed(snapshot, allowed)
    return kept


def _keep_allowed(value: Any, allowed: frozenset[str]) -> Any:
    if isinstance(value, dict):
        return {key: _keep_allowed(item, allowed) for key, item in value.items() if key in allowed}
    if isinstance(value, list):
        return [_keep_allowed(item, allowed) for item in value]
    return value


def _now() -> datetime:
    return datetime.now(UTC)


def _is_safe_name(name: str) -> bool:
    """Whether a profile name can be shown: it has a letter and looks like no contact or IP."""
    # Compare compatibility forms (such as full-width digits) without invisible characters.
    plain = "".join(
        char for char in unicodedata.normalize("NFKC", name) if unicodedata.category(char) != "Cf"
    )
    return (
        any(char.isalpha() for char in plain)
        and sum(char.isdigit() for char in plain) < _PHONE_DIGITS
        and _CONTACT_LIKE.search(plain) is None
    )


def _display_name(name: str | None, role: str, email: str | None = None) -> str:
    """The profile name if it can be shown, else the email address if approved, else the role."""
    name = (name or "").strip()
    return name if _is_safe_name(name) else email or _ROLE_LABELS.get(role, "Account")


def _actor(row: Mapping[str, Any]) -> AuditActor | None:
    if row["actor_id"] is None:
        return None
    role = row["actor_role"] or "unknown"
    return AuditActor(
        id=row["actor_id"], role=role, display_name=_display_name(row["actor_name"], role)
    )


def _account(row: Mapping[str, Any], prefix: str) -> dict[str, Any]:
    """The fields that both the actor and a targeted account show on the audit log page."""
    role = row[f"{prefix}_role"] or "unknown"
    email = row[f"{prefix}_email"]
    avatar = (row[f"{prefix}_avatar_url"] or "").strip()
    return {
        "id": row[f"{prefix}_id"],
        "role": role,
        "display_name": _display_name(row[f"{prefix}_name"], role, email),
        "email": email,
        "avatar_url": avatar if avatar.lower().startswith("https://") else None,
    }


def _entry(row: Mapping[str, Any]) -> AuditLogEntry:
    return AuditLogEntry(
        id=row["id"],
        created_at=row["created_at"],
        actor=_actor(row),
        action=row["action"],
        target_type=row["target_type"],
        target_id=row["target_id"],
        reason=row["reason"],
        before=redact_snapshot(row["target_type"], row["before"]),
        after=redact_snapshot(row["target_type"], row["after"]),
    )


def _detail_entry(row: Mapping[str, Any]) -> AuditLogDetailEntry:
    actor = target = None
    if row["actor_id"] is not None:
        phone = (row["actor_phone"] or "").strip() or None
        actor = AuditActorDetail(**_account(row, "actor"), phone=phone)
    if row["target_user_id"] is not None:
        target = AuditAccount(**_account(row, "target_user"))
    entry = _entry(row).model_dump(exclude={"actor"})
    return AuditLogDetailEntry(**entry, actor=actor, target_user=target)


async def get_overview(
    session: AsyncSession, *, now: datetime | None = None
) -> AdminOverviewResponse:
    week_start, week_end, monday = ist_week(now or _now())
    counts = await admin_overview_repo.get_overview_counts(
        session, week_start=week_start, week_end=week_end
    )
    recent = await admin_overview_repo.list_audit_entries(session, limit=RECENT_ACTIVITY_LIMIT)
    return AdminOverviewResponse(
        counts=AdminOverviewCounts(**counts),
        week_start=monday,
        week_end=monday + timedelta(days=6),
        recent_activity=[_entry(row) for row in recent],
    )


async def list_audit_log(session: AsyncSession, query: AuditLogQuery) -> AuditLogListResponse:
    filters = {
        **query.model_dump(
            include={"actor_role", "actor_id", "action", "target_type", "target_id"}
        ),
        "created_from": _ist_midnight(query.date_from) if query.date_from else None,
        "created_before": (
            _ist_midnight(query.date_to + timedelta(days=1)) if query.date_to else None
        ),
    }
    total = await admin_overview_repo.count_audit_entries(session, cap=AUDIT_TOTAL_CAP, **filters)
    rows = await admin_overview_repo.list_audit_entries(
        session, limit=query.limit, offset=query.offset, with_accounts=True, **filters
    )
    return AuditLogListResponse(
        items=[_detail_entry(row) for row in rows],
        total=total,
        total_capped=total >= AUDIT_TOTAL_CAP,
        limit=query.limit,
        offset=query.offset,
    )
