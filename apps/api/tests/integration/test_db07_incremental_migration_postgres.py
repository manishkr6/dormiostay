"""Opt-in PostgreSQL tests for the incremental staging migration mode.

They run the real Alembic environment against one dedicated disposable database. A loopback
database has neither Neon metadata nor a public certificate, so the two functions that verify them
are replaced here; the offline unit tests cover those functions. Locks, revisions, object and
ownership checks, grants and transactions are real.

The fixture drops schema public. `_recreate_public` is the only place that does so, and it first
proves which server, database, owner and runtime role it is connected to.
"""

from __future__ import annotations

import asyncio
import os
import secrets
from collections.abc import Awaitable, Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from functools import cache
from pathlib import Path
from typing import Any

import alembic.command
import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine
from sqlalchemy.pool import NullPool

from app.db import incremental_migration
from app.db.grant_allowlist import (
    BOUNDARY_GRANTS,
    GRANT_DELTAS,
    BoundaryGrants,
    GrantRejected,
    ObjectGrant,
    allowed_privileges,
    boundary_tokens,
    read_privilege_snapshot,
    read_runtime_privileges,
    unexpected_privileges,
)
from app.db.incremental_migration import (
    COORDINATION_LOCK_KEY,
    IncrementalMigrationError,
    IncrementalPlan,
    apply_grant_delta,
    required_confirmation,
    run_incremental_upgrade,
    verify_runtime_role_security,
)
from app.db.migration_guard import ApprovedTargetIdentity
from app.db.migration_inventory import (
    REVISION_CHAIN,
    count_foreign_owned_objects,
    expected_inventory,
    read_inventory,
)
from app.db.test_target import validate_test_url
from scripts.seed_locations import SEED_RLS_ADMIN_UUID
from scripts.staging_catalog import GRANTS
from scripts.staging_catalog import main as staging_catalog

DATABASE = "dormiostay_t03_test_db07"
CONFIG = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
FIRST, SECOND, THIRD = REVISION_CHAIN[:3]
IDENTITY = ApprovedTargetIdentity(
    host="staging.invalid",
    database=DATABASE,
    migration_role="local",
    control_plane_verified=True,
)

type Action = Callable[[AsyncConnection], Awaitable[Any]]

# The CI service container and the local development cluster.
FIXTURE_OWNERS = frozenset({"neondb_owner", "dormiostay_local_admin"})
RUNTIME_ROLE = "dormiostay_app"


class FixtureRejected(RuntimeError):
    """The connected target is not the disposable one. Nothing has been written."""


def _disposable_url(value: str) -> str:
    """Accept only the dedicated database on loopback, with nothing that could redirect it."""
    try:
        url = validate_test_url(value, DATABASE)
    except ValueError:
        raise FixtureRejected("target_not_disposable") from None
    if url.query:
        raise FixtureRejected("target_not_disposable")
    return url.render_as_string(hide_password=False)


@cache
def _url() -> str:
    """Validate the target once, before the incremental mode requires its name to be unset."""
    if os.environ.get("T06_POSTGRES_TEST") != "1":
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    direct = os.environ.get("DATABASE_URL_DIRECT")
    if os.environ.get("TEST_DATABASE_NAME") != DATABASE or not direct:
        pytest.fail(f"TEST_DATABASE_NAME={DATABASE} and DATABASE_URL_DIRECT are required.")
    return _disposable_url(direct)


@cache
def _runtime_url() -> str:
    _url()
    runtime = os.environ.get("TEST_DATABASE_URL")
    if not runtime:
        pytest.fail("TEST_DATABASE_URL is required.")
    return _disposable_url(runtime)


async def _verify_fixture_owner(
    owner: AsyncConnection, owners: frozenset[str] = FIXTURE_OWNERS
) -> None:
    """Read-only: the effective database, server and migration owner are the intended ones."""
    row = (
        await owner.execute(
            text(
                "SELECT current_database(), current_user::text, session_user::text, "
                "coalesce(current_setting('neon.project_id', true), '') "
                "|| coalesce(current_setting('neon.branch_id', true), '') "
                "|| coalesce(current_setting('neon.endpoint_id', true), '') <> '' "
                "OR EXISTS (SELECT 1 FROM pg_roles "
                "           WHERE rolname IN ('neon_superuser', 'cloud_admin'))"
            )
        )
    ).one()
    database, current_user, session_user, hosted = row
    if database != DATABASE:
        raise FixtureRejected("wrong_database")
    if hosted is not False:
        raise FixtureRejected("hosted_target")
    if current_user != session_user or current_user not in owners:
        raise FixtureRejected("wrong_migration_owner")


async def _verify_fixture_runtime(owner: AsyncConnection, runtime: AsyncConnection) -> None:
    """The second connection is the restricted role, on the same server, without owner rights."""
    server = text("SELECT pg_postmaster_start_time(), oid FROM pg_database WHERE datname = :name")
    identity = (
        await runtime.execute(
            text("SELECT current_database(), current_user::text, session_user::text")
        )
    ).one()
    if tuple(identity) != (DATABASE, RUNTIME_ROLE, RUNTIME_ROLE):
        raise FixtureRejected("wrong_runtime_role")
    if (await owner.execute(server, {"name": DATABASE})).one() != (
        await runtime.execute(server, {"name": DATABASE})
    ).one():
        raise FixtureRejected("different_servers")
    await runtime.rollback()

    # Read through the owner's transaction, so that a pending change is also visible here.
    unsafe = (
        await owner.execute(
            text(
                "SELECT NOT r.rolcanlogin, r.rolsuper, r.rolbypassrls, r.rolcreatedb, "
                "r.rolcreaterole, r.rolreplication, "
                "EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid), "
                "has_database_privilege(r.oid, current_database(), 'CREATE'), "
                "has_schema_privilege(r.oid, 'public', 'CREATE') "
                "FROM pg_roles r WHERE r.rolname = :role"
            ),
            {"role": RUNTIME_ROLE},
        )
    ).one()
    if any(flag is not False for flag in unsafe):
        raise FixtureRejected("runtime_role_not_restricted")

    # Harmless owner operations, each rolled back, must be refused by the server itself.
    owner_name = await owner.scalar(text("SELECT current_user::text"))
    for statement in (
        "CREATE TABLE public.db07_probe (id int)",
        "CREATE SCHEMA db07_probe",
        "COMMENT ON SCHEMA public IS NULL",
        f'SET LOCAL ROLE "{owner_name}"',
    ):
        try:
            await runtime.execute(text(statement))
        except DBAPIError as exc:
            if getattr(exc.orig, "sqlstate", None) != "42501":
                raise FixtureRejected("runtime_probe_inconclusive") from None
        else:
            raise FixtureRejected("runtime_role_not_restricted")
        finally:
            await runtime.rollback()


async def _recreate_public(owner_url: str, runtime_url: str, *pending: str) -> None:
    """Verify every identity, then recreate the schema in the same owner transaction.

    `pending` statements run first in that transaction; negative tests use them to present an
    unsafe state that is never committed.
    """
    owner_engine = create_async_engine(owner_url, poolclass=NullPool)
    runtime_engine = create_async_engine(runtime_url, poolclass=NullPool)
    try:
        async with owner_engine.connect() as owner, owner.begin():
            for statement in pending:
                await owner.execute(text(statement))
            await _verify_fixture_owner(owner)
            async with runtime_engine.connect() as runtime:
                await _verify_fixture_runtime(owner, runtime)
            for statement in (
                "DROP SCHEMA public CASCADE",
                "CREATE SCHEMA public",
                f"GRANT USAGE ON SCHEMA public TO {RUNTIME_ROLE}",
            ):
                await owner.execute(text(statement))
    finally:
        await owner_engine.dispose()
        await runtime_engine.dispose()


