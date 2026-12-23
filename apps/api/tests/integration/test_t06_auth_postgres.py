"""Real PostgreSQL integration tests for T-06 Authentication Backend (all 18 cases).

Requires a disposable PostgreSQL database with 0001_foundation applied and a
non-owner, non-superuser, non-BYPASSRLS runtime role granted minimal auth privileges:
- SELECT, INSERT, UPDATE on users, user_sessions
- SELECT, INSERT on user_profiles

In CI (T06_POSTGRES_TEST=1), missing configuration or any skipped test fails CI.
"""

import asyncio
import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import URL, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.security import generate_session_token, hash_password, hash_session_token
from app.db.repositories import session_repo, user_repo
from app.db.session import (
    _engine_url_and_connect_args,
    create_engine,
    get_session_factory,
    transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.auth import LoginRequest, SignupRequest
from app.services import auth_service
from tests.support import ACCEPTED_POLICIES

# CI runs this suite before 0016_policy_acceptances.
pytestmark = [pytest.mark.anyio, pytest.mark.usefixtures("stub_policy_acceptance_write")]

_BOUNDED_WAIT_SECONDS = 5.0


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
    async with factory() as session, session.begin():
        await verify_runtime_role(session)
    return engine, factory, _test_settings(db_url)


async def _run_bounded_race(
    tasks: list[asyncio.Task[Any]],
    events_to_release: list[asyncio.Event],
    timeout: float = _BOUNDED_WAIT_SECONDS * 2,
    cleanup_timeout: float = 2.0,
) -> list[Any]:
    """Run concurrent tasks with bounded execution and bounded cancellation cleanup."""
    primary_exc: BaseException | None = None
    try:
        return list(await asyncio.wait_for(asyncio.gather(*tasks), timeout=timeout))
    except BaseException as exc:
        primary_exc = exc
        raise
    finally:
        for ev in events_to_release:
            ev.set()
        for task in tasks:
            if not task.done():
                task.cancel()
        done, still_pending = await asyncio.wait(tasks, timeout=cleanup_timeout)
        for task in done:
            if not task.cancelled():
                _ = task.exception()
        if still_pending:
            msg = (
                f"Concurrent race cleanup timed out after {cleanup_timeout}s "
                f"with {len(still_pending)} pending task(s)."
            )
            if primary_exc is not None:
                raise TimeoutError(msg) from primary_exc
            raise TimeoutError(msg)


def _validate_shared_disposable_urls(
    runtime_url: str,
    owner_url: str,
    db_name: str,
) -> tuple[URL, URL]:
    """Validate both URLs target the exact same disposable host, port, and database."""
    r_url = validate_test_url(runtime_url, db_name)
    o_url = validate_test_url(owner_url, db_name)
    r_host = (r_url.host or "").lower()
    o_host = (o_url.host or "").lower()
    r_port = r_url.port or 5432
    o_port = o_url.port or 5432
    if (r_host, r_port, r_url.database) != (o_host, o_port, o_url.database):
        raise ValueError(
            "Runtime and owner URLs must target the same disposable host, port, and database."
        )
    return r_url, o_url


def _chained_pg_diag(exc: BaseException) -> tuple[str | None, str | None]:
    orig = getattr(exc, "orig", exc)
    cause = getattr(orig, "__cause__", orig)
    sqlstate = (
        getattr(orig, "sqlstate", None)
        or getattr(cause, "sqlstate", None)
        or getattr(orig, "pgcode", None)
    )
    constraint = getattr(orig, "constraint_name", None) or getattr(cause, "constraint_name", None)
    return sqlstate, constraint


async def test_pg_01_04_concurrent_signup_and_23505_diagnostics() -> None:
    """Cases 1-4: Synchronized concurrent case-variant signups hit real 23505 uq_users_email_ci."""
    engine, factory, _ = await _make_factory()
    try:
        suffix = uuid4().hex[:12]
        email_a = f"Concurrent_{suffix}@Example.COM"
        email_b = f"concurrent_{suffix}@example.com"
        barrier = asyncio.Barrier(2)
        orig_precheck = user_repo.get_user_by_email_ci
        captured_diags: list[tuple[str | None, str | None]] = []
        orig_create_user = user_repo.create_user

        async def synced_precheck(session: AsyncSession, email: str) -> Any:
            res = await orig_precheck(session, email)
            await asyncio.wait_for(barrier.wait(), timeout=_BOUNDED_WAIT_SECONDS)
            return res

        async def diag_create_user(*args: Any, **kwargs: Any) -> Any:
            try:
                return await orig_create_user(*args, **kwargs)
            except IntegrityError as exc:
                captured_diags.append(_chained_pg_diag(exc))
                raise

        async def do_signup(email: str) -> str:
            try:
                async with transaction(factory) as s:
                    await auth_service.signup(
                        s,
                        SignupRequest(
                            email=email,
                            password="StrongPassword123!",
                            role="tenant",
                            full_name="Concurrent User",
                            **ACCEPTED_POLICIES,
                        ),
                    )
                return "created"
            except AppError as exc:
                if exc.code == "EMAIL_ALREADY_EXISTS":
                    return "conflict"
                raise

        with (
            patch("app.services.auth_service.user_repo.get_user_by_email_ci", synced_precheck),
            patch("app.services.auth_service.user_repo.create_user", diag_create_user),
        ):
            results = await asyncio.wait_for(
                asyncio.gather(do_signup(email_a), do_signup(email_b)),
                timeout=_BOUNDED_WAIT_SECONDS * 2,
            )

        assert sorted(results) == ["conflict", "created"]
        assert ("23505", "uq_users_email_ci") in captured_diags

        async with engine.connect() as observer:
            count = await observer.scalar(
                text("SELECT count(*) FROM users WHERE lower(email) = :e"),
                {"e": email_b},
            )
            assert count == 1
    finally:
        await engine.dispose()


async def test_pg_05_08_fk_23503_rollback_and_unrelated_constraint() -> None:
    """Cases 5-8: Real 23503 FK rollback + unrelated constraint preserved inside signup."""
    engine, factory, _ = await _make_factory()
    try:
        email = f"fk_{uuid4().hex[:12]}@example.com"
        fk_diags: list[tuple[str | None, str | None]] = []
        orig_create_profile = user_repo.create_user_profile

        async def diag_create_profile(*args: Any, **kwargs: Any) -> Any:
            try:
                return await orig_create_profile(*args, **kwargs)
            except IntegrityError as exc:
                fk_diags.append(_chained_pg_diag(exc))
                raise

        with (
            patch("app.services.auth_service.user_repo.create_user_profile", diag_create_profile),
            pytest.raises(AppError) as exc_info,
        ):
            async with transaction(factory) as s:
                await auth_service.signup(
                    s,
                    SignupRequest(
                        email=email,
                        password="StrongPassword123!",
                        role="tenant",
                        full_name="FK User",
                        institution_id=uuid4(),
                        **ACCEPTED_POLICIES,
                    ),
                )
        assert exc_info.value.code == "INVALID_INSTITUTION"
        assert exc_info.value.status_code == 400
        assert ("23503", "fk_user_profiles_institution_id_institutions") in fk_diags

        async with engine.connect() as observer:
            assert (
                await observer.scalar(
                    text("SELECT count(*) FROM users WHERE lower(email) = :e"), {"e": email}
                )
                == 0
            )

        orig_create_user = user_repo.create_user

        async def force_bad_role(
            session: AsyncSession, email: str, password_hash: str, **kwargs: Any
        ) -> Any:
            return await orig_create_user(
                session=session,
                email=email,
                password_hash=password_hash,
                role="invalid_role_check",
                status="active",
            )

        with (
            patch("app.services.auth_service.user_repo.create_user", force_bad_role),
            pytest.raises(IntegrityError),
        ):
            async with transaction(factory) as s:
                await auth_service.signup(
                    s,
                    SignupRequest(
                        email=f"unrel_{uuid4().hex[:12]}@example.com",
                        password="StrongPassword123!",
                        role="tenant",
                        full_name="Unrelated Constraint",
                        **ACCEPTED_POLICIES,
                    ),
                )
    finally:
        await engine.dispose()


async def test_pg_09_10_types_digest_and_pinned_connection() -> None:
    """Cases 9-10: UUID, UTC timestamps, array round-trip, SHA-256 digest, pinned observer."""
    engine, factory, settings = await _make_factory()
    try:
        email = f"types_{uuid4().hex[:12]}@example.com"
        async with engine.connect() as observer:
            async with transaction(factory) as s:
                user = await auth_service.signup(
                    s,
                    SignupRequest(
                        email=email,
                        password="StrongPassword123!",
                        role="tenant",
                        full_name="Types User",
                        **ACCEPTED_POLICIES,
                    ),
                )
                uncommitted = await observer.scalar(
                    text("SELECT count(*) FROM users WHERE id = :id"), {"id": user.id}
                )
                assert uncommitted == 0

            row = (
                await observer.execute(
                    text(
                        "SELECT u.id, u.created_at, p.preferred_areas "
                        "FROM users u JOIN user_profiles p ON p.user_id = u.id "
                        "WHERE u.id = :id"
                    ),
                    {"id": user.id},
                )
            ).first()
            assert row is not None
            assert isinstance(row[0], UUID)
            assert row[1].tzinfo is not None
            assert row[2] == []

            async with transaction(factory) as s:
                raw_tok, _, sess = await auth_service.login(
                    s,
                    LoginRequest(email=email, password="StrongPassword123!", client_type="native"),
                    settings,
                    factory,
                    client_type="native",
                    is_secure_transport=True,
                )

            sess_row = (
                await observer.execute(
                    text("SELECT token_hash, expires_at FROM user_sessions WHERE id = :id"),
                    {"id": sess.id},
                )
            ).first()
            assert sess_row is not None
            assert len(sess_row[0]) == 64
            assert sess_row[0] == hash_session_token(raw_tok)
            assert sess_row[0] != raw_tok
            assert sess_row[1].tzinfo is not None
    finally:
        await engine.dispose()


async def test_pg_11_real_commit_failure_at_http_boundary() -> None:
    """Case 11: Fixture-only deferred constraint fails outer login COMMIT at HTTP boundary."""
    raw_runtime_url, db_name = _postgres_env_or_skip()
    raw_owner_url = os.environ.get("DATABASE_URL_DIRECT", "").strip()
    if not raw_owner_url:
        pytest.fail("T06_POSTGRES_TEST=1 requires DATABASE_URL_DIRECT for Case 11 fixture trigger.")

    # Validate BOTH URLs and prove they target the same host, port, and database BEFORE connecting.
    r_url, o_url = _validate_shared_disposable_urls(raw_runtime_url, raw_owner_url, db_name)
    runtime_url_str = str(r_url.render_as_string(hide_password=False))
    owner_url_str = str(o_url.render_as_string(hide_password=False))

    engine = create_engine(runtime_url_str)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    owner_engine = create_engine(owner_url_str)
    settings = _test_settings(runtime_url_str)

    fn_name = f"t06_test_commit_fault_{uuid4().hex[:8]}"
    trg_name = f"t06_test_trg_commit_fault_{uuid4().hex[:8]}"
    trigger_marker = f"T06_FIXTURE_DEFERRED_COMMIT_FAULT_{uuid4().hex[:8]}"
    fixture_installed = False

    try:
        async with engine.connect() as r_conn:
            await verify_test_connection(r_conn, db_name)
        async with factory() as r_sess, r_sess.begin():
            await verify_runtime_role(r_sess)
        async with owner_engine.connect() as o_conn:
            await verify_test_connection(o_conn, db_name)

        email = f"commit_{uuid4().hex[:12]}@example.com"
        async with transaction(factory) as s:
            user = await auth_service.signup(
                s,
                SignupRequest(
                    email=email,
                    password="StrongPassword123!",
                    role="tenant",
                    full_name="Commit Fault User",
                    **ACCEPTED_POLICIES,
                ),
            )

        # Positively confirm shared fixture: owner observes the synthetic user created by runtime.
        async with owner_engine.connect() as o_conn:
            seen_by_owner = await o_conn.scalar(
                text("SELECT count(*) FROM users WHERE id = :uid"),
                {"uid": user.id},
            )
            assert seen_by_owner == 1

        # Install fixture-only DEFERRABLE INITIALLY DEFERRED constraint trigger ONLY after proof.
        async with owner_engine.begin() as owner_conn:
            await owner_conn.execute(
                text(f"""
                CREATE FUNCTION {fn_name}() RETURNS trigger AS $$
                BEGIN
                    RAISE EXCEPTION '{trigger_marker}'
                        USING ERRCODE = '23514';
                END;
                $$ LANGUAGE plpgsql;
                """)
            )
            await owner_conn.execute(
                text(f"""
                CREATE CONSTRAINT TRIGGER {trg_name}
                AFTER INSERT ON user_sessions
                DEFERRABLE INITIALLY DEFERRED
                FOR EACH ROW
                WHEN (NEW.user_id = '{user.id}'::uuid)
                EXECUTE FUNCTION {fn_name}();
                """)
            )
            fixture_installed = True

        writes_completed_before_commit = {"create_session": 0, "update_login_success": 0}
        captured_outer_commit_exceptions: list[BaseException] = []
        orig_create_session = session_repo.create_session
        orig_update_login_success = user_repo.update_login_success

        async def track_create_session(*args: Any, **kwargs: Any) -> Any:
            res = await orig_create_session(*args, **kwargs)
            writes_completed_before_commit["create_session"] += 1
            return res

        async def track_update_login_success(*args: Any, **kwargs: Any) -> None:
            await orig_update_login_success(*args, **kwargs)
            writes_completed_before_commit["update_login_success"] += 1

        @asynccontextmanager
        async def capture_outer_commit_tx(*args: Any, **kwargs: Any) -> Any:
            try:
                async with verified_transaction(*args, **kwargs) as sess:
                    yield sess
            except BaseException as exc:
                captured_outer_commit_exceptions.append(exc)
                raise

        app: FastAPI = create_app(settings)
        app.dependency_overrides[get_settings] = lambda: settings
        app.dependency_overrides[get_session_factory] = lambda: factory

        with (
            patch(
                "app.services.auth_service.session_repo.create_session",
                track_create_session,
            ),
            patch(
                "app.services.auth_service.user_repo.update_login_success",
                track_update_login_success,
            ),
            patch("app.api.v1.auth.verified_transaction", capture_outer_commit_tx),
        ):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
                base_url="https://testserver",
            ) as client:
                # 1. Web login commit failure (with real CSRF bootstrap + Origin) -> 500
                r_csrf = await client.get("/api/v1/auth/csrf")
                assert r_csrf.status_code == 200
                anon_csrf = r_csrf.json()["token"]
                r_web = await client.post(
                    "/api/v1/auth/login",
                    json={
                        "email": email,
                        "password": "StrongPassword123!",
                        "client_type": "web",
                    },
                    headers={
                        "Origin": str(settings.frontend_origin).rstrip("/"),
                        "X-CSRF-Token": anon_csrf,
                    },
                )
                assert r_web.status_code == 500
                assert r_web.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
                assert "set-cookie" not in r_web.headers
                assert trigger_marker not in r_web.text
                assert "23514" not in r_web.text
                assert "StrongPassword123!" not in r_web.text

                # 2. Native login commit failure (with X-Client-Type: native) -> 500
                r_native = await client.post(
                    "/api/v1/auth/login",
                    json={
                        "email": email,
                        "password": "StrongPassword123!",
                        "client_type": "native",
                    },
                    headers={"X-Client-Type": "native"},
                )
                assert r_native.status_code == 500
                assert r_native.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
                assert "token" not in r_native.text
                assert "set-cookie" not in r_native.headers
                assert trigger_marker not in r_native.text
                assert "23514" not in r_native.text
                assert "StrongPassword123!" not in r_native.text

        # Prove both application writes ran inside the transactions before outer COMMIT failed
        assert writes_completed_before_commit["create_session"] == 2
        assert writes_completed_before_commit["update_login_success"] == 2

        # Prove BOTH outer commits failed specifically with SQLSTATE 23514 and our deferred marker
        assert len(captured_outer_commit_exceptions) == 2
        for exc in captured_outer_commit_exceptions:
            sqlstate, _ = _chained_pg_diag(exc)
            assert sqlstate == "23514"
            assert trigger_marker in str(exc)

        # Verify on independent connection: exact 1 user row, unchanged pre-login state, 0 sessions
        async with engine.connect() as observer:
            user_row = (
                await observer.execute(
                    text(
                        "SELECT count(*), max(last_login_at), max(failed_login_count) "
                        "FROM users WHERE id = :uid"
                    ),
                    {"uid": user.id},
                )
            ).first()
            assert user_row is not None
            assert user_row[0] == 1
            assert user_row[1] is None
            assert user_row[2] == 0
            sess_count = await observer.scalar(
                text("SELECT count(*) FROM user_sessions WHERE user_id = :uid"),
                {"uid": user.id},
            )
            assert sess_count == 0
    finally:
        if fixture_installed:
            async with owner_engine.begin() as owner_conn:
                await owner_conn.execute(
                    text(f"DROP TRIGGER IF EXISTS {trg_name} ON user_sessions")
                )
                await owner_conn.execute(text(f"DROP FUNCTION IF EXISTS {fn_name}()"))
        await owner_engine.dispose()
        await engine.dispose()


