"""Rate limiting, trusted proxy IP resolution, and abuse prevention (T-08).

Provides Redis-backed, concurrency-safe atomic rate limiting with bounded in-memory
stricter fallback, privacy-preserving key hashing, canonical trusted-proxy IP
derivation, and UTC-dated AI daily quotas.
"""

from __future__ import annotations

import asyncio
import hashlib
import ipaddress
import logging
import math
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

import redis.asyncio as aioredis
from fastapi import Depends, Request, Response, status
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import RedisError
from redis.exceptions import TimeoutError as RedisTimeoutError
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.schemas.auth import (
    AdminLoginRequest,
    ForgotPasswordRequest,
    LoginRequest,
    ResendVerificationRequest,
)

logger = logging.getLogger(__name__)

DEFAULT_MAX_IN_MEMORY_KEYS = 10_000

# Atomic Redis Lua script for fixed-window rate limiting with millisecond TTL precision.
# Eliminates race conditions between separate GET, INCR, and PEXPIRE commands.
# Returns {allowed (1 or 0), remaining (integer), retry_after (integer seconds, ceiling)}.
ATOMIC_RATE_LIMIT_LUA = """
local key = KEYS[1]
local window_ms = tonumber(ARGV[1]) * 1000
local limit = tonumber(ARGV[2])

local current = redis.call('INCR', key)
if current == 1 then
    redis.call('PEXPIRE', key, window_ms)
end

local pttl = redis.call('PTTL', key)
if pttl < 0 then
    redis.call('PEXPIRE', key, window_ms)
    pttl = window_ms
end

local retry_after = math.max(1, math.ceil(pttl / 1000))
if current <= limit then
    return {1, limit - current, retry_after}
else
    return {0, 0, retry_after}
end
"""


@dataclass(frozen=True)
class RateLimitRule:
    """Specification of rate limit thresholds and fallback limits."""

    name: str
    max_requests: int
    window_seconds: int
    fallback_max_requests: int
    fallback_window_seconds: int
    # The in-memory fallback slides by default. When set, it opens a fixed window at the first
    # counted request and resets as a whole, as the Redis script does.
    fallback_fixed_window: bool = False


@dataclass(frozen=True)
class RateLimitResult:
    """Result of a rate limit evaluation."""

    allowed: bool
    remaining: int
    retry_after: int
    is_fallback: bool
    limit: int


# =============================================================================
# Authoritative Limits from Feature Ticket List (T-08) & Security Document (2.6)
# =============================================================================

# Login: 5 attempts per 15 min per email; 20 attempts per 15 min per IP.
# Stricter fallback: 3 per 15 min per email; 10 per 15 min per IP.
RULE_LOGIN_EMAIL = RateLimitRule(
    name="login_email",
    max_requests=5,
    window_seconds=15 * 60,
    fallback_max_requests=3,
    fallback_window_seconds=15 * 60,
)

RULE_LOGIN_IP = RateLimitRule(
    name="login_ip",
    max_requests=20,
    window_seconds=15 * 60,
    fallback_max_requests=10,
    fallback_window_seconds=15 * 60,
)

# Admin login (T-13): stricter than general login — 3 per 15 min per email; 10 per 15 min per IP.
RULE_ADMIN_LOGIN_EMAIL = RateLimitRule(
    name="admin_login_email",
    max_requests=3,
    window_seconds=15 * 60,
    fallback_max_requests=2,
    fallback_window_seconds=15 * 60,
)

RULE_ADMIN_LOGIN_IP = RateLimitRule(
    name="admin_login_ip",
    max_requests=10,
    window_seconds=15 * 60,
    fallback_max_requests=5,
    fallback_window_seconds=15 * 60,
)

# Admin MFA verification (T-13): 5 attempts per 15 min per challenge/session; 15 per 15 min per IP.
RULE_ADMIN_MFA_CHALLENGE = RateLimitRule(
    name="admin_mfa_challenge",
    max_requests=5,
    window_seconds=15 * 60,
    fallback_max_requests=3,
    fallback_window_seconds=15 * 60,
)

RULE_ADMIN_MFA_IP = RateLimitRule(
    name="admin_mfa_ip",
    max_requests=15,
    window_seconds=15 * 60,
    fallback_max_requests=5,
    fallback_window_seconds=15 * 60,
)

# Signup: 5 attempts per hour per IP.
# Stricter fallback: 2 per hour per IP.
RULE_SIGNUP_IP = RateLimitRule(
    name="signup_ip",
    max_requests=5,
    window_seconds=60 * 60,
    fallback_max_requests=2,
    fallback_window_seconds=60 * 60,
)

# Anonymous CSRF bootstrap (GET /api/v1/auth/csrf): 60 per minute per IP.
# Stricter fallback: 20 per minute per IP.
RULE_CSRF_IP = RateLimitRule(
    name="csrf_ip",
    max_requests=60,
    window_seconds=60,
    fallback_max_requests=20,
    fallback_window_seconds=60,
)

