"""Mandatory real Redis integration tests for T-08 rate limiting."""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
import redis.asyncio as aioredis
from fastapi import Response
from pydantic import AnyHttpUrl

from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import (
    RULE_ADMIN_LOGIN_EMAIL,
    RULE_ADMIN_LOGIN_IP,
    RULE_ADMIN_MFA_CHALLENGE,
    RULE_ADMIN_MFA_IP,
    RateLimitRule,
    check_property_image_sign_rate_limit,
    close_redis_client,
    evaluate_rate_limit,
    make_rate_limit_key,
    set_redis_client_override,
    validate_disposable_redis_url,
)

if os.getenv("T08_REDIS_TEST") != "1":
    pytestmark = pytest.mark.skip(
        reason="T-08 real Redis integration tests require T08_REDIS_TEST=1 and REDIS_URL."
    )


def _require_redis_url() -> str:
    return validate_disposable_redis_url(os.getenv("REDIS_URL", ""))


def _redis_settings(redis_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://test:test@localhost:5432/dormiostay",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
        auth_endpoints_enabled=False,
        rate_limit_enabled=True,
        redis_url=redis_url,
        rate_limit_connect_timeout_seconds=0.5,
    )


@pytest.fixture
async def real_redis_url() -> AsyncIterator[str]:
    url = _require_redis_url()
    set_redis_client_override(None)
    await close_redis_client()
    yield url
    set_redis_client_override(None)
    await close_redis_client()


async def _cleanup_key(redis_url: str, key: str) -> None:
    client = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=1.0)
    try:
        await asyncio.wait_for(client.delete(key), timeout=1.0)
    finally:
        await asyncio.wait_for(client.aclose(), timeout=1.0)


@pytest.mark.anyio
async def test_redis_01_atomic_thresholds_and_retry_after(real_redis_url: str) -> None:
    """Real Redis enforces exact threshold, decrements remaining, and rounds PTTL up."""
    settings = _redis_settings(real_redis_url)
    rule = RateLimitRule(
        name="t08_int_threshold",
        max_requests=3,
        window_seconds=30,
        fallback_max_requests=1,
        fallback_window_seconds=30,
    )
    raw_email = f"Tenant.{uuid4().hex}@Example.COM"
    key = make_rate_limit_key("t08_int", "email", raw_email)
    ceil_key = make_rate_limit_key("t08_ceil", "email", f"ceil-{uuid4().hex}@example.com")

    observer = aioredis.from_url(real_redis_url, decode_responses=True, socket_timeout=1.0)
    try:
        r1 = await evaluate_rate_limit(key, rule, settings)
        r2 = await evaluate_rate_limit(key, rule, settings)
        r3 = await evaluate_rate_limit(key, rule, settings)
        r4 = await evaluate_rate_limit(key, rule, settings)

        assert (r1.allowed, r1.remaining, r1.is_fallback) == (True, 2, False)
        assert (r2.allowed, r2.remaining, r2.is_fallback) == (True, 1, False)
        assert (r3.allowed, r3.remaining, r3.is_fallback) == (True, 0, False)
        assert (r4.allowed, r4.remaining, r4.is_fallback) == (False, 0, False)
        assert 1 <= r4.retry_after <= 30

        stored_val = await asyncio.wait_for(observer.get(key), timeout=1.0)
        ttl = await asyncio.wait_for(observer.ttl(key), timeout=1.0)
        assert stored_val == "4"
        assert 1 <= ttl <= 30
        assert "@" not in key
        assert raw_email.lower() not in key

        for admin_rule, limit, degraded in (
            (RULE_ADMIN_LOGIN_EMAIL, 3, 2),
            (RULE_ADMIN_LOGIN_IP, 10, 5),
            (RULE_ADMIN_MFA_CHALLENGE, 5, 3),
            (RULE_ADMIN_MFA_IP, 15, 5),
        ):
            assert admin_rule.fallback_max_requests == degraded
            assert admin_rule.window_seconds == admin_rule.fallback_window_seconds == 900
            admin_key = make_rate_limit_key(admin_rule.name, "test", uuid4().hex)
            try:
                for _ in range(limit):
                    accepted = await evaluate_rate_limit(admin_key, admin_rule, settings)
                    assert accepted.allowed and not accepted.is_fallback
                denied = await evaluate_rate_limit(admin_key, admin_rule, settings)
                assert not denied.allowed and not denied.is_fallback
                assert 1 <= denied.retry_after <= 900
            finally:
                await _cleanup_key(real_redis_url, admin_key)

        owner, other = uuid4(), uuid4()
        keys = [
            make_rate_limit_key("property_image_sign", "user", str(uid)) for uid in (owner, other)
        ]
        try:
            for _ in range(60):
                await check_property_image_sign_rate_limit(
                    Response(), user_id=owner, settings=settings
                )
            with pytest.raises(AppError) as denied_photo:
                await check_property_image_sign_rate_limit(
                    Response(), user_id=owner, settings=settings
                )
            assert denied_photo.value.status_code == 429
            await check_property_image_sign_rate_limit(Response(), user_id=other, settings=settings)
            assert await observer.mget(keys) == ["61", "1"]
            assert 0 < await observer.ttl(keys[0]) <= 60
        finally:
            for photo_key in keys:
                await _cleanup_key(real_redis_url, photo_key)

        # Sub-second PTTL ceiling check: 1400ms remaining must return Retry-After=2 (not 1)
        await asyncio.wait_for(observer.set(ceil_key, "3", px=1450), timeout=1.0)
        r_ceil = await evaluate_rate_limit(ceil_key, rule, settings)
        assert r_ceil.allowed is False
        assert r_ceil.retry_after == 2
    finally:
        await asyncio.wait_for(observer.aclose(), timeout=1.0)
        await _cleanup_key(real_redis_url, key)
        await _cleanup_key(real_redis_url, ceil_key)


