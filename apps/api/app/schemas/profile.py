"""Pydantic schemas for authenticated own-profile retrieval and updates (T-14P)."""

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

PHONE_PATTERN = re.compile(r"^[0-9+\-\s()]{7,20}$")
ALLOWED_GENDERS = ("female", "male", "non_binary", "prefer_not_to_say")


class OwnProfileAccountResponse(BaseModel):
    """Safe account state derived exclusively from the validated user session."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    email: str
    role: Literal["tenant", "owner"]
    status: Literal["active", "suspended", "banned"]
    email_verified: bool
    created_at: datetime
    owner_application_status: (
        Literal["not_available", "draft", "submitted", "needs_info", "approved", "rejected"] | None
    ) = None


class OwnProfileDataResponse(BaseModel):
    """Safe profile fields from user_profiles (excludes internal/admin/audit fields)."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    full_name: str
    phone: str | None = None
    avatar_url: str | None = None
    gender: str | None = None
    preferred_budget_min: int | None = None
    preferred_budget_max: int | None = None
    preferred_areas: list[str] = Field(default_factory=list)
    institution_id: UUID | None = None


class OwnProfileResponse(BaseModel):
    """Combined own-account and profile response for Web and Native Mobile clients."""

    model_config = ConfigDict(extra="forbid")

    account: OwnProfileAccountResponse
    profile: OwnProfileDataResponse


class UpdateProfileRequest(BaseModel):
    """Strict allowlist of client-editable profile fields (T-14P).

    Protected identity, email, password, role, verification, owner approval,
    account status, MFA, and audit fields are rejected via extra='forbid'.
    """

    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(
        default=None,
        description="Display full name (2-120 characters; cannot be cleared to null)",
    )
    phone: str | None = Field(
        default=None,
        description="Optional contact phone number (7-20 characters, or null to clear)",
    )
    gender: Literal["female", "male", "non_binary", "prefer_not_to_say"] | None = Field(
        default=None,
        description="Optional tenant gender preference (tenant only)",
    )
    preferred_budget_min: int | None = Field(
        default=None,
        strict=True,
        ge=0,
        le=1_000_000,
        description="Minimum monthly budget in INR (tenant only)",
    )
    preferred_budget_max: int | None = Field(
        default=None,
        strict=True,
        ge=0,
        le=1_000_000,
        description="Maximum monthly budget in INR (tenant only)",
    )
    preferred_areas: list[str] | None = Field(
        default=None,
        description="Preferred neighbourhood names (tenant only, up to 10 items)",
    )

    @field_validator("full_name", mode="before")
    @classmethod
    def validate_full_name(cls, value: object) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Full name must be a string.")
        cleaned = value.strip()
        if len(cleaned) < 2 or len(cleaned) > 120:
            raise ValueError("Full name must be between 2 and 120 characters.")
        return cleaned

    @field_validator("phone", mode="before")
    @classmethod
    def validate_phone(cls, value: object) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Phone number must be a string.")
        cleaned = value.strip()
        if not cleaned:
            return None
        if not PHONE_PATTERN.match(cleaned):
            raise ValueError("Phone number must be 7-20 valid phone characters.")
        return cleaned

    @field_validator("preferred_areas", mode="before")
    @classmethod
    def validate_preferred_areas(cls, value: object) -> list[str] | None:
        if value is None:
            return None
        if not isinstance(value, list):
            raise ValueError("Preferred areas must be a list of strings.")
        cleaned_areas: list[str] = []
        seen: set[str] = set()
        for item in value:
            if not isinstance(item, str):
                raise ValueError("Each preferred area must be a string.")
            area = item.strip()
            if not area:
                continue
            if len(area) > 80:
                raise ValueError("Each preferred area must be at most 80 characters.")
            key = area.lower()
            if key not in seen:
                seen.add(key)
                cleaned_areas.append(area)
        if len(cleaned_areas) > 10:
            raise ValueError("You can select at most 10 preferred areas.")
        return cleaned_areas

    @model_validator(mode="after")
    def validate_budget_pair(self) -> "UpdateProfileRequest":
        if (
            self.preferred_budget_min is not None
            and self.preferred_budget_max is not None
            and self.preferred_budget_max < self.preferred_budget_min
        ):
            raise ValueError("Maximum budget must be greater than or equal to minimum budget.")
        return self