# Password reset: 3 per hour per email (prepared for T-11).
RULE_PASSWORD_RESET_EMAIL = RateLimitRule(
    name="password_reset_email",
    max_requests=3,
    window_seconds=60 * 60,
    fallback_max_requests=2,
    fallback_window_seconds=60 * 60,
)

# Resend verification: 3 per hour per email (T-10).
RULE_RESEND_VERIFICATION_EMAIL = RateLimitRule(
    name="resend_verification_email",
    max_requests=3,
    window_seconds=60 * 60,
    fallback_max_requests=2,
    fallback_window_seconds=60 * 60,
)

# Visit requests: 10 per day per tenant (prepared for future ticket).
RULE_VISIT_REQUESTS = RateLimitRule(
    name="visit_requests",
    max_requests=10,
    window_seconds=24 * 60 * 60,
    fallback_max_requests=5,
    fallback_window_seconds=24 * 60 * 60,
)

# Reports (T-32): 10 per day per reporter. The fixed 24-hour window opens at the reporter's first
# counted report. Stricter fallback: 5 per fixed 24 hours while Redis is unavailable. The fallback
# is local to this process and does not know how many reports Redis has already counted.
RULE_REPORTS = RateLimitRule(
    name="reports",
    max_requests=10,
    window_seconds=24 * 60 * 60,
    fallback_max_requests=5,
    fallback_window_seconds=24 * 60 * 60,
    fallback_fixed_window=True,
)

# Property reviews & owner replies: 20 writes per day per user.
RULE_REVIEW_WRITES = RateLimitRule(
    name="review_writes",
    max_requests=20,
    window_seconds=24 * 60 * 60,
    fallback_max_requests=10,
    fallback_window_seconds=24 * 60 * 60,
    fallback_fixed_window=True,
)

# AI search daily quotas: 20/day per signed-in user, 5/day per guest (UTC midnight rollover).
RULE_AI_SEARCH_USER = RateLimitRule(
    name="ai_search_user",
    max_requests=20,
    window_seconds=24 * 60 * 60,
    fallback_max_requests=10,
    fallback_window_seconds=24 * 60 * 60,
)

RULE_AI_SEARCH_GUEST = RateLimitRule(
    name="ai_search_guest",
    max_requests=5,
    window_seconds=24 * 60 * 60,
    fallback_max_requests=2,
    fallback_window_seconds=24 * 60 * 60,
)

# Geoapify autocomplete (T-19): 60 per minute per authenticated user; stricter fallback 20/min.
RULE_GEO_AUTOCOMPLETE_USER = RateLimitRule(
    name="geo_autocomplete_user",
    max_requests=60,
    window_seconds=60,
    fallback_max_requests=20,
    fallback_window_seconds=60,
)

# Reverse geocoding, one call per press of "Use current location": 20 per minute per user.
RULE_GEO_REVERSE_USER = RateLimitRule(
    name="geo_reverse_user",
    max_requests=20,
    window_seconds=60,
    fallback_max_requests=10,
    fallback_window_seconds=60,
)

# Property image upload signing (T-20): 60 per minute per authenticated Owner; fallback 20/min.
RULE_PROPERTY_IMAGE_SIGN_USER = RateLimitRule(
    name="property_image_sign_user",
    max_requests=60,
    window_seconds=60,
    fallback_max_requests=20,
    fallback_window_seconds=60,
)


# Public property view counting (T-27): 60 per minute per client IP; fallback 20/min.
RULE_PROPERTY_VIEW_IP = RateLimitRule(
    name="property_view_ip",
    max_requests=60,
    window_seconds=60,
    fallback_max_requests=20,
    fallback_window_seconds=60,
)

# Public property search (T-46): 300 per minute per client IP; stricter fallback 120/min.
RULE_PUBLIC_SEARCH_IP = RateLimitRule(
    name="public_search_ip",
    max_requests=300,
    window_seconds=60,
    fallback_max_requests=120,
    fallback_window_seconds=60,
)

# Owner document upload signing (T-46): 30 per hour per Owner account; stricter fallback 10/hour.
RULE_DOCUMENT_PRESIGN_USER = RateLimitRule(
    name="document_presign_user",
    max_requests=30,
    window_seconds=60 * 60,
    fallback_max_requests=10,
    fallback_window_seconds=60 * 60,
)

# Email verification by token (T-46): 30 per 15 minutes per client IP; stricter fallback 10/15 min.
RULE_VERIFY_EMAIL_IP = RateLimitRule(
    name="verify_email_ip",
    max_requests=30,
    window_seconds=15 * 60,
    fallback_max_requests=10,
    fallback_window_seconds=15 * 60,
)

# Password reset by token (T-46): 20 per 15 minutes per client IP; stricter fallback 10/15 min.
RULE_RESET_PASSWORD_IP = RateLimitRule(
    name="reset_password_ip",
    max_requests=20,
    window_seconds=15 * 60,
    fallback_max_requests=10,
    fallback_window_seconds=15 * 60,
)


# =============================================================================
# Trusted Proxy and Client IP Extraction
# =============================================================================


