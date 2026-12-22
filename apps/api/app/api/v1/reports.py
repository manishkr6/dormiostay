"""Tenant and Owner reporting endpoints (T-32), shared by Web and native clients.

Mounted only under the AUTH-02 gate. Any active Tenant or Owner may report, verified or not;
Admins act directly and are rejected by the role check (owner decision D1).
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.permissions import require_role
from app.db.models import User
from app.db.session import get_session
from app.schemas.report import ReportCreateRequest, ReportListResponse, ReportResponse
from app.services import report_service

reports_router = APIRouter(
    prefix="/reports",
    tags=["reports"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)

require_reporter = require_role("tenant", "owner")


@reports_router.post("", response_model=ReportResponse, status_code=status.HTTP_201_CREATED)
async def create_report(
    payload: ReportCreateRequest,
    response: Response,
    reporter: Annotated[User, Depends(require_reporter)],
    settings: Annotated[Settings, Depends(get_settings)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> ReportResponse:
    """Report a listing, or the other participant of one of the caller's visits."""
    response.headers["Cache-Control"] = "private, no-store"
    return await report_service.create_report(
        session, reporter=reporter, payload=payload, settings=settings, response=response
    )


@reports_router.get("", response_model=ReportListResponse)
async def list_reports(
    response: Response,
    reporter: Annotated[User, Depends(require_reporter)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=10000)] = 0,
) -> ReportListResponse:
    """List the caller's own reports and their status."""
    response.headers["Cache-Control"] = "private, no-store"
    return await report_service.list_own_reports(
        session, reporter=reporter, limit=limit, offset=offset
    )
