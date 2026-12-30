"""T-46 restore check: target rules, a healthy copy, and each kind of damage."""

from __future__ import annotations

import importlib
import io
from dataclasses import replace
from typing import Any, cast

import pytest

from app.db.grant_allowlist import allowed_privileges
from app.db.incremental_migration import _RUNTIME_ROLE_VIOLATIONS
from app.db.migration_inventory import expected_inventory
from scripts import verify_restore
from scripts.verify_restore import HEAD, RestoreState, TargetRefused, find_failures, validate_target

_HOST = "ep-restored-46.example.test"
_URL = f"postgresql://owner_role:private-password-46@{_HOST}/restored?sslmode=verify-full"
_HEALTHY = RestoreState(
    read_only=True,
    revisions=(HEAD,),
    inventory=expected_inventory(HEAD),
    invalid_objects=0,
    foreign_owned_objects=0,
    runtime_role_violations=(),
    privileges=allowed_privileges(HEAD),
    row_counts={"users": 2},
)


def _without(prefix: str) -> frozenset[str]:
    kept = frozenset(item for item in _HEALTHY.inventory if not item.startswith(prefix))
    assert len(kept) < len(_HEALTHY.inventory), prefix
    return kept


def test_healthy_copy_passes() -> None:
    assert HEAD == "0017_listing_daily_views"
    assert len(verify_restore.expected_tables()) == 30
    assert find_failures(_HEALTHY, {"users": 2}) == []


@pytest.mark.parametrize(
    ("damage", "message"),
    [
        ({"read_only": False}, "not read-only"),
        ({"revisions": ("0015_reports_moderation",)}, "migration head"),
        ({"revisions": ()}, "migration head"),
        ({"revisions": (HEAD, "0015_reports_moderation")}, "migration head"),
        ({"inventory": _without("relation:visits:")}, "Tables without forced RLS, or missing"),
        ({"inventory": _without("indexes:audit_logs:")}, "Missing or changed: indexes:audit_logs"),
        ({"inventory": _without("policy:audit_logs:")}, "Missing or changed: policy:audit_logs"),
        ({"inventory": _without("trigger:audit_logs:")}, "Missing or changed: trigger:audit_logs"),
        (
            {"inventory": _HEALTHY.inventory | {"relation:extra:r:rls_off:"}},
            "Unexpected or changed: relation:extra",
        ),
        ({"invalid_objects": 1}, "Invalid indexes or constraints: 1"),
        (
            {"foreign_owned_objects": 1},
            "Application objects not owned by the connected owner: 1",
        ),
        ({"runtime_role_violations": None}, "The role dormiostay_app does not exist"),
        ({"privileges": frozenset()}, "Missing runtime privileges"),
        (
            {"privileges": _HEALTHY.privileges | {"table:audit_logs:DELETE"}},
            "Unexpected runtime privileges: table:audit_logs:DELETE",
        ),
        ({"row_counts": {}}, "Too few rows in users: 0, expected at least 1"),
    ],
)
def test_each_kind_of_damage_fails(damage: dict[str, Any], message: str) -> None:
    failures = find_failures(replace(_HEALTHY, **damage), {"users": 1})
    assert any(message in failure for failure in failures), failures


class _RoleRow:
    """Answers the role query with one row of `pg_roles` conditions, or with no row."""

    def __init__(self, row: tuple[object, ...] | None) -> None:
        self.row = row

    async def execute(self, _: object, parameters: dict[str, str]) -> _RoleRow:
        assert parameters == {"role": "dormiostay_app"}
        return self

    def first(self) -> tuple[object, ...] | None:
        return self.row


# Every rule, with the exact condition that PostgreSQL evaluates. A rule that is removed or
# weakened in the shared list fails here.
_ROLE_RULES = {
    "runtime_role_superuser": "r.rolsuper",
    "runtime_role_bypassrls": "r.rolbypassrls",
    "runtime_role_createdb": "r.rolcreatedb",
    "runtime_role_createrole": "r.rolcreaterole",
    "runtime_role_replication": "r.rolreplication",
    "runtime_role_login_disabled": "NOT r.rolcanlogin",
    "runtime_role_has_memberships": "pg_auth_members",
    # pg_shdepend holds the owner of the database (dbid 0) and of every object in it.
    "runtime_role_owns_objects": "pg_shdepend",
    "runtime_role_connect_missing": (
        "NOT has_database_privilege(r.oid, current_database(), 'CONNECT')"
    ),
    "runtime_role_schema_usage_missing": "NOT has_schema_privilege(r.oid, 'public', 'USAGE')",
    "runtime_role_schema_create": "has_schema_privilege(r.oid, 'public', 'CREATE')",
    "runtime_role_database_create": ("has_database_privilege(r.oid, current_database(), 'CREATE')"),
}


