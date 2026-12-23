"""T-44 policy versions, signup validation and CI wiring. The database part runs in CI."""

from __future__ import annotations

import os
import re
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy.dialects import postgresql

from app.core.errors import AppError
from app.core.policies import POLICY_VERSION_PATTERN, PRIVACY_VERSION, TERMS_VERSION
from app.db.repositories import policy_repo
from app.schemas.auth import SignupRequest
from app.services import auth_service
from scripts import check_t06_pg_junit as checker
from tests.support import ACCEPTED_POLICIES

_API_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _API_ROOT.parents[1]


def _payload(**changes: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "email": "pema@example.com",
        "password": "StrongPassword123!",
        "role": "tenant",
        "full_name": "Pema Sherpa",
        **ACCEPTED_POLICIES,
        **changes,
    }
    return {key: value for key, value in payload.items() if value is not ...}


# --------------------------------------------------------------------- versions


def test_server_and_shared_client_versions_are_identical() -> None:
    source = (_REPO_ROOT / "apps/legal-content.ts").read_text(encoding="utf-8")
    found = dict(re.findall(r"^export const (\w+_VERSION) = '([^']*)';$", source, re.M))
    assert found == {"TERMS_VERSION": TERMS_VERSION, "PRIVACY_VERSION": PRIVACY_VERSION}


def test_current_versions_are_valid_and_marked_as_drafts() -> None:
    # Remove "-draft" only with the professional review (LEGAL-01).
    for version in (TERMS_VERSION, PRIVACY_VERSION):
        assert re.fullmatch(POLICY_VERSION_PATTERN, version) and version.endswith("-draft")


# ------------------------------------------------------------------- validation


@pytest.mark.parametrize("field", ["terms_version", "privacy_version"])
@pytest.mark.parametrize(
    "value",
    [..., None, "", " ", "latest", "2026-12-23-", "2026-12-23-DRAFT", f"{TERMS_VERSION}\n"]
    + [
        f" {TERMS_VERSION}",
        20261223,
        True,
        b"2026-12-23",
        [TERMS_VERSION],
        "2026-12-23-" + "a" * 21,
    ],
)
def test_missing_or_malformed_versions_are_rejected(field: str, value: Any) -> None:
    with pytest.raises(ValidationError) as caught:
        SignupRequest.model_validate(_payload(**{field: value}))
    assert [error["loc"] for error in caught.value.errors()] == [(field,)]


@pytest.mark.parametrize("extra", ["accepted_at", "terms_accepted", "terms_accepted_at", "ip"])
def test_unknown_fields_are_still_rejected(extra: str) -> None:
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        SignupRequest.model_validate(_payload(**{extra: "2020-01-01T00:00:00Z"}))


@pytest.mark.anyio
@pytest.mark.parametrize("field", ["terms_version", "privacy_version"])
async def test_an_outdated_version_stops_before_any_database_access(field: str) -> None:
    session = AsyncMock()
    payload = SignupRequest.model_validate(_payload(**{field: "2025-01-01"}))
    with (
        patch("app.services.auth_service.user_repo.get_user_by_email_ci", AsyncMock()) as lookup,
        pytest.raises(AppError) as caught,
    ):
        await auth_service.signup(session, payload)
    assert (caught.value.status_code, caught.value.code) == (409, "POLICY_VERSION_OUTDATED")
    lookup.assert_not_awaited()
    assert session.mock_calls == []


# ------------------------------------------------------------------------ write


@pytest.mark.anyio
async def test_signup_records_the_accepted_versions_inside_the_savepoint() -> None:
    events: list[str] = []

    @asynccontextmanager
    async def savepoint() -> AsyncIterator[None]:
        events.append("begin")
        yield
        events.append("end")

    user = MagicMock(id=uuid4(), email="pema@example.com")
    session = AsyncMock()
    session.begin_nested = savepoint
    record = AsyncMock(side_effect=lambda *_, **__: events.append("record"))
    with (
        patch(
            "app.services.auth_service.user_repo.get_user_by_email_ci", AsyncMock(return_value=None)
        ),
        patch("app.services.auth_service.user_repo.create_user", AsyncMock(return_value=user)),
        patch("app.services.auth_service.user_repo.create_user_profile", AsyncMock()),
        patch("app.services.auth_service.verification_repo.create_verification_token", AsyncMock()),
        patch("app.services.auth_service.email_service.queue_verification_email"),
        patch("app.services.auth_service.policy_repo.record_policy_acceptances", record),
    ):
        await auth_service.signup(session, SignupRequest.model_validate(_payload()))
    assert events == ["begin", "record", "end"]
    record.assert_awaited_once_with(session, user_id=user.id, **ACCEPTED_POLICIES)


