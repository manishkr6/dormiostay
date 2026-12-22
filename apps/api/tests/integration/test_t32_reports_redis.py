"""Real Redis integration tests for the T-32 daily report limit."""

from __future__ import annotations

import asyncio
import os
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import pytest

from app.core import rate_limit
from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import (
    RULE_REPORTS,
    RateLimitRule,
    close_redis_client,
    enforce_scoped_rate_limit,
    validate_disposable_redis_url,
)

pytestmark = pytest.mark.anyio


def _settings(redis_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://u:p@localhost:5432/db",
        redis_url=redis_url,
        rate_limit_enabled=True,
    )


def _redis_settings_or_fail() -> Settings:
    if os.environ.get("T08_REDIS_TEST") != "1":
        pytest.skip("Set T08_REDIS_TEST=1 with a disposable Redis DB to run.")
    return _settings(validate_disposable_redis_url(os.environ.get("REDIS_URL", "")))


async def _attempts_until_limited(
    settings: Settings, reporter: str, rule: RateLimitRule = RULE_REPORTS
) -> tuple[int, AppError]:
    for allowed in range(50):
        try:
            await enforce_scoped_rate_limit(
                namespace="report",
                scope="user",
                raw_identifier=reporter,
                rule=rule,
                settings=settings,
            )
        except AppError as exc:
            return allowed, exc
    raise AssertionError("The report limit was never reached")


async def test_t32_redis_01_daily_report_limit_is_per_reporter() -> None:
    settings = _redis_settings_or_fail()
    await close_redis_client()
    try:
        for _ in range(2):  # a second reporter has a separate allowance
            allowed, error = await _attempts_until_limited(settings, f"t32-{uuid4().hex}")
            assert (allowed, error.status_code) == (10, 429)
            # The window is a day long and opens at the first counted report.
            assert 86_300 < int(error.headers["Retry-After"]) <= 86_400
    finally:
        await close_redis_client()


async def test_t32_redis_02_limit_resets_when_the_window_expires() -> None:
    settings = _redis_settings_or_fail()
    await close_redis_client()
    try:
        short = replace(RULE_REPORTS, name="reports-short", window_seconds=1)
        reporter = f"t32-{uuid4().hex}"
        assert (await _attempts_until_limited(settings, reporter, short))[0] == 10
        await asyncio.sleep(1.2)
        assert (await _attempts_until_limited(settings, reporter, short))[0] == 10
    finally:
        await close_redis_client()


async def test_t32_redis_03_outage_falls_back_to_five_a_day() -> None:
    _redis_settings_or_fail()
    await close_redis_client()
    try:
        allowed, error = await _attempts_until_limited(
            _settings("redis://127.0.0.1:6399/15"), f"t32-{uuid4().hex}"
        )
        assert (allowed, error.status_code) == (5, 429)

        # Staggered reports share one fixed day: all five slots return together at hour 24.
        clock = SimpleNamespace(hours=0)
        clock.time = lambda: 1_800_000_000 + clock.hours * 3600
        clock.monotonic = lambda: 5_000 + clock.hours * 3600
        key, outage = f"rl:report:user:t32-{uuid4().hex}", _settings("redis://127.0.0.1:6399/15")
        with (
            patch.object(rate_limit, "time", clock),
            patch.object(rate_limit, "_in_memory_limiter", rate_limit.InMemoryRateLimiter()),
        ):
            results = []
            for clock.hours in (0, 4, 8, 12, 16, 16, 24, 24, 24, 24, 24, 24):
                result = await rate_limit.evaluate_rate_limit(key, RULE_REPORTS, outage)
                assert result.is_fallback
                results.append(result.allowed)
        assert results == [True] * 5 + [False] + [True] * 5 + [False]
    finally:
        await close_redis_client()
