"""Service logic, validation, and fail-open Redis caching for seasonal Home hero themes."""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cloudinary import (
    build_hero_delivery_url,
    create_hero_upload_authorization,
    validate_hero_media_url,
)
from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import acquire_redis_client
from app.db.models import HomeHeroTheme
from app.db.repositories import home_hero_repo
from app.schemas.home_hero import (
    AdminHomeHeroTheme,
    AdminHomeHeroThemeListResponse,
    HomeHeroClientPlatform,
    HomeHeroDeleteResponse,
    HomeHeroThemeCreateRequest,
    HomeHeroThemeStatus,
    HomeHeroThemeUpdateRequest,
    HomeHeroUploadParamsRequest,
    HomeHeroUploadParamsResponse,
    PublicHomeHeroResponse,
    PublicHomeHeroTheme,
)

logger = logging.getLogger(__name__)

HOME_HERO_CACHE_TTL_SECONDS = 600  # 10 minutes
HOME_HERO_CACHE_KEYS: dict[HomeHeroClientPlatform, str] = {
    "web": "dormiostay:home_hero:web",
    "mobile": "dormiostay:home_hero:mobile",
}


def compute_theme_status(theme: HomeHeroTheme, now: datetime) -> HomeHeroThemeStatus:
    """Compute live schedule status for an Admin-listed non-deleted theme."""
    if not theme.is_active:
        return "inactive"
    if theme.starts_at is not None and theme.starts_at > now:
        return "scheduled"
    if theme.ends_at is not None and theme.ends_at < now:
        return "expired"
    return "active_now"


def to_admin_theme(theme: HomeHeroTheme, now: datetime) -> AdminHomeHeroTheme:
    return AdminHomeHeroTheme(
        id=theme.id,
        title=theme.title,
        media_type=theme.media_type,  # type: ignore[arg-type]
        media_url=theme.media_url,
        poster_url=theme.poster_url,
        mobile_media_url=theme.mobile_media_url,
        mobile_poster_url=theme.mobile_poster_url,
        greeting_prefix=theme.greeting_prefix,
        badge_text=theme.badge_text,
        overlay_opacity=float(theme.overlay_opacity),
        target_platform=theme.target_platform,  # type: ignore[arg-type]
        starts_at=theme.starts_at,
        ends_at=theme.ends_at,
        priority=theme.priority,
        is_active=theme.is_active,
        status=compute_theme_status(theme, now),
        created_by=theme.created_by,
        updated_by=theme.updated_by,
        created_at=theme.created_at,
        updated_at=theme.updated_at,
    )


def to_public_theme(
    theme: HomeHeroTheme,
    *,
    platform: HomeHeroClientPlatform,
) -> PublicHomeHeroTheme:
    if platform == "mobile":
        effective_media_url = theme.mobile_media_url or theme.media_url
        effective_poster_url = theme.mobile_poster_url or theme.poster_url
    else:
        effective_media_url = theme.media_url
        effective_poster_url = theme.poster_url
    return PublicHomeHeroTheme(
        id=theme.id,
        title=theme.title,
        media_type=theme.media_type,  # type: ignore[arg-type]
        effective_media_url=effective_media_url,
        effective_poster_url=effective_poster_url,
        greeting_prefix=theme.greeting_prefix,
        badge_text=theme.badge_text,
        overlay_opacity=float(theme.overlay_opacity),
        target_platform=theme.target_platform,  # type: ignore[arg-type]
        starts_at=theme.starts_at,
        ends_at=theme.ends_at,
        priority=theme.priority,
        updated_at=theme.updated_at,
    )


async def _read_cached_response(
    platform: HomeHeroClientPlatform,
    settings: Settings,
) -> PublicHomeHeroResponse | None:
    cache_key = HOME_HERO_CACHE_KEYS[platform]
    try:
        async with acquire_redis_client(settings) as client:
            if client is None:
                return None
            raw = await client.get(cache_key)
    except Exception:
        logger.warning("home_hero_cache_read_failed", extra={"platform": platform})
        return None
    if not raw:
        return None
    try:
        text_payload = raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else str(raw)
        data = json.loads(text_payload)
        return PublicHomeHeroResponse.model_validate(data)
    except Exception:
        logger.warning("home_hero_cache_decode_failed", extra={"platform": platform})
        return None


async def _write_cached_response(
    platform: HomeHeroClientPlatform,
    payload: PublicHomeHeroResponse,
    settings: Settings,
) -> None:
    cache_key = HOME_HERO_CACHE_KEYS[platform]
    try:
        serialized = payload.model_dump_json()
        async with acquire_redis_client(settings) as client:
            if client is None:
                return
            await client.set(cache_key, serialized, ex=HOME_HERO_CACHE_TTL_SECONDS)
    except Exception:
        logger.warning("home_hero_cache_write_failed", extra={"platform": platform})


