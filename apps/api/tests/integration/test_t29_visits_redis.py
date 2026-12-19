"""Real Redis integration tests for T-29 daily visit request rate limiting."""

from __future__ import annotations

import os
from uuid import uuid4

import pytest

from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import (
    RULE_VISIT_REQUESTS,
    close_redis_client,
    enforce_scoped_rate_limit,
    validate_disposable_redis_url,
)

pytestmark = pytest.mark.anyio


def _redis_settings_or_fail() -> Settings:
    if os.environ.get("T08_REDIS_TEST") != "1":
        pytest.skip("Set T08_REDIS_TEST=1 with a disposable Redis DB to run.")
    redis_url = validate_disposable_redis_url(os.environ.get("REDIS_URL", ""))
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://u:p@localhost:5432/db",
        redis_url=redis_url,
        rate_limit_enabled=True,
    )


async def test_t29_redis_01_daily_visit_limit_and_outage_fallback() -> None:
    settings = _redis_settings_or_fail()
    await close_redis_client()

    tenant_key = f"t29-tenant-{uuid4().hex}"
    for _ in range(10):
        await enforce_scoped_rate_limit(
            namespace="visit",
            scope="user",
            raw_identifier=tenant_key,
            rule=RULE_VISIT_REQUESTS,
            settings=settings,
        )

    with pytest.raises(AppError) as exc_info:
        await enforce_scoped_rate_limit(
            namespace="visit",
            scope="user",
            raw_identifier=tenant_key,
            rule=RULE_VISIT_REQUESTS,
            settings=settings,
        )
    assert exc_info.value.status_code == 429

    # Redis outage fallback enforces stricter 5/day limit without dropping protection.
    down_settings = Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://u:p@localhost:5432/db",
        redis_url="redis://127.0.0.1:6399/15",
        rate_limit_enabled=True,
    )
    await close_redis_client()
    fallback_tenant = f"t29-fallback-{uuid4().hex}"
    for _ in range(5):
        await enforce_scoped_rate_limit(
            namespace="visit",
            scope="user",
            raw_identifier=fallback_tenant,
            rule=RULE_VISIT_REQUESTS,
            settings=down_settings,
        )
    with pytest.raises(AppError) as down_exc:
        await enforce_scoped_rate_limit(
            namespace="visit",
            scope="user",
            raw_identifier=fallback_tenant,
            rule=RULE_VISIT_REQUESTS,
            settings=down_settings,
        )
    assert down_exc.value.status_code == 429
    await close_redis_client()