def _canonicalize_ip(raw_ip: str) -> str | None:
    """Parse and canonicalize an IPv4/IPv6 address, unwrapping IPv4-mapped IPv6."""
    cleaned = raw_ip.strip()
    if not cleaned:
        return None
    try:
        addr = ipaddress.ip_address(cleaned)
    except ValueError:
        return None
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    return addr.compressed


def is_ip_in_trusted_proxies(ip_str: str, trusted_proxies: list[str]) -> bool:
    """Check if an IP/peer string matches the configured trusted proxies (never wildcards)."""
    clean_ip = ip_str.strip().lower()
    canonical = _canonicalize_ip(clean_ip)
    for entry in trusted_proxies:
        entry_clean = entry.strip().lower()
        if not entry_clean or entry_clean in {"*", "0.0.0.0/0", "::/0"}:
            continue
        if clean_ip == entry_clean or (canonical is not None and canonical == entry_clean):
            return True
        if canonical is None:
            continue
        try:
            target_ip = ipaddress.ip_address(canonical)
            if "/" in entry_clean:
                network = ipaddress.ip_network(entry_clean, strict=False)
                if network.prefixlen == 0:
                    continue
                if target_ip in network:
                    return True
            else:
                entry_canon = _canonicalize_ip(entry_clean)
                if entry_canon is not None and target_ip == ipaddress.ip_address(entry_canon):
                    return True
        except ValueError:
            continue
    return False


def _resolve_client_ip_from_headers(
    peer_host: str | None,
    xff_values: list[str],
    trusted_proxies: list[str],
) -> str:
    """Resolve canonical client IP conservatively without trusting X-Real-IP."""
    if not peer_host or not peer_host.strip():
        return "unknown"

    canonical_peer = _canonicalize_ip(peer_host) or peer_host.strip()

    if not is_ip_in_trusted_proxies(canonical_peer, trusted_proxies):
        return canonical_peer

    # Reject ambiguous duplicate or missing X-Forwarded-For headers
    if len(xff_values) != 1:
        return canonical_peer

    raw_hops = [part.strip() for part in xff_values[0].split(",")]
    if not raw_hops or any(not hop for hop in raw_hops):
        return canonical_peer

    # Validate from right to left; stop immediately on malformed hops to prevent spoofing
    canonical_hops: list[str] = []
    for candidate in reversed(raw_hops):
        canon = _canonicalize_ip(candidate)
        if canon is None:
            return canonical_peer
        canonical_hops.append(canon)
        if not is_ip_in_trusted_proxies(canon, trusted_proxies):
            return canon

    # All hops were valid trusted proxies: return leftmost valid hop
    return canonical_hops[-1]


class TrustedProxyMiddleware:
    """ASGI middleware establishing one trusted client-IP & proto resolution boundary.

    Reads the raw socket peer from scope['client'] without mutating scope['client'],
    storing the resolved canonical IP in scope['state']['resolved_client_ip'].
    """

    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        self.app = app
        self.settings = settings

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] in {"http", "websocket"}:
            headers = Headers(scope=scope)
            client = scope.get("client")
            peer_host = client[0] if client else None
            xff_values = headers.getlist("x-forwarded-for")
            resolved_ip = _resolve_client_ip_from_headers(
                peer_host=peer_host,
                xff_values=xff_values,
                trusted_proxies=self.settings.trusted_proxies,
            )
            state = scope.setdefault("state", {})
            state["resolved_client_ip"] = resolved_ip

            if peer_host and is_ip_in_trusted_proxies(peer_host, self.settings.trusted_proxies):
                xfp_values = headers.getlist("x-forwarded-proto")
                if len(xfp_values) == 1:
                    proto = xfp_values[0].strip().lower()
                    if proto in {"http", "https"}:
                        scope["scheme"] = proto

        await self.app(scope, receive, send)


def get_client_ip(request: Request, settings: Settings) -> str:
    """Return the canonical client IP resolved at the ASGI trusted-proxy boundary."""
    state = getattr(request, "state", None)
    resolved = getattr(state, "resolved_client_ip", None) if state is not None else None
    if isinstance(resolved, str) and resolved:
        return resolved
    peer_host = request.client.host if request.client else None
    headers = request.headers
    if hasattr(headers, "getlist"):
        xff_values = headers.getlist("x-forwarded-for")
    else:
        raw_xff = headers.get("X-Forwarded-For") or headers.get("x-forwarded-for")
        xff_values = [raw_xff] if raw_xff is not None else []
    return _resolve_client_ip_from_headers(
        peer_host=peer_host,
        xff_values=xff_values,
        trusted_proxies=settings.trusted_proxies,
    )


def get_audit_client_ip(request: Request) -> str | None:
    """Return the trusted-proxy-resolved client IP for `audit_logs.ip` (INET), or None.

    A peer that is not an IP address (for example a Unix socket) is recorded as NULL.
    """
    resolved = getattr(request.state, "resolved_client_ip", None)
    return _canonicalize_ip(resolved) if isinstance(resolved, str) else None


# =============================================================================
# Privacy-Preserving Key Hashing & Disposable Redis URL Validation
# =============================================================================