async def test_pg_12_13_durable_failures_and_expiry_boundaries() -> None:
    """Cases 12-13: Durable failed_login_count + deterministic clock exact expiry boundaries."""
    engine, factory, settings = await _make_factory()
    try:
        email = f"exp_{uuid4().hex[:12]}@example.com"
        async with transaction(factory) as s:
            user = await auth_service.signup(
                s,
                SignupRequest(
                    email=email,
                    password="StrongPassword123!",
                    role="owner",
                    full_name="Expiry User",
                    **ACCEPTED_POLICIES,
                ),
            )

        with pytest.raises(AppError):
            async with transaction(factory) as s:
                await auth_service.login(
                    s,
                    LoginRequest(email=email, password="WrongPassword123!", client_type="native"),
                    settings,
                    factory,
                    client_type="native",
                    is_secure_transport=True,
                )

        async with engine.connect() as observer:
            assert (
                await observer.scalar(
                    text("SELECT failed_login_count FROM users WHERE id = :id"), {"id": user.id}
                )
                == 1
            )

        fixed_now = datetime(2026, 12, 2, 12, 0, 0, tzinfo=UTC)

        class _FixedDateTime:
            @staticmethod
            def now(tz: Any = None) -> datetime:
                return fixed_now if tz is not None else fixed_now.replace(tzinfo=None)

        for transport in ("web", "native"):
            before_idle_tok = generate_session_token()
            near_abs_tok = generate_session_token()
            exact_idle_tok = generate_session_token()
            exact_abs_tok = generate_session_token()

            async with transaction(factory) as s:
                # 1s before idle expiry -> succeeds and slides forward
                await session_repo.create_session(
                    s,
                    user.id,
                    hash_session_token(before_idle_tok),
                    expires_at=fixed_now + timedelta(seconds=1),
                    absolute_expires_at=fixed_now + timedelta(days=2),
                    created_at=fixed_now - timedelta(minutes=29),
                )
                # 10s before absolute expiry -> sliding capped at exact absolute_expires_at
                await session_repo.create_session(
                    s,
                    user.id,
                    hash_session_token(near_abs_tok),
                    expires_at=fixed_now + timedelta(seconds=5),
                    absolute_expires_at=fixed_now + timedelta(seconds=10),
                    created_at=fixed_now - timedelta(days=13),
                )
                # Exact idle expiry
                await session_repo.create_session(
                    s,
                    user.id,
                    hash_session_token(exact_idle_tok),
                    expires_at=fixed_now,
                    absolute_expires_at=fixed_now + timedelta(days=1),
                    created_at=fixed_now - timedelta(minutes=30),
                )
                # Exact absolute expiry
                await session_repo.create_session(
                    s,
                    user.id,
                    hash_session_token(exact_abs_tok),
                    expires_at=fixed_now + timedelta(minutes=10),
                    absolute_expires_at=fixed_now,
                    created_at=fixed_now - timedelta(days=14),
                )

            with patch("app.services.auth_service.datetime", _FixedDateTime):
                async with transaction(factory) as s:
                    slid_idle, _ = await auth_service.validate_session(
                        s, before_idle_tok, settings, factory, transport=transport
                    )
                    assert slid_idle.expires_at == fixed_now + timedelta(minutes=30)

                async with transaction(factory) as s:
                    slid_cap, _ = await auth_service.validate_session(
                        s, near_abs_tok, settings, factory, transport=transport
                    )
                    assert slid_cap.expires_at == fixed_now + timedelta(seconds=10)

                for tok, expected_reason in (
                    (exact_idle_tok, "idle_expiry"),
                    (exact_abs_tok, "absolute_expiry"),
                ):
                    with pytest.raises(AppError) as err:
                        async with transaction(factory) as s:
                            await auth_service.validate_session(
                                s, tok, settings, factory, transport=transport
                            )
                    assert err.value.code == "SESSION_EXPIRED"
                    async with engine.connect() as observer:
                        reason = await observer.scalar(
                            text(
                                "SELECT revocation_reason FROM user_sessions WHERE token_hash = :h"
                            ),
                            {"h": hash_session_token(tok)},
                        )
                        assert reason == expected_reason
    finally:
        await engine.dispose()


