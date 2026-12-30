"""Pydantic schemas for T-32 reports and Admin moderation."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, ValidationInfo, field_validator

from app.schemas.host_application import OwnerAccountStatus, _reject_full_aadhaar

# `message` (T-40) is rejected with 422 until that ticket adds it.
ReportTargetType = Literal["listing", "user", "review"]
ReportStatus = Literal["pending", "under_investigation", "action_required", "resolved", "dismissed"]
# `open` groups every status that is still being handled (T-33).
ReportStatusFilter = Literal[ReportStatus, "open"]
ReportReason = Literal[
    "inaccurate_details",
    "fake_or_scam",
    "wrong_price_or_availability",
    "unsafe",
    "inappropriate_content",
    "harassment",
    "fraud",
    "no_show_or_misconduct",
    "other",
]
REASONS_BY_TARGET: dict[str, frozenset[str]] = {
    "listing": frozenset(
        {
            "inaccurate_details",
            "fake_or_scam",
            "wrong_price_or_availability",
            "unsafe",
            "inappropriate_content",
            "other",
        }
    ),
    "user": frozenset({"harassment", "fraud", "no_show_or_misconduct", "other"}),
    "review": frozenset({"inappropriate_content", "fake_or_scam", "harassment", "unsafe", "other"}),
}

AdminReportAction = Literal[
    "investigate",
    "require_action",
    "resolve",
    "dismiss",
    "hide_listing",
    "suspend_user",
    "hide_review",
]
SANCTION_TARGET: dict[str, ReportTargetType] = {
    "hide_listing": "listing",
    "suspend_user": "user",
    "hide_review": "review",
}
ModerationActionName = Literal[
    "investigate",
    "require_action",
    "resolve",
    "dismiss",
    "hide_listing",
    "suspend_user",
    "restore_listing",
    "reactivate_user",
    "hide_review",
    "restore_review",
]

DETAILS_MIN, DETAILS_MAX = 10, 1000
REASON_MIN = 5


def _clean_reason(value: str) -> str:
    cleaned = _reject_full_aadhaar(value, "this field") or ""
    if len(cleaned) < REASON_MIN:
        raise ValueError(f"Record a reason of at least {REASON_MIN} characters.")
    return cleaned


InternalNote = Annotated[str, Field(max_length=2000), AfterValidator(_clean_reason)]
UserFacingReason = Annotated[str, Field(max_length=1000), AfterValidator(_clean_reason)]


class ReportCreateRequest(BaseModel):
    """A listing is named by `property_id`, a user through `visit_id`, a review by `review_id`."""

    model_config = ConfigDict(extra="forbid")

    target_type: ReportTargetType
    property_id: UUID | None = Field(default=None, validate_default=True)
    visit_id: UUID | None = Field(default=None, validate_default=True)
    review_id: UUID | None = Field(default=None, validate_default=True)
    reason: ReportReason
    details: str

    @field_validator("property_id", "visit_id", "review_id")
    @classmethod
    def require_matching_reference(cls, value: UUID | None, info: ValidationInfo) -> UUID | None:
        target_type = info.data.get("target_type")
        if target_type is None:
            return value  # target_type already carries its own error
        expected_map = {
            "listing": "property_id",
            "user": "visit_id",
            "review": "review_id",
        }
        expected = expected_map[target_type]
        if info.field_name == expected and value is None:
            raise ValueError(f"{expected} is required to report a {target_type}.")
        if info.field_name != expected and value is not None:
            raise ValueError(f"{info.field_name} is not used to report a {target_type}.")
        return value

    @field_validator("reason")
    @classmethod
    def match_reason_to_target(cls, value: str, info: ValidationInfo) -> str:
        target_type = info.data.get("target_type")
        if target_type is not None and value not in REASONS_BY_TARGET[target_type]:
            raise ValueError(f"This reason does not apply to a {target_type} report.")
        return value

    @field_validator("details")
    @classmethod
    def clean_details(cls, value: str) -> str:
        cleaned = value.strip()
        if "\x00" in cleaned:
            raise ValueError("Details contain an unsupported character.")
        if not DETAILS_MIN <= len(cleaned) <= DETAILS_MAX:
            raise ValueError(f"Describe what happened in {DETAILS_MIN}–{DETAILS_MAX} characters.")
        return cleaned


class ReportResponse(BaseModel):
    """The reporter's own view: no notes, handler, sanction, other reporter or own details."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    target_type: ReportTargetType
    # Always safe to show: the public listing name, or generic copy.
    target_label: str
    # Null for user reports and whenever the reporter can no longer see the listing (PR #55).
    property_name: str | None
    reason: ReportReason
    status: ReportStatus
    created_at: datetime
    updated_at: datetime


