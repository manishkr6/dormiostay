"""Authenticated Geoapify address autocomplete endpoint (T-19)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.api.deps import reject_ambiguous_credentials
from app.core.config import Settings, get_settings
from app.core.permissions import require_user
from app.core.rate_limit import check_geo_autocomplete_rate_limit
from app.db.models import User
from app.schemas.geo import GeoAutocompleteResponse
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
