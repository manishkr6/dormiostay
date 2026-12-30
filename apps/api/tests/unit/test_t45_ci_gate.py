"""The mandatory T-45 PostgreSQL gate: exact identities, safe targets and its place in CI."""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

from scripts import check_t06_pg_junit as checker

_API_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _API_ROOT.parents[1]
_NAME = "dormiostay_t03_test_ci"


def test_ci_runs_the_gate_at_0017_after_every_other_postgresql_suite() -> None:
    ci = (_REPO_ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    markers = [
        "alembic upgrade 0017_listing_daily_views",
        "--suite t44 /tmp/t44-pg-junit.xml",
        "--suite views /tmp/views-pg-junit.xml",
        "tests/integration/test_t45_security_postgres.py -v --junitxml=/tmp/t45-pg-junit.xml",
        "--suite t45 /tmp/t45-pg-junit.xml",
        "- name: Run mandatory T-08 Redis integration tests",
    ]
    positions = [ci.index(marker) for marker in markers]
    assert positions == sorted(positions)
    assert all(ci.count(marker) == 1 for marker in markers)


def test_t45_junit_enforcement(tmp_path: Path) -> None:
    module, names = checker.EXPECTED_T45_POSTGRES_MODULE, checker.EXPECTED_T45_POSTGRES_TESTS
    source = (_API_ROOT / f"{module.replace('.', '/')}.py").read_text(encoding="utf-8")
    defined = re.findall(r"^async def (test_\w+)", source, re.M)
    assert [f"{name}[asyncio]" for name in defined] == list(names) and len(names) == 10
    env = {
        **os.environ,
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": _NAME,
        "TEST_DATABASE_URL": f"postgresql://dormiostay_app@localhost/{_NAME}",
        "DATABASE_URL_DIRECT": f"postgresql://neondb_owner@localhost/{_NAME}",
    }
    cases = [f'<testcase classname="{module}" name="{name}"/>' for name in names]

    def suite(records: list[str]) -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}</testsuite>"

    def rooted(child: str, **totals: int) -> str:
        counts = {"tests": 10, "skipped": 0, "failures": 0, "errors": 0, **totals}
        attrs = " ".join(f'{key}="{value}"' for key, value in counts.items())
        return f"<testsuites {attrs}>{child}</testsuites>"

    def run(data: str, config: dict[str, str]) -> int:
        xml = tmp_path / "t45.xml"
        xml.write_text(data)
        command = [sys.executable, "scripts/check_t06_pg_junit.py", "--suite", "t45", str(xml)]
        return subprocess.run(
            command, cwd=_API_ROOT, env=config, capture_output=True, timeout=20
        ).returncode

    valid = suite(cases)
    assert run(valid, env) == 0
    skipped = valid.replace("/>", "><skipped/></testcase>", 1)
    failed = valid.replace("/>", "><failure/></testcase>", 1)
    for invalid in (suite(cases[:-1]), suite([*cases, cases[0]]), skipped, failed, "<bad"):
        assert run(invalid, env) == 1

    # Contradictory or misplaced evidence is refused although all ten cases pass, and for the
    # stated reason. The same documents without the fault are accepted.
    assert run(rooted(valid), env) == 0

    def reason(data: str) -> str:
        xml = tmp_path / "structure.xml"
        xml.write_text(data)
        with pytest.raises(ValueError) as caught:
            checker.validate_t45_pg_junit(xml, env=env)
        assert run(data, env) == 1
        return str(caught.value)

    for total in ("tests", "skipped", "failures", "errors"):
        wrong = rooted(valid, **{total: 11 if total == "tests" else 1})
        assert reason(wrong) == f"Contradictory JUnit testsuites {total} total."
    for tag in ("failure", "error", "skipped"):
        stray = valid.replace("</testsuite>", f"<{tag}/></testsuite>")
        for document in (stray, rooted(stray)):
            assert reason(document) == "Non-passing T-45 JUnit evidence."
        assert reason(rooted(valid + f"<{tag}/>")) == "Unexpected child in JUnit testsuites."
    nested = valid.replace("</testsuite>", f"{suite([cases[0]])}</testsuite>")
    for document in (nested, rooted(nested)):
        assert reason(document) == "Unexpected nested JUnit testsuite."
    buried = valid.replace("</testsuite>", f"<properties>{cases[0]}</properties></testsuite>")
    assert reason(buried) == "Unexpected nested JUnit testcase."

    for changes in (
        {"T06_POSTGRES_TEST": ""},
        {"TEST_DATABASE_URL": ""},
        {"DATABASE_URL_DIRECT": ""},
        {"DATABASE_URL_DIRECT": env["TEST_DATABASE_URL"]},
        {"DATABASE_URL_DIRECT": f"postgresql://neondb_owner@db.example.com/{_NAME}"},
        {"TEST_DATABASE_URL": f"postgresql://neondb_owner@localhost/{_NAME}"},
    ):
        assert run(valid, {**env, **changes}) == 1, changes
