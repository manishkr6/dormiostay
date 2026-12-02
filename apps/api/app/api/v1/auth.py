"""Authentication API endpoints (T-06)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.deps import (
    get_current_session_and_user,
    parse_bearer_token,
    reject_ambiguous_credentials,
)
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.models import User, UserSession
from app.db.session import get_session_factory, verified_transaction
from app.schemas.auth import (
    AuthResponseNative,
    AuthResponseWeb,
    LoginRequest,
    MeResponse,
    ProfileResponse,
    SignupRequest,
    StatusResponse,
    UserResponse,
)
from app.services import auth_service

router = APIRouter()


@router.post(
    "/signup",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(reject_ambiguous_credentials)],
    summary="Register a new Tenant or Owner account",
)
async def signup(
    payload: SignupRequest,
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> UserResponse:
    """Create a new account and commit before returning 201."""
    async with verified_transaction(session_factory) as db_session:
        user = await auth_service.signup(session=db_session, payload=payload)
        result = UserResponse(
            id=user.id,
            email=user.email,
            role=user.role,
            status=user.status,
            email_verified=user.email_verified_at is not None,
            created_at=user.created_at,
        )
    return result


@router.post(
    "/login",
    response_model=None,
    summary="Authenticate and establish server-side session",
)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthResponseWeb | AuthResponseNative:
    """Authenticate credentials and commit session before transmitting cookie or token.

    - Web mode: Issues HttpOnly cookie and returns user profile without token in JSON.
    - Native mode: Requires HTTPS, issues token in non-cacheable JSON body once, sets no cookie,
      and supports validated same-user rotation when an Authorization Bearer token is presented.
    """
    client_type = payload.client_type.lower()
    header_client_type = request.headers.get("X-Client-Type")
    if header_client_type is not None:
        normalized_header = header_client_type.strip().lower()
        if normalized_header not in {"web", "native"}:
            raise AppError(
                code="INVALID_CLIENT_TYPE",
                message="Invalid X-Client-Type header value. Must be 'web' or 'native'.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if normalized_header != client_type:
            raise AppError(
                code="AMBIGUOUS_TRANSPORT",
                message="Conflicting client_type in request body and X-Client-Type header.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

    existing_cookie = request.cookies.get(settings.session_cookie_name)
    auth_header = request.headers.get("Authorization")

    if client_type == "web" and auth_header is not None:
        raise AppError(
            code="AMBIGUOUS_CREDENTIALS",
            message="Web login must not include an Authorization header.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if client_type == "native" and existing_cookie is not None:
        raise AppError(
            code="AMBIGUOUS_CREDENTIALS",
            message="Native authentication must not include session cookies.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    native_rotation_token: str | None = None
    if client_type == "native" and auth_header is not None:
        native_rotation_token = parse_bearer_token(auth_header)

    # Trust only the resolved ASGI request scheme (never raw client X-Forwarded-Proto).
    is_secure = request.url.scheme == "https"

    async with verified_transaction(session_factory) as db_session:
        raw_token, user, _ = await auth_service.login(
            session=db_session,
            payload=payload,
            settings=settings,
            session_factory=session_factory,
            client_type=client_type,
            existing_cookie_token=existing_cookie,
            native_rotation_token=native_rotation_token,
            is_secure_transport=is_secure,
        )
        user_data = UserResponse(
            id=user.id,
            email=user.email,
            role=user.role,
            status=user.status,
            email_verified=user.email_verified_at is not None,
            created_at=user.created_at,
        )

    # Transaction has committed before transmitting any session credential.
    if client_type == "web":
        response.set_cookie(
            key=settings.session_cookie_name,
            value=raw_token,
            httponly=True,
            secure=settings.is_production or (settings.app_env != "development"),
            samesite="lax",
            path="/",
            max_age=settings.session_absolute_timeout_days * 86400,
        )
        return AuthResponseWeb(user=user_data)

    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    return AuthResponseNative(token=raw_token, user=user_data)


@router.post(
    "/logout",
    response_model=StatusResponse,
    summary="Revoke the current server-side session",
)
async def logout(
    request: Request,
    response: Response,
    session_and_user: Annotated[tuple[UserSession, User], Depends(get_current_session_and_user)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> StatusResponse:
    """Revoke the current session and commit before clearing cookie and acknowledging."""
    user_session, user = session_and_user
    role = user.role if user.role in {"tenant", "owner", "admin"} else "guest"
    async with verified_transaction(
        session_factory,
        user_id=user.id,
        role=role,  # type: ignore[arg-type]
    ) as db_session:
        await auth_service.logout(session=db_session, session_id=user_session.id)

    if request.cookies.get(settings.session_cookie_name) is not None:
        response.delete_cookie(
            key=settings.session_cookie_name,
            path="/",
            httponly=True,
            secure=settings.is_production or (settings.app_env != "development"),
            samesite="lax",
        )
    return StatusResponse(status="ok")


@router.get(
    "/me",
    response_model=MeResponse,
    summary="Retrieve current authenticated user details and profile",
)
async def me(
    session_and_user: Annotated[tuple[UserSession, User], Depends(get_current_session_and_user)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> MeResponse:
    """Return authenticated account details without sensitive credentials or tokens."""
    _, user = session_and_user
    role = user.role if user.role in {"tenant", "owner", "admin"} else "guest"
    async with verified_transaction(
        session_factory,
        user_id=user.id,
        role=role,  # type: ignore[arg-type]
    ) as db_session:
        row = await auth_service.get_user_profile(session=db_session, user_id=user.id)

        profile_data: ProfileResponse | None = None
        if row and row[1]:
            p = row[1]
            profile_data = ProfileResponse(
                full_name=p.full_name,
                phone=p.phone,
                avatar_url=p.avatar_url,
                gender=p.gender,
                preferred_budget_min=p.preferred_budget_min,
                preferred_budget_max=p.preferred_budget_max,
                preferred_areas=p.preferred_areas or [],
                institution_id=p.institution_id,
            )

        result = MeResponse(
            user=UserResponse(
                id=user.id,
                email=user.email,
                role=user.role,
                status=user.status,
                email_verified=user.email_verified_at is not None,
                created_at=user.created_at,
            ),
            profile=profile_data,
        )
    return result
