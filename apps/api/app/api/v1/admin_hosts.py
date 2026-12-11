"""Web-only Admin host application review and private document endpoints (T-17)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.permissions import require_admin
from app.db.models import User
from app.db.session import get_session
from app.schemas.host_application import (
    AdminDocumentLinkResponse,
    AdminHostApplicationDecisionRequest,
    AdminHostApplicationDetail,
    AdminHostApplicationQueueResponse,
    AdminOwnerAccountStatusRequest,
    AdminOwnerAccountStatusResponse,
    HostApplicationStatus,
)
from app.services import host_application_service

admin_hosts_router = APIRouter(
    tags=["admin-hosts"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)


def _client_ip(request: Request) -> str | None:
    return getattr(request.state, "client_ip", None)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@admin_hosts_router.get("/hosts", response_model=AdminHostApplicationQueueResponse)
async def list_host_applications(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    status_filter: Annotated[HostApplicationStatus | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1, le=500)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
) -> AdminHostApplicationQueueResponse:
    """List host applications for Web Admin review with status filtering and pagination."""
    _no_store(response)
    return await host_application_service.list_admin_host_applications(
        session, status_filter=status_filter, page=page, page_size=page_size
    )


@admin_hosts_router.get("/hosts/{application_id}", response_model=AdminHostApplicationDetail)
async def get_host_application_detail(
    application_id: UUID,
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminHostApplicationDetail:
    """Retrieve detailed host application and document metadata for Admin drawer."""
    _no_store(response)
    return await host_application_service.get_admin_host_application_detail(
        session, application_id=application_id
    )


@admin_hosts_router.patch("/hosts/{application_id}", response_model=AdminHostApplicationDetail)
async def review_host_application(
    application_id: UUID,
    payload: AdminHostApplicationDecisionRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminHostApplicationDetail:
    """Approve, request more information, or reject a host application."""
    _no_store(response)
    return await host_application_service.review_host_application(
        session,
        admin_user=admin,
        application_id=application_id,
        payload=payload,
        client_ip=_client_ip(request),
    )


@admin_hosts_router.patch(
    "/hosts/owners/{owner_id}/status",
    response_model=AdminOwnerAccountStatusResponse,
)
async def update_owner_account_status(
    owner_id: UUID,
    payload: AdminOwnerAccountStatusRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminOwnerAccountStatusResponse:
    """Suspend (with session revocation) or reactivate an Owner account."""
    _no_store(response)
    return await host_application_service.update_owner_account_status(
        session,
        admin_user=admin,
        owner_id=owner_id,
        payload=payload,
        client_ip=_client_ip(request),
    )


@admin_hosts_router.get("/documents/{document_id}/link", response_model=AdminDocumentLinkResponse)
async def get_admin_document_link(
    document_id: UUID,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AdminDocumentLinkResponse:
    """Issue a short-lived presigned GET link for a private verification document (audit-logged)."""
    _no_store(response)
    return await host_application_service.get_admin_document_link(
        session,
        settings,
        admin_user=admin,
        document_id=document_id,
        client_ip=_client_ip(request),
    )
