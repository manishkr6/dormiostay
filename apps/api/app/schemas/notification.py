"""Pydantic schemas for T-31 in-app notifications and admin status-only email view."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

EmailOutboxStatus = Literal["queued", "sending", "accepted_by_provider", "delivered", "failed"]

NotificationEventType = Literal[
    "host_approved",
    "host_rejected",
    "host_needs_info",
    "listing_approved",
    "listing_rejected",
    "listing_changes_requested",
    "listing_suspended",
    "listing_verification_award",
    "listing_verification_remove",
    "visit_requested",
    "visit_accepted",
    "visit_rejected",
    "visit_rescheduled",
    "visit_cancelled",
    "visit_confirm_new_time",
    "visit_tenant_confirm_completed",
    "visit_mark_no_show",
    "new_message",
    "report_outcome",
    "account_suspended",
    "account_reactivated",
]


def validate_relative_link(value: str | None) -> str | None:
    """Validate that an in-app notification link is a safe single-slash relative path."""
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    if not stripped.startswith("/") or stripped.startswith("//"):
        raise ValueError("Notification link must be a relative path starting with a single '/'.")
    if "\\" in stripped or any(ch.isspace() or ord(ch) < 32 for ch in stripped):
        raise ValueError("Notification link contains invalid characters.")
    path_only = stripped.split("?", 1)[0].split("#", 1)[0]
    if ":" in path_only:
        raise ValueError("Notification link must not include a scheme or host.")
    return stripped


class NotificationResponse(BaseModel):
    """Single recipient-scoped notification with read-time property name resolution."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    type: str
    title: str
    body: str
    link: str | None = None
    property_id: UUID | None = None
    property_name: str | None = None
    read_at: datetime | None = None
    created_at: datetime

    @field_validator("link")
    @classmethod
    def _check_link(cls, value: str | None) -> str | None:
        return validate_relative_link(value)


class NotificationListResponse(BaseModel):
    """Paginated recipient-scoped notification list with current unread count."""

    items: list[NotificationResponse] = Field(default_factory=list)
    total: int = Field(ge=0)
    unread_count: int = Field(ge=0)


class NotificationUnreadCountResponse(BaseModel):
    """Lightweight unread notification count for the caller."""

    unread_count: int = Field(ge=0)


class AdminEmailStatusItem(BaseModel):
    """Status-only outbox summary for Web Admin; omits recipient, subject, body, and errors."""

    id: UUID
    status: EmailOutboxStatus
    created_at: datetime
    event_category: str


class AdminEmailStatusListResponse(BaseModel):
    """Paginated status-only outbox list for Web Admin."""

    items: list[AdminEmailStatusItem] = Field(default_factory=list)
    total: int = Field(ge=0)
