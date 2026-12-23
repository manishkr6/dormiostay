"""Comprehensive Unit and Security Tests for T-08: Rate Limiting and Abuse Prevention.

Verifies:
1. Requests below limit
2. Exact limit boundary
3. Exceeded limit returning 429
4. Retry-After calculation
5. TTL expiration and recovery
6. Multiple simultaneous requests (concurrency)
7. Atomic Redis counter behavior (Lua script)
8. Distinct IPs and accounts isolation
9. Same account across multiple IPs (distributed guessing protection)
10. Same IP across multiple accounts (credential stuffing protection)
11. Spoofed X-Forwarded-For rejection
12. Trusted proxy handling (right-to-left traversal)
13. Malformed client identifiers (IPv6, spaces, uppercase, unicode)
14. Missing Redis connection (in-memory stricter fallback)
15. Redis timeout and failure handling (never bypasses limits)
16. Account enumeration resistance (equivalent 429 errors)
17. Sensitive data absent from Redis keys and logs
18. Web cookie authentication integration
19. Native bearer authentication integration
20. CSRF and Origin enforcement compatibility
21. T-06 failed-login counters in the unit harness
22. Authentication activation disabled by default (404 guard & absent from OpenAPI)
23. Cross-test isolation (zero state leakage)
24. Multi-worker simulated concurrency
"""

from __future__ import annotations

import asyncio
import importlib.util
import math
import time
from collections.abc import Generator
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock

import pytest
from fastapi import Request, status
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl
from redis.exceptions import TimeoutError as RedisTimeoutError

from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import (
    RULE_AI_SEARCH_GUEST,
    RULE_AI_SEARCH_USER,
    RULE_PASSWORD_RESET_EMAIL,
    RULE_RESEND_VERIFICATION_EMAIL,
    RULE_VISIT_REQUESTS,
    RateLimitRule,
    enforce_scoped_rate_limit,
    evaluate_rate_limit,
    get_client_ip,
    hash_identifier,
    is_ip_in_trusted_proxies,
    reset_rate_limit_state,
    set_redis_client_override,
)
from tests.support import ACCEPTED_POLICIES


def _load_t06_auth() -> Any:
    path = Path(__file__).resolve().parent / "test_t06_auth.py"
    spec = importlib.util.spec_from_file_location("t06_auth_helper_for_t08", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_t06_auth = _load_t06_auth()
InMemoryAuthDb = _t06_auth.InMemoryAuthDb
setup_auth_test_app = _t06_auth.setup_auth_test_app

# Track monkeypatch instances for clean teardown across all tests
_ACTIVE_MONKEYPATCHES: list[pytest.MonkeyPatch] = []


# =============================================================================
# Test Doubles and Mocks
# =============================================================================


class AsyncMockRedis:
    """In-memory Redis test double executing the exact ATOMIC_RATE_LIMIT_LUA semantics."""

    def __init__(self) -> None:
        self.store: dict[str, int] = {}
        self.ttls: dict[str, float] = {}
        self.call_history: list[tuple[str, int, int]] = []
        self._lock = asyncio.Lock()

    async def eval(self, script: str, numkeys: int, *args: Any) -> list[int]:
        async with self._lock:
            key = str(args[0])
            window = int(args[1])
            limit = int(args[2])
            now = time.monotonic()

            self.call_history.append((key, window, limit))

            # Expiration evaluation
            if key in self.ttls and self.ttls[key] <= now:
                self.store.pop(key, None)
                self.ttls.pop(key, None)

            current = self.store.get(key, 0) + 1
            self.store[key] = current

            if current == 1:
                self.ttls[key] = now + window

            ttl = max(1, min(window, math.ceil(self.ttls[key] - now)))

            if current <= limit:
                return [1, limit - current, ttl]
            else:
                return [0, 0, ttl]

    async def flushdb(self) -> None:
        async with self._lock:
            self.store.clear()
            self.ttls.clear()
            self.call_history.clear()

    async def aclose(self) -> None:
        pass


# =============================================================================
# Pytest Fixtures
# =============================================================================


@pytest.fixture(autouse=True)
def clean_rate_limit_state() -> Generator[None, None, None]:
    """Ensure every test begins and ends with empty rate limiter state and no monkeypatch leaks."""
    asyncio.run(reset_rate_limit_state())
    set_redis_client_override(None)
    yield
    asyncio.run(reset_rate_limit_state())
    set_redis_client_override(None)
    while _ACTIVE_MONKEYPATCHES:
        mp = _ACTIVE_MONKEYPATCHES.pop()
        mp.undo()
    while _t06_auth._ACTIVE_PATCHERS:
        p = _t06_auth._ACTIVE_PATCHERS.pop()
        p.stop()


def create_t08_test_settings(
    auth_enabled: bool = True,
    rate_limit_enabled: bool = True,
    csrf_enabled: bool = True,
    redis_url: str | None = "redis://mocked-local:6379/0",
    trusted_proxies: list[str] | None = None,
) -> Settings:
    """Create test Settings instance with predictable T-08 configuration."""
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://test:test@localhost:5432/dormiostay",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
        auth_endpoints_enabled=auth_enabled,
        rate_limit_enabled=rate_limit_enabled,
        csrf_protection_enabled=csrf_enabled if auth_enabled else False,
        redis_url=redis_url,
        rate_limit_connect_timeout_seconds=0.5,
        trusted_proxies=(
            trusted_proxies if trusted_proxies is not None else ["127.0.0.1", "::1", "testclient"]
        ),
        session_cookie_name="dormiostay_session",
        csrf_secret_key="test-csrf-secret-key-32-bytes-long!!" if auth_enabled else "",
    )


class _CsrfAwareClient:
    """TestClient wrapper that caches an anonymous CSRF token for Web POSTs."""

    def __init__(self, inner: TestClient) -> None:
        self._inner = inner
        self._anon_csrf: str | None = None

    def get(self, url: str, **kwargs: Any) -> Any:
        return self._inner.get(url, **kwargs)

    def post(self, url: str, **kwargs: Any) -> Any:
        headers = dict(kwargs.pop("headers", None) or {})
        is_native = headers.get("X-Client-Type") == "native"
        if not is_native and "X-CSRF-Token" not in headers:
            if self._anon_csrf is None:
                csrf_resp = self._inner.get("/api/v1/auth/csrf")
                if csrf_resp.status_code == 200:
                    self._anon_csrf = str(csrf_resp.json()["token"])
            if self._anon_csrf is not None:
                headers.setdefault("Origin", "http://localhost:5173")
                headers["X-CSRF-Token"] = self._anon_csrf
        return self._inner.post(url, headers=headers, **kwargs)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)


def setup_t08_test_app(
    db: Any,
    settings: Settings | None = None,
    mock_redis: AsyncMockRedis | None = None,
    *,
    csrf_aware: bool = True,
    base_url: str = "http://testserver",
) -> tuple[Any, Settings, AsyncMockRedis | None]:
    """Build FastAPI test client reusing T-06 InMemoryAuthDb/app setup and mock Redis."""
    resolved_settings = settings or create_t08_test_settings()
    if mock_redis is not None:
        redis_instance: AsyncMockRedis | None = mock_redis
        set_redis_client_override(redis_instance)
    elif resolved_settings.redis_url is not None:
        redis_instance = AsyncMockRedis()
        set_redis_client_override(redis_instance)
    else:
        redis_instance = None
        set_redis_client_override(None)

    raw_client, _ = setup_auth_test_app(
        db,
        settings=resolved_settings,
        base_url=base_url,
        csrf_aware=False,
    )
    client: Any = _CsrfAwareClient(raw_client) if csrf_aware else raw_client
    return client, resolved_settings, redis_instance


# =============================================================================
# 1. Requests Below Limit & Headers
# =============================================================================


