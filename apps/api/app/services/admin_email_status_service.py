"""Turns outbox rows into the Admin delivery summary."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.repositories import admin_email_status_repo
from app.schemas.admin_email_status import (
    AdminEmailStatusItem,
    AdminEmailStatusListResponse,
    EmailCategory,
    EmailDeliverySummary,
    EmailOutboxStatus,
    EmailRecipient,
    EmailStatusCounts,
)

# The first tag of an email is its group and the second its event. Tags are fixed in the code that
# queues the email. Anything not listed here is shown as "Other email", never as its raw tag.
CATEGORY_BY_TAG: dict[str, EmailCategory] = {
    "auth": "auth",
    "host-application": "host_application",
    "host_application": "host_application",
    "property_moderation": "property",
    "visit": "visit",
    "tenant_account": "account",
    "owner_account": "account",
}
EVENT_BY_TAG: dict[str, tuple[str, str]] = {
    "verification": ("email_verification", "Email verification"),
    "password_reset": ("password_reset", "Password reset"),
    "submitted": ("host_application_submitted", "Host application submitted"),
    "host_application_approved": ("host_application_approved", "Host application approved"),
    "host_application_rejected": ("host_application_rejected", "Host application rejected"),
    "host_application_needs_info": (
        "host_application_needs_info",
        "Host application needs information",
    ),
    "property_approved": ("property_approved", "Listing approved"),
    "property_rejected": ("property_rejected", "Listing rejected"),
    "property_changes_requested": ("property_changes_requested", "Listing changes requested"),
    "property_suspended": ("property_suspended", "Listing suspended"),
    "property_restored": ("property_restored", "Listing restored"),
    "visit_requested": ("visit_requested", "Visit requested"),
    "visit_accepted": ("visit_accepted", "Visit accepted"),
    "visit_rejected": ("visit_rejected", "Visit declined"),
    "visit_rescheduled": ("visit_rescheduled", "New visit time proposed"),
    "visit_cancelled": ("visit_cancelled", "Visit cancelled"),
    "tenant_suspend": ("account_suspended", "Account suspended"),
    "owner_suspend": ("account_suspended", "Account suspended"),
    "tenant_reactivate": ("account_reactivated", "Account reactivated"),
    "owner_reactivate": ("account_reactivated", "Account reactivated"),
}
_OTHER_EVENT = ("other", "Other email")


def _item(row: dict[str, Any]) -> AdminEmailStatusItem:
    tags: list[str] = row["tags"] or []
    group, event, *_ = [*tags, "", ""]
    event_type, event_label = EVENT_BY_TAG.get(event, _OTHER_EVENT)
    avatar_url = row["avatar_url"]
    return AdminEmailStatusItem(
        id=row["id"],
        recipient=EmailRecipient(
            email=row["email"],
            full_name=row["full_name"],
            role=row["role"],
            avatar_url=avatar_url if (avatar_url or "").startswith("https://") else None,
        ),
        event_type=event_type,
        event_label=event_label,
        category=CATEGORY_BY_TAG.get(group, "other"),
        status=row["status"],
        attempts=row["attempts"],
        max_attempts=row["max_attempts"],
        error_code=row["error_code"],
        created_at=row["created_at"],
        send_after=row["send_after"],
        sent_at=row["sent_at"],
        delivered_at=row["delivered_at"],
        failed_at=row["failed_at"],
    )


async def list_email_status(
    session: AsyncSession,
    *,
    admin_id: UUID,
    status: EmailOutboxStatus | None = None,
    category: EmailCategory | None = None,
    search: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> AdminEmailStatusListResponse:
    """Filter in the database; the summary always covers the whole outbox."""
    category_tags = None
    if category:
        category_tags = [
            tag for tag, name in CATEGORY_BY_TAG.items() if category in ("other", name)
        ]
    term = (search or "").casefold()
    rows, total, summary, hourly_sends = await admin_email_status_repo.read_email_status(
        session,
        admin_id=admin_id,
        status=status,
        category_tags=category_tags,
        exclude_category=category == "other",
        search=search or None,
        search_event_tags=[
            tag for tag, (_, label) in EVENT_BY_TAG.items() if term and term in label.casefold()
        ],
        limit=limit,
        offset=offset,
    )
    return AdminEmailStatusListResponse(
        items=[_item(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
        summary=EmailDeliverySummary(
            counts=EmailStatusCounts(
                **{name: summary[name] for name in EmailStatusCounts.model_fields}
            ),
            delivered_24h=summary["delivered_24h"],
            failed_24h=summary["failed_24h"],
            oldest_queued_at=summary["oldest_queued_at"],
            stale_queued=summary["stale_queued"],
            hourly_sends=hourly_sends,
        ),
        generated_at=summary["generated_at"],
    )