def hash_identifier(raw_identifier: str) -> str:
    """Hash identifiers with SHA-256 so no plain emails, IPs, or tokens reach Redis."""
    normalized = raw_identifier.strip().lower()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:32]


def make_rate_limit_key(namespace: str, scope: str, raw_identifier: str) -> str:
    """Construct safe, namespaced Redis rate-limit key with hashed identifier."""
    hashed = hash_identifier(raw_identifier)
    return f"rl:{namespace}:{scope}:{hashed}"


def validate_disposable_redis_url(value: str) -> str:
    """Validate that a test Redis URL targets only the designated disposable Redis DB."""
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("REDIS_URL must be configured for disposable Redis tests.")
    parsed = urlsplit(cleaned)
    if parsed.scheme.lower() not in {"redis", "rediss"}:
        raise ValueError("Disposable Redis target must use redis:// or rediss://.")
    if not parsed.hostname or any(c in parsed.hostname for c in [",", "/", "\\", " ", "@"]):
        raise ValueError("Disposable Redis target must use an approved local host.")
    host = parsed.hostname.strip("[]").lower()
    if host not in {"localhost", "127.0.0.1", "::1"}:
        raise ValueError("Disposable Redis target must be localhost, 127.0.0.1, or ::1.")
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("Disposable Redis target has an invalid port.") from exc
    if port != 6379:
        raise ValueError("Disposable Redis target must use the designated port 6379.")
    if parsed.query or parsed.fragment:
        raise ValueError("Disposable Redis target must not include query parameters or fragments.")
    db_part = parsed.path.lstrip("/")
    if not db_part.isdigit() or int(db_part) != 15:
        raise ValueError("Disposable Redis target must use the designated disposable DB /15.")
    return cleaned


# =============================================================================
# Bounded In-Memory Stricter Fallback Rate Limiter
# =============================================================================


class InMemoryRateLimiter:
    """Concurrency-safe, bounded in-memory rate limiter for Redis outage fallback.

    Enforces:
    - Per-rule expiration (never retains short-window identities for 24 hours).
    - Bounded total identity capacity (`max_keys`), rejecting new unknown keys
      conservatively when full rather than evicting active exhausted identities.
    - Bounded per-identity timestamp list (`<= max_requests`).
    """

    def __init__(self, max_keys: int = DEFAULT_MAX_IN_MEMORY_KEYS) -> None:
        self._lock = asyncio.Lock()
        self._max_keys = max(1, max_keys)
        self._records: dict[str, tuple[list[float], int]] = {}
        self._fixed_records: dict[str, tuple[int, float]] = {}
        self._last_cleanup: float = time.monotonic()

    async def check(
        self, key: str, max_requests: int, window_seconds: int
    ) -> tuple[bool, int, int]:
        """Evaluate request against bounded in-memory sliding window."""
        if max_requests <= 0 or window_seconds <= 0:
            return False, 0, max(1, window_seconds)

        async with self._lock:
            now = time.monotonic()
            existing = self._records.get(key)

            if now - self._last_cleanup >= 60 or (
                existing is None and len(self._records) + len(self._fixed_records) >= self._max_keys
            ):
                self._cleanup_expired(now, time.time())

            if existing is None and len(self._records) + len(self._fixed_records) >= self._max_keys:
                return False, 0, max(1, min(window_seconds, 60))

            timestamps = existing[0] if existing is not None else []
            cutoff = now - window_seconds
            valid_timestamps = [ts for ts in timestamps if ts > cutoff]

            if len(valid_timestamps) < max_requests:
                valid_timestamps.append(now)
                self._records[key] = (valid_timestamps, window_seconds)
                remaining = max_requests - len(valid_timestamps)
                retry_after = max(1, math.ceil(valid_timestamps[0] + window_seconds - now))
                return True, remaining, retry_after

            self._records[key] = (valid_timestamps, window_seconds)
            oldest = valid_timestamps[0]
            retry_after = max(1, math.ceil(oldest + window_seconds - now))
            return False, 0, retry_after

    def _cleanup_expired(self, now: float, now_epoch: float) -> None:
        """Remove entries expired according to their own policy window."""
        self._last_cleanup = now
        stale_keys = [
            k
            for k, (timestamps, item_window) in self._records.items()
            if not timestamps or (now - timestamps[-1] >= item_window)
        ]
        for k in stale_keys:
            self._records.pop(k, None)
        for key in [k for k, (_, expiry) in self._fixed_records.items() if expiry <= now_epoch]:
            del self._fixed_records[key]

    async def check_fixed_deadline(
        self,
        key: str,
        max_requests: int,
        expires_at_epoch: float,
        now_epoch: float,
    ) -> tuple[bool, int, int]:
        """Evaluate a fixed-deadline quota so earlier hits persist until the boundary.

        An open window keeps its own deadline; `expires_at_epoch` applies only to a new one.
        """
        if max_requests <= 0 or expires_at_epoch <= now_epoch:
            return False, 0, 1

        async with self._lock:
            now = time.monotonic()
            existing = self._fixed_records.get(key)
            if (existing is not None and existing[1] <= now_epoch) or (
                now - self._last_cleanup >= 60
                or (
                    existing is None
                    and len(self._records) + len(self._fixed_records) >= self._max_keys
                )
            ):
                self._cleanup_expired(now, now_epoch)
                existing = self._fixed_records.get(key)
            if existing is None and len(self._records) + len(self._fixed_records) >= self._max_keys:
                return False, 0, max(1, min(60, math.ceil(expires_at_epoch - now_epoch)))

            count, exp = existing if existing is not None else (0, expires_at_epoch)
            retry_after = max(1, math.ceil(exp - now_epoch))
            if count < max_requests:
                new_count = count + 1
                self._fixed_records[key] = (new_count, exp)
                return True, max_requests - new_count, retry_after

            return False, 0, retry_after

    async def clear(self) -> None:
        """Clear all in-memory rate limit records (test fixture helper)."""
        async with self._lock:
            self._records.clear()
            self._fixed_records.clear()

    def clear_sync(self) -> None:
        """Synchronously clear in-memory rate limit records for pytest teardown."""
        self._records.clear()
        self._fixed_records.clear()