def test_01_requests_below_limit_decrement_remaining() -> None:
    """Requests below limit succeed with decreasing X-RateLimit-Remaining headers."""
    db = InMemoryAuthDb()
    client, _, _ = setup_t08_test_app(db)

    # Anonymous CSRF endpoint has limit 60/min
    resp1 = client.get("/api/v1/auth/csrf")
    assert resp1.status_code == status.HTTP_200_OK
    assert resp1.headers["X-RateLimit-Limit"] == "60"
    assert resp1.headers["X-RateLimit-Remaining"] == "59"
    assert int(resp1.headers["X-RateLimit-Reset"]) > 0

    resp2 = client.get("/api/v1/auth/csrf")
    assert resp2.status_code == status.HTTP_200_OK
    assert resp2.headers["X-RateLimit-Limit"] == "60"
    assert resp2.headers["X-RateLimit-Remaining"] == "58"


# =============================================================================
# 2. Exact Limit Boundary
# =============================================================================


def test_02_exact_limit_boundary_allows_last_request() -> None:
    """The request matching the exact max limit is allowed with Remaining=0."""
    db = InMemoryAuthDb()
    client, _, _ = setup_t08_test_app(db)

    # Signup limit is 5 per hour
    for i in range(4):
        resp = client.post(
            "/api/v1/auth/signup",
            json={
                "email": f"tenant{i}@example.com",
                "password": "ValidPassword123!",
                "role": "tenant",
                "full_name": f"Tenant {i}",
                **ACCEPTED_POLICIES,
            },
        )
        assert resp.status_code == status.HTTP_201_CREATED
        assert int(resp.headers["X-RateLimit-Remaining"]) == 4 - i

    # 5th request: exact boundary
    resp_5 = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "tenant_final@example.com",
            "password": "ValidPassword123!",
            "role": "tenant",
            "full_name": "Final Tenant",
            **ACCEPTED_POLICIES,
        },
    )
    assert resp_5.status_code == status.HTTP_201_CREATED
    assert resp_5.headers["X-RateLimit-Remaining"] == "0"
    assert resp_5.headers["X-RateLimit-Limit"] == "5"


# =============================================================================
# 3. Exceeded Limit Returns 429
# =============================================================================


def test_03_exceeded_limit_returns_429_with_structured_error() -> None:
    """Exceeding the limit immediately returns HTTP 429 RATE_LIMIT_EXCEEDED."""
    db = InMemoryAuthDb()
    client, _, _ = setup_t08_test_app(db)

    # Exhaust 5 signup attempts
    for i in range(5):
        client.post(
            "/api/v1/auth/signup",
            json={
                "email": f"t{i}@example.com",
                "password": "ValidPassword123!",
                "role": "tenant",
                "full_name": f"User {i}",
                **ACCEPTED_POLICIES,
            },
        )

    # 6th attempt: Exceeded
    resp = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "t6@example.com",
            "password": "ValidPassword123!",
            "role": "tenant",
            "full_name": "User 6",
            **ACCEPTED_POLICIES,
        },
    )
    assert resp.status_code == status.HTTP_429_TOO_MANY_REQUESTS
    body = resp.json()
    assert body["error"]["code"] == "RATE_LIMIT_EXCEEDED"
    assert body["error"]["message"] == "Too many requests. Please try again later."
    assert "request_id" in body["error"]


# =============================================================================
# 4. Retry-After Calculation
# =============================================================================


def test_04_retry_after_header_present_and_positive() -> None:
    """HTTP 429 responses contain positive integer Retry-After matching remaining window."""
    db = InMemoryAuthDb()
    client, _, _ = setup_t08_test_app(db)

    for i in range(5):
        client.post(
            "/api/v1/auth/signup",
            json={
                "email": f"t{i}@example.com",
                "password": "ValidPassword123!",
                "role": "tenant",
                "full_name": "User",
                **ACCEPTED_POLICIES,
            },
        )

    resp = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "blocked@example.com",
            "password": "ValidPassword123!",
            "role": "tenant",
            "full_name": "User",
            **ACCEPTED_POLICIES,
        },
    )
    assert resp.status_code == 429
    assert "Retry-After" in resp.headers
    retry_after = int(resp.headers["Retry-After"])
    assert 0 < retry_after <= 3600
    assert resp.headers["X-RateLimit-Reset"] == str(retry_after)
    assert resp.headers["X-RateLimit-Remaining"] == "0"


# =============================================================================
# 5. TTL Expiration and Recovery
# =============================================================================


def test_05_ttl_expiration_resets_counter() -> None:
    """When the window expires, rate limiter resets counter and allows requests."""
    db = InMemoryAuthDb()
    client, _, mock_redis = setup_t08_test_app(db)

    # Exhaust signup attempts (5/hr)
    for i in range(5):
        client.post(
            "/api/v1/auth/signup",
            json={
                "email": f"t{i}@example.com",
                "password": "ValidPassword123!",
                "role": "tenant",
                "full_name": "User",
                **ACCEPTED_POLICIES,
            },
        )

    # Blocked
    assert (
        client.post(
            "/api/v1/auth/signup",
            json={
                "email": "t_blocked@example.com",
                "password": "ValidPassword123!",
                "role": "tenant",
                "full_name": "User",
                **ACCEPTED_POLICIES,
            },
        ).status_code
        == 429
    )

    # Simulate TTL expiration in mock Redis
    assert mock_redis is not None
    for key in list(mock_redis.ttls.keys()):
        mock_redis.ttls[key] = time.monotonic() - 1

    # New request succeeds after TTL expiration
    resp = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "t_fresh@example.com",
            "password": "ValidPassword123!",
            "role": "tenant",
            "full_name": "Fresh User",
            **ACCEPTED_POLICIES,
        },
    )
    assert resp.status_code == status.HTTP_201_CREATED
    assert resp.headers["X-RateLimit-Remaining"] == "4"


# =============================================================================
# 6. Multiple Simultaneous Requests (Concurrency)
# =============================================================================


def test_06_multiple_simultaneous_requests_concurrency() -> None:
    """Multiple simultaneous requests are dispatched concurrently and respect limits."""

    async def run_concurrent() -> tuple[int, int]:
        mock_redis = AsyncMockRedis()
        rule = RateLimitRule(
            name="test_concurrent",
            max_requests=10,
            window_seconds=60,
            fallback_max_requests=5,
            fallback_window_seconds=60,
        )
        settings = create_t08_test_settings()

        async def single_check(idx: int) -> bool:
            res = await evaluate_rate_limit("rl:test:key", rule, settings)
            return res.allowed

        set_redis_client_override(mock_redis)
        tasks = [single_check(i) for i in range(30)]
        results = await asyncio.gather(*tasks)
        allowed = sum(1 for a in results if a)
        denied = sum(1 for a in results if not a)
        return allowed, denied

    allowed_count, denied_count = asyncio.run(run_concurrent())
    assert allowed_count == 10, f"Expected exactly 10 allowed, got {allowed_count}"
    assert denied_count == 20, f"Expected exactly 20 denied, got {denied_count}"


# =============================================================================
# 7. Atomic Redis Counter Behavior (Lua Script)
# =============================================================================


def test_07_atomic_redis_counter_behavior_lua_script() -> None:
    """Lua script increments and sets TTL in a single atomic step without separate commands."""
    mock_redis = AsyncMockRedis()
    rule = RateLimitRule(
        name="test_atomicity",
        max_requests=3,
        window_seconds=900,
        fallback_max_requests=2,
        fallback_window_seconds=900,
    )
    settings = create_t08_test_settings()
    set_redis_client_override(mock_redis)

    res1 = asyncio.run(evaluate_rate_limit("rl:atomic:key", rule, settings))
    assert res1.allowed is True
    assert res1.remaining == 2
    assert 0 < res1.retry_after <= 900

    # Ensure TTL was recorded on key creation
    assert "rl:atomic:key" in mock_redis.ttls
    # Check that eval was invoked atomically
    assert len(mock_redis.call_history) == 1
    assert mock_redis.call_history[0] == ("rl:atomic:key", 900, 3)


# =============================================================================
# 8. Distinct IPs and Accounts Isolation
# =============================================================================


