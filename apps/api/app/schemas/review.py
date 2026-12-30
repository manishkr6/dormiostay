"""Pydantic schemas for visit-gated property reviews and owner replies."""

from __future__ import annotations

import re
import unicodedata
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.host_application import _reject_full_aadhaar

REVIEW_TEXT_MAX = 500
REVIEW_PAGE_DEFAULT = 10
REVIEW_PAGE_MAX = 50

IneligibleReason = Literal[
    "email_unverified",
    "no_completed_visit",
    "is_owner",
    "already_reviewed",
    "role_not_allowed",
]
ReviewStatus = Literal["published", "hidden"]

_PHONE_RUN_RE = re.compile(r"(?:\+?\d[\s()./_-]*){7,}")
_ORDINARY_NUMBER = re.compile(r"(?:\d{1,6}\.\d{1,2}|(?:19|20)\d{2}-(?:19|20)\d{2})")


def contains_phone_number(value: str) -> bool:
    normalized = []
    for char in unicodedata.normalize("NFKC", value):
        category = unicodedata.category(char)
        if category in {"Cf", "Mn", "Me"}:
            continue
        if category == "Nd":
            char = str(unicodedata.decimal(char))
        elif category == "Pd" or char == "−":
            char = "-"
        normalized.append(char)
    plain = "".join(normalized)
    return any(
        not _ORDINARY_NUMBER.fullmatch(m.group().rstrip(" .)"))
        for m in _PHONE_RUN_RE.finditer(plain)
    )


def _clean_review_text(
    value: str | None, *, field_label: str, required: bool = False
) -> str | None:
    if value is None:
        if required:
            raise ValueError(f"{field_label} cannot be empty.")
        return None
    cleaned = value.strip()
    if "\x00" in cleaned:
        raise ValueError(f"{field_label} contains an unsupported character.")
    if not cleaned:
        if required:
            raise ValueError(f"{field_label} cannot be empty.")
        return None
    if len(cleaned) > REVIEW_TEXT_MAX:
        raise ValueError(f"{field_label} must be {REVIEW_TEXT_MAX} characters or fewer.")
    if contains_phone_number(cleaned):
        raise ValueError(f"Please do not include phone numbers in your {field_label.lower()}.")
    return cleaned


class ReviewSubRatings(BaseModel):
    cleanliness: float | None = None
    food: float | None = None
    wifi_power: float | None = None
    safety: float | None = None


class ReviewSummary(BaseModel):
    review_count: int = 0
    rating_avg: float | None = None
    distribution: dict[str, int] = Field(
        default_factory=lambda: {"5": 0, "4": 0, "3": 0, "2": 0, "1": 0}
    )
    sub_rating_avgs: ReviewSubRatings = Field(default_factory=ReviewSubRatings)


class ReviewItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    property_id: UUID
    reviewer_display_name: str
    reviewer_initials: str
    verified_visit: bool = True
    rating: int
    cleanliness_rating: int | None = None
    food_rating: int | None = None
    wifi_power_rating: int | None = None
    safety_rating: int | None = None
    comment: str | None = None
    owner_reply: str | None = None
    owner_replied_at: datetime | None = None
    status: ReviewStatus = "published"
    created_at: datetime
    updated_at: datetime
    is_mine: bool = False


class EligibleVisit(BaseModel):
    visit_request_id: UUID
    confirmed_at: datetime


class OwnReview(ReviewItem):
    visit_request_id: UUID
    moderation_reason: str | None


class ReviewViewerState(BaseModel):
    can_review: bool = False
    ineligible_reason: IneligibleReason | None = None
    my_reviews: list[OwnReview] = Field(default_factory=list)
    eligible_visits: list[EligibleVisit] = Field(default_factory=list)
    is_owner: bool = False


class PropertyReviewsResponse(BaseModel):
    summary: ReviewSummary
    items: list[ReviewItem]
    total: int
    limit: int
    offset: int
    viewer_state: ReviewViewerState


class ReviewCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    visit_request_id: UUID
    rating: int = Field(ge=1, le=5)
    cleanliness_rating: int | None = Field(default=None, ge=1, le=5)
    food_rating: int | None = Field(default=None, ge=1, le=5)
    wifi_power_rating: int | None = Field(default=None, ge=1, le=5)
    safety_rating: int | None = Field(default=None, ge=1, le=5)
    comment: str | None = None

    @field_validator("comment")
    @classmethod
    def validate_comment(cls, value: str | None) -> str | None:
        return _clean_review_text(value, field_label="Comment", required=False)


class ReviewUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rating: int | None = Field(default=None, ge=1, le=5)
    cleanliness_rating: int | None = Field(default=None, ge=1, le=5)
    food_rating: int | None = Field(default=None, ge=1, le=5)
    wifi_power_rating: int | None = Field(default=None, ge=1, le=5)
    safety_rating: int | None = Field(default=None, ge=1, le=5)
    comment: str | None = None

    @field_validator("comment")
    @classmethod
    def validate_comment(cls, value: str | None) -> str | None:
        return _clean_review_text(value, field_label="Comment", required=False)


class OwnerReplyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reply: str

    @field_validator("reply")
    @classmethod
    def validate_reply(cls, value: str) -> str:
        cleaned = _clean_review_text(value, field_label="Reply", required=True)
        assert cleaned is not None
        return cleaned


class AdminReviewStatusRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["hide", "restore"]
    internal_note: str = Field(min_length=5, max_length=2000)
    user_facing_reason: str = Field(min_length=5, max_length=1000)

    @field_validator("internal_note", "user_facing_reason")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = _reject_full_aadhaar(value, "this field") or ""
        if "\x00" in cleaned:
            raise ValueError("Text contains an unsupported character.")
        if len(cleaned) < 5:
            raise ValueError("Record a reason of at least 5 characters.")
        return cleaned
