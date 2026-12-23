"""Mandatory real PostgreSQL integration tests for T-11 password reset & session revocation."""

from __future__ import annotations

import asyncio
import os
import re
from collections.abc import Awaitable, Callable, Coroutine
from datetime import UTC, datetime, timedelta
from statistics import median
from time import monotonic
from typing import Any
from urllib.parse import parse_qs, urlsplit
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import (
    generate_session_csrf_token,
    get_csrf_signing_key,
)
from app.core.rate_limit import reset_rate_limit_state
from app.core.security import generate_session_token, hash_action_token, hash_session_token
from app.db.models import UserSession
from app.db.session import (
    create_engine,
    get_session_factory,
    system_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.auth import LoginRequest, SignupRequest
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


def _t11_settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin="https://web.example.test",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_protection_enabled=True,
        csrf_secret_key="pg-t11-csrf-secret-key-at-least-32-bytes",
        rate_limit_enabled=False,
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


def _app(
    settings: Settings, engine: AsyncEngine, factory: async_sessionmaker[AsyncSession]
) -> FastAPI:
    app = create_app(settings)
    app.state.database_engine = engine
    app.dependency_overrides[get_session_factory] = lambda: factory
    app.dependency_overrides[get_settings] = lambda: settings
    return app


def _extract_reset_token_from_html(html_content: str) -> str:
    match = re.search(r"https://[^\"'\s<>]+/reset-password#token=([^\"'\s<>]+)", html_content)
    assert match is not None, "Reset action link with #token= fragment missing from outbox HTML."
    parsed = urlsplit(match.group(0))
    assert parsed.query == ""
    tokens = parse_qs(parsed.fragment).get("token")
    assert tokens and len(tokens) == 1
    return tokens[0]


async def _compete(
    factory: async_sessionmaker[AsyncSession],
    first: Callable[[AsyncSession], Awaitable[object]],
    second: Callable[[], Coroutine[Any, Any, httpx.Response]],
) -> httpx.Response:
    """Commit first only after PostgreSQL confirms the contender is blocked on its lock."""
    contender: asyncio.Task[httpx.Response] | None = None
    try:
        async with asyncio.timeout(10):
            async with system_transaction(factory) as held:
                await first(held)
                await held.flush()
                holder = await held.scalar(text("SELECT pg_backend_pid()"))
                contender = asyncio.create_task(second())
                async with system_transaction(factory) as observer:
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


async def _reset_delivery_state(
    factory: async_sessionmaker[AsyncSession], uid: UUID
) -> tuple[int, list[str]]:
    """Match every password_reset outbox link to persisted tokens and return active raw tokens."""
    async with system_transaction(factory) as obs:
        rows = (
            await obs.execute(
                text("SELECT token_hash, used_at FROM password_reset_tokens WHERE user_id=:uid"),
                {"uid": uid},
            )
        ).all()
        hashes = {row.token_hash: row.used_at for row in rows}
        payloads = (
            await obs.scalars(
                text(
                    "SELECT html_content FROM email_outbox "
                    "WHERE recipient=(SELECT email FROM users WHERE id=:uid) "
                    "AND metadata->>'action'='password_reset'"
                ),
                {"uid": uid},
            )
        ).all()
    links = [_extract_reset_token_from_html(payload) for payload in payloads]
    assert len(hashes) == len(links) == len(rows)
    assert {hash_action_token(link) for link in links} == set(hashes)
    return len(links), [link for link in links if hashes[hash_action_token(link)] is None]


async def test_pg_t11_01_schema_and_least_privilege_grants() -> None:
    """Verify password_reset_tokens schema, constraints, indexes, and dormiostay_app grants."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    try:
        async with factory() as s:
            cols = (
                (
                    await s.execute(
                        text(
                            "SELECT column_name FROM information_schema.columns "
                            "WHERE table_name = 'password_reset_tokens'"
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
                            "WHERE conrelid = 'password_reset_tokens'::regclass"
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert "ck_password_reset_tokens_token_hash" in constraints
            assert "uq_password_reset_tokens_token_hash" in constraints
            assert "fk_password_reset_tokens_user_id_users" in constraints

            indexes = (
                (
                    await s.execute(
                        text(
                            "SELECT indexname FROM pg_indexes "
                            "WHERE tablename = 'password_reset_tokens'"
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert "ix_password_reset_tokens_expires_at" in indexes
            assert "ix_password_reset_tokens_user_id" in indexes

            privs = (
                (
                    await s.execute(
                        text(
                            "SELECT privilege_type FROM information_schema.role_table_grants "
                            "WHERE grantee = 'dormiostay_app' "
                            "AND table_name = 'password_reset_tokens'"
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert {"SELECT", "INSERT", "UPDATE"}.issubset(set(privs))
            assert "DELETE" not in set(privs)

            with pytest.raises(DBAPIError) as exc_info:
                await s.execute(text("DELETE FROM password_reset_tokens"))
            assert getattr(exc_info.value.orig, "sqlstate", None) == "42501"
            await s.rollback()
    finally:
        await engine.dispose()


async def test_pg_t11_02_forgot_reset_atomic_revocation_and_rollback() -> None:
    """Verify rate-limited forgot-password, contention, rollback, revocation, and cookie scope."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    await reset_rate_limit_state()
    settings = _t11_settings(db_url)
    email = f"pg-t11-main-{uuid4().hex}@example.com"
    other_email = f"pg-t11-other-{uuid4().hex}@example.com"
    app = _app(settings, engine, factory)

    try:
        async with system_transaction(factory) as s:
            user = await auth_service.signup(
                session=s,
                payload=SignupRequest(
                    email=email,
                    password="OldStrongPassword123!",
                    role="tenant",
                    full_name="PG Reset User",
                    **ACCEPTED_POLICIES,
                ),
                settings=settings,
            )
            other_user = await auth_service.signup(
                session=s,
                payload=SignupRequest(
                    email=other_email,
                    password="OtherPassword123!",
                    role="tenant",
                    full_name="PG Other User",
                    **ACCEPTED_POLICIES,
                ),
                settings=settings,
            )
            now = datetime.now(UTC)
            raw_web_sess = generate_session_token()
            web_hash = hash_session_token(raw_web_sess)
            raw_native_sess = generate_session_token()
            raw_other_sess = generate_session_token()
            other_hash = hash_session_token(raw_other_sess)
            s.add(
                UserSession(
                    user_id=user.id,
                    token_hash=web_hash,
                    last_activity_at=now,
                    expires_at=now + timedelta(minutes=30),
                    absolute_expires_at=now + timedelta(days=14),
                )
            )
            s.add(
                UserSession(
                    user_id=user.id,
                    token_hash=hash_session_token(raw_native_sess),
                    last_activity_at=now,
                    expires_at=now + timedelta(minutes=30),
                    absolute_expires_at=now + timedelta(days=14),
                )
            )
            s.add(
                UserSession(
                    user_id=other_user.id,
                    token_hash=other_hash,
                    last_activity_at=now,
                    expires_at=now + timedelta(minutes=30),
                    absolute_expires_at=now + timedelta(days=14),
                )
            )

        orig_hash = user.password_hash

        # 1. Rollback after forgot-password writes leaves zero reset tokens & outbox rows
        with pytest.raises(DBAPIError) as abort_fp:
            async with system_transaction(factory) as s:
                await auth_service.forgot_password(s, email, settings)
                await s.flush()
                await s.execute(text("SELECT 1/0"))
        assert getattr(abort_fp.value.orig, "sqlstate", None) == "22012"
        assert await _reset_delivery_state(factory, user.id) == (0, [])

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="https://testserver",
        ) as client:
            signing_key = get_csrf_signing_key(settings)
            web_headers = {
                "Origin": "https://web.example.test",
                "Cookie": f"{settings.session_cookie_name}={raw_web_sess}",
                "X-CSRF-Token": generate_session_csrf_token(web_hash, signing_key),
            }
            native_headers = {"X-Client-Type": "native"}

            # 2. Enforce degraded rate limit on normalized email without refreshing session activity
            settings.rate_limit_enabled = True
            for variant in (email, email.upper()):
                r_ok = await client.post(
                    "/api/v1/auth/forgot-password", json={"email": variant}, headers=web_headers
                )
                assert r_ok.status_code == 200
            count_before_rl, (tok_before_rl,) = await _reset_delivery_state(factory, user.id)
            assert count_before_rl == 2
            act_sql = text(
                "SELECT last_activity_at, expires_at, revoked_at "
                "FROM user_sessions WHERE token_hash=:h"
            )
            async with system_transaction(factory) as obs:
                baseline_act = (await obs.execute(act_sql, {"h": web_hash})).one()
            r_rl = await client.post(
                "/api/v1/auth/forgot-password", json={"email": f"  {email}  "}, headers=web_headers
            )
            assert r_rl.status_code == 429
            assert 1 <= int(r_rl.headers["Retry-After"]) <= 3600
            assert await _reset_delivery_state(factory, user.id) == (2, [tok_before_rl])
            async with system_transaction(factory) as obs:
                assert (await obs.execute(act_sql, {"h": web_hash})).one() == baseline_act
            settings.rate_limit_enabled = False

            # 3. Competing forgot-password requests serialize via FOR UPDATE -> 1 active link
            async def fp_first(s: AsyncSession) -> None:
                await auth_service.forgot_password(s, email, settings)

            r_comp = await _compete(
                factory,
                fp_first,
                lambda: client.post(
                    "/api/v1/auth/forgot-password", json={"email": email}, headers=native_headers
                ),
            )
            assert r_comp.status_code == 200
            _, (active_tok,) = await _reset_delivery_state(factory, user.id)

            # 4. Competing forgot-password supersession vs reset-password -> stale token rejected
            r_stale = await _compete(
                factory,
                fp_first,
                lambda: client.post(
                    "/api/v1/auth/reset-password",
                    json={"token": active_tok, "new_password": "ShouldFailPassword123!"},
                    headers=native_headers,
                ),
            )
            assert r_stale.status_code == 400
            assert r_stale.json()["error"]["code"] == "TOKEN_ALREADY_USED"
            total_links, (latest_tok,) = await _reset_delivery_state(factory, user.id)

            # 5. Rollback after reset_password DB writes leaves token, password, and sessions intact
            with pytest.raises(DBAPIError) as abort_rp:
                async with system_transaction(factory) as s:
                    await auth_service.reset_password(s, latest_tok, "RolledBackPassword123!")
                    await s.flush()
                    assert (
                        await s.scalar(
                            text(
                                "SELECT count(*) FROM user_sessions "
                                "WHERE user_id=:uid AND revoked_at IS NULL"
                            ),
                            {"uid": user.id},
                        )
                        == 0
                    )
                    await s.execute(text("SELECT 1/0"))
            assert getattr(abort_rp.value.orig, "sqlstate", None) == "22012"
            async with system_transaction(factory) as obs:
                assert await _reset_delivery_state(factory, user.id) == (total_links, [latest_tok])
                assert (
                    await obs.scalar(
                        text("SELECT password_hash FROM users WHERE id=:uid"), {"uid": user.id}
                    )
                    == orig_hash
                )
                assert (
                    await obs.scalar(
                        text(
                            "SELECT count(*) FROM user_sessions "
                            "WHERE user_id=:uid AND revoked_at IS NULL"
                        ),
                        {"uid": user.id},
                    )
                    == 2
                )

            # 6. Reset using unrelated user's Web cookie preserves unrelated cookie
            other_headers = {
                "Origin": "https://web.example.test",
                "Cookie": f"{settings.session_cookie_name}={raw_other_sess}",
                "X-CSRF-Token": generate_session_csrf_token(other_hash, signing_key),
            }
            r_reset = await client.post(
                "/api/v1/auth/reset-password",
                json={"token": latest_tok, "new_password": "NewStrongPassword456!"},
                headers=other_headers,
            )
            assert r_reset.status_code == 200
            assert settings.session_cookie_name not in r_reset.headers.get("set-cookie", "")
            assert await _reset_delivery_state(factory, user.id) == (total_links, [])

            # Both Web & Native sessions of user return 401; unrelated user's session still valid
            assert (
                await client.get(
                    "/api/v1/auth/me",
                    headers={"Cookie": f"{settings.session_cookie_name}={raw_web_sess}"},
                )
            ).status_code == 401
            assert (
                await client.get(
                    "/api/v1/auth/me",
                    headers={"Authorization": f"Bearer {raw_native_sess}"},
                )
            ).status_code == 401
            assert (
                await client.get(
                    "/api/v1/auth/me",
                    headers={"Authorization": f"Bearer {raw_other_sess}"},
                )
            ).status_code == 200

            # Old password rejected, new password authenticates
            assert (
                await client.post(
                    "/api/v1/auth/login",
                    json={
                        "email": email,
                        "password": "OldStrongPassword123!",
                        "client_type": "native",
                    },
                    headers=native_headers,
                )
            ).status_code == 401
            assert (
                await client.post(
                    "/api/v1/auth/login",
                    json={
                        "email": email,
                        "password": "NewStrongPassword456!",
                        "client_type": "native",
                    },
                    headers=native_headers,
                )
            ).status_code == 200

            # Alternate order to compare complete warm HTTP requests including PG commit.
            known, missing = email, f"missing-{uuid4().hex}@example.com"
            samples: dict[str, list[float]] = {known: [], missing: []}
            for pair in range(7):
                for address in (known, missing) if pair % 2 else (missing, known):
                    started = monotonic()
                    reply = await client.post(
                        "/api/v1/auth/forgot-password",
                        json={"email": address},
                        headers=native_headers,
                    )
                    samples[address].append(monotonic() - started)
                    assert reply.status_code == 200
                    assert reply.json() == {
                        "status": "ok",
                        "message": "If that email exists, we sent a link.",
                    }
            assert min(samples[known] + samples[missing]) >= 0.250
            assert abs(median(samples[known]) - median(samples[missing])) < 0.025
    finally:
        await reset_rate_limit_state()
        await engine.dispose()