def test_08_distinct_ips_and_accounts_are_isolated() -> None:
    """Requests from IP A do not consume quota for IP B; Account A does not affect Account B."""
    db = InMemoryAuthDb()
    client, settings, _ = setup_t08_test_app(db)

    # Exhaust signup from IP 198.51.100.1
    for i in range(5):
        resp = client.post(
            "/api/v1/auth/signup",
            headers={"X-Forwarded-For": "198.51.100.1"},
            json={
                "email": f"ipa_{i}@example.com",
                "password": "ValidPassword123!",
                "role": "tenant",
                "full_name": "User",
                **ACCEPTED_POLICIES,
            },
        )
        assert resp.status_code == 201

    # IP 198.51.100.1 is now blocked
    assert (
        client.post(
            "/api/v1/auth/signup",
            headers={"X-Forwarded-For": "198.51.100.1"},
            json={
                "email": "ipa_blocked@example.com",
                "password": "ValidPassword123!",
                "role": "tenant",
                "full_name": "User",
                **ACCEPTED_POLICIES,
            },
        ).status_code
        == 429
    )

    # IP 203.0.113.50 is fresh and succeeds
    resp_b = client.post(
        "/api/v1/auth/signup",
        headers={"X-Forwarded-For": "203.0.113.50"},
        json={
            "email": "ipb_fresh@example.com",
            "password": "ValidPassword123!",
            "role": "tenant",
            "full_name": "User",
            **ACCEPTED_POLICIES,
        },
    )
    assert resp_b.status_code == 201
    assert resp_b.headers["X-RateLimit-Remaining"] == "4"


# =============================================================================
# 9. Same Account Across Multiple IPs (Distributed Brute-Force)
# =============================================================================


def test_09_account_limit_triggers_across_multiple_ips() -> None:
    """Targeting the same email from different IPs hits the 5/15m account limit."""
    db = InMemoryAuthDb()
    db.add_user(email="target@example.com", password="CorrectPassword123!")
    client, _, _ = setup_t08_test_app(db)

    # 5 failed login attempts from 5 distinct IP addresses
    for i in range(5):
        resp = client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": f"198.51.100.{10 + i}"},
            json={
                "email": "target@example.com",
                "password": "WrongPassword!",
                "client_type": "web",
            },
        )
        assert resp.status_code == 401
        assert resp.json()["error"]["code"] == "AUTHENTICATION_FAILED"

    # 6th attempt from a brand new IP (203.0.113.99)
    resp_6 = client.post(
        "/api/v1/auth/login",
        headers={"X-Forwarded-For": "203.0.113.99"},
        json={
            "email": "target@example.com",
            "password": "CorrectPassword123!",
            "client_type": "web",
        },
    )
    assert resp_6.status_code == status.HTTP_429_TOO_MANY_REQUESTS
    assert resp_6.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"


# =============================================================================
# 10. Same IP Across Multiple Accounts (Credential Stuffing)
# =============================================================================


def test_10_ip_limit_triggers_across_different_accounts() -> None:
    """An attacker cycling through different emails from one IP hits the 20/15m IP limit."""
    db = InMemoryAuthDb()
    client, _, _ = setup_t08_test_app(db)

    # 20 attempts on 20 distinct emails from IP 198.51.100.5
    for i in range(20):
        resp = client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "198.51.100.5"},
            json={
                "email": f"victim{i}@example.com",
                "password": "Password123!",
                "client_type": "web",
            },
        )
        assert resp.status_code == 401

    # 21st attempt on a fresh email from the same IP is blocked
    resp_21 = client.post(
        "/api/v1/auth/login",
        headers={"X-Forwarded-For": "198.51.100.5"},
        json={
            "email": "victim_fresh@example.com",
            "password": "Password123!",
            "client_type": "web",
        },
    )
    assert resp_21.status_code == status.HTTP_429_TOO_MANY_REQUESTS
    assert resp_21.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"


# =============================================================================
# 11. Spoofed X-Forwarded-For Rejection
# =============================================================================


def test_11_spoofed_forwarded_headers_ignored_from_untrusted_peer() -> None:
    """When direct connection comes from an untrusted peer, client-supplied XFF is ignored."""
    settings = create_t08_test_settings(
        trusted_proxies=["127.0.0.1", "10.0.0.1"]  # "testclient" is NOT trusted
    )

    class DummyClient:
        host = "198.51.100.200"

    class DummyRequest:
        client = DummyClient()
        headers = {"X-Forwarded-For": "1.1.1.1", "X-Real-IP": "2.2.2.2"}

    resolved_ip = get_client_ip(DummyRequest(), settings)  # type: ignore[arg-type]
    assert resolved_ip == "198.51.100.200", "Spoofed XFF must be completely ignored"


# =============================================================================
# 12. Trusted Proxy Handling (Right-to-Left Traversal)
# =============================================================================


def test_12_trusted_proxy_chain_traversal() -> None:
    """Proxy chain parsing walks right to left, selecting the first untrusted upstream IP."""
    settings = create_t08_test_settings(trusted_proxies=["10.0.0.0/8", "172.16.0.1", "127.0.0.1"])

    class DummyClient:
        host = "10.0.0.2"  # Trusted reverse proxy (e.g. Render ingress)

    class DummyRequest:
        client = DummyClient()
        headers = {"X-Forwarded-For": "203.0.113.195, 172.16.0.1"}

    resolved_ip = get_client_ip(DummyRequest(), settings)  # type: ignore[arg-type]
    assert resolved_ip == "203.0.113.195"


# =============================================================================
# 13. Malformed Client Identifiers
# =============================================================================


def test_13_malformed_client_identifiers_handled_safely() -> None:
    """IPv6, invalid characters, whitespace, and case variations normalize safely."""
    assert is_ip_in_trusted_proxies("::1", ["::1", "127.0.0.1"])
    assert is_ip_in_trusted_proxies("2001:db8::1", ["2001:db8::/32"])
    assert not is_ip_in_trusted_proxies("2001:db8::1", ["127.0.0.1"])

    h1 = hash_identifier("User@Example.Com ")
    h2 = hash_identifier("user@example.com")
    assert h1 == h2
    assert len(h1) == 32
    assert "user" not in h1


# =============================================================================
# 14. Missing Redis Connection (In-Memory Stricter Fallback)
# =============================================================================


def test_14_missing_redis_connection_applies_stricter_in_memory_limits() -> None:
    """When redis_url is None, in-memory fallback applies STRICTER limits (signup: 2/hr)."""
    db = InMemoryAuthDb()
    settings = create_t08_test_settings(redis_url=None)
    client, _, _ = setup_t08_test_app(db, settings=settings)

    # 1st signup: allowed
    r1 = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "user1@example.com",
            "password": "Password123!",
            "role": "tenant",
            "full_name": "U1",
            **ACCEPTED_POLICIES,
        },
    )
    assert r1.status_code == 201

    # 2nd signup: allowed (fallback limit is 2)
    r2 = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "user2@example.com",
            "password": "Password123!",
            "role": "tenant",
            "full_name": "U2",
            **ACCEPTED_POLICIES,
        },
    )
    assert r2.status_code == 201
    assert r2.headers["X-RateLimit-Limit"] == "2"

    # 3rd signup: BLOCKED by stricter in-memory limit (would be allowed under normal 5 Redis limit)
    r3 = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "user3@example.com",
            "password": "Password123!",
            "role": "tenant",
            "full_name": "U3",
            **ACCEPTED_POLICIES,
        },
    )
    assert r3.status_code == 429
    assert r3.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"


# =============================================================================
# 15. Redis Timeout and Failure Handling
# =============================================================================