class ReportListResponse(BaseModel):
    items: list[ReportResponse]
    total: int


class AdminReportSummary(BaseModel):
    id: UUID
    target_type: ReportTargetType
    target_id: UUID
    target_label: str
    reason: ReportReason
    status: ReportStatus
    review_version: int
    reporter_email: str
    # None without a name that can be shown.
    reporter_name: str | None
    reporter_role: str
    created_at: datetime
    updated_at: datetime


class AdminReportQueueResponse(BaseModel):
    items: list[AdminReportSummary]
    total: int
    page: int
    page_size: int


class AdminReportListingTarget(BaseModel):
    property_id: UUID
    name: str
    slug: str
    status: str
    review_version: int
    owner_id: UUID
    owner_email: str
    owner_name: str | None
    owner_account_status: OwnerAccountStatus


class AdminReportUserTarget(BaseModel):
    user_id: UUID
    email: str
    # None without a name that can be shown.
    full_name: str | None
    role: str
    account_status: OwnerAccountStatus


class AdminReportReviewTarget(BaseModel):
    review_id: UUID
    property_id: UUID
    property_name: str
    property_slug: str
    rating: int
    comment: str | None
    status: Literal["published", "hidden"]
    author_email: str
    author_name: str | None
    deleted_at: datetime | None = None


class ModerationActionResponse(BaseModel):
    id: UUID
    report_id: UUID | None
    admin_id: UUID
    admin_email: str
    action: ModerationActionName
    internal_note: str | None
    user_facing_reason: str | None
    created_at: datetime


class AdminReportDetail(AdminReportSummary):
    details: str
    visit_id: UUID | None
    reporter_id: UUID
    listing: AdminReportListingTarget | None
    user: AdminReportUserTarget | None
    review: AdminReportReviewTarget | None = None
    other_open_reports: int
    # This report's decisions plus direct actions on the same target, oldest first.
    history: list[ModerationActionResponse]


class AdminReportDecisionRequest(BaseModel):
    """`internal_note` stays with Admins; `user_facing_reason` is sent to the sanctioned user."""

    model_config = ConfigDict(extra="forbid")

    action: AdminReportAction
    expected_version: int = Field(ge=1)
    internal_note: InternalNote
    user_facing_reason: UserFacingReason | None = Field(default=None, validate_default=True)
    expected_listing_version: int | None = Field(default=None, ge=1, validate_default=True)

    @field_validator("user_facing_reason")
    @classmethod
    def only_for_sanctions(cls, value: str | None, info: ValidationInfo) -> str | None:
        action = info.data.get("action")
        if action in SANCTION_TARGET and value is None:
            raise ValueError("A reason for the affected user is required for this action.")
        if action is not None and action not in SANCTION_TARGET and value is not None:
            raise ValueError("This action sends no reason to the reported user.")
        return value

    @field_validator("expected_listing_version")
    @classmethod
    def only_for_listings(cls, value: int | None, info: ValidationInfo) -> int | None:
        action = info.data.get("action")
        if action is not None and (action == "hide_listing") != (value is not None):
            raise ValueError("The listing version is required only when hiding a listing.")
        return value


class AdminUserStatusRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["suspend", "reactivate"]
    internal_note: InternalNote
    user_facing_reason: UserFacingReason


class AdminUserStatusResponse(BaseModel):
    user_id: UUID
    role: str
    account_status: OwnerAccountStatus
    sessions_revoked: int
