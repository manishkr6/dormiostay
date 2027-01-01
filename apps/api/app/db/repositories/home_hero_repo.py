"""PostgreSQL repository for dynamic seasonal Home hero themes."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import insert, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import HomeHeroTheme


async def get_active_theme_for_platform(
    session: AsyncSession,
    *,
    platform: str,
    now: datetime,
) -> HomeHeroTheme | None:
    """Return the winning active, non-deleted theme for `platform` at `now`."""
    stmt = (
        select(HomeHeroTheme)
        .where(
            HomeHeroTheme.is_active.is_(True),
            HomeHeroTheme.deleted_at.is_(None),
            HomeHeroTheme.target_platform.in_(("all", platform)),
            or_(HomeHeroTheme.starts_at.is_(None), HomeHeroTheme.starts_at <= now),
            or_(HomeHeroTheme.ends_at.is_(None), HomeHeroTheme.ends_at >= now),
        )
        .order_by(HomeHeroTheme.priority.desc(), HomeHeroTheme.updated_at.desc())
        .limit(1)
    )
    row: HomeHeroTheme | None = await session.scalar(stmt)
    return row


async def list_themes(session: AsyncSession) -> list[HomeHeroTheme]:
    """List all non-deleted themes ordered by priority DESC, updated_at DESC."""
    stmt = (
        select(HomeHeroTheme)
        .where(HomeHeroTheme.deleted_at.is_(None))
        .order_by(HomeHeroTheme.priority.desc(), HomeHeroTheme.updated_at.desc())
    )
    return list((await session.scalars(stmt)).all())


async def get_theme_by_id(session: AsyncSession, theme_id: UUID) -> HomeHeroTheme | None:
    """Fetch a single non-deleted theme by id."""
    stmt = (
        select(HomeHeroTheme)
        .where(HomeHeroTheme.id == theme_id, HomeHeroTheme.deleted_at.is_(None))
        .limit(1)
    )
    row: HomeHeroTheme | None = await session.scalar(stmt)
    return row


async def create_theme(session: AsyncSession, values: dict[str, Any]) -> HomeHeroTheme:
    """Insert only the columns granted to the runtime role and return the row."""
    insert_values = {"id": uuid4(), **values}
    theme: HomeHeroTheme = (
        await session.scalars(
            insert(HomeHeroTheme).values(**insert_values).returning(HomeHeroTheme)
        )
    ).one()
    return theme


async def update_theme(
    session: AsyncSession,
    theme: HomeHeroTheme,
    values: dict[str, Any],
) -> HomeHeroTheme:
    """Update columns on an existing Home hero theme row and flush."""
    for key, value in values.items():
        setattr(theme, key, value)
    await session.flush()
    await session.refresh(theme)
    return theme


async def soft_delete_theme(
    session: AsyncSession,
    theme: HomeHeroTheme,
    *,
    updated_by: UUID,
    now: datetime,
) -> HomeHeroTheme:
    """Soft-delete a theme by setting deleted_at and updated_at."""
    theme.deleted_at = now
    theme.updated_by = updated_by
    theme.updated_at = now
    await session.flush()
    await session.refresh(theme)
    return theme
