"""T-46 limits for public search, document upload signing, email verification and password reset.

Requests go through the real application and its real limiter. A stub stands in for the database
session: it counts each time a route opens one, which proves that a refused request opens none.
"""

from __future__ import annotations

import importlib
import os
import re
import subprocess
import sys
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest

from app.api.deps import get_current_session_and_user
from app.core import rate_limit
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.errors import AppError
from app.core.rate_limit import (
    RULE_DOCUMENT_PRESIGN_USER,
    RULE_PUBLIC_SEARCH_IP,
    RULE_RESET_PASSWORD_IP,
    RULE_VERIFY_EMAIL_IP,
    RateLimitRule,
)
from app.db.models import User, UserSession
from app.db.session import get_public_search_session, get_session, get_session_factory
from app.main import create_app

pytestmark = pytest.mark.anyio

_API_ROOT = Path(__file__).resolve().parents[2]
_MINUTE, _HOUR = 60, 60 * 60

# The approved table: route -> (rule, normal limit, limit while Redis is down, window in seconds).
LIMITS: dict[str, tuple[RateLimitRule, int, int, int]] = {
    "search": (RULE_PUBLIC_SEARCH_IP, 300, 120, _MINUTE),
    "presign": (RULE_DOCUMENT_PRESIGN_USER, 30, 10, _HOUR),
    "verify_email": (RULE_VERIFY_EMAIL_IP, 30, 10, 15 * _MINUTE),
    "reset_password": (RULE_RESET_PASSWORD_IP, 20, 10, 15 * _MINUTE),
}
_BODIES: dict[str, tuple[str, dict[str, Any]]] = {
    "presign": (
        "/owner/documents/presign",
        {"doc_type": "government_id", "content_type": "application/pdf", "size_bytes": 1000},
    ),
    "verify_email": ("/auth/verify-email", {"token": "t" * 43}),
    "reset_password": (
        "/auth/reset-password",
        {"token": "t" * 43, "new_password": "A-long-test-passphrase-46"},
    ),
}


class LimitApp:
    """The application with a counted database stub and a selectable client and Owner."""

    def __init__(self, redis_url: str = "", *, enabled: bool = True) -> None:
        self.settings = Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="development",
            database_url="postgresql+asyncpg://dormiostay_app:pw@localhost/unused",
            redis_url=redis_url,
            rate_limit_enabled=enabled,
            auth_endpoints_enabled=True,
            csrf_secret_key="k9vP2mX7qL4nR8wZ1cB5tY3hJ6fN0dG8",
        )
        self.app = create_app(self.settings)
        self.opened = 0
        self.owner_id: UUID = uuid4()
        overrides = self.app.dependency_overrides
        overrides[get_settings] = lambda: self.settings
        overrides[get_session_factory] = lambda: self._open
        overrides[get_session] = self._session
        overrides[get_public_search_session] = self._session
        overrides[get_current_session_and_user] = self._owner
        overrides[verify_csrf] = lambda: None

    def _open(self) -> Any:
        self.opened += 1
        raise AppError(code="DATABASE_OPENED", message="The route ran.", status_code=418)

    async def _session(self) -> AsyncIterator[None]:
        self._open()
        yield

    async def _owner(self) -> tuple[UserSession, User]:
        user = User(
            id=self.owner_id, role="owner", status="active", email_verified_at=datetime.now(UTC)
        )
        return UserSession(user_id=self.owner_id), user

    def client(self, ip: str) -> httpx.AsyncClient:
        """A client at this address. All clients share one event loop, as in the deployed API."""
        transport = httpx.ASGITransport(self.app, client=(ip, 50_000), raise_app_exceptions=False)
        return httpx.AsyncClient(transport=transport, base_url="https://api.example.test")

    async def allowed(self, client: httpx.AsyncClient, route: str) -> tuple[int, httpx.Response]:
        """Send requests until one is refused. Return how many reached the database."""
        before = self.opened
        for _ in range(400):
            response = await send(client, route)
            if response.status_code != 418:
                return self.opened - before, response
        raise AssertionError(f"The {route} limit was never reached")


