"""Mandatory real PostgreSQL integration tests for T-10 email verification and resend."""

from __future__ import annotations

import asyncio
import os
import re
from collections.abc import Awaitable, Callable, Coroutine
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.api.deps import require_verified_user
from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.rate_limit import reset_rate_limit_state
from app.core.security import generate_session_token, hash_action_token, hash_session_token
from app.db.models import User, UserSession
from app.db.session import (
    create_engine,
    get_session_factory,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.auth import SignupRequest
from app.services import auth_service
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


def _t10_settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin="https://web.example.test",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_protection_enabled=True,
        csrf_secret_key="pg-t10-csrf-secret-key-at-least-32-bytes",
        rate_limit_enabled=False,
        redis_url=None,
    )


async def _setup_pg(
    db_url: str, db_name: str
) -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    engine = create_engine(db_url)
    async with engine.connect() as conn:
        await verify_test_connection(conn, db_name)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        assert await session.scalar(text("SELECT current_user")) == "dormiostay_app"
        await verify_runtime_role(session)
    return engine, factory


def _extract_token_from_html(html_content: str) -> str:
    match = re.search(r"https://[^\"'\s<>]+/verify-email#token=([^\"'\s<>]+)", html_content)
    assert match is not None, "Verification action link missing from queued email HTML."
    query = parse_qs(urlsplit(match.group(0)).fragment)
    tokens = query.get("token")
    assert tokens and len(tokens) == 1
    return tokens[0]


