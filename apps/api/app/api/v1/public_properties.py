"""Public property detail read boundary enforcing approved-only visibility (T-22)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.session import get_session
from app.schemas.property import PublicPropertyDetailResponse
from app.services import property_service

public_properties_router = APIRouter(prefix="/properties", tags=["public-properties"])


@public_properties_router.get("/{slug}", response_model=PublicPropertyDetailResponse)
async def get_public_property_detail(
    slug: str,
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> PublicPropertyDetailResponse:
    """Return public-safe property projection only when approved and owner is eligible."""
    prop = await property_service.get_public_property_by_slug(db_session, slug)
    if prop is None:
        raise AppError(
            code="PROPERTY_NOT_FOUND",
            message="Property not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return prop
