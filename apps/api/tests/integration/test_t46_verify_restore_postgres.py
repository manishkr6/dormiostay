"""Opt-in PostgreSQL test of the T-46 restore check, on copies of a migrated disposable database.

It is not a CI step. It needs a local disposable server with the 0016 schema and grants, and the
owner connection. Each run creates databases under names of its own, `dormiostay_t03_test_t46_*`,
and drops only those that it created. One case switches the login of `dormiostay_app` off for a
moment, and a role belongs to the whole server, so do not run other suites there at the same time.
"""

from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.engine import URL
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import create_async_engine

from app.db.test_target import validate_test_url, verify_test_connection
from scripts.verify_restore import HEAD, read_state

pytestmark = pytest.mark.anyio

_SOURCE = "dormiostay_t03_test_t46"
_API_ROOT = Path(__file__).resolve().parents[2]

_UNSAFE = "Unsafe role dormiostay_app"
_DAMAGE = {
    "DROP TABLE public.visit_events CASCADE": "Tables without forced RLS, or missing: visit_events",
    "ALTER TABLE public.audit_logs NO FORCE ROW LEVEL SECURITY": "audit_logs",
    "DROP POLICY {policy} ON public.audit_logs": "Missing or changed: policy:audit_logs",
    "DROP INDEX public.{index}": "Missing or changed: indexes:audit_logs",
    "UPDATE public.alembic_version SET version_num = '0015_reports_moderation'": "migration head",
    "REVOKE SELECT ON public.users FROM dormiostay_app": "Missing runtime privileges",
    "GRANT DELETE ON public.audit_logs TO dormiostay_app": "Unexpected runtime privileges",
    "GRANT CREATE ON SCHEMA public TO dormiostay_app": f"{_UNSAFE}: runtime_role_schema_create",
    "GRANT CREATE ON SCHEMA public TO PUBLIC": f"{_UNSAFE}: runtime_role_schema_create",
    "GRANT CREATE ON DATABASE {database} TO dormiostay_app": (
        f"{_UNSAFE}: runtime_role_database_create"
    ),
    # The owner of a database can also create schemas and objects in it, so more rules break.
    "ALTER DATABASE {database} OWNER TO dormiostay_app": "runtime_role_owns_objects",
    "ALTER TABLE public.audit_logs OWNER TO dormiostay_app": (
        f"{_UNSAFE}: runtime_role_owns_objects"
    ),
    "ALTER FUNCTION public.dormiostay_current_user_id() OWNER TO dormiostay_app": (
        f"{_UNSAFE}: runtime_role_owns_objects"
    ),
    "ALTER TABLE public.visits OWNER TO pg_monitor": "not owned by the connected owner",
    "REVOKE CONNECT ON DATABASE {database} FROM PUBLIC, dormiostay_app": (
        f"{_UNSAFE}: runtime_role_connect_missing"
    ),
    "REVOKE USAGE ON SCHEMA public FROM PUBLIC, dormiostay_app": (
        f"{_UNSAFE}: runtime_role_schema_usage_missing"
    ),
}


def _owner_url() -> URL:
    if os.environ.get("T06_POSTGRES_TEST") != "1" or (
        os.environ.get("TEST_DATABASE_NAME") != _SOURCE
    ):
        pytest.skip(f"Set T06_POSTGRES_TEST=1 and TEST_DATABASE_NAME={_SOURCE} to run.")
    # Validate the URL exactly as configured. Every other name is derived from it only afterwards.
    return _approved(os.environ["DATABASE_URL_DIRECT"], _SOURCE)


def _approved(value: str, name: str) -> URL:
    """Refuse a URL that does not already name this database, on loopback and port 5433."""
    approved = validate_test_url(value, name)
    assert name.startswith(_SOURCE) and approved.port == 5433
    return approved


async def _execute(url: URL, *statements: str) -> None:
    engine = create_async_engine(url, isolation_level="AUTOCOMMIT")
    try:
        async with engine.connect() as connection:
            await verify_test_connection(connection, str(url.database))
            for statement in statements:
                await connection.execute(text(statement))
    finally:
        await engine.dispose()


@asynccontextmanager
async def _database(server: URL, name: str, template: str = "template1") -> AsyncIterator[URL]:
    """Create one database and drop it afterwards.

    CREATE runs before the `try`, so a name that is already taken fails here and is never dropped.
    """
    target = _approved(server.set(database=name).render_as_string(hide_password=False), name)
    await _execute(server, f"CREATE DATABASE {name} TEMPLATE {template}")
    try:
        yield target
    finally:
        await _execute(server, f"DROP DATABASE {name}")


