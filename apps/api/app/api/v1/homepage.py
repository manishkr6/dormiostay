"""Public read-only homepage endpoint for T-25."""

from __future__ import annotations

from fastapi import APIRouter

from app.schemas.homepage import PublicHomepageResponse
from app.services.homepage_service import get_public_homepage_content

public_homepage_router = APIRouter(tags=["public-homepage"])


@public_homepage_router.get("/homepage", response_model=PublicHomepageResponse)
async def get_public_homepage() -> PublicHomepageResponse:
    """Return published public homepage configuration."""

    return get_public_homepage_content()