async def send(client: httpx.AsyncClient, route: str) -> httpx.Response:
    if route == "search":
        return await client.get("/api/v1/properties")
    path, body = _BODIES[route]
    return await client.post(f"/api/v1{path}", json=body)


async def assert_exact_and_isolated(app: LimitApp, route: str, limit: int, window: int) -> None:
    """The limit is exact, answers 429 with Retry-After, and is counted per client or account."""
    async with app.client("198.51.100.1") as first, app.client("198.51.100.2") as second:
        allowed, refused = await app.allowed(first, route)
        assert (allowed, refused.status_code) == (limit, 429), refused.text
        assert refused.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"
        assert window - 30 < int(refused.headers["Retry-After"]) <= window

        if route == "presign":
            # Another address does not help the same Owner. Another Owner has a full allowance.
            assert (await app.allowed(second, route))[0] == 0
            app.owner_id = uuid4()
        assert (await app.allowed(second, route))[0] == limit


def test_t46_rules_match_the_approved_table() -> None:
    for rule, normal, fallback, window in LIMITS.values():
        assert (rule.max_requests, rule.window_seconds) == (normal, window)
        assert (rule.fallback_max_requests, rule.fallback_window_seconds) == (fallback, window)


@pytest.mark.parametrize("route", LIMITS)
async def test_t46_in_memory_limits_are_exact_isolated_and_precede_the_database(route: str) -> None:
    _, _, fallback, window = LIMITS[route]
    await assert_exact_and_isolated(LimitApp(), route, fallback, window)


@pytest.mark.parametrize("route", LIMITS)
async def test_t46_in_memory_limits_reset_when_the_window_expires(
    route: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, _, fallback, window = LIMITS[route]
    app = LimitApp()
    clock = SimpleNamespace(now=0.0)
    clock.time = lambda: 1_800_000_000 + clock.now
    clock.monotonic = lambda: 5_000 + clock.now
    async with app.client("198.51.100.3") as client:
        monkeypatch.setattr(rate_limit, "time", clock)
        assert (await app.allowed(client, route))[0] == fallback
        clock.now = window - 1
        assert (await app.allowed(client, route))[0] == 0
        clock.now = window + 1
        assert (await app.allowed(client, route))[0] == fallback


async def test_t46_each_route_has_its_own_allowance() -> None:
    app = LimitApp()
    async with app.client("198.51.100.4") as client:
        assert [(await app.allowed(client, route))[0] for route in LIMITS] == [
            fallback for _, _, fallback, _ in LIMITS.values()
        ]


@pytest.mark.parametrize("route", LIMITS)
async def test_t46_routes_stay_available_when_limits_are_switched_off(route: str) -> None:
    app = LimitApp(enabled=False)
    async with app.client("198.51.100.5") as client:
        assert {(await send(client, route)).status_code for _ in range(LIMITS[route][2] + 1)} == {
            418
        }


def test_t46_redis_evidence_is_enforced(tmp_path: Path) -> None:
    checker = importlib.import_module("scripts.check_t08_redis_junit")
    module, names = checker.EXPECTED_T46_REDIS_MODULE, checker.EXPECTED_T46_REDIS_TESTS
    source = (_API_ROOT / f"{module.replace('.', '/')}.py").read_text()
    defined = re.findall(r"^async def (test_\w+)", source, re.M)
    assert [f"{name}[asyncio]" for name in defined] == list(names) and len(names) == 3
    ci = (_API_ROOT.parents[1] / ".github/workflows/ci.yml").read_text()
    for marker in (
        "pytest tests/integration/test_t46_rate_limits_redis.py -v "
        "--junitxml=/tmp/t46-redis-junit.xml",
        "scripts/check_t08_redis_junit.py --suite t46 /tmp/t46-redis-junit.xml",
    ):
        assert ci.count(marker) == 1

    env = {**os.environ, "T08_REDIS_TEST": "1", "REDIS_URL": "redis://localhost:6379/15"}
    cases = [f'<testcase classname="{module}" name="{name}"/>' for name in names]

    def suite(records: list[str]) -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}</testsuite>"

    def run(data: str, config: dict[str, str]) -> int:
        xml = tmp_path / "t46.xml"
        xml.write_text(data)
        command = [sys.executable, "scripts/check_t08_redis_junit.py", "--suite", "t46", str(xml)]
        return subprocess.run(
            command, cwd=_API_ROOT, env=config, capture_output=True, timeout=20
        ).returncode

    valid = suite(cases)
    assert run(valid, env) == 0
    for invalid in (
        suite([]),
        suite(cases[:-1]),
        suite([*cases, cases[0]]),
        valid.replace("/>", "><skipped/></testcase>", 1),
        valid.replace("/>", "><failure/></testcase>", 1),
        valid.replace("/>", "><error/></testcase>", 1),
        valid.replace(module, "tests.integration.other", 1),
        valid.replace('tests="3"', 'tests="4"'),
        "<testsuite",
    ):
        assert run(invalid, env) == 1, invalid
    assert run(valid, {**env, "T08_REDIS_TEST": "0"}) == 1
    assert run(valid, {**env, "REDIS_URL": "redis://cache.example.com:6379/15"}) == 1