_in_memory_limiter = InMemoryRateLimiter()

# =============================================================================
# Redis Client Lifecycle Management
# =============================================================================

_redis_lock = asyncio.Lock()
_redis_client: aioredis.Redis | None = None
_redis_client_url: str | None = None
_redis_client_override: Any | None = None
_in_flight_ops: dict[int, int] = {}
_retired_clients: dict[int, Any] = {}


def set_redis_client_override(client: Any | None) -> None:
    """Inject a mock or explicit Redis client for testing."""
    global _redis_client_override
    _redis_client_override = client


def _build_redis_client(clean_url: str, timeout_seconds: float) -> aioredis.Redis:
    parsed = urlsplit(clean_url)
    kwargs: dict[str, Any] = {
        "encoding": "utf-8",
        "decode_responses": True,
        "socket_connect_timeout": timeout_seconds,
        "socket_timeout": timeout_seconds,
    }
    if parsed.scheme.lower() == "rediss":
        kwargs["ssl_cert_reqs"] = "required"
        kwargs["ssl_check_hostname"] = True
    return aioredis.from_url(clean_url, **kwargs)


@asynccontextmanager
async def acquire_redis_client(settings: Settings) -> AsyncIterator[Any | None]:
    """Public wrapper around the shared Redis pool reservation helper."""
    async with _acquire_redis_client(settings) as client:
        yield client


@asynccontextmanager
async def _acquire_redis_client(settings: Settings) -> AsyncIterator[Any | None]:
    """Select and reserve a pool atomically; drain retired pools outside the lock."""
    global _redis_client, _redis_client_url
    if _redis_client_override is not None:
        yield _redis_client_override
        return
    clean_url = settings.redis_url.strip() if settings.redis_url else ""
    if not clean_url:
        yield None
        return

    outgoing = None
    async with _redis_lock:
        if _redis_client_url != clean_url or _redis_client is None:
            old = _redis_client
            if old is not None:
                if id(old) in _in_flight_ops:
                    _retired_clients[id(old)] = old
                else:
                    outgoing = old
            try:
                _redis_client = _build_redis_client(
                    clean_url, settings.rate_limit_connect_timeout_seconds
                )
            except Exception:
                _redis_client = None
                logger.warning(
                    "Redis client initialization failed.",
                    extra={"event_code": "RATE_LIMIT_REDIS_INIT_FAILED"},
                )
            _redis_client_url = clean_url
        client = _redis_client
        if client is not None:
            cid = id(client)
            _in_flight_ops[cid] = _in_flight_ops.get(cid, 0) + 1
    try:
        if outgoing is not None:
            try:
                await outgoing.aclose()
            except Exception:
                logger.warning(
                    "Retired Redis pool close failed.", extra={"event_code": "REDIS_CLOSE_FAILED"}
                )
        yield client
    finally:
        if client is not None:
            await _release_redis_client(id(client))


async def _release_redis_client(cid: int) -> None:
    to_close: Any | None = None
    async with _redis_lock:
        remaining = _in_flight_ops.get(cid, 0) - 1
        if remaining <= 0:
            _in_flight_ops.pop(cid, None)
            to_close = _retired_clients.pop(cid, None)
        else:
            _in_flight_ops[cid] = remaining
    if to_close is not None:
        try:
            await to_close.aclose()
        except Exception:
            pass


async def close_redis_client() -> None:
    """Retire and close the active Redis pool once any in-flight operations complete."""
    global _redis_client, _redis_client_url
    to_close: Any | None = None
    async with _redis_lock:
        old_client = _redis_client
        _redis_client = None
        _redis_client_url = None
        if old_client is not None:
            if _in_flight_ops.get(id(old_client), 0) > 0:
                _retired_clients[id(old_client)] = old_client
            else:
                to_close = old_client
    if to_close is not None:
        try:
            await to_close.aclose()
        except Exception:
            pass