async def invalidate_home_hero_cache(settings: Settings) -> None:
    """Invalidate both web and mobile cached hero payloads. Fails open on Redis outage."""
    try:
        async with acquire_redis_client(settings) as client:
            if client is None:
                return
            await client.delete(HOME_HERO_CACHE_KEYS["web"], HOME_HERO_CACHE_KEYS["mobile"])
    except Exception:
        logger.warning("home_hero_cache_invalidate_failed")


async def get_public_home_hero(
    session: AsyncSession,
    *,
    platform: HomeHeroClientPlatform,
    settings: Settings,
    now: datetime | None = None,
) -> PublicHomeHeroResponse:
    """Return the active Home hero theme for `platform`, using fail-open Redis cache."""
    cached = await _read_cached_response(platform, settings)
    if cached is not None:
        return cached

    current_time = now or datetime.now(UTC)
    theme = await home_hero_repo.get_active_theme_for_platform(
        session,
        platform=platform,
        now=current_time,
    )
    payload = PublicHomeHeroResponse(
        theme=None if theme is None else to_public_theme(theme, platform=platform)
    )
    await _write_cached_response(platform, payload, settings)
    return payload


def _validate_and_normalize_urls(
    *,
    media_type: str,
    media_url: str,
    poster_url: str | None,
    mobile_media_url: str | None,
    mobile_poster_url: str | None,
    settings: Settings,
) -> tuple[str, str | None, str | None, str | None]:
    if media_type == "video" and not poster_url:
        raise AppError(
            code="POSTER_URL_REQUIRED",
            message="poster_url is required when media_type is 'video'.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"poster_url": "Required for video themes."},
        )
    cloud_name = (settings.cloudinary_cloud_name or "").strip()
    validated_media = validate_hero_media_url(
        media_url,
        settings=settings,
        expected_resource_type=media_type,
        field_name="media_url",
    )
    normalized_media = build_hero_delivery_url(
        validated_media, cloud_name=cloud_name, resource_type=media_type
    )

    normalized_poster: str | None = None
    if poster_url is not None:
        validated_poster = validate_hero_media_url(
            poster_url,
            settings=settings,
            expected_resource_type="image",
            field_name="poster_url",
        )
        normalized_poster = build_hero_delivery_url(
            validated_poster, cloud_name=cloud_name, resource_type="image"
        )

    normalized_mobile_media: str | None = None
    if mobile_media_url is not None:
        validated_mobile = validate_hero_media_url(
            mobile_media_url,
            settings=settings,
            expected_resource_type=media_type,
            field_name="mobile_media_url",
        )
        normalized_mobile_media = build_hero_delivery_url(
            validated_mobile, cloud_name=cloud_name, resource_type=media_type
        )

    normalized_mobile_poster: str | None = None
    if mobile_poster_url is not None:
        validated_mp = validate_hero_media_url(
            mobile_poster_url,
            settings=settings,
            expected_resource_type="image",
            field_name="mobile_poster_url",
        )
        normalized_mobile_poster = build_hero_delivery_url(
            validated_mp, cloud_name=cloud_name, resource_type="image"
        )

    return normalized_media, normalized_poster, normalized_mobile_media, normalized_mobile_poster


def _validate_window(starts_at: datetime | None, ends_at: datetime | None) -> None:
    if starts_at is not None and ends_at is not None and ends_at <= starts_at:
        raise AppError(
            code="INVALID_SCHEDULE_WINDOW",
            message="ends_at must be later than starts_at.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"ends_at": "Must be later than starts_at."},
        )


def _quantize_opacity(value: float) -> Decimal:
    return Decimal(f"{value:.2f}")


async def list_admin_themes(
    session: AsyncSession,
    *,
    now: datetime | None = None,
) -> AdminHomeHeroThemeListResponse:
    current_time = now or datetime.now(UTC)
    rows = await home_hero_repo.list_themes(session)
    return AdminHomeHeroThemeListResponse(items=[to_admin_theme(row, current_time) for row in rows])


async def create_admin_theme(
    session: AsyncSession,
    *,
    admin_id: UUID,
    payload: HomeHeroThemeCreateRequest,
    settings: Settings,
    now: datetime | None = None,
) -> AdminHomeHeroTheme:
    _validate_window(payload.starts_at, payload.ends_at)
    media_url, poster_url, mobile_media_url, mobile_poster_url = _validate_and_normalize_urls(
        media_type=payload.media_type,
        media_url=payload.media_url,
        poster_url=payload.poster_url,
        mobile_media_url=payload.mobile_media_url,
        mobile_poster_url=payload.mobile_poster_url,
        settings=settings,
    )
    values: dict[str, Any] = {
        "title": payload.title,
        "media_type": payload.media_type,
        "media_url": media_url,
        "poster_url": poster_url,
        "mobile_media_url": mobile_media_url,
        "mobile_poster_url": mobile_poster_url,
        "greeting_prefix": payload.greeting_prefix,
        "badge_text": payload.badge_text,
        "overlay_opacity": _quantize_opacity(payload.overlay_opacity),
        "target_platform": payload.target_platform,
        "starts_at": payload.starts_at,
        "ends_at": payload.ends_at,
        "priority": payload.priority,
        "is_active": payload.is_active,
        "created_by": admin_id,
        "updated_by": admin_id,
    }
    created = await home_hero_repo.create_theme(session, values)
    await invalidate_home_hero_cache(settings)
    return to_admin_theme(created, now or datetime.now(UTC))


