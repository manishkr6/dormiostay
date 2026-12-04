"""Authenticated Tenant and Owner profile/account endpoints (T-14P)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.csrf import verify_csrf
from app.core.errors import AppError
from app.core.permissions import require_role
from app.db.models import User
from app.db.session import get_session
from app.schemas.profile import OwnProfileResponse, UpdateProfileRequest
from app.services import profile_service


def require_unambiguous_transport(request: Request) -> None:
    authorization = request.headers.getlist("authorization")
    if len(authorization) > 1 or (authorization and "cookie" in request.headers):
        raise AppError(
            code="AMBIGUOUS_CREDENTIALS",
            message="Native profile requests require one Authorization header and no cookies.",
            status_code=400,
        )


router = APIRouter(dependencies=[Depends(require_unambiguous_transport), Depends(verify_csrf)])


@router.get(
    "/me/profile",
    response_model=OwnProfileResponse,
    summary="Get authenticated Tenant or Owner account and profile (T-14P)",
)
async def get_my_profile(
    response: Response,
    user: Annotated[User, Depends(require_role("tenant", "owner"))],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> OwnProfileResponse:
    """Return safe own-account state and profile fields derived from the validated session."""
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    return await profile_service.get_own_profile(session=db_session, user=user)


@router.patch(
    "/me/profile",
    response_model=OwnProfileResponse,
    summary="Update allowlisted profile fields for authenticated Tenant or Owner (T-14P)",
)
async def update_my_profile(
    payload: UpdateProfileRequest,
    response: Response,
    user: Annotated[User, Depends(require_role("tenant", "owner"))],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> OwnProfileResponse:
    """Partially update allowlisted user_profiles fields under RLS."""
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    return await profile_service.update_own_profile(session=db_session, user=user, payload=payload)
