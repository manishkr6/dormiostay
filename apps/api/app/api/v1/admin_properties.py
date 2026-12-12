"""Web-only Admin property moderation and verification badge endpoints (T-22)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.csrf import verify_csrf
from app.core.permissions import require_admin
from app.db.models import User
from app.db.session import get_session
from app.schemas.property import (
    AdminPropertyDetailResponse,
    AdminPropertyModerationRequest,
    AdminPropertyQueueResponse,
    AdminPropertyVerificationRequest,
    PropertyStatus,
)
from app.services import property_service

admin_properties_router = APIRouter(
    tags=["admin-properties"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)


def _client_ip(request: Request) -> str | None:
    return getattr(request.state, "client_ip", None)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@admin_properties_router.get("/properties", response_model=AdminPropertyQueueResponse)
async def list_admin_properties(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    status_filter: Annotated[PropertyStatus | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1, le=500)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
) -> AdminPropertyQueueResponse:
    """List property listings for Web Admin moderation with status filtering and pagination."""
    _no_store(response)
    return await property_service.list_admin_properties(
        session, status_filter=status_filter, page=page, page_size=page_size
    )


@admin_properties_router.get(
    "/properties/{property_id}",
    response_model=AdminPropertyDetailResponse,
)
async def get_admin_property_detail(
    property_id: UUID,
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminPropertyDetailResponse:
    """Retrieve complete property details (including private address) for Admin moderation."""
    _no_store(response)
    return await property_service.get_admin_property_detail(session, property_id=property_id)


@admin_properties_router.patch(
    "/properties/{property_id}/moderation",
    response_model=AdminPropertyDetailResponse,
)
async def moderate_admin_property(
    property_id: UUID,
    payload: AdminPropertyModerationRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminPropertyDetailResponse:
    """Approve, request changes, reject, or suspend a property listing."""
    _no_store(response)
    return await property_service.moderate_admin_property(
        session,
        admin_user=admin,
        property_id=property_id,
        payload=payload,
        client_ip=_client_ip(request),
    )


@admin_properties_router.patch(
    "/properties/{property_id}/verification",
    response_model=AdminPropertyDetailResponse,
)
async def update_admin_property_verification(
    property_id: UUID,
    payload: AdminPropertyVerificationRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminPropertyDetailResponse:
    """Award or remove the DormioStay Verified badge on a property listing."""
    _no_store(response)
    return await property_service.update_admin_property_verification(
        session,
        admin_user=admin,
        property_id=property_id,
        payload=payload,
        client_ip=_client_ip(request),
    )
