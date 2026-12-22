"""Unit and ASGI tests for T-23 Owner dashboard, availability validation, and PG checker."""

from __future__ import annotations

import ast
import os
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.v1.owner_dashboard import require_owner
from app.core.config import Settings
from app.core.csrf import verify_csrf
from app.core.permissions import require_verified
from app.db.session import get_session_factory
from app.main import create_app
from app.services.owner_dashboard_service import is_property_availability_stale
from scripts import check_t06_pg_junit as checker


def _settings(*, auth_enabled: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@127.0.0.1:5433/dormiostay_t03_test",
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="k9v2m8x4q7p1w5z3n6b0c8f2j4h7r9t5",
    )


def test_t23_routes_hidden_when_auth_disabled() -> None:
    app = create_app(_settings(auth_enabled=False))
    paths = {route.path for route in app.routes if hasattr(route, "path")}
    assert "/api/v1/owner/dashboard" not in paths
    assert "/api/v1/owner/rooms/{room_id}/availability" not in paths


@pytest.mark.anyio
async def test_t23_auth_disabled_returns_404(anyio_backend: str) -> None:
    app = create_app(_settings(auth_enabled=False))
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r1 = await client.get("/api/v1/owner/dashboard")
        r2 = await client.patch(
            f"/api/v1/owner/rooms/{uuid4()}/availability",
            json={"available_beds": 1, "expected_updated_at": "2026-12-01T00:00:00Z"},
        )
    assert r1.status_code == 404
    assert r2.status_code == 404


def test_t23_stale_availability_14_day_boundary() -> None:
    now = datetime(2026, 12, 19, 12, 0, 0, tzinfo=UTC)
    exact_14 = now - timedelta(days=14)
    older_14 = now - timedelta(days=14, seconds=1)
    cutoff = now - timedelta(days=14)

    assert (
        is_property_availability_stale(
            prop_status="approved", last_availability_update_at=None, cutoff=cutoff
        )
        is True
    )
    assert (
        is_property_availability_stale(
            prop_status="approved", last_availability_update_at=exact_14, cutoff=cutoff
        )
        is False
    )
    assert (
        is_property_availability_stale(
            prop_status="approved", last_availability_update_at=older_14, cutoff=cutoff
        )
        is True
    )
    assert (
        is_property_availability_stale(
            prop_status="draft", last_availability_update_at=None, cutoff=cutoff
        )
        is False
    )
    assert (
        is_property_availability_stale(
            prop_status="changes_requested", last_availability_update_at=older_14, cutoff=cutoff
        )
        is False
    )


@pytest.mark.anyio
async def test_t23_private_no_store_and_strict_validation(anyio_backend: str) -> None:
    app = create_app(_settings(auth_enabled=True))
    owner_user = SimpleNamespace(
        id=uuid4(),
        role="owner",
        status="active",
        email_verified_at=datetime.now(UTC),
    )

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Guest 401 still carries private, no-store
        guest_res = await client.get("/api/v1/owner/dashboard")
        assert guest_res.status_code == 401
        assert guest_res.headers.get("cache-control") == "private, no-store"

        # Mixed credentials -> 400 AMBIGUOUS_CREDENTIALS + private, no-store
        mixed_res = await client.patch(
            f"/api/v1/owner/rooms/{uuid4()}/availability",
            headers={"Authorization": "Bearer tok", "X-Client-Type": "native"},
            cookies={"dormiostay_session": "cookie_tok"},
            json={"available_beds": 1, "expected_updated_at": "2026-12-01T00:00:00Z"},
        )
        assert mixed_res.status_code == 400
        assert mixed_res.headers.get("cache-control") == "private, no-store"

        # Authenticated owner with invalid payloads -> 422
        app.dependency_overrides[require_owner] = lambda: owner_user
        app.dependency_overrides[require_verified] = lambda: owner_user
        app.dependency_overrides[verify_csrf] = lambda: None
        app.dependency_overrides[get_session_factory] = lambda: AsyncMock()
        try:
            for bad_payload in [
                {"available_beds": -1, "expected_updated_at": "2026-12-01T00:00:00Z"},
                {"available_beds": True, "expected_updated_at": "2026-12-01T00:00:00Z"},
                {"available_beds": 1.5, "expected_updated_at": "2026-12-01T00:00:00Z"},
                {"available_beds": 1, "expected_updated_at": "2026-12-01T00:00:00"},
            ]:
                bad_res = await client.patch(
                    f"/api/v1/owner/rooms/{uuid4()}/availability",
                    headers={
                        "Authorization": "Bearer tok",
                        "X-Client-Type": "native",
                    },
                    json=bad_payload,
                )
                assert bad_res.status_code == 422, bad_payload
                assert bad_res.headers.get("cache-control") == "private, no-store"
        finally:
            app.dependency_overrides.clear()


_API_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _API_ROOT.parents[1]


