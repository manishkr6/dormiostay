"""Web-only Admin overview and read-only audit log (T-33). Only GET routes exist here."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.permissions import require_admin
from app.db.models import User
from app.db.session import get_session
from app.schemas.admin_overview import (
    AdminOverviewResponse,
    AuditLogListResponse,
    AuditLogQuery,
    AuditSummaryQuery,
    AuditSummaryResponse,
)
from app.services import admin_overview_service

admin_overview_router = APIRouter(
    tags=["admin-overview"],
    dependencies=[Depends(reject_ambiguous_credentials), Depends(verify_csrf)],
)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@admin_overview_router.get("/overview", response_model=AdminOverviewResponse)
async def get_admin_overview(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AdminOverviewResponse:
    """Return six live counts and the ten most recent redacted audit entries."""
    _no_store(response)
    return await admin_overview_service.get_overview(session, environment=settings.app_env)


@admin_overview_router.get("/audit", response_model=AuditLogListResponse)
async def list_admin_audit_log(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    query: Annotated[AuditLogQuery, Query()],
) -> AuditLogListResponse:
    """List redacted audit entries, newest first, with the contact details of who acted."""
    _no_store(response)
    return await admin_overview_service.list_audit_log(session, query)


@admin_overview_router.get("/audit/summary", response_model=AuditSummaryResponse)
async def get_admin_audit_summary(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    query: Annotated[AuditSummaryQuery, Query()],
) -> AuditSummaryResponse:
    """Count audit entries by category, actor role and IST hour or day. It returns no entry."""
    _no_store(response)
    return await admin_overview_service.get_audit_summary(session, query)
