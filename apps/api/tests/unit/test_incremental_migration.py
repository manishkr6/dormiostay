"""Offline tests for the incremental staging migration mode and the runtime grant allowlist.

No test here opens a network connection: the target resolver receives a synthetic control plane,
and database checks use mock connections.
"""

from __future__ import annotations

import ast
import contextlib
import io
import re
import shutil
import ssl
import subprocess
import sys
import warnings
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import alembic.command
import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory

from app.db import incremental_migration
from app.db.grant_allowlist import (
    BOUNDARY_GRANTS,
    GRANT_DELTAS,
    BoundaryGrants,
    GrantRejected,
    ObjectGrant,
    allowed_privileges,
    authorize_grant_delta,
    boundary_tokens,
    unexpected_privileges,
)
from app.db.incremental_migration import (
    IncrementalMigrationError,
    IncrementalPlan,
    apply_grant_delta,
    required_confirmation,
    resolve_incremental_plan,
    run_incremental_upgrade,
    verify_runtime_role_security,
)
from app.db.migration_guard import (
    APPROVED_STAGING_HOST,
    APPROVED_STAGING_MIGRATION_ROLE,
    PROTECTED_PRODUCTION_BRANCH_ID,
    resolve_migration_target,
    verify_migration_connection,
)
from app.db.migration_inventory import BASELINE_REVISION, REVISION_CHAIN, expected_inventory
from scripts.check_t06_pg_junit import (
    EXPECTED_DB07_POSTGRES_MODULE,
    EXPECTED_DB07_POSTGRES_TESTS,
)
from scripts.check_t06_pg_junit import main as check_pg_junit
from tests.unit.test_staging_migration_guard import (
    VALID_STAGING_URL,
    MockControlPlaneTransport,
    _build_mock_connection,
    _build_synthetic_approved_identity,
)

API_DIR = Path(__file__).resolve().parents[2]
STEPS = list(zip(REVISION_CHAIN, REVISION_CHAIN[1:], strict=False))
FIRST, SECOND, THIRD = REVISION_CHAIN[:3]
SECRET = "secret_pass"
MIGRATION_VARIABLES = (
    "MIGRATION_MODE",
    "MIGRATION_ENVIRONMENT",
    "MIGRATION_CONFIRMATION",
    "MIGRATION_ACTION",
    "MIGRATION_OFFLINE",
    "ALEMBIC_OFFLINE",
    "TEST_DATABASE_NAME",
    "NEON_API_KEY",
)


@pytest.fixture(autouse=True)
def incremental_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """Authorize 0001 to 0002 and isolate the test from local env files and arguments."""
    for name in MIGRATION_VARIABLES:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr("sys.argv", ["alembic"])
    monkeypatch.setattr("dotenv.load_dotenv", lambda *args, **kwargs: False)
    monkeypatch.setenv("DATABASE_URL_DIRECT", VALID_STAGING_URL)
    monkeypatch.setenv("MIGRATION_MODE", "incremental")
    monkeypatch.setenv("MIGRATION_ENVIRONMENT", "staging")
    monkeypatch.setenv("MIGRATION_CONFIRMATION", required_confirmation(FIRST, SECOND))


def _script() -> ScriptDirectory:
    return ScriptDirectory(str(API_DIR / "alembic"))


def _environment(
    revision: object = SECOND, command: str = "upgrade", **options: object
) -> SimpleNamespace:
    """Represent the Alembic environment built by `alembic <command> <revision>`."""

    def operation() -> None: ...

    operation.__name__ = command
    return SimpleNamespace(
        config=None,
        script=_script(),
        context_opts={"fn": operation, "destination_rev": revision, **options},
    )


def _resolve(
    url: str | None = VALID_STAGING_URL,
    environment: SimpleNamespace | None = None,
    **control_plane: Any,
) -> IncrementalPlan:
    return resolve_incremental_plan(
        url,
        environment or _environment(),
        control_plane_transport=MockControlPlaneTransport(**control_plane),
    )


def _rejection(**kwargs: Any) -> str:
    """Return the reason code, after checking that the error exposes nothing else."""
    with pytest.raises(IncrementalMigrationError) as caught:
        _resolve(**kwargs)
    assert str(caught.value) == caught.value.reason
    assert re.fullmatch(r"[a-z_]+", caught.value.reason)
    assert caught.value.__cause__ is None
    assert caught.value.__suppress_context__ or caught.value.__context__ is None
    return caught.value.reason


# --- Plan: one explicit, confirmed step on the approved target ---


@pytest.mark.parametrize(("predecessor", "target"), STEPS)
def test_each_reviewed_step_is_accepted_only_with_its_own_confirmation(
    monkeypatch: pytest.MonkeyPatch, predecessor: str, target: str
) -> None:
    monkeypatch.setenv("MIGRATION_CONFIRMATION", required_confirmation(predecessor, target))
    plan = _resolve(environment=_environment(target))
    assert (plan.predecessor, plan.target) == (predecessor, target)
    assert plan.url.host == APPROVED_STAGING_HOST
    assert plan.identity.control_plane_verified

    for other in STEPS:
        if other != (predecessor, target):
            monkeypatch.setenv("MIGRATION_CONFIRMATION", required_confirmation(*other))
            assert _rejection(environment=_environment(target)) == "confirmation_mismatch"