def test_t23_ci_upgrades_with_the_migration_owner_and_adds_no_grant() -> None:
    ci = (_REPO_ROOT / ".github/workflows/ci.yml").read_text()
    markers = [
        "alembic upgrade 0011_visits",
        "- name: Upgrade to T-23 owner availability schema",
        "alembic upgrade 0012_owner_availability",
        "tests/integration/test_t23_owner_availability_postgres.py",
        "--suite t23 /tmp/t23-pg-junit.xml",
    ]
    positions = [ci.index(m) for m in markers]
    assert positions == sorted(positions)
    step = ci[positions[1] : positions[2]]
    # The service container has one login; the migration guard needs the disposable target name.
    login = ci.split("POSTGRES_USER: ", 1)[1].split()[0]
    assert f"DATABASE_URL_DIRECT: postgresql+asyncpg://{login}:" in step
    assert "TEST_DATABASE_NAME: dormiostay_t03_test_ci" in step
    t31_step = ci.index("- name: Upgrade to T-31 notifications schema and apply grants")
    assert "GRANT" not in ci[positions[1] : t31_step]
    assert "GRANT" not in ci[positions[3] : positions[4]]


def test_t23_pg_junit_checker_accepts_valid_and_rejects_defective(tmp_path: Path) -> None:
    module = checker.EXPECTED_T23_POSTGRES_MODULE
    names = checker.EXPECTED_T23_POSTGRES_TESTS
    env = dict(os.environ)
    env.pop("PYTHONPATH", None)
    env.update(
        T06_POSTGRES_TEST="1",
        TEST_DATABASE_NAME="dormiostay_t03_test_ci",
        TEST_DATABASE_URL="postgresql://dormiostay_app@localhost/dormiostay_t03_test_ci",
    )
    cases = [f'<testcase classname="{module}" name="{n}"/>' for n in names]
    total = len(names)

    def suite(records: list[str], extra: str = "") -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}{extra}</testsuite>"

    def root(**overrides: int) -> str:
        totals = {"tests": total, "skipped": 0, "failures": 0, "errors": 0, **overrides}
        attrs = " ".join(f'{k}="{v}"' for k, v in totals.items())
        return f"<testsuites {attrs}>{valid}</testsuites>"

    valid = suite(cases)
    failing = (
        '<testsuite tests="1" skipped="0" failures="1" errors="0">'
        '<testcase classname="x" name="y"><failure/></testcase></testsuite>'
    )
    xml = tmp_path / "t23.xml"

    def check(label: str, data: str, config: dict[str, str], expected: int) -> str:
        xml.write_text(data)
        result = subprocess.run(
            [sys.executable, "scripts/check_t06_pg_junit.py", "--suite", "t23", str(xml)],
            cwd=_API_ROOT,
            env=config,
            capture_output=True,
            text=True,
            timeout=10,
        )
        assert result.returncode == expected, (label, result.stdout, result.stderr)
        return result.stdout

    assert total == 13
    marker = f"T23_PG_CI_ENFORCEMENT_PASSED: total={total}, mandatory={total}"
    assert marker in check("valid suite", valid, env, 0)
    assert marker in check("valid root", root(), env, 0)

    for key, value in (
        ("T06_POSTGRES_TEST", ""),
        ("TEST_DATABASE_URL", ""),
        ("TEST_DATABASE_NAME", ""),
        ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("dormiostay_app", "owner")),
        ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("localhost", "remote.invalid")),
    ):
        check(f"{key}={value!r}", valid, {**env, key: value}, 1)

    invalid = {
        "no results": suite([]),
        "missing identity": suite(cases[:-1]),
        "duplicate identity": suite([*cases, cases[0]]),
        "duplicate replacing a missing one": suite([*cases[:-1], cases[0]]),
        "wrong module": valid.replace(module, "wrong.Class", 1),
        "unexpected identity": valid.replace(names[0], "test_t23_99_other[asyncio]", 1),
        **{
            f"testcase {tag}": valid.replace("/>", f"><{tag}/></testcase>", 1)
            for tag in ("skipped", "error", "failure")
        },
        **{
            f"suite {attr} total": valid.replace(f'{attr}="0"', f'{attr}="1"', 1)
            for attr in ("skipped", "failures", "errors")
        },
        "suite test total": valid.replace(f'tests="{total}"', 'tests="0"'),
        "missing suite total": valid.replace(' failures="0"', "", 1),
        # Reproduced by the independent review: both were accepted before the correction.
        "contradictory root totals": root(tests=99, failures=3),
        "nested failing suite": suite(cases, failing),
        **{
            f"root {attr} total": root(**{attr: value})
            for attr, value in (
                ("tests", total + 1),
                ("skipped", 1),
                ("failures", 1),
                ("errors", 1),
            )
        },
        "sibling failing suite": f"<testsuites>{valid}{failing}</testsuites>",
        "empty extra suite": f"<testsuites>{valid}<testsuite/></testsuites>",
        "suite-level error": suite(cases, "<error/>"),
        "unexpected root child": f"<testsuites>{valid}<testcase name='x'/></testsuites>",
        "malformed": "<bad",
        "empty file": "",
    }
    for label, data in invalid.items():
        check(label, data, env, 1)


def test_t23_mandatory_identities_match_the_integration_module() -> None:
    integ = _API_ROOT / "tests/integration/test_t23_owner_availability_postgres.py"
    discovered = tuple(
        f"{n.name}[asyncio]"
        for n in ast.parse(integ.read_text()).body
        if isinstance(n, ast.AsyncFunctionDef) and n.name.startswith("test_t23_")
    )
    assert discovered == checker.EXPECTED_T23_POSTGRES_TESTS
    assert len(set(discovered)) == len(discovered)