async def test_pg_t10_01_schema_and_least_privilege_grants() -> None:
    """Verify email_verification_tokens schema, constraints, indexes, and dormiostay_app grants."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    try:
        async with factory() as s:
            cols = (
                (
                    await s.execute(
                        text(
                            "SELECT column_name FROM information_schema.columns "
                            "WHERE table_name = 'email_verification_tokens'"
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert {
                "id",
                "user_id",
                "token_hash",
                "expires_at",
                "used_at",
                "created_at",
                "updated_at",
            }.issubset(set(cols))

            constraints = (
                (
                    await s.execute(
                        text(
                            "SELECT conname FROM pg_constraint "
                            "WHERE conrelid = 'email_verification_tokens'::regclass"
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert "ck_email_verification_tokens_token_hash" in constraints
            assert "uq_email_verification_tokens_token_hash" in constraints
            assert "fk_email_verification_tokens_user_id_users" in constraints

            indexes = (
                (
                    await s.execute(
                        text(
                            "SELECT indexname FROM pg_indexes "
                            "WHERE tablename = 'email_verification_tokens'"
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert "ix_email_verification_tokens_expires_at" in indexes
            assert "ix_email_verification_tokens_user_id" in indexes

            # Verify least-privilege grants: SELECT/INSERT/UPDATE granted, DELETE denied.
            privs = (
                (
                    await s.execute(
                        text(
                            "SELECT privilege_type FROM information_schema.role_table_grants "
                            "WHERE grantee = 'dormiostay_app' "
                            "AND table_name = 'email_verification_tokens'"
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert {"SELECT", "INSERT", "UPDATE"}.issubset(set(privs))
            assert "DELETE" not in set(privs)

            with pytest.raises(DBAPIError) as denied:
                await s.execute(text("DELETE FROM email_verification_tokens WHERE false"))
            assert getattr(denied.value.orig, "sqlstate", None) == "42501"
            await s.rollback()
    finally:
        await engine.dispose()


def _signup_payload(email: str) -> SignupRequest:
    return SignupRequest(
        email=email,
        password="StrongPassword123!",
        role="tenant",
        full_name="PG User",
        **ACCEPTED_POLICIES,
    )


def _app(
    settings: Settings, engine: AsyncEngine, factory: async_sessionmaker[AsyncSession]
) -> FastAPI:
    app = create_app(settings)
    app.state.database_engine = engine
    app.dependency_overrides[get_session_factory] = lambda: factory
    app.dependency_overrides[get_settings] = lambda: settings
    return app


async def _compete(
    factory: async_sessionmaker[AsyncSession],
    first: Callable[[AsyncSession], Awaitable[object]],
    second: Callable[[], Coroutine[Any, Any, httpx.Response]],
) -> httpx.Response:
    """Commit the first operation only after PostgreSQL confirms the contender is blocked."""
    contender: asyncio.Task[httpx.Response] | None = None
    try:
        async with asyncio.timeout(10):
            async with verified_transaction(factory) as held:
                await first(held)
                await held.flush()
                holder = await held.scalar(text("SELECT pg_backend_pid()"))
                contender = asyncio.create_task(second())
                async with factory() as observer:
                    while not await observer.scalar(
                        text(
                            "SELECT EXISTS (SELECT FROM pg_locks WHERE NOT granted "
                            "AND :holder = ANY(pg_blocking_pids(pid)))"
                        ),
                        {"holder": holder},
                    ):
                        if contender.done():
                            response = contender.result()
                            pytest.fail(
                                f"Contender completed without waiting (HTTP {response.status_code})"
                            )
                        await asyncio.sleep(0.01)
            return await contender
    finally:
        if contender is not None and not contender.done():
            contender.cancel()
            await asyncio.wait_for(asyncio.gather(contender, return_exceptions=True), timeout=5)


async def _signup_counts(s: AsyncSession, uid: UUID, email: str) -> tuple[int, ...]:
    result = await s.execute(
        text("""
        SELECT (SELECT count(*) FROM users WHERE id=:uid),
               (SELECT count(*) FROM user_profiles WHERE user_id=:uid),
               (SELECT count(*) FROM email_verification_tokens WHERE user_id=:uid),
               (SELECT count(*) FROM email_outbox WHERE recipient=:email),
               (SELECT count(*) FROM user_sessions WHERE user_id=:uid)
    """),
        {"uid": uid, "email": email},
    )
    return tuple(result.one())


async def test_pg_t10_02_signup_token_persistence_verify_and_concurrent_race() -> None:
    """Prove signup/verification rollback, exact lifetime, and single-use under contention."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    settings = _t10_settings(db_url)
    email = f"pg-t10-race-{uuid4().hex}@example.com"
    app = _app(settings, engine, factory)
    try:
        # Force a database error after the user, profile, token and outbox INSERTs reached PG.
        with pytest.raises(DBAPIError) as abort:
            async with verified_transaction(factory) as s:
                user = await auth_service.signup(s, _signup_payload(email), settings)
                await s.flush()
                assert await _signup_counts(s, user.id, email) == (1, 1, 1, 1, 0)
                await s.execute(text("SELECT 1/0"))
        assert getattr(abort.value.orig, "sqlstate", None) == "22012"
        async with factory() as observer:
            assert await _signup_counts(observer, user.id, email) == (0, 0, 0, 0, 0)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="https://testserver",
            headers={"X-Client-Type": "native"},
        ) as client:
            before_signup = datetime.now(UTC)
            created = await client.post(
                "/api/v1/auth/signup", json=_signup_payload(email).model_dump()
            )
            after_signup = datetime.now(UTC)
            assert created.status_code == 201
            assert created.json()["email_verified"] is False
            assert "set-cookie" not in created.headers
            uid = UUID(created.json()["id"])
            async with factory() as obs:
                assert await _signup_counts(obs, uid, email) == (1, 1, 1, 1, 0)
                row = (
                    await obs.execute(
                        text("""
                    SELECT t.token_hash, t.expires_at, t.used_at, u.email_verified_at,
                           o.html_content, o.status, o.metadata
                      FROM users u JOIN email_verification_tokens t ON t.user_id=u.id
                      JOIN email_outbox o ON o.recipient=u.email WHERE u.id=:uid
                """),
                        {"uid": uid},
                    )
                ).one()
            assert row.used_at is None and row.email_verified_at is None
            assert row.status == "queued" and row.metadata["action"] == "email_verification"
            assert before_signup <= row.expires_at - timedelta(hours=24) <= after_signup
            raw = _extract_token_from_html(row.html_content)
            assert hash_action_token(raw) == row.token_hash

            # Abort after both verification writes and inspect an independent transaction.
            with pytest.raises(DBAPIError) as abort_verify:
                async with verified_transaction(factory) as s:
                    await auth_service.verify_email(s, raw)
                    await s.flush()
                    assert await s.scalar(
                        text(
                            "SELECT used_at IS NOT NULL "
                            "FROM email_verification_tokens WHERE user_id=:uid"
                        ),
                        {"uid": uid},
                    )
                    assert await s.scalar(
                        text("SELECT email_verified_at IS NOT NULL FROM users WHERE id=:uid"),
                        {"uid": uid},
                    )
                    await s.execute(text("SELECT 1/0"))
            assert getattr(abort_verify.value.orig, "sqlstate", None) == "22012"
            async with factory() as obs:
                assert await obs.scalar(
                    text(
                        "SELECT used_at IS NULL FROM email_verification_tokens WHERE user_id=:uid"
                    ),
                    {"uid": uid},
                )
                assert await obs.scalar(
                    text("SELECT email_verified_at IS NULL FROM users WHERE id=:uid"), {"uid": uid}
                )

            loser = await _compete(
                factory,
                lambda s: auth_service.verify_email(s, raw),
                lambda: client.post("/api/v1/auth/verify-email", json={"token": raw}),
            )
            assert loser.status_code == 400
            assert loser.json()["error"]["code"] == "TOKEN_ALREADY_USED"
            async with factory() as obs:
                assert (
                    await obs.scalar(
                        text("""
                    SELECT count(*) FROM users u JOIN email_verification_tokens t ON t.user_id=u.id
                    WHERE u.id=:uid AND t.used_at=u.email_verified_at
                """),
                        {"uid": uid},
                    )
                    == 1
                )
    finally:
        await engine.dispose()


