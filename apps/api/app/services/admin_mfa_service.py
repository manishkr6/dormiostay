"""Business logic for Web-only Admin login, TOTP MFA, and recovery codes (T-13)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import (
    RULE_ADMIN_MFA_CHALLENGE,
    enforce_rate_limit,
    evaluate_rate_limit,
    make_rate_limit_key,
)
from app.core.security import (
    generate_session_token,
    hash_session_token,
    verify_dummy_password,
    verify_password,
)
from app.core.totp import (
    build_totp_uri,
    decrypt_totp_secret,
    encrypt_totp_secret,
    generate_recovery_codes,
    generate_totp_secret,
    get_totp_aes_key,
    hash_recovery_code,
    verify_totp_code,
)
from app.db.models import AuditLog, User
from app.db.models.admin_mfa import AdminMfaChallenge
from app.db.repositories import admin_mfa_repo, session_repo, user_repo
from app.db.session import set_session_identity, verified_transaction
from app.services import auth_service


def _require_active_admin(user: User | None) -> User:
    if user is None:
        raise AppError(
            code="AUTHENTICATION_FAILED",
            message="Email or password is incorrect.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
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
    if user.role != "admin":
        raise AppError(
            code="FORBIDDEN_ROLE",
            message="Administrator privileges required.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    if user.email_verified_at is None:
        raise AppError(
            code="EMAIL_NOT_VERIFIED", message="Verified Admin email required.", status_code=403
        )
    return user


async def _lock_and_validate_challenge(
    session: AsyncSession,
    *,
    raw_challenge_token: str | None,
    expected_purpose: str | None,
    settings: Settings,
) -> tuple[AdminMfaChallenge, User, datetime]:
    if not raw_challenge_token or not raw_challenge_token.strip():
        raise AppError(
            code="MFA_CHALLENGE_REQUIRED",
            message="An active admin MFA challenge is required.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    token_hash = hash_session_token(raw_challenge_token.strip())
    owner = await admin_mfa_repo.challenge_owner(session, token_hash)
    if owner is not None and expected_purpose == "login":
        # Account scope survives password-authenticated challenge replacement.
        key = make_rate_limit_key("admin_mfa", "account", str(owner))
        enforce_rate_limit(await evaluate_rate_limit(key, RULE_ADMIN_MFA_CHALLENGE, settings))
    locked_user = await user_repo.get_user_by_id_for_update(session, owner) if owner else None
    challenge = await admin_mfa_repo.get_challenge_by_token_hash_for_update(session, token_hash)
    now = datetime.now(UTC)
    if challenge is None or challenge.consumed_at is not None:
        raise AppError(
            code="MFA_CHALLENGE_INVALID",
            message="Invalid or already consumed MFA challenge.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    if challenge.expires_at <= now:
        raise AppError(
            code="MFA_CHALLENGE_EXPIRED",
            message="Admin MFA challenge has expired. Please log in again.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    if expected_purpose is not None and challenge.purpose != expected_purpose:
        raise AppError(
            code="MFA_CHALLENGE_INVALID",
            message="MFA challenge cannot be used for this operation.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    user = _require_active_admin(locked_user)
    return challenge, user, now


async def require_live_admin_session(
    session: AsyncSession, raw_token: str, *, idle_minutes: int | None = None
) -> User:
    user = await admin_mfa_repo.lock_admin_web_session(
        session, hash_session_token(raw_token), idle_minutes=idle_minutes
    )
    if user is None:
        raise AppError(
            code="MFA_REQUIRED",
            message="Active MFA-verified Admin session required.",
            status_code=403,
        )
    return user


async def _issue_admin_mfa_session(
    session: AsyncSession,
    *,
    user: User,
    settings: Settings,
    now: datetime,
) -> tuple[str, datetime, datetime]:
    raw_token = generate_session_token()
    token_hash = hash_session_token(raw_token)
    idle_expires_at = now + timedelta(minutes=settings.admin_session_idle_timeout_minutes)
    abs_expires_at = now + timedelta(hours=settings.admin_session_absolute_timeout_hours)
    if idle_expires_at > abs_expires_at:
        idle_expires_at = abs_expires_at

    await session_repo.create_session(
        session=session,
        user_id=user.id,
        token_hash=token_hash,
        expires_at=idle_expires_at,
        absolute_expires_at=abs_expires_at,
        created_at=now,
        mfa_verified_at=now,
    )
    await user_repo.update_login_success(session, user.id, now)
    return raw_token, idle_expires_at, abs_expires_at


async def admin_login(
    session: AsyncSession,
    *,
    email: str,
    password: str,
    settings: Settings,
    session_factory: async_sessionmaker[AsyncSession],
) -> tuple[User, bool, str, datetime]:
    """Verify Web Admin primary credentials and issue a short-lived pre-MFA challenge."""
    get_totp_aes_key(settings)
    await set_session_identity(session, role="system")
    user = await user_repo.get_user_by_email_ci(session, email)
    if user is None:
        verify_dummy_password()
        raise AppError(
            code="AUTHENTICATION_FAILED",
            message="Email or password is incorrect.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    now = datetime.now(UTC)
    if user.locked_until is not None and user.locked_until > now:
        raise AppError(
            code="ACCOUNT_LOCKED",
            message="Account is temporarily locked due to too many failed login attempts.",
            status_code=status.HTTP_423_LOCKED,
        )

    verified_hash = user.password_hash
    if not verify_password(password, verified_hash):
        async with verified_transaction(session_factory, role="system") as sec_session:
            await user_repo.update_login_failure(sec_session, user.id)
        raise AppError(
            code="AUTHENTICATION_FAILED",
            message="Email or password is incorrect.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    locked_user = await user_repo.get_user_by_id_for_update(session, user.id)
    if locked_user is None or locked_user.password_hash != verified_hash:
        raise AppError(
            code="AUTHENTICATION_FAILED",
            message="Email or password is incorrect.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    user = _require_active_admin(locked_user)

    mfa_record = await admin_mfa_repo.get_admin_mfa_by_user_id(session, user.id, for_update=True)
    now = datetime.now(UTC)
    if user.locked_until and user.locked_until > now:
        raise AppError(
            code="ACCOUNT_LOCKED", message="Account is temporarily locked.", status_code=423
        )
    mfa_enrolled = bool(mfa_record is not None and mfa_record.enabled_at is not None)

    await admin_mfa_repo.invalidate_user_challenges(session, user.id, now)
    raw_challenge = generate_session_token()
    expires_at = now + timedelta(seconds=settings.admin_mfa_challenge_ttl_seconds)
    await admin_mfa_repo.create_challenge(
        session,
        user_id=user.id,
        token_hash=hash_session_token(raw_challenge),
        purpose="login" if mfa_enrolled else "enroll",
        expires_at=expires_at,
    )
    return user, mfa_enrolled, raw_challenge, expires_at


async def setup_totp(
    session: AsyncSession,
    *,
    settings: Settings,
    raw_challenge_token: str | None = None,
    session_token: str | None = None,
    current_password: str | None = None,
    client_ip: str | None = None,
) -> tuple[str, str]:
    """Generate and stage an encrypted pending TOTP secret for enrollment or rotation."""
    get_totp_aes_key(settings)
    await set_session_identity(session, role="system")
    if session_token is not None:
        user = await require_live_admin_session(session, session_token)
        if not current_password or not verify_password(current_password, user.password_hash):
            raise AppError(
                code="REAUTHENTICATION_FAILED",
                message="Current password is required and must be valid.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
    else:
        _, user, _ = await _lock_and_validate_challenge(
            session,
            raw_challenge_token=raw_challenge_token,
            expected_purpose="enroll",
            settings=settings,
        )
        existing = await admin_mfa_repo.get_admin_mfa_by_user_id(session, user.id, for_update=True)
        if existing is not None and existing.enabled_at is not None:
            raise AppError(
                code="MFA_ALREADY_ENABLED",
                message="Admin MFA is already enabled.",
                status_code=status.HTTP_409_CONFLICT,
            )

    secret_b32 = generate_totp_secret()
    pending_encrypted = encrypt_totp_secret(secret_b32, user.id, settings)
    token_hash = hash_session_token(session_token or raw_challenge_token or "")
    await admin_mfa_repo.stage_pending_totp_secret(session, user.id, pending_encrypted, token_hash)
    await admin_mfa_repo.append_audit(
        session,
        AuditLog(
            actor_id=user.id,
            action="admin_mfa_setup_initiated",
            target_type="user",
            target_id=user.id,
            ip=client_ip,
        ),
    )
    return build_totp_uri(secret_b32, user.email), secret_b32


async def enable_totp(
    session: AsyncSession,
    *,
    code: str,
    settings: Settings,
    raw_challenge_token: str | None = None,
    session_token: str | None = None,
    client_ip: str | None = None,
) -> tuple[User, str, datetime, datetime, list[str]]:
    """Verify pending TOTP code, enable/rotate MFA, generate 10 recovery codes, issue session."""
    get_totp_aes_key(settings)
    await set_session_identity(session, role="system")
    challenge: AdminMfaChallenge | None = None

    if session_token is not None:
        user = await require_live_admin_session(session, session_token)
        now = datetime.now(UTC)
    else:
        challenge, user, now = await _lock_and_validate_challenge(
            session,
            raw_challenge_token=raw_challenge_token,
            expected_purpose="enroll",
            settings=settings,
        )

    mfa_record = await admin_mfa_repo.get_admin_mfa_by_user_id(session, user.id, for_update=True)
    if challenge is not None and mfa_record is not None and mfa_record.enabled_at is not None:
        raise AppError(
            code="MFA_ALREADY_ENABLED", message="Admin MFA is already enabled.", status_code=409
        )
    if (
        mfa_record is None
        or not mfa_record.pending_encrypted_totp_secret
        or mfa_record.pending_token_hash
        != hash_session_token(session_token or raw_challenge_token or "")
    ):
        raise AppError(
            code="MFA_SETUP_REQUIRED",
            message="Initiate TOTP setup before enabling MFA.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    secret_b32 = decrypt_totp_secret(mfa_record.pending_encrypted_totp_secret, user.id, settings)
    matched_step = verify_totp_code(secret_b32, code, now=now, last_used_step=None, window=1)
    if matched_step is None:
        raise AppError(
            code="INVALID_MFA_CODE",
            message="Invalid authenticator verification code.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    was_already_enabled = mfa_record.enabled_at is not None
    await admin_mfa_repo.activate_totp_secret(
        session,
        mfa_record,
        encrypted_totp_secret=mfa_record.pending_encrypted_totp_secret,
        enabled_at=now,
        last_used_step=matched_step,
    )

    if challenge is not None:
        consumed = await admin_mfa_repo.consume_challenge(session, challenge.id, now)
        if not consumed:
            raise AppError(
                code="MFA_CHALLENGE_INVALID",
                message="MFA challenge has already been consumed.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

    await admin_mfa_repo.invalidate_unused_recovery_codes(session, user.id, now)
    plaintext_codes = generate_recovery_codes()
    await admin_mfa_repo.create_recovery_codes(
        session,
        user.id,
        [hash_recovery_code(c) for c in plaintext_codes],
    )

    await auth_service.revoke_all_sessions(session, user.id, "mfa_credentials_changed")
    raw_token, idle_exp, abs_exp = await _issue_admin_mfa_session(
        session, user=user, settings=settings, now=now
    )
    await admin_mfa_repo.append_audit(
        session,
        AuditLog(
            actor_id=user.id,
            action="admin_mfa_rotated" if was_already_enabled else "admin_mfa_enabled",
            target_type="user",
            target_id=user.id,
            ip=client_ip,
        ),
    )
    return user, raw_token, idle_exp, abs_exp, plaintext_codes


async def verify_mfa_challenge(
    session: AsyncSession,
    *,
    raw_challenge_token: str | None,
    code: str,
    settings: Settings,
    client_ip: str | None = None,
) -> tuple[User, str, datetime, datetime]:
    """Verify TOTP or single-use recovery code and issue an MFA-verified Web Admin session."""
    get_totp_aes_key(settings)
    await set_session_identity(session, role="system")

    challenge, user, now = await _lock_and_validate_challenge(
        session,
        raw_challenge_token=raw_challenge_token,
        expected_purpose="login",
        settings=settings,
    )
    mfa_record = await admin_mfa_repo.get_admin_mfa_by_user_id(session, user.id, for_update=True)
    if mfa_record is None or mfa_record.enabled_at is None or not mfa_record.encrypted_totp_secret:
        raise AppError(
            code="MFA_NOT_ENROLLED",
            message="Admin MFA enrollment is required.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    cleaned = code.strip()
    audit_action = "admin_mfa_verified"
    if len(cleaned) == 6 and cleaned.isdigit():
        secret_b32 = decrypt_totp_secret(mfa_record.encrypted_totp_secret, user.id, settings)
        matched_step = verify_totp_code(
            secret_b32,
            cleaned,
            now=now,
            last_used_step=mfa_record.last_used_step,
            window=1,
        )
        if matched_step is None:
            raise AppError(
                code="INVALID_MFA_CODE",
                message="Invalid or already used authenticator verification code.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        await admin_mfa_repo.update_last_used_step(session, user.id, matched_step)
    else:
        code_hash = hash_recovery_code(cleaned)
        consumed_recovery = await admin_mfa_repo.consume_recovery_code(
            session, user.id, code_hash, now
        )
        if not consumed_recovery:
            raise AppError(
                code="INVALID_MFA_CODE",
                message="Invalid or already used recovery code.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        audit_action = "admin_recovery_code_used"

    consumed_challenge = await admin_mfa_repo.consume_challenge(session, challenge.id, now)
    if not consumed_challenge:
        raise AppError(
            code="MFA_CHALLENGE_INVALID",
            message="MFA challenge has already been consumed.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    raw_token, idle_exp, abs_exp = await _issue_admin_mfa_session(
        session, user=user, settings=settings, now=now
    )
    await admin_mfa_repo.append_audit(
        session,
        AuditLog(
            actor_id=user.id,
            action=audit_action,
            target_type="user",
            target_id=user.id,
            ip=client_ip,
        ),
    )
    return user, raw_token, idle_exp, abs_exp


async def regenerate_recovery_codes(
    session: AsyncSession,
    *,
    session_token: str,
    current_password: str,
    settings: Settings,
    client_ip: str | None = None,
) -> tuple[User, str, datetime, datetime, list[str]]:
    """Reauthenticate active Admin, replace recovery codes, and rotate session."""
    get_totp_aes_key(settings)
    await set_session_identity(session, role="system")
    user = await require_live_admin_session(session, session_token)
    now = datetime.now(UTC)
    if not verify_password(current_password, user.password_hash):
        raise AppError(
            code="REAUTHENTICATION_FAILED",
            message="Current password is incorrect.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    mfa_record = await admin_mfa_repo.get_admin_mfa_by_user_id(session, user.id, for_update=True)
    if mfa_record is None or mfa_record.enabled_at is None:
        raise AppError(
            code="MFA_NOT_ENROLLED",
            message="Admin MFA must be enabled before regenerating recovery codes.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    await admin_mfa_repo.invalidate_unused_recovery_codes(session, user.id, now)
    plaintext_codes = generate_recovery_codes()
    await admin_mfa_repo.create_recovery_codes(
        session,
        user.id,
        [hash_recovery_code(c) for c in plaintext_codes],
    )

    await auth_service.revoke_all_sessions(session, user.id, "mfa_recovery_regenerated")
    raw_token, idle_exp, abs_exp = await _issue_admin_mfa_session(
        session, user=user, settings=settings, now=now
    )
    await admin_mfa_repo.append_audit(
        session,
        AuditLog(
            actor_id=user.id,
            action="admin_recovery_codes_regenerated",
            target_type="user",
            target_id=user.id,
            ip=client_ip,
        ),
    )
    return user, raw_token, idle_exp, abs_exp, plaintext_codes
