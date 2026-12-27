"""FastAPI routes for T-31 in-app notifications and Web-only Admin email status."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.csrf import verify_csrf
from app.core.permissions import require_admin, require_role
from app.db.models import User
from app.db.session import get_session
from app.schemas.admin_email_status import (
    AdminEmailStatusListResponse,
    EmailCategory,
    EmailOutboxStatus,
    EmailSearch,
)
from app.schemas.notification import (
    NotificationListResponse,
    NotificationUnreadCountResponse,
)
from app.services import admin_email_status_service, notification_service

notifications_router = APIRouter(
    prefix="/notifications",
    tags=["notifications"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)

admin_email_status_router = APIRouter(
    tags=["admin-email-status"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)


def _private_no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


def _admin_no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@notifications_router.get("", response_model=NotificationListResponse)
async def list_notifications(
    response: Response,
    _user: Annotated[User, Depends(require_role("tenant", "owner"))],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    unread_only: Annotated[bool, Query()] = False,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=10000)] = 0,
) -> NotificationListResponse:
    """List recipient-scoped notifications with unread count."""
    _private_no_store(response)
    return await notification_service.list_notifications(
        session, unread_only=unread_only, limit=limit, offset=offset
    )


@notifications_router.get("/unread-count", response_model=NotificationUnreadCountResponse)
async def get_unread_count(
    response: Response,
    _user: Annotated[User, Depends(require_role("tenant", "owner"))],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> NotificationUnreadCountResponse:
    """Return unread notification count for the caller."""
    _private_no_store(response)
    return await notification_service.get_unread_count(session)


@notifications_router.post(
    "/read-all",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
async def mark_all_notifications_read(
    _user: Annotated[User, Depends(require_role("tenant", "owner"))],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> Response:
    """Idempotently mark all unread notifications for the caller as read."""
    await notification_service.mark_all_notifications_read(session)
    return Response(
        status_code=status.HTTP_204_NO_CONTENT,
        headers={"Cache-Control": "private, no-store"},
    )


@notifications_router.post(
    "/{notification_id}/read",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
async def mark_notification_read(
    notification_id: UUID,
    _user: Annotated[User, Depends(require_role("tenant", "owner"))],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> Response:
    """Idempotently mark one notification as read; 404 if missing or owned by another user."""
    await notification_service.mark_notification_read(session, notification_id)
    return Response(
        status_code=status.HTTP_204_NO_CONTENT,
        headers={"Cache-Control": "private, no-store"},
    )


@admin_email_status_router.get("/email-status", response_model=AdminEmailStatusListResponse)
async def list_admin_email_status(
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    status_filter: Annotated[EmailOutboxStatus | None, Query(alias="status")] = None,
    category: Annotated[EmailCategory | None, Query()] = None,
    q: Annotated[EmailSearch | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=10000)] = 0,
) -> AdminEmailStatusListResponse:
    """Delivery status with a recipient summary; never a subject, body, link or raw error."""
    _admin_no_store(response)
    return await admin_email_status_service.list_email_status(
        session,
        admin_id=admin.id,
        status=status_filter,
        category=category,
        search=q,
        limit=limit,
        offset=offset,
    )
