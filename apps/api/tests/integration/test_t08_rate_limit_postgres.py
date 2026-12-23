"""Real PostgreSQL integration tests for T-08 rate-limiting session-activity isolation."""

from __future__ import annotations

import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.rate_limit import clear_in_memory_rate_limits_sync
from app.core.security import generate_session_token, hash_password, hash_session_token
from app.db.session import create_engine, get_session_factory, verified_transaction
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from tests.support import ACCEPTED_POLICIES

# CI runs this suite before 0016_policy_acceptances.
pytestmark = [pytest.mark.anyio, pytest.mark.usefixtures("stub_policy_acceptance_write")]


def _postgres_env_or_skip() -> tuple[str, str]:
    enabled = os.environ.get("T06_POSTGRES_TEST") == "1"
    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not enabled:
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    if not raw_url or not db_name:
        pytest.fail("T06_POSTGRES_TEST=1 requires TEST_DATABASE_URL and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    return str(validated.render_as_string(hide_password=False)), db_name


def _test_settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_protection_enabled=True,
        rate_limit_enabled=True,
        redis_url=None,
        csrf_secret_key="pg-t08-csrf-secret-key-32-bytes-minimum!!",
        session_cookie_name="dormiostay_session",
    )


async def _setup_pg(
    db_url: str, db_name: str
) -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    engine = create_engine(db_url)
    async with engine.connect() as conn:
        await verify_test_connection(conn, db_name)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    return engine, factory


async def test_pg_t08_rate_limited_requests_preserve_session_activity_and_writes() -> None:
    """Rate-limited requests cannot extend idle expiry, rotate sessions, or create users."""
    db_url, db_name = _postgres_env_or_skip()
    clear_in_memory_rate_limits_sync()
    engine, factory = await _setup_pg(db_url, db_name)
    settings = _test_settings(db_url)
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session_factory] = lambda: factory

    user_id = str(uuid4())
    active_sid = str(uuid4())
    active_raw = generate_session_token()
    active_hash = hash_session_token(active_raw)
    email = f"pg-t08-{uuid4().hex[:8]}@example.com"
    blocked_signup_email = f"pg-t08-signup-{uuid4().hex[:8]}@example.com"
    base_time = datetime.now(UTC) - timedelta(minutes=10)
    idle_exp = datetime.now(UTC) + timedelta(minutes=20)
    abs_exp = datetime.now(UTC) + timedelta(days=14)

    try:
        async with verified_transaction(factory) as s:
            await s.execute(
                text(
                    "INSERT INTO users (id, email, password_hash, role, status) "
                    "VALUES (:id, :email, :ph, 'tenant', 'active')"
                ),
                {"id": user_id, "email": email, "ph": hash_password("StrongPassword123!")},
            )
            await s.execute(
                text(
                    "INSERT INTO user_sessions "
                    "(id, user_id, token_hash, last_activity_at, expires_at, "
                    "absolute_expires_at) "
                    "VALUES (:id, :uid, :th, :la, :ex, :ab)"
                ),
                {
                    "id": active_sid,
                    "uid": user_id,
                    "th": active_hash,
                    "la": base_time,
                    "ex": idle_exp,
                    "ab": abs_exp,
                },
            )

        valid_csrf = generate_session_csrf_token(active_hash, get_csrf_signing_key(settings))

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client:
            # Exhaust login email fallback quota (3 attempts) using wrong password
            for _ in range(3):
                r_pre = await client.post(
                    "/api/v1/auth/login",
                    json={"email": email, "password": "WrongPassword!", "client_type": "web"},
                    cookies={settings.session_cookie_name: active_raw},
                    headers={"Origin": "http://localhost:5173", "X-CSRF-Token": valid_csrf},
                )
                assert r_pre.status_code == 401

            async with factory() as s:
                before_row = (
                    await s.execute(
                        text(
                            "SELECT last_activity_at, expires_at, revoked_at "
                            "FROM user_sessions WHERE id = :id"
                        ),
                        {"id": active_sid},
                    )
                ).one()
                before_failed = (
                    await s.execute(
                        text("SELECT failed_login_count FROM users WHERE id = :id"),
                        {"id": user_id},
                    )
                ).scalar_one()
                assert before_failed == 3

            # 4th login attempt is rate-limited (429) with valid active session + valid CSRF:
            # must NOT update session activity, expiry, rotation, or failed_login_count
            r_limited_login = await client.post(
                "/api/v1/auth/login",
                json={"email": email, "password": "StrongPassword123!", "client_type": "web"},
                cookies={settings.session_cookie_name: active_raw},
                headers={"Origin": "http://localhost:5173", "X-CSRF-Token": valid_csrf},
            )
            assert r_limited_login.status_code == 429
            assert int(r_limited_login.headers["Retry-After"]) >= 1
            assert settings.session_cookie_name not in r_limited_login.cookies
            assert "set-cookie" not in {k.lower() for k in r_limited_login.headers}
            assert "token" not in r_limited_login.json()

            async with factory() as s:
                after_row = (
                    await s.execute(
                        text(
                            "SELECT last_activity_at, expires_at, revoked_at "
                            "FROM user_sessions WHERE id = :id"
                        ),
                        {"id": active_sid},
                    )
                ).one()
                after_failed = (
                    await s.execute(
                        text("SELECT failed_login_count FROM users WHERE id = :id"),
                        {"id": user_id},
                    )
                ).scalar_one()
                session_count = (
                    await s.execute(
                        text("SELECT COUNT(*) FROM user_sessions WHERE user_id = :uid"),
                        {"uid": user_id},
                    )
                ).scalar_one()

                assert after_row[0] == before_row[0]
                assert after_row[1] == before_row[1]
                assert after_row[2] is None
                assert after_failed == 3
                assert session_count == 1

            # Exhaust signup IP fallback quota (2 attempts), then 3rd attempt returns 429
            for idx in range(2):
                r_s = await client.post(
                    "/api/v1/auth/signup",
                    json={
                        "email": f"pg-t08-ok-{idx}-{uuid4().hex[:6]}@example.com",
                        "password": "StrongPassword123!",
                        "role": "tenant",
                        "full_name": "Allowed Signup",
                        **ACCEPTED_POLICIES,
                    },
                    cookies={settings.session_cookie_name: active_raw},
                    headers={"Origin": "http://localhost:5173", "X-CSRF-Token": valid_csrf},
                )
                assert r_s.status_code == 201

            r_limited_signup = await client.post(
                "/api/v1/auth/signup",
                json={
                    "email": blocked_signup_email,
                    "password": "StrongPassword123!",
                    "role": "tenant",
                    "full_name": "Blocked Signup",
                    **ACCEPTED_POLICIES,
                },
                cookies={settings.session_cookie_name: active_raw},
                headers={"Origin": "http://localhost:5173", "X-CSRF-Token": valid_csrf},
            )
            assert r_limited_signup.status_code == 429

            async with factory() as s:
                blocked_user = (
                    await s.execute(
                        text("SELECT id FROM users WHERE email = :email"),
                        {"email": blocked_signup_email},
                    )
                ).first()
                after_signup_row = (
                    await s.execute(
                        text(
                            "SELECT last_activity_at, expires_at FROM user_sessions WHERE id = :id"
                        ),
                        {"id": active_sid},
                    )
                ).one()
                assert blocked_user is None
                assert after_signup_row[0] == before_row[0]
                assert after_signup_row[1] == before_row[1]
    finally:
        clear_in_memory_rate_limits_sync()
        await engine.dispose()
