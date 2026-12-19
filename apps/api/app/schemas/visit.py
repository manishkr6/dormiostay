"""Pydantic v2 schemas for T-29 visit requests and status machine."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

VisitStatus = Literal[
    "pending",
    "accepted",
    "rejected",
    "reschedule_requested",
    "confirmed",
    "completed",
    "cancelled",
    "no_show",
]

VisitAction = Literal[
    "cancel",
    "accept",
    "reject",
    "propose-new-time",
    "confirm-new-time",
    "tenant-confirm-completed",
    "mark-no-show",
]


def _normalize_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _require_aware_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Datetime must include a timezone offset (e.g. Z or +05:30).")
    return value.astimezone(UTC)


class VisitCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    property_id: UUID
    room_configuration_id: UUID | None = None
    requested_datetime: datetime
    message: str | None = Field(default=None, max_length=500)

    @field_validator("requested_datetime")
    @classmethod
    def validate_requested_datetime(cls, value: datetime) -> datetime:
        normalized = _require_aware_utc(value)
        assert normalized is not None
        return normalized

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str | None) -> str | None:
        return _normalize_optional_text(value)


class VisitPatchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: VisitAction
    proposed_datetime: datetime | None = None
    note: str | None = Field(default=None, max_length=500)

    @field_validator("proposed_datetime")
    @classmethod
    def validate_proposed_datetime(cls, value: datetime | None) -> datetime | None:
        return _require_aware_utc(value)

    @field_validator("note")
    @classmethod
    def validate_note(cls, value: str | None) -> str | None:
        return _normalize_optional_text(value)


class VisitEventResponse(BaseModel):
    id: UUID
    actor_id: UUID
    actor_role: str
    action: str
    from_status: VisitStatus | None
    to_status: VisitStatus
    note: str | None
    scheduled_datetime: datetime | None
    created_at: datetime


class VisitResponse(BaseModel):
    id: UUID
    property_id: UUID
    # Both null when the caller can no longer see the listing; `property_id` still identifies it.
    property_name: str | None
    property_slug: str | None
    room_configuration_id: UUID | None
    room_sharing_type: str | None
    tenant_id: UUID
    tenant_name: str | None
    owner_phone: str | None
    requested_datetime: datetime
    proposed_datetime: datetime | None
    effective_scheduled_datetime: datetime
    message: str | None
    status: VisitStatus
    owner_response_note: str | None
    tenant_confirmed_completed_at: datetime | None
    created_at: datetime
    updated_at: datetime
    events: list[VisitEventResponse]


class VisitListResponse(BaseModel):
    items: list[VisitResponse]
    total: int
