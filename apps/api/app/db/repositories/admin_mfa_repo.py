"""Repository for Admin MFA, recovery codes, and authentication challenges (T-13)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import func, insert, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AuditLog, User, UserSession
from app.db.models.admin_mfa import AdminMfa, AdminMfaChallenge, AdminRecoveryCode


async def append_audit(session: AsyncSession, event: AuditLog) -> None:
    # System may append but cannot read audit rows, including via RETURNING.
    await session.execute(
        insert(AuditLog)
        .inline()
        .values(
            actor_id=event.actor_id,
            action=event.action,
            target_type=event.target_type,
            target_id=event.target_id,
            ip=event.ip,
        )
    )


async def challenge_owner(session: AsyncSession, token_hash: str) -> UUID | None:
    return (
        await session.execute(
            select(AdminMfaChallenge.user_id).where(AdminMfaChallenge.token_hash == token_hash)
        )
    ).scalar_one_or_none()


async def lock_admin_web_session(
    session: AsyncSession, token_hash: str, *, idle_minutes: int | None = None
) -> User | None:
    # Account first, as in password reset and suspension. Sample expiry after both locks.
    owner = (
        select(UserSession.user_id).where(UserSession.token_hash == token_hash).scalar_subquery()
    )
    user = await session.scalar(
        select(User)
        .where(User.id == owner)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if (
        user is None
        or user.role != "admin"
        or user.status != "active"
        or user.email_verified_at is None
    ):
        return None
    row = await session.scalar(
        select(UserSession)
        .where(
            UserSession.token_hash == token_hash,
            UserSession.user_id == user.id,
            UserSession.mfa_verified_at.is_not(None),
            UserSession.revoked_at.is_(None),
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    now = datetime.now(UTC)
    if row is None or min(row.expires_at, row.absolute_expires_at) <= now:
        return None
    if idle_minutes is not None:
        row.last_activity_at = now
        row.expires_at = min(row.absolute_expires_at, now + timedelta(minutes=idle_minutes))
    return user


async def get_admin_mfa_by_user_id(
    session: AsyncSession,
    user_id: UUID,
    *,
    for_update: bool = False,
) -> AdminMfa | None:
    """Fetch the admin_mfa record for a user, optionally with FOR UPDATE row lock."""
    stmt = select(AdminMfa).where(AdminMfa.user_id == user_id)
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


async def stage_pending_totp_secret(
    session: AsyncSession,
    user_id: UUID,
    pending_encrypted_secret: str,
    token_hash: str,
) -> AdminMfa:
    """Create or update pending_encrypted_totp_secret without overwriting active secret."""
    existing = await get_admin_mfa_by_user_id(session, user_id, for_update=True)
    if existing is None:
        record = AdminMfa(
            user_id=user_id,
            encrypted_totp_secret=None,
            pending_token_hash=token_hash,
            pending_encrypted_totp_secret=pending_encrypted_secret,
            enabled_at=None,
            last_used_step=None,
        )
        session.add(record)
        await session.flush()
        return record
    existing.pending_token_hash = token_hash
    existing.pending_encrypted_totp_secret = pending_encrypted_secret
    await session.flush()
    return existing


async def activate_totp_secret(
    session: AsyncSession,
    record: AdminMfa,
    *,
    encrypted_totp_secret: str,
    enabled_at: datetime,
    last_used_step: int,
) -> AdminMfa:
    """Promote pending TOTP secret to active, clear pending, and record replay step."""
    record.encrypted_totp_secret = encrypted_totp_secret
    record.pending_encrypted_totp_secret = None
    record.pending_token_hash = None
    record.enabled_at = enabled_at
    record.last_used_step = last_used_step
    await session.flush()
    return record


async def update_last_used_step(
    session: AsyncSession,
    user_id: UUID,
    last_used_step: int,
) -> None:
    """Record the latest consumed TOTP time-step for replay prevention."""
    stmt = update(AdminMfa).where(AdminMfa.user_id == user_id).values(last_used_step=last_used_step)
    await session.execute(stmt)


async def create_challenge(
    session: AsyncSession,
    *,
    user_id: UUID,
    token_hash: str,
    purpose: str,
    expires_at: datetime,
) -> AdminMfaChallenge:
    """Persist a single-use pre-MFA challenge bound to user_id and purpose."""
    challenge = AdminMfaChallenge(
        user_id=user_id,
        token_hash=token_hash,
        purpose=purpose,
        expires_at=expires_at,
    )
    session.add(challenge)
    await session.flush()
    return challenge


async def get_challenge_by_token_hash_for_update(
    session: AsyncSession,
    token_hash: str,
) -> AdminMfaChallenge | None:
    """Lock and retrieve an admin MFA challenge by SHA-256 token hash."""
    stmt = (
        select(AdminMfaChallenge)
        .where(AdminMfaChallenge.token_hash == token_hash)
        .with_for_update()
    )
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


async def consume_challenge(
    session: AsyncSession,
    challenge_id: UUID,
    consumed_at: datetime,
) -> bool:
    """Atomically mark a challenge consumed iff not already consumed."""
    stmt = (
        update(AdminMfaChallenge)
        .where(
            AdminMfaChallenge.id == challenge_id,
            AdminMfaChallenge.consumed_at.is_(None),
        )
        .values(consumed_at=consumed_at)
        .returning(AdminMfaChallenge.id)
    )
    result = await session.execute(stmt)
    return result.scalar_one_or_none() is not None


async def invalidate_user_challenges(
    session: AsyncSession,
    user_id: UUID,
    consumed_at: datetime,
) -> None:
    """Invalidate all unconsumed MFA challenges for a user."""
    stmt = (
        update(AdminMfaChallenge)
        .where(
            AdminMfaChallenge.user_id == user_id,
            AdminMfaChallenge.consumed_at.is_(None),
        )
        .values(consumed_at=consumed_at)
    )
    await session.execute(stmt)


async def invalidate_unused_recovery_codes(
    session: AsyncSession,
    user_id: UUID,
    used_at: datetime,
) -> None:
    """Mark all remaining unused recovery codes for a user as used."""
    stmt = (
        update(AdminRecoveryCode)
        .where(
            AdminRecoveryCode.user_id == user_id,
            AdminRecoveryCode.used_at.is_(None),
        )
        .values(used_at=used_at)
    )
    await session.execute(stmt)


async def create_recovery_codes(
    session: AsyncSession,
    user_id: UUID,
    code_hashes: list[str],
) -> None:
    """Insert a fresh set of single-use hashed recovery codes."""
    for code_hash in code_hashes:
        session.add(AdminRecoveryCode(user_id=user_id, code_hash=code_hash))
    await session.flush()


async def consume_recovery_code(
    session: AsyncSession,
    user_id: UUID,
    code_hash: str,
    used_at: datetime,
) -> bool:
    """Atomically consume a single unused recovery code for user_id."""
    stmt = (
        select(AdminRecoveryCode)
        .where(
            AdminRecoveryCode.user_id == user_id,
            AdminRecoveryCode.code_hash == code_hash,
            AdminRecoveryCode.used_at.is_(None),
        )
        .with_for_update()
    )
    row = (await session.execute(stmt)).scalar_one_or_none()
    if row is None:
        return False

    upd = (
        update(AdminRecoveryCode)
        .where(
            AdminRecoveryCode.id == row.id,
            AdminRecoveryCode.used_at.is_(None),
        )
        .values(used_at=used_at)
        .returning(AdminRecoveryCode.id)
    )
    return (await session.execute(upd)).scalar_one_or_none() is not None


async def reserve_initial_admin(session: AsyncSession, email: str) -> None:
    # A transaction lock also serializes the empty-table case and different addresses.
    await session.execute(text("SELECT pg_advisory_xact_lock(145113, 13)"))
    existing = await session.scalar(
        select(User.id)
        .where(or_(User.role == "admin", func.lower(User.email) == email.lower()))
        .limit(1)
    )
    if existing is not None:
        raise RuntimeError("An administrator or account with that email already exists.")
