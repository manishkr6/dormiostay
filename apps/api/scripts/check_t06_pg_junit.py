"""Enforce mandatory T-06 PostgreSQL integration test identities and zero skips in CI."""

import os
import sys
import xml.etree.ElementTree as ET
from collections.abc import Mapping
from pathlib import Path

EXPECTED_T06_POSTGRES_TESTS: tuple[str, ...] = (
    "test_pg_01_04_concurrent_signup_and_23505_diagnostics[asyncio]",
    "test_pg_05_08_fk_23503_rollback_and_unrelated_constraint[asyncio]",
    "test_pg_09_10_types_digest_and_pinned_connection[asyncio]",
    "test_pg_11_real_commit_failure_at_http_boundary[asyncio]",
    "test_pg_12_13_durable_failures_and_expiry_boundaries[asyncio]",
    "test_pg_14_16_18_rotation_concurrency_and_non_revival[asyncio]",
    "test_pg_17_pooled_connection_identity_no_leak_before_reinit[asyncio]",
)


def validate_t06_pg_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-06 PostgreSQL JUnit XML and environment opt-in.

    Raises ValueError if opt-in is missing/incorrect, XML is missing/malformed,
    any expected test identity is absent, unexpected variants appear, or any test
    skipped/failed/errored.
    """
    active_env = os.environ if env is None else env
    if active_env.get("T06_POSTGRES_TEST") != "1":
        raise ValueError("T06_POSTGRES_TEST must be set to '1'.")
    if not active_env.get("TEST_DATABASE_URL", "").strip():
        raise ValueError("TEST_DATABASE_URL must be configured.")
    if not active_env.get("TEST_DATABASE_NAME", "").strip():
        raise ValueError("TEST_DATABASE_NAME must be configured.")
    if not xml_path.is_file():
        raise ValueError(f"JUnit XML file not found: {xml_path}")

    try:
        root = ET.parse(xml_path).getroot()
    except ET.ParseError as exc:
        raise ValueError(f"Malformed JUnit XML: {exc}") from exc

    suites = root.findall("testsuite") if root.tag == "testsuites" else [root]
    if not suites or any(s.tag != "testsuite" for s in suites):
        raise ValueError("No valid testsuite found in JUnit XML.")

    expected_set = set(EXPECTED_T06_POSTGRES_TESTS)
    passed_names: set[str] = set()
    total_tests = 0
    for suite in suites:
        for case in suite.findall("testcase"):
            total_tests += 1
            name = case.attrib.get("name", "")
            if case.find("skipped") is not None:
                raise ValueError(f"Mandatory test skipped: {name}")
            if case.find("failure") is not None:
                raise ValueError(f"Mandatory test failed: {name}")
            if case.find("error") is not None:
                raise ValueError(f"Mandatory test errored: {name}")
            if name not in expected_set:
                raise ValueError(f"Unexpected test case in T-06 PostgreSQL JUnit: {name}")
            passed_names.add(name)

    missing = [req for req in EXPECTED_T06_POSTGRES_TESTS if req not in passed_names]
    if missing:
        raise ValueError(f"Missing mandatory T-06 PostgreSQL test identities: {', '.join(missing)}")

    return total_tests, list(EXPECTED_T06_POSTGRES_TESTS)


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        print("Usage: check_t06_pg_junit.py <junit-xml-path>", file=sys.stderr)
        return 2
    try:
        total, verified = validate_t06_pg_junit(Path(args[0]))
    except ValueError as exc:
        print(f"T06_PG_CI_ENFORCEMENT_FAILED: {exc}", file=sys.stderr)
        return 1
    print(f"T06_PG_CI_ENFORCEMENT_PASSED: total={total}, mandatory={len(verified)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