def test_15_redis_timeout_and_failure_falls_back_stricter(caplog: pytest.LogCaptureFixture) -> None:
    """Redis connection errors or timeouts trigger warning and apply stricter limits."""
    db = InMemoryAuthDb()
    client, settings, _ = setup_t08_test_app(db)

    # Mock Redis to raise RedisTimeoutError
    failing_redis = AsyncMock()
    failing_redis.eval = AsyncMock(side_effect=RedisTimeoutError("Redis connection timed out"))
    set_redis_client_override(failing_redis)

    # Attempt 1 & 2 succeed under stricter in-memory fallback limit (2/hr for signup)
    r1 = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "fb1@example.com",
            "password": "Password123!",
            "role": "tenant",
            "full_name": "Fallback 1",
            **ACCEPTED_POLICIES,
        },
    )
    assert r1.status_code == 201

    r2 = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "fb2@example.com",
            "password": "Password123!",
            "role": "tenant",
            "full_name": "Fallback 2",
            **ACCEPTED_POLICIES,
        },
    )
    assert r2.status_code == 201

    # Attempt 3 blocked by in-memory stricter limit
    r3 = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "fb3@example.com",
            "password": "Password123!",
            "role": "tenant",
            "full_name": "Fallback 3",
            **ACCEPTED_POLICIES,
        },
    )
    assert r3.status_code == 429
    assert r3.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"

    # Verify warning log was emitted
    assert any("falling back to stricter in-memory limits" in rec.message for rec in caplog.records)


# =============================================================================
# 16. Account Enumeration Resistance
# =============================================================================


def test_16_account_enumeration_resistance() -> None:
    """Existing and non-existing accounts hit identical 429 rate limit errors."""
    db = InMemoryAuthDb()
    db.add_user(email="real@example.com", password="SecretPassword123!")
    client, _, _ = setup_t08_test_app(db)

    # Exhaust limit for real@example.com (5 attempts)
    for _ in range(5):
        client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "10.10.10.1"},
            json={
                "email": "real@example.com",
                "password": "WrongPassword!",
                "client_type": "web",
            },
        )

    # Exhaust limit for fake@example.com (5 attempts)
    for _ in range(5):
        client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": "10.10.10.2"},
            json={
                "email": "fake@example.com",
                "password": "WrongPassword!",
                "client_type": "web",
            },
        )

    # 6th attempt on both
    resp_real = client.post(
        "/api/v1/auth/login",
        headers={"X-Forwarded-For": "10.10.10.1"},
        json={"email": "real@example.com", "password": "SecretPassword123!", "client_type": "web"},
    )
    resp_fake = client.post(
        "/api/v1/auth/login",
        headers={"X-Forwarded-For": "10.10.10.2"},
        json={"email": "fake@example.com", "password": "SecretPassword123!", "client_type": "web"},
    )

    assert resp_real.status_code == 429
    assert resp_fake.status_code == 429
    assert resp_real.json()["error"]["code"] == resp_fake.json()["error"]["code"]
    assert resp_real.json()["error"]["message"] == resp_fake.json()["error"]["message"]


# =============================================================================
# 17. Sensitive Data Absent from Redis Keys and Logs
# =============================================================================


def test_17_no_sensitive_data_in_redis_keys() -> None:
    """Redis keys contain only hashes; raw emails, passwords, and tokens are absent."""
    db = InMemoryAuthDb()
    client, _, mock_redis = setup_t08_test_app(db)

    secret_email = "very_sensitive_user@bank.com"
    secret_pass = "SuperSecretPassword123!"

    client.post(
        "/api/v1/auth/login",
        json={"email": secret_email, "password": secret_pass, "client_type": "web"},
    )

    assert mock_redis is not None
    keys = list(mock_redis.store.keys())
    assert len(keys) > 0

    for key in keys:
        assert secret_email not in key
        assert secret_pass not in key
        assert "dormiostay" not in key
        assert "@" not in key
        parts = key.split(":")
        assert parts[0] == "rl"
        assert len(parts[3]) == 32  # 32 hex chars sha256


# =============================================================================
# 18. Web Cookie Authentication Integration
# =============================================================================


def test_18_web_cookie_login_rate_limiting_integration() -> None:
    """Web cookie login operates seamlessly with rate limiting enabled."""
    db = InMemoryAuthDb()
    db.add_user(email="alice@example.com", password="Password123!")
    client, settings, _ = setup_t08_test_app(db)

    r_web = client.post(
        "/api/v1/auth/login",
        json={"email": "alice@example.com", "password": "Password123!", "client_type": "web"},
    )
    assert r_web.status_code == 200
    assert settings.session_cookie_name in r_web.cookies
    assert "token" not in r_web.json()
    assert r_web.headers["X-RateLimit-Limit"] == "5"


# =============================================================================
# 19. Native Bearer Authentication Integration
# =============================================================================


def test_19_native_bearer_login_rate_limiting_integration() -> None:
    """Native bearer login returns token in body with rate limiting headers attached."""
    db = InMemoryAuthDb()
    db.add_user(email="bob_native@example.com", password="Password123!")
    client, settings, _ = setup_t08_test_app(db, base_url="https://testserver")

    r_native = client.post(
        "/api/v1/auth/login",
        headers={"X-Client-Type": "native"},
        json={
            "email": "bob_native@example.com",
            "password": "Password123!",
            "client_type": "native",
        },
    )
    assert r_native.status_code == 200
    assert "token" in r_native.json()
    assert settings.session_cookie_name not in r_native.cookies
    assert r_native.headers["X-RateLimit-Limit"] == "5"


# =============================================================================
# 20. CSRF and Origin Compatibility
# =============================================================================


def test_20_csrf_and_origin_enforcement_remains_active() -> None:
    """State-changing requests with invalid CSRF return 403; rate limiter does not bypass CSRF."""
    db = InMemoryAuthDb()
    settings = create_t08_test_settings(csrf_enabled=True)
    client, _, _ = setup_t08_test_app(db, settings=settings, csrf_aware=False)

    # POST /signup without CSRF returns 403 Forbidden
    resp = client.post(
        "/api/v1/auth/signup",
        headers={"Origin": "http://localhost:5173"},
        json={
            "email": "user@example.com",
            "password": "Password123!",
            "role": "tenant",
            "full_name": "User",
            **ACCEPTED_POLICIES,
        },
    )
    assert resp.status_code == status.HTTP_403_FORBIDDEN
    assert resp.json()["error"]["code"] == "CSRF_TOKEN_MISSING"

    # GET /csrf allows obtaining bootstrap token (protected by 60/min rate limit)
    csrf_resp = client.get("/api/v1/auth/csrf")
    assert csrf_resp.status_code == 200
    token = csrf_resp.json()["token"]

    # Now POST with valid CSRF succeeds
    resp_valid = client.post(
        "/api/v1/auth/signup",
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": token},
        json={
            "email": "user@example.com",
            "password": "Password123!",
            "role": "tenant",
            "full_name": "User",
            **ACCEPTED_POLICIES,
        },
    )
    assert resp_valid.status_code == status.HTTP_201_CREATED


# =============================================================================
# 21. T-06 Failed-Login Counters Integrity
# =============================================================================


def test_21_t06_failed_login_counters_remain_correct() -> None:
    """Failed logins under the rate limit increment failed_login_count; 429 does not reach DB."""
    db = InMemoryAuthDb()
    user = db.add_user(
        email="bob@example.com",
        password="ValidPassword123!",
    )
    client, _, _ = setup_t08_test_app(db)

    # 5 failed login attempts
    for _ in range(5):
        client.post(
            "/api/v1/auth/login",
            json={"email": "bob@example.com", "password": "WrongPassword!", "client_type": "web"},
        )

    assert user.failed_login_count == 5

    # 6th attempt is blocked by rate limiter with 429
    resp_6 = client.post(
        "/api/v1/auth/login",
        json={"email": "bob@example.com", "password": "WrongPassword!", "client_type": "web"},
    )
    assert resp_6.status_code == 429
    # Failed login counter in DB remains 5; rate limit blocked request before auth_service
    assert user.failed_login_count == 5


# =============================================================================
# 22. Authentication Activation Disabled by Default
# =============================================================================


def test_22_auth_endpoints_disabled_by_default_returns_404() -> None:
    """When auth_endpoints_enabled=False, auth routes return 404 and /healthz stays 200."""
    db = InMemoryAuthDb()
    settings = create_t08_test_settings(auth_enabled=False, redis_url=None)
    client, _, _ = setup_t08_test_app(db, settings=settings, csrf_aware=False)

    r_health = client.get("/healthz")
    assert r_health.status_code == status.HTTP_200_OK

    r_csrf = client.get("/api/v1/auth/csrf")
    assert r_csrf.status_code == status.HTTP_404_NOT_FOUND

    r_login = client.post(
        "/api/v1/auth/login",
        json={"email": "test@example.com", "password": "Password123!", "client_type": "web"},
    )
    assert r_login.status_code == status.HTTP_404_NOT_FOUND

    r_signup = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "test@example.com",
            "password": "Password123!",
            "role": "tenant",
            "full_name": "Test",
            **ACCEPTED_POLICIES,
        },
    )
    assert r_signup.status_code == status.HTTP_404_NOT_FOUND

    openapi_paths = client.get("/openapi.json").json().get("paths", {})
    assert not any(path.startswith("/api/v1/auth") for path in openapi_paths)


