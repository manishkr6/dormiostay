"""Real Redis tests for the T-46 limits, through the real routes."""

from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from dataclasses import replace
from uuid import uuid4

import pytest

from app.core.errors import AppError
from app.core.rate_limit import (
    _build_redis_client,
    close_redis_client,
    enforce_scoped_rate_limit,
    validate_disposable_redis_url,
)
from tests.unit.test_t46_rate_limits import LIMITS, LimitApp, assert_exact_and_isolated

pytestmark = pytest.mark.anyio


@pytest.fixture
async def redis_url() -> AsyncIterator[str]:
    if os.environ.get("T08_REDIS_TEST") != "1":
        pytest.skip("Set T08_REDIS_TEST=1 with a disposable Redis DB to run.")
    url = validate_disposable_redis_url(os.environ.get("REDIS_URL", ""))
    await close_redis_client()
    client = _build_redis_client(url, 2.0)
    try:
        await client.flushdb()  # the validator allows only the disposable local database 15
        yield url
        await client.flushdb()
    finally:
        await client.aclose()
        await close_redis_client()


async def test_t46_redis_01_each_limit_is_exact_and_isolated(redis_url: str) -> None:
    for route, (_, normal, _, window) in LIMITS.items():
        await assert_exact_and_isolated(LimitApp(redis_url), route, normal, window)
    client = _build_redis_client(redis_url, 2.0)
    try:
        keys = sorted([key async for key in client.scan_iter("rl:*")])
    finally:
        await client.aclose()
    # Two clients or Owners for each route were counted in Redis, without a readable address.
    assert len(keys) == 2 * len(LIMITS), keys
    assert not [key for key in keys if "198.51.100" in key]


async def test_t46_redis_02_limits_reset_when_the_window_expires(redis_url: str) -> None:
    settings = LimitApp(redis_url).settings

    async def allowed(rule_name: str, identifier: str) -> int:
        rule = replace(LIMITS[rule_name][0], window_seconds=2)
        for count in range(400):
            try:
                result = await enforce_scoped_rate_limit(
                    namespace=f"t46-{rule_name}",
                    scope="test",
                    raw_identifier=identifier,
                    rule=rule,
                    settings=settings,
                )
            except AppError as exc:
                assert exc.status_code == 429 and exc.headers["Retry-After"] in {"1", "2"}
                return count
            assert not result.is_fallback
        raise AssertionError("The limit was never reached")

    for route, (_, normal, _, _) in LIMITS.items():
        identifier = uuid4().hex
        assert await allowed(route, identifier) == normal
        await asyncio.sleep(2.1)
        assert await allowed(route, identifier) == normal


async def test_t46_redis_03_outage_uses_the_stricter_limits(redis_url: str) -> None:
    unreachable = "redis://127.0.0.1:6399/15"
    for route, (_, _, fallback, window) in LIMITS.items():
        await assert_exact_and_isolated(LimitApp(unreachable), route, fallback, window)
