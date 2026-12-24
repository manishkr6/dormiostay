"""Authenticated Geoapify address autocomplete and reverse geocoding endpoints (T-19)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.api.deps import reject_ambiguous_credentials
from app.core.config import Settings, get_settings
from app.core.permissions import require_user
from app.core.rate_limit import (
    check_geo_autocomplete_rate_limit,
    check_geo_reverse_rate_limit,
)
from app.db.models import User
from app.schemas.geo import GeoAutocompleteResponse, GeoReverseResponse
from app.services import geo_service

geo_router = APIRouter(
    prefix="/geo",
    tags=["geo"],
    dependencies=[Depends(reject_ambiguous_credentials)],
)


@geo_router.get("/autocomplete", response_model=GeoAutocompleteResponse)
async def geo_autocomplete(
    response: Response,
    text: Annotated[str, Query(description="Address search query (minimum 3 characters)")],
    user: Annotated[User, Depends(require_user)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> GeoAutocompleteResponse:
    await check_geo_autocomplete_rate_limit(response, user_id=user.id, settings=settings)
    return await geo_service.autocomplete(text, settings=settings)


@geo_router.get("/reverse", response_model=GeoReverseResponse)
async def geo_reverse(
    response: Response,
    lat: Annotated[float, Query(ge=-90, le=90, allow_inf_nan=False, description="WGS84 latitude")],
    lon: Annotated[
        float, Query(ge=-180, le=180, allow_inf_nan=False, description="WGS84 longitude")
    ],
    user: Annotated[User, Depends(require_user)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> GeoReverseResponse:
    """Address nearest to a position. Any signed-in account may ask, approved Owner or not."""
    await check_geo_reverse_rate_limit(response, user_id=user.id, settings=settings)
    return GeoReverseResponse(result=await geo_service.reverse_geocode(lat, lon, settings=settings))
