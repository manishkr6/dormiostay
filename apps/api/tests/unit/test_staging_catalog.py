"""Offline tests of the staging grant and seed command: nothing here opens a connection.

The PostgreSQL behaviour is in `tests/integration/test_db07_incremental_migration_postgres.py`.
"""

from __future__ import annotations

from typing import Any

import pytest

from app.db import grant_guard
from app.db.grant_allowlist import GRANT_DELTAS
from app.db.migration_guard import (
    APPROVED_STAGING_HOST,
    PROTECTED_PRODUCTION_BRANCH_ID,
    ApprovedTargetIdentity,
)
from scripts import staging_catalog

SECRET = "never-print-this-password"
STAGING = f"postgresql://neondb_owner:{SECRET}@{APPROVED_STAGING_HOST}/neondb?sslmode=verify-full"
COMMANDS = (
    *(("grant", delta, f"staging:grant:{delta}") for delta in staging_catalog.GRANTS),
    ("seed", "staging:seed:catalog"),
)


class Connected(Exception):
    """The command passed every check that comes before a connection."""


@pytest.fixture
def target(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    """The approved target. A connection or a Neon request would be visible."""

    def connect(*args: Any, **kwargs: Any) -> None:
        raise Connected

    def neon(*args: Any, **kwargs: Any) -> ApprovedTargetIdentity:
        return ApprovedTargetIdentity(
            host=APPROVED_STAGING_HOST,
            database="neondb",
            migration_role="neondb_owner",
            control_plane_verified=True,
        )

    monkeypatch.setattr(staging_catalog, "create_engine", connect)
    monkeypatch.setattr(grant_guard, "verify_neon_control_plane", neon)
    monkeypatch.delenv("TEST_DATABASE_NAME", raising=False)
    monkeypatch.setenv("MIGRATION_ENVIRONMENT", "staging")
    monkeypatch.setenv("DATABASE_URL_DIRECT", STAGING)
    return monkeypatch


def _outcomes(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> set[str]:
    """Run every command, for real and as a dry run; return the distinct messages."""
    messages = set()
    for *arguments, confirmation in COMMANDS:
        monkeypatch.setenv("MIGRATION_CONFIRMATION", confirmation)
        for extra in ([], ["--dry-run"]):
            assert staging_catalog.main([*arguments, *extra]) == 1
            captured = capsys.readouterr()
            assert captured.out == ""
            assert SECRET not in captured.err and "neon.tech" not in captured.err
            messages.add(captured.err.split(":", 1)[0] + ":" + captured.err.split(":", 1)[1][:60])
    return {message.strip() for message in messages}


def test_the_approved_target_reaches_the_connection(
    target: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """Positive control: the rejections below are not caused by the replaced functions."""
    (message,) = _outcomes(target, capsys)
    assert message.startswith("STAGING_CATALOG_FAILED: details suppressed")


@pytest.mark.parametrize(
    "url",
    [
        None,
        "",
        "not a url",
        STAGING.replace(APPROVED_STAGING_HOST, "ep-other.ap-southeast-1.aws.neon.tech"),
        STAGING.replace(".c-5.", "-pooler.c-5."),
        STAGING.replace(APPROVED_STAGING_HOST, "localhost"),
        STAGING.replace("neondb?", "other?"),
        STAGING.replace("neondb_owner", "dormiostay_app"),
        STAGING.replace("verify-full", "require"),
        STAGING.replace(f":{SECRET}", ""),
        STAGING + f"&options=project%3D{PROTECTED_PRODUCTION_BRANCH_ID}",
    ],
    ids=[
        "missing",
        "empty",
        "malformed",
        "other_host",
        "pooled",
        "local",
        "other_database",
        "runtime_role",
        "weak_tls",
        "no_password",
        "production_branch",
    ],
)
def test_any_other_target_is_rejected_before_connecting(
    target: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], url: str | None
) -> None:
    if url is None:
        target.delenv("DATABASE_URL_DIRECT")
    else:
        target.setenv("DATABASE_URL_DIRECT", url)
    assert _outcomes(target, capsys) == {"STAGING_CATALOG_REJECTED: target_rejected"}


@pytest.mark.parametrize("environment", [None, "", "production", "Staging", "development"])
def test_only_the_staging_environment_is_accepted(
    target: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], environment: str | None
) -> None:
    if environment is None:
        target.delenv("MIGRATION_ENVIRONMENT")
    else:
        target.setenv("MIGRATION_ENVIRONMENT", environment)
    expected = {"STAGING_CATALOG_REJECTED: staging_environment_required"}
    assert _outcomes(target, capsys) == expected


def test_a_disposable_override_and_an_unverified_neon_target_are_rejected(
    target: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    with target.context() as override:
        override.setenv("TEST_DATABASE_NAME", "dormiostay_t03_test_db07")
        assert _outcomes(override, capsys) == {
            "STAGING_CATALOG_REJECTED: disposable_override_rejected"
        }

    def refuse(*args: Any, **kwargs: Any) -> None:
        raise ValueError(f"Neon said no to {STAGING}")

    target.setattr(grant_guard, "verify_neon_control_plane", refuse)
    assert _outcomes(target, capsys) == {"STAGING_CATALOG_REJECTED: target_rejected"}


@pytest.mark.parametrize("command", COMMANDS, ids=[*staging_catalog.GRANTS, "seed"])
def test_a_run_needs_its_own_confirmation_and_a_dry_run_needs_none(
    target: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], command: tuple[str, ...]
) -> None:
    *arguments, own = command
    others = [confirmation for *_, confirmation in COMMANDS if confirmation != own]
    for wrong in (None, "", "staging", "production", own.replace("staging", "production"), *others):
        if wrong is None:
            target.delenv("MIGRATION_CONFIRMATION", raising=False)
        else:
            target.setenv("MIGRATION_CONFIRMATION", wrong)
        assert staging_catalog.main(arguments) == 1
        assert capsys.readouterr().err == "STAGING_CATALOG_REJECTED: confirmation_mismatch\n"
        assert staging_catalog.main([*arguments, "--dry-run"]) == 1
        assert capsys.readouterr().err.startswith("STAGING_CATALOG_FAILED")  # It connected.


def test_every_reviewed_delta_is_offered_once_in_a_working_order() -> None:
    offered = staging_catalog.GRANTS
    assert len(offered) == 22
    assert sorted(offered) == sorted(delta.delta_id for delta in GRANT_DELTAS)
    listings = [offered.index(d) for d in ("public_owner_set", "properties", "public_locations")]
    assert listings == sorted(listings)


@pytest.mark.parametrize(
    "arguments",
    [
        [],
        ["grant"],
        ["grant", "all"],
        ["grant", "platform_settings"],
        ["grant", "Accounts"],
        ["grant", "accounts", "profile_update"],
        ["grant", "accounts,profile_update"],
    ],
)
def test_a_run_accepts_exactly_one_reviewed_delta(arguments: list[str]) -> None:
    with pytest.raises(SystemExit) as caught:
        staging_catalog.main(arguments)
    assert caught.value.code == 2