async def _run_transition_wins_race(
    engine: AsyncEngine,
    factory: async_sessionmaker[AsyncSession],
    settings: Settings,
    transition: str,
) -> None:
    """Transition wins: pause ONLY login_task before FOR UPDATE, commit transition, resume."""
    email = f"twins_{transition}_{uuid4().hex[:10]}@example.com"
    pwd = "StrongPassword123!"
    async with transaction(factory) as s:
        user = await auth_service.signup(
            s,
            SignupRequest(
                email=email,
                password=pwd,
                role="tenant",
                full_name=f"TWins {transition}",
                **ACCEPTED_POLICIES,
            ),
        )

    paused_before_lock = asyncio.Event()
    resume_login = asyncio.Event()
    orig_for_update = user_repo.get_user_by_id_for_update
    login_task: asyncio.Task[str] | None = None

    async def task_scoped_for_update(session: AsyncSession, uid: UUID) -> Any:
        if asyncio.current_task() is login_task:
            paused_before_lock.set()
            await asyncio.wait_for(resume_login.wait(), timeout=_BOUNDED_WAIT_SECONDS)
        return await orig_for_update(session, uid)

    async def do_login() -> str:
        try:
            async with transaction(factory) as s:
                await auth_service.login(
                    s,
                    LoginRequest(email=email, password=pwd, client_type="native"),
                    settings,
                    factory,
                    client_type="native",
                    is_secure_transport=True,
                )
            return "issued"
        except AppError as exc:
            return exc.code

    async def do_transition() -> None:
        try:
            await asyncio.wait_for(paused_before_lock.wait(), timeout=_BOUNDED_WAIT_SECONDS)
            async with transaction(factory) as s:
                if transition == "password_reset":
                    await auth_service.update_password_and_revoke_sessions(
                        s, user.id, hash_password("NewPassword456!"), "password_reset"
                    )
                else:
                    await auth_service.transition_user_status_and_revoke_sessions(
                        s, user.id, transition, f"account_{transition}"
                    )
        finally:
            resume_login.set()

    with patch(
        "app.services.auth_service.user_repo.get_user_by_id_for_update",
        task_scoped_for_update,
    ):
        login_task = asyncio.create_task(do_login())
        transition_task = asyncio.create_task(do_transition())
        login_res, _ = await _run_bounded_race(
            [login_task, transition_task],
            [paused_before_lock, resume_login],
        )

    expected = "AUTHENTICATION_FAILED" if transition == "password_reset" else "ACCOUNT_DISABLED"
    assert login_res == expected
    async with engine.connect() as observer:
        usable = await observer.scalar(
            text("SELECT count(*) FROM user_sessions WHERE user_id = :uid AND revoked_at IS NULL"),
            {"uid": user.id},
        )
        assert usable == 0


