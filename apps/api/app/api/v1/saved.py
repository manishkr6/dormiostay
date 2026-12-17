"""Tenant saved-properties endpoints (T-28), shared by Web and native clients.

Mounted only with the AUTH-02 route gate (`AUTH_ENDPOINTS_ENABLED`). Authentication, live
account status, the tenant role, Web CSRF/exact Origin, the native Bearer exemption and
mixed-credential rejection all reuse the existing T-06/T-07/T-12 dependencies. Email
verification is deliberately not required (owner decision D1): any active tenant may save.
Every response, including errors, is `Cache-Control: private, no-store` (see RequestIdMiddleware).
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.deps import reject_ambiguous_credentials
from app.core.csrf import verify_csrf
from app.core.permissions import require_role
from app.db.models import User
from app.db.session import get_session_factory, verified_read_snapshot, verified_transaction
from app.schemas.saved_property import SavedPropertyListResponse
from app.services import saved_property_service
from app.services.saved_property_service import PRIVATE_NO_STORE, property_not_found

saved_router = APIRouter(
    prefix="/saved",
    tags=["saved"],
    dependencies=[Depends(reject_ambiguous_credentials)],
)

require_tenant = require_role("tenant")


def _parse_property_id(raw: str) -> UUID:
    # A malformed id cannot name any listing: answer with the uniform not-found response.
    try:
        return UUID(raw)
    except ValueError:
        raise property_not_found() from None


@saved_router.get("", response_model=SavedPropertyListResponse)
async def list_saved_properties(
    response: Response,
    tenant: Annotated[User, Depends(require_tenant)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> SavedPropertyListResponse:
    """Every bookmark of the signed-in tenant, newest first, from one read snapshot."""
    async with verified_read_snapshot(session_factory, tenant.id, "tenant") as session:
        result = await saved_property_service.list_saved_properties(session, tenant)
    response.headers["Cache-Control"] = PRIVATE_NO_STORE
    return result


@saved_router.post(
    "/{property_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    dependencies=[Depends(verify_csrf)],
    responses={
        404: {"description": "Unknown, hidden or malformed listing (uniform)."},
        409: {"description": "SAVED_LIMIT_REACHED: the tenant already has 200 bookmarks."},
    },
)
async def save_property(
    property_id: str,
    tenant: Annotated[User, Depends(require_tenant)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> Response:
    """Save a publicly visible listing. Repeating a save is a successful no-op (204)."""
    target = _parse_property_id(property_id)
    # The transaction commits before the response is built (commit-before-response).
    async with verified_transaction(session_factory, tenant.id, "tenant") as session:
        await saved_property_service.save_property(session, tenant, target)
    return Response(
        status_code=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": PRIVATE_NO_STORE}
    )


@saved_router.delete(
    "/{property_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    dependencies=[Depends(verify_csrf)],
    responses={404: {"description": "Malformed listing id."}},
)
async def remove_saved_property(
    property_id: str,
    tenant: Annotated[User, Depends(require_tenant)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> Response:
    """Remove a bookmark, including one whose listing is no longer available (idempotent)."""
    target = _parse_property_id(property_id)
    async with verified_transaction(session_factory, tenant.id, "tenant") as session:
        await saved_property_service.remove_saved_property(session, tenant, target)
    return Response(
        status_code=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": PRIVATE_NO_STORE}
    )
