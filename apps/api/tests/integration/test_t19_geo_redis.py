"""Real disposable Redis integration tests for T-19 Geoapify caching and rate limiting."""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import AsyncIterator
from uuid import uuid4

import httpx
import pytest
import redis.asyncio as aioredis
from fastapi import Response
from pydantic import AnyHttpUrl

from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import (
    RULE_GEO_AUTOCOMPLETE_USER,
    check_geo_autocomplete_rate_limit,
    close_redis_client,
    make_rate_limit_key,
    validate_disposable_redis_url,
)
from app.services import geo_service

pytestmark = pytest.mark.anyio


def _require_redis_url() -> str:
    if os.getenv("T08_REDIS_TEST") != "1":
        pytest.skip("T-19 real Redis integration tests require T08_REDIS_TEST=1 and REDIS_URL.")
    return validate_disposable_redis_url(os.getenv("REDIS_URL", ""))


@pytest.fixture
async def redis_target() -> AsyncIterator[tuple[str, set[str]]]:
    url = _require_redis_url()
    owned_keys: set[str] = set()
    client = aioredis.from_url(url, decode_responses=True, socket_timeout=1)
    try:
        await asyncio.wait_for(client.ping(), timeout=2)
        yield url, owned_keys
    finally:
        try:
            if owned_keys:
                await asyncio.wait_for(client.delete(*owned_keys), timeout=2)
        finally:
            await client.aclose()
            await close_redis_client()


def _settings(redis_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
        auth_endpoints_enabled=True,
        csrf_secret_key="t19-redis-integration-csrf-secret-key-32chars",
        rate_limit_enabled=True,
        redis_url=redis_url,
        geoapify_api_key="fake-redis-test-geoapify-key",
    )


async def test_t19_redis_01_geo_cache_ttl_and_rate_limit(
    redis_target: tuple[str, set[str]],
) -> None:
    real_redis_url, owned_keys = redis_target
    cfg = _settings(real_redis_url)
    run_id = uuid4()
    query = f"Tadong Gangtok {run_id.hex}"
    lat = 27 + (run_id.int % 10**12) / 10**12
    lon = 88 + (run_id.int // 10**12 % 10**12) / 10**12
    cache_keys = {
        geo_service._build_cache_key(
            operation,
            query.lower(),
            cfg.geoapify_country_filter,
            cfg.geoapify_proximity_bias,
            cfg.geoapify_lang,
            limit,
        )
        for operation, limit in (("autocomplete", 5), ("forward", 1))
    }
    cache_keys.add(geo_service._build_cache_key("reverse", lat, lon, cfg.geoapify_lang, 1))
    owned_keys.update(cache_keys)
    provider_calls = 0

    def _handler(request: httpx.Request) -> httpx.Response:
        nonlocal provider_calls
        provider_calls += 1
        return httpx.Response(
            200,
            json={
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [88.602, 27.318]},
                        "properties": {
                            "formatted": "Tadong, Gangtok, Sikkim 737102, India",
                            "address_line1": "Tadong",
                            "suburb": "Tadong",
                            "city": "Gangtok",
                            "place_id": "place-redis-1",
                            "country_code": "in",
                        },
                    }
                ],
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(_handler)) as http_client:
        first = await geo_service.autocomplete(query, settings=cfg, http_client=http_client)
        assert first.cached is False
        assert provider_calls == 1

        second = await geo_service.autocomplete(
            f"  tadong   gangtok  {run_id.hex} ", settings=cfg, http_client=http_client
        )
        assert second.cached is True
        assert second.suggestions == first.suggestions
        assert provider_calls == 1

        fwd = await geo_service.forward_geocode(query, settings=cfg, http_client=http_client)
        assert fwd is not None
        assert provider_calls == 2

        rev = await geo_service.reverse_geocode(lat, lon, settings=cfg, http_client=http_client)
        assert rev is not None
        assert provider_calls == 3

    redis_check = aioredis.from_url(real_redis_url, encoding="utf-8", decode_responses=True)
    try:
        assert len(cache_keys) == 3
        for expected in cache_keys:
            keys = await redis_check.keys(expected)
            assert len(keys) == 1
            raw_key = keys[0]
            assert isinstance(raw_key, (bytes, str))
            key = raw_key.decode("utf-8") if isinstance(raw_key, bytes) else raw_key
            assert key == expected
            value = await redis_check.get(key)
            assert value is not None and run_id.hex not in value
            assert "fake-redis-test-geoapify-key" not in value
            assert json.loads(value) == [first.suggestions[0].model_dump()]
            assert "tadong" not in key.lower()
            assert "fake-redis-test-geoapify-key" not in key
            ttl = await redis_check.ttl(key)
            assert 86385 <= ttl <= 86400
    finally:
        await redis_check.aclose()

    user_id = uuid4()
    other_user = uuid4()
    owned_keys.update(
        make_rate_limit_key("geo_autocomplete", "user", str(uid)) for uid in (user_id, other_user)
    )
    for _ in range(RULE_GEO_AUTOCOMPLETE_USER.max_requests):
        resp = Response()
        await check_geo_autocomplete_rate_limit(resp, user_id=user_id, settings=cfg)

    with pytest.raises(AppError) as exc_info:
        await check_geo_autocomplete_rate_limit(Response(), user_id=user_id, settings=cfg)
    assert exc_info.value.code == "RATE_LIMIT_EXCEEDED"
    assert exc_info.value.status_code == 429
    await check_geo_autocomplete_rate_limit(Response(), user_id=other_user, settings=cfg)
    async with aioredis.from_url(real_redis_url, decode_responses=True, socket_timeout=1) as check:
        key = make_rate_limit_key("geo_autocomplete", "user", str(user_id))
        assert await check.get(key) == "61"
        assert 0 < await check.ttl(key) <= 60
        assert (
            await check.get(make_rate_limit_key("geo_autocomplete", "user", str(other_user))) == "1"
        )
