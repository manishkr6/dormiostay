"""One-time CLI to bootstrap the initial DormioStay Administrator account (T-13).

Reads INITIAL_ADMIN_EMAIL from the environment and prompts interactively for the
administrator password (never accepts or falls back to a default password).
"""

from __future__ import annotations

import asyncio
import getpass
import os
import sys
import warnings
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.security import hash_password, validate_password_strength
from app.db.models import AuditLog, User
from app.db.repositories import admin_mfa_repo
from app.db.session import async_url, create_engine, transaction
from app.schemas.auth import EMAIL_PATTERN


@asynccontextmanager
async def bootstrap_transaction() -> AsyncIterator[AsyncSession]:
    url = async_url(os.environ.get("ADMIN_BOOTSTRAP_DATABASE_URL", ""))
    if url.username != "dormiostay_bootstrap" or (
        url.host not in {"localhost", "127.0.0.1", "::1"} and url.query.get("ssl") != "verify-full"
    ):
        raise ValueError("A dedicated bootstrap connection with verified transport is required.")
    engine = create_engine(url.render_as_string(hide_password=False))
    try:
        async with transaction(async_sessionmaker(engine), role="system") as session:
            safe = await session.scalar(
                text("""
                SELECT current_user = 'dormiostay_bootstrap' AND session_user = current_user
                    AND current_database() = :database AND NOT (rolsuper OR rolbypassrls
                    OR rolcreatedb OR rolcreaterole OR rolreplication)
                    AND NOT has_schema_privilege(current_user, 'public', 'CREATE')
                    AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid)
                    AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relowner=r.oid)
                FROM pg_roles r WHERE rolname=current_user
            """),
                {"database": url.database},
            )
            if safe is not True:
                raise RuntimeError("Unsafe bootstrap database identity.")
            yield session
    finally:
        await engine.dispose()


async def bootstrap_admin(email: str, password: str) -> None:
    """Create the initial active, verified administrator account inside system_transaction."""
    clean_email = email.strip().lower()
    if not clean_email or not EMAIL_PATTERN.match(clean_email):
        raise ValueError("INITIAL_ADMIN_EMAIL must be a valid email address.")

    valid, err_msg = validate_password_strength(password)
    if not valid:
        raise ValueError(err_msg or "Password does not meet security requirements.")

    async with bootstrap_transaction() as session:
        await admin_mfa_repo.reserve_initial_admin(session, clean_email)

        now = datetime.now(UTC)
        admin_user = User(
            email=clean_email,
            password_hash=hash_password(password),
            role="admin",
            status="active",
            email_verified_at=now,
        )
        session.add(admin_user)
        await session.flush()
        await admin_mfa_repo.append_audit(
            session,
            AuditLog(
                actor_id=admin_user.id,
                action="admin_bootstrap_created",
                target_type="user",
                target_id=admin_user.id,
            ),
        )


def main() -> int:
    email = os.environ.get("INITIAL_ADMIN_EMAIL", "").strip()
    if not email:
        print("INITIAL_ADMIN_EMAIL environment variable is required.", file=sys.stderr)
        return 1

    if not sys.stdin.isatty():
        print("An interactive terminal is required.", file=sys.stderr)
        return 1

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            password = getpass.getpass("Enter initial admin password: ")
            confirm = getpass.getpass("Confirm initial admin password: ")
    except (EOFError, getpass.GetPassWarning):
        print("A terminal supporting hidden password entry is required.", file=sys.stderr)
        return 1
    if password != confirm:
        print("Passwords do not match.", file=sys.stderr)
        return 1

    try:
        asyncio.run(bootstrap_admin(email, password))
    except SQLAlchemyError:
        print("Admin bootstrap transaction failed.", file=sys.stderr)
        return 1
    except (ValueError, RuntimeError) as exc:
        print(f"Admin bootstrap failed: {exc}", file=sys.stderr)
        return 1

    print("Initial administrator account created. Complete TOTP MFA enrollment on first login.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