@asynccontextmanager
async def _fresh_copy(source: URL, prefix: str) -> AsyncIterator[URL]:
    """Copy the migrated database. PostgreSQL refuses to copy a database that is in use, so the
    copy is made from a second, empty one."""
    async with (
        _database(source, f"{prefix}_admin") as admin,
        _database(admin, f"{prefix}_copy", _SOURCE) as target,
    ):
        yield target


def _unique_prefix() -> str:
    return f"{_SOURCE}_{uuid4().hex[:12]}"


@pytest.fixture
async def copy() -> AsyncIterator[URL]:
    """A fresh copy of the migrated database for each check, under a name of its own."""
    async with _fresh_copy(_owner_url(), _unique_prefix()) as target:
        yield target


async def _scalars(url: URL, statement: str) -> list[object]:
    engine = create_async_engine(url)
    try:
        async with engine.connect() as connection:
            return list((await connection.scalars(text(statement))).all())
    finally:
        await engine.dispose()


@pytest.mark.parametrize("taken", ["admin", "copy"])
async def test_an_existing_database_is_never_dropped(taken: str) -> None:
    source, prefix = _owner_url(), _unique_prefix()
    named = f"SELECT datname::text FROM pg_database WHERE datname LIKE '{prefix}%'"
    identity = f"SELECT oid::int FROM pg_database WHERE datname = '{prefix}_{taken}'"
    async with _database(source, f"{prefix}_{taken}") as existing:
        await _execute(
            existing, "CREATE TABLE sentinel (id int)", "INSERT INTO sentinel VALUES (46)"
        )
        before = await _scalars(source, identity)
        with pytest.raises(DBAPIError, match="already exists"):
            async with _fresh_copy(source, prefix):
                pytest.fail("The copy must not be created")
        # The existing database is the same one, with its row, and nothing else was left behind.
        assert await _scalars(source, identity) == before and len(before) == 1
        assert await _scalars(existing, "SELECT id FROM sentinel") == [46]
        assert await _scalars(source, named) == [f"{prefix}_{taken}"]
    assert await _scalars(source, named) == []


def _check(url: URL, *extra: str) -> subprocess.CompletedProcess[str]:
    """Run the command exactly as an operator does, with the URL on standard input."""
    command = [sys.executable, "scripts/verify_restore.py", "--host", str(url.host)]
    return subprocess.run(
        [*command, "--database", str(url.database), *extra],
        cwd=_API_ROOT,
        input=url.render_as_string(hide_password=False) + "\n",
        capture_output=True,
        text=True,
        timeout=60,
    )


async def test_healthy_copy_passes_and_an_empty_one_can_be_refused(copy: URL) -> None:
    result = _check(copy)
    assert result.returncode == 0, result.stdout + result.stderr
    assert f"RESTORE_CHECK_PASSED: head={HEAD}, tables=29" in result.stdout
    assert str(copy.password) not in result.stdout + result.stderr
    empty = _check(copy, "--min-rows", "users=1000000")
    assert (empty.returncode, "Too few rows in users" in empty.stdout) == (1, True)


async def test_the_check_cannot_write(copy: URL) -> None:
    engine = create_async_engine(copy)
    try:
        async with engine.connect() as connection:
            await read_state(connection)
            with pytest.raises(DBAPIError, match="read-only transaction"):
                await connection.execute(text("UPDATE public.alembic_version SET version_num='x'"))
    finally:
        await engine.dispose()


@pytest.mark.parametrize("statement", _DAMAGE)
async def test_damaged_copy_fails(copy: URL, statement: str) -> None:
    engine = create_async_engine(copy)
    try:
        async with engine.connect() as connection:
            policy = await connection.scalar(
                text("SELECT policyname FROM pg_policies WHERE tablename='audit_logs' LIMIT 1")
            )
            index = await connection.scalar(
                text(
                    "SELECT indexname FROM pg_indexes WHERE tablename='audit_logs' "
                    "AND indexname NOT IN (SELECT conname FROM pg_constraint) LIMIT 1"
                )
            )
    finally:
        await engine.dispose()
    await _execute(copy, statement.format(policy=policy, index=index, database=str(copy.database)))
    result = _check(copy)
    assert result.returncode == 1, result.stdout + result.stderr
    assert _DAMAGE[statement] in result.stdout, result.stdout


async def test_a_runtime_role_without_login_fails(copy: URL) -> None:
    login = "SELECT rolcanlogin FROM pg_roles WHERE rolname = 'dormiostay_app'"
    assert await _scalars(copy, login) == [True]
    await _execute(copy, "ALTER ROLE dormiostay_app NOLOGIN")
    try:
        result = _check(copy)
    finally:
        await _execute(copy, "ALTER ROLE dormiostay_app LOGIN")
    assert await _scalars(copy, login) == [True]
    assert result.returncode == 1, result.stdout + result.stderr
    assert f"{_UNSAFE}: runtime_role_login_disabled" in result.stdout, result.stdout
    assert _check(copy).returncode == 0
