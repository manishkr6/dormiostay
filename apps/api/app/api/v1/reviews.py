"""Visit-gated property reviews, owner replies, and Admin review moderation endpoints."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.deps import (
    extract_session_credential,
    get_current_session_and_user,
    reject_ambiguous_credentials,
)
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.errors import AppError
from app.core.permissions import require_admin, require_approved_owner, require_role, require_user
from app.core.rate_limit import get_audit_client_ip
from app.db.models import User
from app.db.session import (
    get_public_search_session,
    get_session,
    get_session_factory,
    verified_read_snapshot,
)
from app.schemas.review import (
    REVIEW_PAGE_DEFAULT,
    REVIEW_PAGE_MAX,
    AdminReviewStatusRequest,
    OwnerReplyRequest,
    PropertyReviewsResponse,
    ReviewCreateRequest,
    ReviewItem,
    ReviewUpdateRequest,
)
from app.services import review_service

reviews_router = APIRouter(
    tags=["reviews"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)
admin_reviews_router = APIRouter(
    tags=["admin-reviews"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)

require_tenant = require_role("tenant")
require_owner = require_role("owner")


async def _resolve_optional_viewer(
    request: Request,
    settings: Settings,
    session_factory: async_sessionmaker[AsyncSession],
) -> User | None:
    """Resolve authenticated viewer when a credential is present, else return None."""
    if (
        settings.session_cookie_name not in request.cookies
        and "authorization" not in request.headers
    ):
        return None
    try:
        credential = extract_session_credential(request, settings)
        session_and_user = await get_current_session_and_user(
            request, credential, session_factory, settings
        )
        return await require_user(session_and_user)
    except AppError:
        request.state.role = "guest"
        request.state.user_id = None
        return None


@reviews_router.get(
    "/properties/{property_id_or_slug}/reviews",
    response_model=PropertyReviewsResponse,
)
async def list_property_reviews(
    property_id_or_slug: str,
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
    limit: Annotated[int, Query(ge=1, le=REVIEW_PAGE_MAX)] = REVIEW_PAGE_DEFAULT,
    offset: Annotated[int, Query(ge=0, le=10000)] = 0,
) -> PropertyReviewsResponse:
    """Return published reviews, rating summary, and viewer eligibility for a property."""
    viewer = await _resolve_optional_viewer(request, settings, session_factory)

    async def read(db_session: AsyncSession) -> PropertyReviewsResponse:
        response.headers["Cache-Control"] = "private, no-store" if viewer else "no-cache"
        return await review_service.list_property_reviews(
            db_session,
            property_id_or_slug=property_id_or_slug,
            viewer=viewer,
            limit=limit,
            offset=offset,
        )

    if viewer is not None and viewer.role == "tenant":
        async with verified_read_snapshot(session_factory, viewer.id, "tenant") as session:
            return await read(session)
    # Owners and admins need only public rows. Never elevate the listing read.
    async with asynccontextmanager(get_public_search_session)(request) as guest:
        return await read(guest)


@reviews_router.post(
    "/properties/{property_id_or_slug}/reviews",
    response_model=ReviewItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_review(
    property_id_or_slug: str,
    payload: ReviewCreateRequest,
    response: Response,
    tenant: Annotated[User, Depends(require_tenant)],
    settings: Annotated[Settings, Depends(get_settings)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> ReviewItem:
    """Create a visit-gated review (verified tenant with tenant-confirmed completion)."""
    response.headers["Cache-Control"] = "private, no-store"
    return await review_service.create_review(
        session,
        property_id_or_slug=property_id_or_slug,
        tenant=tenant,
        payload=payload,
        settings=settings,
        response=response,
    )


@reviews_router.patch("/reviews/{review_id}", response_model=ReviewItem)
async def update_review(
    review_id: UUID,
    payload: ReviewUpdateRequest,
    response: Response,
    tenant: Annotated[User, Depends(require_tenant)],
    settings: Annotated[Settings, Depends(get_settings)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> ReviewItem:
    """Edit the caller's own published review."""
    response.headers["Cache-Control"] = "private, no-store"
    return await review_service.update_review(
        session,
        review_id=review_id,
        tenant=tenant,
        payload=payload,
        settings=settings,
        response=response,
    )


@reviews_router.delete("/reviews/{review_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_review(
    review_id: UUID,
    tenant: Annotated[User, Depends(require_tenant)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> Response:
    """Soft-delete the caller's own published review."""
    await review_service.delete_review(session, review_id=review_id, tenant=tenant)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@reviews_router.put("/reviews/{review_id}/reply", response_model=ReviewItem)
@reviews_router.post("/reviews/{review_id}/reply", response_model=ReviewItem)
async def put_owner_reply(
    review_id: UUID,
    payload: OwnerReplyRequest,
    response: Response,
    owner: Annotated[User, Depends(require_approved_owner)],
    settings: Annotated[Settings, Depends(get_settings)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> ReviewItem:
    """Verified active owners with approved applications can publish or edit one reply."""
    response.headers["Cache-Control"] = "private, no-store"
    return await review_service.upsert_owner_reply(
        session,
        review_id=review_id,
        owner=owner,
        payload=payload,
        settings=settings,
        response=response,
    )


@reviews_router.delete("/reviews/{review_id}/reply", status_code=status.HTTP_204_NO_CONTENT)
async def delete_owner_reply(
    review_id: UUID,
    owner: Annotated[User, Depends(require_owner)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> Response:
    """Remove the property owner's reply from a review on their listing."""
    await review_service.delete_owner_reply(session, review_id=review_id, owner=owner)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_reviews_router.patch("/reviews/{review_id}/status", response_model=ReviewItem)
async def moderate_admin_review_status(
    review_id: UUID,
    payload: AdminReviewStatusRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> ReviewItem:
    """Hide or restore a reported review (Web Admin only)."""
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    return await review_service.moderate_review_status(
        session,
        admin_user=admin,
        review_id=review_id,
        payload=payload,
        client_ip=get_audit_client_ip(request),
    )
