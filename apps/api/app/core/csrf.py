"""CSRF and Origin protection module (T-07).

Provides cryptographic CSRF token generation, session binding, anonymous browser-context
binding, exact Web Origin validation, native Bearer exemption, and native pre-auth rules.
"""

import hashlib
import hmac
import re
import secrets
import time
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.models import User, UserSession
from app.db.session import get_session_factory, verified_transaction
from app.services import auth_service

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
ACTION_PATHS = frozenset(
    {
        "/api/v1/auth/verify-email",
        "/api/v1/auth/resend-verification",
        "/api/v1/auth/forgot-password",
        "/api/v1/auth/reset-password",
    }
)
PRE_AUTH_PATHS = ACTION_PATHS | {"/api/v1/auth/signup", "/api/v1/auth/login"}
# The steps of a Web Admin sign-in. A session cookie that is already dead does not block them.
ADMIN_SIGN_IN_PATHS = frozenset(
    {
        "/api/v1/auth/admin/login",
        "/api/v1/auth/admin/mfa/setup",
        "/api/v1/auth/admin/mfa/enable",
        "/api/v1/auth/admin/mfa/verify",
    }
)
# T-27M: the only anonymous native write outside authentication. It is the exact T-27 view
# counter path for a well-formed listing slug (ASCII lowercase, digits and inner hyphens, at most
# 120 characters), matched against the full request path without trailing-slash normalization.
NATIVE_GUEST_VIEW_PATH_RE = re.compile(
    r"/api/v1/properties/[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?/views"
)
STALE_SESSION_ERROR_CODES = frozenset(
    {
        "SESSION_INVALID",
        "SESSION_REVOKED",
        "SESSION_EXPIRED",
    }
)
_HEX_CHARS = frozenset("0123456789abcdef")
_ANON_CONTEXT_HEX_LEN = 32
_NONCE_HEX_LEN = 16
_SIGNATURE_HEX_LEN = 64
_MAX_TIMESTAMP_DIGITS = 15


def _is_lower_hex(value: str, length: int) -> bool:
    return len(value) == length and value.isascii() and all(char in _HEX_CHARS for char in value)


def _is_canonical_timestamp(value: str) -> bool:
    return (
        1 <= len(value) <= _MAX_TIMESTAMP_DIGITS
        and value.isascii()
        and value.isdigit()
        and (value == "0" or not value.startswith("0"))
    )


def is_valid_anon_context(value: str | None) -> bool:
    """Return True if value is a valid 32-char lowercase hex anonymous context."""
    return isinstance(value, str) and _is_lower_hex(value, _ANON_CONTEXT_HEX_LEN)


def get_csrf_signing_key(settings: Settings) -> bytes:
    """Return HMAC key for signing CSRF tokens without database-URL fallback."""
    secret = settings.csrf_secret_key.strip() if settings.csrf_secret_key else ""
    if len(secret) < 32 or len(set(secret)) < 8:
        raise RuntimeError("CSRF_SECRET_KEY_REQUIRED")
    return secret.encode("utf-8")


def generate_anonymous_csrf_token(
    secret_key: bytes,
    *,
    anon_context: str,
    expire_seconds: int = 3600,
) -> str:
    """Generate a short-lived anonymous CSRF bootstrap token bound to an anon context."""
    _ = expire_seconds
    if not is_valid_anon_context(anon_context):
        raise ValueError("Invalid anonymous CSRF context.")
    issued_at = int(time.time())
    nonce = secrets.token_hex(8)
    message = f"anon:{anon_context}:{issued_at}:{nonce}".encode()
    signature = hmac.new(secret_key, message, hashlib.sha256).hexdigest()
    return f"anon.{issued_at}.{nonce}.{signature}"