@pytest.mark.parametrize(
    "confirmation",
    [
        None,
        "",
        "staging",
        "yes",
        f"staging:{SECOND}",
        f"production:{FIRST}:{SECOND}",
        f"staging:{FIRST}:{SECOND} ",
        f"staging:{SECOND}:{SECOND}",
    ],
)
def test_missing_or_inexact_confirmation_is_rejected(
    monkeypatch: pytest.MonkeyPatch, confirmation: str | None
) -> None:
    if confirmation is None:
        monkeypatch.delenv("MIGRATION_CONFIRMATION")
    else:
        monkeypatch.setenv("MIGRATION_CONFIRMATION", confirmation)
    assert _rejection() == "confirmation_mismatch"


def test_a_skipped_revision_cannot_be_confirmed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MIGRATION_CONFIRMATION", required_confirmation(FIRST, THIRD))
    assert _rejection(environment=_environment(THIRD)) == "confirmation_mismatch"


@pytest.mark.parametrize(
    "revision",
    ["head", "heads", "base", "+1", "-1", "0002", "unknown", FIRST, f"{FIRST}:{SECOND}", None, ()],
)
def test_only_an_explicit_full_revision_is_accepted(revision: object) -> None:
    assert _rejection(environment=_environment(revision)) == "explicit_next_revision_required"


def test_a_starting_revision_is_rejected() -> None:
    environment = _environment(starting_rev=FIRST)
    assert _rejection(environment=environment) == "explicit_next_revision_required"


@pytest.mark.parametrize("name", ["MIGRATION_OFFLINE", "ALEMBIC_OFFLINE"])
def test_offline_flags_are_rejected(monkeypatch: pytest.MonkeyPatch, name: str) -> None:
    monkeypatch.setenv(name, "1")
    assert _rejection() == "offline_rejected"


def test_a_declared_downgrade_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MIGRATION_ACTION", "downgrade")
    assert _rejection() == "downgrade_rejected"


def test_a_disposable_target_override_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TEST_DATABASE_NAME", "dormiostay_t03_test_ci")
    assert _rejection() == "disposable_override_rejected"
    local = "postgresql://neondb_owner:secret_pass@127.0.0.1:5432/dormiostay_t03_test_ci"
    assert _rejection(url=local) == "disposable_override_rejected"
    monkeypatch.delenv("TEST_DATABASE_NAME")
    assert _rejection(url=local) == "target_rejected"


@pytest.mark.parametrize("environment", [None, "production", "Staging", "preview"])
def test_only_the_staging_environment_is_accepted(
    monkeypatch: pytest.MonkeyPatch, environment: str | None
) -> None:
    if environment is None:
        monkeypatch.delenv("MIGRATION_ENVIRONMENT")
    else:
        monkeypatch.setenv("MIGRATION_ENVIRONMENT", environment)
    assert _rejection() == "staging_environment_required"


def _url(old: str, new: str) -> str:
    assert old in VALID_STAGING_URL
    return VALID_STAGING_URL.replace(old, new)


@pytest.mark.parametrize(
    ("url", "reason"),
    [
        (None, "target_rejected"),
        ("postgresql://[broken", "target_rejected"),
        (_url(".c-5.", "-pooler.c-5."), "pooled_connection_rejected"),
        (_url(APPROVED_STAGING_HOST, "ep-other-1.aws.neon.tech"), "target_rejected"),
        (_url(":5432/neondb", ":5432/other"), "target_rejected"),
        (_url("neondb_owner:", "dormiostay_app:"), "target_rejected"),
        (_url("neondb_owner:", "someone_else:"), "target_rejected"),
        (_url("neondb_owner:secret_pass", "neondb_owner"), "target_rejected"),
        (VALID_STAGING_URL + f"&options={PROTECTED_PRODUCTION_BRANCH_ID}", "target_rejected"),
        (VALID_STAGING_URL + "&host=127.0.0.1", "target_rejected"),
        (_url("?sslmode=verify-full", ""), "target_rejected"),
        *[
            (_url("verify-full", mode), "target_rejected")
            for mode in ("disable", "allow", "prefer", "require", "verify-ca")
        ],
        (VALID_STAGING_URL + "&sslmode=disable", "target_rejected"),
    ],
)
def test_wrong_targets_are_rejected_without_exposing_them(url: str | None, reason: str) -> None:
    assert _rejection(url=url) == reason


@pytest.mark.parametrize(
    "metadata",
    [
        {"project_id": "other-project"},
        {"branch_id": PROTECTED_PRODUCTION_BRANCH_ID},
        {"branch_name": "production"},
        {"endpoint_branch_id": PROTECTED_PRODUCTION_BRANCH_ID},
        {"endpoint_id": "ep-other"},
        {"endpoint_host": "ep-other.aws.neon.tech"},
        {"empty_endpoints": True},
        {"fail_status": 401},
    ],
)
def test_a_wrong_or_unverifiable_neon_identity_is_rejected(metadata: dict[str, Any]) -> None:
    assert _rejection(**metadata) == "target_rejected"


