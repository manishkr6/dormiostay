"""Enforce mandatory T-08 real Redis integration test identities and fail-closed JUnit checks."""

from __future__ import annotations

import argparse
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

EXPECTED_T19_REDIS_MODULE = "tests.integration.test_t19_geo_redis"

EXPECTED_T19_REDIS_TESTS: tuple[str, ...] = (
    "test_t19_redis_01_geo_cache_ttl_and_rate_limit[asyncio]",
)


EXPECTED_T27_REDIS_MODULE = "tests.integration.test_t27_property_views_redis"

EXPECTED_T27_REDIS_TESTS: tuple[str, ...] = (
    "test_t27_redis_01_view_claim_atomicity_ttl_expiry_release_and_outage[asyncio]",
    "test_t27_redis_02_view_rate_limit_threshold_retry_after_and_fallback[asyncio]",
    "test_t27_redis_03_first_contact_adoption_and_claim_ownership[asyncio]",
    "test_t27_redis_04_native_nonce_adoption_isolation_and_bounds[asyncio]",
)

EXPECTED_T29_REDIS_MODULE = "tests.integration.test_t29_visits_redis"

EXPECTED_T29_REDIS_TESTS: tuple[str, ...] = (
    "test_t29_redis_01_daily_visit_limit_and_outage_fallback[asyncio]",
)

EXPECTED_T32_REDIS_MODULE = "tests.integration.test_t32_reports_redis"

EXPECTED_T32_REDIS_TESTS: tuple[str, ...] = (
    "test_t32_redis_01_daily_report_limit_is_per_reporter[asyncio]",
    "test_t32_redis_02_limit_resets_when_the_window_expires[asyncio]",
    "test_t32_redis_03_outage_falls_back_to_five_a_day[asyncio]",
)

EXPECTED_T46_REDIS_MODULE = "tests.integration.test_t46_rate_limits_redis"

EXPECTED_T46_REDIS_TESTS: tuple[str, ...] = (
    "test_t46_redis_01_each_limit_is_exact_and_isolated[asyncio]",
    "test_t46_redis_02_limits_reset_when_the_window_expires[asyncio]",
    "test_t46_redis_03_outage_uses_the_stricter_limits[asyncio]",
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


def _validate_redis_junit(
    xml_path: Path,
    *,
    expected_module: str,
    expected_tests: tuple[str, ...],
    suite_label: str,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate Redis JUnit XML, full module/test identities, and disposable Redis config."""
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

    if root.tag == "testsuites":
        if list(root) != suites:
            raise ValueError("Unexpected element in testsuites.")
        for attr in ("tests", "skipped", "failures", "errors"):
            if attr in root.attrib and _parse_non_negative_int(root.get(attr), attr) != sum(
                _parse_non_negative_int(s.get(attr), attr) for s in suites
            ):
                raise ValueError("Contradictory root testsuites totals.")
    if len(list(root.iter("testsuite"))) != len(suites) or len(list(root.iter("testcase"))) != sum(
        len(s.findall("testcase")) for s in suites
    ):
        raise ValueError("Unexpected nested JUnit evidence.")
    for tag in ("error", "failure", "skipped"):
        if next(root.iter(tag), None) is not None:
            raise ValueError(f"Mandatory test {tag} in Redis JUnit.")

    expected_pairs = {(expected_module, name) for name in expected_tests}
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
                    f"Unexpected or mismatched test identity in {suite_label} Redis JUnit: "
                    f"{classname}.{name}"
                )
            if identity in passed_pairs:
                raise ValueError(
                    f"Duplicate test identity in {suite_label} Redis JUnit: {classname}.{name}"
                )
            passed_pairs.add(identity)

    missing = [
        f"{expected_module}.{req}"
        for req in expected_tests
        if (expected_module, req) not in passed_pairs
    ]
    if missing:
        raise ValueError(
            f"Missing mandatory {suite_label} Redis test identities: {', '.join(missing)}"
        )

    return total_tests, list(expected_tests)


def validate_t08_redis_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-08 Redis JUnit XML, full module/test identities, and disposable Redis config."""
    return _validate_redis_junit(
        xml_path,
        expected_module=EXPECTED_T08_REDIS_MODULE,
        expected_tests=EXPECTED_T08_REDIS_TESTS,
        suite_label="T-08",
        env=env,
    )


def validate_t19_redis_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-19 Redis JUnit XML, full module/test identities, and disposable Redis config."""
    return _validate_redis_junit(
        xml_path,
        expected_module=EXPECTED_T19_REDIS_MODULE,
        expected_tests=EXPECTED_T19_REDIS_TESTS,
        suite_label="T-19",
        env=env,
    )


def validate_t27_redis_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-27 Redis JUnit XML, full module/test identities, and disposable Redis config."""
    return _validate_redis_junit(
        xml_path,
        expected_module=EXPECTED_T27_REDIS_MODULE,
        expected_tests=EXPECTED_T27_REDIS_TESTS,
        suite_label="T-27",
        env=env,
    )


def validate_t29_redis_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-29 Redis JUnit XML, full module/test identities, and disposable Redis config."""
    return _validate_redis_junit(
        xml_path,
        expected_module=EXPECTED_T29_REDIS_MODULE,
        expected_tests=EXPECTED_T29_REDIS_TESTS,
        suite_label="T-29",
        env=env,
    )


def validate_t32_redis_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-32 Redis JUnit XML, full module/test identities, and disposable Redis config."""
    return _validate_redis_junit(
        xml_path,
        expected_module=EXPECTED_T32_REDIS_MODULE,
        expected_tests=EXPECTED_T32_REDIS_TESTS,
        suite_label="T-32",
        env=env,
    )


def validate_t46_redis_junit(
    xml_path: Path,
    *,
    env: Mapping[str, str] | None = None,
) -> tuple[int, list[str]]:
    """Validate T-46 Redis JUnit XML, full module/test identities, and disposable Redis config."""
    return _validate_redis_junit(
        xml_path,
        expected_module=EXPECTED_T46_REDIS_MODULE,
        expected_tests=EXPECTED_T46_REDIS_TESTS,
        suite_label="T-46",
        env=env,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Enforce mandatory Redis JUnit identities.")
    parser.add_argument(
        "--suite",
        choices=("t08", "t19", "t27", "t29", "t32", "t46"),
        default="t08",
        help="Suite to validate (default: t08)",
    )
    parser.add_argument("xml_path", help="Path to pytest JUnit XML file")
    try:
        parsed = parser.parse_args(argv)
    except SystemExit as exc:
        return int(exc.code) if isinstance(exc.code, int) else 2

    if parsed.suite == "t08":
        validator, prefix = validate_t08_redis_junit, "T08_REDIS"
    elif parsed.suite == "t19":
        validator, prefix = validate_t19_redis_junit, "T19_REDIS"
    elif parsed.suite == "t27":
        validator, prefix = validate_t27_redis_junit, "T27_REDIS"
    elif parsed.suite == "t29":
        validator, prefix = validate_t29_redis_junit, "T29_REDIS"
    elif parsed.suite == "t32":
        validator, prefix = validate_t32_redis_junit, "T32_REDIS"
    else:
        validator, prefix = validate_t46_redis_junit, "T46_REDIS"

    try:
        total, verified = validator(Path(parsed.xml_path))
    except ValueError as exc:
        print(f"{prefix}_CI_ENFORCEMENT_FAILED: {exc}", file=sys.stderr)
        return 1
    print(f"{prefix}_CI_ENFORCEMENT_PASSED: total={total}, mandatory={len(verified)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