async def reset_rate_limit_state() -> None:
    """Reset both in-memory and mock Redis test state."""
    await _in_memory_limiter.clear()
    if _redis_client_override is not None:
        try:
            await _redis_client_override.flushdb()
        except Exception:
            pass


def clear_in_memory_rate_limits_sync() -> None:
    """Clear in-memory fallback limiter state synchronously for test isolation."""
    _in_memory_limiter.clear_sync()


# =============================================================================
# Core Rate Limit Evaluation Engine
# =============================================================================


async def evaluate_rate_limit(
    key: str,
    rule: RateLimitRule,
    settings: Settings,
    *,
    window_override: int | None = None,
    fallback_deadline_epoch: tuple[float, float] | None = None,
) -> RateLimitResult:
    """Evaluate rate limit using Redis atomic Lua script with fail-closed in-memory fallback."""
    if not settings.rate_limit_enabled:
        return RateLimitResult(
            allowed=True,
            remaining=rule.max_requests,
            retry_after=0,
            is_fallback=False,
            limit=rule.max_requests,
        )

    effective_window = window_override if window_override is not None else rule.window_seconds
    fallback_window = (
        window_override if window_override is not None else rule.fallback_window_seconds
    )

    async with _acquire_redis_client(settings) as client:
        if client is None:
            logger.warning(
                "Redis rate limiter not configured; falling back to stricter in-memory limits.",
                extra={
                    "event_code": "RATE_LIMIT_REDIS_UNCONFIGURED",
                    "rule": rule.name,
                    "mode": "in_memory_fallback",
                },
            )
        else:
            try:
                res = await asyncio.wait_for(
                    client.eval(
                        ATOMIC_RATE_LIMIT_LUA,
                        1,
                        key,
                        str(effective_window),
                        str(rule.max_requests),
                    ),
                    timeout=settings.rate_limit_connect_timeout_seconds,
                )
                allowed = bool(int(res[0]))
                remaining = max(0, int(res[1]))
                retry_after = max(1, int(res[2]))
                return RateLimitResult(
                    allowed=allowed,
                    remaining=remaining,
                    retry_after=retry_after,
                    is_fallback=False,
                    limit=rule.max_requests,
                )
            except (RedisConnectionError, RedisTimeoutError, TimeoutError, RedisError) as exc:
                logger.warning(
                    "Redis rate limiter unavailable (%s); "
                    "falling back to stricter in-memory limits.",
                    type(exc).__name__,
                    extra={
                        "event_code": "RATE_LIMIT_REDIS_FALLBACK",
                        "rule": rule.name,
                        "key_prefix": key[:20],
                        "mode": "in_memory_fallback",
                    },
                )
            except Exception as exc:
                logger.warning(
                    "Unexpected Redis error (%s); falling back to stricter in-memory limits.",
                    type(exc).__name__,
                    extra={
                        "event_code": "RATE_LIMIT_REDIS_FALLBACK",
                        "rule": rule.name,
                        "key_prefix": key[:20],
                        "mode": "in_memory_fallback",
                    },
                )

    if fallback_deadline_epoch is None and rule.fallback_fixed_window:
        opened = time.time()
        fallback_deadline_epoch = (opened + fallback_window, opened)
    if fallback_deadline_epoch is not None:
        exp_epoch, now_epoch = fallback_deadline_epoch
        allowed, remaining, retry_after = await _in_memory_limiter.check_fixed_deadline(
            key=key,
            max_requests=rule.fallback_max_requests,
            expires_at_epoch=exp_epoch,
            now_epoch=now_epoch,
        )
    else:
        allowed, remaining, retry_after = await _in_memory_limiter.check(
            key=key,
            max_requests=rule.fallback_max_requests,
            window_seconds=fallback_window,
        )
    return RateLimitResult(
        allowed=allowed,
        remaining=remaining,
        retry_after=retry_after,
        is_fallback=True,
        limit=rule.fallback_max_requests,
    )


def enforce_rate_limit(result: RateLimitResult) -> None:
    """Raise HTTP 429 AppError if rate limit is exceeded, attaching Retry-After headers."""
    if not result.allowed:
        raise AppError(
            code="RATE_LIMIT_EXCEEDED",
            message="Too many requests. Please try again later.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            headers={
                "Retry-After": str(max(1, result.retry_after)),
                "X-RateLimit-Limit": str(result.limit),
                "X-RateLimit-Remaining": "0",
                "X-RateLimit-Reset": str(max(1, result.retry_after)),
            },
        )


def set_rate_limit_headers(response: Response, result: RateLimitResult) -> None:
    """Attach standard informational rate limit headers to successful responses."""
    response.headers["X-RateLimit-Limit"] = str(result.limit)
    response.headers["X-RateLimit-Remaining"] = str(result.remaining)
    response.headers["X-RateLimit-Reset"] = str(max(0, result.retry_after))