def test_the_role_rules_are_complete() -> None:
    rules = dict(_RUNTIME_ROLE_VIOLATIONS)
    assert list(rules) == list(_ROLE_RULES)
    for reason, condition in _ROLE_RULES.items():
        if condition.startswith("pg_"):
            assert condition in rules[reason]
        else:
            assert rules[reason] == condition


@pytest.mark.anyio
@pytest.mark.parametrize("answer", [True, None])
@pytest.mark.parametrize("reason", _ROLE_RULES)
async def test_each_broken_role_rule_fails(reason: str, answer: bool | None) -> None:
    row = tuple(answer if name == reason else False for name in _ROLE_RULES)
    violations = await verify_restore.read_runtime_role_violations(cast(Any, _RoleRow(row)))
    assert violations == (reason,)
    failures = find_failures(replace(_HEALTHY, runtime_role_violations=violations), {})
    assert failures == [f"Unsafe role dormiostay_app: {reason}"]


@pytest.mark.anyio
async def test_a_healthy_role_passes_and_a_missing_role_is_reported() -> None:
    healthy, missing = _RoleRow((False,) * len(_ROLE_RULES)), _RoleRow(None)
    assert await verify_restore.read_runtime_role_violations(cast(Any, healthy)) == ()
    assert await verify_restore.read_runtime_role_violations(cast(Any, missing)) is None


@pytest.mark.parametrize(
    ("url", "host", "database"),
    [
        ("", _HOST, "restored"),
        ("mysql://a:b@c/d", _HOST, "restored"),
        (_URL, "other.example.test", "restored"),
        (_URL, _HOST, "other"),
        (_URL.replace("verify-full", "require"), _HOST, "restored"),
        (_URL.split("?")[0], _HOST, "restored"),
        (_URL.replace("owner_role", "dormiostay_app"), _HOST, "restored"),
        (_URL.replace("-46.", "-46-pooler."), _HOST.replace("-46.", "-46-pooler."), "restored"),
    ],
)
def test_unsafe_targets_are_refused(url: str, host: str, database: str) -> None:
    with pytest.raises(TargetRefused) as refused:
        validate_target(url, host, database)
    assert "private-password-46" not in str(refused.value)


def test_named_direct_target_is_accepted() -> None:
    assert validate_target(_URL, _HOST, "restored").database == "restored"


def _run(monkeypatch: pytest.MonkeyPatch, url: str, *extra: str) -> int:
    monkeypatch.setattr("sys.stdin", io.StringIO(url + "\n"))
    return verify_restore.main(["--host", _HOST, "--database", "restored", *extra])


def test_a_configured_database_is_never_used(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("DATABASE_URL", _URL)
    monkeypatch.setenv("DATABASE_URL_DIRECT", _URL)
    monkeypatch.setattr(verify_restore, "check", pytest.fail)
    assert _run(monkeypatch, "") == 2
    with pytest.raises(SystemExit):
        verify_restore.main([])
    with pytest.raises(SystemExit):
        _run(monkeypatch, _URL, "--min-rows", "pg_authid=1")
    assert "private-password-46" not in "".join(capsys.readouterr())


def test_driver_errors_are_reported_by_type_only(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    async def broken(_: Any) -> RestoreState:
        raise ConnectionError(_URL)

    monkeypatch.setattr(verify_restore, "check", broken)
    assert _run(monkeypatch, _URL) == 1
    output = "".join(capsys.readouterr())
    assert "ConnectionError" in output
    assert _HOST not in output and "private-password-46" not in output


class _Connected(Exception):
    """Raised in place of any database engine."""


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("target", "error", "message"),
    [
        ("127.0.0.1:5433/different_database", ValueError, "approved local disposable database"),
        ("127.0.0.1:5433/dormiostay_t03_test_t45", ValueError, "approved local disposable"),
        ("db.example.test:5433/dormiostay_t03_test_t46", ValueError, "approved local disposable"),
        ("127.0.0.1:5432/dormiostay_t03_test_t46", AssertionError, None),
        # The approved target does reach the engine, so the stand-in below really is in the path.
        ("127.0.0.1:5433/dormiostay_t03_test_t46", _Connected, None),
    ],
)
async def test_the_postgres_suite_refuses_a_wrong_url_before_it_connects(
    monkeypatch: pytest.MonkeyPatch, target: str, error: type[Exception], message: str | None
) -> None:
    suite = importlib.import_module("tests.integration.test_t46_verify_restore_postgres")

    def connect(*_: object, **__: object) -> None:
        raise _Connected

    monkeypatch.setattr(suite, "create_async_engine", connect)
    monkeypatch.setenv("T06_POSTGRES_TEST", "1")
    monkeypatch.setenv("TEST_DATABASE_NAME", "dormiostay_t03_test_t46")
    monkeypatch.setenv("DATABASE_URL_DIRECT", f"postgresql+asyncpg://owner:unused@{target}")
    with pytest.raises(error, match=message):
        await suite.test_an_existing_database_is_never_dropped("admin")