def _changed_script(
    tmp_path: Path, name: str, predecessor: str, successor: str | None = None, extra: str = ""
) -> ScriptDirectory:
    """Copy the real migrations and add one, optionally inserted in front of `successor`."""
    directory = tmp_path / "alembic"
    shutil.copytree(API_DIR / "alembic", directory, ignore=shutil.ignore_patterns("__pycache__"))
    (directory / "versions" / f"{name}.py").write_text(
        f'revision = "{name}"\ndown_revision = "{predecessor}"\n{extra}\n'
        "def upgrade() -> None: ...\ndef downgrade() -> None: ...\n",
        encoding="utf-8",
    )
    if successor is not None:
        path = directory / "versions" / f"{successor}.py"
        source = path.read_text("utf-8")
        changed = re.sub(
            rf'^(down_revision\b.*= )"{predecessor}"', rf'\1"{name}"', source, flags=re.M
        )
        assert changed != source
        path.write_text(changed, encoding="utf-8")
    return ScriptDirectory(str(directory))


def _assert_chain_rejected(
    monkeypatch: pytest.MonkeyPatch, script: object, target: str = SECOND
) -> None:
    predecessor = REVISION_CHAIN[REVISION_CHAIN.index(target) - 1]
    monkeypatch.setenv("MIGRATION_CONFIRMATION", required_confirmation(predecessor, target))
    contacted = MagicMock(side_effect=AssertionError("target resolution was reached"))
    monkeypatch.setattr(incremental_migration, "resolve_migration_target", contacted)
    environment = _environment(target)
    environment.script = script
    assert _rejection(environment=environment) == "script_chain_mismatch"
    contacted.assert_not_called()


@pytest.mark.parametrize(
    "target", [target for predecessor, target in STEPS if predecessor != "0005_host_applications"]
)
def test_an_unexpected_intermediate_revision_blocks_every_other_step(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, target: str
) -> None:
    script = _changed_script(
        tmp_path, "0005a_unreviewed", "0005_host_applications", "0006_properties"
    )
    # The head and the requested step look exactly as reviewed.
    assert script.get_heads() == [REVISION_CHAIN[-1]]
    requested = script.get_revision(target)
    assert requested is not None
    assert requested.down_revision == REVISION_CHAIN[REVISION_CHAIN.index(target) - 1]
    _assert_chain_rejected(monkeypatch, script, target)


@pytest.mark.parametrize(
    ("name", "predecessor", "extra"),
    [
        ("0018_unreviewed", REVISION_CHAIN[-1], ""),
        ("0007a_branch", "0007_property_moderation", ""),
        ("0018_dependent", REVISION_CHAIN[-1], f'depends_on = "{FIRST}"'),
    ],
    ids=["new_head", "second_head", "dependency"],
)
def test_an_unreviewed_migration_file_blocks_every_step(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, name: str, predecessor: str, extra: str
) -> None:
    _assert_chain_rejected(monkeypatch, _changed_script(tmp_path, name, predecessor, extra=extra))