async def update_admin_theme(
    session: AsyncSession,
    *,
    theme_id: UUID,
    admin_id: UUID,
    payload: HomeHeroThemeUpdateRequest,
    settings: Settings,
    now: datetime | None = None,
) -> AdminHomeHeroTheme:
    existing = await home_hero_repo.get_theme_by_id(session, theme_id)
    if existing is None:
        raise AppError(
            code="HOME_HERO_THEME_NOT_FOUND",
            message="Home hero theme not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    provided = payload.model_fields_set
    merged_media_type = (
        payload.media_type
        if "media_type" in provided and payload.media_type is not None
        else existing.media_type
    )
    merged_media_url = (
        payload.media_url
        if "media_url" in provided and payload.media_url is not None
        else existing.media_url
    )
    merged_poster_url = payload.poster_url if "poster_url" in provided else existing.poster_url
    merged_mobile_media_url = (
        payload.mobile_media_url if "mobile_media_url" in provided else existing.mobile_media_url
    )
    merged_mobile_poster_url = (
        payload.mobile_poster_url if "mobile_poster_url" in provided else existing.mobile_poster_url
    )
    merged_starts_at = payload.starts_at if "starts_at" in provided else existing.starts_at
    merged_ends_at = payload.ends_at if "ends_at" in provided else existing.ends_at

    _validate_window(merged_starts_at, merged_ends_at)
    media_url, poster_url, mobile_media_url, mobile_poster_url = _validate_and_normalize_urls(
        media_type=merged_media_type,
        media_url=merged_media_url,
        poster_url=merged_poster_url,
        mobile_media_url=merged_mobile_media_url,
        mobile_poster_url=merged_mobile_poster_url,
        settings=settings,
    )

    updates: dict[str, Any] = {
        "media_type": merged_media_type,
        "media_url": media_url,
        "poster_url": poster_url,
        "mobile_media_url": mobile_media_url,
        "mobile_poster_url": mobile_poster_url,
        "starts_at": merged_starts_at,
        "ends_at": merged_ends_at,
        "updated_by": admin_id,
        "updated_at": now or datetime.now(UTC),
    }
    if "title" in provided and payload.title is not None:
        updates["title"] = payload.title
    if "greeting_prefix" in provided:
        updates["greeting_prefix"] = payload.greeting_prefix
    if "badge_text" in provided:
        updates["badge_text"] = payload.badge_text
    if "overlay_opacity" in provided and payload.overlay_opacity is not None:
        updates["overlay_opacity"] = _quantize_opacity(payload.overlay_opacity)
    if "target_platform" in provided and payload.target_platform is not None:
        updates["target_platform"] = payload.target_platform
    if "priority" in provided and payload.priority is not None:
        updates["priority"] = payload.priority
    if "is_active" in provided and payload.is_active is not None:
        updates["is_active"] = payload.is_active

    updated = await home_hero_repo.update_theme(session, existing, updates)
    await invalidate_home_hero_cache(settings)
    return to_admin_theme(updated, now or datetime.now(UTC))


async def delete_admin_theme(
    session: AsyncSession,
    *,
    theme_id: UUID,
    admin_id: UUID,
    settings: Settings,
    now: datetime | None = None,
) -> HomeHeroDeleteResponse:
    existing = await home_hero_repo.get_theme_by_id(session, theme_id)
    if existing is None:
        raise AppError(
            code="HOME_HERO_THEME_NOT_FOUND",
            message="Home hero theme not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    current_time = now or datetime.now(UTC)
    deleted = await home_hero_repo.soft_delete_theme(
        session,
        existing,
        updated_by=admin_id,
        now=current_time,
    )
    await invalidate_home_hero_cache(settings)
    assert deleted.deleted_at is not None
    return HomeHeroDeleteResponse(id=deleted.id, deleted_at=deleted.deleted_at)


def create_upload_params(
    payload: HomeHeroUploadParamsRequest,
    *,
    settings: Settings,
) -> HomeHeroUploadParamsResponse:
    auth = create_hero_upload_authorization(media_type=payload.media_type, settings=settings)
    return HomeHeroUploadParamsResponse(
        cloud_name=auth.cloud_name,
        api_key=auth.api_key,
        timestamp=auth.timestamp,
        signature=auth.signature,
        upload_url=auth.upload_url,
        folder=auth.folder,
        public_id=auth.public_id,
        expected_public_id=auth.expected_public_id,
        resource_type=auth.resource_type,  # type: ignore[arg-type]
        allowed_formats=list(auth.allowed_formats),
        max_file_size=auth.max_file_size,
        delivery_transform=auth.delivery_transform,
        expires_in=auth.expires_in,
    )