def verify_anonymous_csrf_token(
    token: str,
    secret_key: bytes,
    *,
    anon_context: str | None,
    expire_seconds: int = 3600,
) -> tuple[bool, str]:
    """Verify an anonymous CSRF bootstrap token bound to its browser context."""
    if not is_valid_anon_context(anon_context):
        return False, "CSRF_TOKEN_INVALID"
    assert anon_context is not None

    parts = token.split(".")
    if len(parts) != 4 or parts[0] != "anon":
        return False, "CSRF_TOKEN_INVALID"

    _, issued_at_str, nonce, signature = parts
    if (
        not _is_canonical_timestamp(issued_at_str)
        or not _is_lower_hex(nonce, _NONCE_HEX_LEN)
        or not _is_lower_hex(signature, _SIGNATURE_HEX_LEN)
    ):
        return False, "CSRF_TOKEN_INVALID"

    issued_at = int(issued_at_str)
    now = int(time.time())
    if now - issued_at > expire_seconds:
        return False, "CSRF_TOKEN_EXPIRED"
    if issued_at - now > 60:
        return False, "CSRF_TOKEN_INVALID"

    message = f"anon:{anon_context}:{issued_at}:{nonce}".encode()
    expected_sig = hmac.new(secret_key, message, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(signature, expected_sig):
        return False, "CSRF_TOKEN_INVALID"

    return True, ""


def generate_session_csrf_token(
    session_token_hash: str, secret_key: bytes, expire_seconds: int = 3600
) -> str:
    """Generate a CSRF token cryptographically bound to an authenticated session."""
    _ = expire_seconds
    issued_at = int(time.time())
    nonce = secrets.token_hex(8)
    message = f"sess:{session_token_hash}:{issued_at}:{nonce}".encode()
    signature = hmac.new(secret_key, message, hashlib.sha256).hexdigest()
    return f"sess.{issued_at}.{nonce}.{signature}"


def verify_session_csrf_token(
    token: str, session_token_hash: str, secret_key: bytes, expire_seconds: int = 3600
) -> tuple[bool, str]:
    """Verify that a CSRF token is valid and cryptographically bound to the session."""
    parts = token.split(".")
    if len(parts) != 4 or parts[0] != "sess":
        return False, "CSRF_TOKEN_INVALID"

    _, issued_at_str, nonce, signature = parts
    if (
        not _is_canonical_timestamp(issued_at_str)
        or not _is_lower_hex(nonce, _NONCE_HEX_LEN)
        or not _is_lower_hex(signature, _SIGNATURE_HEX_LEN)
    ):
        return False, "CSRF_TOKEN_INVALID"

    issued_at = int(issued_at_str)
    now = int(time.time())
    if now - issued_at > expire_seconds:
        return False, "CSRF_TOKEN_EXPIRED"
    if issued_at - now > 60:
        return False, "CSRF_TOKEN_INVALID"

    message = f"sess:{session_token_hash}:{issued_at}:{nonce}".encode()
    expected_sig = hmac.new(secret_key, message, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(signature, expected_sig):
        return False, "CSRF_TOKEN_INVALID"

    return True, ""


def verify_web_origin(request: Request, settings: Settings) -> None:
    """Enforce exact, approved Web Origin on browser write requests."""
    origins = request.headers.getlist("origin")
    if len(origins) != 1:
        raise AppError(
            code="FORBIDDEN_ORIGIN",
            message="Origin header is required for Web write requests.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    raw_origin = origins[0].strip()
    if (
        not raw_origin
        or raw_origin.lower() == "null"
        or "," in raw_origin
        or "?" in raw_origin
        or "#" in raw_origin
        or any(char.isspace() for char in raw_origin)
    ):
        raise AppError(
            code="FORBIDDEN_ORIGIN",
            message="Disallowed Origin.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    try:
        parsed = urlsplit(raw_origin)
    except ValueError as exc:
        raise AppError(
            code="FORBIDDEN_ORIGIN",
            message="Malformed Origin header.",
            status_code=status.HTTP_403_FORBIDDEN,
        ) from exc

    if (
        parsed.scheme.lower() not in {"http", "https"}
        or not parsed.netloc
        or parsed.path
        or parsed.query
        or parsed.fragment
        or parsed.username is not None
        or parsed.password is not None
    ):
        raise AppError(
            code="FORBIDDEN_ORIGIN",
            message="Malformed Origin header.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    normalized_origin = f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
    if raw_origin.lower() != normalized_origin:
        raise AppError(
            code="FORBIDDEN_ORIGIN",
            message="Malformed Origin header.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    expected_parsed = urlsplit(str(settings.frontend_origin))
    expected_origin = f"{expected_parsed.scheme.lower()}://{expected_parsed.netloc.lower()}"

    if normalized_origin != expected_origin:
        raise AppError(
            code="FORBIDDEN_ORIGIN",
            message="Disallowed Origin.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


def _verify_anonymous_request(
    request: Request,
    settings: Settings,
    signing_key: bytes,
    clean_csrf: str,
) -> None:
    anon_ctx = request.cookies.get(settings.csrf_anon_cookie_name)
    is_valid, err_code = verify_anonymous_csrf_token(
        token=clean_csrf,
        secret_key=signing_key,
        anon_context=anon_ctx,
        expire_seconds=settings.csrf_token_expire_seconds,
    )
    if not is_valid:
        raise AppError(
            code=err_code,
            message="Invalid or expired CSRF token.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


def _has_cookie_header(request: Request) -> bool:
    """True when the raw request carries any Cookie header, whatever its value or count."""
    return any(name.lower() == b"cookie" for name, _ in request.scope.get("headers", []))


async def verify_csrf(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> None:
    """FastAPI dependency enforcing CSRF and Origin protection on state-changing requests."""
    if request.method in SAFE_METHODS:
        return

    if not settings.csrf_protection_enabled:
        return

    cookie_token: str | None = request.cookies.get(settings.session_cookie_name)
    auth_header: str | None = request.headers.get("Authorization")
    client_type_header: str | None = request.headers.get("X-Client-Type")
    csrf_token_header: str | None = request.headers.get("X-CSRF-Token")

    if cookie_token is not None and auth_header is not None:
        raise AppError(
            code="AMBIGUOUS_CREDENTIALS",
            message=(
                "Ambiguous authentication credentials: both session cookie "
                "and Authorization header provided."
            ),
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    signing_key = get_csrf_signing_key(settings)
    normalized_path = request.url.path.rstrip("/")
    is_pre_auth = normalized_path in PRE_AUTH_PATHS
    ignores_dead_cookie = is_pre_auth or normalized_path in ADMIN_SIGN_IN_PATHS
    admin_write = normalized_path.startswith("/api/v1/auth/admin/")
    refuses_live_session = False
    if admin_write:
        if auth_header is not None or (client_type_header or "").strip().lower() == "native":
            raise AppError(
                code="ADMIN_NATIVE_ACCESS_DISALLOWED",
                message="Web Admin access required.",
                status_code=403,
            )
        challenge = request.cookies.get(settings.admin_mfa_challenge_cookie_name)
        # Applied below, once the cookie is known to belong to a live session.
        refuses_live_session = challenge is not None or normalized_path.endswith(
            ("/login", "/verify")
        )

    # Native authenticated Bearer request: require HTTPS before session lookup/activity,
    # and exempt ONLY after validating the Bearer session.
    if auth_header is not None and (not is_pre_auth or normalized_path in ACTION_PATHS):
        if request.url.scheme != "https":
            raise AppError(
                code="INSECURE_TRANSPORT",
                message="HTTPS is required for native authentication.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        parts = auth_header.split(" ", 1)
        if len(parts) != 2 or parts[0].lower() != "bearer":
            raise AppError(
                code="INVALID_AUTHORIZATION_HEADER",
                message="Invalid Authorization header format. Must be 'Bearer <session_token>'.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        raw_token = parts[1].strip()
        if not raw_token:
            raise AppError(
                code="EMPTY_BEARER_TOKEN",
                message="Bearer token cannot be empty.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        async with verified_transaction(session_factory, role="system") as db_session:
            user_session, user = await auth_service.validate_session(
                session=db_session,
                raw_token=raw_token,
                settings=settings,
                session_factory=session_factory,
                transport="native",
                update_activity=normalized_path not in ACTION_PATHS,
            )
        request.state.user_session = user_session
        request.state.user = user
        request.state.auth_transport = "native"
        return

    # Native pre-auth (X-Client-Type: native, HTTPS, exact JSON, no Origin/cookie)
    is_native_header = (
        client_type_header is not None and client_type_header.strip().lower() == "native"
    )
    if is_native_header:
        if cookie_token is not None:
            raise AppError(
                code="AMBIGUOUS_CREDENTIALS",
                message="Native authentication must not include session cookies.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if request.headers.get("Origin") is not None:
            raise AppError(
                code="NATIVE_ORIGIN_PROHIBITED",
                message="Browser Origin is prohibited on native pre-authentication requests.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        if request.url.scheme != "https":
            raise AppError(
                code="INSECURE_TRANSPORT",
                message="HTTPS is required for native authentication.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        raw_content_type = request.headers.get("Content-Type", "")
        media_type = raw_content_type.split(";", 1)[0].strip().lower()
        if media_type != "application/json":
            raise AppError(
                code="INVALID_CONTENT_TYPE",
                message="Content-Type must be application/json for native requests.",
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            )
        if is_pre_auth:
            return
        # T-27M: a native guest may record a listing view (the uniform, best-effort T-27 counter)
        # without a session. Only this exact path qualifies, only after every native transport
        # condition above, only without any Authorization header (handled earlier) and only
        # without any Cookie header: its mere presence, even empty, malformed or repeated,
        # disqualifies the request, which is then refused below. It grants access to nothing:
        # the route answers the same empty 204 whatever happens.
        if (
            request.method == "POST"
            and auth_header is None
            and not _has_cookie_header(request)
            and isinstance(request.scope.get("path"), str)
            and NATIVE_GUEST_VIEW_PATH_RE.fullmatch(request.scope["path"]) is not None
        ):
            request.state.property_view_transport = "native"
            return
        raise AppError(
            code="UNAUTHORIZED",
            message="Authentication credentials required.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    # Web writes: enforce exact Origin and X-CSRF-Token
    verify_web_origin(request, settings)

    if not csrf_token_header or not csrf_token_header.strip():
        raise AppError(
            code="CSRF_TOKEN_MISSING",
            message="CSRF token is required.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    clean_csrf = csrf_token_header.strip()

    if cookie_token is not None:
        stripped_cookie = cookie_token.strip()
        if not stripped_cookie:
            if ignores_dead_cookie:
                _verify_anonymous_request(request, settings, signing_key, clean_csrf)
                request.state.session_cookie_is_dead = True
                return
            raise AppError(
                code="EMPTY_SESSION_COOKIE",
                message="Session cookie cannot be empty.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        def _check_session_csrf(sess: UserSession, _user: User) -> None:
            if refuses_live_session:
                raise AppError(
                    code="AMBIGUOUS_CREDENTIALS",
                    message="Sign out before starting Admin login.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            is_valid, err_code = verify_session_csrf_token(
                token=clean_csrf,
                session_token_hash=sess.token_hash,
                secret_key=signing_key,
                expire_seconds=settings.csrf_token_expire_seconds,
            )
            if not is_valid:
                raise AppError(
                    code=err_code,
                    message="Invalid or expired CSRF token.",
                    status_code=status.HTTP_403_FORBIDDEN,
                )

        try:
            async with verified_transaction(session_factory, role="system") as db_session:
                user_session, user = await auth_service.validate_session(
                    session=db_session,
                    raw_token=stripped_cookie,
                    settings=settings,
                    session_factory=session_factory,
                    transport="web",
                    pre_activity_check=_check_session_csrf,
                    update_activity=not is_pre_auth and not admin_write,
                )
        except AppError as exc:
            if ignores_dead_cookie and exc.code in STALE_SESSION_ERROR_CODES:
                # No Set-Cookie here: a late response must not delete a newer session cookie.
                _verify_anonymous_request(request, settings, signing_key, clean_csrf)
                request.state.session_cookie_is_dead = True
                return
            raise

        if not is_pre_auth:
            request.state.user_session = user_session
            request.state.user = user
            request.state.auth_transport = "web"
        return

    # Anonymous Web writes (e.g. signup, web login without session cookie)
    _verify_anonymous_request(request, settings, signing_key, clean_csrf)