async def _run_login_wins_race(
    engine: AsyncEngine,
    factory: async_sessionmaker[AsyncSession],
    settings: Settings,
    transition: str,
) -> None:
    """Login wins: login acquires FOR UPDATE & creates session, transition waits & revokes it."""
    email = f"lwins_{transition}_{uuid4().hex[:10]}@example.com"
    pwd = "StrongPassword123!"
    async with transaction(factory) as s:
        user = await auth_service.signup(
            s,
            SignupRequest(
                email=email,
                password=pwd,
                role="tenant",
                full_name=f"LWins {transition}",
                **ACCEPTED_POLICIES,
            ),
        )

    login_holds_lock = asyncio.Event()
    release_login_commit = asyncio.Event()
    orig_create_session = session_repo.create_session
    orig_for_update = user_repo.get_user_by_id_for_update
    login_task: asyncio.Task[str] | None = None
    transition_task: asyncio.Task[None] | None = None
    issued_tokens: list[str] = []

    async def pause_after_create(*args: Any, **kwargs: Any) -> Any:
        res = await orig_create_session(*args, **kwargs)
        if asyncio.current_task() is login_task:
            login_holds_lock.set()
            await asyncio.wait_for(release_login_commit.wait(), timeout=_BOUNDED_WAIT_SECONDS)
        return res

    async def release_when_transition_enters_lock(session: AsyncSession, uid: UUID) -> Any:
        if asyncio.current_task() is transition_task:
            release_login_commit.set()
        return await orig_for_update(session, uid)

    async def do_login() -> str:
        async with transaction(factory) as s:
            tok, _, _ = await auth_service.login(
                s,
                LoginRequest(email=email, password=pwd, client_type="native"),
                settings,
                factory,
                client_type="native",
                is_secure_transport=True,
            )
            issued_tokens.append(tok)
        return "issued"

    async def do_transition() -> None:
        try:
            await asyncio.wait_for(login_holds_lock.wait(), timeout=_BOUNDED_WAIT_SECONDS)
            async with transaction(factory) as s:
                if transition == "password_reset":
                    await auth_service.update_password_and_revoke_sessions(
                        s, user.id, hash_password("NewPassword456!"), "password_reset"
                    )
                else:
                    await auth_service.transition_user_status_and_revoke_sessions(
                        s, user.id, transition, f"account_{transition}"
                    )
        finally:
            release_login_commit.set()

    with (
        patch("app.services.auth_service.session_repo.create_session", pause_after_create),
        patch(
            "app.services.auth_service.user_repo.get_user_by_id_for_update",
            release_when_transition_enters_lock,
        ),
    ):
        login_task = asyncio.create_task(do_login())
        transition_task = asyncio.create_task(do_transition())
        login_res, _ = await _run_bounded_race(
            [login_task, transition_task],
            [login_holds_lock, release_login_commit],
        )

    assert login_res == "issued"
    assert len(issued_tokens) == 1
    async with engine.connect() as observer:
        revoked_at = await observer.scalar(
            text("SELECT revoked_at FROM user_sessions WHERE token_hash = :h"),
            {"h": hash_session_token(issued_tokens[0])},
        )
        assert revoked_at is not None