@pytest.mark.anyio
async def test_redis_02_ttl_preserved_and_window_expiry(real_redis_url: str) -> None:
    """Later hits preserve original expiry deadline; key expires and resets after window."""
    settings = _redis_settings(real_redis_url)
    rule = RateLimitRule(
        name="t08_int_ttl",
        max_requests=2,
        window_seconds=3,
        fallback_max_requests=1,
        fallback_window_seconds=3,
    )
    key = make_rate_limit_key("t08_ttl", "ip", f"ttl-{uuid4().hex}")
    observer = aioredis.from_url(real_redis_url, decode_responses=True, socket_timeout=1.0)

    try:
        assert (await evaluate_rate_limit(key, rule, settings)).allowed is True
        await asyncio.sleep(1.1)
        ttl_before_second = await asyncio.wait_for(observer.ttl(key), timeout=1.0)
        assert 1 <= ttl_before_second <= 2

        assert (await evaluate_rate_limit(key, rule, settings)).allowed is True
        ttl_after_second = await asyncio.wait_for(observer.ttl(key), timeout=1.0)
        assert ttl_after_second <= ttl_before_second

        blocked = await evaluate_rate_limit(key, rule, settings)
        assert blocked.allowed is False
        assert blocked.is_fallback is False
        assert 1 <= blocked.retry_after <= 2

        await asyncio.sleep(2.2)

        after_expiry = await evaluate_rate_limit(key, rule, settings)
        assert after_expiry.allowed is True
        assert after_expiry.remaining == 1
        assert after_expiry.is_fallback is False
    finally:
        await asyncio.wait_for(observer.aclose(), timeout=1.0)
        await _cleanup_key(real_redis_url, key)


