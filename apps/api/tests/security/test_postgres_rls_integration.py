"""Mandatory real PostgreSQL RLS, least-privilege, and connection-isolation tests (T-12)."""

from __future__ import annotations

import asyncio
import os
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings, get_settings
from app.core.rate_limit import reset_rate_limit_state
from app.db.session import (
    Role,
    create_engine,
    get_session_factory,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
    worker_transaction,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.auth import SignupRequest
from app.services import auth_service, email_worker
from tests.integration import test_t11_password_reset_postgres as reset_checks
from tests.integration.test_t10_email_verification_postgres import _extract_token_from_html
from tests.support import ACCEPTED_POLICIES

# CI runs this suite before 0016_policy_acceptances.
pytestmark = [pytest.mark.anyio, pytest.mark.usefixtures("stub_policy_acceptance_write")]

GOVERNED_TABLES = (
    "users",
    "user_profiles",
    "user_sessions",
    "email_verification_tokens",
    "password_reset_tokens",
    "email_outbox",
    "locations",
    "institutions",
    "amenities",
    "property_categories",
    "platform_settings",
    "audit_logs",
)
# No application code uses platform_settings, so dormiostay_app receives no privilege on it.
RUNTIME_TABLES = tuple(table for table in GOVERNED_TABLES if table != "platform_settings")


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


def _t12_settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin="https://web.example.test",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_protection_enabled=True,
        csrf_secret_key="pg-t12-csrf-secret-key-at-least-32-bytes",
        rate_limit_enabled=False,
        email_dev_mode=True,
        brevo_webhook_secret="pg-t12-webhook-secret",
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


@asynccontextmanager
async def denied(s: AsyncSession, expected_message: str) -> AsyncIterator[None]:
    """Savepoint isolates the attempted operation and verifies its specific boundary."""
    with pytest.raises(DBAPIError) as exc:
        async with s.begin_nested():
            yield
    assert getattr(exc.value.orig, "sqlstate", None) == "42501"
    assert expected_message in str(exc.value.orig)


async def _check_platform_settings(
    direct_url: str, db_name: str, factory: async_sessionmaker[AsyncSession], admin_id: UUID
) -> None:
    """Prove that the runtime role is denied, then that the table's own policies still hold.

    The policies need a role with table privileges. A temporary one is created, used and rolled
    back inside a single owner transaction, so dormiostay_app never receives them.
    """
    for role in ("admin", "tenant"):
        async with verified_transaction(factory, user_id=admin_id, role=role) as s:
            for statement in (
                "SELECT id FROM platform_settings",
                "INSERT INTO platform_settings(key,value) VALUES ('denied','{}')",
                "UPDATE platform_settings SET value='true'",
            ):
                async with denied(s, "permission denied"):
                    await s.execute(text(statement))

    probe = f"t12_policy_probe_{uuid4().hex}"
    owner = create_async_engine(validate_test_url(direct_url, db_name))
    try:
        async with AsyncSession(owner) as s:
            await verify_test_connection(await s.connection(), db_name)
            await s.execute(text(f"CREATE ROLE {probe} NOLOGIN NOSUPERUSER NOBYPASSRLS"))
            await s.execute(text(f"GRANT USAGE ON SCHEMA public TO {probe}"))
            await s.execute(
                text(f"GRANT SELECT, INSERT, UPDATE ON public.platform_settings TO {probe}")
            )
            await s.execute(text(f"SET LOCAL ROLE {probe}"))

            async def context(user_id: str, role: str) -> None:
                await s.execute(
                    text(
                        "SELECT set_config('app.user_id', :u, true), "
                        "set_config('app.role', :r, true)"
                    ).bindparams(u=user_id, r=role)
                )

            await context(str(admin_id), "admin")
            insert = text("INSERT INTO platform_settings(key,value) VALUES (:k,'{}')")
            update = text("UPDATE platform_settings SET value='true' WHERE id=:id RETURNING id")
            visible = text("SELECT count(*) FROM platform_settings WHERE id=:id")
            key = uuid4().hex
            await s.execute(insert, {"k": key})
            setting = await s.scalar(
                text("SELECT id FROM platform_settings WHERE key=:k"), {"k": key}
            )
            assert await s.scalar(update, {"id": setting}) == setting
            assert await s.scalar(visible, {"id": setting}) == 1
            for user_id, role in (
                ("", ""),  # The identity left on a reused pooled connection.
                ("", "admin"),
                ("bad", "admin"),
                ("", "guest"),
                ("", "worker"),
                ("", "system"),
                (str(admin_id), "guest"),
                (str(admin_id), "system"),
                (str(admin_id), "worker"),
                (str(admin_id), "account"),
                (str(admin_id), "tenant"),
                (str(admin_id), "owner"),
            ):
                await context(user_id, role)
                assert await s.scalar(visible, {"id": setting}) == 0
                assert (await s.execute(update, {"id": setting})).first() is None
                if (user_id, role) == ("", "system"):  # Bootstrap may insert, but never read.
                    await s.execute(insert, {"k": uuid4().hex})
                    continue
                async with denied(s, "row-level security"):
                    await s.execute(insert, {"k": uuid4().hex})
            await s.rollback()
            assert not await s.scalar(
                text("SELECT count(*) FROM pg_roles WHERE rolname=:r"), {"r": probe}
            )
    finally:
        await owner.dispose()


async def test_pg_t12_01_rls_catalog_role_and_migration_reversibility() -> None:
    db_url, db_name = _postgres_env_or_skip()
    target = validate_test_url(os.environ["DATABASE_URL_DIRECT"], db_name)
    runtime = validate_test_url(db_url, db_name)
    assert (target.host, target.port, target.database) == (
        runtime.host,
        runtime.port,
        runtime.database,
    )
    assert target.username != runtime.username == "dormiostay_app"
    engine, factory = await _setup_pg(db_url, db_name)
    owner = create_async_engine(target)
    marker = uuid4().hex
    try:
        async with owner.begin() as conn:
            await verify_test_connection(conn, db_name)
            assert await conn.scalar(
                text(
                    "SELECT current_user=session_user AND current_user=pg_get_userbyid(relowner) "
                    "FROM pg_class WHERE oid='public.users'::regclass"
                )
            )
            assert (
                await conn.scalar(text("SELECT version_num FROM alembic_version"))
                == "0003_row_level_security"
            )
        async with system_transaction(factory) as s:
            await s.execute(
                text("INSERT INTO users(email,password_hash) VALUES (:e,'fixture')"), {"e": marker}
            )
        acl_query = text(
            "SELECT relname, relacl::text FROM pg_class WHERE "
            "relnamespace='public'::regnamespace AND relname=ANY(:tables) ORDER BY relname"
        )
        async with factory() as s:
            grants = (await s.execute(acl_query, {"tables": list(GOVERNED_TABLES)})).all()
            assert len(grants) == 12
            assert await s.scalar(
                text(
                    "SELECT has_table_privilege(current_user,'admin_email_outbox_status','SELECT')"
                )
            )

        def migrate(action: str, revision: str) -> None:
            subprocess.run(
                [sys.executable, "-m", "alembic", action, revision], check=True, timeout=30
            )

        migrate("downgrade", "0002_email_outbox")
        try:
            async with factory() as s:
                assert (
                    await s.scalar(text("SELECT email FROM users WHERE email=:e"), {"e": marker})
                    == marker
                )
                assert set(
                    await s.scalars(
                        text("SELECT policyname FROM pg_policies WHERE schemaname='public'")
                    )
                ) == {"audit_insert", "audit_admin_read"}
        finally:
            migrate("upgrade", "0003_row_level_security")
        # Recreated view needs its separate read grant, as in a fresh deployment.
        async with owner.begin() as conn:
            await verify_test_connection(conn, db_name)
            await conn.execute(
                text("GRANT SELECT ON public.admin_email_outbox_status TO dormiostay_app")
            )
        async with system_transaction(factory) as s:
            assert (
                await s.scalar(text("SELECT count(*) FROM users WHERE email=:e"), {"e": marker})
                == 1
            )
            assert (await s.execute(acl_query, {"tables": list(GOVERNED_TABLES)})).all() == grants
            catalog = (
                await s.execute(
                    text(
                        "SELECT relname, relrowsecurity AND relforcerowsecurity AS forced FROM "
                        "pg_class WHERE relnamespace='public'::regnamespace AND "
                        "relname=ANY(:tables)"
                    ),
                    {"tables": list(GOVERNED_TABLES)},
                )
            ).all()
            assert len(catalog) == 12 and all(row.forced for row in catalog)
            expected_policies = {
                (table, f"{table}_{cmd}", cmd.upper())
                for table in GOVERNED_TABLES
                for cmd in (
                    ("select", "insert")
                    if table == "audit_logs"
                    else ("select", "insert", "update")
                )
            }
            expected_policies.update(
                {
                    ("email_outbox", "outbox_bootstrap_returning", "SELECT"),
                    ("email_outbox", "outbox_status_projection", "SELECT"),
                }
            )
            policy_rows = await s.execute(
                text(
                    "SELECT tablename,policyname,cmd,permissive,roles FROM pg_policies "
                    "WHERE schemaname='public' AND tablename=ANY(:tables)"
                ),
                {"tables": list(GOVERNED_TABLES)},
            )
            actual = set()
            for row in policy_rows:
                actual.add((row.tablename, row.policyname, row.cmd))
                assert row.permissive == "PERMISSIVE"
                expected_role = (
                    target.username if row.policyname == "outbox_status_projection" else "public"
                )
                assert list(row.roles) == [expected_role]
            assert actual == expected_policies
            for table in GOVERNED_TABLES:
                assert not await s.scalar(
                    text(
                        "SELECT has_table_privilege(current_user, :t, "
                        "'DELETE,TRUNCATE,TRIGGER,REFERENCES')"
                    ),
                    {"t": table},
                )
                async with denied(s, "permission denied"):
                    await s.execute(text(f"DELETE FROM public.{table} WHERE false"))
            assert not await s.scalar(
                text(
                    "SELECT EXISTS (SELECT FROM pg_class c, LATERAL aclexplode(c.relacl) a WHERE "
                    "c.relnamespace='public'::regnamespace AND a.grantee=0 AND "
                    "c.relname=ANY(:tables))"
                ),
                {"tables": list(GOVERNED_TABLES)},
            )
            assert not await s.scalar(
                text(
                    "SELECT EXISTS (SELECT FROM pg_attribute p, LATERAL aclexplode(p.attacl) a "
                    "WHERE a.grantee=0 AND p.attrelid IN (SELECT oid FROM pg_class WHERE "
                    "relnamespace='public'::regnamespace AND relname=ANY(:tables)))"
                ),
                {"tables": list(GOVERNED_TABLES)},
            )
            assert (
                await s.scalar(
                    text(
                        "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace "
                        "AND proname IN ('dormiostay_current_user_id', "
                        "'dormiostay_protect_users_sensitive_columns') "
                        "AND NOT prosecdef AND proowner <> current_user::regrole"
                    )
                )
                == 2
            )
            async with denied(s, "must be owner"):
                await s.execute(text("ALTER TABLE public.users DISABLE ROW LEVEL SECURITY"))
    finally:
        await owner.dispose()
        await engine.dispose()


async def test_pg_t12_02_cross_user_isolation_missing_malformed_and_trigger() -> None:
    """Prove cross-user isolation, fail-closed missing/malformed context, and column trigger."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    settings = _t12_settings(db_url)
    email_a = f"pg-t12-a-{uuid4().hex}@example.com"
    email_b = f"pg-t12-b-{uuid4().hex}@example.com"

    try:
        async with system_transaction(factory) as s:
            user_a = await auth_service.signup(
                s,
                SignupRequest(
                    email=email_a,
                    password="StrongPassword123!",
                    role="tenant",
                    full_name="User A",
                    **ACCEPTED_POLICIES,
                ),
                settings,
            )
            user_b = await auth_service.signup(
                s,
                SignupRequest(
                    email=email_b,
                    password="StrongPassword123!",
                    role="owner",
                    full_name="User B",
                    **ACCEPTED_POLICIES,
                ),
                settings,
            )

        # 1. Missing, empty, malformed, and unsupported context fail closed with 0 rows (no 22P02)
        for guc_uid, guc_role in (
            ("", ""),
            ("", "guest"),
            ("not-a-uuid", "tenant"),
            (str(user_a.id), "superuser"),
            ("", "admin"),
            ("bad", "admin"),
            (str(user_a.id), "worker"),
            (str(user_a.id), "guest"),
            (str(user_a.id), "system"),
        ):
            async with factory() as s, s.begin():
                await s.execute(
                    text(
                        "SELECT set_config('app.user_id', :u, true), "
                        "set_config('app.role', :r, true)"
                    ).bindparams(u=guc_uid, r=guc_role)
                )
                assert (await s.execute(text("SELECT id FROM users"))).all() == []
                assert (await s.execute(text("SELECT id FROM user_profiles"))).all() == []
                assert (await s.execute(text("SELECT id FROM user_sessions"))).all() == []
                assert (await s.execute(text("SELECT id FROM email_outbox"))).all() == []

        # 2. User B cannot read, update, or insert User A's rows; User A can read/update own profile
        async with verified_transaction(factory, user_id=user_b.id, role="owner") as s:
            visible_users = (await s.scalars(text("SELECT id FROM users"))).all()
            assert visible_users == [user_b.id]
            upd = await s.execute(
                text("UPDATE user_profiles SET full_name='Other' WHERE user_id=:ua RETURNING id"),
                {"ua": user_a.id},
            )
            assert upd.all() == []

            assert not (
                await s.execute(
                    text("UPDATE users SET updated_at=now() WHERE id=:a RETURNING id"),
                    {"a": user_a.id},
                )
            ).all()
            async with denied(s, "row-level security"):
                await s.execute(
                    text("INSERT INTO user_profiles (user_id, full_name) VALUES (:ua, 'Spoofed')"),
                    {"ua": user_a.id},
                )

        # 3. User A cannot mutate own sensitive columns (protect_users_sensitive_columns trigger)
        async with verified_transaction(factory, user_id=user_a.id, role="tenant") as s:
            for assignment in (
                "role='admin'",
                "status='banned'",
                "password_hash='replacement'",
                "email_verified_at=now()",
                "email='changed@example.invalid'",
                "locked_until=now()",
                "failed_login_count=1",
                "last_login_at=now()",
                "id=gen_random_uuid()",
                "created_at=now()",
                "updated_at=now(), email_verified_at=now()",
            ):
                async with denied(s, "Protected user columns"):
                    await s.execute(
                        text(f"UPDATE users SET {assignment} WHERE id=:id"), {"id": user_a.id}
                    )
            async with denied(s, "permission denied"):
                await s.execute(
                    text("UPDATE user_profiles SET user_id=:b WHERE user_id=:a"),
                    {"a": user_a.id, "b": user_b.id},
                )
            assert (
                await s.scalar(
                    text(
                        "UPDATE user_profiles SET full_name='Updated' WHERE user_id=:id "
                        "RETURNING user_id"
                    ),
                    {"id": user_a.id},
                )
                == user_a.id
            )
        async with system_transaction(factory) as s:
            row = (
                await s.execute(
                    text(
                        "SELECT u.email,u.role,u.status,u.email_verified_at,p.full_name FROM "
                        "users u JOIN user_profiles p ON p.user_id=u.id WHERE u.id=:id"
                    ),
                    {"id": user_a.id},
                )
            ).one()
            assert tuple(row) == (email_a, "tenant", "active", None, "Updated")
            await auth_service.forgot_password(s, email_a, settings)
            await s.execute(
                text(
                    "INSERT INTO "
                    "user_sessions(user_id,token_hash,expires_at,absolute_expires_at) VALUES "
                    "(:id,:h,now(),now())"
                ),
                {"id": user_a.id, "h": uuid4().hex + uuid4().hex},
            )
            for table in (
                "user_sessions",
                "password_reset_tokens",
                "email_verification_tokens",
                "email_outbox",
            ):
                assert await s.scalar(text(f"SELECT count(*) FROM {table}")) > 0

        # 4. Internal auth/session tables return 0 rows for authenticated tenant/owner/admin
        roles: tuple[Role, ...] = ("tenant", "owner", "admin")
        for check_role in roles:
            async with verified_transaction(factory, user_id=user_a.id, role=check_role) as s:
                assert (await s.execute(text("SELECT id FROM user_sessions"))).all() == []
                assert (
                    await s.execute(text("SELECT id FROM email_verification_tokens"))
                ).all() == []
                assert (await s.execute(text("SELECT id FROM password_reset_tokens"))).all() == []

                for table in (
                    "user_sessions",
                    "password_reset_tokens",
                    "email_verification_tokens",
                    "email_outbox",
                ):
                    assert not (
                        await s.execute(text(f"UPDATE {table} SET updated_at=now() RETURNING id"))
                    ).all()

        async with verified_transaction(factory, user_id=user_a.id, role="account") as s:
            assert (await s.scalars(text("SELECT id FROM users"))).all() == [user_a.id]
            assert not (
                await s.execute(
                    text(
                        "UPDATE user_profiles SET full_name='blocked' WHERE user_id=:u RETURNING id"
                    ),
                    {"u": user_a.id},
                )
            ).all()
            assert not (await s.execute(text("SELECT id FROM admin_email_outbox_status"))).all()

        # 5. Audit logs: tenant cannot read or insert; system can insert; admin can read; no UPDATE
        async with verified_transaction(factory, user_id=user_a.id, role="tenant") as s:
            assert (await s.execute(text("SELECT id FROM audit_logs"))).all() == []
            async with denied(s, "row-level security"):
                await s.execute(
                    text("INSERT INTO audit_logs (action, target_type) VALUES ('evil', 'users')")
                )

        async with system_transaction(factory) as s:
            await s.execute(
                text("INSERT INTO audit_logs (action, target_type) VALUES ('t12_check', 'users')")
            )

        async with verified_transaction(factory, user_id=user_a.id, role="admin") as s:
            logs = (await s.scalars(text("SELECT action FROM audit_logs"))).all()
            assert "t12_check" in logs
            assert not (await s.execute(text("SELECT html_content FROM email_outbox"))).all()
            assert await s.scalar(text("SELECT count(*) FROM admin_email_outbox_status")) > 0
            assert set(
                (await s.execute(text("SELECT * FROM admin_email_outbox_status LIMIT 0"))).keys()
            ) == {"id", "status"}
            async with denied(s, "Protected user columns"):
                await s.execute(
                    text("UPDATE users SET status='suspended',role='admin' WHERE id=:id"),
                    {"id": user_b.id},
                )
            assert (
                await s.scalar(
                    text("UPDATE users SET status='suspended' WHERE id=:id RETURNING status"),
                    {"id": user_b.id},
                )
                == "suspended"
            )
            assert not (
                await s.execute(
                    text("UPDATE user_profiles SET full_name='no' WHERE user_id=:id RETURNING id"),
                    {"id": user_b.id},
                )
            ).all()
            ids = {}
            for active in (True, False):
                location = await s.scalar(
                    text(
                        "INSERT INTO locations(name,type,is_active) VALUES (:n,'city',:a) "
                        "RETURNING id"
                    ),
                    {"n": uuid4().hex, "a": active},
                )
                for table in ("institutions", "amenities", "property_categories", "locations"):
                    if table == "locations":
                        ids[table, active] = location
                    elif table == "institutions":
                        ids[table, active] = await s.scalar(
                            text(
                                "INSERT INTO institutions(name,location_id,is_active) VALUES "
                                "(:n,:loc,:a) RETURNING id"
                            ),
                            {"n": uuid4().hex, "loc": location, "a": active},
                        )
                    else:
                        ids[table, active] = await s.scalar(
                            text(
                                f"INSERT INTO {table}(name,is_active) VALUES (:n,:a) RETURNING id"
                            ),
                            {"n": uuid4().hex, "a": active},
                        )
        async with verified_transaction(factory) as s:
            for table in ("locations", "institutions", "amenities", "property_categories"):
                public_ids = set(await s.scalars(text(f"SELECT id FROM {table}")))
                assert ids[table, True] in public_ids and ids[table, False] not in public_ids
        async with worker_transaction(factory) as s:
            assert await s.scalar(text("SELECT count(*) FROM email_outbox")) > 0
            for table in RUNTIME_TABLES:
                if table != "email_outbox":
                    assert not await s.scalar(text(f"SELECT count(*) FROM {table}"))

        await _check_platform_settings(
            os.environ["DATABASE_URL_DIRECT"], db_name, factory, user_a.id
        )

    finally:
        await engine.dispose()


async def test_pg_t12_03_pooled_connection_isolation_and_auth_bootstrap() -> None:
    """Prove physical pool reuse isolation and full auth/outbox/webhook compatibility under RLS."""
    db_url, db_name = _postgres_env_or_skip()
    await reset_rate_limit_state()
    settings = _t12_settings(db_url)

    # Use a 1-connection pool so physical PostgreSQL backend PID reuse is guaranteed
    pooled_engine = create_async_engine(db_url, pool_size=1, max_overflow=0, pool_pre_ping=True)
    try:
        async with pooled_engine.connect() as conn:
            await verify_test_connection(conn, db_name)
        factory = async_sessionmaker(pooled_engine, expire_on_commit=False)

        email_a = f"pg-t12-pool-a-{uuid4().hex}@example.com"
        email_b = f"pg-t12-pool-b-{uuid4().hex}@example.com"

        async with system_transaction(factory) as s:
            pid_init = await s.scalar(text("SELECT pg_backend_pid()"))
            user_a = await auth_service.signup(
                s,
                SignupRequest(
                    email=email_a,
                    password="StrongPassword123!",
                    role="tenant",
                    full_name="Pool A",
                    **ACCEPTED_POLICIES,
                ),
                settings,
            )
            user_b = await auth_service.signup(
                s,
                SignupRequest(
                    email=email_b,
                    password="StrongPassword123!",
                    role="tenant",
                    full_name="Pool B",
                    **ACCEPTED_POLICIES,
                ),
                settings,
            )

        # User A reads own profile -> commits -> same physical PID reused as guest -> 0 rows
        async with verified_transaction(factory, user_id=user_a.id, role="tenant") as s:
            assert await s.scalar(text("SELECT pg_backend_pid()")) == pid_init
            assert (await s.scalars(text("SELECT user_id FROM user_profiles"))).all() == [user_a.id]

        async def assert_clean_checkout() -> None:
            async with factory() as s:
                assert await s.scalar(text("SELECT pg_backend_pid()")) == pid_init
                assert await s.scalar(
                    text(
                        "SELECT nullif(current_setting('app.role',true),'') IS NULL AND "
                        "nullif(current_setting('app.user_id',true),'') IS NULL"
                    )
                )
                for table in RUNTIME_TABLES:
                    assert not await s.scalar(text(f"SELECT count(*) FROM {table}"))

        await assert_clean_checkout()

        # User A rollback -> same physical PID reused by User B -> sees only User B
        with pytest.raises(RuntimeError, match="abort"):
            async with verified_transaction(factory, user_id=user_a.id, role="tenant") as s:
                assert await s.scalar(text("SELECT pg_backend_pid()")) == pid_init
                raise RuntimeError("abort")

        await assert_clean_checkout()
        async with verified_transaction(factory, user_id=user_b.id, role="tenant") as s:
            assert await s.scalar(text("SELECT pg_backend_pid()")) == pid_init
            assert (await s.scalars(text("SELECT user_id FROM user_profiles"))).all() == [user_b.id]

        # Concurrent independent physical backends must retain their own visibility.
        other_engine, other_factory = await _setup_pg(db_url, db_name)
        try:
            async with (
                asyncio.timeout(5),
                verified_transaction(factory, user_id=user_a.id, role="tenant") as first,
                verified_transaction(other_factory, user_id=user_b.id, role="tenant") as second,
            ):
                assert await first.scalar(text("SELECT pg_backend_pid()")) != await second.scalar(
                    text("SELECT pg_backend_pid()")
                )
                visible = await asyncio.gather(
                    first.scalar(text("SELECT id FROM users")),
                    second.scalar(text("SELECT id FROM users")),
                )
                assert list(visible) == [user_a.id, user_b.id]
        finally:
            await other_engine.dispose()
        # Exercise HTTP auth bootstrap, /me, logout, email_worker, and Brevo webhook under RLS
        app = _app(settings, pooled_engine, factory)
        native = {"X-Client-Type": "native", "Content-Type": "application/json"}
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="https://testserver",
        ) as client:
            test_email = f"flow-{uuid4().hex}@example.com"
            signup = await client.post(
                "/api/v1/auth/signup",
                json={
                    "email": test_email,
                    "password": "StrongPassword123!",
                    "role": "tenant",
                    "full_name": "Flow",
                    **ACCEPTED_POLICIES,
                },
                headers=native,
            )
            assert signup.status_code == 201
            resend = await client.post(
                "/api/v1/auth/resend-verification", json={"email": test_email}, headers=native
            )
            assert resend.status_code == 200
            async with worker_transaction(factory) as s:
                mails = (
                    await s.scalars(
                        text(
                            "SELECT html_content FROM email_outbox WHERE recipient=:e ORDER BY "
                            "created_at"
                        ),
                        {"e": test_email},
                    )
                ).all()
                assert len(mails) == 2
                old, live = map(_extract_token_from_html, mails)
            for action, expected in ((old, 400), (live, 200), (live, 400)):
                verified = await client.post(
                    "/api/v1/auth/verify-email", json={"token": action}, headers=native
                )
                assert verified.status_code == expected
            r_login = await client.post(
                "/api/v1/auth/login",
                json={"email": email_a, "password": "StrongPassword123!", "client_type": "native"},
                headers=native,
            )
            assert r_login.status_code == 200
            token = r_login.json()["token"]

            r_me = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
            assert r_me.status_code == 200
            assert r_me.json()["user"]["email"] == email_a

            r_logout = await client.post(
                "/api/v1/auth/logout", headers={"Authorization": f"Bearer {token}"}
            )
            assert r_logout.status_code == 200

            # Worker processes outbox under RLS (role='worker')
            async with worker_transaction(factory) as s:
                await s.execute(
                    text("UPDATE email_outbox SET send_after='1970-01-01' WHERE recipient=:e"),
                    {"e": email_a},
                )
            stats = await email_worker.process_outbox_batch(
                session_factory=factory, settings=settings, batch_size=1
            )
            assert stats["accepted"] >= 1

            # Find a provider_message_id and test Brevo webhook delivery under RLS (role='worker')
            async with system_transaction(factory) as s:
                msg_id = await s.scalar(
                    text(
                        "SELECT provider_message_id FROM email_outbox "
                        "WHERE recipient=:e AND status='accepted_by_provider' LIMIT 1"
                    ),
                    {"e": email_a},
                )
            assert msg_id is not None
            r_hook = await client.post(
                "/api/v1/webhooks/brevo",
                json={"event": "delivered", "message-id": msg_id},
                headers={"X-Webhook-Secret": settings.brevo_webhook_secret or ""},
            )
            assert r_hook.status_code == 200
            assert r_hook.json()["processed"] == 1
            async with worker_transaction(factory) as s:
                assert (
                    await s.scalar(
                        text("SELECT status FROM email_outbox WHERE provider_message_id=:m"),
                        {"m": msg_id},
                    )
                    == "delivered"
                )
    finally:
        await reset_rate_limit_state()
        await pooled_engine.dispose()


async def test_pg_t12_04_migrated_reset_and_rotation() -> None:
    """Reuse the T-11 HTTP/rollback/real-contention assertions after applying 0003."""
    await reset_checks.test_pg_t11_02_forgot_reset_atomic_revocation_and_rollback()
    await reset_checks.test_pg_t11_03_concurrent_reset_race_and_login_serialization()
