"""Authenticated Owner dashboard and room availability endpoints (T-23)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.deps import reject_ambiguous_credentials
from app.core.csrf import verify_csrf
from app.core.permissions import require_role, require_verified
from app.core.rate_limit import get_audit_client_ip
from app.db.models import User
from app.db.session import get_session_factory, verified_read_snapshot, verified_transaction
from app.schemas.owner_dashboard import (
    OwnerAnalyticsRange,
    OwnerAnalyticsResponse,
    OwnerDashboardResponse,
    RoomAvailabilityUpdateRequest,
    RoomAvailabilityUpdateResponse,
)
from app.services import owner_dashboard_service
from app.services.owner_dashboard_service import PRIVATE_NO_STORE

owner_dashboard_router = APIRouter(
    tags=["owner-dashboard"],
    dependencies=[Depends(reject_ambiguous_credentials)],
)

require_owner = require_role("owner")


def _parse_room_id(raw: str) -> UUID:
    try:
        return UUID(raw)
    except ValueError:
        raise owner_dashboard_service._room_not_found() from None


@owner_dashboard_router.get(
    "/dashboard",
    response_model=OwnerDashboardResponse,
    dependencies=[Depends(require_verified)],
)
async def get_owner_dashboard(
    response: Response,
    owner: Annotated[User, Depends(require_owner)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=5000)] = 0,
    property_id: Annotated[UUID | None, Query()] = None,
) -> OwnerDashboardResponse:
    """Return Owner dashboard counts, attention items, and properties in one read snapshot."""
    async with verified_read_snapshot(session_factory, owner.id, "owner") as session:
        result = await owner_dashboard_service.get_owner_dashboard(
            session, owner, limit=limit, offset=offset, property_id=property_id
        )
    response.headers["Cache-Control"] = PRIVATE_NO_STORE
    return result


@owner_dashboard_router.get(
    "/analytics",
    response_model=OwnerAnalyticsResponse,
    dependencies=[Depends(require_verified)],
)
async def get_owner_analytics(
    response: Response,
    owner: Annotated[User, Depends(require_owner)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
    period: Annotated[OwnerAnalyticsRange, Query(alias="range")] = "30d",
) -> OwnerAnalyticsResponse:
    """Return the Owner's listing views and visit requests over a period in one read snapshot."""
    async with verified_read_snapshot(session_factory, owner.id, "owner") as session:
        result = await owner_dashboard_service.get_owner_analytics(session, owner, period)
    response.headers["Cache-Control"] = PRIVATE_NO_STORE
    return result


@owner_dashboard_router.patch(
    "/rooms/{room_id}/availability",
    response_model=RoomAvailabilityUpdateResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def update_owner_room_availability(
    room_id: str,
    request: Request,
    response: Response,
    payload: RoomAvailabilityUpdateRequest,
    owner: Annotated[User, Depends(require_owner)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> RoomAvailabilityUpdateResponse:
    """Atomically update active room available_beds, property freshness, and audit log."""
    target_room_id = _parse_room_id(room_id)
    async with verified_transaction(session_factory, owner.id, "owner") as session:
        result = await owner_dashboard_service.update_room_availability(
            session,
            owner,
            target_room_id,
            payload,
            client_ip=get_audit_client_ip(request),
        )
    response.headers["Cache-Control"] = PRIVATE_NO_STORE
    return result
