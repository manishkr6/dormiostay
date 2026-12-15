"""Public property search and detail read boundaries enforcing approved-only visibility."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.session import get_public_search_session, get_session
from app.schemas.property import (
    FIXED_PUBLIC_SEARCH_PAGE_SIZE,
    GenderPolicy,
    PropertySearchSort,
    PublicPropertyDetailResponse,
    PublicPropertySearchQuery,
    PublicPropertySearchResponse,
    SharingType,
)
from app.services import property_service

public_properties_router = APIRouter(prefix="/properties", tags=["public-properties"])


@public_properties_router.get("", response_model=PublicPropertySearchResponse)
async def search_public_properties(
    db_session: Annotated[AsyncSession, Depends(get_public_search_session, scope="function")],
    location_id: Annotated[UUID | None, Query()] = None,
    location_query: Annotated[str | None, Query(max_length=120)] = None,
    institution_id: Annotated[UUID | None, Query()] = None,
    min_rent: Annotated[int | None, Query(ge=0, le=2_147_483_647)] = None,
    max_rent: Annotated[int | None, Query(ge=0, le=2_147_483_647)] = None,
    sharing_type: Annotated[SharingType | None, Query()] = None,
    gender_policy: Annotated[GenderPolicy | None, Query()] = None,
    amenities: Annotated[list[UUID] | None, Query(max_length=20)] = None,
    available_only: Annotated[bool, Query()] = False,
    verified_only: Annotated[bool, Query()] = False,
    sort: Annotated[PropertySearchSort, Query()] = "relevance",
    page: Annotated[int, Query(ge=1, le=500)] = 1,
    page_size: Annotated[
        int, Query(ge=FIXED_PUBLIC_SEARCH_PAGE_SIZE, le=FIXED_PUBLIC_SEARCH_PAGE_SIZE)
    ] = FIXED_PUBLIC_SEARCH_PAGE_SIZE,
    bbox: Annotated[
        str | None,
        Query(
            max_length=100,
            description=(
                "Optional map area `west,south,east,north` (WGS84 degrees). Matches public "
                "coordinates only, inclusive; at most 5 degrees per axis; no antimeridian crossing."
            ),
        ),
    ] = None,
) -> PublicPropertySearchResponse:
    """Search publicly visible approved listings with filters, sorting, and 12-item paging."""
    try:
        search_query = PublicPropertySearchQuery(
            location_id=location_id,
            location_query=location_query,
            institution_id=institution_id,
            min_rent=min_rent,
            max_rent=max_rent,
            sharing_type=sharing_type,
            gender_policy=gender_policy,
            amenities=amenities,
            available_only=available_only,
            verified_only=verified_only,
            sort=sort,
            page=page,
            page_size=page_size,
            # Parsed from the raw `west,south,east,north` string by the schema's before-validator.
            bbox=bbox,  # type: ignore[arg-type]
        )
    except ValidationError as exc:
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = [str(part) for part in err.get("loc", ())]
            key = ".".join(loc) if loc else "query"
            fields[key] = str(err.get("msg", "Invalid value"))
        raise AppError(
            code="VALIDATION_ERROR",
            message="Please check the highlighted fields.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields=fields,
        ) from None

    return await property_service.search_public_properties(db_session, search_query)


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