async def test_pg_14_16_18_rotation_concurrency_and_non_revival() -> None:
    """Cases 14-16 & 18: Real rotation, both race orderings, activity vs logout, non-revival."""
    engine, factory, settings = await _make_factory()
    try:
        # Case 15: Both transaction orderings for password_reset, banned, suspended
        for transition in ("password_reset", "banned", "suspended"):
            await _run_transition_wins_race(engine, factory, settings, transition)
            await _run_login_wins_race(engine, factory, settings, transition)

        # Case 14: Real rotation (ordinary login, replacement login, device 2, logout race)
        rot_email = f"rot_{uuid4().hex[:10]}@example.com"
        async with transaction(factory) as s:
            await auth_service.signup(
                s,
                SignupRequest(
                    email=rot_email,
                    password="StrongPassword123!",
                    role="tenant",
                    full_name="Rotation User",
                    **ACCEPTED_POLICIES,
                ),
            )
        async with transaction(factory) as s:
            tok1, _, _ = await auth_service.login(
                s,
                LoginRequest(email=rot_email, password="StrongPassword123!", client_type="native"),
                settings,
                factory,
                client_type="native",
                is_secure_transport=True,
            )
            tok_dev2, _, _ = await auth_service.login(
                s,
                LoginRequest(email=rot_email, password="StrongPassword123!", client_type="native"),
                settings,
                factory,
                client_type="native",
                is_secure_transport=True,
            )
        async with transaction(factory) as s:
            tok_new, _, sess_new = await auth_service.login(
                s,
                LoginRequest(email=rot_email, password="StrongPassword123!", client_type="native"),
                settings,
                factory,
                client_type="native",
                native_rotation_token=tok1,
                is_secure_transport=True,
            )

        with pytest.raises(AppError) as old_err:
            async with transaction(factory) as s:
                await auth_service.validate_session(s, tok1, settings, factory, transport="native")
        assert old_err.value.code == "SESSION_REVOKED"

        async with transaction(factory) as s:
            await auth_service.validate_session(s, tok_new, settings, factory, transport="native")
            await auth_service.validate_session(s, tok_dev2, settings, factory, transport="native")

        # Concurrent logout wins retirement before replacement -> fails 401, no new session issued
        paused_before_rot = asyncio.Event()
        resume_rot = asyncio.Event()
        orig_rotate = session_repo.rotate_owned_session_atomically
        rot_task: asyncio.Task[str] | None = None

        async def paused_rotate(*args: Any, **kwargs: Any) -> bool:
            if asyncio.current_task() is rot_task:
                paused_before_rot.set()
                await asyncio.wait_for(resume_rot.wait(), timeout=_BOUNDED_WAIT_SECONDS)
            return await orig_rotate(*args, **kwargs)

        async def do_replacement() -> str:
            try:
                async with transaction(factory) as s:
                    await auth_service.login(
                        s,
                        LoginRequest(
                            email=rot_email, password="StrongPassword123!", client_type="native"
                        ),
                        settings,
                        factory,
                        client_type="native",
                        native_rotation_token=tok_new,
                        is_secure_transport=True,
                    )
                return "issued"
            except AppError as exc:
                return exc.code

        async def do_concurrent_logout() -> None:
            try:
                await asyncio.wait_for(paused_before_rot.wait(), timeout=_BOUNDED_WAIT_SECONDS)
                async with transaction(factory) as s:
                    await auth_service.logout(s, sess_new.id)
            finally:
                resume_rot.set()

        with patch(
            "app.services.auth_service.session_repo.rotate_owned_session_atomically",
            paused_rotate,
        ):
            rot_task = asyncio.create_task(do_replacement())
            out_task = asyncio.create_task(do_concurrent_logout())
            rot_res, _ = await _run_bounded_race(
                [rot_task, out_task],
                [paused_before_rot, resume_rot],
            )

        assert rot_res == "INVALID_ROTATION_CREDENTIAL"

        # Case 18: Seed Web + Native sessions on fresh user, suspend, reactivate -> stay revoked
        rev_email = f"rev_{uuid4().hex[:10]}@example.com"
        async with transaction(factory) as s:
            rev_user = await auth_service.signup(
                s,
                SignupRequest(
                    email=rev_email,
                    password="StrongPassword123!",
                    role="tenant",
                    full_name="Revival User",
                    **ACCEPTED_POLICIES,
                ),
            )
        async with transaction(factory) as s:
            web_tok, _, _ = await auth_service.login(
                s,
                LoginRequest(email=rev_email, password="StrongPassword123!", client_type="web"),
                settings,
                factory,
                client_type="web",
            )
            nat_tok, _, _ = await auth_service.login(
                s,
                LoginRequest(email=rev_email, password="StrongPassword123!", client_type="native"),
                settings,
                factory,
                client_type="native",
                is_secure_transport=True,
            )
        async with transaction(factory) as s:
            revoked = await auth_service.transition_user_status_and_revoke_sessions(
                s, rev_user.id, "suspended", "account_suspended"
            )
            assert revoked == 2
        async with transaction(factory) as s:
            await auth_service.transition_user_status_and_revoke_sessions(
                s, rev_user.id, "active", "reactivated"
            )
        for tok, tr in ((web_tok, "web"), (nat_tok, "native")):
            with pytest.raises(AppError) as err:
                async with transaction(factory) as s:
                    await auth_service.validate_session(s, tok, settings, factory, transport=tr)
            assert err.value.code == "SESSION_REVOKED"

        # Case 16: Activity update vs logout race on fresh session
        async with transaction(factory) as s:
            race_tok, _, race_sess = await auth_service.login(
                s,
                LoginRequest(email=rev_email, password="StrongPassword123!", client_type="native"),
                settings,
                factory,
                client_type="native",
                is_secure_transport=True,
            )

        paused_before_slide = asyncio.Event()
        resume_slide = asyncio.Event()
        orig_slide = session_repo.update_session_activity
        val_task: asyncio.Task[str] | None = None

        async def paused_slide(*args: Any, **kwargs: Any) -> bool:
            if asyncio.current_task() is val_task:
                paused_before_slide.set()
                await asyncio.wait_for(resume_slide.wait(), timeout=_BOUNDED_WAIT_SECONDS)
            return await orig_slide(*args, **kwargs)

        async def do_validate_race() -> str:
            try:
                async with transaction(factory) as s:
                    await auth_service.validate_session(
                        s, race_tok, settings, factory, transport="native"
                    )
                return "validated"
            except AppError as exc:
                return exc.code

        async def do_logout_race() -> None:
            try:
                await asyncio.wait_for(paused_before_slide.wait(), timeout=_BOUNDED_WAIT_SECONDS)
                async with transaction(factory) as s:
                    await auth_service.logout(s, race_sess.id)
            finally:
                resume_slide.set()

        with patch("app.services.auth_service.session_repo.update_session_activity", paused_slide):
            val_task = asyncio.create_task(do_validate_race())
            logout_task = asyncio.create_task(do_logout_race())
            v_res, _ = await _run_bounded_race(
                [val_task, logout_task],
                [paused_before_slide, resume_slide],
            )
        assert v_res == "SESSION_REVOKED"
    finally:
        await engine.dispose()