def test_a_missing_or_unreadable_history_is_rejected(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    script = _changed_script(tmp_path, "0018_unreviewed", REVISION_CHAIN[-1])
    (tmp_path / "alembic" / "versions" / "0006_properties.py").unlink()
    broken = ScriptDirectory(script.dir)
    with warnings.catch_warnings():
        # Alembic warns about the missing predecessor before it fails.
        warnings.simplefilter("ignore")
        _assert_chain_rejected(monkeypatch, broken)
    _assert_chain_rejected(monkeypatch, None)


def test_a_reviewed_revision_with_a_dependency_is_rejected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    items = [
        SimpleNamespace(revision=revision, down_revision=previous, dependencies=None)
        for revision, previous in zip(REVISION_CHAIN, (None, *REVISION_CHAIN), strict=False)
    ]
    script = SimpleNamespace(walk_revisions=lambda: reversed(items))
    environment = _environment()
    environment.script = script
    assert _resolve(environment=environment).target == SECOND
    items[8].dependencies = FIRST
    _assert_chain_rejected(monkeypatch, script)


# --- The real Alembic commands, stopped before any target is contacted ---


@pytest.mark.parametrize(
    ("command", "arguments", "options", "reason"),
    [
        ("upgrade", ("head",), {}, "explicit_next_revision_required"),
        ("upgrade", ("+1",), {}, "explicit_next_revision_required"),
        ("upgrade", (SECOND,), {"sql": True}, "offline_rejected"),
        ("upgrade", (THIRD,), {}, "confirmation_mismatch"),
        ("downgrade", ("-1",), {}, "downgrade_rejected"),
        ("downgrade", ("base",), {}, "downgrade_rejected"),
        ("downgrade", (FIRST,), {}, "downgrade_rejected"),
        ("stamp", (SECOND,), {}, "stamp_rejected"),
        ("stamp", ("head",), {"purge": True}, "stamp_rejected"),
        ("current", (), {}, "command_not_upgrade"),
        ("ensure_version", (), {}, "command_not_upgrade"),
    ],
)
def test_alembic_commands_are_rejected_before_contacting_the_target(
    monkeypatch: pytest.MonkeyPatch,
    command: str,
    arguments: tuple[str, ...],
    options: dict[str, Any],
    reason: str,
) -> None:
    contacted = MagicMock(side_effect=AssertionError("target resolution was reached"))
    monkeypatch.setattr(incremental_migration, "resolve_migration_target", contacted)
    output = io.StringIO()
    with (
        contextlib.redirect_stdout(output),
        contextlib.redirect_stderr(output),
        pytest.raises(SystemExit) as caught,
    ):
        getattr(alembic.command, command)(
            Config(str(API_DIR / "alembic.ini")), *arguments, **options
        )
    assert caught.value.code == f"MIGRATION_TARGET_REJECTED: {reason}"
    assert output.getvalue() == ""
    contacted.assert_not_called()


@pytest.mark.parametrize("mode", ["", "foundation", "Incremental", "INCREMENTAL "])
def test_an_unknown_mode_never_falls_back_to_another_mode(
    monkeypatch: pytest.MonkeyPatch, mode: str
) -> None:
    monkeypatch.setenv("MIGRATION_MODE", mode)
    with pytest.raises(SystemExit) as caught:
        alembic.command.upgrade(Config(str(API_DIR / "alembic.ini")), SECOND)
    assert caught.value.code == "MIGRATION_TARGET_REJECTED: mode_unknown"


def test_control_plane_failure_output_contains_no_credentials(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The whole Alembic command fails closed without NEON_API_KEY and prints a code only."""
    output = io.StringIO()
    with (
        contextlib.redirect_stdout(output),
        contextlib.redirect_stderr(output),
        pytest.raises(SystemExit) as caught,
    ):
        alembic.command.upgrade(Config(str(API_DIR / "alembic.ini")), SECOND)
    assert caught.value.code == "MIGRATION_TARGET_REJECTED: target_rejected"
    assert caught.value.__suppress_context__
    for secret in (SECRET, APPROVED_STAGING_HOST, APPROVED_STAGING_MIGRATION_ROLE):
        assert secret not in output.getvalue() + str(caught.value)


# --- The default foundation mode keeps its protection ---


@pytest.mark.anyio
async def test_foundation_mode_still_accepts_only_an_empty_schema(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("MIGRATION_MODE")
    _, identity = resolve_migration_target(
        VALID_STAGING_URL,
        migration_env="staging",
        migration_confirmation="staging",
        control_plane_transport=MockControlPlaneTransport(),
    )
    await verify_migration_connection(_build_mock_connection(), identity)
    with pytest.raises(RuntimeError, match="expected empty baseline"):
        await verify_migration_connection(_build_mock_connection(user_tables_count=11), identity)
    with pytest.raises(RuntimeError, match="expected clean unmigrated baseline"):
        await verify_migration_connection(
            _build_mock_connection(alembic_table_exists=True, alembic_rev=FIRST), identity
        )


def test_foundation_mode_rejects_the_incremental_confirmation() -> None:
    with pytest.raises(ValueError, match="Explicit migration confirmation"):
        resolve_migration_target(
            VALID_STAGING_URL,
            migration_env="staging",
            migration_confirmation=required_confirmation(FIRST, SECOND),
            control_plane_transport=MockControlPlaneTransport(),
        )


# --- Connection identity, before the lock and before any change ---


def _connection(lock_available: bool = True, **kwargs: Any) -> AsyncMock:
    """Extend the shared mock with the ownership, schema and lock queries of this mode."""
    connection = _build_mock_connection(**kwargs)
    shared_scalar = connection.scalar.side_effect

    async def scalar(statement: Any, *args: Any, **options: Any) -> Any:
        sql = str(statement)
        if "pg_try_advisory_xact_lock" in sql:
            return lock_available
        if "current_schema()" in sql:
            return "public"
        if "to_regclass" in sql:
            return None
        if "JOIN pg_roles r ON" in sql and sql.startswith("SELECT count(*)"):
            return 0
        return await shared_scalar(statement, *args, **options)

    connection.scalar.side_effect = scalar
    connection.in_transaction = MagicMock(return_value=False)
    transaction = MagicMock()
    transaction.__aenter__ = AsyncMock(return_value=None)
    transaction.__aexit__ = AsyncMock(return_value=False)
    connection.begin = MagicMock(return_value=transaction)
    return connection


async def _run(connection: AsyncMock) -> str:
    plan = _resolve()
    with pytest.raises(IncrementalMigrationError) as caught:
        await run_incremental_upgrade(connection, plan, MagicMock())
    connection.run_sync.assert_not_called()
    assert caught.value.__cause__ is None
    return caught.value.reason


@pytest.mark.anyio
@pytest.mark.parametrize(
    "identity",
    [
        {"user": "dormiostay_app", "session_user": "dormiostay_app"},
        {"user": "postgres"},
        {"session_user": "postgres"},
        {"database": "other"},
        {"branch_id": PROTECTED_PRODUCTION_BRANCH_ID},
        {"branch_id": "br-other"},
        {"branch_id": ""},
        {"project_id": "other"},
        {"endpoint_id": "ep-other"},
        {"is_tls": False},
        {"verify_mode": ssl.CERT_NONE},
        {"check_hostname": False},
        {"cert_hostname": "other.example"},
        {"cert_empty": True},
        {"app_exists": False},
        {"app_elevated_flags": True},
        {"app_has_memberships": True},
        {"app_sch_create": True},
    ],
)
async def test_a_wrong_connection_is_rejected_before_any_change(identity: dict[str, Any]) -> None:
    assert await _run(_connection(**identity)) == "connection_identity_rejected"


@pytest.mark.anyio
async def test_a_verified_connection_reaches_the_lock_and_then_the_baseline_check() -> None:
    """Positive control: the rejections above are not caused by the mock."""
    assert await _run(_connection(lock_available=False)) == "coordination_lock_held"
    assert await _run(_connection()) == "baseline_missing"


@pytest.mark.anyio
async def test_an_open_transaction_is_rejected() -> None:
    connection = _connection()
    connection.in_transaction = MagicMock(return_value=True)
    assert await _run(connection) == "connection_already_in_transaction"
    with pytest.raises(IncrementalMigrationError, match="connection_already_in_transaction"):
        await apply_grant_delta(
            connection,
            _build_synthetic_approved_identity(),
            "accounts",
            "staging:grant:accounts",
        )


# --- Expected objects ---


def test_the_inventory_covers_exactly_the_migration_files() -> None:
    script = _script()
    files = tuple(revision.revision for revision in script.walk_revisions("base", "heads"))
    assert files[::-1] == REVISION_CHAIN
    assert BASELINE_REVISION == REVISION_CHAIN[0] == "0001_foundation"
    for predecessor, target in STEPS:
        added = expected_inventory(target) - expected_inventory(predecessor)
        if target == "0013_lookup_function_context":
            assert not added  # Repairs local databases only; see the test below.
            continue
        assert added, f"{target} changes nothing that can be verified"


def test_no_migration_needs_a_parameter_privilege() -> None:
    """An ordinary owner, such as the hosted one, cannot store app.* settings on a function."""
    versions = API_DIR / "alembic" / "versions"
    for path in versions.glob("*.py"):
        code = path.read_text(encoding="utf-8").split('"""', 2)[-1]
        assert not re.search(r"\bSET\s+\"?app\.", code), path.name

    def definitions(name: str) -> list[str]:
        source = (versions / name).read_text(encoding="utf-8")
        return re.findall(
            r"CREATE (?:OR REPLACE )?FUNCTION (public\.dormiostay_lookup_\w+\(.*?AS \$\$.*?\$\$)",
            source,
            re.S,
        )

    repaired = definitions("0013_lookup_function_context.py")
    assert len(repaired) == 2
    assert repaired == definitions("0006_properties.py") + definitions("0011_visits.py")


# --- Runtime grant allowlist ---


def _statements() -> list[str]:
    return [grant.statement() for delta in GRANT_DELTAS for grant in delta.grants]


def test_every_listed_grant_is_object_specific() -> None:
    assert len({delta.delta_id for delta in GRANT_DELTAS}) == len(GRANT_DELTAS)
    for statement in _statements():
        assert re.fullmatch(
            r"GRANT [A-Z, a-z_()]+ ON (TABLE|FUNCTION) public\.[a-z_]+(\([a-z\[\]]*\))? "
            r"TO dormiostay_app",
            statement,
        )
        for forbidden in ("ALL", "PUBLIC", "SCHEMA", "OPTION", "OWNER", "CREATE", "TRUNCATE"):
            assert not re.search(rf"\b{forbidden}\b", statement)


@pytest.mark.parametrize(
    "grant",
    [
        ObjectGrant("ALL TABLES IN SCHEMA public", ("SELECT",)),
        ObjectGrant("users TO PUBLIC; --", ("SELECT",)),
        ObjectGrant("users, visits", ("SELECT",)),
        ObjectGrant("users", ("ALL",)),
        ObjectGrant("users", ("TRUNCATE",)),
        ObjectGrant("users", ("CREATE",)),
        ObjectGrant("users", ("OWNERSHIP",)),
        ObjectGrant("users", ()),
        ObjectGrant("users", ("SELECT", "DELETE")),
        ObjectGrant("users", ("UPDATE",), ("status) ON users TO PUBLIC; --",)),
        ObjectGrant("saved_properties", ("DELETE",), ("user_id",)),
        ObjectGrant("audit_logs", ("UPDATE",)),
        ObjectGrant("alembic_version", ("SELECT",)),
        ObjectGrant("visit_events", ("INSERT",)),
        ObjectGrant("visit_events", ("INSERT",), ("id",)),
        ObjectGrant("visit_events", ("UPDATE",)),
        ObjectGrant("ALL FUNCTIONS IN SCHEMA public", ("EXECUTE",)),
        ObjectGrant("dormiostay_visit_participants", ("EXECUTE",)),
        ObjectGrant("dormiostay_record_visit_event()", ("EXECUTE",)),
        ObjectGrant("dormiostay_lookup_visit_participants(uuid, text, uuid)", ("EXECUTE",)),
    ],
)
def test_grants_outside_the_allowlist_cannot_be_rendered(grant: ObjectGrant) -> None:
    with pytest.raises(GrantRejected):
        grant.statement()


def test_each_delta_needs_its_own_authorization_and_revision() -> None:
    for delta in GRANT_DELTAS:
        token = f"staging:grant:{delta.delta_id}"
        assert authorize_grant_delta(delta.delta_id, token, delta.minimum_revision) is delta
        index = REVISION_CHAIN.index(delta.minimum_revision)
        assert index >= REVISION_CHAIN.index("0003_row_level_security")
        with pytest.raises(GrantRejected, match="not available"):
            authorize_grant_delta(delta.delta_id, token, REVISION_CHAIN[index - 1])
        for other in (None, "", "staging", "staging:grant:all", f"{token},accounts"):
            with pytest.raises(GrantRejected, match="own explicit authorization"):
                authorize_grant_delta(delta.delta_id, other, REVISION_CHAIN[-1])
    with pytest.raises(GrantRejected, match="not in the reviewed"):
        authorize_grant_delta("all", "staging:grant:all", REVISION_CHAIN[-1])


def test_every_boundary_has_its_own_reviewed_grant_entry() -> None:
    assert [(entry.predecessor, target) for target, entry in BOUNDARY_GRANTS.items()] == STEPS
    for predecessor, target in STEPS:
        # The migrations grant nothing to the runtime role; its grants are separate deltas.
        assert BOUNDARY_GRANTS[target].grants == ()
        assert not {
            token for token in boundary_tokens(predecessor, target) if "dormiostay_app" in token
        }
        new = {
            f"PUBLIC:function:{item.split(':')[1]}"
            for item in expected_inventory(target) - expected_inventory(predecessor)
            if item.startswith("function:")
        }
        public = {
            token
            for token in boundary_tokens(predecessor, target)
            if token.startswith("PUBLIC:function:")
        }
        assert public <= new
    # Cumulative permission is not boundary authorization.
    assert "table:users:SELECT" in allowed_privileges(THIRD)
    assert "table:users:SELECT" not in boundary_tokens(SECOND, THIRD)


def test_an_unlisted_or_unreviewed_boundary_is_rejected() -> None:
    for predecessor, target in ((FIRST, THIRD), (SECOND, "0013_unreviewed"), (FIRST, FIRST)):
        with pytest.raises(GrantRejected, match="no reviewed grant entry"):
            boundary_tokens(predecessor, target)
    for entry in (
        BoundaryGrants(FIRST, (ObjectGrant("users", ("TRUNCATE",)),)),
        BoundaryGrants(FIRST, (ObjectGrant("visit_events", ("INSERT",)),)),
        BoundaryGrants(FIRST, (ObjectGrant("policy_acceptances", ("SELECT",)),)),
        BoundaryGrants(FIRST, public_functions=("dormiostay_visit_participants(uuid)",)),
    ):
        with pytest.raises(GrantRejected):
            entry.tokens()


@pytest.mark.parametrize(
    ("after", "authorized", "reason"),
    [
        ({"a"}, set(), None),
        ({"a", "b"}, {"b"}, None),
        ({"a", "b"}, set(), "unauthorized_privilege_change"),
        ({"a", "b", "c"}, {"b"}, "unauthorized_privilege_change"),
        ({"a"}, {"b"}, "reviewed_privilege_missing"),
        (set(), set(), "unauthorized_privilege_removal"),
    ],
)
def test_the_boundary_delta_must_match_exactly(
    after: set[str], authorized: set[str], reason: str | None
) -> None:
    arguments = (frozenset({"a"}), frozenset(after), frozenset(authorized))
    if reason is None:
        incremental_migration._verify_boundary_delta(*arguments)
        return
    with pytest.raises(IncrementalMigrationError) as caught:
        incremental_migration._verify_boundary_delta(*arguments)
    assert caught.value.reason == reason


@pytest.mark.parametrize(
    ("added", "removed", "reason"),
    [
        ({"table:visits:SELECT"}, set(), None),
        (set(), set(), None),
        ({"table:visits:SELECT"}, {"column:visits:SELECT:id"}, None),
        ({"table:visits:DELETE"}, set(), "unauthorized_privilege_change"),
        (set(), {"held"}, "unauthorized_privilege_removal"),
        (set(), {"column:visits:UPDATE:status"}, "unauthorized_privilege_removal"),
        (set(), {"acl:column:public.visits.id:x:SELECT"}, "unauthorized_privilege_removal"),
    ],
)
def test_a_grant_may_add_only_its_delta_and_remove_nothing(
    added: set[str], removed: set[str], reason: str | None
) -> None:
    delta = next(item for item in GRANT_DELTAS if item.delta_id == "visits")
    before = frozenset({"kept"} | removed)
    arguments = (before, before - removed | added, delta)
    if reason is None:
        incremental_migration._verify_grant_delta(*arguments)
        return
    with pytest.raises(IncrementalMigrationError) as caught:
        incremental_migration._verify_grant_delta(*arguments)
    assert caught.value.reason == reason


@pytest.mark.anyio
async def test_an_unreadable_runtime_role_property_fails_closed() -> None:
    checks = incremental_migration._RUNTIME_ROLE_VIOLATIONS
    connection = AsyncMock()
    result = connection.execute.return_value = MagicMock()
    result.first.return_value = (False,) * len(checks)
    await verify_runtime_role_security(connection)
    result.first.return_value = None
    with pytest.raises(IncrementalMigrationError, match="^runtime_role_missing$"):
        await verify_runtime_role_security(connection)
    for index, (reason, _) in enumerate(checks):
        for value in (True, None):
            row: list[bool | None] = [False] * len(checks)
            row[index] = value
            result.first.return_value = tuple(row)
            with pytest.raises(IncrementalMigrationError, match=f"^{reason}$"):
                await verify_runtime_role_security(connection)


def test_visit_history_and_availability_privileges() -> None:
    final = allowed_privileges(REVISION_CHAIN[-1])
    assert {token for token in final if "visit_events" in token} == {"table:visit_events:SELECT"}
    assert {token for token in final if token.startswith("table:visits:")} == {
        "table:visits:SELECT"
    }
    # T23-D6: the availability migration needs no new runtime privilege.
    assert allowed_privileges("0013_lookup_function_context") == allowed_privileges("0011_visits")
    # T-31: notifications + admin_email_outbox_summary privileges.
    assert {token for token in final if "notifications" in token} == {
        "table:notifications:SELECT",
        "table:notifications:INSERT",
        "column:notifications:UPDATE:read_at",
        "column:notifications:UPDATE:updated_at",
    }
    assert {token for token in final if "admin_email_outbox_summary" in token} == {
        "table:admin_email_outbox_summary:SELECT"
    }
    # T-32: no DELETE, no whole-table write, and no change to a recorded moderation action.
    t32 = {token for token in final if ":reports:" in token or ":moderation_actions:" in token}
    assert {token for token in t32 if token.startswith("table:")} == {
        "table:reports:SELECT",
        "table:moderation_actions:SELECT",
    }
    assert {token for token in t32 if ":UPDATE:" in token} == {
        "column:reports:UPDATE:status",
        "column:reports:UPDATE:review_version",
        "column:reports:UPDATE:updated_at",
    }
    assert "function:dormiostay_visit_counterparty(uuid)" in final
    # T-44: three insertable columns, so the server alone sets the time; nothing is readable.
    assert {token for token in final if ":policy_acceptances:" in token} == {
        "column:policy_acceptances:INSERT:user_id",
        "column:policy_acceptances:INSERT:document",
        "column:policy_acceptances:INSERT:version",
    }
    # Daily views: the counter is the only column that can change.
    assert {token for token in final if ":listing_daily_views:" in token} == {
        "table:listing_daily_views:SELECT",
        "column:listing_daily_views:INSERT:property_id",
        "column:listing_daily_views:INSERT:view_date",
        "column:listing_daily_views:INSERT:view_count",
        "column:listing_daily_views:UPDATE:view_count",
    }


def test_unexpected_privileges_are_reported_per_revision() -> None:
    def unexpected(*tokens: str, revision: str = THIRD) -> frozenset[str]:
        return unexpected_privileges(frozenset(tokens), revision)

    assert not unexpected("table:users:SELECT", "column:users:SELECT:email")
    assert not unexpected("PUBLIC:function:dormiostay_current_user_id()")
    for token in (
        "table:users:DELETE",
        "column:users:REFERENCES:email",
        "column:user_profiles:UPDATE:user_id",
        "table:admin_mfa:SELECT",
        "PUBLIC:table:users",
        "PUBLIC:function:dormiostay_visit_participants(uuid)",
        "grant_option:table:users",
        "default_acl",
        "schema:other:USAGE",
        "schema:other:CREATE",
        "database:TEMPORARY",
        "grant_option:database:CONNECT",
        "grant_option:schema:public:USAGE",
        "parameter:log_statement:SET",
        "sequence:x:USAGE",
    ):
        assert unexpected(token) == {token}
    assert unexpected("table:users:SELECT", revision=SECOND) == {"table:users:SELECT"}


WORKFLOW = API_DIR.parents[1] / ".github" / "workflows" / "ci.yml"


def test_ci_applies_exactly_the_allowlisted_grants() -> None:
    """The gates must not pass because of a privilege that staging will not have."""
    workflow = WORKFLOW.read_text("utf-8")
    tokens: set[str] = set()
    for privileges, kind, objects in re.findall(
        r"GRANT ((?:[A-Z]+(?: \([^)]*\))?,?\s+)+)ON (TABLE |FUNCTION )?"
        r"([^;'\"]+?)\s+TO dormiostay_app",
        workflow,
    ):
        for name in re.split(r",\s*(?![^()]*\))", objects.removeprefix("DATABASE ")):
            name = name.strip().removeprefix("public.")
            if kind == "FUNCTION ":
                tokens.add(f"function:{name}")
                continue
            for privilege, columns in re.findall(r"([A-Z]+)(?: \(([^)]*)\))?", privileges):
                if privilege in {"CONNECT", "USAGE"}:
                    continue
                tokens |= ObjectGrant(
                    name, (privilege,), tuple(filter(None, re.split(r",\s*", columns)))
                ).tokens()
    assert tokens == allowed_privileges(REVISION_CHAIN[-1])


def test_unused_privileges_are_not_granted() -> None:
    final = allowed_privileges(REVISION_CHAIN[-1])
    assert not {token for token in final if "platform_settings" in token}
    assert "column:user_profiles:UPDATE:avatar_url" not in final
    assert "column:user_profiles:UPDATE:institution_id" not in final
    # Nothing in the application reads or writes the settings table.
    for path in (API_DIR / "app").rglob("*.py"):
        if path.parent.name != "models" and path.name not in {
            "grant_guard.py",
            "migration_inventory.py",
        }:
            source = path.read_text(encoding="utf-8")
            assert "platform_settings" not in source and "PlatformSetting" not in source, path


def test_outbox_updates_are_limited_to_the_columns_the_code_assigns() -> None:
    """Compare the grant with every outbox attribute assigned by the worker and the webhook."""
    assigned = {"updated_at"}  # Set by the ORM on every update.
    for source, names in (
        ("services/email_worker.py", {"item"}),
        ("services/email_service.py", {"item"}),
        ("api/v1/webhooks.py", {"outbox_item"}),
    ):
        for node in ast.walk(ast.parse((API_DIR / "app" / source).read_text(encoding="utf-8"))):
            targets = (
                node.targets
                if isinstance(node, ast.Assign)
                else [node.target]
                if isinstance(node, ast.AugAssign)
                else []
            )
            assigned |= {
                target.attr
                for target in targets
                if isinstance(target, ast.Attribute)
                and isinstance(target.value, ast.Name)
                and target.value.id in names
            }
    prefix = "column:email_outbox:UPDATE:"
    final = allowed_privileges(REVISION_CHAIN[-1])
    assert {token.removeprefix(prefix) for token in final if token.startswith(prefix)} == assigned
    assert "table:email_outbox:UPDATE" not in final


# --- CI enforcement of the PostgreSQL identities ---


def test_the_expected_identities_match_the_collected_tests() -> None:
    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            "--collect-only",
            "-q",
            "tests/integration/test_db07_incremental_migration_postgres.py",
        ],
        cwd=API_DIR,
        capture_output=True,
        text=True,
        timeout=60,
    )
    collected = [line.split("::", 1)[1] for line in result.stdout.splitlines() if "::" in line]
    assert tuple(collected) == EXPECTED_DB07_POSTGRES_TESTS
    assert len(set(collected)) == len(collected) == 121


