"""Pydantic schemas for T-16 host applications and private verification documents."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

AdminReviewAction = Literal["approve", "needs_info", "reject"]
OwnerAccountStatusAction = Literal["suspend", "reactivate"]
OwnerAccountStatus = Literal["active", "suspended", "banned"]

HostApplicationStatus = Literal["draft", "submitted", "needs_info", "approved", "rejected"]
DocumentType = Literal["government_id", "property_proof", "business_license", "other"]
AllowedContentType = Literal["application/pdf", "image/jpeg", "image/png"]
DocumentStatus = Literal["uploaded", "verified", "rejected"]

MAX_DOCUMENT_BYTES = 5 * 1024 * 1024
PHONE_PATTERN = re.compile(r"^[0-9+\-\s()]{7,20}$")
AADHAAR_TWELVE_DIGIT_RE = re.compile(r"(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)")


def _reject_full_aadhaar(value: str | None, field_name: str) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if AADHAAR_TWELVE_DIGIT_RE.search(cleaned):
        raise ValueError(f"Do not enter a full 12-digit Aadhaar number in {field_name}.")
    return cleaned


class HostApplicationRequest(BaseModel):
    """Create/update draft or submit a host application (owner identity comes from session)."""

    model_config = ConfigDict(extra="forbid")

    action: Literal["draft", "submit"] = "draft"
    legal_name: str = Field(..., min_length=2, max_length=120)
    business_name: str | None = Field(default=None, max_length=160)
    contact_phone: str = Field(..., min_length=7, max_length=32)
    property_address: str = Field(..., min_length=5, max_length=500)
    city_location_id: UUID | None = None
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("legal_name", "property_address")
    @classmethod
    def validate_required_text(cls, value: str, info: object) -> str:
        field_name = getattr(info, "field_name", "field")
        cleaned = _reject_full_aadhaar(value, field_name)
        if not cleaned:
            raise ValueError(f"{field_name} cannot be blank.")
        return cleaned

    @field_validator("business_name", "notes")
    @classmethod
    def validate_optional_text(cls, value: str | None, info: object) -> str | None:
        if value is None:
            return None
        field_name = getattr(info, "field_name", "field")
        cleaned = _reject_full_aadhaar(value, field_name)
        return cleaned or None

    @field_validator("contact_phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        cleaned = value.strip()
        digits = re.sub(r"\D", "", cleaned)
        if len(digits) == 12 and not (cleaned.startswith("+91") and digits.startswith("91")):
            raise ValueError("Do not enter a full 12-digit Aadhaar number as a phone number.")
        if not PHONE_PATTERN.fullmatch(cleaned) or not 7 <= len(digits) <= 15:
            raise ValueError("Enter a valid contact phone number (7 to 20 characters).")
        return cleaned


class DocumentPresignRequest(BaseModel):
    """Request a short-lived private R2 presigned PUT URL."""

    model_config = ConfigDict(extra="forbid")

    doc_type: DocumentType
    content_type: AllowedContentType
    size: int = Field(..., gt=0, le=MAX_DOCUMENT_BYTES)


class DocumentPresignResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    upload_url: str
    storage_key: str
    expires_in: int
    upload_token: str
    content_type: AllowedContentType


class DocumentConfirmRequest(BaseModel):
    """Confirm a direct-to-R2 document upload."""

    model_config = ConfigDict(extra="forbid")

    storage_key: str = Field(..., min_length=10, max_length=255)
    doc_type: DocumentType
    upload_token: str = Field(..., min_length=10, max_length=2048)


class VerificationDocumentResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: UUID
    doc_type: DocumentType
    content_type: AllowedContentType
    size_bytes: int
    status: DocumentStatus
    created_at: datetime


class HostApplicationResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: UUID
    status: HostApplicationStatus
    legal_name: str
    business_name: str | None = None
    contact_phone: str
    property_address: str
    city_location_id: UUID | None = None
    notes: str | None = None
    review_notes: str | None = None
    submitted_at: datetime | None = None
    reviewed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    documents: list[VerificationDocumentResponse] = Field(default_factory=list)


class OwnerApplicationEnvelopeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    application: HostApplicationResponse | None = None


class AdminHostApplicationSummary(BaseModel):
    """Summary item for Admin review queue (no raw documents or private storage keys)."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    owner_id: UUID
    owner_email: str
    owner_account_status: OwnerAccountStatus
    status: HostApplicationStatus
    legal_name: str
    business_name: str | None = None
    contact_phone: str
    city_location_id: UUID | None = None
    submitted_at: datetime | None = None
    reviewed_at: datetime | None = None
    updated_at: datetime
    document_count: int


class AdminHostApplicationQueueResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[AdminHostApplicationSummary]
    total: int
    page: int
    page_size: int


class AdminHostApplicationDetail(BaseModel):
    """Detailed host application view for Web Admin drawer."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    owner_id: UUID
    owner_email: str
    owner_account_status: OwnerAccountStatus
    status: HostApplicationStatus
    legal_name: str
    business_name: str | None = None
    contact_phone: str
    property_address: str
    city_location_id: UUID | None = None
    notes: str | None = None
    review_notes: str | None = None
    reviewed_by: UUID | None = None
    submitted_at: datetime | None = None
    reviewed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    documents: list[VerificationDocumentResponse] = Field(default_factory=list)


class AdminHostApplicationDecisionRequest(BaseModel):
    """Admin review decision payload with strict extra-field rejection."""

    model_config = ConfigDict(extra="forbid")

    action: AdminReviewAction
    review_notes: str = Field(min_length=5, max_length=2000)
    expected_updated_at: datetime

    @field_validator("review_notes")
    @classmethod
    def clean_review_notes(cls, value: str) -> str:
        cleaned = _reject_full_aadhaar(value, "review_notes")
        if not cleaned or len(cleaned) < 5:
            raise ValueError("A review reason of at least 5 characters is required.")
        return cleaned


class AdminOwnerAccountStatusRequest(BaseModel):
    """Admin suspension or reactivation payload for an Owner account."""

    model_config = ConfigDict(extra="forbid")

    action: OwnerAccountStatusAction
    reason: str = Field(..., min_length=5, max_length=1000)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str) -> str:
        cleaned = _reject_full_aadhaar(value, "reason")
        if not cleaned or len(cleaned) < 5:
            raise ValueError("Reason must be at least 5 characters.")
        return cleaned


class AdminOwnerAccountStatusResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    owner_id: UUID
    owner_account_status: OwnerAccountStatus
    sessions_revoked: int
    application_status: HostApplicationStatus | None = None


class AdminDocumentLinkResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str
    expires_in: int
    content_type: AllowedContentType
