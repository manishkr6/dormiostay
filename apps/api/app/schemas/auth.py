"""Pydantic schemas for authentication and session validation."""

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictStr, field_validator

from app.core.policies import POLICY_VERSION_PATTERN

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class SignupRequest(BaseModel):
    """Public account registration payload. Only Tenant and Owner roles permitted."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., max_length=255, description="User email address")
    password: str = Field(..., min_length=1, description="Plaintext password")
    role: str = Field(..., description="Public registration role; admin is strictly rejected")
    full_name: str = Field(..., min_length=1, max_length=200, description="Full name for profile")
    phone: str | None = Field(default=None, max_length=30, description="Optional contact phone")
    institution_id: UUID | None = Field(
        default=None, description="Optional associated institution UUID"
    )
    terms_version: StrictStr = Field(
        ...,
        max_length=40,
        pattern=POLICY_VERSION_PATTERN,
        description="Version of the Terms of Use that was shown and accepted",
    )
    privacy_version: StrictStr = Field(
        ...,
        max_length=40,
        pattern=POLICY_VERSION_PATTERN,
        description="Version of the Privacy Policy that was shown and accepted",
    )

    @field_validator("email", mode="before")
    @classmethod
    def strip_email(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value

    @field_validator("full_name", mode="before")
    @classmethod
    def strip_full_name(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value

    @field_validator("phone", mode="before")
    @classmethod
    def strip_phone(cls, value: str | None) -> str | None:
        return value.strip() if isinstance(value, str) else value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        cleaned = value.strip()
        if not EMAIL_PATTERN.match(cleaned):
            raise ValueError("Invalid email address format.")
        return cleaned


class LoginRequest(BaseModel):
    """Authentication login payload for Web and Native Mobile clients."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., max_length=255, description="User email address")
    password: str = Field(..., min_length=1, description="Account password")
    client_type: Literal["web", "native"] = Field(
        default="web",
        description=(
            "Explicit client transport mode: 'web' issues HttpOnly cookie; "
            "'native' issues opaque token in body"
        ),
    )

    @field_validator("email", mode="before")
    @classmethod
    def strip_email(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        cleaned = value.strip()
        if not EMAIL_PATTERN.match(cleaned):
            raise ValueError("Invalid email address format.")
        return cleaned


class UserResponse(BaseModel):
    """Safe user account representation without sensitive security attributes."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    role: str
    status: str
    email_verified: bool
    created_at: datetime


class ProfileResponse(BaseModel):
    """Safe user profile representation."""

    model_config = ConfigDict(from_attributes=True)

    full_name: str
    phone: str | None = None
    avatar_url: str | None = None
    gender: str | None = None
    preferred_budget_min: int | None = None
    preferred_budget_max: int | None = None
    preferred_areas: list[str] = Field(default_factory=list)
    institution_id: UUID | None = None


class MeResponse(BaseModel):
    """Current authenticated user and profile information."""

    user: UserResponse
    profile: ProfileResponse | None = None


class AuthResponseWeb(BaseModel):
    """Web login response payload. Token is transported exclusively via HttpOnly cookie."""

    user: UserResponse


class AuthResponseNative(BaseModel):
    """Native mobile login response payload. Token is returned once for SecureStore."""

    token: str
    user: UserResponse


class StatusResponse(BaseModel):
    """Generic status response."""

    status: str = "ok"


class CsrfResponse(BaseModel):
    """CSRF token bootstrap response (T-07)."""

    token: str


class VerifyEmailRequest(BaseModel):
    """Payload to verify email using an action token."""

    model_config = ConfigDict(extra="forbid")

    token: str = Field(..., min_length=1, max_length=255, description="Verification action token")

    @field_validator("token", mode="before")
    @classmethod
    def strip_token(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value


class ResendVerificationRequest(BaseModel):
    """Payload to request resending a verification email."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., max_length=255, description="Account email address")

    @field_validator("email", mode="before")
    @classmethod
    def strip_email(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        cleaned = value.strip()
        if not EMAIL_PATTERN.match(cleaned):
            raise ValueError("Invalid email address format.")
        return cleaned


class VerificationResponse(BaseModel):
    """Response payload for email verification actions."""

    model_config = ConfigDict(extra="forbid")

    status: str = Field(default="ok")
    message: str = Field(..., description="Human-readable result message")


class ForgotPasswordRequest(BaseModel):
    """Payload to request a password reset link (T-11)."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., max_length=255, description="Account email address")

    @field_validator("email", mode="before")
    @classmethod
    def strip_email(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        cleaned = value.strip()
        if not EMAIL_PATTERN.match(cleaned):
            raise ValueError("Invalid email address format.")
        return cleaned


class ResetPasswordRequest(BaseModel):
    """Payload to reset account password using an action token (T-11)."""

    model_config = ConfigDict(extra="forbid")

    token: str = Field(..., min_length=1, max_length=255, description="Password reset action token")
    new_password: str = Field(
        ..., min_length=1, max_length=255, description="New plaintext password"
    )

    @field_validator("token", mode="before")
    @classmethod
    def strip_token(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value


class AdminLoginRequest(BaseModel):
    """Web-only administrator login payload (T-13)."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., max_length=255, description="Admin account email address")
    password: str = Field(..., min_length=1, max_length=255, description="Admin plaintext password")

    @field_validator("email", mode="before")
    @classmethod
    def strip_email(cls, value: str) -> str:
        return value.strip() if isinstance(value, str) else value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        cleaned = value.strip()
        if not EMAIL_PATTERN.match(cleaned):
            raise ValueError("Invalid email address format.")
        return cleaned


class AdminLoginResponse(BaseModel):
    """Pre-MFA challenge response after primary admin credential verification."""

    model_config = ConfigDict(extra="forbid")

    mfa_required: bool = True
    mfa_enrolled: bool
    challenge_expires_at: datetime


class AdminMfaSetupRequest(BaseModel):
    """Payload for staging a new TOTP secret (reauth required for active admins)."""

    model_config = ConfigDict(extra="forbid")

    current_password: str | None = Field(default=None, min_length=1, max_length=255)


class AdminMfaSetupResponse(BaseModel):
    """TOTP enrollment setup payload returned only to the authenticated setup caller."""

    model_config = ConfigDict(extra="forbid")

    otpauth_uri: str
    secret: str
    issuer: str = "DormioStay"


class AdminMfaEnableRequest(BaseModel):
    """TOTP proof-of-possession code to enable or rotate admin MFA."""

    model_config = ConfigDict(extra="forbid")

    code: str = Field(..., min_length=6, max_length=12)


class AdminMfaEnableResponse(BaseModel):
    """Issued MFA-verified admin session info and one-time recovery codes."""

    model_config = ConfigDict(extra="forbid")

    user: UserResponse
    recovery_codes: list[str]


class AdminMfaVerifyRequest(BaseModel):
    """TOTP or single-use recovery code to complete an admin login challenge."""

    model_config = ConfigDict(extra="forbid")

    code: str = Field(..., min_length=6, max_length=32)


class AdminRecoveryRegenerateRequest(BaseModel):
    """Reauthenticated request to invalidate and regenerate all recovery codes."""

    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(..., min_length=1, max_length=255)


class AdminRecoveryRegenerateResponse(BaseModel):
    """Newly generated single-use recovery codes (shown once)."""

    model_config = ConfigDict(extra="forbid")

    recovery_codes: list[str]
