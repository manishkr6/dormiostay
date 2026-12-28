"""Authentication API endpoints (T-06)."""

import asyncio
import secrets
from time import monotonic
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.deps import (
    get_current_session_and_user,
    parse_bearer_token,
    reject_ambiguous_credentials,
)
from app.core.config import Settings, get_settings
from app.core.csrf import (
    STALE_SESSION_ERROR_CODES,
    generate_anonymous_csrf_token,
    generate_session_csrf_token,
    get_csrf_signing_key,
    is_valid_anon_context,
    verify_csrf,
)
from app.core.errors import AppError
from app.core.permissions import require_admin
from app.core.rate_limit import (
    get_client_ip,
    rate_limit_admin_login,
    rate_limit_admin_mfa,
    rate_limit_csrf,
    rate_limit_forgot_password,
    rate_limit_login,
    rate_limit_resend_verification,
    rate_limit_reset_password,
    rate_limit_signup,
    rate_limit_verify_email,
)
from app.db.models import User, UserSession
from app.db.session import authenticated_request_role, get_session_factory, verified_transaction
from app.schemas.auth import (
    AdminLoginRequest,
    AdminLoginResponse,
    AdminMfaEnableRequest,
    AdminMfaEnableResponse,
    AdminMfaSetupRequest,
    AdminMfaSetupResponse,
    AdminMfaVerifyRequest,
    AdminRecoveryRegenerateRequest,
    AdminRecoveryRegenerateResponse,
    AuthResponseNative,
    AuthResponseWeb,
    CsrfResponse,
    ForgotPasswordRequest,
    LoginRequest,
    MeResponse,
    ProfileResponse,
    ResendVerificationRequest,
    ResetPasswordRequest,
    SignupRequest,
    StatusResponse,
    UserResponse,
    VerificationResponse,
    VerifyEmailRequest,
)
from app.services import admin_mfa_service, auth_service

router = APIRouter(dependencies=[Depends(verify_csrf)])


