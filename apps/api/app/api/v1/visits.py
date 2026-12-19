"""Shared Visit Request API endpoints (T-29) for Web and native clients.

Mounted only under the AUTH-02 gate (`AUTH_ENDPOINTS_ENABLED`). Authentication, live account
status, email verification, role checks, Web CSRF/exact Origin, native Bearer exemption and
mixed-credential rejection reuse T-06/T-07/T-12 dependencies. Every response carries
`Cache-Control: private, no-store`.
"""

from __future__ import annotations

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.deps import reject_ambiguous_credentials
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.errors import AppError
from app.core.permissions import is_owner_approved, require_role
from app.db.models import User
from app.db.session import get_session_factory, verified_read_snapshot, verified_transaction
from app.schemas.visit import (
    VisitCreateRequest,
    VisitListResponse,
    VisitPatchRequest,
    VisitResponse,
    VisitStatus,
)
from app.services import visit_service
from app.services.visit_service import PRIVATE_NO_STORE, visit_not_found

visits_router = APIRouter(
    prefix="/visits",
    tags=["visits"],
    dependencies=[Depends(reject_ambiguous_credentials)],
)

require_tenant = require_role("tenant")
require_participant = require_role("tenant", "owner")


def require_verified_tenant(
    tenant: Annotated[User, Depends(require_tenant)],
) -> User:
    if tenant.email_verified_at is None:
        raise AppError(
            code="EMAIL_NOT_VERIFIED",
            message=(
                "Email verification is required to perform this action. Please verify your email."
            ),
            status_code=status.HTTP_403_FORBIDDEN,
            headers={"Cache-Control": PRIVATE_NO_STORE},
        )
    return tenant


def _parse_visit_id(raw: str) -> UUID:
    try:
        return UUID(raw)
    except ValueError:
        raise visit_not_found() from None


@visits_router.post(
    "",
    response_model=VisitResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
)
async def create_visit(
    response: Response,
    payload: VisitCreateRequest,
    tenant: Annotated[User, Depends(require_verified_tenant)],
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> VisitResponse:
    """Create a visit request as a verified active tenant."""
    async with verified_transaction(session_factory, tenant.id, "tenant") as session:
        result = await visit_service.create_visit(
            session,
            tenant=tenant,
            payload=payload,
            settings=settings,
            response=response,
        )
    response.headers["Cache-Control"] = PRIVATE_NO_STORE
    return result


@visits_router.get("", response_model=VisitListResponse)
async def list_visits(
    response: Response,
    actor: Annotated[User, Depends(require_participant)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
    status_filter: Annotated[VisitStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=5000)] = 0,
) -> VisitListResponse:
    """List visits for the authenticated tenant or owner from one read snapshot."""
    role: Literal["owner", "tenant"] = "owner" if actor.role == "owner" else "tenant"
    async with verified_read_snapshot(session_factory, actor.id, role) as session:
        result = await visit_service.list_visits(
            session, status_filter=status_filter, limit=limit, offset=offset
        )
    response.headers["Cache-Control"] = PRIVATE_NO_STORE
    return result


@visits_router.patch(
    "/{visit_id}",
    response_model=VisitResponse,
    dependencies=[Depends(verify_csrf)],
)
async def transition_visit(
    visit_id: str,
    response: Response,
    payload: VisitPatchRequest,
    actor: Annotated[User, Depends(require_participant)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> VisitResponse:
    """Execute a legal visit state-machine transition."""
    target = _parse_visit_id(visit_id)
    role: Literal["owner", "tenant"] = "owner" if actor.role == "owner" else "tenant"
    async with verified_transaction(session_factory, actor.id, role) as session:
        if role == "owner" and not await is_owner_approved(session, actor.id):
            raise AppError(
                code="OWNER_APPROVAL_REQUIRED",
                message="An approved host application is required to manage visit requests.",
                status_code=status.HTTP_403_FORBIDDEN,
                headers={"Cache-Control": PRIVATE_NO_STORE},
            )
        result = await visit_service.transition_visit(
            session,
            actor=actor,
            visit_id=target,
            payload=payload,
        )
    response.headers["Cache-Control"] = PRIVATE_NO_STORE
    return result
