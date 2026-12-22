"""Real disposable Redis integration tests for T-27 view deduplication and rate limiting."""

from __future__ import annotations

import asyncio
import os
import time
from collections.abc import AsyncIterator
from typing import Any
from unittest.mock import patch
from uuid import UUID, uuid4

import pytest
import redis.asyncio as aioredis
from pydantic import AnyHttpUrl

from app.core.config import Settings
from app.core.rate_limit import (
    RULE_PROPERTY_VIEW_IP,
    clear_in_memory_rate_limits_sync,
    close_redis_client,
    evaluate_rate_limit,
    make_rate_limit_key,
    set_redis_client_override,
    validate_disposable_redis_url,
)
from app.services import property_view_service

pytestmark = pytest.mark.anyio


def _require_redis_url() -> str:
    if os.getenv("T08_REDIS_TEST") != "1":
        pytest.skip("T-27 real Redis integration tests require T08_REDIS_TEST=1 and REDIS_URL.")
    return validate_disposable_redis_url(os.getenv("REDIS_URL", ""))


@pytest.fixture
async def redis_target() -> AsyncIterator[tuple[str, aioredis.Redis, set[str]]]:
    url = _require_redis_url()
    owned_keys: set[str] = set()
    client = aioredis.from_url(url, decode_responses=True, socket_timeout=2)
    try:
        await asyncio.wait_for(client.ping(), timeout=2)
        yield url, client, owned_keys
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
        csrf_secret_key="t27-redis-integration-csrf-secret-key-32chars",
        rate_limit_enabled=True,
        redis_url=redis_url,
    )


