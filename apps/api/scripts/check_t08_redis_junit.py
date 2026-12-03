"""Enforce mandatory T-08 real Redis integration test identities and fail-closed JUnit checks."""

from __future__ import annotations

import os
import sys
import xml.etree.ElementTree as ET
from collections.abc import Mapping
from pathlib import Path

_API_ROOT = str(Path(__file__).resolve().parent.parent)
if _API_ROOT not in sys.path:
    sys.path.insert(0, _API_ROOT)

from app.core.rate_limit import validate_disposable_redis_url  # noqa: E402

EXPECTED_T08_REDIS_MODULE = "tests.integration.test_t08_rate_limit_redis"

EXPECTED_T08_REDIS_TESTS: tuple[str, ...] = (
    "test_redis_01_atomic_thresholds_and_retry_after[asyncio]",
    "test_redis_02_ttl_preserved_and_window_expiry[asyncio]",
    "test_redis_03_concurrent_atomic_increments[asyncio]",
    "test_redis_04_unavailability_fallback_and_same_endpoint_recovery[asyncio]",
)


def _parse_non_negative_int(raw: str | None, attr_name: str) -> int:
    if raw is None:
        raise ValueError(f"Missing required testsuite attribute: {attr_name}")
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValueError(f"Invalid testsuite attribute {attr_name}={raw!r}") from exc
    if value < 0:
        raise ValueError(f"Negative testsuite attribute {attr_name}={value}")
    return value


def validate_t08_redis_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-08 Redis JUnit XML, full module/test identities, and disposable Redis config."""
    active_env = os.environ if env is None else env
    if active_env.get("T08_REDIS_TEST") != "1":
        raise ValueError("T08_REDIS_TEST must be set to '1'.")
    validate_disposable_redis_url(active_env.get("REDIS_URL", ""))
    if not xml_path.is_file():
        raise ValueError(f"JUnit XML file not found: {xml_path}")

    try:
        root = ET.parse(xml_path).getroot()
    except ET.ParseError as exc:
        raise ValueError(f"Malformed JUnit XML: {exc}") from exc

    suites = root.findall("testsuite") if root.tag == "testsuites" else [root]
    if not suites or any(s.tag != "testsuite" for s in suites):
        raise ValueError("No valid testsuite found in JUnit XML.")

    expected_pairs = {(EXPECTED_T08_REDIS_MODULE, name) for name in EXPECTED_T08_REDIS_TESTS}
    passed_pairs: set[tuple[str, str]] = set()
    total_tests = 0

    for suite in suites:
        suite_errors = _parse_non_negative_int(suite.attrib.get("errors"), "errors")
        suite_failures = _parse_non_negative_int(suite.attrib.get("failures"), "failures")
        suite_skipped = _parse_non_negative_int(suite.attrib.get("skipped"), "skipped")
        suite_tests = _parse_non_negative_int(suite.attrib.get("tests"), "tests")

        if suite_errors > 0 or suite_failures > 0 or suite_skipped > 0:
            raise ValueError(
                f"Testsuite reported non-zero errors={suite_errors}, "
                f"failures={suite_failures}, skipped={suite_skipped}."
            )

        cases = suite.findall("testcase")
        if suite_tests != len(cases):
            raise ValueError(
                f"Contradictory testsuite total: tests={suite_tests} vs testcases={len(cases)}."
            )

        for case in cases:
            total_tests += 1
            classname = case.attrib.get("classname", "").strip()
            name = case.attrib.get("name", "").strip()
            if case.find("skipped") is not None:
                raise ValueError(f"Mandatory test skipped: {classname}.{name}")
            if case.find("failure") is not None:
                raise ValueError(f"Mandatory test failed: {classname}.{name}")
            if case.find("error") is not None:
                raise ValueError(f"Mandatory test errored: {classname}.{name}")

            identity = (classname, name)
            if identity not in expected_pairs:
                raise ValueError(
                    f"Unexpected or mismatched test identity in T-08 Redis JUnit: "
                    f"{classname}.{name}"
                )
            if identity in passed_pairs:
                raise ValueError(f"Duplicate test identity in T-08 Redis JUnit: {classname}.{name}")
            passed_pairs.add(identity)

    missing = [
        f"{EXPECTED_T08_REDIS_MODULE}.{req}"
        for req in EXPECTED_T08_REDIS_TESTS
        if (EXPECTED_T08_REDIS_MODULE, req) not in passed_pairs
    ]
    if missing:
        raise ValueError(f"Missing mandatory T-08 Redis test identities: {', '.join(missing)}")

    return total_tests, list(EXPECTED_T08_REDIS_TESTS)


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        print("Usage: check_t08_redis_junit.py <junit_xml_path>", file=sys.stderr)
        return 2
    try:
        total, verified = validate_t08_redis_junit(Path(args[0]))
    except ValueError as exc:
        print(f"T08_REDIS_CI_ENFORCEMENT_FAILED: {exc}", file=sys.stderr)
        return 1
    print(f"T08_REDIS_CI_ENFORCEMENT_PASSED: total={total}, mandatory={len(verified)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
