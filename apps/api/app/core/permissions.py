"""FastAPI authorization dependencies and role-based access control (T-12).

Dependencies provided:
- require_user: Enforces authenticated, active user (401 guest, 403 suspended/banned/inactive).
- require_verified: Enforces authenticated active user with verified email (403 EMAIL_NOT_VERIFIED).
- require_role(*roles): Checks server-validated user.role (403 FORBIDDEN_ROLE).
- require_approved_owner: Enforces owner role + approved host application
  (fails closed pending T-16).
- require_admin: Enforces Web-only admin role and preserves the T-13 MFA boundary.
"""

from collections.abc import Callable, Coroutine
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.deps import get_current_session_and_user, require_verified_user
from app.core.errors import AppError
from app.db.models import HostApplication, User, UserSession
from app.db.session import get_session, get_session_factory, verified_transaction
from app.services.admin_mfa_service import require_live_admin_session


async def require_user(
    session_and_user: Annotated[tuple[UserSession, User], Depends(get_current_session_and_user)],
) -> User:
    """Require an authenticated user with an active account status."""
    _, user = session_and_user
    if user.status != "active":
        if user.status == "suspended":
            msg = "Account is suspended."
        elif user.status == "banned":
            msg = "Account is banned."
        else:
            msg = "Account is inactive."
        raise AppError(
            code="ACCOUNT_DISABLED",
            message=msg,
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return user


async def require_verified(
    session_and_user: Annotated[tuple[UserSession, User], Depends(require_verified_user)],
) -> User:
    return session_and_user[1]


def require_role(*allowed_roles: str) -> Callable[..., Coroutine[Any, Any, User]]:
    """Dependency factory checking that the authenticated active user has an allowed role."""

    async def _role_checker(
        user: Annotated[User, Depends(require_user)],
    ) -> User:
        if user.role not in allowed_roles or user.role == "admin":
            raise AppError(
                code="FORBIDDEN_ROLE",
                message=f"Access denied. Required role: {', '.join(allowed_roles)}.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        return user

    return _role_checker


async def is_owner_approved(session: AsyncSession, user_id: UUID) -> bool:
    """Check whether an owner user has an approved host application (T-16)."""
    stmt = (
        select(HostApplication.id)
        .join(User, User.id == HostApplication.owner_id)
        .where(
            HostApplication.owner_id == user_id,
            HostApplication.status == "approved",
            User.role == "owner",
            User.status == "active",
        )
        .limit(1)
    )
    return (await session.scalar(stmt)) is not None


async def require_approved_owner(
    user: Annotated[User, Depends(require_user)],
    db_session: Annotated[AsyncSession, Depends(get_session)],
) -> User:
    """Require an active owner with an approved host application (fails closed pending T-16)."""
    if user.role != "owner":
        raise AppError(
            code="FORBIDDEN_ROLE",
            message="Only owners may access this resource.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    if not await is_owner_approved(db_session, user.id):
        raise AppError(
            code="OWNER_NOT_APPROVED",
            message=(
                "Owner application is not approved. Only approved owners may perform this action."
            ),
            status_code=status.HTTP_403_FORBIDDEN,
        )

    return user


async def require_admin(
    session_and_user: Annotated[tuple[UserSession, User], Depends(get_current_session_and_user)],
    request: Request,
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> User:
    """Require a Web-only administrator with a live, session-bound verified TOTP/recovery MFA."""
    user_session, user = session_and_user
    if getattr(request.state, "auth_transport", None) != "web":
        raise AppError(
            code="ADMIN_NATIVE_ACCESS_DISALLOWED",
            message="Admin access is not permitted on native mobile.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    if user.role != "admin":
        raise AppError(
            code="FORBIDDEN_ROLE",
            message="Administrator privileges required.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    if user.status != "active":
        raise AppError(
            code="ACCOUNT_DISABLED",
            message="Account is disabled.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    if user_session.mfa_verified_at is None:
        raise AppError(
            code="MFA_REQUIRED",
            message="MFA verification is required for administrative operations.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    token = request.cookies.get(request.app.state.settings.session_cookie_name)
    if (
        not isinstance(token, str)
        or not token
        or "authorization" in request.headers
        or request.headers.get("x-client-type", "").lower() == "native"
    ):
        raise AppError(code="MFA_REQUIRED", message="Web MFA session required.", status_code=403)
    async with verified_transaction(session_factory, role="system") as session:
        return await require_live_admin_session(
            session,
            token,
            idle_minutes=request.app.state.settings.admin_session_idle_timeout_minutes,
        )