async def test_pg_17_pooled_connection_identity_no_leak_before_reinit() -> None:
    """Case 17: Single-connection pool clears app.user_id/app.role after commit and rollback."""
    db_url, db_name = _postgres_env_or_skip()
    url, connect_args = _engine_url_and_connect_args(db_url)
    single_engine = create_async_engine(url, pool_size=1, max_overflow=0, connect_args=connect_args)
    single_factory = async_sessionmaker(single_engine, expire_on_commit=False)
    try:
        async with single_engine.connect() as conn:
            await verify_test_connection(conn, db_name)

        uid = uuid4()
        async with transaction(single_factory, user_id=uid, role="tenant"):
            pass

        async with single_engine.connect() as raw_conn:
            leaked_uid = await raw_conn.scalar(text("SELECT current_setting('app.user_id', true)"))
            leaked_role = await raw_conn.scalar(text("SELECT current_setting('app.role', true)"))
            assert leaked_uid in (None, "")
            assert leaked_role in (None, "")

        with pytest.raises(RuntimeError):
            async with transaction(single_factory, user_id=uid, role="owner"):
                raise RuntimeError("force rollback")

        async with single_engine.connect() as raw_conn:
            leaked_uid2 = await raw_conn.scalar(text("SELECT current_setting('app.user_id', true)"))
            leaked_role2 = await raw_conn.scalar(text("SELECT current_setting('app.role', true)"))
            assert leaked_uid2 in (None, "")
            assert leaked_role2 in (None, "")
    finally:
        await single_engine.dispose()