def test_the_junit_checker_rejects_incomplete_or_invalid_evidence(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    name = "dormiostay_t03_test_db07"
    environment = {
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": name,
        "TEST_DATABASE_URL": f"postgresql://dormiostay_app@localhost/{name}",
        "DATABASE_URL_DIRECT": f"postgresql://neondb_owner@localhost/{name}",
    }
    for key, value in environment.items():
        monkeypatch.setenv(key, value)
    cases = [
        f'<testcase classname="{EXPECTED_DB07_POSTGRES_MODULE}" name="{test}"/>'
        for test in EXPECTED_DB07_POSTGRES_TESTS
    ]

    def suite(records: list[str]) -> str:
        attributes = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attributes}>{''.join(records)}</testsuite>"

    report = tmp_path / "db07.xml"

    def check(data: str) -> int:
        report.write_text(data, encoding="utf-8")
        return check_pg_junit(["--suite", "db07", str(report)])

    valid = suite(cases)
    assert check(valid) == 0
    assert "DB07_PG_CI_ENFORCEMENT_PASSED: total=121, mandatory=121" in capsys.readouterr().out
    for invalid in (
        suite([]),
        suite(cases[:-1]),
        suite([*cases, cases[0]]),
        suite([*cases, cases[0].replace('name="', 'name="other_')]),
        valid.replace(EXPECTED_DB07_POSTGRES_MODULE, "other.module", 1),
        *(
            valid.replace("/>", f"><{tag}/></testcase>", 1)
            for tag in ("skipped", "failure", "error")
        ),
        *(valid.replace(f'{tag}="0"', f'{tag}="1"') for tag in ("skipped", "failures", "errors")),
        valid.replace('tests="121"', 'tests="122"'),
        f"<testsuites>{valid}<error/></testsuites>",
        "<broken",
    ):
        assert check(invalid) == 1, invalid[:200]
    report.unlink()
    assert check_pg_junit(["--suite", "db07", str(report)]) == 1

    for key, value in (
        ("T06_POSTGRES_TEST", ""),
        ("TEST_DATABASE_NAME", "dormiostay_t03_test_ci"),
        ("TEST_DATABASE_URL", ""),
        ("DATABASE_URL_DIRECT", ""),
        ("DATABASE_URL_DIRECT", f"postgresql://neondb_owner@db.example.com/{name}"),
        ("DATABASE_URL_DIRECT", environment["TEST_DATABASE_URL"]),
        ("DATABASE_URL_DIRECT", f"postgresql://neondb_owner@localhost:5555/{name}"),
    ):
        with monkeypatch.context() as patch:
            patch.setenv(key, value)
            assert check(valid) == 1, key


def test_ci_runs_the_guard_gate_on_every_supported_version_without_hosted_access() -> None:
    workflow = WORKFLOW.read_text("utf-8")
    job = workflow.split("\n  migration-guard:\n", 1)[1].split("\n  web:\n", 1)[0]
    assert "postgres: ['16', '17', '18']" in job
    assert "image: postgres:${{ matrix.postgres }}-alpine" in job
    run, check = job.index("pytest tests/integration/test_db07_"), job.index("--suite db07")
    assert run < check
    assert "/tmp/db07-pg-junit.xml" in job[run:check]
    for forbidden in (
        "secrets.",
        "neon.tech",
        "NEON_",
        "MIGRATION_",
        "alembic",
        "continue-on-error",
        "if:",
    ):
        assert forbidden not in job