# =============================================================================
# 23. Cross-Test State Isolation
# =============================================================================


@pytest.mark.parametrize("policy", ["sliding", "daily"])
def test_23_shared_fallback_isolation(policy: str) -> None:
    from app.core.rate_limit import _in_memory_limiter, clear_in_memory_rate_limits_sync

    async def consume() -> bool:
        if policy == "daily":
            now = time.time()
            result = await _in_memory_limiter.check_fixed_deadline("same", 1, now + 60, now)
        else:
            result = await _in_memory_limiter.check("same", 1, 60)
        return result[0]

    async def verify_cleanup() -> None:
        assert await consume()
        assert not await consume()
        clear_in_memory_rate_limits_sync()
        assert await consume()
        assert not await consume()

    asyncio.run(verify_cleanup())


# =============================================================================
# 24. Multi-Worker Simulated Concurrency
# =============================================================================


def test_24_multi_worker_shared_redis_concurrency() -> None:
    """Simulate 3 independent API workers sharing the same Redis instance under high load."""

    async def run_multi_worker() -> tuple[int, int]:
        shared_redis = AsyncMockRedis()
        rule = RateLimitRule(
            name="shared_worker_rule",
            max_requests=15,
            window_seconds=120,
            fallback_max_requests=5,
            fallback_window_seconds=120,
        )
        settings = create_t08_test_settings()

        async def worker_job(worker_id: int, requests_count: int) -> list[bool]:
            results: list[bool] = []
            for _ in range(requests_count):
                res = await evaluate_rate_limit("rl:shared:pool", rule, settings)
                results.append(res.allowed)
            return results

        set_redis_client_override(shared_redis)

        w1, w2, w3 = await asyncio.gather(
            worker_job(1, 10),
            worker_job(2, 10),
            worker_job(3, 10),
        )

        all_results = w1 + w2 + w3
        allowed = sum(1 for a in all_results if a)
        denied = sum(1 for a in all_results if not a)
        return allowed, denied

    allowed_count, denied_count = asyncio.run(run_multi_worker())
    assert allowed_count == 15, f"Shared limit of 15 must be strictly enforced, got {allowed_count}"
    assert denied_count == 15, f"Remaining 15 requests must be rejected, got {denied_count}"


def test_25_prepared_downstream_policies_and_scoped_helper() -> None:
    """Prepared T-10/T-11/visit/AI policies enforce exact thresholds and Retry-After."""
    expected_rules = [
        (RULE_PASSWORD_RESET_EMAIL, "password_reset", "email", "User@Example.COM", 3, 3600),
        (RULE_RESEND_VERIFICATION_EMAIL, "resend_verification", "email", "a@example.com", 3, 3600),
        (RULE_VISIT_REQUESTS, "visit", "user", "user-123", 10, 86400),
        (RULE_AI_SEARCH_USER, "ai_search", "user", "user-456", 20, 86400),
        (RULE_AI_SEARCH_GUEST, "ai_search", "guest", "203.0.113.9", 5, 86400),
    ]

    async def verify_all() -> None:
        mock_redis = AsyncMockRedis()
        set_redis_client_override(mock_redis)
        settings = create_t08_test_settings()

        for rule, ns, scope, identifier, max_req, window_s in expected_rules:
            assert rule.max_requests == max_req
            assert rule.window_seconds == window_s
            assert rule.fallback_max_requests < rule.max_requests

            for i in range(max_req):
                res = await enforce_scoped_rate_limit(
                    namespace=ns,
                    scope=scope,
                    raw_identifier=identifier,
                    rule=rule,
                    settings=settings,
                )
                assert res.remaining == max_req - i - 1

            with pytest.raises(AppError) as exc_info:
                await enforce_scoped_rate_limit(
                    namespace=ns,
                    scope=scope,
                    raw_identifier=identifier.lower(),
                    rule=rule,
                    settings=settings,
                )
            assert exc_info.value.status_code == 429
            assert exc_info.value.code == "RATE_LIMIT_EXCEEDED"
            assert int(exc_info.value.headers["Retry-After"]) >= 1

    asyncio.run(verify_all())


# =============================================================================
# 26. Finding 1: Bounded In-Memory Fallback Storage & Per-Rule Expiration
# =============================================================================


def test_26_in_memory_limiter_bounded_capacity_and_per_rule_expiry() -> None:
    """Bounded in-memory limiter rejects unknown keys when full and expires by rule window."""
    from app.core.rate_limit import InMemoryRateLimiter

    async def run_checks() -> None:
        limiter = InMemoryRateLimiter(max_keys=3)

        # Exhaust active key "k1" (limit=2, window=60)
        assert (await limiter.check("k1", 2, 60))[0] is True
        assert (await limiter.check("k1", 2, 60))[0] is True
        assert (await limiter.check("k1", 2, 60))[0] is False

        # Fill remaining 2 slots with short-window keys
        assert (await limiter.check("k2", 1, 1))[0] is True
        assert (await limiter.check("k3", 1, 1))[0] is True

        # Capacity exhausted: new unknown key "k4" must be rejected conservatively
        allowed_k4, _, retry_k4 = await limiter.check("k4", 5, 60)
        assert allowed_k4 is False
        assert retry_k4 >= 1

        # Exhausted active key "k1" MUST remain denied (never evicted!)
        assert (await limiter.check("k1", 2, 60))[0] is False

        # Concurrent requests against a single key respect exact limit
        await limiter.clear()
        conc = await asyncio.gather(*(limiter.check("conc", 3, 60) for _ in range(8)))
        assert sum(1 for ok, _, _ in conc if ok) == 3
        assert sum(1 for ok, _, _ in conc if not ok) == 5

        # Short-window entries expire according to their own window (not 24h)
        await limiter.clear()
        assert (await limiter.check("short1", 1, 1))[0] is True
        assert (await limiter.check("short2", 1, 1))[0] is True
        assert (await limiter.check("short3", 1, 1))[0] is True
        await asyncio.sleep(1.05)
        # Reclaiming expired entries frees slots for new identity
        assert (await limiter.check("short4", 1, 1))[0] is True
        assert "short1" not in limiter._records

        # Expired keys of either policy must release space for the other policy.
        from unittest.mock import patch

        single = InMemoryRateLimiter(max_keys=1)
        epoch = time.time()
        assert (await single.check_fixed_deadline("day", 1, epoch + 1, epoch))[0]
        with patch("app.core.rate_limit.time.time", return_value=epoch + 2):
            assert (await single.check("ip", 1, 1))[0]
        with patch("app.core.rate_limit.time.monotonic", return_value=time.monotonic() + 2):
            assert (await single.check_fixed_deadline("next", 1, epoch + 60, epoch + 2))[0]

    asyncio.run(run_checks())


# =============================================================================
# 27. Finding 2: ASGI Trusted Proxy Boundary, Canonical IPv6, No X-Real-IP
# =============================================================================


