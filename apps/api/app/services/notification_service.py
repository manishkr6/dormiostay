"""Business logic for T-31 in-app notifications, event dispatch, and Admin email status."""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.repositories import host_application_repo, notification_repo
from app.db.session import set_session_identity
from app.schemas.notification import (
    AdminEmailStatusItem,
    AdminEmailStatusListResponse,
    EmailOutboxStatus,
    NotificationListResponse,
    NotificationResponse,
    NotificationUnreadCountResponse,
    validate_relative_link,
)
from app.services import email_service

logger = logging.getLogger(__name__)

_OUTBOX_STATUSES: frozenset[str] = frozenset(
    {"queued", "sending", "accepted_by_provider", "delivered", "failed"}
)


def _derive_event_category(tags: list[str] | None) -> str:
    if not tags:
        return "transactional"
    first = tags[0].strip()
    return first if first else "transactional"


async def list_notifications(
    session: AsyncSession,
    *,
    unread_only: bool = False,
    limit: int = 20,
    offset: int = 0,
) -> NotificationListResponse:
    """Return recipient-scoped notifications with property_name resolved via LEFT JOIN under RLS."""
    rows, total, unread_count = await notification_repo.list_notifications_for_caller(
        session, unread_only=unread_only, limit=limit, offset=offset
    )
    items = [NotificationResponse.model_validate(row) for row in rows]
    return NotificationListResponse(items=items, total=total, unread_count=unread_count)


async def get_unread_count(session: AsyncSession) -> NotificationUnreadCountResponse:
    """Return unread notification count for the caller."""
    count = await notification_repo.get_unread_count_for_caller(session)
    return NotificationUnreadCountResponse(unread_count=count)


