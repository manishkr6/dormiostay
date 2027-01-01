"""Schemas for dynamic seasonal Home hero themes (public and Admin)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

HomeHeroMediaType = Literal["image", "video"]
HomeHeroTargetPlatform = Literal["all", "web", "mobile"]
HomeHeroClientPlatform = Literal["web", "mobile"]
HomeHeroThemeStatus = Literal["active_now", "scheduled", "expired", "inactive"]

HERO_TITLE_MAX_LENGTH = 100
HERO_GREETING_PREFIX_MAX_LENGTH = 60
HERO_BADGE_TEXT_MAX_LENGTH = 24
HERO_OVERLAY_MIN = 0.20
HERO_OVERLAY_MAX = 0.75
HERO_OVERLAY_DEFAULT = 0.42


def _strip_or_none(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


class PublicHomeHeroTheme(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    title: str
    media_type: HomeHeroMediaType
    effective_media_url: str
    effective_poster_url: str | None
    greeting_prefix: str | None
    badge_text: str | None
    overlay_opacity: float
    target_platform: HomeHeroTargetPlatform
    starts_at: datetime | None
    ends_at: datetime | None
    priority: int
    updated_at: datetime


class PublicHomeHeroResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    theme: PublicHomeHeroTheme | None


class AdminHomeHeroTheme(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    title: str
    media_type: HomeHeroMediaType
    media_url: str
    poster_url: str | None
    mobile_media_url: str | None
    mobile_poster_url: str | None
    greeting_prefix: str | None
    badge_text: str | None
    overlay_opacity: float
    target_platform: HomeHeroTargetPlatform
    starts_at: datetime | None
    ends_at: datetime | None
    priority: int
    is_active: bool
    status: HomeHeroThemeStatus
    created_by: UUID | None
    updated_by: UUID | None
    created_at: datetime
    updated_at: datetime


class AdminHomeHeroThemeListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    items: list[AdminHomeHeroTheme]


class HomeHeroDeleteResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    deleted_at: datetime


class HomeHeroThemeCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=HERO_TITLE_MAX_LENGTH)
    media_type: HomeHeroMediaType
    media_url: str = Field(min_length=1, max_length=2048)
    poster_url: str | None = Field(default=None, max_length=2048)
    mobile_media_url: str | None = Field(default=None, max_length=2048)
    mobile_poster_url: str | None = Field(default=None, max_length=2048)
    greeting_prefix: str | None = Field(default=None, max_length=HERO_GREETING_PREFIX_MAX_LENGTH)
    badge_text: str | None = Field(default=None, max_length=HERO_BADGE_TEXT_MAX_LENGTH)
    overlay_opacity: float = Field(
        default=HERO_OVERLAY_DEFAULT, ge=HERO_OVERLAY_MIN, le=HERO_OVERLAY_MAX
    )
    target_platform: HomeHeroTargetPlatform = "all"
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    priority: int = Field(default=0, ge=-10000, le=10000)
    is_active: bool = True

    @field_validator("title")
    @classmethod
    def _clean_title(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Title cannot be blank.")
        return stripped

    @field_validator(
        "poster_url",
        "mobile_media_url",
        "mobile_poster_url",
        "greeting_prefix",
        "badge_text",
        mode="before",
    )
    @classmethod
    def _normalize_optional_text(cls, value: object) -> object:
        if isinstance(value, str):
            return _strip_or_none(value)
        return value

    @field_validator("media_url")
    @classmethod
    def _clean_media_url(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("media_url cannot be blank.")
        return stripped

    @model_validator(mode="after")
    def _check_window_and_video_poster(self) -> HomeHeroThemeCreateRequest:
        if self.media_type == "video" and not self.poster_url:
            raise ValueError("poster_url is required when media_type is 'video'.")
        if (
            self.starts_at is not None
            and self.ends_at is not None
            and self.ends_at <= self.starts_at
        ):
            raise ValueError("ends_at must be later than starts_at.")
        return self


class HomeHeroThemeUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=HERO_TITLE_MAX_LENGTH)
    media_type: HomeHeroMediaType | None = None
    media_url: str | None = Field(default=None, min_length=1, max_length=2048)
    poster_url: str | None = Field(default=None, max_length=2048)
    mobile_media_url: str | None = Field(default=None, max_length=2048)
    mobile_poster_url: str | None = Field(default=None, max_length=2048)
    greeting_prefix: str | None = Field(default=None, max_length=HERO_GREETING_PREFIX_MAX_LENGTH)
    badge_text: str | None = Field(default=None, max_length=HERO_BADGE_TEXT_MAX_LENGTH)
    overlay_opacity: float | None = Field(default=None, ge=HERO_OVERLAY_MIN, le=HERO_OVERLAY_MAX)
    target_platform: HomeHeroTargetPlatform | None = None
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    priority: int | None = Field(default=None, ge=-10000, le=10000)
    is_active: bool | None = None

    @field_validator("title")
    @classmethod
    def _clean_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            raise ValueError("Title cannot be blank.")
        return stripped

    @field_validator(
        "poster_url",
        "mobile_media_url",
        "mobile_poster_url",
        "greeting_prefix",
        "badge_text",
        mode="before",
    )
    @classmethod
    def _normalize_optional_text(cls, value: object) -> object:
        if isinstance(value, str):
            return _strip_or_none(value)
        return value

    @field_validator("media_url")
    @classmethod
    def _clean_media_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            raise ValueError("media_url cannot be blank.")
        return stripped


class HomeHeroUploadParamsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    media_type: HomeHeroMediaType


class HomeHeroUploadParamsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cloud_name: str
    api_key: str
    timestamp: int
    signature: str
    upload_url: str
    folder: str
    public_id: str
    expected_public_id: str
    resource_type: HomeHeroMediaType
    allowed_formats: list[str]
    max_file_size: int
    delivery_transform: str
    expires_in: int
