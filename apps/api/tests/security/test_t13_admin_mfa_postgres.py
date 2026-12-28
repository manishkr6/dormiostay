"""Mandatory T-13 PostgreSQL RLS, concurrency, and Admin MFA integration tests."""

from __future__ import annotations

import asyncio
import os
import subprocess
import sys
from collections.abc import Awaitable, Callable, Coroutine
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Any
from unittest.mock import patch
from uuid import uuid4

import pytest
from fastapi import Depends
from httpx import ASGITransport, AsyncClient
from pydantic import AnyHttpUrl
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.permissions import require_admin
from app.core.rate_limit import clear_in_memory_rate_limits_sync
from app.core.security import hash_password, hash_session_token
from app.core.totp import compute_totp_code
from app.db.models import User
from app.db.session import (
    create_engine,
    get_session,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.services import auth_service
from scripts.create_admin import bootstrap_admin

API_DIR = Path(__file__).resolve().parents[2]
_TOTP_KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
_CSRF_KEY = "T13-Postgres-Integration-Csrf-Key-32-Chars!!"

pytestmark = pytest.mark.anyio


def _require_pg_env() -> tuple[str, str, str]:
    if os.environ.get("T06_POSTGRES_TEST") != "1":
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    app_url = os.environ.get("TEST_DATABASE_URL", "")
    approved = os.environ.get("TEST_DATABASE_NAME", "")
    direct_url = os.environ.get("DATABASE_URL_DIRECT", "")
    target = validate_test_url(app_url, approved)
    if target.username != "dormiostay_app":
        raise RuntimeError("T-13 PostgreSQL tests require the restricted dormiostay_app role.")
    if not direct_url:
        raise RuntimeError("DATABASE_URL_DIRECT is required for T-13 migration tests.")
    owner = validate_test_url(direct_url, approved)
    if owner.username != "neondb_owner" or (owner.host, owner.port or 5432) != (
        target.host,
        target.port or 5432,
    ):
        raise RuntimeError("Migration owner must target the same disposable PostgreSQL service.")
    return (
        target.render_as_string(hide_password=False),
        approved,
        owner.render_as_string(hide_password=False),
    )


def _pg_settings(app_url: str, *, auth_enabled: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        rate_limit_enabled=False,
        app_env="development",
        database_url=app_url,
        frontend_origin=AnyHttpUrl("http://localhost:3000"),
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key=_CSRF_KEY,
        totp_encryption_key=_TOTP_KEY,
    )


async def test_pg_t13_01_schema_rls_grants_and_migration_reversibility() -> None:
    """Verify 0004 RLS/FORCE/grants on admin_mfa* tables, system-only isolation, and migration."""
    app_url, approved, direct_url = _require_pg_env()

    app_engine = create_engine(app_url)
    owner_engine = create_engine(direct_url)
    try:
        async with app_engine.connect() as conn:
            await verify_test_connection(conn, approved)

        factory = async_sessionmaker(app_engine, class_=AsyncSession, expire_on_commit=False)

        async with verified_transaction(factory, role="system") as s:
            # 1. Verify user_sessions.mfa_verified_at and ENABLE+FORCE RLS on 3 new tables
            col_exists = await s.scalar(
                text(
                    "SELECT count(*) FROM information_schema.columns "
                    "WHERE table_schema='public' AND table_name='user_sessions' "
                    "AND column_name='mfa_verified_at'"
                )
            )
            assert col_exists == 1

            for tbl in ("admin_mfa", "admin_recovery_codes", "admin_mfa_challenges"):
                rls = (
                    await s.execute(
                        text(
                            "SELECT relrowsecurity, relforcerowsecurity "
                            "FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=:t"
                        ),
                        {"t": tbl},
                    )
                ).one()
                assert rls[0] is True and rls[1] is True

                cmds = (
                    (
                        await s.execute(
                            text(
                                "SELECT cmd FROM pg_policies "
                                "WHERE schemaname='public' AND tablename=:t ORDER BY cmd"
                            ),
                            {"t": tbl},
                        )
                    )
                    .scalars()
                    .all()
                )
                assert sorted(cmds) == ["INSERT", "SELECT", "UPDATE"]

                # dormiostay_app has SELECT, INSERT, UPDATE but NOT DELETE
                privs = (
                    (
                        await s.execute(
                            text(
                                "SELECT privilege_type FROM information_schema.role_table_grants "
                                "WHERE grantee='dormiostay_app' AND table_schema='public' "
                                "AND table_name=:t"
                            ),
                            {"t": tbl},
                        )
                    )
                    .scalars()
                    .all()
                )
                assert set(privs) == {"SELECT", "INSERT", "UPDATE"}

        async with owner_engine.connect() as conn:
            await verify_test_connection(conn, approved)
            assert await conn.scalar(
                text(
                    "SELECT current_user=session_user AND "
                    "current_user=pg_get_userbyid(relowner) FROM pg_class WHERE "
                    "oid='public.users'::regclass"
                )
            )
            assert (
                await conn.scalar(text("SELECT version_num FROM alembic_version"))
                == "0004_admin_mfa"
            )
        bootstrap_url = validate_test_url(os.environ["ADMIN_BOOTSTRAP_DATABASE_URL"], approved)
        runtime_url = validate_test_url(app_url, approved)
        assert (bootstrap_url.host, bootstrap_url.port or 5432, bootstrap_url.username) == (
            runtime_url.host,
            runtime_url.port or 5432,
            "dormiostay_bootstrap",
        )
        bootstrap_engine = create_engine(bootstrap_url.render_as_string(hide_password=False))
        try:
            async with bootstrap_engine.connect() as conn:
                await verify_test_connection(conn, approved)
                assert await conn.scalar(
                    text("SELECT current_user=session_user AND current_user='dormiostay_bootstrap'")
                )
        finally:
            await bootstrap_engine.dispose()

        bootstrap_password = "UnitTestBootstrapOnly#26"
        initial_email = f"{uuid4()}@example.invalid"

        async def fail_audit(tx: AsyncSession, event: object) -> None:
            await tx.execute(text("SELECT 1/0"))

        with (
            patch("scripts.create_admin.admin_mfa_repo.append_audit", fail_audit),
            pytest.raises(DBAPIError),
        ):
            await bootstrap_admin(initial_email, bootstrap_password)
        async with system_transaction(factory) as tx:
            assert (
                await tx.scalar(
                    text("SELECT count(*) FROM users WHERE email=:e"), {"e": initial_email}
                )
                == 0
            )
        results = await asyncio.wait_for(
            asyncio.gather(
                bootstrap_admin(initial_email, bootstrap_password),
                bootstrap_admin(f"{uuid4()}@example.invalid", bootstrap_password),
                return_exceptions=True,
            ),
            10,
        )
        assert sum(result is None for result in results) == 1
        assert (
            sum(
                isinstance(result, RuntimeError) and "already exists" in str(result)
                for result in results
            )
            == 1
        )
        async with system_transaction(factory) as tx:
            initial_admin = (
                await tx.execute(
                    text(
                        "SELECT id FROM users WHERE role='admin' AND status='active' AND "
                        "email_verified_at IS NOT NULL AND password_hash LIKE '$argon2id$%'"
                    )
                )
            ).scalar_one()
        async with verified_transaction(factory, initial_admin, "admin") as tx:
            assert (
                await tx.scalar(
                    text(
                        "SELECT count(*) FROM audit_logs WHERE actor_id=:u "
                        "AND action='admin_bootstrap_created'"
                    ),
                    {"u": initial_admin},
                )
                == 1
            )
        async with system_transaction(factory) as s:
            uid = uuid4()
            await s.execute(
                text("INSERT INTO users(id,email,password_hash) VALUES (:u,:e,'fixture')"),
                {"u": uid, "e": f"{uid}@example.invalid"},
            )
            await s.execute(text("INSERT INTO admin_mfa(user_id) VALUES (:u)"), {"u": uid})
            await s.execute(
                text(
                    "INSERT INTO admin_recovery_codes(user_id,code_hash) VALUES (:u,repeat('a',64))"
                ),
                {"u": uid},
            )
            await s.execute(
                text(
                    "INSERT INTO "
                    "admin_mfa_challenges(user_id,token_hash,purpose,expires_at) VALUES "
                    "(:u,:h,'login',now())"
                ),
                {"u": uid, "h": uuid4().hex + uuid4().hex},
            )
        # 2. Non-system roles (guest, tenant, admin) see 0 rows and cannot write to MFA tables
        fake_uid = uuid4()
        for bad_role, actor_id in (
            ("guest", None),
            ("tenant", fake_uid),
            ("admin", fake_uid),
            ("worker", None),
            ("owner", fake_uid),
        ):
            async with verified_transaction(factory, user_id=actor_id, role=bad_role) as s:  # type: ignore[arg-type]
                for tbl in ("admin_mfa", "admin_recovery_codes", "admin_mfa_challenges"):
                    assert (await s.execute(text(f"SELECT id FROM {tbl}"))).all() == []
                    assert not await s.scalar(
                        text(
                            "SELECT has_table_privilege(current_user,:t,'DELETE') OR "
                            "has_table_privilege(current_user,:t,'TRUNCATE') OR EXISTS "
                            "(SELECT 1 FROM pg_class c, aclexplode(c.relacl) a WHERE "
                            "c.oid=to_regclass(:t) AND a.grantee=0)"
                        ),
                        {"t": tbl},
                    )
                with pytest.raises(DBAPIError) as exc_del:
                    await s.execute(text("DELETE FROM admin_mfa"))
                assert getattr(exc_del.value.orig, "sqlstate", None) == "42501"
                await s.rollback()

        # 3. Migration reversibility: downgrade 0003_row_level_security -> upgrade 0004_admin_mfa
        def migrate(action: str, revision: str) -> None:
            subprocess.run(
                [sys.executable, "-m", "alembic", action, revision],
                cwd=API_DIR,
                check=True,
                timeout=30,
            )

        migrate("downgrade", "0003_row_level_security")
        try:
            async with owner_engine.connect() as conn:
                assert await conn.scalar(text("SELECT to_regclass('public.admin_mfa') IS NULL"))
                assert (
                    await conn.scalar(text("SELECT count(*) FROM users WHERE id=:u"), {"u": uid})
                    == 1
                )
        finally:
            migrate("upgrade", "0004_admin_mfa")
        async with owner_engine.begin() as conn:
            await verify_test_connection(conn, approved)
            assert await conn.scalar(
                text("SELECT current_user=session_user AND current_user='neondb_owner'")
            )
            await conn.execute(
                text(
                    "GRANT SELECT, INSERT, UPDATE ON TABLE "
                    "admin_mfa, admin_recovery_codes, admin_mfa_challenges TO dormiostay_app;"
                )
            )
    finally:
        await app_engine.dispose()
        await owner_engine.dispose()


async def test_pg_t13_02_admin_mfa_lifecycle_replay_and_rls_context() -> None:
    """Verify full HTTP Admin MFA flow, replay protection, recovery single-use, and RLS."""
    app_url, approved, _ = _require_pg_env()
    clear_in_memory_rate_limits_sync()
    settings = _pg_settings(app_url)
    app = create_app(settings=settings)
    app.dependency_overrides[get_settings] = lambda: settings
    engine = create_engine(app_url)
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    app.state.database_engine = engine

    @app.get("/test/t13/context")
    async def context(
        user: Annotated[User, Depends(require_admin)],
        session: Annotated[AsyncSession, Depends(get_session)],
    ) -> dict[str, str]:
        assert await session.scalar(text("SELECT current_setting('app.role')")) == "admin"
        assert await session.scalar(text("SELECT current_setting('app.user_id')")) == str(user.id)
        assert set(
            (await session.execute(text("SELECT * FROM admin_email_outbox_status LIMIT 0"))).keys()
        ) == {"id", "status"}
        assert not (await session.execute(text("SELECT id FROM admin_mfa"))).all()
        return {"role": user.role}

    admin_email = f"t13admin_{uuid4().hex[:8]}@dormiostay.in"
    admin_pwd = "AdminPgStrong#2026"

    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, approved)
        async with factory() as checked:
            await verify_runtime_role(checked)
        async with system_transaction(factory) as s:
            admin = User(
                email=admin_email,
                password_hash=hash_password(admin_pwd),
                role="admin",
                status="active",
                email_verified_at=datetime.now(UTC),
            )
            s.add(admin)
            await s.flush()
            admin_id = admin.id

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://localhost:3000") as client:
            r_csrf = await client.get("/api/v1/auth/csrf")
            assert r_csrf.status_code == 200
            hdrs = {"Origin": "http://localhost:3000", "X-CSRF-Token": r_csrf.json()["token"]}

            r_login = await client.post(
                "/api/v1/auth/admin/login",
                json={"email": admin_email, "password": admin_pwd},
                headers=hdrs,
            )
            assert r_login.status_code == 200
            assert r_login.json()["mfa_enrolled"] is False

            # Pre-MFA cannot access /admin/session
            assert (await client.get("/api/v1/auth/admin/session")).status_code == 401

            r_setup = await client.post("/api/v1/auth/admin/mfa/setup", json={}, headers=hdrs)
            assert r_setup.status_code == 200
            secret = r_setup.json()["secret"]

            step = int(datetime.now(UTC).timestamp()) // 30
            code = compute_totp_code(secret, step)
            r_enable = await client.post(
                "/api/v1/auth/admin/mfa/enable", json={"code": code}, headers=hdrs
            )
            assert r_enable.status_code == 200
            recovery_codes = r_enable.json()["recovery_codes"]
            assert len(recovery_codes) == 10

            # Now MFA-verified Web admin succeeds on /admin/session
            r_adm = await client.get("/api/v1/auth/admin/session")
            assert r_adm.status_code == 200
            assert r_adm.json()["role"] == "admin"
            assert (await client.get("/test/t13/context")).json() == {"role": "admin"}

            # Native Bearer with same cookie-free header is rejected
            sess_cookie = client.cookies.get(settings.session_cookie_name)
            assert sess_cookie is not None
            async with AsyncClient(transport=transport, base_url="https://localhost:3000") as nat:
                r_nat = await nat.get(
                    "/api/v1/auth/admin/session",
                    headers={"Authorization": f"Bearer {sess_cookie}"},
                )
                assert r_nat.status_code == 403
                assert r_nat.json()["error"]["code"] == "ADMIN_NATIVE_ACCESS_DISALLOWED"

            # Logout and test recovery code single-use
            r_csrf2 = await client.get("/api/v1/auth/csrf")
            hdrs2 = {"Origin": "http://localhost:3000", "X-CSRF-Token": r_csrf2.json()["token"]}
            assert (await client.post("/api/v1/auth/logout", headers=hdrs2)).status_code == 200

            r_csrf3 = await client.get("/api/v1/auth/csrf")
            hdrs3 = {"Origin": "http://localhost:3000", "X-CSRF-Token": r_csrf3.json()["token"]}
            r_login2 = await client.post(
                "/api/v1/auth/admin/login",
                json={"email": admin_email, "password": admin_pwd},
                headers=hdrs3,
            )
            assert r_login2.status_code == 200

            # TOTP replay blocked
            r_rep = await client.post(
                "/api/v1/auth/admin/mfa/verify", json={"code": code}, headers=hdrs3
            )
            assert r_rep.status_code == 401

            # Recovery code works once
            r_rec = await client.post(
                "/api/v1/auth/admin/mfa/verify",
                json={"code": recovery_codes[0]},
                headers=hdrs3,
            )
            assert r_rec.status_code == 200
            assert (await client.get("/api/v1/auth/admin/session")).status_code == 200

            session_csrf = (await client.get("/api/v1/auth/csrf")).json()["token"]
            assert (
                await client.post(
                    "/api/v1/auth/logout", headers={**hdrs, "X-CSRF-Token": session_csrf}
                )
            ).status_code == 200
            anon = (await client.get("/api/v1/auth/csrf")).json()["token"]
            hdrs = {**hdrs, "X-CSRF-Token": anon}
            assert (
                await client.post(
                    "/api/v1/auth/admin/login",
                    json={"email": admin_email, "password": admin_pwd},
                    headers=hdrs,
                )
            ).status_code == 200
            assert (
                await client.post("/api/v1/auth/admin/mfa/setup", json={}, headers=hdrs)
            ).status_code == 401
            assert (
                await client.post(
                    "/api/v1/auth/admin/mfa/verify", json={"code": recovery_codes[0]}, headers=hdrs
                )
            ).status_code == 401
            assert (
                await client.post(
                    "/api/v1/auth/admin/mfa/verify", json={"code": recovery_codes[1]}, headers=hdrs
                )
            ).status_code == 200

            # A session that has ended does not block the next sign-in in the same browser.
            for number, (column, reason) in enumerate(
                (("expires_at", "idle_expiry"), ("revoked_at", "test_revoked")), start=2
            ):
                old_cookie = client.cookies.get(settings.session_cookie_name)
                assert old_cookie is not None
                old = {"h": hash_session_token(old_cookie)}
                credentials = {"email": admin_email, "password": admin_pwd}
                live = {
                    **hdrs,
                    "X-CSRF-Token": (await client.get("/api/v1/auth/csrf")).json()["token"],
                }
                r_live = await client.post(
                    "/api/v1/auth/admin/login", json=credentials, headers=live
                )
                assert r_live.status_code == 400
                assert r_live.json()["error"]["code"] == "AMBIGUOUS_CREDENTIALS"
                assert (await client.get("/api/v1/auth/admin/session")).status_code == 200

                ended = {**old, "past": datetime.now(UTC) - timedelta(minutes=1)}
                if column == "revoked_at":
                    ended["reason"] = reason
                extra = ", revocation_reason = :reason" if column == "revoked_at" else ""
                async with system_transaction(factory) as s:
                    await s.execute(
                        text(
                            f"UPDATE user_sessions SET {column} = :past{extra} "
                            "WHERE token_hash = :h"
                        ),
                        ended,
                    )
                r_anon = await client.get("/api/v1/auth/csrf")
                hdrs = {**hdrs, "X-CSRF-Token": r_anon.json()["token"]}
                assert hdrs["X-CSRF-Token"].startswith("anon.")
                r_again = await client.post(
                    "/api/v1/auth/admin/login", json=credentials, headers=hdrs
                )
                assert r_again.status_code == 200, r_again.text
                r_code = await client.post(
                    "/api/v1/auth/admin/mfa/verify",
                    json={"code": "AAAA-AAAA-AAAA-AAAA"},
                    headers=hdrs,
                )
                assert r_code.status_code == 401
                for response in (r_anon, r_again, r_code):
                    assert not any(
                        value.startswith(f"{settings.session_cookie_name}=")
                        for value in response.headers.get_list("set-cookie")
                    )
                r_code = await client.post(
                    "/api/v1/auth/admin/mfa/verify",
                    json={"code": recovery_codes[number]},
                    headers=hdrs,
                )
                assert r_code.status_code == 200, r_code.text
                assert client.cookies.get(settings.session_cookie_name) != old_cookie
                assert (await client.get("/api/v1/auth/admin/session")).status_code == 200
                async with system_transaction(factory) as s:
                    stored = await s.scalar(
                        text(
                            "SELECT revocation_reason FROM user_sessions "
                            "WHERE token_hash = :h AND revoked_at IS NOT NULL"
                        ),
                        old,
                    )
                assert stored == reason

            # Suspending admin revokes sessions and denies /admin/session
            async with system_transaction(factory) as s:
                await auth_service.transition_user_status_and_revoke_sessions(
                    s, admin_id, "suspended", "admin_suspended"
                )
            assert (await client.get("/api/v1/auth/admin/session")).status_code == 401
    finally:
        await engine.dispose()