async def enforce_scoped_rate_limit(
    *,
    namespace: str,
    scope: str,
    raw_identifier: str,
    rule: RateLimitRule,
    settings: Settings,
    response: Response | None = None,
) -> RateLimitResult:
    """Evaluate and enforce a scoped rate limit for auth, reset, or visit routes."""
    key = make_rate_limit_key(namespace, scope, raw_identifier)
    result = await evaluate_rate_limit(key, rule, settings)
    enforce_rate_limit(result)
    if response is not None:
        set_rate_limit_headers(response, result)
    return result


async def evaluate_ai_daily_quota(
    *,
    scope: Literal["user", "guest"],
    raw_identifier: str,
    settings: Settings,
    now: datetime | None = None,
) -> RateLimitResult:
    """Evaluate dated AI daily quota expiring at UTC midnight (Frontend Spec D7).

    Note: Server-side UTC midnight (`00:00:00Z`) is used consistently with UTC storage;
    the specification defines `ai:user:{id}:{date}` and end-of-day expiry without
    mandating a separate per-tenant timezone.
    """
    current_now = now or datetime.now(UTC)
    if current_now.tzinfo is None:
        current_now = current_now.replace(tzinfo=UTC)
    else:
        current_now = current_now.astimezone(UTC)

    day_str = current_now.strftime("%Y-%m-%d")
    next_midnight = datetime(
        current_now.year, current_now.month, current_now.day, tzinfo=UTC
    ) + timedelta(days=1)
    seconds_to_eod = max(1, math.ceil((next_midnight - current_now).total_seconds()))

    rule = RULE_AI_SEARCH_USER if scope == "user" else RULE_AI_SEARCH_GUEST
    key = f"ai:{scope}:{hash_identifier(raw_identifier)}:{day_str}"
    return await evaluate_rate_limit(
        key,
        rule,
        settings,
        window_override=seconds_to_eod,
        fallback_deadline_epoch=(next_midnight.timestamp(), current_now.timestamp()),
    )


async def enforce_ai_daily_quota(
    *,
    scope: Literal["user", "guest"],
    raw_identifier: str,
    settings: Settings,
    response: Response | None = None,
    now: datetime | None = None,
) -> RateLimitResult:
    """Enforce dated AI daily quota and attach standard rate-limit headers."""
    result = await evaluate_ai_daily_quota(
        scope=scope,
        raw_identifier=raw_identifier,
        settings=settings,
        now=now,
    )
    enforce_rate_limit(result)
    if response is not None:
        set_rate_limit_headers(response, result)
    return result


# =============================================================================
# FastAPI Endpoint Dependencies
# =============================================================================