def test_t46_redis_evidence_rejects_contradictory_stray_and_nested_records(tmp_path: Path) -> None:
    checker = importlib.import_module("scripts.check_t08_redis_junit")
    module, names = checker.EXPECTED_T46_REDIS_MODULE, checker.EXPECTED_T46_REDIS_TESTS
    env = {"T08_REDIS_TEST": "1", "REDIS_URL": "redis://localhost:6379/15"}
    cases = "".join(f'<testcase classname="{module}" name="{name}"/>' for name in names)
    totals = {"tests": 3, "failures": 0, "errors": 0, "skipped": 0}

    def element(tag: str, body: str, **changed: int) -> str:
        attrs = " ".join(f'{key}="{value}"' for key, value in {**totals, **changed}.items())
        return f"<{tag} {attrs}>{body}</{tag}>"

    def validate(data: str) -> tuple[int, list[str]]:
        xml = tmp_path / "t46.xml"
        xml.write_text(data)
        result: tuple[int, list[str]] = checker.validate_t46_redis_junit(xml, env=env)
        return result

    passing = element("testsuite", cases)
    # The wrapper that pytest writes, with or without its own totals.
    for valid in (passing, element("testsuites", passing), f"<testsuites>{passing}</testsuites>"):
        assert validate(valid) == (3, list(names))

    rejected = {
        # The root contradicts a suite that passes on its own.
        "Contradictory root testsuites totals": [
            element("testsuites", passing, **{key: totals[key] + 1}) for key in totals
        ],
        # A nested suite repeats tests that the outer suite already holds.
        "Unexpected nested JUnit evidence": [
            element("testsuite", cases + passing),
            element("testsuites", element("testsuite", cases + passing)),
            element("testsuite", cases + element("testsuite", cases, tests=0)),
            element("testsuite", cases + f"<properties>{cases}</properties>"),
        ],
        # The same tests again in a second suite, with totals that agree.
        "Duplicate test identity": [element("testsuites", passing + passing, tests=6)],
    }
    # A stray result beside three passing tests, while every total still says zero.
    for tag in ("failure", "error", "skipped"):
        rejected[f"Mandatory test {tag}"] = [
            element("testsuite", f"{cases}<{tag}/>"),
            element("testsuites", element("testsuite", f"<{tag}/>{cases}")),
            element("testsuite", f"{cases}<properties><{tag}/></properties>"),
        ]
        rejected.setdefault("Unexpected element in testsuites", []).append(
            element("testsuites", f"{passing}<{tag}/>")
        )
    for message, documents in rejected.items():
        for document in documents:
            with pytest.raises(ValueError, match=message):
                validate(document)
