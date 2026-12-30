"""Pydantic schemas for T-23 Owner dashboard and room availability updates."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator

from app.schemas.property import (
    PropertyStatus,
    PropertyVerificationStatus,
    RoomConfigurationResponse,
    SharingType,
)


class OwnerListingCounts(BaseModel):
    total: int = 0
    draft: int = 0
    pending_review: int = 0
    changes_requested: int = 0
    approved: int = 0
    rejected: int = 0
    suspended: int = 0
    archived: int = 0


class OwnerEnquiriesStatus(BaseModel):
    supported: Literal[False] = False
    count: None = None
    label: str = "Enquiries (coming in T-40)"


class StaleAvailabilityAttentionItem(BaseModel):
    property_id: UUID
    property_name: str
    last_availability_update_at: datetime | None


class PendingVisitsAttentionItem(BaseModel):
    property_id: UUID
    property_name: str
    pending_count: int


class ChangesRequestedAttentionItem(BaseModel):
    property_id: UUID
    property_name: str
    review_notes: str | None


class OwnerNeedsAttention(BaseModel):
    stale_availability: list[StaleAvailabilityAttentionItem]
    pending_visits: list[PendingVisitsAttentionItem]
    changes_requested: list[ChangesRequestedAttentionItem]


class OwnerDashboardRoomItem(BaseModel):
    id: UUID
    property_id: UUID
    sharing_type: SharingType
    monthly_rent: int
    total_beds: int
    available_beds: int
    is_active: bool
    updated_at: datetime


class OwnerDashboardPropertyItem(BaseModel):
    id: UUID
    name: str
    slug: str
    status: PropertyStatus
    verification_status: PropertyVerificationStatus
    public_address_text: str | None
    last_availability_update_at: datetime | None
    is_availability_stale: bool
    updated_at: datetime
    total_beds: int
    available_beds: int
    pending_visit_count: int
    review_notes: str | None
    rejection_reason: str | None
    suspension_reason: str | None
    # The active cover photo, for thumbnails; None when the listing has none.
    cover_image_url: str | None = None
    rooms: list[OwnerDashboardRoomItem]


class OwnerDashboardResponse(BaseModel):
    listing_counts: OwnerListingCounts
    pending_visit_requests_count: int
    enquiries: OwnerEnquiriesStatus
    stale_threshold_days: int = 14
    needs_attention: OwnerNeedsAttention
    properties: list[OwnerDashboardPropertyItem]
    total_properties: int
    limit: int
    offset: int


OwnerAnalyticsRange = Literal["30d", "90d", "6m"]


class OwnerAnalyticsBucket(BaseModel):
    """One IST day, or one IST calendar month up to today."""

    period_start: date
    views: int
    visits: int


class OwnerAnalyticsProperty(BaseModel):
    property_id: UUID
    view_count: int
    visit_count: int


class OwnerAnalyticsResponse(BaseModel):
    range: OwnerAnalyticsRange
    bucket: Literal["day", "month"]
    period_start: date
    period_end: date
    views_total: int
    # The same number of days immediately before `period_start`.
    views_previous_period: int
    visits_total: int
    views_series: list[OwnerAnalyticsBucket]
    # Listings with at least one view or visit request in the range.
    properties: list[OwnerAnalyticsProperty]


class RoomAvailabilityUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    available_beds: StrictInt = Field(ge=0)
    expected_updated_at: datetime

    @field_validator("expected_updated_at")
    @classmethod
    def _require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("expected_updated_at must include a timezone offset or Z.")
        return value


class RoomAvailabilityUpdateResponse(BaseModel):
    room: RoomConfigurationResponse
    property_id: UUID
    last_availability_update_at: datetime
    is_availability_stale: bool = False