@router.get(
    "/csrf",
    response_model=CsrfResponse,
    dependencies=[Depends(rate_limit_csrf)],
    summary="Obtain a CSRF token for Web state-changing requests",
)
async def get_csrf(
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> CsrfResponse:
    """Issue a non-cacheable session-bound or anonymous-context-bound CSRF token."""
    reject_ambiguous_credentials(request, settings)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"

    signing_key = get_csrf_signing_key(settings)
    cookie_token = request.cookies.get(settings.session_cookie_name)

    if cookie_token and cookie_token.strip():
        try:
            async with verified_transaction(session_factory, role="system") as db_session:
                user_session, _ = await auth_service.validate_session(
                    session=db_session,
                    raw_token=cookie_token.strip(),
                    settings=settings,
                    session_factory=session_factory,
                    transport="web",
                )
            token = generate_session_csrf_token(
                session_token_hash=user_session.token_hash,
                secret_key=signing_key,
                expire_seconds=settings.csrf_token_expire_seconds,
            )
            return CsrfResponse(token=token)
        except AppError as exc:
            if exc.code not in STALE_SESSION_ERROR_CODES:
                raise

    anon_ctx = request.cookies.get(settings.csrf_anon_cookie_name)
    if not is_valid_anon_context(anon_ctx):
        anon_ctx = secrets.token_hex(16)
        response.set_cookie(
            key=settings.csrf_anon_cookie_name,
            value=anon_ctx,
            httponly=True,
            secure=settings.is_production or (settings.app_env != "development"),
            samesite="lax",
            path="/",
            max_age=settings.csrf_token_expire_seconds,
        )
    assert anon_ctx is not None

    token = generate_anonymous_csrf_token(
        secret_key=signing_key,
        anon_context=anon_ctx,
        expire_seconds=settings.csrf_token_expire_seconds,
    )
    return CsrfResponse(token=token)


@router.post(
    "/signup",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(reject_ambiguous_credentials), Depends(rate_limit_signup)],
    summary="Register a new Tenant or Owner account",
)
async def signup(
    payload: SignupRequest,
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> UserResponse:
    """Create a new account, commit, and queue verification email before returning 201."""
    if request.headers.get("Authorization") is not None:
        raise AppError(
            code="AMBIGUOUS_CREDENTIALS",
            message="Signup must not include an Authorization header.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    async with verified_transaction(session_factory, role="system") as db_session:
        user = await auth_service.signup(session=db_session, payload=payload, settings=settings)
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
    "/verify-email",
    response_model=VerificationResponse,
    dependencies=[Depends(reject_ambiguous_credentials), Depends(rate_limit_verify_email)],
    summary="Verify account email address using action token",
)
async def verify_email(
    payload: VerifyEmailRequest,
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> VerificationResponse:
    """Verify user's email address using a single-use action token (T-10)."""
    async with verified_transaction(session_factory, role="system") as db_session:
        await auth_service.verify_email(session=db_session, token=payload.token)
    return VerificationResponse(status="ok", message="Email verified successfully.")


@router.post(
    "/resend-verification",
    response_model=VerificationResponse,
    dependencies=[
        Depends(reject_ambiguous_credentials),
        Depends(rate_limit_resend_verification),
    ],
    summary="Resend verification email to unverified account",
)
async def resend_verification(
    payload: ResendVerificationRequest,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> VerificationResponse:
    """Request a new email verification link (T-10)."""
    async with verified_transaction(session_factory, role="system") as db_session:
        await auth_service.resend_verification(
            session=db_session, email=payload.email, settings=settings
        )
    return VerificationResponse(
        status="ok",
        message="If that email exists and is unverified, a verification link has been sent.",
    )


@router.post(
    "/forgot-password",
    response_model=VerificationResponse,
    dependencies=[
        Depends(reject_ambiguous_credentials),
        Depends(rate_limit_forgot_password),
    ],
    summary="Request password reset link",
)
async def forgot_password(
    payload: ForgotPasswordRequest,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> VerificationResponse:
    """Request a password reset link for an account (T-11)."""
    # Include commit latency, and release the pooled connection before waiting.
    response_deadline = monotonic() + 0.250
    async with verified_transaction(session_factory, role="system") as db_session:
        await auth_service.forgot_password(
            session=db_session, email=payload.email, settings=settings
        )
    await asyncio.sleep(max(0.0, response_deadline - monotonic()))
    return VerificationResponse(
        status="ok",
        message="If that email exists, we sent a link.",
    )


@router.post(
    "/reset-password",
    response_model=VerificationResponse,
    dependencies=[Depends(reject_ambiguous_credentials), Depends(rate_limit_reset_password)],
    summary="Reset account password using action token",
)
async def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> VerificationResponse:
    """Reset account password using a single-use action token and revoke all sessions (T-11)."""
    existing_cookie = request.cookies.get(settings.session_cookie_name)
    async with verified_transaction(session_factory, role="system") as db_session:
        reset_user = await auth_service.reset_password(
            session=db_session,
            token=payload.token,
            new_password=payload.new_password,
        )
        clear_cookie = await auth_service.should_clear_ambient_cookie_after_reset(
            db_session,
            reset_user_id=reset_user.id,
            existing_cookie_token=existing_cookie,
        )
    if clear_cookie:
        response.delete_cookie(
            key=settings.session_cookie_name,
            path="/",
            httponly=True,
            secure=settings.is_production or (settings.app_env != "development"),
            samesite="lax",
        )
    return VerificationResponse(
        status="ok",
        message="Password has been reset successfully. Please log in with your new password.",
    )


@router.post(
    "/login",
    response_model=None,
    dependencies=[Depends(rate_limit_login)],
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
    elif client_type == "native":
        raise AppError(
            code="AMBIGUOUS_TRANSPORT",
            message="Native login requires the X-Client-Type: native header.",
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

    async with verified_transaction(session_factory, role="system") as db_session:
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
    user_session, _ = session_and_user
    async with verified_transaction(session_factory, role="system") as db_session:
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
    role = authenticated_request_role(user.role)
    async with verified_transaction(
        session_factory,
        user_id=user.id,
        role=role,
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


def _require_web_admin_transport(request: Request) -> None:
    if (
        request.headers.get("Authorization") is not None
        or request.headers.get("X-Client-Type", "").strip().lower() == "native"
    ):
        raise AppError(
            code="ADMIN_NATIVE_ACCESS_DISALLOWED",
            message="Admin access is not permitted on native mobile.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


def _usable_session_cookie(request: Request, settings: Settings) -> str | None:
    """The session cookie, unless `verify_csrf` has already found that its session is over."""
    if getattr(request.state, "session_cookie_is_dead", False):
        return None
    return request.cookies.get(settings.session_cookie_name)


def _set_admin_session_cookies(
    response: Response,
    *,
    raw_session_token: str,
    settings: Settings,
) -> None:
    secure_flag = settings.is_production or (settings.app_env != "development")
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_session_token,
        httponly=True,
        secure=secure_flag,
        samesite="lax",
        path="/",
        max_age=settings.admin_session_absolute_timeout_hours * 3600,
    )
    response.delete_cookie(
        key=settings.admin_mfa_challenge_cookie_name,
        httponly=True,
        secure=secure_flag,
        samesite="lax",
        path="/",
    )


def _to_user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        role=user.role,
        status=user.status,
        email_verified=user.email_verified_at is not None,
        created_at=user.created_at,
    )


@router.post(
    "/admin/login",
    response_model=AdminLoginResponse,
    dependencies=[Depends(reject_ambiguous_credentials), Depends(rate_limit_admin_login)],
    summary="Verify Web Admin primary credentials and issue an MFA challenge (T-13)",
)
async def admin_login(
    payload: AdminLoginRequest,
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> AdminLoginResponse:
    """Authenticate Admin email/password on Web and issue a pre-MFA challenge cookie."""
    _require_web_admin_transport(request)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"

    async with verified_transaction(session_factory, role="system") as db_session:
        _, mfa_enrolled, raw_challenge, expires_at = await admin_mfa_service.admin_login(
            session=db_session,
            email=payload.email,
            password=payload.password,
            settings=settings,
            session_factory=session_factory,
        )

    secure_flag = settings.is_production or (settings.app_env != "development")
    response.set_cookie(
        key=settings.admin_mfa_challenge_cookie_name,
        value=raw_challenge,
        httponly=True,
        secure=secure_flag,
        samesite="lax",
        path="/",
        max_age=settings.admin_mfa_challenge_ttl_seconds,
    )
    return AdminLoginResponse(
        mfa_required=True,
        mfa_enrolled=mfa_enrolled,
        challenge_expires_at=expires_at,
    )


@router.post(
    "/admin/mfa/setup",
    response_model=AdminMfaSetupResponse,
    dependencies=[Depends(reject_ambiguous_credentials), Depends(rate_limit_admin_mfa)],
    summary="Generate an otpauth URI and secret for Admin TOTP enrollment or rotation (T-13)",
)
async def admin_mfa_setup(
    payload: AdminMfaSetupRequest,
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> AdminMfaSetupResponse:
    """Stage a pending encrypted TOTP secret for an enrolling or reauthenticated Admin."""
    _require_web_admin_transport(request)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"

    client_ip = get_client_ip(request, settings)
    challenge_cookie = request.cookies.get(settings.admin_mfa_challenge_cookie_name)
    session_cookie = _usable_session_cookie(request, settings)

    async with verified_transaction(session_factory, role="system") as db_session:
        otpauth_uri, secret = await admin_mfa_service.setup_totp(
            session=db_session,
            settings=settings,
            raw_challenge_token=challenge_cookie,
            session_token=session_cookie,
            current_password=payload.current_password,
            client_ip=client_ip,
        )
    return AdminMfaSetupResponse(otpauth_uri=otpauth_uri, secret=secret)


@router.post(
    "/admin/mfa/enable",
    response_model=AdminMfaEnableResponse,
    dependencies=[Depends(reject_ambiguous_credentials), Depends(rate_limit_admin_mfa)],
    summary="Confirm TOTP enrollment/rotation, issue recovery codes and MFA session (T-13)",
)
async def admin_mfa_enable(
    payload: AdminMfaEnableRequest,
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> AdminMfaEnableResponse:
    """Verify pending TOTP code, activate MFA, issue 10 recovery codes and MFA session."""
    _require_web_admin_transport(request)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"

    client_ip = get_client_ip(request, settings)
    challenge_cookie = request.cookies.get(settings.admin_mfa_challenge_cookie_name)
    session_cookie = _usable_session_cookie(request, settings)

    async with verified_transaction(session_factory, role="system") as db_session:
        user, raw_token, _, _, recovery_codes = await admin_mfa_service.enable_totp(
            session=db_session,
            code=payload.code,
            settings=settings,
            raw_challenge_token=challenge_cookie,
            session_token=session_cookie,
            client_ip=client_ip,
        )

    _set_admin_session_cookies(response, raw_session_token=raw_token, settings=settings)
    return AdminMfaEnableResponse(user=_to_user_response(user), recovery_codes=recovery_codes)


@router.post(
    "/admin/mfa/verify",
    response_model=AuthResponseWeb,
    dependencies=[Depends(reject_ambiguous_credentials), Depends(rate_limit_admin_mfa)],
    summary="Verify TOTP or single-use recovery code to complete Web Admin login (T-13)",
)
async def admin_mfa_verify(
    payload: AdminMfaVerifyRequest,
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> AuthResponseWeb:
    """Complete Admin MFA challenge and set HttpOnly MFA-verified Web session cookie."""
    _require_web_admin_transport(request)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"

    client_ip = get_client_ip(request, settings)
    challenge_cookie = request.cookies.get(settings.admin_mfa_challenge_cookie_name)

    async with verified_transaction(session_factory, role="system") as db_session:
        user, raw_token, _, _ = await admin_mfa_service.verify_mfa_challenge(
            session=db_session,
            raw_challenge_token=challenge_cookie,
            code=payload.code,
            settings=settings,
            client_ip=client_ip,
        )

    _set_admin_session_cookies(response, raw_session_token=raw_token, settings=settings)
    return AuthResponseWeb(user=_to_user_response(user))


@router.post(
    "/admin/mfa/recovery-codes/regenerate",
    response_model=AdminRecoveryRegenerateResponse,
    dependencies=[Depends(reject_ambiguous_credentials), Depends(rate_limit_admin_mfa)],
    summary="Regenerate 10 single-use Admin recovery codes after password reauth (T-13)",
)
async def admin_mfa_regenerate_recovery_codes(
    payload: AdminRecoveryRegenerateRequest,
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> AdminRecoveryRegenerateResponse:
    """Invalidate prior unused recovery codes and issue 10 new single-use codes."""
    _require_web_admin_transport(request)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"

    client_ip = get_client_ip(request, settings)
    async with verified_transaction(session_factory, role="system") as db_session:
        _, raw_token, _, _, recovery_codes = await admin_mfa_service.regenerate_recovery_codes(
            session=db_session,
            session_token=request.cookies.get(settings.session_cookie_name, ""),
            current_password=payload.current_password,
            settings=settings,
            client_ip=client_ip,
        )

    _set_admin_session_cookies(response, raw_session_token=raw_token, settings=settings)
    return AdminRecoveryRegenerateResponse(recovery_codes=recovery_codes)


@router.get(
    "/admin/session",
    response_model=UserResponse,
    summary="Verify active Web Admin MFA-verified session (T-13)",
)
async def admin_session_check(
    admin_user: Annotated[User, Depends(require_admin)],
) -> UserResponse:
    """Protected Admin session check requiring Web transport, admin role, and completed MFA."""
    return _to_user_response(admin_user)