async def _delivery_state(
    factory: async_sessionmaker[AsyncSession], uid: UUID
) -> tuple[int, list[str]]:
    """Match every outbox link to its persisted token and return only active links."""
    async with factory() as obs:
        rows = (
            await obs.execute(
                text("""
            SELECT token_hash, used_at FROM email_verification_tokens WHERE user_id=:uid
        """),
                {"uid": uid},
            )
        ).all()
        hashes = {row.token_hash: row.used_at for row in rows}
        payloads = (
            await obs.scalars(
                text("""
            SELECT html_content FROM email_outbox
            WHERE recipient=(SELECT email FROM users WHERE id=:uid)
        """),
                {"uid": uid},
            )
        ).all()
    links = [_extract_token_from_html(payload) for payload in payloads]
    assert len(hashes) == len(links) == len(rows)
    assert {hash_action_token(link) for link in links} == set(hashes)
    return len(links), [link for link in links if hashes[hash_action_token(link)] is None]


async def test_pg_t10_03_resend_supersession_and_verified_guard() -> None:
    """Exercise competing resends, both verify/resend orders, rate rejection and the guard."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    await reset_rate_limit_state()
    settings = _t10_settings(db_url)
    email = f"pg-t10-resend-{uuid4().hex}@example.com"
    app = _app(settings, engine, factory)

    @app.post("/api/v1/test/pg-restricted")
    async def pg_restricted(
        _: tuple[UserSession, User] = Depends(require_verified_user),
    ) -> dict[str, str]:
        return {"status": "ok"}

    try:
        async with verified_transaction(factory) as s:
            user = await auth_service.signup(s, _signup_payload(email), settings)
            raw_sess = generate_session_token()
            sess_hash = hash_session_token(raw_sess)
            now = datetime.now(UTC)
            s.add(
                UserSession(
                    user_id=user.id,
                    token_hash=sess_hash,
                    last_activity_at=now,
                    expires_at=now + timedelta(minutes=30),
                    absolute_expires_at=now + timedelta(days=14),
                )
            )
        native = {"X-Client-Type": "native"}
        bearer = {"Authorization": f"Bearer {raw_sess}"}
        resend = "/api/v1/auth/resend-verification"
        verify = "/api/v1/auth/verify-email"
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="https://testserver",
        ) as client:
            blocked = await client.post("/api/v1/test/pg-restricted", headers=bearer)
            assert blocked.status_code == 403
            assert blocked.json()["error"]["code"] == "EMAIL_NOT_VERIFIED"

            # Check protected writes and session activity on a rate-limited Web POST.
            settings.rate_limit_enabled = True
            web = {
                "Origin": "https://web.example.test",
                "Cookie": f"{settings.session_cookie_name}={raw_sess}",
                "X-CSRF-Token": generate_session_csrf_token(
                    sess_hash, get_csrf_signing_key(settings)
                ),
            }
            for address in (email, email.upper()):
                response = await client.post(resend, json={"email": address}, headers=web)
                assert response.status_code == 200
            initial_count, (initial,) = await _delivery_state(factory, user.id)
            assert initial_count == 3
            activity = text(
                "SELECT last_activity_at, expires_at, revoked_at FROM user_sessions "
                "WHERE token_hash=:h"
            )
            async with factory() as obs:
                baseline = (await obs.execute(activity, {"h": sess_hash})).one()
            limited = await client.post(resend, json={"email": f"  {email}  "}, headers=web)
            assert limited.status_code == 429
            assert 1 <= int(limited.headers["Retry-After"]) <= 3600
            assert await _delivery_state(factory, user.id) == (initial_count, [initial])
            async with factory() as obs:
                assert (await obs.execute(activity, {"h": sess_hash})).one() == baseline
            settings.rate_limit_enabled = False

            async def resend_first(s: AsyncSession) -> None:
                await auth_service.resend_verification(s, email, settings)

            def resend_second() -> Coroutine[Any, Any, httpx.Response]:
                return client.post(resend, json={"email": email}, headers=native)

            second = await _compete(factory, resend_first, resend_second)
            assert second.status_code == 200
            count, (current,) = await _delivery_state(factory, user.id)
            assert count == initial_count + 2 and current != initial

            stale = await _compete(
                factory,
                resend_first,
                lambda: client.post(verify, json={"token": current}, headers=native),
            )
            assert stale.status_code == 400
            assert stale.json()["error"]["code"] == "TOKEN_ALREADY_USED"
            count, (latest,) = await _delivery_state(factory, user.id)
            assert count == initial_count + 3 and latest != current
            async with factory() as obs:
                assert await obs.scalar(
                    text("SELECT email_verified_at IS NULL FROM users WHERE id=:uid"),
                    {"uid": user.id},
                )

            verified = await _compete(
                factory, lambda s: auth_service.verify_email(s, latest), resend_second
            )
            assert verified.status_code == 200
            assert verified.json() == second.json()
            assert await _delivery_state(factory, user.id) == (count, [])
            missing = await client.post(resend, json={"email": f"absent-{email}"}, headers=native)
            assert missing.status_code == 200 and missing.json() == second.json()
            permitted = await client.post("/api/v1/test/pg-restricted", headers=bearer)
            assert permitted.status_code == 200 and permitted.json() == {"status": "ok"}
    finally:
        await reset_rate_limit_state()
        await engine.dispose()