async def _commit_before_denial(
    factory: async_sessionmaker[AsyncSession],
    first: Callable[[AsyncSession], Awaitable[Any]],
    second: Callable[[], Coroutine[Any, Any, Any]],
    expected: str,
) -> None:
    contender: asyncio.Task[Any] | None = None
    try:
        async with asyncio.timeout(10):
            async with system_transaction(factory) as winner:
                await first(winner)
                holder = await winner.scalar(text("SELECT pg_backend_pid()"))
                contender = asyncio.create_task(second())
                async with system_transaction(factory) as observer:
                    while not await observer.scalar(
                        text(
                            "SELECT EXISTS (SELECT FROM pg_locks WHERE NOT granted AND "
                            ":holder = ANY(pg_blocking_pids(pid)))"
                        ),
                        {"holder": holder},
                    ):
                        if contender.done():
                            pytest.fail("Contender completed before winner committed")
                        await asyncio.sleep(0.01)
            with pytest.raises(AppError) as rejected:
                await contender
            assert rejected.value.code == expected
    finally:
        if contender is not None:
            contender.cancel()
            await asyncio.gather(contender, return_exceptions=True)


async def test_pg_t13_03_concurrent_mfa_verification_and_rollback() -> None:
    """Verify concurrent MFA challenge/recovery-code race and rollback safety."""
    from app.services import admin_mfa_service

    app_url, approved, _ = _require_pg_env()
    settings = _pg_settings(app_url)
    engine = create_engine(app_url)
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    admin_email = f"t13race_{uuid4().hex[:8]}@dormiostay.in"
    admin_pwd = "AdminRaceStrong#2026"

    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, approved)
        async with factory() as checked:
            await verify_runtime_role(checked)
        async with system_transaction(factory) as s:
            admin = User(
                email=admin_email,
                password_hash=hash_password(admin_pwd),
                role="admin",
                status="active",
                email_verified_at=datetime.now(UTC),
            )
            s.add(admin)
            await s.flush()
            admin_id = admin.id

        # 1. Login -> setup -> enable
        async with system_transaction(factory) as s:
            _, _, ch1, _ = await admin_mfa_service.admin_login(
                s, email=admin_email, password=admin_pwd, settings=settings, session_factory=factory
            )
        async with system_transaction(factory) as s:
            _, secret = await admin_mfa_service.setup_totp(
                s, settings=settings, raw_challenge_token=ch1
            )
        step = int(datetime.now(UTC).timestamp()) // 30
        async with system_transaction(factory) as s:
            _, active_token, _, _, recovery_codes = await admin_mfa_service.enable_totp(
                s,
                code=compute_totp_code(secret, step),
                settings=settings,
                raw_challenge_token=ch1,
            )

        # 2. Create login challenge and test rollback leaves it unconsumed
        async with system_transaction(factory) as s:
            _, _, ch2, _ = await admin_mfa_service.admin_login(
                s, email=admin_email, password=admin_pwd, settings=settings, session_factory=factory
            )

        with pytest.raises(DBAPIError) as failed:
            async with verified_transaction(factory, role="system") as s:
                await admin_mfa_service.verify_mfa_challenge(
                    s,
                    raw_challenge_token=ch2,
                    code=recovery_codes[0],
                    settings=settings,
                )
                await s.execute(text("SELECT 1/0"))
        assert getattr(failed.value.orig, "sqlstate", None) == "22012"
        async with system_transaction(factory) as observer:
            assert (
                await observer.scalar(
                    text("SELECT count(*) FROM user_sessions WHERE user_id=:u"), {"u": admin_id}
                )
                == 1
            )
            assert (
                await observer.scalar(
                    text(
                        "SELECT count(*) FROM admin_mfa_challenges WHERE user_id=:u AND "
                        "consumed_at IS NULL"
                    ),
                    {"u": admin_id},
                )
                == 1
            )
            assert (
                await observer.scalar(
                    text(
                        "SELECT count(*) FROM admin_recovery_codes WHERE user_id=:u AND "
                        "used_at IS NOT NULL"
                    ),
                    {"u": admin_id},
                )
                == 0
            )

        # 3. Race two concurrent verifications using the same challenge and recovery code
        async def _attempt() -> str:
            async with verified_transaction(factory, role="system") as s:
                _, raw_tok, _, _ = await admin_mfa_service.verify_mfa_challenge(
                    s,
                    raw_challenge_token=ch2,
                    code=recovery_codes[0],
                    settings=settings,
                )
                return raw_tok

        await _commit_before_denial(
            factory,
            lambda s: admin_mfa_service.verify_mfa_challenge(
                s, raw_challenge_token=ch2, code=recovery_codes[0], settings=settings
            ),
            _attempt,
            "MFA_CHALLENGE_INVALID",
        )

        # Verify independent persisted state: 1 consumed challenge, 1 used recovery code
        async with verified_transaction(factory, role="system") as s:
            used_codes = await s.scalar(
                text(
                    "SELECT count(*) FROM admin_recovery_codes "
                    "WHERE user_id = :uid AND used_at IS NOT NULL"
                ),
                {"uid": admin_id},
            )
            assert used_codes == 1
            assert (
                await s.scalar(
                    text("SELECT count(*) FROM user_sessions WHERE user_id=:u"), {"u": admin_id}
                )
                == 2
            )
            assert (
                await s.scalar(
                    text(
                        "SELECT count(*) FROM admin_mfa_challenges WHERE user_id=:u AND "
                        "consumed_at IS NULL"
                    ),
                    {"u": admin_id},
                )
                == 0
            )

        async def new_challenge() -> str:
            async with system_transaction(factory) as tx:
                _, _, token, _ = await admin_mfa_service.admin_login(
                    tx,
                    email=admin_email,
                    password=admin_pwd,
                    settings=settings,
                    session_factory=factory,
                )
                return token

        async def use_pending() -> None:
            async with system_transaction(factory) as tx:
                await admin_mfa_service.verify_mfa_challenge(
                    tx, raw_challenge_token=pending, code=recovery_codes[1], settings=settings
                )

        pending = await new_challenge()
        # Use the next accepted step so enrollment's consumed step cannot match.
        next_step = max(step + 1, int(datetime.now(UTC).timestamp()) // 30)
        with pytest.raises(DBAPIError) as abort:
            async with system_transaction(factory) as tx:
                await admin_mfa_service.verify_mfa_challenge(
                    tx,
                    raw_challenge_token=pending,
                    code=compute_totp_code(secret, next_step),
                    settings=settings,
                )
                await tx.execute(text("SELECT 1/0"))
        assert getattr(abort.value.orig, "sqlstate", None) == "22012"
        async with system_transaction(factory) as tx:
            assert (
                await tx.scalar(
                    text("SELECT last_used_step FROM admin_mfa WHERE user_id=:u"), {"u": admin_id}
                )
                == step
            )
            assert (
                await tx.scalar(
                    text("SELECT count(*) FROM user_sessions WHERE user_id=:u"), {"u": admin_id}
                )
                == 2
            )
            assert (
                await tx.scalar(
                    text(
                        "SELECT count(*) FROM admin_mfa_challenges WHERE user_id=:u "
                        "AND consumed_at IS NULL"
                    ),
                    {"u": admin_id},
                )
                == 1
            )
        replacements: list[str] = []

        async def rotate_codes(tx: AsyncSession) -> str:
            _, replacement, _, _, _ = await admin_mfa_service.regenerate_recovery_codes(
                tx, session_token=active_token, current_password=admin_pwd, settings=settings
            )
            replacements.append(replacement)
            return replacement

        async def rotate_again() -> None:
            async with system_transaction(factory) as tx:
                await rotate_codes(tx)

        await _commit_before_denial(factory, rotate_codes, rotate_again, "MFA_REQUIRED")
        async with system_transaction(factory) as tx:
            assert (
                await tx.scalar(
                    text(
                        "SELECT count(*) FROM user_sessions WHERE user_id=:u AND revoked_at IS NULL"
                    ),
                    {"u": admin_id},
                )
                == 1
            )
            assert (
                await tx.scalar(
                    text(
                        "SELECT count(*) FROM admin_recovery_codes "
                        "WHERE user_id=:u AND used_at IS NULL"
                    ),
                    {"u": admin_id},
                )
                == 10
            )

        assert len(replacements) == 1
        with pytest.raises(AppError) as retired:
            await use_pending()
        assert retired.value.code == "MFA_CHALLENGE_INVALID"
        pending = await new_challenge()
        async with system_transaction(factory) as tx:
            _, next_secret = await admin_mfa_service.setup_totp(
                tx, session_token=replacements[0], current_password=admin_pwd, settings=settings
            )

        async def rotate_secret(tx: AsyncSession) -> None:
            await admin_mfa_service.enable_totp(
                tx,
                session_token=replacements[0],
                code=compute_totp_code(next_secret, int(datetime.now(UTC).timestamp()) // 30),
                settings=settings,
            )

        await _commit_before_denial(factory, rotate_secret, use_pending, "MFA_CHALLENGE_INVALID")

        for account_status in ("suspended", "banned"):
            pending = await new_challenge()

            async def disable(tx: AsyncSession, new_status: str = account_status) -> int:
                return await auth_service.transition_user_status_and_revoke_sessions(
                    tx, admin_id, new_status, new_status
                )

            await _commit_before_denial(factory, disable, use_pending, "MFA_CHALLENGE_INVALID")
            async with system_transaction(factory) as tx:
                assert (
                    await tx.scalar(
                        text(
                            "SELECT count(*) FROM user_sessions "
                            "WHERE user_id=:u AND revoked_at IS NULL"
                        ),
                        {"u": admin_id},
                    )
                    == 0
                )
                await auth_service.transition_user_status_and_revoke_sessions(
                    tx, admin_id, "active", "restore"
                )

        pending = await new_challenge()
        await _commit_before_denial(
            factory,
            lambda tx: auth_service.update_password_and_revoke_sessions(
                tx, admin_id, hash_password("DifferentStrong#2026")
            ),
            use_pending,
            "MFA_CHALLENGE_INVALID",
        )
        async with system_transaction(factory) as tx:
            assert (
                await tx.scalar(
                    text("SELECT count(*) FROM user_sessions WHERE user_id=:u"), {"u": admin_id}
                )
                == 4
            )
    finally:
        await engine.dispose()