async def rate_limit_csrf(
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Rate limit anonymous CSRF bootstrap (GET /api/v1/auth/csrf) by client IP."""
    client_ip = get_client_ip(request, settings)
    key = make_rate_limit_key("csrf", "ip", client_ip)
    result = await evaluate_rate_limit(key, RULE_CSRF_IP, settings)
    enforce_rate_limit(result)
    set_rate_limit_headers(response, result)


async def rate_limit_signup(
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Rate limit account registration (POST /api/v1/auth/signup) by client IP."""
    client_ip = get_client_ip(request, settings)
    key = make_rate_limit_key("signup", "ip", client_ip)
    result = await evaluate_rate_limit(key, RULE_SIGNUP_IP, settings)
    enforce_rate_limit(result)
    set_rate_limit_headers(response, result)


async def rate_limit_verify_email(
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Rate limit email verification (POST /api/v1/auth/verify-email) by client IP."""
    await enforce_scoped_rate_limit(
        namespace="verify_email",
        scope="ip",
        raw_identifier=get_client_ip(request, settings),
        rule=RULE_VERIFY_EMAIL_IP,
        settings=settings,
        response=response,
    )


async def rate_limit_reset_password(
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Rate limit password reset (POST /api/v1/auth/reset-password) by client IP."""
    await enforce_scoped_rate_limit(
        namespace="reset_password",
        scope="ip",
        raw_identifier=get_client_ip(request, settings),
        rule=RULE_RESET_PASSWORD_IP,
        settings=settings,
        response=response,
    )


async def rate_limit_public_search(
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Rate limit public property search (GET /api/v1/properties) by client IP."""
    await enforce_scoped_rate_limit(
        namespace="public_search",
        scope="ip",
        raw_identifier=get_client_ip(request, settings),
        rule=RULE_PUBLIC_SEARCH_IP,
        settings=settings,
        response=response,
    )


async def rate_limit_login(
    request: Request,
    response: Response,
    payload: LoginRequest,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Rate limit authentication (POST /api/v1/auth/login) by both IP and normalized email.

    If either or both dimensions reject, enforces HTTP 429 with the longest remaining
    Retry-After duration across all blocking dimensions.
    """
    client_ip = get_client_ip(request, settings)
    ip_key = make_rate_limit_key("login", "ip", client_ip)
    email_key = make_rate_limit_key("login", "email", payload.email)

    ip_result = await evaluate_rate_limit(ip_key, RULE_LOGIN_IP, settings)
    email_result = await evaluate_rate_limit(email_key, RULE_LOGIN_EMAIL, settings)

    blocking = [res for res in (ip_result, email_result) if not res.allowed]
    if blocking:
        worst = max(blocking, key=lambda res: res.retry_after)
        enforce_rate_limit(worst)

    if email_result.remaining < ip_result.remaining:
        set_rate_limit_headers(response, email_result)
    else:
        set_rate_limit_headers(response, ip_result)


async def rate_limit_resend_verification(
    response: Response,
    payload: ResendVerificationRequest,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Apply the T-08 resend budget to the normalized email address."""
    await enforce_scoped_rate_limit(
        namespace="resend_verification",
        scope="email",
        raw_identifier=payload.email,
        rule=RULE_RESEND_VERIFICATION_EMAIL,
        settings=settings,
        response=response,
    )


async def rate_limit_forgot_password(
    response: Response,
    payload: ForgotPasswordRequest,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Apply the T-08 password-reset budget to the normalized email address."""
    await enforce_scoped_rate_limit(
        namespace="password_reset",
        scope="email",
        raw_identifier=payload.email,
        rule=RULE_PASSWORD_RESET_EMAIL,
        settings=settings,
        response=response,
    )


async def rate_limit_admin_login(
    request: Request,
    response: Response,
    payload: AdminLoginRequest,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Apply stricter T-13 rate limits to Admin login by IP and normalized email."""
    client_ip = get_client_ip(request, settings)
    ip_key = make_rate_limit_key("admin_login", "ip", client_ip)
    email_key = make_rate_limit_key("admin_login", "email", payload.email)

    ip_result = await evaluate_rate_limit(ip_key, RULE_ADMIN_LOGIN_IP, settings)
    email_result = await evaluate_rate_limit(email_key, RULE_ADMIN_LOGIN_EMAIL, settings)

    blocking = [res for res in (ip_result, email_result) if not res.allowed]
    if blocking:
        worst = max(blocking, key=lambda res: res.retry_after)
        enforce_rate_limit(worst)

    if email_result.remaining < ip_result.remaining:
        set_rate_limit_headers(response, email_result)
    else:
        set_rate_limit_headers(response, ip_result)


async def rate_limit_admin_mfa(
    request: Request,
    response: Response,
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Rate limit Admin MFA verification/setup/recovery attempts by IP and challenge/session."""
    client_ip = get_client_ip(request, settings)
    ip_key = make_rate_limit_key("admin_mfa", "ip", client_ip)
    ip_result = await evaluate_rate_limit(ip_key, RULE_ADMIN_MFA_IP, settings)

    challenge_raw = request.cookies.get(settings.admin_mfa_challenge_cookie_name) or ""
    session_raw = request.cookies.get(settings.session_cookie_name) or ""
    actor_token = challenge_raw.strip() or session_raw.strip() or client_ip
    actor_key = make_rate_limit_key("admin_mfa", "actor", actor_token)
    actor_result = await evaluate_rate_limit(actor_key, RULE_ADMIN_MFA_CHALLENGE, settings)

    blocking = [res for res in (ip_result, actor_result) if not res.allowed]
    if blocking:
        worst = max(blocking, key=lambda res: res.retry_after)
        enforce_rate_limit(worst)

    if actor_result.remaining < ip_result.remaining:
        set_rate_limit_headers(response, actor_result)
    else:
        set_rate_limit_headers(response, ip_result)


async def check_geo_autocomplete_rate_limit(
    response: Response,
    *,
    user_id: object,
    settings: Settings,
) -> None:
    """Enforce authenticated per-user rate limit for Geoapify autocomplete (T-19)."""
    await _check_geo_rate_limit(
        response, "geo_autocomplete", RULE_GEO_AUTOCOMPLETE_USER, user_id, settings
    )


async def check_geo_reverse_rate_limit(
    response: Response,
    *,
    user_id: object,
    settings: Settings,
) -> None:
    """Enforce authenticated per-user rate limit for Geoapify reverse geocoding."""
    await _check_geo_rate_limit(response, "geo_reverse", RULE_GEO_REVERSE_USER, user_id, settings)


async def _check_geo_rate_limit(
    response: Response, scope: str, rule: RateLimitRule, user_id: object, settings: Settings
) -> None:
    if not settings.rate_limit_enabled:
        raise AppError(
            "GEO_UNAVAILABLE", "Address lookup is unavailable. Place the pin manually.", 503
        )
    key = make_rate_limit_key(scope, "user", str(user_id))
    result = await evaluate_rate_limit(key, rule, settings)
    enforce_rate_limit(result)
    set_rate_limit_headers(response, result)


async def check_property_image_sign_rate_limit(
    response: Response,
    *,
    user_id: object,
    settings: Settings,
) -> None:
    """Enforce authenticated per-owner rate limit for Cloudinary upload signing (T-20)."""
    if not settings.rate_limit_enabled:
        raise AppError(
            "CLOUDINARY_UNAVAILABLE", "Photo operations are temporarily unavailable.", 503
        )
    key = make_rate_limit_key("property_image_sign", "user", str(user_id))
    result = await evaluate_rate_limit(key, RULE_PROPERTY_IMAGE_SIGN_USER, settings)
    enforce_rate_limit(result)
    set_rate_limit_headers(response, result)
