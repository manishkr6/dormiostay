"""Positive and negative regressions for T-08 Redis & PostgreSQL JUnit checkers."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path

import pytest
import redis.asyncio as aioredis

from app.core.rate_limit import validate_disposable_redis_url
from scripts.check_t06_pg_junit import (
    EXPECTED_T06_POSTGRES_MODULE,
    EXPECTED_T06_POSTGRES_TESTS,
    EXPECTED_T07_POSTGRES_MODULE,
    EXPECTED_T07_POSTGRES_TESTS,
    EXPECTED_T08_POSTGRES_MODULE,
    EXPECTED_T08_POSTGRES_TESTS,
    validate_t06_pg_junit,
    validate_t07_pg_junit,
    validate_t08_pg_junit,
)
from scripts.check_t08_redis_junit import (
    EXPECTED_T08_REDIS_MODULE,
    EXPECTED_T08_REDIS_TESTS,
    validate_t08_redis_junit,
)


def _valid_redis_env() -> dict[str, str]:
    return {
        "T08_REDIS_TEST": "1",
        "REDIS_URL": "redis://localhost:6379/15",
    }


def _valid_pg_env() -> dict[str, str]:
    return {
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_URL": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_t03_test_ci",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
    }


def _write_junit(
    tmp_path: Path,
    *,
    cases: Sequence[tuple[str, str, str | None]],
    errors: int = 0,
    failures: int = 0,
    skipped: int = 0,
    tests_attr: int | None = None,
) -> Path:
    total = len(cases) if tests_attr is None else tests_attr
    body_parts = []
    for classname, name, child in cases:
        if child is None:
            body_parts.append(f'<testcase classname="{classname}" name="{name}" />')
        else:
            body_parts.append(
                f'<testcase classname="{classname}" name="{name}"><{child} /></testcase>'
            )
    xml = (
        f'<testsuites><testsuite name="pytest" tests="{total}" '
        f'errors="{errors}" failures="{failures}" skipped="{skipped}">'
        f"{''.join(body_parts)}</testsuite></testsuites>"
    )
    xml_path = tmp_path / "junit.xml"
    xml_path.write_text(xml, encoding="utf-8")
    return xml_path


def test_checker_accepts_valid_junit_and_disposable_env(tmp_path: Path) -> None:
    cases = [(EXPECTED_T08_REDIS_MODULE, name, None) for name in EXPECTED_T08_REDIS_TESTS]
    xml_path = _write_junit(tmp_path, cases=cases)
    total, verified = validate_t08_redis_junit(xml_path, env=_valid_redis_env())
    assert total == len(EXPECTED_T08_REDIS_TESTS)
    assert verified == list(EXPECTED_T08_REDIS_TESTS)


@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "http://localhost:6379/15",
        "redis://redis.upstash.io:6379/15",
        "redis://10.0.0.5:6379/15",
        "redis://localhost:6380/15",
        "redis://localhost:6379/0",
        "redis://localhost:6379/1",
        "redis://localhost:6379/15?db=0",
        "redis://localhost:6379",
    ],
)
def test_disposable_redis_url_guard_blocks_unsafe_targets(
    bad_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = {"from_url": 0}

    def forbid_from_url(*_args: object, **_kwargs: object) -> object:
        calls["from_url"] += 1
        raise AssertionError("from_url must not be called for rejected targets")

    monkeypatch.setattr(aioredis, "from_url", forbid_from_url)
    with pytest.raises(ValueError):
        validate_disposable_redis_url(bad_url)
    assert calls["from_url"] == 0


def test_checker_rejects_missing_opt_in_and_missing_xml(tmp_path: Path) -> None:
    cases = [(EXPECTED_T08_REDIS_MODULE, name, None) for name in EXPECTED_T08_REDIS_TESTS]
    xml_path = _write_junit(tmp_path, cases=cases)
    with pytest.raises(ValueError, match="T08_REDIS_TEST"):
        validate_t08_redis_junit(xml_path, env={"REDIS_URL": "redis://localhost:6379/15"})
    with pytest.raises(ValueError, match="not found"):
        validate_t08_redis_junit(tmp_path / "missing.xml", env=_valid_redis_env())


def test_checker_rejects_bare_test_name_in_unrelated_module(tmp_path: Path) -> None:
    """Astra negative case 1: right bare test name under wrong module must fail."""
    cases = [
        ("tests.unit.unrelated_module", EXPECTED_T08_REDIS_TESTS[0], None),
        *((EXPECTED_T08_REDIS_MODULE, n, None) for n in EXPECTED_T08_REDIS_TESTS[1:]),
    ]
    xml_path = _write_junit(tmp_path, cases=cases)
    with pytest.raises(ValueError, match="Unexpected or mismatched test identity"):
        validate_t08_redis_junit(xml_path, env=_valid_redis_env())


def test_checker_rejects_suite_declaring_error_with_passing_testcases(tmp_path: Path) -> None:
    """Astra negative case 2: suite errors=1 with passing testcases must fail."""
    cases = [(EXPECTED_T08_REDIS_MODULE, name, None) for name in EXPECTED_T08_REDIS_TESTS]
    xml_path = _write_junit(tmp_path, cases=cases, errors=1)
    with pytest.raises(ValueError, match="errors=1"):
        validate_t08_redis_junit(xml_path, env=_valid_redis_env())


def test_checker_rejects_contradictory_totals_duplicates_and_skips(tmp_path: Path) -> None:
    cases = [(EXPECTED_T08_REDIS_MODULE, name, None) for name in EXPECTED_T08_REDIS_TESTS]
    with pytest.raises(ValueError, match="Contradictory"):
        validate_t08_redis_junit(
            _write_junit(tmp_path, cases=cases, tests_attr=99), env=_valid_redis_env()
        )

    dup_cases = [
        (EXPECTED_T08_REDIS_MODULE, EXPECTED_T08_REDIS_TESTS[0], None),
        *((EXPECTED_T08_REDIS_MODULE, n, None) for n in EXPECTED_T08_REDIS_TESTS),
    ]
    with pytest.raises(ValueError, match="Duplicate"):
        validate_t08_redis_junit(_write_junit(tmp_path, cases=dup_cases), env=_valid_redis_env())

    skip_cases = [
        (EXPECTED_T08_REDIS_MODULE, EXPECTED_T08_REDIS_TESTS[0], "skipped"),
        *((EXPECTED_T08_REDIS_MODULE, n, None) for n in EXPECTED_T08_REDIS_TESTS[1:]),
    ]
    with pytest.raises(ValueError, match="skipped"):
        validate_t08_redis_junit(_write_junit(tmp_path, cases=skip_cases), env=_valid_redis_env())


def test_pg_checker_accepts_t06_t07_t08_and_rejects_wrong_module_or_errors(
    tmp_path: Path,
) -> None:
    """PostgreSQL JUnit checker accepts valid T-06/T-07/T-08 and rejects module/suite errors."""
    t06_xml = _write_junit(
        tmp_path,
        cases=[(EXPECTED_T06_POSTGRES_MODULE, n, None) for n in EXPECTED_T06_POSTGRES_TESTS],
    )
    assert validate_t06_pg_junit(t06_xml, env=_valid_pg_env())[0] == 7

    t07_xml = _write_junit(
        tmp_path,
        cases=[(EXPECTED_T07_POSTGRES_MODULE, n, None) for n in EXPECTED_T07_POSTGRES_TESTS],
    )
    assert validate_t07_pg_junit(t07_xml, env=_valid_pg_env())[0] == 1

    t08_xml = _write_junit(
        tmp_path,
        cases=[(EXPECTED_T08_POSTGRES_MODULE, n, None) for n in EXPECTED_T08_POSTGRES_TESTS],
    )
    assert validate_t08_pg_junit(t08_xml, env=_valid_pg_env())[0] == 1

    wrong_mod_xml = _write_junit(
        tmp_path,
        cases=[("tests.unit.unrelated_module", EXPECTED_T08_POSTGRES_TESTS[0], None)],
    )
    with pytest.raises(ValueError, match="Unexpected or mismatched test identity"):
        validate_t08_pg_junit(wrong_mod_xml, env=_valid_pg_env())

    err_xml = _write_junit(
        tmp_path,
        cases=[(EXPECTED_T08_POSTGRES_MODULE, EXPECTED_T08_POSTGRES_TESTS[0], None)],
        errors=1,
    )
    with pytest.raises(ValueError, match="errors=1"):
        validate_t08_pg_junit(err_xml, env=_valid_pg_env())
