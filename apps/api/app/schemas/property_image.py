"""Pydantic schemas for T-20 Owner property photo signing, confirmation, and management."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.cloudinary import MAX_IMAGE_BYTES

AllowedImageContentType = Literal["image/jpeg", "image/png", "image/webp"]


class PropertyImageSignRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content_type: AllowedImageContentType
    size_bytes: int = Field(gt=0, le=MAX_IMAGE_BYTES)


class PropertyImageSignResponse(BaseModel):
    cloud_name: str
    api_key: str
    timestamp: int
    signature: str
    signature_algorithm: Literal["sha256"] = "sha256"
    upload_url: str
    folder: str
    public_id: str
    allowed_formats: list[str]
    max_file_size: int
    overwrite: bool = False
    upload_token: str
    expires_in: int


class PropertyImageConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    upload_token: str = Field(min_length=10, max_length=2048)
    alt_text: str = Field(min_length=3, max_length=250)
    is_cover: bool = False
    public_id: str | None = Field(default=None, max_length=255)
    secure_url: str | None = Field(default=None, max_length=1024)

    @field_validator("alt_text")
    @classmethod
    def validate_alt_text(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3 or len(cleaned) > 250:
            raise ValueError("Alt text must be between 3 and 250 characters.")
        return cleaned


class PropertyImageUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    alt_text: str | None = Field(default=None, min_length=3, max_length=250)
    is_cover: bool | None = None

    @field_validator("alt_text")
    @classmethod
    def validate_alt_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 3 or len(cleaned) > 250:
            raise ValueError("Alt text must be between 3 and 250 characters.")
        return cleaned


class PropertyImageReorderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    image_ids: list[UUID] = Field(min_length=1, max_length=12)
