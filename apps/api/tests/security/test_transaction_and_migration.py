"""Transaction-local identity, 0003 RLS migration invariants, and T-12 JUnit checker tests."""

from __future__ import annotations

import ast
import asyncio
import os
import runpy
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from fastapi import Request

from app.db.session import (
    get_session,
    set_session_identity,
    system_transaction,
    transaction,
    worker_transaction,
)


def _mock_factory() -> tuple[Any, AsyncMock]:
    mock_session = AsyncMock()
    mock_session.bind = None

    @asynccontextmanager
    async def _begin() -> AsyncIterator[None]:
        yield

    mock_session.begin = _begin

    @asynccontextmanager
    async def _ctx() -> AsyncIterator[AsyncMock]:
        yield mock_session

    return MagicMock(side_effect=lambda: _ctx()), mock_session


def test_set_session_identity_and_transactions() -> None:
    async def _run() -> None:
        factory, mock_sess = _mock_factory()

        async with transaction(factory, role="guest"):
            pass
        args = mock_sess.execute.call_args.args
        params = args[1] if len(args) > 1 else args[0].compile().params
        assert params["role"] == "guest"
        assert params["user_id"] == ""

        uid = uuid4()
        async with transaction(factory, user_id=uid, role="tenant"):
            pass
        args2 = mock_sess.execute.call_args.args
        params2 = args2[1] if len(args2) > 1 else args2[0].compile().params
        assert params2["role"] == "tenant"
        assert params2["user_id"] == str(uid)

        with patch("app.db.session.verify_runtime_role", AsyncMock(return_value=None)):
            async with system_transaction(factory):
                pass
            args3 = mock_sess.execute.call_args.args
            params3 = args3[1] if len(args3) > 1 else args3[0].compile().params
            assert params3["role"] == "system"

            async with worker_transaction(factory):
                pass
            args4 = mock_sess.execute.call_args.args
            params4 = args4[1] if len(args4) > 1 else args4[0].compile().params
            assert params4["role"] == "worker"

        with pytest.raises(ValueError, match="Invalid role"):
            await set_session_identity(mock_sess, role="superuser")  # type: ignore[arg-type]

        with pytest.raises(ValueError, match="require a user ID"):
            await set_session_identity(mock_sess, role="tenant", user_id=None)

        with pytest.raises(ValueError, match="Invalid identity"):
            await set_session_identity(mock_sess, role="system", user_id=uid)

    asyncio.run(_run())


def test_get_session_rejects_privileged_roles_on_request_state() -> None:
    async def _run() -> None:
        factory, _ = _mock_factory()
        for bad_role in ("system", "worker", "superuser", "admin"):
            req = MagicMock(spec=Request)
            req.app.state = MagicMock()
            req.state = MagicMock(role=bad_role, user_id=None)
            with patch("app.db.session.get_session_factory", return_value=factory):
                gen = get_session(req)
                with pytest.raises(ValueError, match="Invalid or privileged role"):
                    await gen.__anext__()

    asyncio.run(_run())


def test_migration_0003_structure_and_safe_uuid_cast() -> None:
    mig_path = (
        Path(__file__).resolve().parents[2] / "alembic" / "versions" / "0003_row_level_security.py"
    )
    text = mig_path.read_text(encoding="utf-8")
    assert 'revision = "0003_row_level_security"' in text
    assert 'down_revision = "0002_email_outbox"' in text
    assert "dormiostay_current_user_id()" in text
    assert "GRANT " not in text
    assert "REVOKE ALL PRIVILEGES" not in text

    governed_tables = (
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
    assert set(runpy.run_path(str(mig_path))["POLICIES"]) == set(governed_tables)


@pytest.mark.parametrize("ticket", ["t12", "t13"])
def test_pg_junit_enforcement_checker(tmp_path: Path, ticket: str) -> None:
    from scripts import check_t06_pg_junit as checker

    module = getattr(checker, f"EXPECTED_{ticket.upper()}_POSTGRES_MODULE")
    names = getattr(checker, f"EXPECTED_{ticket.upper()}_POSTGRES_TESTS")
    env = dict(os.environ)
    env.pop("PYTHONPATH", None)
    env.update(
        T06_POSTGRES_TEST="1",
        TEST_DATABASE_NAME="dormiostay_t03_test_ci",
        TEST_DATABASE_URL="postgresql://dormiostay_app@localhost/dormiostay_t03_test_ci",
    )
    env["DATABASE_URL_DIRECT"] = env["TEST_DATABASE_URL"].replace("dormiostay_app", "neondb_owner")
    env["ADMIN_BOOTSTRAP_DATABASE_URL"] = env["TEST_DATABASE_URL"].replace(
        "dormiostay_app", "dormiostay_bootstrap"
    )
    cases = [f'<testcase classname="{module}" name="{n}"/>' for n in names]

    def suite(records: list[str]) -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}</testsuite>"

    valid = suite(cases)
    xml = tmp_path / "results.xml"

    def check(data: str, config: dict[str, str], expected: int) -> str:
        xml.write_text(data)
        result = subprocess.run(
            [sys.executable, "scripts/check_t06_pg_junit.py", "--suite", ticket, str(xml)],
            cwd=Path(__file__).resolve().parents[2],
            env=config,
            capture_output=True,
            text=True,
            timeout=10,
        )
        assert result.returncode == expected, result.stderr
        return result.stdout

    assert (
        f"{ticket.upper()}_PG_CI_ENFORCEMENT_PASSED: total={len(names)}, mandatory={len(names)}"
        in check(valid, env, 0)
    )
    for key, value in (
        ("T06_POSTGRES_TEST", ""),
        ("T06_POSTGRES_TEST", "0"),
        ("TEST_DATABASE_NAME", ""),
        ("TEST_DATABASE_URL", ""),
        ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("localhost", "remote.invalid")),
        (
            "TEST_DATABASE_URL",
            env["TEST_DATABASE_URL"].replace("dormiostay_app", "migration_owner"),
        ),
    ):
        check(valid, {**env, key: value}, 1)
    if ticket == "t13":
        for key in ("DATABASE_URL_DIRECT", "ADMIN_BOOTSTRAP_DATABASE_URL"):
            for value in (
                "",
                env["TEST_DATABASE_URL"],
                env[key].replace("localhost", "remote.invalid"),
            ):
                check(valid, {**env, key: value}, 1)
    for invalid in (
        suite(cases[:-1]),
        suite(cases + [cases[0]]),
        valid.replace(module, "wrong.Class", 1),
        *(
            valid.replace("/>", f"><{tag}/></testcase>", 1)
            for tag in ("skipped", "error", "failure")
        ),
        "<bad",
        valid.replace(f'tests="{len(names)}"', 'tests="0"'),
        f'<testsuites tests="0">{valid}</testsuites>',
    ):
        check(invalid, env, 1)
    tree = ast.parse(Path(__file__).with_name(module.split(".")[-1] + ".py").read_text())
    assert (
        tuple(
            f"{n.name}[asyncio]"
            for n in tree.body
            if isinstance(n, ast.AsyncFunctionDef) and n.name.startswith(f"test_pg_{ticket}_")
        )
        == names
    )
