"""FastAPI dependencies for authentication and credential transport selection."""

from typing import Annotated, Literal

from fastapi import Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.models import User, UserSession
from app.db.session import authenticated_request_role, get_session_factory, verified_transaction
from app.services import auth_service


def reject_ambiguous_credentials(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Reject requests carrying both a session cookie and an Authorization header."""
    cookie_token: str | None = request.cookies.get(settings.session_cookie_name)
    auth_header: str | None = request.headers.get("Authorization")
    if cookie_token is not None and auth_header is not None:
        raise AppError(
            code="AMBIGUOUS_CREDENTIALS",
            message=(
                "Ambiguous authentication credentials: both session cookie "
                "and Authorization header provided."
            ),
            status_code=status.HTTP_400_BAD_REQUEST,
        )


def parse_bearer_token(auth_header: str) -> str:
    """Parse and validate an Authorization: Bearer <token> header without fallback."""
    parts = auth_header.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise AppError(
            code="INVALID_AUTHORIZATION_HEADER",
            message="Invalid Authorization header format. Must be 'Bearer <session_token>'.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    bearer_token = parts[1].strip()
    if not bearer_token:
        raise AppError(
            code="EMPTY_BEARER_TOKEN",
            message="Bearer token cannot be empty.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    return bearer_token


def extract_session_credential(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
) -> tuple[str, Literal["web", "native"]]:
    """Extract raw session token and transport ('web' cookie or 'native' Bearer).

    Strict security invariants:
    - Rejects ambiguous requests carrying both session cookie and Authorization header (HTTP 400).
    - Validates Bearer format and never falls back to cookie on invalid/malformed bearer (HTTP 401).
    - Requires at least one valid credential source (HTTP 401).
    """
    reject_ambiguous_credentials(request, settings)
    cookie_token: str | None = request.cookies.get(settings.session_cookie_name)
    auth_header: str | None = request.headers.get("Authorization")

    if auth_header is not None:
        if request.url.scheme != "https":
            raise AppError(
                code="INSECURE_TRANSPORT",
                message="HTTPS is required for native authentication.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        return parse_bearer_token(auth_header), "native"

    if cookie_token is not None:
        stripped_cookie = cookie_token.strip()
        if not stripped_cookie:
            raise AppError(
                code="EMPTY_SESSION_COOKIE",
                message="Session cookie cannot be empty.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        return stripped_cookie, "web"

    raise AppError(
        code="UNAUTHORIZED",
        message="Authentication credentials required.",
        status_code=status.HTTP_401_UNAUTHORIZED,
    )


def extract_raw_session_token(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
) -> str:
    """Extract raw session token from either Web cookie or Native Mobile Authorization header."""
    raw_token, _ = extract_session_credential(request, settings)
    return raw_token


async def get_current_session_and_user(
    request: Request,
    credential: Annotated[
        tuple[str, Literal["web", "native"]], Depends(extract_session_credential)
    ],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> tuple[UserSession, User]:
    """Validate server-side session inside a committed transaction and establish identity."""
    raw_token, transport = credential
    cached_session: UserSession | None = getattr(request.state, "user_session", None)
    cached_user: User | None = getattr(request.state, "user", None)
    cached_transport: str | None = getattr(request.state, "auth_transport", None)

    if (
        cached_session is not None
        and cached_user is not None
        and cached_transport == transport
        and cached_user.role != "admin"
    ):
        user_session, user = cached_session, cached_user
    else:
        async with verified_transaction(session_factory, role="system") as db_session:
            user_session, user = await auth_service.validate_session(
                session=db_session,
                raw_token=raw_token,
                settings=settings,
                session_factory=session_factory,
                transport=transport,
                update_activity=not request.url.path.startswith("/api/v1/auth/admin/"),
            )

    request.state.user_session = user_session
    request.state.user = user
    request.state.auth_transport = transport
    request.state.user_id = user.id
    if user.role == "admin" and transport == "web" and user_session.mfa_verified_at is not None:
        request.state.role = "admin"
    else:
        request.state.role = authenticated_request_role(user.role)

    return user_session, user


async def get_current_user(
    session_and_user: Annotated[tuple[UserSession, User], Depends(get_current_session_and_user)],
) -> User:
    """Dependency yielding the currently authenticated User model."""
    return session_and_user[1]


async def require_verified_user(
    session_and_user: Annotated[tuple[UserSession, User], Depends(get_current_session_and_user)],
) -> tuple[UserSession, User]:
    """Ensure that the authenticated user has verified their email address.

    Unverified users can browse public listings and log in, but restricted actions
    (e.g., requesting visits, submitting owner applications) return HTTP 403 Forbidden
    with code EMAIL_NOT_VERIFIED so Web and Native clients can explain the requirement.
    """
    _, user = session_and_user
    if user.email_verified_at is None:
        raise AppError(
            code="EMAIL_NOT_VERIFIED",
            message=(
                "Email verification is required to perform this action. Please verify your email."
            ),
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return session_and_user