async def mark_notification_read(session: AsyncSession, notification_id: UUID) -> None:
    """Idempotently mark one notification as read; uniform 404 if missing or foreign."""
    exists, already_read = await notification_repo.get_notification_read_state(
        session, notification_id
    )
    if not exists:
        raise AppError(
            code="NOTIFICATION_NOT_FOUND",
            message="Notification not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if already_read:
        return
    await notification_repo.mark_notification_read(session, notification_id)


async def mark_all_notifications_read(session: AsyncSession) -> None:
    """Idempotently mark all unread notifications for the caller as read."""
    await notification_repo.mark_all_notifications_read(session)


async def list_admin_email_status(
    session: AsyncSession,
    *,
    status_filter: EmailOutboxStatus | None = None,
    limit: int = 20,
    offset: int = 0,
) -> AdminEmailStatusListResponse:
    """Return status-only outbox rows for Web Admin without recipient, subject, body, or errors."""
    rows, total = await notification_repo.list_admin_email_outbox_summary(
        session, status_filter=status_filter, limit=limit, offset=offset
    )
    items = [
        AdminEmailStatusItem(
            id=row["id"],
            status=row["status"] if row["status"] in _OUTBOX_STATUSES else "queued",
            created_at=row["created_at"],
            event_category=_derive_event_category(row.get("tags")),
        )
        for row in rows
    ]
    return AdminEmailStatusListResponse(items=items, total=total)


async def create_notification(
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
    """Validate relative link and write an in-app notification in the current transaction."""
    safe_link = validate_relative_link(link)
    return await notification_repo.insert_notification_as_system(
        session,
        actor_id=actor_id,
        restore_role=restore_role,
        user_id=user_id,
        event_type=event_type,
        title=title,
        body=body,
        link=safe_link,
        property_id=property_id,
        email_outbox_id=email_outbox_id,
        dedupe_key=dedupe_key,
    )


async def _try_queue_email_in_savepoint(
    session: AsyncSession,
    *,
    actor_id: UUID,
    restore_role: Literal["tenant", "owner", "admin"],
    recipient: str,
    recipient_name: str | None,
    subject: str,
    html_content: str,
    text_content: str,
    tags: list[str],
    metadata: dict[str, str],
) -> UUID | None:
    """Queue an outbox email in a savepoint so email failure never blocks the triggering action."""
    try:
        async with session.begin_nested():
            return await host_application_repo.queue_email_as_system(
                session,
                actor_id=actor_id,
                restore_role=restore_role,
                recipient=recipient,
                recipient_name=recipient_name,
                subject=subject,
                html_content=html_content,
                text_content=text_content,
                tags=tags,
                metadata=metadata,
            )
    except Exception as exc:
        logger.warning(
            "Failed to queue event email: error_type=%s tags=%s",
            type(exc).__name__,
            tags,
        )
        await set_session_identity(session, role=restore_role, user_id=actor_id)
        return None


async def notify_host_application_decision(
    session: AsyncSession,
    *,
    admin_id: UUID,
    owner_id: UUID,
    application_id: UUID,
    decision: str,
    review_version: datetime | str | int | None = None,
    email_outbox_id: UUID | None = None,
) -> None:
    """Write in-app notification for host application review decision."""
    if decision == "approved":
        event_type = "host_approved"
        title = "Host application approved"
        body = "Your DormioStay host application is approved. You can now add properties."
        link = "/owner/properties"
    elif decision == "needs_info":
        event_type = "host_needs_info"
        title = "Host application needs more information"
        body = "Please review the feedback on your host application and resubmit."
        link = "/owner/application"
    else:
        event_type = "host_rejected"
        title = "Host application not approved"
        body = "Your host application was not approved. Review the decision notes for details."
        link = "/owner/application"

    version_part = str(review_version) if review_version is not None else decision
    dedupe_key = f"host_app:{application_id}:{decision}:{version_part}"
    await create_notification(
        session,
        actor_id=admin_id,
        restore_role="admin",
        user_id=owner_id,
        event_type=event_type,
        title=title,
        body=body,
        link=link,
        email_outbox_id=email_outbox_id,
        dedupe_key=dedupe_key,
    )


async def notify_listing_decision(
    session: AsyncSession,
    *,
    admin_id: UUID,
    owner_id: UUID,
    property_id: UUID,
    property_name: str,
    decision: str,
    review_version: int,
    email_outbox_id: UUID | None = None,
) -> None:
    """Write in-app notification for listing moderation or verification decision."""
    clean_name = property_name.strip() or "your listing"
    if decision == "approved":
        event_type = "listing_approved"
        title = "Listing approved"
        body = f"'{clean_name}' is now live on DormioStay."
    elif decision == "changes_requested":
        event_type = "listing_changes_requested"
        title = "Listing changes requested"
        body = f"Moderation requested updates to '{clean_name}'."
    elif decision == "rejected":
        event_type = "listing_rejected"
        title = "Listing not approved"
        body = f"'{clean_name}' was not approved by moderation."
    elif decision == "verification_award":
        event_type = "listing_verification_award"
        title = "Verified badge awarded"
        body = f"'{clean_name}' received the DormioStay Verified badge."
    elif decision == "verification_remove":
        event_type = "listing_verification_remove"
        title = "Verified badge removed"
        body = f"The Verified badge was removed from '{clean_name}'."
    elif decision == "restored":
        # Same client-facing type as any other listing that is back with its Owner for changes.
        event_type = "listing_changes_requested"
        title = "Listing suspension lifted"
        body = f"'{clean_name}' can be edited again. Update it and submit it for review."
    else:
        event_type = "listing_suspended"
        title = "Listing suspended"
        body = f"'{clean_name}' was suspended and removed from public search."

    dedupe_key = f"listing:{property_id}:{decision}:{review_version}"
    await create_notification(
        session,
        actor_id=admin_id,
        restore_role="admin",
        user_id=owner_id,
        event_type=event_type,
        title=title,
        body=body,
        link="/owner/properties",
        property_id=property_id,
        email_outbox_id=email_outbox_id,
        dedupe_key=dedupe_key,
    )


async def notify_report_outcome(
    session: AsyncSession,
    *,
    admin_id: UUID,
    reporter_id: UUID,
    reporter_role: str,
    report_id: UUID,
    outcome: Literal["resolved", "dismissed"],
) -> None:
    """Tell the reporter, in-app only, that their report was closed (T-32 decision D7).

    It names no target, sanction, note or Admin, and queues no email.
    """
    await create_notification(
        session,
        actor_id=admin_id,
        restore_role="admin",
        user_id=reporter_id,
        event_type="report_outcome",
        title="Your report was reviewed",
        body=(
            "We reviewed your report and marked it resolved. Thank you for telling us."
            if outcome == "resolved"
            else "We reviewed your report and closed it. Thank you for telling us."
        ),
        link="/owner/reports" if reporter_role == "owner" else "/tenant/reports",
        dedupe_key=f"report:{report_id}:{outcome}",
    )


async def notify_account_status(
    session: AsyncSession,
    *,
    admin_id: UUID,
    user_id: UUID,
    action: Literal["suspend", "reactivate"],
    reason: str,
    action_id: UUID,
    email_outbox_id: UUID | None,
) -> None:
    """Record an account decision in-app; a suspended user can read it after reactivation."""
    suspended = action == "suspend"
    await create_notification(
        session,
        actor_id=admin_id,
        restore_role="admin",
        user_id=user_id,
        event_type="account_suspended" if suspended else "account_reactivated",
        title="Account suspended" if suspended else "Account reactivated",
        body=f"Your DormioStay account was {'suspended' if suspended else 'reactivated'}. "
        f"Reason: {reason}",
        email_outbox_id=email_outbox_id,
        dedupe_key=f"account:{action_id}",
    )


async def _fetch_visit_notification_context(
    session: AsyncSession,
    *,
    actor_id: UUID,
    restore_role: Literal["tenant", "owner"],
    visit_id: UUID,
    property_id: UUID,
    tenant_id: UUID,
) -> dict[str, object] | None:
    """Delegate visit notification context lookup to the repository."""
    return await notification_repo.fetch_visit_notification_context(
        session,
        actor_id=actor_id,
        restore_role=restore_role,
        visit_id=visit_id,
        property_id=property_id,
        tenant_id=tenant_id,
    )


async def notify_visit_requested(
    session: AsyncSession,
    *,
    tenant_id: UUID,
    visit_id: UUID,
    property_id: UUID,
    scheduled_datetime: datetime,
    note: str | None = None,
) -> None:
    """Notify owner (in-app + email) when a tenant creates a visit request."""
    ctx = await _fetch_visit_notification_context(
        session,
        actor_id=tenant_id,
        restore_role="tenant",
        visit_id=visit_id,
        property_id=property_id,
        tenant_id=tenant_id,
    )
    if ctx is None:
        return

    owner_id = ctx["owner_id"]
    owner_email = ctx["owner_email"]
    owner_name = ctx["owner_name"]
    property_name = ctx["property_name"]
    assert isinstance(owner_id, UUID)
    assert isinstance(owner_email, str)

    subject, html_body, text_body = email_service.build_visit_notification_email(
        recipient_name=owner_name if isinstance(owner_name, str) else None,
        recipient_role="owner",
        event="visit_requested",
        property_name=property_name if isinstance(property_name, str) else None,
        is_tenant_visible=True,
        scheduled_datetime=scheduled_datetime,
        note=note,
    )
    outbox_id = await _try_queue_email_in_savepoint(
        session,
        actor_id=tenant_id,
        restore_role="tenant",
        recipient=owner_email,
        recipient_name=owner_name if isinstance(owner_name, str) else None,
        subject=subject,
        html_content=html_body,
        text_content=text_body,
        tags=["visit", "visit_requested"],
        metadata={"visit_id": str(visit_id), "property_id": str(property_id)},
    )

    await create_notification(
        session,
        actor_id=tenant_id,
        restore_role="tenant",
        user_id=owner_id,
        event_type="visit_requested",
        title="New visit request",
        body="A student requested a visit to your property.",
        link="/owner/visits",
        property_id=property_id,
        email_outbox_id=outbox_id,
        dedupe_key=f"visit:{visit_id}:requested",
    )


async def notify_visit_transition(
    session: AsyncSession,
    *,
    actor_id: UUID,
    actor_role: Literal["tenant", "owner"],
    event_action: str,
    visit_id: UUID,
    property_id: UUID,
    tenant_id: UUID,
    scheduled_datetime: datetime,
    updated_at: datetime,
    note: str | None = None,
) -> None:
    """Write in-app notification (and email for core events) for a visit transition."""
    ctx = await _fetch_visit_notification_context(
        session,
        actor_id=actor_id,
        restore_role=actor_role,
        visit_id=visit_id,
        property_id=property_id,
        tenant_id=tenant_id,
    )
    if ctx is None:
        return

    owner_id = ctx["owner_id"]
    owner_email = ctx["owner_email"]
    owner_name = ctx["owner_name"]
    tenant_email = ctx["tenant_email"]
    tenant_name = ctx["tenant_name"]
    property_name = ctx["property_name"]
    is_tenant_visible = bool(ctx["is_tenant_visible"])
    assert isinstance(owner_id, UUID)
    assert isinstance(owner_email, str)
    assert isinstance(tenant_email, str)

    if actor_role == "owner":
        recipient_id = tenant_id
        recipient_role = "tenant"
        recipient_email = tenant_email
        recipient_name = tenant_name if isinstance(tenant_name, str) else None
        link = "/tenant/visits"
    else:
        recipient_id = owner_id
        recipient_role = "owner"
        recipient_email = owner_email
        recipient_name = owner_name if isinstance(owner_name, str) else None
        link = "/owner/visits"

    # Decision #2: confirm_new_time, tenant_confirm_completed, mark_no_show are in-app only.
    email_event_map = {
        "accept": ("visit_accepted", "Visit request accepted", "Your visit request was accepted."),
        "reject": ("visit_rejected", "Visit request declined", "Your visit request was declined."),
        "propose_new_time": (
            "visit_rescheduled",
            "New visit time proposed",
            "The host proposed a new visit time.",
        ),
        "cancel": (
            "visit_cancelled",
            "Visit cancelled",
            "A scheduled visit was cancelled."
            if recipient_role == "owner"
            else "Your scheduled visit was cancelled.",
        ),
    }
    in_app_only_map = {
        "confirm_new_time": (
            "visit_confirm_new_time",
            "Visit time confirmed",
            "The student confirmed the proposed visit time.",
        ),
        "tenant_confirm_completed": (
            "visit_tenant_confirm_completed",
            "Visit marked completed",
            "The student confirmed the visit was completed.",
        ),
        "mark_no_show": (
            "visit_mark_no_show",
            "Visit marked no-show",
            "The host marked the scheduled visit as a no-show.",
        ),
    }

    outbox_id: UUID | None = None
    if event_action in email_event_map:
        event_type, title, body = email_event_map[event_action]
        subject, html_body, text_body = email_service.build_visit_notification_email(
            recipient_name=recipient_name,
            recipient_role=recipient_role,
            event=event_type,
            property_name=property_name if isinstance(property_name, str) else None,
            is_tenant_visible=is_tenant_visible,
            scheduled_datetime=scheduled_datetime,
            note=note,
        )
        outbox_id = await _try_queue_email_in_savepoint(
            session,
            actor_id=actor_id,
            restore_role=actor_role,
            recipient=recipient_email,
            recipient_name=recipient_name,
            subject=subject,
            html_content=html_body,
            text_content=text_body,
            tags=["visit", event_type],
            metadata={"visit_id": str(visit_id), "property_id": str(property_id)},
        )
    elif event_action in in_app_only_map:
        event_type, title, body = in_app_only_map[event_action]
    else:
        return

    dedupe_key = f"visit:{visit_id}:{event_action}:{updated_at.isoformat()}"
    await create_notification(
        session,
        actor_id=actor_id,
        restore_role=actor_role,
        user_id=recipient_id,
        event_type=event_type,
        title=title,
        body=body,
        link=link,
        property_id=property_id,
        email_outbox_id=outbox_id,
        dedupe_key=dedupe_key,
    )