@pytest.mark.anyio
async def test_redis_03_concurrent_atomic_increments(real_redis_url: str) -> None:
    """Concurrent requests against real Redis perform exact atomic increments without races."""
    settings = _redis_settings(real_redis_url)
    rule = RateLimitRule(
        name="t08_int_concurrent",
        max_requests=5,
        window_seconds=30,
        fallback_max_requests=2,
        fallback_window_seconds=30,
    )
    key = make_rate_limit_key("t08_conc", "ip", uuid4().hex)

    try:
        results = await asyncio.gather(
            *(evaluate_rate_limit(key, rule, settings) for _ in range(12))
        )
        allowed = sum(1 for r in results if r.allowed)
        denied = sum(1 for r in results if not r.allowed)

        assert all(not r.is_fallback for r in results)
        assert allowed == 5
        assert denied == 7

        observer = aioredis.from_url(real_redis_url, decode_responses=True, socket_timeout=1.0)
        try:
            stored_val = await asyncio.wait_for(observer.get(key), timeout=1.0)
            assert stored_val == "12"
        finally:
            await asyncio.wait_for(observer.aclose(), timeout=1.0)
    finally:
        await _cleanup_key(real_redis_url, key)


@asynccontextmanager
async def _tcp_relay(listen_port: int, target_host: str, target_port: int) -> AsyncIterator[int]:
    tasks: set[asyncio.Task[None]] = set()
    writers: set[asyncio.StreamWriter] = set()

    async def pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            while data := await reader.read(4096):
                writer.write(data)
                await writer.drain()
        finally:
            writer.close()

    async def forward(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        upstream = None
        try:
            upstream_reader, upstream = await asyncio.wait_for(
                asyncio.open_connection(target_host, target_port), timeout=2
            )
            writers.add(upstream)
            async with asyncio.TaskGroup() as group:
                group.create_task(pipe(reader, upstream))
                group.create_task(pipe(upstream_reader, writer))
        finally:
            for stream in (writer, upstream):
                if stream is not None:
                    stream.close()
                    writers.discard(stream)

    def connected(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        writers.add(writer)
        tasks.add(asyncio.create_task(forward(reader, writer)))

    server = await asyncio.start_server(connected, "127.0.0.1", listen_port, reuse_address=True)
    try:
        yield int(server.sockets[0].getsockname()[1])
    finally:
        server.close()
        for writer in writers:
            writer.close()
        for task in tasks:
            task.cancel()
        async with asyncio.timeout(3):
            await asyncio.gather(*tasks, return_exceptions=True)
            await server.wait_closed()


@pytest.mark.anyio
async def test_redis_04_unavailability_fallback_and_same_endpoint_recovery(
    real_redis_url: str,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Real TCP transport outage on the same endpoint triggers fallback and recovers."""
    caplog.set_level(logging.WARNING)
    parsed = urlsplit(real_redis_url)
    target_host = parsed.hostname or "localhost"
    target_port = parsed.port or 6379

    rule = RateLimitRule(
        name="t08_int_fallback",
        max_requests=5,
        window_seconds=30,
        fallback_max_requests=2,
        fallback_window_seconds=30,
    )
    key = make_rate_limit_key("t08_fb", "email", f"fb-{uuid4().hex}@example.com")

    try:
        async with _tcp_relay(0, target_host, target_port) as relay_port:
            settings = _redis_settings(f"redis://127.0.0.1:{relay_port}/15")
            initial = await evaluate_rate_limit(key, rule, settings)
            assert (initial.allowed, initial.is_fallback, initial.remaining) == (True, False, 4)

        # The same client now sees a real connection failure on its configured port.
        r1 = await evaluate_rate_limit(key, rule, settings)
        r2 = await evaluate_rate_limit(key, rule, settings)
        r3 = await evaluate_rate_limit(key, rule, settings)
        assert (r1.allowed, r1.is_fallback, r1.limit) == (True, True, 2)
        assert (r2.allowed, r2.is_fallback, r2.limit) == (True, True, 2)
        assert (r3.allowed, r3.is_fallback, r3.limit) == (False, True, 2)
        assert "Redis rate limiter unavailable" in caplog.text

        async with _tcp_relay(relay_port, target_host, target_port):
            recovered = await evaluate_rate_limit(key, rule, settings)
            assert (recovered.allowed, recovered.is_fallback, recovered.remaining) == (
                True,
                False,
                3,
            )
    finally:
        await asyncio.wait_for(close_redis_client(), timeout=2)
        await _cleanup_key(real_redis_url, key)
