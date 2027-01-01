"""Public cached read and Web-only Admin CRUD routes for dynamic seasonal Home hero themes."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.permissions import require_admin
from app.db.models import User
from app.db.session import get_public_search_session, get_session
from app.schemas.home_hero import (
    AdminHomeHeroTheme,
    AdminHomeHeroThemeListResponse,
    HomeHeroClientPlatform,
    HomeHeroDeleteResponse,
    HomeHeroThemeCreateRequest,
    HomeHeroThemeUpdateRequest,
    HomeHeroUploadParamsRequest,
    HomeHeroUploadParamsResponse,
    PublicHomeHeroResponse,
)
from app.services import home_hero_service

public_home_hero_router = APIRouter(tags=["public-home-hero"])

admin_home_hero_router = APIRouter(
    tags=["admin-home-hero"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@public_home_hero_router.get("/public/home-hero", response_model=PublicHomeHeroResponse)
async def get_public_home_hero(
    response: Response,
    platform: Annotated[HomeHeroClientPlatform, Query()],
    session: Annotated[AsyncSession, Depends(get_public_search_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> PublicHomeHeroResponse:
    """Return the active seasonal Home hero theme for `web` or `mobile` (or `{theme: null}`)."""
    response.headers["Cache-Control"] = "public, max-age=60"
    return await home_hero_service.get_public_home_hero(
        session,
        platform=platform,
        settings=settings,
    )


@admin_home_hero_router.get(
    "/home-hero-themes",
    response_model=AdminHomeHeroThemeListResponse,
)
async def list_admin_home_hero_themes(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminHomeHeroThemeListResponse:
    """List all non-deleted seasonal Home hero themes with computed live status."""
    _no_store(response)
    return await home_hero_service.list_admin_themes(session)


@admin_home_hero_router.post(
    "/home-hero-themes/upload-params",
    response_model=HomeHeroUploadParamsResponse,
)
async def create_home_hero_upload_params(
    response: Response,
    payload: HomeHeroUploadParamsRequest,
    _admin: Annotated[User, Depends(require_admin)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> HomeHeroUploadParamsResponse:
    """Return signed Cloudinary upload parameters for a hero image (5 MB) or video (15 MB)."""
    _no_store(response)
    return home_hero_service.create_upload_params(payload, settings=settings)


@admin_home_hero_router.post(
    "/home-hero-themes",
    response_model=AdminHomeHeroTheme,
    status_code=status.HTTP_201_CREATED,
)
async def create_admin_home_hero_theme(
    response: Response,
    payload: HomeHeroThemeCreateRequest,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AdminHomeHeroTheme:
    """Create a seasonal Home hero theme and invalidate cached public payloads."""
    _no_store(response)
    return await home_hero_service.create_admin_theme(
        session,
        admin_id=admin.id,
        payload=payload,
        settings=settings,
    )


@admin_home_hero_router.patch(
    "/home-hero-themes/{theme_id}",
    response_model=AdminHomeHeroTheme,
)
async def update_admin_home_hero_theme(
    theme_id: UUID,
    response: Response,
    payload: HomeHeroThemeUpdateRequest,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AdminHomeHeroTheme:
    """Update a seasonal Home hero theme and invalidate cached public payloads."""
    _no_store(response)
    return await home_hero_service.update_admin_theme(
        session,
        theme_id=theme_id,
        admin_id=admin.id,
        payload=payload,
        settings=settings,
    )


@admin_home_hero_router.delete(
    "/home-hero-themes/{theme_id}",
    response_model=HomeHeroDeleteResponse,
)
async def delete_admin_home_hero_theme(
    theme_id: UUID,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> HomeHeroDeleteResponse:
    """Soft-delete a seasonal Home hero theme and invalidate cached public payloads."""
    _no_store(response)
    return await home_hero_service.delete_admin_theme(
        session,
        theme_id=theme_id,
        admin_id=admin.id,
        settings=settings,
    )