@pytest.mark.anyio
async def test_the_insert_names_three_columns_and_returns_nothing() -> None:
    session = AsyncMock()
    await policy_repo.record_policy_acceptances(session, user_id=uuid4(), **ACCEPTED_POLICIES)
    statement = session.execute.await_args.args[0]
    sql = str(statement.compile(dialect=postgresql.dialect()))  # type: ignore[no-untyped-call]
    assert sql.startswith("INSERT INTO policy_acceptances (user_id, document, version) VALUES")
    assert sql.count("), (") == 1 and "RETURNING" not in sql


# --------------------------------------------------------------------------- CI


def test_ci_applies_0016_before_every_later_suite_and_keeps_its_limits() -> None:
    ci = (_REPO_ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    markers = [
        "alembic upgrade 0015_reports_moderation",
        "- name: Upgrade to T-44 schema and apply grants",
        "alembic upgrade 0016_policy_acceptances",
        "GRANT INSERT (user_id, document, version) ON TABLE public.policy_acceptances",
        *(
            f"--suite {name} /tmp/{name}-pg"
            for name in ("t23", "t17", "t22", "t29", "t31", "t32", "t33", "t44")
        ),
        "- name: Run mandatory T-08 Redis integration tests",
    ]
    positions = [ci.index(marker) for marker in markers]
    assert positions == sorted(positions)
    api = ci.split("\n  api:\n", 1)[1]
    assert api.index("timeout-minutes: 15") < api.index("steps:")


def test_only_suites_that_ci_runs_before_0016_stub_the_write() -> None:
    ci = (_REPO_ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    boundary = ci.index("alembic upgrade 0016_policy_acceptances")
    stubbed = {
        path
        for folder in ("integration", "security")
        for path in (_API_ROOT / "tests" / folder).glob("test_*.py")
        if "stub_policy_acceptance_write" in path.read_text(encoding="utf-8")
    }
    assert len(stubbed) == 6
    for path in stubbed:
        assert ci.rindex(path.name) < boundary, path.name


def test_t44_junit_enforcement(tmp_path: Path) -> None:
    module, names = checker.EXPECTED_T44_POSTGRES_MODULE, checker.EXPECTED_T44_POSTGRES_TESTS
    source = (_API_ROOT / f"{module.replace('.', '/')}.py").read_text(encoding="utf-8")
    defined = re.findall(r"^async def (test_\w+)", source, re.M)
    assert [f"{name}[asyncio]" for name in defined] == list(names) and len(names) == 8
    env = {
        **os.environ,
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
        "TEST_DATABASE_URL": "postgresql://dormiostay_app@localhost/dormiostay_t03_test_ci",
    }
    cases = [f'<testcase classname="{module}" name="{name}"/>' for name in names]

    def suite(records: list[str]) -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}</testsuite>"

    def run(data: str, config: dict[str, str]) -> int:
        xml = tmp_path / "t44.xml"
        xml.write_text(data)
        command = [sys.executable, "scripts/check_t06_pg_junit.py", "--suite", "t44", str(xml)]
        return subprocess.run(
            command, cwd=_API_ROOT, env=config, capture_output=True, timeout=20
        ).returncode

    valid = suite(cases)
    assert run(valid, env) == 0
    skipped = valid.replace("/>", "><skipped/></testcase>", 1)
    for invalid in (suite(cases[:-1]), suite([*cases, cases[0]]), skipped, "<bad"):
        assert run(invalid, env) == 1
    assert run(valid, {**env, "T06_POSTGRES_TEST": ""}) == 1
