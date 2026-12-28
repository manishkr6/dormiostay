"""Admin email delivery status: a safe summary of the outbox, never a message or its links."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

EmailOutboxStatus = Literal["queued", "sending", "accepted_by_provider", "delivered", "failed"]
EmailCategory = Literal["auth", "host_application", "property", "visit", "account", "other"]
EmailErrorCode = Literal[
    "SIMULATED_NOT_SENT",
    "PROVIDER_AUTH_FAILED",
    "PROVIDER_RATE_LIMITED",
    "PROVIDER_UNREACHABLE",
    "PROVIDER_UNAVAILABLE",
    "PROVIDER_REJECTED",
    "SENDER_NOT_CONFIGURED",
    "MAX_ATTEMPTS_REACHED",
    "HARD_BOUNCE",
    "SOFT_BOUNCE",
    "BOUNCED",
    "BLOCKED",
    "MARKED_AS_SPAM",
    "INVALID_ADDRESS",
    "DELIVERY_ERROR",
    "UNKNOWN_ERROR",
]
EmailSearch = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EmailRecipient(_Strict):
    """`role` is null when no account has this address."""

    email: str
    full_name: str | None
    role: Literal["tenant", "owner", "admin"] | None
    avatar_url: str | None


class AdminEmailStatusItem(_Strict):
    id: UUID
    recipient: EmailRecipient
    event_type: str
    event_label: str
    category: EmailCategory
    status: EmailOutboxStatus
    attempts: int
    max_attempts: int
    error_code: EmailErrorCode | None
    created_at: datetime
    # The earliest time of the next attempt.
    send_after: datetime
    # When the provider accepted it. Null until then.
    sent_at: datetime | None
    delivered_at: datetime | None
    failed_at: datetime | None


class EmailStatusCounts(_Strict):
    queued: int
    sending: int
    accepted_by_provider: int
    delivered: int
    failed: int


class EmailDeliverySummary(_Strict):
    """Covers the whole outbox, whatever the list is filtered by."""

    counts: EmailStatusCounts
    delivered_24h: int
    failed_24h: int
    oldest_queued_at: datetime | None
    # Queued for more than 30 minutes.
    stale_queued: int
    # Accepted by the provider in each of the last 24 hours, oldest first, without simulated sends.
    hourly_sends: list[int] = Field(min_length=24, max_length=24)


class AdminEmailStatusListResponse(_Strict):
    items: list[AdminEmailStatusItem]
    total: int = Field(ge=0)
    limit: int
    offset: int
    summary: EmailDeliverySummary
    generated_at: datetime
