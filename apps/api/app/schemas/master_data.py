"""Pydantic v2 schemas for T-15 master data (locations, institutions, amenities, categories)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

LocationType = Literal["country", "state", "district", "city", "neighbourhood"]

LOCATION_LEVEL_ORDER: dict[str, int] = {
    "country": 0,
    "state": 1,
    "district": 2,
    "city": 3,
    "neighbourhood": 4,
}


def _clean_text(value: str, *, field_name: str, max_length: int) -> str:
    cleaned = " ".join(value.split())
    if not cleaned:
        raise ValueError(f"{field_name} cannot be blank.")
    if len(cleaned) > max_length:
        raise ValueError(f"{field_name} must be at most {max_length} characters.")
    return cleaned


def _clean_aliases(values: list[str]) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for raw in values:
        cleaned = " ".join(raw.split())
        if not cleaned:
            continue
        if len(cleaned) > 120:
            raise ValueError("Each alias must be at most 120 characters.")
        key = cleaned.casefold()
        if key not in seen:
            seen.add(key)
            result.append(cleaned)
    return result


def _validate_coordinates(latitude: float | None, longitude: float | None) -> None:
    if (latitude is None) != (longitude is None):
        raise ValueError("Latitude and longitude must both be provided or both omitted.")


class LocationPublicResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    type: LocationType
    parent_id: UUID | None
    latitude: float | None
    longitude: float | None
    aliases: list[str]
    display_order: int


class LocationAdminResponse(LocationPublicResponse):
    is_active: bool
    created_at: datetime
    updated_at: datetime


class LocationListPublicResponse(BaseModel):
    items: list[LocationPublicResponse]


class LocationListAdminResponse(BaseModel):
    items: list[LocationAdminResponse]


class LocationCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=160)
    type: LocationType
    parent_id: UUID | None = None
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    aliases: list[str] = Field(default_factory=list, max_length=50)
    display_order: int = Field(default=0, ge=0, le=10000)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _clean_text(value, field_name="Location name", max_length=160)

    @field_validator("aliases")
    @classmethod
    def validate_aliases(cls, value: list[str]) -> list[str]:
        return _clean_aliases(value)

    @model_validator(mode="after")
    def validate_coords_and_parent(self) -> LocationCreateRequest:
        _validate_coordinates(self.latitude, self.longitude)
        if self.type == "country" and self.parent_id is not None:
            raise ValueError("A country location cannot have a parent_id.")
        return self


class LocationUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=160)
    type: LocationType | None = None
    parent_id: UUID | None = None
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    aliases: list[str] | None = Field(default=None, max_length=50)
    display_order: int | None = Field(default=None, ge=0, le=10000)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _clean_text(value, field_name="Location name", max_length=160)

    @field_validator("aliases")
    @classmethod
    def validate_aliases(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return _clean_aliases(value)

    @model_validator(mode="after")
    def validate_non_empty(self) -> LocationUpdateRequest:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided for update.")
        return self


class InstitutionPublicResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    aliases: list[str]
    location_id: UUID
    latitude: float | None
    longitude: float | None


class InstitutionAdminResponse(InstitutionPublicResponse):
    is_active: bool
    created_at: datetime
    updated_at: datetime


class InstitutionListPublicResponse(BaseModel):
    items: list[InstitutionPublicResponse]


class InstitutionListAdminResponse(BaseModel):
    items: list[InstitutionAdminResponse]


class InstitutionCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    location_id: UUID
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    aliases: list[str] = Field(default_factory=list, max_length=50)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _clean_text(value, field_name="Institution name", max_length=200)

    @field_validator("aliases")
    @classmethod
    def validate_aliases(cls, value: list[str]) -> list[str]:
        return _clean_aliases(value)

    @model_validator(mode="after")
    def validate_coords(self) -> InstitutionCreateRequest:
        _validate_coordinates(self.latitude, self.longitude)
        return self


class InstitutionUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    location_id: UUID | None = None
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    aliases: list[str] | None = Field(default=None, max_length=50)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _clean_text(value, field_name="Institution name", max_length=200)

    @field_validator("aliases")
    @classmethod
    def validate_aliases(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return _clean_aliases(value)

    @model_validator(mode="after")
    def validate_non_empty(self) -> InstitutionUpdateRequest:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided for update.")
        return self


class AmenityPublicResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    icon: str | None


class AmenityAdminResponse(AmenityPublicResponse):
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AmenityListPublicResponse(BaseModel):
    items: list[AmenityPublicResponse]


class AmenityListAdminResponse(BaseModel):
    items: list[AmenityAdminResponse]


class AmenityCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    icon: str | None = Field(default=None, max_length=80)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _clean_text(value, field_name="Amenity name", max_length=120)

    @field_validator("icon")
    @classmethod
    def validate_icon(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        return cleaned or None


class AmenityUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    icon: str | None = Field(default=None, max_length=80)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _clean_text(value, field_name="Amenity name", max_length=120)

    @field_validator("icon")
    @classmethod
    def validate_icon(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        return cleaned or None

    @model_validator(mode="after")
    def validate_non_empty(self) -> AmenityUpdateRequest:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided for update.")
        return self


class PropertyCategoryPublicResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str


class PropertyCategoryAdminResponse(PropertyCategoryPublicResponse):
    is_active: bool
    created_at: datetime
    updated_at: datetime


class PropertyCategoryListPublicResponse(BaseModel):
    items: list[PropertyCategoryPublicResponse]


class PropertyCategoryListAdminResponse(BaseModel):
    items: list[PropertyCategoryAdminResponse]


class PropertyCategoryCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _clean_text(value, field_name="Category name", max_length=120)


class PropertyCategoryUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _clean_text(value, field_name="Category name", max_length=120)

    @model_validator(mode="after")
    def validate_non_empty(self) -> PropertyCategoryUpdateRequest:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided for update.")
        return self