async def _with_connection(action: Action, url: str | None = None) -> Any:
    engine = create_async_engine(url or _url(), poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            assert await connection.scalar(text("SELECT current_database()")) == DATABASE
            await connection.rollback()
            return await action(connection)
    finally:
        await engine.dispose()


def _execute(*statements: str) -> None:
    async def action(connection: AsyncConnection) -> None:
        async with connection.begin():
            for statement in statements:
                await connection.execute(text(statement))

    asyncio.run(_with_connection(action))


def _state() -> tuple[str, frozenset[str], frozenset[str]]:
    """Read the committed revision, objects and privileges from an independent connection."""

    async def action(connection: AsyncConnection) -> tuple[str, frozenset[str], frozenset[str]]:
        revision = await connection.scalar(text("SELECT version_num FROM public.alembic_version"))
        return (
            str(revision),
            await read_inventory(connection),
            await read_runtime_privileges(connection),
        )

    state: tuple[str, frozenset[str], frozenset[str]] = asyncio.run(_with_connection(action))
    return state


def _snapshot() -> frozenset[str]:
    """Read all committed privileges, owners, roles and memberships independently."""
    snapshot: frozenset[str] = asyncio.run(_with_connection(read_privilege_snapshot))
    return snapshot


@pytest.fixture
def staging(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    """Provide the disposable database at 0001_foundation with the incremental mode selected."""
    url = _url()
    monkeypatch.setattr("sys.argv", ["alembic"])
    monkeypatch.setattr("dotenv.load_dotenv", lambda *args, **kwargs: False)
    monkeypatch.delenv("MIGRATION_MODE", raising=False)
    asyncio.run(_recreate_public(url, _runtime_url()))
    alembic.command.upgrade(CONFIG, FIRST)

    async def verified(connection: AsyncConnection, identity: ApprovedTargetIdentity) -> None:
        # The identity part of the real check; TLS and Neon metadata are covered offline.
        await _verify_fixture_owner(connection)

    monkeypatch.setattr(
        incremental_migration,
        "resolve_migration_target",
        lambda *args, **kwargs: (validate_test_url(url, DATABASE), IDENTITY),
    )
    monkeypatch.setattr(incremental_migration, "verify_grant_connection", verified)
    monkeypatch.delenv("TEST_DATABASE_NAME")
    monkeypatch.setenv("MIGRATION_MODE", "incremental")
    monkeypatch.setenv("MIGRATION_ENVIRONMENT", "staging")
    return monkeypatch


def _upgrade(
    monkeypatch: pytest.MonkeyPatch, target: str, predecessor: str | None = None
) -> str | None:
    """Run `alembic upgrade <target>`; return the rejection text, or None on success."""
    previous = predecessor or REVISION_CHAIN[REVISION_CHAIN.index(target) - 1]
    monkeypatch.setenv("MIGRATION_CONFIRMATION", required_confirmation(previous, target))
    try:
        alembic.command.upgrade(CONFIG, target)
    except SystemExit as exc:
        return str(exc.code)
    return None


def _apply_delta(delta_id: str, authorization: str | None = None, url: str | None = None) -> None:
    token = authorization or f"staging:grant:{delta_id}"
    asyncio.run(
        _with_connection(
            lambda connection: apply_grant_delta(connection, IDENTITY, delta_id, token), url
        )
    )


def _failed(reason: str) -> str:
    return f"MIGRATION_FAILED: {reason}; details suppressed"


def test_every_step_and_grant_delta_reaches_the_exact_reviewed_state(
    staging: pytest.MonkeyPatch,
) -> None:
    assert _state() == (FIRST, expected_inventory(FIRST), _state()[2])
    for target in REVISION_CHAIN[1:]:
        privileges = _snapshot()
        assert _upgrade(staging, target) is None
        # The recorded boundary is exactly what PostgreSQL reports, with earlier grants in place.
        previous = REVISION_CHAIN[REVISION_CHAIN.index(target) - 1]
        assert _snapshot() - privileges == boundary_tokens(previous, target)
        assert privileges <= _snapshot()
        revision, objects, _ = _state()
        assert (revision, objects) == (target, expected_inventory(target))
        for delta in GRANT_DELTAS:
            if delta.minimum_revision == target:
                before = _state()[2]
                _apply_delta(delta.delta_id)
                assert _state()[2] - before <= delta.tokens() <= _state()[2]
        assert not unexpected_privileges(_state()[2], target)
    granted = {token for token in _state()[2] if not token.startswith("PUBLIC:")}
    assert granted == allowed_privileges(REVISION_CHAIN[-1])


def test_wrong_predecessor_and_repeated_step_change_nothing(staging: pytest.MonkeyPatch) -> None:
    before = _state()
    # Correctly confirmed as 0002 to 0003, but the database is at 0001.
    assert _upgrade(staging, THIRD) == _failed("revision_mismatch")
    assert _state() == before
    assert _upgrade(staging, SECOND) is None
    after = _state()
    assert _upgrade(staging, SECOND) == _failed("revision_mismatch")
    assert _state() == after


def test_an_empty_database_is_not_an_incremental_baseline(staging: pytest.MonkeyPatch) -> None:
    asyncio.run(_recreate_public(_url(), _runtime_url()))
    assert _upgrade(staging, SECOND) == _failed("baseline_missing")


@pytest.mark.parametrize(
    ("tampering", "reason"),
    [
        # A stamped revision without its objects.
        (f"UPDATE alembic_version SET version_num = '{SECOND}'", "object_inventory_mismatch"),
        (f"INSERT INTO alembic_version VALUES ('{THIRD}')", "revision_mismatch"),
        ("DELETE FROM alembic_version", "revision_mismatch"),
        ("CREATE TABLE unreviewed (id int)", "object_inventory_mismatch"),
        ("CREATE SEQUENCE unreviewed", "object_inventory_mismatch"),
        ("CREATE TYPE unreviewed AS ENUM ('a')", "object_inventory_mismatch"),
        ("ALTER TABLE users ADD COLUMN unreviewed int", "object_inventory_mismatch"),
        ("DROP TRIGGER audit_immutable ON audit_logs", "object_inventory_mismatch"),
        ("ALTER TABLE audit_logs DISABLE TRIGGER audit_immutable", "object_inventory_mismatch"),
        ("ALTER TABLE audit_logs NO FORCE ROW LEVEL SECURITY", "object_inventory_mismatch"),
        ("DROP POLICY audit_admin_read ON audit_logs", "object_inventory_mismatch"),
        (
            "CREATE OR REPLACE FUNCTION dormiostay_audit_immutable() RETURNS trigger "
            "LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$",
            "object_inventory_mismatch",
        ),
        ("ALTER TABLE users OWNER TO pg_database_owner", "object_ownership_mismatch"),
        ("GRANT SELECT ON users TO dormiostay_app", "privilege_outside_allowlist"),
        ("GRANT SELECT (email) ON users TO dormiostay_app", "privilege_outside_allowlist"),
        ("GRANT SELECT ON locations TO PUBLIC", "privilege_outside_allowlist"),
        (
            "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO dormiostay_app",
            "privilege_outside_allowlist",
        ),
    ],
    ids=[
        "stamped_without_objects",
        "two_revisions",
        "no_revision",
        "extra_table",
        "extra_sequence",
        "extra_type",
        "extra_column",
        "dropped_trigger",
        "disabled_trigger",
        "rls_not_forced",
        "dropped_policy",
        "changed_function",
        "foreign_owner",
        "table_grant",
        "column_grant",
        "public_grant",
        "default_privileges",
    ],
)
def test_a_modified_baseline_is_rejected(
    staging: pytest.MonkeyPatch, tampering: str, reason: str
) -> None:
    _execute(tampering)
    before = _state()
    target = THIRD if "UPDATE alembic_version" in tampering else SECOND
    assert _upgrade(staging, target) == _failed(reason)
    assert _state() == before


def test_the_coordination_lock_admits_one_run(staging: pytest.MonkeyPatch) -> None:
    async def contend(connection: AsyncConnection) -> None:
        for statement in (
            f"SELECT pg_advisory_xact_lock({COORDINATION_LOCK_KEY})",
            "LOCK TABLE alembic_version IN ROW EXCLUSIVE MODE",
        ):
            async with connection.begin():
                await connection.execute(text(statement))
                reason = await asyncio.to_thread(_upgrade, staging, SECOND)
                assert reason == _failed("coordination_lock_held")

    before = _state()
    asyncio.run(_with_connection(contend))
    assert _state() == before
    # Both locks end with their transaction, so the same step now succeeds.
    assert _upgrade(staging, SECOND) is None


def test_a_run_holds_the_lock_until_it_commits(staging: pytest.MonkeyPatch) -> None:
    async def scenario() -> None:
        observed: list[bool] = []

        async def try_lock(connection: AsyncConnection) -> bool:
            query = text(f"SELECT pg_try_advisory_lock({COORDINATION_LOCK_KEY})")
            return bool(await connection.scalar(query))

        def migrate(_: Connection) -> None:
            # Runs on the event loop thread, so a second connection needs its own loop.
            with ThreadPoolExecutor(1) as pool:
                observed.append(
                    pool.submit(lambda: asyncio.run(_with_connection(try_lock))).result(timeout=20)
                )

        with pytest.raises(IncrementalMigrationError, match="revision_mismatch"):
            await _with_connection(
                lambda connection: run_incremental_upgrade(connection, _plan(), migrate)
            )
        assert observed == [False]
        assert await _with_connection(try_lock) is True

    asyncio.run(scenario())


def _plan() -> IncrementalPlan:
    return IncrementalPlan(
        url=validate_test_url(_url(), DATABASE),
        identity=IDENTITY,
        predecessor=FIRST,
        target=SECOND,
    )


@pytest.mark.parametrize(
    ("statements", "reason"),
    [
        (["CREATE TABLE partial (id int)", "SELECT 1/0"], "migration_statement_failed"),
        (["CREATE TABLE partial (id int)"], "revision_mismatch"),
        (
            ["CREATE TABLE partial (id int)", f"UPDATE alembic_version SET version_num='{SECOND}'"],
            "object_inventory_mismatch",
        ),
        ([f"UPDATE alembic_version SET version_num = '{THIRD}'"], "revision_mismatch"),
    ],
    ids=[
        "failed_statement",
        "revision_not_advanced",
        "unexpected_object",
        "skipped_revision",
    ],
)
def test_a_wrong_result_is_rolled_back(
    staging: pytest.MonkeyPatch, statements: list[str], reason: str
) -> None:
    before = _state()

    def migrate(connection: Connection) -> None:
        for statement in statements:
            connection.execute(text(statement))

    with pytest.raises(IncrementalMigrationError) as caught:
        asyncio.run(
            _with_connection(
                lambda connection: run_incremental_upgrade(connection, _plan(), migrate)
            )
        )
    assert caught.value.reason == reason
    assert "partial" not in str(caught.value)
    assert _state() == before


def test_grants_need_their_revision_authorization_and_a_clean_state(
    staging: pytest.MonkeyPatch,
) -> None:
    before = _state()
    with pytest.raises(GrantRejected, match="not available"):
        _apply_delta("accounts")
    assert _state() == before
    for target in REVISION_CHAIN[1:]:
        assert _upgrade(staging, target) is None
    with pytest.raises(GrantRejected, match="own explicit authorization"):
        _apply_delta("accounts", "staging:grant:visits")
    _apply_delta("visits")
    assert _state()[2] - before[2] - {"PUBLIC:function:dormiostay_protect_visit_columns()"} >= {
        "table:visit_events:SELECT"
    }
    clean = _state()
    for statement in (
        "GRANT INSERT ON visit_events TO dormiostay_app",
        "GRANT INSERT (id) ON visit_events TO dormiostay_app",
        "GRANT UPDATE (avatar_url) ON user_profiles TO dormiostay_app",
        "GRANT DELETE ON users TO dormiostay_app",
        "GRANT SELECT ON visits TO dormiostay_app WITH GRANT OPTION",
        "GRANT EXECUTE ON FUNCTION dormiostay_record_visit_event() TO dormiostay_app",
        "GRANT EXECUTE ON FUNCTION dormiostay_visit_participants(uuid) TO PUBLIC",
    ):
        _execute(statement)
        tampered = _state()
        with pytest.raises(IncrementalMigrationError, match="privilege_outside_allowlist"):
            _apply_delta("accounts")
        assert _state() == tampered != clean
        undo = statement.replace("GRANT ", "REVOKE ", 1).replace(" TO ", " FROM ")
        if "WITH GRANT OPTION" in undo:
            undo = "REVOKE GRANT OPTION FOR SELECT ON visits FROM dormiostay_app"
        _execute(undo)
        assert _state() == clean
    _apply_delta("accounts")


# --- The staging grant and seed command ---

CATALOG_TABLES = ("locations", "institutions", "amenities", "property_categories")
SEEDED = {"locations": 11, "institutions": 1, "amenities": 8, "property_categories": 4}


@pytest.fixture
def catalog_command(staging: pytest.MonkeyPatch) -> Callable[..., int]:
    """Run the real command against the disposable database at 0003, with its own confirmation."""
    url = validate_test_url(_url(), DATABASE)
    staging.setattr(incremental_migration, "resolve_grant_target", lambda *a, **k: (url, IDENTITY))
    assert _upgrade(staging, SECOND) is None
    assert _upgrade(staging, THIRD) is None

    def run(*arguments: str, confirmation: str | None = None) -> int:
        staging.delenv("MIGRATION_CONFIRMATION", raising=False)
        if confirmation is not None:
            staging.setenv("MIGRATION_CONFIRMATION", confirmation)
        return staging_catalog(list(arguments))

    return run


def _rows() -> dict[str, list[str]]:
    """Every catalog and audit row with the transaction that wrote it, read independently."""

    async def action(connection: AsyncConnection) -> dict[str, list[str]]:
        return {
            table: list(
                await connection.scalars(
                    text(f"SELECT t.xmin::text || t::text FROM public.{table} t ORDER BY t.id")
                )
            )
            for table in (*CATALOG_TABLES, "audit_logs")
        }

    rows: dict[str, list[str]] = asyncio.run(_with_connection(action))
    return rows


def _as_runtime(role: str, statement: str) -> list[Any]:
    """Run one statement as the restricted runtime role under an application identity."""

    async def action(connection: AsyncConnection) -> list[Any]:
        async with connection.begin():
            await connection.execute(
                text(
                    "SELECT set_config('app.role', :role, true), "
                    "set_config('app.user_id', :user, true)"
                ),
                # As the application sets them: only an Admin has a user ID here.
                {"role": role, "user": str(SEED_RLS_ADMIN_UUID) if role == "admin" else ""},
            )
            result = await connection.execute(text(statement))
            return list(result.scalars()) if result.returns_rows else []

    values: list[Any] = asyncio.run(_with_connection(action, _runtime_url()))
    return values


@pytest.mark.parametrize("delta_id", ["catalog", "audit"])
def test_the_grant_command_changes_nothing_in_a_dry_run_and_then_only_its_delta(
    catalog_command: Callable[..., int], capsys: pytest.CaptureFixture[str], delta_id: str
) -> None:
    delta = next(item for item in GRANT_DELTAS if item.delta_id == delta_id)
    size = len(delta.tokens())
    before, privileges = _state(), _snapshot()
    assert catalog_command("grant", delta_id, "--dry-run") == 0
    output = capsys.readouterr().out
    assert all(grant.statement() in output for grant in delta.grants)
    assert f"nothing changed. Would add: {size} of {size} privileges" in output
    assert (_state(), _snapshot()) == (before, privileges)

    # Another delta, the seed or no confirmation does not authorize it.
    other = "audit" if delta_id == "catalog" else "catalog"
    for wrong in (None, "staging", f"staging:grant:{other}", "staging:seed:catalog"):
        assert catalog_command("grant", delta_id, confirmation=wrong) == 1
        assert "confirmation_mismatch" in capsys.readouterr().err
    assert (_state(), _snapshot()) == (before, privileges)

    confirmation = f"staging:grant:{delta_id}"
    assert catalog_command("grant", delta_id, confirmation=confirmation) == 0
    assert f"Committed. Added: {size} of {size} privileges" in capsys.readouterr().out
    assert _state()[2] - before[2] == delta.tokens()
    after = _snapshot()
    assert catalog_command("grant", delta_id, confirmation=confirmation) == 0
    assert f"Added: 0 of {size} privileges" in capsys.readouterr().out
    assert _snapshot() == after


def test_the_grant_command_applies_every_other_delta_in_order_as_on_staging(
    catalog_command: Callable[..., int],
    staging: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    deltas = {delta.delta_id: delta for delta in GRANT_DELTAS}
    before = _snapshot()
    later = [name for name in GRANTS if deltas[name].minimum_revision != THIRD]
    for name in later:
        assert catalog_command("grant", name, confirmation=f"staging:grant:{name}") == 1
        assert "not available at this revision" in capsys.readouterr().err
    assert len(later) == 13 and _snapshot() == before

    for target in REVISION_CHAIN[3:]:
        assert _upgrade(staging, target) is None
    for name in GRANTS[:2]:
        assert catalog_command("grant", name, confirmation=f"staging:grant:{name}") == 0
    remaining = GRANTS[2:]
    assert GRANTS[:2] == ("catalog", "audit") and len(remaining) == 19
    capsys.readouterr()
    for position, name in enumerate(remaining):
        delta = deltas[name]
        size = len(delta.tokens())
        state, privileges = _state(), _snapshot()
        assert catalog_command("grant", name, "--dry-run") == 0
        output = capsys.readouterr().out
        assert all(grant.statement() in output for grant in delta.grants)
        assert f"nothing changed. Would add: {size} of {size} privileges" in output
        neighbour = remaining[position - 1]
        assert catalog_command("grant", name, confirmation=f"staging:grant:{neighbour}") == 1
        assert "confirmation_mismatch" in capsys.readouterr().err
        assert (_state(), _snapshot()) == (state, privileges)

        confirmation = f"staging:grant:{name}"
        assert catalog_command("grant", name, confirmation=confirmation) == 0
        assert f"Committed. Added: {size} of {size} privileges" in capsys.readouterr().out
        assert _state()[2] - state[2] == delta.tokens()
        granted = _snapshot()
        assert granted - privileges == delta.tokens() | delta.acl_tokens()
        assert privileges <= granted
        assert catalog_command("grant", name, confirmation=confirmation) == 0
        assert f"Added: 0 of {size} privileges" in capsys.readouterr().out
        assert _snapshot() == granted
    held = {token for token in _state()[2] if not token.startswith("PUBLIC:")}
    assert held == allowed_privileges(LAST)


def test_listing_reads_fail_for_every_role_until_the_owner_set_is_granted(
    catalog_command: Callable[..., int], staging: pytest.MonkeyPatch
) -> None:
    for target in REVISION_CHAIN[3:]:
        assert _upgrade(staging, target) is None
    for name in GRANTS:
        if name != "public_owner_set":
            assert catalog_command("grant", name, confirmation=f"staging:grant:{name}") == 0
    reads = [
        (role, f"SELECT count(*) FROM {relation}")
        for role in ("guest", "user", "owner", "admin", "system")
        for relation in ("properties", "public_property_locations")
    ]
    for role, statement in reads:
        with pytest.raises(DBAPIError) as caught:
            _as_runtime(role, statement)
        assert getattr(caught.value.orig, "sqlstate", None) == "42501"
        assert "function dormiostay_public_listing_owner_ids" in str(caught.value.orig)
    name = "public_owner_set"
    assert catalog_command("grant", name, confirmation=f"staging:grant:{name}") == 0
    for role, statement in reads:
        assert _as_runtime(role, statement) == [0]


def test_the_staging_command_is_blocked_before_row_level_security(
    catalog_command: Callable[..., int],
    staging: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    asyncio.run(_recreate_public(_url(), _runtime_url()))
    staging.delenv("MIGRATION_MODE")
    staging.setenv("TEST_DATABASE_NAME", DATABASE)
    # The fixture replaced the incremental resolver only, so this is the disposable mode.
    staging.delenv("MIGRATION_ENVIRONMENT")
    for revision in (FIRST, SECOND):
        alembic.command.upgrade(CONFIG, revision)
        before, rows = _state(), _rows()
        with staging.context() as command:
            command.delenv("TEST_DATABASE_NAME")
            command.setenv("MIGRATION_ENVIRONMENT", "staging")
            for arguments, confirmation, reason in (
                (("grant", "catalog"), "staging:grant:catalog", "not available at this revision"),
                (("grant", "audit"), "staging:grant:audit", "not available at this revision"),
                (("seed",), "staging:seed:catalog", "seed_not_available_at_this_revision"),
            ):
                assert catalog_command(*arguments, confirmation=confirmation) == 1
                assert reason in capsys.readouterr().err
                assert catalog_command(*arguments, "--dry-run") == 1
                assert reason in capsys.readouterr().err
        assert (_state(), _rows()) == (before, rows)


def test_the_seed_command_adds_the_catalog_once_and_the_runtime_role_can_read_it(
    catalog_command: Callable[..., int], capsys: pytest.CaptureFixture[str]
) -> None:
    before, rows, privileges = _state(), _rows(), _snapshot()
    assert not any(rows.values())
    added = "locations=11, institutions=1, amenities=8, categories=4"
    assert catalog_command("seed", "--dry-run") == 0
    assert f"nothing changed. Would add: {added}" in capsys.readouterr().out
    for wrong in (None, "staging", "staging:grant:catalog"):
        assert catalog_command("seed", confirmation=wrong) == 1
        assert "confirmation_mismatch" in capsys.readouterr().err
    assert (_state(), _rows(), _snapshot()) == (before, rows, privileges)

    assert catalog_command("seed", confirmation="staging:seed:catalog") == 0
    assert f"Committed. Added: {added}" in capsys.readouterr().out
    first = _rows()
    assert {table: len(first[table]) for table in CATALOG_TABLES} == SEEDED
    assert len(first["audit_logs"]) == sum(SEEDED.values())

    assert catalog_command("seed", confirmation="staging:seed:catalog") == 0
    nothing = "locations=0, institutions=0, amenities=0, categories=0"
    assert f"Committed. Added: {nothing}" in capsys.readouterr().out
    # The same rows from the same transactions: the second run did not even rewrite one.
    assert _rows() == first
    assert (_state(), _snapshot()) == (before, privileges)

    # Without the grant the API's role is refused, which is the HTTP 500 of the hosted catalog.
    with pytest.raises(DBAPIError, match="permission denied for table locations"):
        _as_runtime("guest", "SELECT count(*) FROM locations")
    assert catalog_command("grant", "catalog", confirmation="staging:grant:catalog") == 0
    assert catalog_command("grant", "audit", confirmation="staging:grant:audit") == 0
    for table, count in SEEDED.items():
        assert _as_runtime("guest", f"SELECT count(*) FROM {table}") == [count]
    for table in (*CATALOG_TABLES, "audit_logs"):
        for role in ("guest", "admin", "system"):
            for statement in (f"DELETE FROM {table}", f"TRUNCATE {table} CASCADE"):
                with pytest.raises(DBAPIError, match="permission denied for table"):
                    _as_runtime(role, statement)
    assert _rows() == first


def test_the_staging_command_stops_on_a_modified_or_locked_database(
    catalog_command: Callable[..., int], capsys: pytest.CaptureFixture[str]
) -> None:
    runs = (("grant", "catalog", "staging:grant:catalog"), ("seed", "staging:seed:catalog"))

    def rejected(reason: str) -> None:
        before, rows = _state(), _rows()
        for *arguments, confirmation in runs:
            assert catalog_command(*arguments, confirmation=confirmation) == 1
            assert reason in capsys.readouterr().err
        assert (_state(), _rows()) == (before, rows)

    _execute("CREATE TABLE unreviewed (id int)")
    rejected("object_inventory_mismatch")
    _execute("DROP TABLE unreviewed", "GRANT SELECT ON locations TO PUBLIC")
    rejected("privilege_outside_allowlist")
    _execute("REVOKE SELECT ON locations FROM PUBLIC")

    async def hold(connection: AsyncConnection) -> None:
        async with connection.begin():
            await connection.execute(text(f"SELECT pg_advisory_xact_lock({COORDINATION_LOCK_KEY})"))
            await asyncio.to_thread(rejected, "coordination_lock_held")

    asyncio.run(_with_connection(hold))
    for *arguments, confirmation in runs:
        assert catalog_command(*arguments, confirmation=confirmation) == 0


# --- Runtime role security and grant changes at the migration boundary ---


def _upgrade_with(monkeypatch: pytest.MonkeyPatch, target: str, *statements: str) -> str | None:
    """Run the real migration for `target` with extra statements inside it."""
    original = run_incremental_upgrade

    async def run(
        connection: AsyncConnection, plan: IncrementalPlan, migrate: Callable[[Connection], None]
    ) -> None:
        def extended(sync: Connection) -> None:
            migrate(sync)
            for statement in statements:
                sync.execute(text(statement))

        await original(connection, plan, extended)

    with monkeypatch.context() as patch:
        patch.setattr(incremental_migration, "run_incremental_upgrade", run)
        return _upgrade(monkeypatch, target)


def _assert_rolled_back(
    monkeypatch: pytest.MonkeyPatch, target: str, reason: str, *statements: str
) -> None:
    before = (_state(), _snapshot())
    assert _upgrade_with(monkeypatch, target, *statements) == _failed(reason)
    assert (_state(), _snapshot()) == before
    # Positive control: without the extra statements the same step succeeds.
    assert _upgrade(monkeypatch, target) is None
    assert _state()[0] == target


ROLE_CHANGES = [
    ("missing", "ALTER ROLE dormiostay_app RENAME TO db07_renamed"),
    ("login_disabled", "ALTER ROLE dormiostay_app NOLOGIN"),
    ("superuser", "ALTER ROLE dormiostay_app SUPERUSER"),
    ("bypassrls", "ALTER ROLE dormiostay_app BYPASSRLS"),
    ("createdb", "ALTER ROLE dormiostay_app CREATEDB"),
    ("createrole", "ALTER ROLE dormiostay_app CREATEROLE"),
    ("replication", "ALTER ROLE dormiostay_app REPLICATION"),
    ("has_memberships", "GRANT pg_read_all_data TO dormiostay_app"),
    ("owns_objects", "ALTER TABLE users OWNER TO dormiostay_app"),
    ("connect_missing", f"REVOKE CONNECT ON DATABASE {DATABASE} FROM PUBLIC, dormiostay_app"),
    ("schema_usage_missing", "REVOKE USAGE ON SCHEMA public FROM PUBLIC, dormiostay_app"),
    ("schema_create", "GRANT CREATE ON SCHEMA public TO PUBLIC"),
    ("database_create", f"GRANT CREATE ON DATABASE {DATABASE} TO dormiostay_app"),
]
ROLE_CHANGE_IDS = [name for name, _ in ROLE_CHANGES]


@pytest.mark.parametrize(("name", "statement"), ROLE_CHANGES, ids=ROLE_CHANGE_IDS)
def test_a_runtime_role_weakened_by_a_migration_is_rolled_back(
    staging: pytest.MonkeyPatch, name: str, statement: str
) -> None:
    _assert_rolled_back(staging, SECOND, f"runtime_role_{name}", statement)


@pytest.mark.parametrize(("name", "statement"), ROLE_CHANGES, ids=ROLE_CHANGE_IDS)
def test_an_unsafe_runtime_role_is_detected_before_a_migration(
    staging: pytest.MonkeyPatch, name: str, statement: str
) -> None:
    """Cluster-wide role changes are checked in a transaction that is never committed."""

    async def check(connection: AsyncConnection) -> None:
        async with connection.begin() as transaction:
            await verify_runtime_role_security(connection)
            await connection.execute(text(statement))
            with pytest.raises(IncrementalMigrationError) as caught:
                await verify_runtime_role_security(connection)
            assert caught.value.reason == f"runtime_role_{name}"
            await transaction.rollback()

    before = _snapshot()
    asyncio.run(_with_connection(check))
    assert _snapshot() == before


def test_an_unsafe_runtime_role_stops_a_run_before_the_migration(
    staging: pytest.MonkeyPatch,
) -> None:
    executed: list[Connection] = []
    _execute("GRANT CREATE ON SCHEMA public TO dormiostay_app")
    try:
        before = (_state(), _snapshot())
        with pytest.raises(IncrementalMigrationError, match="^runtime_role_schema_create$"):
            asyncio.run(
                _with_connection(
                    lambda connection: run_incremental_upgrade(connection, _plan(), executed.append)
                )
            )
        assert executed == []
        assert (_state(), _snapshot()) == before
    finally:
        _execute("REVOKE CREATE ON SCHEMA public FROM dormiostay_app")


SEVENTH = "0007_property_moderation"


@pytest.mark.parametrize(
    ("target", "statement"),
    [
        # These four are inside the cumulative allowlist for their destination revision.
        (THIRD, "GRANT SELECT ON users TO dormiostay_app"),
        (THIRD, "GRANT UPDATE (phone) ON user_profiles TO dormiostay_app"),
        (SEVENTH, "GRANT EXECUTE ON FUNCTION dormiostay_public_location(uuid) TO dormiostay_app"),
        (
            THIRD,
            "DO $$ BEGIN EXECUTE 'GRANT SELECT, INSERT ON audit_logs TO dormiostay_app'; END $$",
        ),
        # These are outside it, or given to somebody else.
        (THIRD, "GRANT SELECT ON locations TO PUBLIC"),
        (THIRD, "GRANT SELECT (name) ON locations TO PUBLIC"),
        (THIRD, f"GRANT CREATE ON DATABASE {DATABASE} TO pg_monitor"),
        (THIRD, "GRANT EXECUTE ON FUNCTION pg_catalog.pg_ls_waldir() TO dormiostay_app"),
        (THIRD, "GRANT SELECT ON users TO pg_monitor"),
        (THIRD, "GRANT SELECT ON users TO dormiostay_app WITH GRANT OPTION"),
        (THIRD, "ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO dormiostay_app"),
        (THIRD, "GRANT dormiostay_app TO pg_monitor"),
        (THIRD, "CREATE ROLE db07_unreviewed"),
        (THIRD, "ALTER TABLE users OWNER TO pg_database_owner"),
        (THIRD, "ALTER FUNCTION dormiostay_current_user_id() OWNER TO pg_database_owner"),
        (THIRD, "ALTER SCHEMA public OWNER TO pg_database_owner"),
    ],
    ids=[
        "table",
        "column",
        "function",
        "indirect",
        "public_table",
        "public_column",
        "database",
        "system_function",
        "other_role",
        "grant_option",
        "default_privileges",
        "inherited_membership",
        "new_role",
        "table_owner",
        "function_owner",
        "schema_owner",
    ],
)
def test_an_unauthorized_grant_in_a_migration_is_rolled_back(
    staging: pytest.MonkeyPatch, target: str, statement: str
) -> None:
    for revision in REVISION_CHAIN[1 : REVISION_CHAIN.index(target)]:
        assert _upgrade(staging, revision) is None
    _assert_rolled_back(staging, target, "unauthorized_privilege_change", statement)


def test_an_unreviewed_privilege_removal_is_rolled_back(staging: pytest.MonkeyPatch) -> None:
    _assert_rolled_back(
        staging,
        SECOND,
        "unauthorized_privilege_removal",
        "REVOKE EXECUTE ON FUNCTION dormiostay_alias_text(text[]) FROM PUBLIC",
    )


def test_only_the_exact_reviewed_grant_delta_of_a_boundary_is_accepted(
    staging: pytest.MonkeyPatch,
) -> None:
    assert _upgrade(staging, SECOND) is None
    reviewed = BOUNDARY_GRANTS[THIRD]
    staging.setitem(
        BOUNDARY_GRANTS,
        THIRD,
        BoundaryGrants(
            SECOND,
            (
                ObjectGrant("audit_logs", ("SELECT",)),
                ObjectGrant("user_profiles", ("UPDATE",), ("phone",)),
            ),
            reviewed.public_functions,
        ),
    )
    table = "GRANT SELECT ON audit_logs TO dormiostay_app"
    column = "GRANT UPDATE (phone) ON user_profiles TO dormiostay_app"
    extra = "GRANT INSERT ON audit_logs TO dormiostay_app"
    before = (_state(), _snapshot())
    for statements, reason in (
        ((table,), "reviewed_privilege_missing"),
        ((table, column, extra), "unauthorized_privilege_change"),
    ):
        assert _upgrade_with(staging, THIRD, *statements) == _failed(reason)
        assert (_state(), _snapshot()) == before
    assert _upgrade_with(staging, THIRD, table, column) is None
    assert _state()[0] == THIRD
    assert _snapshot() - before[1] == boundary_tokens(SECOND, THIRD)
    assert {"table:audit_logs:SELECT", "column:user_profiles:UPDATE:phone"} <= _state()[2]


# --- Privileges outside schema public that exist before a run ---

RUNTIME_CONNECT = f"acl:database:{DATABASE}:{RUNTIME_ROLE}:CONNECT"
GRANT_CONNECT = f"GRANT CONNECT ON DATABASE {DATABASE} TO {RUNTIME_ROLE}"

# Name, statements, undo and the token that reports the condition.
OUTER_PRIVILEGES: list[tuple[str, tuple[str, ...], str, str]] = [
    (
        "direct_temporary",
        (f"GRANT TEMPORARY ON DATABASE {DATABASE} TO {RUNTIME_ROLE}",),
        f"REVOKE TEMPORARY ON DATABASE {DATABASE} FROM {RUNTIME_ROLE}",
        "database:TEMPORARY",
    ),
    (
        "connect_grant_option",
        (f"{GRANT_CONNECT} WITH GRANT OPTION",),
        f"REVOKE CONNECT ON DATABASE {DATABASE} FROM {RUNTIME_ROLE}",
        "grant_option:database:CONNECT",
    ),
    (
        "schema_usage_grant_option",
        (f"GRANT USAGE ON SCHEMA public TO {RUNTIME_ROLE} WITH GRANT OPTION",),
        f"REVOKE GRANT OPTION FOR USAGE ON SCHEMA public FROM {RUNTIME_ROLE}",
        "grant_option:schema:public:USAGE",
    ),
    (
        "schema_create_without_usage",
        ("CREATE SCHEMA db07_other", f"GRANT CREATE ON SCHEMA db07_other TO {RUNTIME_ROLE}"),
        "DROP SCHEMA db07_other",
        "schema:db07_other:CREATE",
    ),
    (
        "parameter",
        (f"GRANT SET ON PARAMETER log_statement TO {RUNTIME_ROLE}",),
        f"REVOKE SET ON PARAMETER log_statement FROM {RUNTIME_ROLE}",
        "parameter:log_statement:SET",
    ),
]
OUTER_PRIVILEGE_IDS = [name for name, *_ in OUTER_PRIVILEGES]


@pytest.mark.parametrize(
    ("name", "statements", "undo", "token"), OUTER_PRIVILEGES, ids=OUTER_PRIVILEGE_IDS
)
def test_a_pre_existing_outer_privilege_stops_a_migration_and_a_grant(
    staging: pytest.MonkeyPatch, name: str, statements: tuple[str, ...], undo: str, token: str
) -> None:
    for target in (SECOND, THIRD):
        assert _upgrade(staging, target) is None
    clean = (_state(), _snapshot())
    try:
        _execute(*statements)
        tampered = (_state(), _snapshot())
        assert tampered[0][2] - clean[0][2] == {token}
        fourth = REVISION_CHAIN[3]
        assert _upgrade(staging, fourth) == _failed("privilege_outside_allowlist")
        with pytest.raises(IncrementalMigrationError, match="^privilege_outside_allowlist$"):
            _apply_delta("accounts")
        assert (_state(), _snapshot()) == tampered
    finally:
        # These privileges are not in schema public, so recreating it would not remove them.
        _execute(undo, *([GRANT_CONNECT] if RUNTIME_CONNECT in clean[1] else []))
    assert (_state(), _snapshot()) == clean
    # Positive control: without the privilege, both operations succeed.
    _apply_delta("accounts")
    assert _upgrade(staging, fourth) is None


@pytest.mark.parametrize(
    ("name", "statements", "undo", "token"), OUTER_PRIVILEGES, ids=OUTER_PRIVILEGE_IDS
)
def test_an_outer_privilege_from_a_migration_is_rejected_by_both_later_checks(
    staging: pytest.MonkeyPatch, name: str, statements: tuple[str, ...], undo: str, token: str
) -> None:
    before = (_state(), _snapshot())
    # The state check must reject it without help from the before/after comparison.
    with staging.context() as patch:
        patch.setattr(incremental_migration, "_verify_boundary_delta", lambda *args: None)
        reason = _upgrade_with(staging, SECOND, *statements)
    assert reason == _failed("privilege_outside_allowlist")
    assert (_state(), _snapshot()) == before
    _assert_rolled_back(staging, SECOND, "unauthorized_privilege_change", *statements)


def test_temporary_inherited_from_public_is_accepted(staging: pytest.MonkeyPatch) -> None:
    """The approved staging exception: PUBLIC holds TEMPORARY and the role holds only CONNECT."""

    async def effective(connection: AsyncConnection) -> bool:
        query = text("SELECT has_database_privilege(current_user, current_database(), 'TEMPORARY')")
        return bool(await connection.scalar(query))

    had_connect = RUNTIME_CONNECT in _snapshot()
    _execute(GRANT_CONNECT)
    try:
        before = _snapshot()
        assert f"acl:database:{DATABASE}:PUBLIC:TEMPORARY" in before
        assert f"acl:database:{DATABASE}:{RUNTIME_ROLE}:TEMPORARY" not in before
        assert asyncio.run(_with_connection(effective, _runtime_url())) is True
        for target in (SECOND, THIRD):
            assert _upgrade(staging, target) is None
        _apply_delta("accounts")
        assert before <= _snapshot()
    finally:
        if not had_connect:
            _execute(f"REVOKE CONNECT ON DATABASE {DATABASE} FROM {RUNTIME_ROLE}")


# --- Privileges that a grant removes ---


@pytest.mark.parametrize(
    ("revoke", "token"),
    [
        ("SELECT ON audit_logs FROM dormiostay_app", "table:audit_logs:SELECT"),
        (
            "EXECUTE ON FUNCTION dormiostay_alias_text(text[]) FROM PUBLIC",
            "PUBLIC:function:dormiostay_alias_text(text[])",
        ),
    ],
    ids=["runtime_role", "public"],
)
def test_a_grant_that_removes_another_privilege_is_rolled_back(
    staging: pytest.MonkeyPatch, revoke: str, token: str
) -> None:
    for target in (SECOND, THIRD):
        assert _upgrade(staging, target) is None
    _apply_delta("audit")
    clean = (_state(), _snapshot())
    assert token in clean[1]

    async def tables(connection: AsyncConnection) -> tuple[Any, ...]:
        query = text(
            "SELECT has_table_privilege(current_user, 'audit_logs', 'SELECT'), "
            "has_function_privilege(current_user, 'dormiostay_alias_text(text[])', 'EXECUTE'), "
            "has_table_privilege(current_user, 'users', 'SELECT')"
        )
        return tuple((await connection.execute(query)).one())

    try:
        # An event trigger is a real way for a GRANT statement to have another effect.
        _execute(
            "CREATE SCHEMA db07_other",
            "CREATE FUNCTION db07_other.remove() RETURNS event_trigger LANGUAGE plpgsql AS "
            f"$$ BEGIN REVOKE {revoke}; END $$",
            "CREATE EVENT TRIGGER db07_remove ON ddl_command_end WHEN TAG IN ('GRANT') "
            "EXECUTE FUNCTION db07_other.remove()",
        )
        before = (_state(), _snapshot())
        with pytest.raises(IncrementalMigrationError, match="^unauthorized_privilege_removal$"):
            _apply_delta("accounts")
        assert (_state(), _snapshot()) == before
        # Asked of the server by the runtime role itself: nothing was lost and nothing was gained.
        assert asyncio.run(_with_connection(tables, _runtime_url())) == (True, True, False)
    finally:
        _execute("DROP SCHEMA IF EXISTS db07_other CASCADE")
    assert (_state(), _snapshot()) == clean
    _apply_delta("accounts")
    assert clean[1] < _snapshot()
    assert asyncio.run(_with_connection(tables, _runtime_url())) == (True, True, True)


def test_a_table_grant_may_absorb_an_allowed_column_privilege(staging: pytest.MonkeyPatch) -> None:
    for target in (SECOND, THIRD):
        assert _upgrade(staging, target) is None
    _execute("GRANT SELECT (email) ON users TO dormiostay_app")
    before = _snapshot()
    _apply_delta("accounts")
    assert before - _snapshot() == {"column:users:SELECT:email"}
    assert {"table:users:SELECT", "acl:column:public.users.email:dormiostay_app:SELECT"} <= (
        _snapshot()
    )


# --- Identity of the disposable fixture, before any destructive statement ---


def _as(url: str, **changes: Any) -> str:
    changed = validate_test_url(url, DATABASE).set(**changes)
    return changed.render_as_string(hide_password=False)


@pytest.mark.parametrize(
    ("case", "reason"),
    [
        ("wrong_database", "wrong_database"),
        ("runtime_role_as_owner", "wrong_migration_owner"),
        ("changed_current_user", "wrong_migration_owner"),
        ("changed_session_user", "wrong_migration_owner"),
        ("owner_as_runtime_role", "wrong_runtime_role"),
        ("ALTER ROLE dormiostay_app SUPERUSER", "runtime_role_not_restricted"),
        ("ALTER ROLE dormiostay_app BYPASSRLS", "runtime_role_not_restricted"),
        ("ALTER ROLE dormiostay_app CREATEDB", "runtime_role_not_restricted"),
        ("ALTER ROLE dormiostay_app CREATEROLE", "runtime_role_not_restricted"),
        ("ALTER ROLE dormiostay_app NOLOGIN", "runtime_role_not_restricted"),
        ("GRANT pg_write_all_data TO dormiostay_app", "runtime_role_not_restricted"),
        ("GRANT CREATE ON SCHEMA public TO dormiostay_app", "runtime_role_not_restricted"),
        (
            f"GRANT CREATE ON DATABASE {DATABASE} TO dormiostay_app",
            "runtime_role_not_restricted",
        ),
        ("SET LOCAL neon.branch_id = 'br-synthetic'", "hosted_target"),
        ("CREATE ROLE neon_superuser", "hosted_target"),
    ],
    ids=[
        "wrong_database",
        "runtime_role_as_owner",
        "changed_current_user",
        "changed_session_user",
        "owner_as_runtime_role",
        "superuser",
        "bypassrls",
        "createdb",
        "createrole",
        "nologin",
        "membership",
        "schema_create",
        "database_create",
        "neon_settings",
        "neon_role",
    ],
)
def test_the_fixture_stops_before_any_write_on_a_wrong_identity(
    staging: pytest.MonkeyPatch, case: str, reason: str
) -> None:
    owner, runtime = _url(), _runtime_url()
    pending: tuple[str, ...] = ()
    if case == "wrong_database":
        owner = _as(owner, database="postgres")
    elif case == "runtime_role_as_owner":
        owner = runtime
    elif case == "changed_current_user":
        pending = ("SET LOCAL ROLE dormiostay_app",)
    elif case == "changed_session_user":
        pending = ("SET LOCAL SESSION AUTHORIZATION dormiostay_app",)
    elif case == "owner_as_runtime_role":
        runtime = owner
    else:
        pending = (case,)
    before = (_state(), _snapshot())
    with pytest.raises(FixtureRejected) as caught:
        asyncio.run(_recreate_public(owner, runtime, *pending))
    assert str(caught.value) == reason
    # The migrated schema, its revision and every role are untouched.
    assert (_state(), _snapshot()) == before


@pytest.mark.parametrize(
    "url",
    [
        f"postgresql://neondb_owner:x@ep-synthetic.aws.neon.tech/{DATABASE}",
        "postgresql://neondb_owner:x@127.0.0.1/neondb",
        f"postgresql://neondb_owner:x@127.0.0.1/{DATABASE}?host=ep-synthetic.aws.neon.tech",
        f"postgresql://neondb_owner:x@127.0.0.1,ep-synthetic.aws.neon.tech/{DATABASE}",
    ],
    ids=["hosted_host", "production_database", "redirected_host", "several_hosts"],
)
def test_a_production_like_fixture_target_is_rejected_without_connecting(url: str) -> None:
    with pytest.raises(FixtureRejected, match="^target_not_disposable$"):
        _disposable_url(url)


def test_the_fixture_connects_only_after_its_targets_are_validated(
    staging: pytest.MonkeyPatch,
) -> None:
    """The owner mutation is reachable only through validated URLs and a verified runtime role."""
    before = _state()
    for wrong in (f"postgresql://neondb_owner:x@db.example.com/{DATABASE}", ""):
        _runtime_url.cache_clear()
        with staging.context() as patch:
            patch.setenv("TEST_DATABASE_URL", wrong)
            with pytest.raises((FixtureRejected, pytest.fail.Exception)):
                asyncio.run(_recreate_public(_url(), _runtime_url()))
        assert _state() == before
    _runtime_url.cache_clear()
    asyncio.run(_recreate_public(_url(), _runtime_url()))
    with pytest.raises(DBAPIError):
        _state()  # Positive control: with every identity verified, the schema is recreated.


# --- A migration owner that is not a superuser, as on the hosted database ---

ORDINARY_OWNER = "db07_ordinary_owner"
LAST, BEFORE_LAST = REVISION_CHAIN[-1], REVISION_CHAIN[-2]


@pytest.fixture(
    params=["NOCREATEDB NOCREATEROLE NOBYPASSRLS", "CREATEDB CREATEROLE BYPASSRLS REPLICATION"],
    ids=["ordinary", "neon_like"],
)
def ordinary_owner(request: pytest.FixtureRequest, staging: pytest.MonkeyPatch) -> Iterator[str]:
    """Own the disposable schema with a temporary role and migrate it to 0001 as that role."""
    password = secrets.token_hex(16)
    url = _as(_url(), username=ORDINARY_OWNER, password=password)

    async def verified(connection: AsyncConnection, identity: ApprovedTargetIdentity) -> None:
        await _verify_fixture_owner(connection, frozenset({ORDINARY_OWNER}))
        assert not await connection.scalar(
            text("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
        )

    def remove() -> None:
        asyncio.run(_recreate_public(_url(), _runtime_url()))
        _execute(
            f"DO $$ BEGIN IF to_regrole('{ORDINARY_OWNER}') IS NOT NULL THEN "
            f"EXECUTE 'DROP OWNED BY {ORDINARY_OWNER}'; END IF; END $$",
            f"DROP ROLE IF EXISTS {ORDINARY_OWNER}",
        )

    remove()
    try:
        _execute(
            f"CREATE ROLE {ORDINARY_OWNER} LOGIN NOSUPERUSER {request.param} PASSWORD '{password}'",
            # Needed for the trusted pg_trgm extension. The hosted owner owns its database.
            f"GRANT CREATE ON DATABASE {DATABASE} TO {ORDINARY_OWNER}",
            f"ALTER SCHEMA public OWNER TO {ORDINARY_OWNER}",
            # The default owner's grant was replaced by the new owner's.
            f"GRANT USAGE ON SCHEMA public TO {RUNTIME_ROLE}",
        )
        _disposable_upgrade(staging, url, FIRST)
        staging.setattr(
            incremental_migration,
            "resolve_migration_target",
            lambda *args, **kwargs: (validate_test_url(url, DATABASE), IDENTITY),
        )
        staging.setattr(incremental_migration, "verify_grant_connection", verified)
        yield url
    finally:
        remove()


def _disposable_upgrade(monkeypatch: pytest.MonkeyPatch, url: str, target: str) -> None:
    """Run the plain `alembic upgrade` that local databases use, as the owner in `url`."""
    with monkeypatch.context() as patch:
        for name in ("MIGRATION_MODE", "MIGRATION_ENVIRONMENT", "MIGRATION_CONFIRMATION"):
            patch.delenv(name, raising=False)
        patch.setenv("TEST_DATABASE_NAME", DATABASE)
        patch.setenv("DATABASE_URL_DIRECT", url)
        alembic.command.upgrade(CONFIG, target)


async def _no_parameter_privileges(connection: AsyncConnection) -> None:
    assert await connection.scalar(text("SELECT count(*) FROM pg_parameter_acl")) == 0


def test_an_owner_that_is_not_a_superuser_can_grant_and_seed_the_catalog(
    staging: pytest.MonkeyPatch, ordinary_owner: str, capsys: pytest.CaptureFixture[str]
) -> None:
    """The first owner is held to forced row-level security. The second bypasses it, as on Neon."""
    target = (validate_test_url(ordinary_owner, DATABASE), IDENTITY)
    staging.setattr(incremental_migration, "resolve_grant_target", lambda *a, **k: target)
    for revision in (SECOND, THIRD):
        assert _upgrade(staging, revision) is None
    for *arguments, confirmation in (
        ("grant", "catalog", "staging:grant:catalog"),
        ("grant", "audit", "staging:grant:audit"),
        ("seed", "staging:seed:catalog"),
    ):
        staging.setenv("MIGRATION_CONFIRMATION", confirmation)
        assert staging_catalog(arguments) == 0
    first = _rows()
    assert {table: len(first[table]) for table in CATALOG_TABLES} == SEEDED
    assert len(first["audit_logs"]) == sum(SEEDED.values())
    assert staging_catalog(["seed"]) == 0
    assert "locations=0, institutions=0, amenities=0, categories=0" in capsys.readouterr().out
    assert _rows() == first
    for table, count in SEEDED.items():
        assert _as_runtime("guest", f"SELECT count(*) FROM {table}") == [count]


def test_an_ordinary_owner_can_run_every_step_and_the_lookups_work(
    staging: pytest.MonkeyPatch, ordinary_owner: str
) -> None:
    for target in REVISION_CHAIN[1:]:
        assert _upgrade(staging, target) is None
        for delta in GRANT_DELTAS:
            if delta.minimum_revision == target:
                _apply_delta(delta.delta_id, url=ordinary_owner)
    assert _state()[0] == LAST
    asyncio.run(_with_connection(_no_parameter_privileges))

    approved, pending = (
        "00000000-0000-4000-8000-00000000000a",
        "00000000-0000-4000-8000-00000000000b",
    )
    _execute(
        "SELECT set_config('app.role', 'system', true), set_config('app.user_id', '', true)",
        "INSERT INTO users (id, email, password_hash, role, status) VALUES "
        f"('{approved}', 'approved@example.test', 'x', 'owner', 'active'), "
        f"('{pending}', 'pending@example.test', 'x', 'owner', 'active')",
        "INSERT INTO host_applications "
        "(owner_id, status, legal_name, contact_phone, property_address, submitted_at) VALUES "
        f"('{approved}', 'approved', 'A', '+910000000000', 'A', now()), "
        f"('{pending}', 'submitted', 'B', '+910000000000', 'B', now())",
    )

    async def as_runtime(connection: AsyncConnection) -> None:
        eligible = text("SELECT dormiostay_is_eligible_owner(CAST(:id AS uuid))")
        context = text("SELECT current_setting('app.role'), current_setting('app.user_id')")
        for role, user in (("guest", ""), ("tenant", pending)):
            async with connection.begin():
                await connection.execute(
                    text(
                        "SELECT set_config('app.role', :role, true), "
                        "set_config('app.user_id', :user, true)"
                    ),
                    {"role": role, "user": user},
                )
                assert await connection.scalar(eligible, {"id": approved}) is True
                assert await connection.scalar(eligible, {"id": pending}) is False
                # One statement: a later expression must not see the function's system context.
                row = await connection.execute(
                    text(
                        "SELECT dormiostay_is_eligible_owner(CAST(:id AS uuid)), "
                        "current_setting('app.role')"
                    ),
                    {"id": approved},
                )
                assert tuple(row.one()) == (True, role)
                await connection.execute(
                    text("SELECT * FROM dormiostay_visit_participants(gen_random_uuid())")
                )
                assert tuple((await connection.execute(context)).one()) == (role, user)
                # Row-level security is back to the caller's own view.
                assert await connection.scalar(text("SELECT count(*) FROM host_applications")) == 0
        for call in (
            "dormiostay_lookup_owner_eligibility(gen_random_uuid())",
            "dormiostay_lookup_visit_participants(gen_random_uuid(), 'tenant', gen_random_uuid())",
        ):
            async with connection.begin():
                with pytest.raises(DBAPIError) as caught:
                    await connection.execute(text(f"SELECT {call}"))
                assert getattr(caught.value.orig, "sqlstate", None) == "42501"

    asyncio.run(_with_connection(as_runtime, _runtime_url()))


# What 0006 and 0011 created before they were corrected, as it exists in local databases.
_LEGACY_ELIGIBILITY = """
        CREATE OR REPLACE FUNCTION public.dormiostay_lookup_owner_eligibility(target_owner_id uuid)
        RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
        SET app.role = 'system' SET app.user_id = '' AS $$
          SELECT EXISTS (
            SELECT 1
            FROM public.users u
            JOIN public.host_applications ha ON ha.owner_id = u.id
            WHERE u.id = target_owner_id
              AND u.role = 'owner'
              AND u.status = 'active'
              AND ha.status = 'approved'
          )
        $$
"""
_LEGACY_PARTICIPANTS = """
        CREATE OR REPLACE FUNCTION public.dormiostay_lookup_visit_participants(
            target_visit_id uuid,
            caller_role text,
            caller_id uuid
        )
        RETURNS TABLE(owner_phone text, tenant_name text)
        LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
        SET app.role = 'system' SET app.user_id = '' AS $$
          SELECT
            CASE
              WHEN caller_role = 'tenant'
                AND v.tenant_id = caller_id
                AND v.status IN ('accepted', 'confirmed', 'completed')
              THEN op.phone
              ELSE NULL
            END AS owner_phone,
            CASE
              WHEN caller_role = 'owner'
                AND p.owner_id = caller_id
              THEN tp.full_name
              ELSE NULL
            END AS tenant_name
          FROM public.visits v
          JOIN public.properties p ON p.id = v.property_id
          LEFT JOIN public.user_profiles op ON op.user_id = p.owner_id
          LEFT JOIN public.user_profiles tp ON tp.user_id = v.tenant_id
          WHERE v.id = target_visit_id
            AND (
              (caller_role = 'tenant' AND v.tenant_id = caller_id)
              OR (caller_role = 'owner' AND p.owner_id = caller_id)
            )
        $$
"""
_LOOKUPS = (
    "SELECT proname, array_to_string(proconfig, ','), md5(prosrc), proowner::regrole::text, "
    "array_to_string(proacl, ',') FROM pg_proc WHERE proname LIKE 'dormiostay\\_lookup\\_%' "
    "ORDER BY proname"
)


def test_0013_repairs_a_database_with_the_first_lookup_functions(
    staging: pytest.MonkeyPatch, ordinary_owner: str
) -> None:
    async def lookups(connection: AsyncConnection) -> list[tuple[Any, ...]]:
        return [tuple(row) for row in (await connection.execute(text(_LOOKUPS))).all()]

    rev_0012 = "0012_owner_availability"
    rev_0013 = "0013_lookup_function_context"
    _disposable_upgrade(staging, ordinary_owner, rev_0012)
    corrected = asyncio.run(_with_connection(lookups))
    # Only the superuser can install the first version, as local and CI owners did.
    with pytest.raises(DBAPIError, match="permission denied to set parameter"):
        asyncio.run(
            _with_connection(
                lambda connection: connection.execute(text(_LEGACY_ELIGIBILITY)), ordinary_owner
            )
        )
    _execute(_LEGACY_ELIGIBILITY, _LEGACY_PARTICIPANTS)
    legacy = asyncio.run(_with_connection(lookups))
    assert [(row[1], row[2]) for row in legacy] == [
        ("search_path=pg_catalog,app.role=system,app.user_id=", digest)
        for digest in ("bc234103f827e11d8416f5b2eae5c839", "b186604e4a5fed4c7a72b848707ecf6d")
    ]
    # The staging mode refuses the unreviewed definitions; it never repairs them itself.
    before = _state()
    assert _upgrade(staging, rev_0013) == _failed("object_inventory_mismatch")
    assert _state() == before

    _disposable_upgrade(staging, ordinary_owner, rev_0013)
    assert asyncio.run(_with_connection(lookups)) == corrected
    # Read as the owner, because policy roles are recorded relative to the reader.
    objects = asyncio.run(_with_connection(read_inventory, ordinary_owner))
    assert objects == expected_inventory(rev_0013)
    assert (_state()[0], _state()[2]) == (rev_0013, before[2])


def test_array_types_are_counted_unless_their_element_belongs_to_an_extension(
    staging: pytest.MonkeyPatch, ordinary_owner: str
) -> None:
    """PostgreSQL 16 does not mark pg_trgm's array type, which the superuser owns here."""

    async def check(connection: AsyncConnection) -> None:
        async with connection.begin() as transaction:
            owner = text("SELECT typowner::regrole::text FROM pg_type WHERE typname = '_gtrgm'")
            assert await connection.scalar(owner) != ORDINARY_OWNER
            await connection.execute(text(f"SET LOCAL ROLE {ORDINARY_OWNER}"))
            assert await count_foreign_owned_objects(connection) == 0
            await connection.execute(text("RESET ROLE"))
            await connection.execute(text("CREATE TYPE foreign_owned AS ENUM ('a')"))
            await connection.execute(text(f"SET LOCAL ROLE {ORDINARY_OWNER}"))
            # The type and its array type.
            assert await count_foreign_owned_objects(connection) == 2
            await transaction.rollback()

    asyncio.run(_with_connection(check))