def test_27_trusted_proxy_asgi_middleware_boundary_and_canonical_ipv6() -> None:
    """ASGI TrustedProxyMiddleware resolves canonical IPv4/IPv6 without X-Real-IP trust."""
    import shlex

    from uvicorn import Config
    from uvicorn.main import main as uvicorn_cli

    from app.main import create_app

    command = next(
        line.split("startCommand:", 1)[1]
        for line in (Path(__file__).resolve().parents[4] / "render.yaml").read_text().splitlines()
        if "startCommand: uvicorn" in line
    )
    params = uvicorn_cli.make_context(
        "uvicorn", shlex.split(command.replace("$PORT", "8000"))[1:]
    ).params
    assert params["proxy_headers"] is False

    def deployed_client(app: Any) -> TestClient:
        config = Config(
            app,
            proxy_headers=params["proxy_headers"],
            forwarded_allow_ips="testclient",
            log_config=None,
            interface="asgi3",
        )
        config.load()
        return TestClient(config.loaded_app)

    # Untrusted peer (default trusted_proxies=[]): ignores XFF & X-Real-IP
    untrusted_settings = create_t08_test_settings(
        auth_enabled=False,
        trusted_proxies=[],
    )
    assert untrusted_settings.trusted_proxies == []
    app_untrusted = create_app(untrusted_settings)

    @app_untrusted.get("/test-ip")
    def _get_ip_untrusted(req: Request) -> dict[str, str]:
        return {
            "ip": get_client_ip(req, untrusted_settings),
            "scheme": req.url.scheme,
        }

    c_untrusted = deployed_client(app_untrusted)
    r_spoof = c_untrusted.get(
        "/test-ip",
        headers={
            "X-Forwarded-For": "198.51.100.42",
            "X-Real-IP": "198.51.100.99",
            "X-Forwarded-Proto": "https",
        },
    )
    assert r_spoof.json()["ip"] == "testclient"
    assert r_spoof.json()["scheme"] == "http"

    # Trusted proxy: canonicalizes IPv6, ignores X-Real-IP, handles duplicate/malformed XFF
    trusted_settings = create_t08_test_settings(
        auth_enabled=False,
        trusted_proxies=["testclient", "10.0.0.0/8"],
    )
    app_trusted = create_app(trusted_settings)

    @app_trusted.get("/test-ip")
    def _get_ip_trusted(req: Request) -> dict[str, str]:
        return {
            "ip": get_client_ip(req, trusted_settings),
            "scheme": req.url.scheme,
        }

    c_trusted = deployed_client(app_trusted)

    # Equivalent IPv6 forms canonicalize identically
    r_v6_a = c_trusted.get(
        "/test-ip",
        headers={"X-Forwarded-For": "2001:0db8:0000:0000:0000:0000:0000:0001, 10.0.0.5"},
    )
    r_v6_b = c_trusted.get(
        "/test-ip",
        headers={"X-Forwarded-For": "2001:db8::1, 10.0.0.6"},
    )
    assert r_v6_a.json()["ip"] == "2001:db8::1"
    assert r_v6_b.json()["ip"] == "2001:db8::1"

    # IPv4-mapped IPv6 unwraps to canonical IPv4
    r_v4m = c_trusted.get("/test-ip", headers={"X-Forwarded-For": "::ffff:203.0.113.7"})
    assert r_v4m.json()["ip"] == "203.0.113.7"

    # Malformed hop stops traversal conservatively (never trusts leftmost spoofed IP)
    r_malformed = c_trusted.get(
        "/test-ip",
        headers={"X-Forwarded-For": "198.51.100.10, not-an-ip"},
    )
    assert r_malformed.json()["ip"] == "testclient"

    # Duplicate X-Forwarded-For headers fall back conservatively to peer
    r_dup = c_trusted.get(
        "/test-ip",
        headers=[("X-Forwarded-For", "198.51.100.10"), ("X-Forwarded-For", "198.51.100.20")],
    )
    assert r_dup.json()["ip"] == "testclient"

    # X-Real-IP alone is never trusted
    r_xreal = c_trusted.get("/test-ip", headers={"X-Real-IP": "198.51.100.55"})
    assert r_xreal.json()["ip"] == "testclient"

    # X-Forwarded-Proto from trusted proxy preserves HTTPS resolution
    r_https = c_trusted.get(
        "/test-ip",
        headers={"X-Forwarded-For": "203.0.113.8", "X-Forwarded-Proto": "https"},
    )
    assert r_https.json()["scheme"] == "https"

    # TRUSTED_PROXIES CSV and JSON env vars parse cleanly through Settings
    mp = pytest.MonkeyPatch()
    _ACTIVE_MONKEYPATCHES.append(mp)
    mp.setenv("TRUSTED_PROXIES", "testclient, 10.0.0.0/8")
    s_csv = Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://test:test@localhost:5432/dormiostay",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
    )
    assert s_csv.trusted_proxies == ["testclient", "10.0.0.0/8"]

    mp.setenv("TRUSTED_PROXIES", '["127.0.0.1", "10.1.0.0/16"]')
    s_json = Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://test:test@localhost:5432/dormiostay",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
    )
    assert s_json.trusted_proxies == ["127.0.0.1", "10.1.0.0/16"]

    # Two distinct legitimate clients behind a trusted proxy get independent rate-limit quotas
    db_clients = InMemoryAuthDb()
    s_proxy_auth = create_t08_test_settings(trusted_proxies=["testclient", "10.0.0.0/8"])
    c_proxy_auth, _, _ = setup_t08_test_app(db_clients, settings=s_proxy_auth)
    c_proxy_auth = deployed_client(c_proxy_auth.app)
    r_native = c_proxy_auth.post(
        "/api/v1/auth/login",
        json={"client_type": "native", "email": "absent@example.com", "password": "Incorrect123!"},
        headers={"X-Client-Type": "native", "X-Forwarded-Proto": "https"},
    )
    assert r_native.status_code == 401
    assert r_native.json()["error"]["code"] == "AUTHENTICATION_FAILED"
    r_c1_a = c_proxy_auth.get(
        "/api/v1/auth/csrf", headers={"X-Forwarded-For": "198.51.100.1, 10.0.0.5"}
    )
    r_c1_b = c_proxy_auth.get(
        "/api/v1/auth/csrf", headers={"X-Forwarded-For": "198.51.100.1, 10.0.0.5"}
    )
    r_c2_a = c_proxy_auth.get(
        "/api/v1/auth/csrf", headers={"X-Forwarded-For": "198.51.100.2, 10.0.0.5"}
    )
    assert r_c1_a.headers["X-RateLimit-Remaining"] == "59"
    assert r_c1_b.headers["X-RateLimit-Remaining"] == "58"
    assert r_c2_a.headers["X-RateLimit-Remaining"] == "59"


# =============================================================================
# 28. Finding 3: Rate-Limited Requests Never Update Session Activity
# =============================================================================


def test_28_rate_limited_session_write_does_not_update_activity() -> None:
    """Active Web session hitting 429 on /login or /signup never updates session activity."""
    from datetime import UTC, datetime, timedelta

    from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
    from app.core.security import generate_session_token
    from app.db.repositories import session_repo as sr_mod

    db = InMemoryAuthDb()
    user = db.add_user(email="active@example.com", password="StrongPassword123!")
    raw_tok = generate_session_token()
    sess, _ = db.add_session(user=user, raw_token=raw_tok)
    orig_activity = datetime.now(UTC) - timedelta(minutes=10)
    orig_expires = datetime.now(UTC) + timedelta(minutes=20)
    sess.last_activity_at = orig_activity
    sess.expires_at = orig_expires

    settings = create_t08_test_settings(redis_url=None)
    client, _, _ = setup_t08_test_app(db, settings=settings, csrf_aware=False)
    csrf_tok = generate_session_csrf_token(sess.token_hash, get_csrf_signing_key(settings))

    activity_calls = {"count": 0}
    orig_update = sr_mod.update_session_activity

    async def spy_update(*args: Any, **kwargs: Any) -> bool:
        activity_calls["count"] += 1
        return await orig_update(*args, **kwargs)

    mp = pytest.MonkeyPatch()
    _ACTIVE_MONKEYPATCHES.append(mp)
    mp.setattr(sr_mod, "update_session_activity", spy_update)

    # Exhaust login email fallback quota (3 attempts)
    for _ in range(3):
        r_fail = client.post(
            "/api/v1/auth/login",
            json={
                "email": "active@example.com",
                "password": "WrongPassword!",
                "client_type": "web",
            },
            cookies={settings.session_cookie_name: raw_tok},
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_tok},
        )
        assert r_fail.status_code == 401

    assert activity_calls["count"] == 0
    assert sess.last_activity_at == orig_activity
    assert sess.expires_at == orig_expires

    # 4th login attempt is rate-limited (429): must NOT update session activity or rotate
    r_429 = client.post(
        "/api/v1/auth/login",
        json={
            "email": "active@example.com",
            "password": "StrongPassword123!",
            "client_type": "web",
        },
        cookies={settings.session_cookie_name: raw_tok},
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_tok},
    )
    assert r_429.status_code == 429
    assert activity_calls["count"] == 0
    assert sess.last_activity_at == orig_activity
    assert sess.expires_at == orig_expires
    assert len(db.sessions) == 1