async def test_t27_redis_01_view_claim_atomicity_ttl_expiry_release_and_outage(
    redis_target: tuple[str, aioredis.Redis, set[str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    url, redis, owned = redis_target
    cfg = _settings(url)
    pid = uuid4()
    now = int(time.time())
    token = property_view_service.new_visitor_token(cfg, now)
    seen = property_view_service.view_dedup_key(pid, token)
    owned.add(seen)
    assert token not in seen

    # 40 concurrent claims for one visitor session and listing: exactly one succeeds.
    async with asyncio.timeout(10):
        results = await asyncio.gather(
            *(property_view_service.claim_view(cfg, pid, token) for _ in range(40))
        )
    outcomes = [claimed for claimed, _ in results]
    assert outcomes.count(True) == 1 and outcomes.count(False) == 39
    winner = next(claim for claimed, claim in results if claimed)
    # The record holds the winner's own random claim value and lives as long as the session.
    assert await redis.get(seen) == winner
    assert 86_390 <= await redis.ttl(seen) <= 86_400

    # C3: a session issued an hour ago gets a record for exactly its remaining lifetime.
    aged = property_view_service.new_visitor_token(cfg, now - 3_600)
    aged_key = property_view_service.view_dedup_key(pid, aged)
    owned.add(aged_key)
    assert (await property_view_service.claim_view(cfg, pid, aged))[0] is True
    assert 82_790 <= await redis.ttl(aged_key) <= 82_800
    # A value issued 30 s ahead (accepted skew) keeps a record until its own issued_at + 24 h,
    # never a clamped 24 h that the still-valid identity would outlive.
    ahead = property_view_service.new_visitor_token(cfg, now + 30)
    ahead_key = property_view_service.view_dedup_key(pid, ahead)
    owned.add(ahead_key)
    assert (await property_view_service.claim_view(cfg, pid, ahead))[0] is True
    assert 86_420 <= await redis.ttl(ahead_key) <= 86_430
    # An expired session is never claimed (the caller issues a new session instead).
    expired = property_view_service.new_visitor_token(cfg, now - 86_400)
    assert (await property_view_service.claim_view(cfg, pid, expired))[0] is None
    assert not await redis.exists(property_view_service.view_dedup_key(pid, expired))
    # C3: a modified issue time, identity or tag is never a valid session: no claim, no record.
    _, issued, identity, tag = token.split(".")
    for altered in (
        f"v3.{int(issued) - 1:010d}.{identity}.{tag}",
        f"v3.{int(issued) - 3_600:010d}.{identity}.{tag}",
        f"v3.{issued}.{identity[:-1]}{'B' if identity[-1] != 'B' else 'C'}.{tag}",
        f"v3.{issued}.{identity}.{tag[:-1]}{'B' if tag[-1] != 'B' else 'C'}",
        f"v2.{issued}.{identity}",
    ):
        assert (await property_view_service.claim_view(cfg, pid, altered))[0] is None
        assert not await redis.exists(property_view_service.view_dedup_key(pid, altered))

    # Release is compare-and-delete: a stale claim value removes nothing; the owner's does.
    assert await property_view_service.release_view_claim(cfg, pid, token, "stale") is False
    assert await redis.get(seen) == winner
    assert await property_view_service.release_view_claim(cfg, pid, token, winner) is True
    assert not await redis.exists(seen)
    again, again_claim = await property_view_service.claim_view(cfg, pid, token)
    assert again is True and again_claim != winner

    # Expiry of the record is bounded by the session (here shortened to one second). The service
    # clock is pinned for this block only, so a second that passes meanwhile cannot end the
    # session early. Redis still counts the record's TTL on its own clock.
    short_token = property_view_service.new_visitor_token(cfg, now - 86_399)
    short = property_view_service.view_dedup_key(uuid4(), short_token)
    owned.add(short)
    short_pid = UUID(short.split(":")[3])
    with monkeypatch.context() as pinned:
        pinned.setattr(property_view_service, "_now", lambda: now)
        assert (await property_view_service.claim_view(cfg, short_pid, short_token))[0] is True
        assert (await property_view_service.claim_view(cfg, short_pid, short_token))[0] is False
        assert await redis.ttl(short) <= 1

    # Outage: an unreachable Redis means "cannot deduplicate" (never counted), then recovery.
    down = _settings("redis://127.0.0.1:6398/15")
    object.__setattr__(down, "rate_limit_connect_timeout_seconds", 0.5)
    outage_pid = uuid4()
    owned.add(property_view_service.view_dedup_key(outage_pid, token))
    assert (await property_view_service.claim_view(down, outage_pid, token))[0] is None
    assert await property_view_service.release_view_claim(down, outage_pid, token, "x") is False
    assert (await property_view_service.claim_view(cfg, outage_pid, token))[0] is True


async def test_t27_redis_02_view_rate_limit_threshold_retry_after_and_fallback(
    redis_target: tuple[str, aioredis.Redis, set[str]],
) -> None:
    url, redis, owned = redis_target
    cfg = _settings(url)
    client_ip = f"203.0.113.{uuid4().int % 200 + 1}-{uuid4().hex[:6]}"
    key = make_rate_limit_key("property_view", "ip", client_ip)
    owned.add(key)
    assert client_ip not in key
    results = [await evaluate_rate_limit(key, RULE_PROPERTY_VIEW_IP, cfg) for _ in range(61)]
    assert all(r.allowed and not r.is_fallback for r in results[:60])
    assert results[59].remaining == 0
    denied = results[60]
    assert (denied.allowed, denied.is_fallback, denied.limit) == (False, False, 60)
    assert 1 <= denied.retry_after <= 60
    assert 1 <= await redis.ttl(key) <= 60
    assert int(await redis.get(key) or 0) == 61

    # Redis unavailable: the stricter in-memory fallback (20/min) applies.
    clear_in_memory_rate_limits_sync()
    down = _settings("redis://127.0.0.1:6398/15")
    object.__setattr__(down, "rate_limit_connect_timeout_seconds", 0.5)
    fallback_key = make_rate_limit_key("property_view", "ip", f"{client_ip}-fallback")
    with patch("app.core.rate_limit.logger"):
        fb = [
            await evaluate_rate_limit(fallback_key, RULE_PROPERTY_VIEW_IP, down) for _ in range(21)
        ]
    assert all(r.is_fallback for r in fb)
    assert all(r.allowed for r in fb[:20]) and not fb[20].allowed
    assert fb[20].limit == 20
    clear_in_memory_rate_limits_sync()


async def test_t27_redis_03_first_contact_adoption_and_claim_ownership(
    redis_target: tuple[str, aioredis.Redis, set[str]],
) -> None:
    url, redis, owned = redis_target
    cfg = _settings(url)
    fingerprint = f"198.51.100.7|t27-agent-{uuid4().hex}"
    first = property_view_service.first_contact_key(fingerprint)
    owned.add(first)
    assert "198.51.100.7" not in first

    # C1: 20 concurrent first-contact requests from one browser all adopt one value.
    async with asyncio.timeout(10):
        resolved = await asyncio.gather(
            *(
                property_view_service.resolve_visitor_token(cfg, None, fingerprint)
                for _ in range(20)
            )
        )
    values = {r.token for r in resolved}
    assert len(values) == 1 and all(r.set_cookie for r in resolved)
    shared = values.pop()
    assert shared is not None and property_view_service.is_valid_visitor_token(cfg, shared)
    assert await redis.get(first) == shared
    assert 55 <= await redis.ttl(first) <= 60
    # A request that already carries the value keeps it and never touches the adoption key.
    assert await property_view_service.resolve_visitor_token(cfg, shared, fingerprint) == (
        property_view_service.VisitorResolution(shared, False)
    )
    # Another browser (different fingerprint) gets its own value.
    other_fp = f"203.0.113.9|t27-agent-{uuid4().hex}"
    owned.add(property_view_service.first_contact_key(other_fp))
    other = await property_view_service.resolve_visitor_token(cfg, None, other_fp)
    assert other.token not in (None, shared)
    # C3: an altered cookie is invalid, so it re-enters the shared adoption and gets the
    # browser's adopted identity back (never a conflicting value) while the window lasts.
    _, issued, identity, tag = shared.split(".")
    altered = f"v3.{int(issued) - 1:010d}.{identity}.{tag}"
    assert await property_view_service.resolve_visitor_token(cfg, altered, fingerprint) == (
        property_view_service.VisitorResolution(shared, True)
    )
    # A corrupt or forged adoption entry is never handed out, and no fallback value is issued.
    none = property_view_service.VisitorResolution(None, False)
    for stored in ("corrupt", f"v3.{issued}.{identity}.{'A' * 43}"):
        await redis.set(first, stored, ex=60)
        assert await property_view_service.resolve_visitor_token(cfg, None, fingerprint) == none
        assert await redis.get(first) == stored  # never replaced by an unshared value
    await redis.delete(first)

    # C1: the first adoption fails while later Redis operations succeed. The failed request gets
    # no identity and no cookie; the others share one value.
    class _FirstAdoptionFails:
        def __init__(self, inner: aioredis.Redis) -> None:
            self.inner = inner
            self.failures = 1

        async def eval(self, script: str, *args: Any) -> Any:
            if script == property_view_service._ADOPT_VISITOR_LUA and self.failures:
                self.failures -= 1
                raise ConnectionError("first adoption lost")
            return await self.inner.eval(script, *args)

    flaky_fp = f"198.51.100.8|t27-agent-{uuid4().hex}"
    owned.add(property_view_service.first_contact_key(flaky_fp))
    inner = aioredis.from_url(url, decode_responses=True, socket_timeout=2)
    set_redis_client_override(_FirstAdoptionFails(inner))
    try:
        async with asyncio.timeout(10):
            mixed = await asyncio.gather(
                *(
                    property_view_service.resolve_visitor_token(cfg, None, flaky_fp)
                    for _ in range(6)
                )
            )
    finally:
        set_redis_client_override(None)
        await inner.aclose()
    assert mixed.count(none) == 1
    adopted = {r.token for r in mixed if r != none}
    assert len(adopted) == 1 and all(r.set_cookie for r in mixed if r != none)
    assert await redis.get(property_view_service.first_contact_key(flaky_fp)) == adopted.pop()

    # Complete outage: no identity, no cookie. Recovery: the next first contact adopts again.
    down = _settings("redis://127.0.0.1:6398/15")
    object.__setattr__(down, "rate_limit_connect_timeout_seconds", 0.5)
    outage_fp = f"198.51.100.9|t27-agent-{uuid4().hex}"
    owned.add(property_view_service.first_contact_key(outage_fp))
    assert await property_view_service.resolve_visitor_token(down, None, outage_fp) == none
    recovered = await property_view_service.resolve_visitor_token(cfg, None, outage_fp)
    assert recovered.set_cookie and property_view_service.is_valid_visitor_token(
        cfg, recovered.token
    )

    # C2: a release can never remove a later request's valid claim.
    pid = uuid4()
    seen = property_view_service.view_dedup_key(pid, shared)
    owned.add(seen)
    first_claimed, first_claim = await property_view_service.claim_view(cfg, pid, shared)
    assert first_claimed is True
    await redis.delete(seen)  # the first claim lapses (for example its TTL passed)
    second_claimed, second_claim = await property_view_service.claim_view(cfg, pid, shared)
    assert second_claimed is True
    assert await property_view_service.release_view_claim(cfg, pid, shared, first_claim) is False
    assert await redis.get(seen) == second_claim


async def test_t27_redis_04_native_nonce_adoption_isolation_and_bounds(
    redis_target: tuple[str, aioredis.Redis, set[str]],
) -> None:
    """T-27M: native first contact is keyed by the app nonce, bounded and never shared."""
    url, redis, owned = redis_target
    cfg = _settings(url)
    none = property_view_service.VisitorResolution(None, False)
    nonce_a, nonce_b = str(uuid4()), str(uuid4())
    key_a = property_view_service.first_contact_key(f"native-nonce:v1|{nonce_a}")
    key_b = property_view_service.first_contact_key(f"native-nonce:v1|{nonce_b}")
    owned.update({key_a, key_b})

    # Concurrent first contacts from one app process adopt one stored, signed identity.
    async with asyncio.timeout(10):
        burst = await asyncio.gather(
            *(
                property_view_service.resolve_native_visitor_token(cfg, None, nonce_a)
                for _ in range(8)
            )
        )
    tokens = {r.token for r in burst}
    assert len(tokens) == 1 and all(r.set_cookie for r in burst)
    token_a = tokens.pop()
    assert token_a is not None and property_view_service.is_valid_visitor_token(cfg, token_a)
    assert await redis.get(key_a) == token_a
    ttl = await redis.ttl(key_a)
    assert 0 < ttl <= property_view_service.PROPERTY_VIEW_FIRST_CONTACT_SECONDS
    # The key holds only a digest of the nonce material.
    assert nonce_a not in key_a and key_a.startswith("pv:v2:first:")

    # Another nonce is another visitor; the native and Web key spaces never collide.
    other = await property_view_service.resolve_native_visitor_token(cfg, None, nonce_b)
    assert other.token not in {None, token_a}
    assert key_a != property_view_service.first_contact_key(nonce_a)

    # A valid presented identity is kept without any Redis write.
    keys_before = set(await redis.keys("pv:v2:first:*"))
    kept = await property_view_service.resolve_native_visitor_token(cfg, token_a, str(uuid4()))
    assert kept == property_view_service.VisitorResolution(token_a, False)
    assert set(await redis.keys("pv:v2:first:*")) == keys_before

    # Malformed nonces never reach Redis.
    for bad in ("", nonce_a.upper(), nonce_a + "0", nonce_a.replace("-", ""), "x" * 36, None):
        assert await property_view_service.resolve_native_visitor_token(cfg, None, bad) == none
    assert set(await redis.keys("pv:v2:first:*")) == keys_before

    # A corrupt stored adoption value yields no identity and is never replaced by an unshared one.
    nonce_c = str(uuid4())
    key_c = property_view_service.first_contact_key(f"native-nonce:v1|{nonce_c}")
    owned.add(key_c)
    await redis.set(key_c, "corrupt", ex=60)
    assert await property_view_service.resolve_native_visitor_token(cfg, None, nonce_c) == none
    assert await redis.get(key_c) == "corrupt"

    # The adoption record expires: after the window the same nonce gets a new identity. (The app
    # never reuses an uncertain nonce past the window; it skips the uncertain listings instead.)
    nonce_d = str(uuid4())
    key_d = property_view_service.first_contact_key(f"native-nonce:v1|{nonce_d}")
    owned.add(key_d)
    first_d = await property_view_service.resolve_native_visitor_token(cfg, None, nonce_d)
    await redis.expire(key_d, 1)
    await asyncio.sleep(1.5)
    assert not await redis.exists(key_d)
    second_d = await property_view_service.resolve_native_visitor_token(cfg, None, nonce_d)
    assert second_d.token not in {None, first_d.token}

    # Outage: no identity; recovery adopts again.
    down = _settings("redis://127.0.0.1:6398/15")
    object.__setattr__(down, "rate_limit_connect_timeout_seconds", 0.5)
    nonce_e = str(uuid4())
    owned.add(property_view_service.first_contact_key(f"native-nonce:v1|{nonce_e}"))
    assert await property_view_service.resolve_native_visitor_token(down, None, nonce_e) == none
    await close_redis_client()
    recovered = await property_view_service.resolve_native_visitor_token(cfg, None, nonce_e)
    assert recovered.set_cookie and recovered.token is not None

    # A native identity claims and deduplicates exactly like a Web one (shared claim script).
    pid = uuid4()
    seen = property_view_service.view_dedup_key(pid, token_a)
    owned.add(seen)
    assert (await property_view_service.claim_view(cfg, pid, token_a))[0] is True
    assert (await property_view_service.claim_view(cfg, pid, token_a))[0] is False
    assert 0 < await redis.ttl(seen) <= property_view_service.PROPERTY_VIEW_SESSION_SECONDS + 60