async def test_pg_t11_03_concurrent_reset_race_and_login_serialization() -> None:
    """Prove concurrent reset-password contention and login/session-rotation serialization."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    await reset_rate_limit_state()
    settings = _t11_settings(db_url)
    email = f"pg-t11-race-{uuid4().hex}@example.com"
    app = _app(settings, engine, factory)

    try:
        async with system_transaction(factory) as s:
            user = await auth_service.signup(
                session=s,
                payload=SignupRequest(
                    email=email,
                    password="OldStrongPassword123!",
                    role="tenant",
                    full_name="PG Race User",
                    **ACCEPTED_POLICIES,
                ),
                settings=settings,
            )
            raw_native_sess = generate_session_token()
            now = datetime.now(UTC)
            s.add(
                UserSession(
                    user_id=user.id,
                    token_hash=hash_session_token(raw_native_sess),
                    last_activity_at=now,
                    expires_at=now + timedelta(minutes=30),
                    absolute_expires_at=now + timedelta(days=14),
                )
            )
            await auth_service.forgot_password(session=s, email=email, settings=settings)

        _, (tok1,) = await _reset_delivery_state(factory, user.id)
        native_headers = {"X-Client-Type": "native", "Content-Type": "application/json"}

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="https://testserver",
        ) as client:
            # 1. Concurrent reset-password on same token -> contender gets TOKEN_ALREADY_USED
            loser = await _compete(
                factory,
                lambda s: auth_service.reset_password(s, tok1, "WinnerPassword123!"),
                lambda: client.post(
                    "/api/v1/auth/reset-password",
                    json={"token": tok1, "new_password": "LoserPassword123!"},
                    headers=native_headers,
                ),
            )
            assert loser.status_code == 400
            assert loser.json()["error"]["code"] == "TOKEN_ALREADY_USED"

            # 2. Native session rotation using revoked session cannot mint a new session
            r_rot = await client.post(
                "/api/v1/auth/login",
                json={"email": email, "password": "WinnerPassword123!", "client_type": "native"},
                headers={
                    **native_headers,
                    "Authorization": f"Bearer {raw_native_sess}",
                },
            )
            assert r_rot.status_code == 401
            assert r_rot.json()["error"]["code"] == "INVALID_ROTATION_CREDENTIAL"

            # 3. Concurrent reset vs login (passing Argon2id before waiting on FOR UPDATE)
            #    must reject old-password login (401) once reset commits!
            async with system_transaction(factory) as s:
                await auth_service.forgot_password(s, email, settings)
            _, (tok2,) = await _reset_delivery_state(factory, user.id)

            r_stale_login = await _compete(
                factory,
                lambda s: auth_service.reset_password(s, tok2, "FinalPassword789!"),
                lambda: client.post(
                    "/api/v1/auth/login",
                    json={
                        "email": email,
                        "password": "WinnerPassword123!",
                        "client_type": "native",
                    },
                    headers=native_headers,
                ),
            )
            assert r_stale_login.status_code == 401
            assert r_stale_login.json()["error"]["code"] == "AUTHENTICATION_FAILED"

            # Only FinalPassword789! authenticates cleanly
            r_final_login = await client.post(
                "/api/v1/auth/login",
                json={"email": email, "password": "FinalPassword789!", "client_type": "native"},
                headers=native_headers,
            )
            assert r_final_login.status_code == 200

            # Rotation commits first. A waiting reset must retire the newly issued session.
            async with system_transaction(factory) as s:
                await auth_service.forgot_password(s, email, settings)
            _, (rotation_reset,) = await _reset_delivery_state(factory, user.id)

            async def rotate(s: AsyncSession) -> None:
                await auth_service.login(
                    s,
                    LoginRequest(email=email, password="FinalPassword789!", client_type="native"),
                    settings,
                    factory,
                    client_type="native",
                    native_rotation_token=r_final_login.json()["token"],
                )

            reset_after_rotation = await _compete(
                factory,
                rotate,
                lambda: client.post(
                    "/api/v1/auth/reset-password",
                    json={"token": rotation_reset, "new_password": "AfterRotation789!"},
                    headers=native_headers,
                ),
            )
            assert reset_after_rotation.status_code == 200
            async with system_transaction(factory) as observer:
                reasons = await observer.scalars(
                    text(
                        "SELECT revocation_reason FROM user_sessions WHERE user_id=:uid "
                        "AND revoked_at IS NOT NULL"
                    ),
                    {"uid": user.id},
                )
                assert sorted(reasons.all()) == [
                    "password_reset",
                    "password_reset",
                    "session_rotation",
                ]
                assert (
                    await observer.scalar(
                        text("SELECT count(*) FROM user_sessions WHERE user_id=:uid"),
                        {"uid": user.id},
                    )
                    == 3
                )

            # 4. Concurrent resets with two distinct valid tokens serialize via FOR UPDATE
            #    and invalidate the second token -> contender gets TOKEN_ALREADY_USED
            from app.core.security import generate_action_token
            from app.db.repositories import password_reset_repo

            tok_a = generate_action_token()
            tok_b = generate_action_token()
            exp = datetime.now(UTC) + timedelta(minutes=30)
            async with system_transaction(factory) as s:
                await password_reset_repo.create_reset_token(
                    s, user.id, hash_action_token(tok_a), exp
                )
                await password_reset_repo.create_reset_token(
                    s, user.id, hash_action_token(tok_b), exp
                )

            async def reset_and_suspend(s: AsyncSession) -> None:
                await auth_service.reset_password(s, tok_a, "DistinctWinner123!")
                await s.execute(
                    text("UPDATE users SET status='suspended' WHERE id=:uid"), {"uid": user.id}
                )

            r_diff_loser = await _compete(
                factory,
                reset_and_suspend,
                lambda: client.post(
                    "/api/v1/auth/reset-password",
                    json={"token": tok_b, "new_password": "DistinctLoser123!"},
                    headers=native_headers,
                ),
            )
            assert r_diff_loser.status_code == 400
            assert r_diff_loser.json()["error"]["code"] == "TOKEN_ALREADY_USED"
    finally:
        await reset_rate_limit_state()
        await engine.dispose()
