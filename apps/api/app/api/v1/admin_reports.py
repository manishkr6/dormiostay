"""Web-only Admin report investigation and account sanctions (T-32)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.csrf import verify_csrf
from app.core.permissions import require_admin
from app.core.rate_limit import get_audit_client_ip
from app.db.models import User
from app.db.session import get_session
from app.schemas.report import (
    AdminReportDecisionRequest,
    AdminReportDetail,
    AdminReportQueueResponse,
    AdminUserStatusRequest,
    AdminUserStatusResponse,
    ReportStatusFilter,
    ReportTargetType,
)
from app.services import report_service

admin_reports_router = APIRouter(
    tags=["admin-reports"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@admin_reports_router.get("/reports", response_model=AdminReportQueueResponse)
async def list_admin_reports(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    status_filter: Annotated[ReportStatusFilter | None, Query(alias="status")] = None,
    target_type: Annotated[ReportTargetType | None, Query()] = None,
    page: Annotated[int, Query(ge=1, le=500)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
) -> AdminReportQueueResponse:
    """List reports, oldest first, filtered by status (or every `open` one) and target type."""
    _no_store(response)
    return await report_service.list_admin_reports(
        session,
        status_filter=status_filter,
        target_type=target_type,
        page=page,
        page_size=page_size,
    )


@admin_reports_router.get("/reports/{report_id}", response_model=AdminReportDetail)
async def get_admin_report(
    report_id: UUID,
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminReportDetail:
    """Return one report with its target and append-only moderation history."""
    _no_store(response)
    return await report_service.get_admin_report_detail(session, report_id=report_id)


@admin_reports_router.patch("/reports/{report_id}", response_model=AdminReportDetail)
async def decide_admin_report(
    report_id: UUID,
    payload: AdminReportDecisionRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminReportDetail:
    """Investigate, require action, resolve, dismiss, hide the listing or suspend the user."""
    _no_store(response)
    return await report_service.decide_report(
        session,
        admin_user=admin,
        report_id=report_id,
        payload=payload,
        client_ip=get_audit_client_ip(request),
    )


@admin_reports_router.patch("/users/{user_id}/status", response_model=AdminUserStatusResponse)
async def update_admin_user_status(
    user_id: UUID,
    payload: AdminUserStatusRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AdminUserStatusResponse:
    """Suspend (revoking every session) or reactivate a Tenant or Owner account."""
    _no_store(response)
    return await report_service.update_user_status(
        session,
        admin_user=admin,
        user_id=user_id,
        payload=payload,
        client_ip=get_audit_client_ip(request),
    )
