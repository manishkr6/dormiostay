"""Real PostgreSQL integration tests for T-07 CSRF & Origin Protection boundaries.

Verifies against real PostgreSQL with the restricted runtime role:
1. Rejected CSRF writes on active Web sessions do not update last_activity_at or expires_at.
2. Expired session cookies still commit durable expiry revocation even when CSRF is invalid.
3. Valid session-bound CSRF writes update/revoke cleanly in PostgreSQL.
"""

import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.security import generate_session_token, hash_password, hash_session_token
from app.db.session import create_engine, get_session_factory, verified_transaction
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app

pytestmark = pytest.mark.anyio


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
        csrf_secret_key="test-csrf-secret-key-for-pg-tests-only-32chars",
        session_cookie_name="dormiostay_session",
        session_idle_timeout_minutes=30,
        session_absolute_timeout_days=14,
        admin_session_idle_timeout_minutes=15,
        admin_session_absolute_timeout_hours=8,
    )


async def _make_factory() -> tuple[AsyncEngine, async_sessionmaker[AsyncSession], Settings]:
    db_url, db_name = _postgres_env_or_skip()
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.connect() as conn:
        await verify_test_connection(conn, db_name)
    return engine, factory, _test_settings(db_url)


async def test_pg_t07_rejected_csrf_preserves_activity_and_expired_revokes() -> None:
    """Prove rejected CSRF does not slide activity while expired sessions still revoke durably."""
    engine, factory, settings = await _make_factory()
    email = f"t07_pg_{uuid4().hex[:10]}@example.com"
    uid = uuid4()
    active_sid = uuid4()
    expired_sid = uuid4()
    active_raw = generate_session_token()
    expired_raw = generate_session_token()
    active_hash = hash_session_token(active_raw)
    expired_hash = hash_session_token(expired_raw)
    base_time = datetime.now(UTC) - timedelta(minutes=5)
    idle_exp = base_time + timedelta(minutes=30)
    abs_exp = base_time + timedelta(days=14)
    expired_idle = datetime.now(UTC) - timedelta(minutes=2)

    try:
        async with verified_transaction(factory) as s:
            await s.execute(
                text(
                    "INSERT INTO users (id, email, password_hash, role, status) "
                    "VALUES (:id, :email, :pw, 'tenant', 'active')"
                ),
                {"id": uid, "email": email, "pw": hash_password("StrongPassword123!")},
            )
            await s.execute(
                text(
                    "INSERT INTO user_sessions "
                    "(id, user_id, token_hash, last_activity_at, expires_at, "
                    "absolute_expires_at) "
                    "VALUES (:id, :uid, :h, :act, :exp, :abs)"
                ),
                {
                    "id": active_sid,
                    "uid": uid,
                    "h": active_hash,
                    "act": base_time,
                    "exp": idle_exp,
                    "abs": abs_exp,
                },
            )
            await s.execute(
                text(
                    "INSERT INTO user_sessions "
                    "(id, user_id, token_hash, last_activity_at, expires_at, "
                    "absolute_expires_at) "
                    "VALUES (:id, :uid, :h, :act, :exp, :abs)"
                ),
                {
                    "id": expired_sid,
                    "uid": uid,
                    "h": expired_hash,
                    "act": base_time,
                    "exp": expired_idle,
                    "abs": abs_exp,
                },
            )

        app = create_app(settings)
        app.dependency_overrides[get_settings] = lambda: settings
        app.dependency_overrides[get_session_factory] = lambda: factory

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as client:
            # 1. Invalid CSRF on active session -> 403, activity/expiry/revoked_at unchanged
            r_bad = await client.post(
                "/api/v1/auth/logout",
                cookies={settings.session_cookie_name: active_raw},
                headers={"Origin": "http://localhost:5173", "X-CSRF-Token": "sess.1.bad.sig"},
            )
            assert r_bad.status_code == 403

            async with factory() as s:
                row = (
                    await s.execute(
                        text(
                            "SELECT last_activity_at, expires_at, revoked_at "
                            "FROM user_sessions WHERE id = :id"
                        ),
                        {"id": active_sid},
                    )
                ).one()
                assert row[0] == base_time
                assert row[1] == idle_exp
                assert row[2] is None

            # 2. Expired session with invalid CSRF still commits durable idle_expiry revocation
            r_exp = await client.post(
                "/api/v1/auth/logout",
                cookies={settings.session_cookie_name: expired_raw},
                headers={"Origin": "http://localhost:5173", "X-CSRF-Token": "sess.1.bad.sig"},
            )
            assert r_exp.status_code == 401
            async with factory() as s:
                exp_row = (
                    await s.execute(
                        text(
                            "SELECT revoked_at, revocation_reason FROM user_sessions WHERE id = :id"
                        ),
                        {"id": expired_sid},
                    )
                ).one()
                assert exp_row[0] is not None
                assert exp_row[1] == "idle_expiry"

            # 3. Valid session-bound CSRF succeeds and revokes active session
            valid_csrf = generate_session_csrf_token(active_hash, get_csrf_signing_key(settings))
            r_ok = await client.post(
                "/api/v1/auth/logout",
                cookies={settings.session_cookie_name: active_raw},
                headers={"Origin": "http://localhost:5173", "X-CSRF-Token": valid_csrf},
            )
            assert r_ok.status_code == 200
            async with factory() as s:
                ok_row = (
                    await s.execute(
                        text(
                            "SELECT revoked_at, revocation_reason FROM user_sessions WHERE id = :id"
                        ),
                        {"id": active_sid},
                    )
                ).one()
                assert ok_row[0] is not None
                assert ok_row[1] == "logout"
    finally:
        await engine.dispose()
