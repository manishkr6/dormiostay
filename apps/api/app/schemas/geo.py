"""Pydantic schemas for T-19 Geoapify address autocomplete and geocoding."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

GeoText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class GeoSuggestion(BaseModel):
    """Normalized address autocomplete suggestion returned to Web and Native Mobile."""

    model_config = ConfigDict(extra="forbid", strict=True)

    attribution: GeoText | None = None
    formatted: GeoText
    address_line1: GeoText | None = None
    suburb: GeoText | None = None
    city: GeoText | None = None
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    place_id: GeoText | None = None
    country_code: GeoText | None = None


class GeoAutocompleteResponse(BaseModel):
    """Shared response contract for GET /api/v1/geo/autocomplete."""

    model_config = ConfigDict(extra="forbid")

    suggestions: list[GeoSuggestion]
    cached: bool


class GeoGeocodeResult(GeoSuggestion):
    """Normalized forward/reverse geocoding result."""


class GeoReverseResponse(BaseModel):
    """Response contract for GET /api/v1/geo/reverse. No address nearby is not an error."""

    model_config = ConfigDict(extra="forbid")

    result: GeoGeocodeResult | None