# =============================================================================
# 29. Finding 4: Fail-Closed Settings, TLS Enforcement & Redacted JSON Logs
# =============================================================================


def test_29_settings_fail_closed_and_redacted_logging(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Deployed auth forbids disabled rate limiting, REST-only config, and raw URL logs."""
    import json

    from app.core.logging import JsonFormatter

    # Deployed auth_endpoints_enabled=True forbids rate_limit_enabled=False
    with pytest.raises(ValueError, match="rate_limit_enabled"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="staging",
            database_url="postgresql+asyncpg://test:test@localhost:5432/dormiostay",
            frontend_origin=AnyHttpUrl("https://dormiostay-web.onrender.com"),
            auth_endpoints_enabled=True,
            rate_limit_enabled=False,
            csrf_protection_enabled=True,
            csrf_secret_key="staging-csrf-secret-key-32-bytes-minimum!!",
        )

    # REST-only Upstash settings without REDIS_URL are rejected
    with pytest.raises(ValueError, match="UPSTASH_REDIS_REST"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="development",
            database_url="postgresql+asyncpg://test:test@localhost:5432/dormiostay",
            frontend_origin=AnyHttpUrl("http://localhost:5173"),
            upstash_redis_rest_url="https://example.upstash.io",
            upstash_redis_rest_token="secret-rest-token",
            redis_url=None,
        )

    # Remote deployed Redis without rediss:// TLS is rejected
    with pytest.raises(ValueError, match="rediss://"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="staging",
            database_url="postgresql+asyncpg://test:test@localhost:5432/dormiostay",
            frontend_origin=AnyHttpUrl("https://dormiostay-web.onrender.com"),
            redis_url="redis://default:supersecret@upstash.example.com:6379/0",
        )

    # Invalid URL scheme rejected
    with pytest.raises(ValueError, match="REDIS_URL"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="development",
            database_url="postgresql+asyncpg://test:test@localhost:5432/dormiostay",
            frontend_origin=AnyHttpUrl("http://localhost:5173"),
            redis_url="http://localhost:6379/0",
        )

    # Credential-bearing redis_url is redacted from repr(settings), model_dump, and JSON
    secret_pw = "super_secret_redis_pw_999"
    s_tls = Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="staging",
        database_url="postgresql+asyncpg://test:test@localhost:5432/dormiostay",
        frontend_origin=AnyHttpUrl("https://dormiostay-web.onrender.com"),
        redis_url=f"rediss://default:{secret_pw}@upstash.example.com:6379/0",
    )
    assert secret_pw not in repr(s_tls)
    assert secret_pw not in str(s_tls.model_dump())
    assert secret_pw not in s_tls.model_dump_json()

    for option in ("ssl_cert_reqs=none", "ssl_check_hostname=false", "ssl_ca_data=marker", "db=2"):
        with pytest.raises(ValueError, match="query options"):
            Settings(  # type: ignore[call-arg]
                _env_file=None,
                app_env="staging",
                database_url="unit",
                frontend_origin=AnyHttpUrl("https://example.invalid"),
                redis_url=f"rediss://default:{secret_pw}@example.invalid/0?{option}",
            )

    from app.core.config import get_settings

    with pytest.MonkeyPatch.context() as env:
        env.setenv("REDIS_URL", f"invalid://default:{secret_pw}@example.invalid")
        get_settings.cache_clear()
        with pytest.raises(ValueError, match="Invalid API settings") as invalid:
            get_settings()
        assert type(invalid.value) is ValueError
        assert invalid.value.__context__ is None
        assert secret_pw not in repr(invalid.value.args)

    # Effective redis-py connection pool kwargs enforce certificate and hostname verification
    from app.core.rate_limit import _build_redis_client

    pool_client = _build_redis_client(
        f"rediss://default:{secret_pw}@upstash.example.com:6379/0", 1.0
    )
    conn_kwargs = pool_client.connection_pool.connection_kwargs
    assert conn_kwargs.get("ssl_cert_reqs") == "required"
    assert conn_kwargs.get("ssl_check_hostname") is True
    asyncio.run(pool_client.aclose())

    # Missing Redis emits credential-free JSON warning when rate limiting is evaluated
    caplog.set_level("WARNING")
    s_missing = create_t08_test_settings(redis_url=None)
    set_redis_client_override(None)
    asyncio.run(evaluate_rate_limit("rl:test:json:1", RateLimitRule("r", 5, 60, 2, 60), s_missing))
    formatter = JsonFormatter()
    formatted_records = [json.loads(formatter.format(rec)) for rec in caplog.records]
    assert any(
        rec["level"] == "WARNING" and rec["code"] == "RATE_LIMIT_REDIS_UNCONFIGURED"
        for rec in formatted_records
    )
    assert all(secret_pw not in json.dumps(rec) for rec in formatted_records)


# =============================================================================
# 30. Finding 5: Retry-After Uses Longest Blocking Dimension
# =============================================================================


def test_30_login_retry_after_uses_longest_blocking_dimension() -> None:
    """When both IP and email reject on /login, Retry-After reflects longest block."""

    class _StaggeredRedis(AsyncMockRedis):
        async def eval(self, script: str, numkeys: int, *args: Any) -> list[int]:
            key = str(args[0])
            if key.startswith("rl:csrf:"):
                return [1, 59, 60]
            if ":ip:" in key:
                return [0, 0, 12]
            return [0, 0, 745]

    db = InMemoryAuthDb()
    db.add_user(email="staggered@example.com", password="Password123!")
    client, _, _ = setup_t08_test_app(db, mock_redis=_StaggeredRedis())

    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "staggered@example.com", "password": "Password123!", "client_type": "web"},
    )
    assert resp.status_code == 429
    assert resp.headers["Retry-After"] == "745"


# =============================================================================
# 31. Finding 6: AI Daily Quotas & UTC Midnight Rollover
# =============================================================================


def test_31_ai_daily_quotas_utc_midnight_rollover() -> None:
    """AI daily quotas use dated keys expiring at UTC midnight and reset after rollover."""
    from datetime import UTC, datetime

    from app.core.rate_limit import evaluate_ai_daily_quota

    async def run_rollover() -> None:
        mock_redis = AsyncMockRedis()
        set_redis_client_override(mock_redis)
        settings = create_t08_test_settings()

        before_midnight = datetime(2026, 12, 3, 23, 59, 50, tzinfo=UTC)
        after_midnight = datetime(2026, 12, 4, 0, 0, 5, tzinfo=UTC)

        # Guest: 5/day
        for _ in range(5):
            r = await evaluate_ai_daily_quota(
                scope="guest",
                raw_identifier="203.0.113.10",
                settings=settings,
                now=before_midnight,
            )
            assert r.allowed is True
            assert r.retry_after == 10

        blocked_guest = await evaluate_ai_daily_quota(
            scope="guest",
            raw_identifier="203.0.113.10",
            settings=settings,
            now=before_midnight,
        )
        assert blocked_guest.allowed is False
        assert blocked_guest.retry_after == 10

        # Rollover to next UTC day resets guest quota
        reset_guest = await evaluate_ai_daily_quota(
            scope="guest",
            raw_identifier="203.0.113.10",
            settings=settings,
            now=after_midnight,
        )
        assert reset_guest.allowed is True
        assert reset_guest.remaining == 4

        # Signed-in user: 20/day
        for _ in range(20):
            ru = await evaluate_ai_daily_quota(
                scope="user",
                raw_identifier="user-abc",
                settings=settings,
                now=before_midnight,
            )
            assert ru.allowed is True
        blocked_user = await evaluate_ai_daily_quota(
            scope="user",
            raw_identifier="user-abc",
            settings=settings,
            now=before_midnight,
        )
        assert blocked_user.allowed is False
        assert any(k.startswith("ai:user:") and k.endswith(":2026-12-03") for k in mock_redis.store)

        # Fallback (Redis unavailable): fixed daily quota persists from 01:00Z to 23:50Z,
        # then resets at 00:00:01Z next UTC day
        set_redis_client_override(None)
        fallback_settings = create_t08_test_settings(redis_url=None)
        early_day = datetime(2026, 12, 3, 1, 0, 0, tzinfo=UTC)
        late_day = datetime(2026, 12, 3, 23, 50, 0, tzinfo=UTC)
        next_day = datetime(2026, 12, 4, 0, 0, 1, tzinfo=UTC)

        # Guest fallback (2/day) exhausted at 01:00Z remains denied at 23:50Z, resets at 00:00:01Z
        for _ in range(2):
            assert (
                await evaluate_ai_daily_quota(
                    scope="guest",
                    raw_identifier="203.0.113.55",
                    settings=fallback_settings,
                    now=early_day,
                )
            ).allowed is True
        late_guest = await evaluate_ai_daily_quota(
            scope="guest",
            raw_identifier="203.0.113.55",
            settings=fallback_settings,
            now=late_day,
        )
        assert late_guest.allowed is False
        assert late_guest.is_fallback is True
        assert late_guest.retry_after == 600
        assert (
            await evaluate_ai_daily_quota(
                scope="guest",
                raw_identifier="203.0.113.55",
                settings=fallback_settings,
                now=next_day,
            )
        ).allowed is True

        # User fallback (10/day) exhausted at 01:00Z remains denied at 23:50Z, resets at 00:00:01Z
        for _ in range(10):
            assert (
                await evaluate_ai_daily_quota(
                    scope="user",
                    raw_identifier="user-fb",
                    settings=fallback_settings,
                    now=early_day,
                )
            ).allowed is True
        assert (
            await evaluate_ai_daily_quota(
                scope="user",
                raw_identifier="user-fb",
                settings=fallback_settings,
                now=late_day,
            )
        ).allowed is False
        assert (
            await evaluate_ai_daily_quota(
                scope="user",
                raw_identifier="user-fb",
                settings=fallback_settings,
                now=next_day,
            )
        ).allowed is True

    asyncio.run(run_rollover())


# =============================================================================
# 32. Finding 10: Outage Acceptance & CSRF Threshold Regressions
# =============================================================================


def test_32_outage_acceptance_and_csrf_threshold() -> None:
    """Verify outage fallback for login/reset, exact CSRF 60/min threshold, and email parity."""
    from app.core.rate_limit import RULE_PASSWORD_RESET_EMAIL

    db = InMemoryAuthDb()
    db.add_user(email="realuser@example.com", password="Password123!")
    settings = create_t08_test_settings(redis_url=None)
    client, _, _ = setup_t08_test_app(db, settings=settings, csrf_aware=False)

    # 1. Login email outage fallback (3/15m) triggers identically for real vs nonexistent email
    for target_email in ("realuser@example.com", "nonexistent@example.com"):
        asyncio.run(reset_rate_limit_state())
        csrf_tok = client.get("/api/v1/auth/csrf").json()["token"]
        for _ in range(3):
            r = client.post(
                "/api/v1/auth/login",
                json={"email": target_email, "password": "Wrong!", "client_type": "web"},
                headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_tok},
            )
            assert r.status_code == 401
        r_block = client.post(
            "/api/v1/auth/login",
            json={"email": target_email, "password": "Wrong!", "client_type": "web"},
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_tok},
        )
        assert r_block.status_code == 429

    # 2. Prepared password reset helper during Redis outage enforces stricter fallback (2/hr)
    async def check_reset_fallback() -> None:
        await reset_rate_limit_state()
        for _ in range(2):
            await enforce_scoped_rate_limit(
                namespace="password_reset",
                scope="email",
                raw_identifier="reset@example.com",
                rule=RULE_PASSWORD_RESET_EMAIL,
                settings=settings,
            )
        with pytest.raises(AppError) as exc_info:
            await enforce_scoped_rate_limit(
                namespace="password_reset",
                scope="email",
                raw_identifier="reset@example.com",
                rule=RULE_PASSWORD_RESET_EMAIL,
                settings=settings,
            )
        assert exc_info.value.status_code == 429

    asyncio.run(check_reset_fallback())

    # 3. CSRF bootstrap exact threshold: 20 allowed in fallback, next returns 429
    asyncio.run(reset_rate_limit_state())
    for _ in range(20):
        assert client.get("/api/v1/auth/csrf").status_code == 200
    r_csrf_429 = client.get("/api/v1/auth/csrf")
    assert r_csrf_429.status_code == 429
    assert int(r_csrf_429.headers["Retry-After"]) >= 1

    # 4. Normal Redis CSRF bootstrap: 60 allowed, 61st returns 429
    redis_csrf_settings = create_t08_test_settings()
    c_redis, _, _ = setup_t08_test_app(db, settings=redis_csrf_settings)
    for _ in range(60):
        assert c_redis.get("/api/v1/auth/csrf").status_code == 200
    assert c_redis.get("/api/v1/auth/csrf").status_code == 429

    # 5. Login IP outage fallback: 10 distinct emails admitted, 11th rejected with 429,
    # and rejected valid-credential login issues neither cookie nor token
    asyncio.run(reset_rate_limit_state())
    set_redis_client_override(None)
    db.add_user(email="valid_outage@example.com", password="Password123!")
    csrf_tok_ip = client.get("/api/v1/auth/csrf").json()["token"]
    for idx in range(10):
        r_ok = client.post(
            "/api/v1/auth/login",
            json={
                "email": f"distinct{idx}@example.com",
                "password": "Wrong!",
                "client_type": "web",
            },
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_tok_ip},
        )
        assert r_ok.status_code == 401
    r_11 = client.post(
        "/api/v1/auth/login",
        json={
            "email": "valid_outage@example.com",
            "password": "Password123!",
            "client_type": "web",
        },
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_tok_ip},
    )
    assert r_11.status_code == 429
    assert settings.session_cookie_name not in r_11.cookies
    assert "set-cookie" not in {k.lower() for k in r_11.headers}
    assert "token" not in r_11.json()
    assert len(db.sessions) == 0


def test_33_in_flight_redis_pool_not_closed_prematurely() -> None:
    """Closing/retiring Redis client waits until active in-flight eval completes."""
    from app.core.rate_limit import close_redis_client

    async def run_concurrency() -> None:
        from app.core import rate_limit as rl

        close_started, finish_close = asyncio.Event(), asyncio.Event()

        class DrainingPool(AsyncMockRedis):
            async def aclose(self) -> None:
                close_started.set()
                await finish_close.wait()

        old = DrainingPool()
        replacement = AsyncMockRedis()
        replacement_close = AsyncMock()
        with pytest.MonkeyPatch.context() as mp:
            mp.setattr(replacement, "aclose", replacement_close)
            clients = iter((old, replacement))
            mp.setattr(rl, "_build_redis_client", lambda *_: next(clients))
            rule = RateLimitRule("test", 2, 60, 1, 60)
            first = create_t08_test_settings(redis_url="redis://localhost:6379/1")
            second = create_t08_test_settings(redis_url="redis://localhost:6379/2")
            assert (await evaluate_rate_limit("old", rule, first)).allowed
            task = asyncio.create_task(evaluate_rate_limit("new", rule, second))
            try:
                async with asyncio.timeout(2):
                    await close_started.wait()
                    await close_redis_client()
                    replacement_close.assert_not_awaited()
                    finish_close.set()
                    result = await task
                    assert result.allowed and not result.is_fallback
                    assert replacement.store["new"] == 1
                    replacement_close.assert_awaited_once()
            finally:
                finish_close.set()
                await asyncio.wait_for(task, timeout=2)
                await close_redis_client()

    asyncio.run(run_concurrency())
