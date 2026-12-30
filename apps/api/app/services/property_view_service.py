"""Best-effort, deduplicated public listing view counting (T-27).

Semantics (documented in the T-27 Verification Report and the Technical Architecture Document):

- A visitor session is identified by an anonymous, random, host-only, HttpOnly, SameSite=Lax
  browser-session cookie (`PROPERTY_VIEW_COOKIE_NAME`, no Max-Age). Its value is
  `v3.<issued_at>.<32 random bytes>.<tag>`, where the tag is an HMAC-SHA-256 over the issue time
  and the random identity under a purpose-separated key derived from the server-side
  `CSRF_SECRET` (the T-16 derivation pattern; the key never leaves the server). The tag is
  verified in constant time before either value is trusted, so a client cannot alter the identity
  or its lifetime to create another valid session. It carries no account identity and is never
  used for authentication. The visitor session ends when the browser discards the cookie or
  `PROPERTY_VIEW_SESSION_SECONDS` after it was issued, whichever comes first; an expired, altered
  or malformed value is treated as absent. The time bound keeps Redis retention bounded. This is
  integrity, not fraud-proofing: an anonymous browser can still discard the cookie and start a
  new visitor session.
- A view is counted at most once per listing per visitor session. The deduplication record lives
  exactly as long as the visitor session it belongs to (its TTL is the session's remaining
  lifetime), so the identity can never outlive its record. The claim is one atomic Redis
  operation, so concurrent requests and multiple tabs sharing the cookie count once.
- First contact (no valid cookie): concurrent first-contact requests from one browser (hashed
  client IP and User-Agent, kept for `PROPERTY_VIEW_FIRST_CONTACT_SECONDS`) atomically adopt one
  shared visitor value, so every response sets the same cookie and response arrival order cannot
  leave the browser with an unclaimed identity. A request whose adoption did not succeed (Redis
  unavailable, an unknown outcome or an invalid stored value) counts nothing and sets no cookie,
  so it can never overwrite the identity another concurrent response adopted. Clients that refuse
  cookies are bounded by the same short adoption window and by the per-IP rate limit only.
- Native transport (T-27M). The Android/iOS app has no cookie jar. The same signed value travels
  in `NATIVE_VISITOR_HEADER` and is returned in a response header only when newly established;
  the app keeps it in memory only. Owner-approved native definition: "A native visitor session
  ends when the app process discards the in-memory view identity or 24 hours after it was issued,
  whichever comes first. A view counts at most once per listing per visitor session." Native
  first contact is keyed by the app's random per-process UUIDv4 nonce (`NATIVE_NONCE_HEADER`)
  instead of IP and User-Agent, which many devices share; everything else (key, validity,
  adoption, claim, release and the counter UPDATE) is shared with Web. Web requests never read the
  native headers and native requests never read or receive the cookie.
- Only publicly visible listings are counted (approved status plus live Owner eligibility,
  re-checked inside the counting UPDATE). Hidden, unknown and preview views are never counted, and
  neither are views by the listing's Owner or by an Admin.
- Fail-safe, preferring a missed count to a duplicate: if Redis is unavailable, or the visitor
  cookie cannot be authenticated (no valid server secret), no view is counted. A claim is
  released (compare-and-delete on the claim's own random value, so another request's claim is
  never removed) only when the increment certainly did not persist: a failure
  before the transaction body completed rolls it back. If the failure happens while committing,
  the outcome is unknown and the claim is kept. Failures never change the HTTP outcome, never
  block browsing and never reveal whether a listing exists.
- The counter is written with one narrowly scoped `system`-context UPDATE of `view_count` only; it
  never changes `updated_at`, `last_availability_update_at`, moderation state or availability.
- The same transaction adds the view to `listing_daily_views` (one row per listing and IST day),
  which is the source of the Owner's view history. If either write fails, neither persists.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import logging
import re
import secrets
import time
from dataclasses import dataclass
from typing import Any, Literal
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.csrf import get_csrf_signing_key
from app.core.rate_limit import acquire_redis_client
from app.db.models import User
from app.db.repositories import property_repo
from app.db.session import verified_transaction

logger = logging.getLogger(__name__)

PROPERTY_VIEW_COOKIE_NAME = "dormiostay_property_view"
# Sent only to the property API, never to auth or other endpoints.
PROPERTY_VIEW_COOKIE_PATH = "/api/v1/properties"
# Visitor-session lifetime from issue (owner-approved definition): the session ends when the
# browser discards the cookie or this long after issue, whichever comes first. A deduplication
# record is retained at most this long plus the accepted issue-time skew.
PROPERTY_VIEW_SESSION_SECONDS = 24 * 60 * 60
PROPERTY_VIEW_FIRST_CONTACT_SECONDS = 60
# A value issued slightly in the future (clock skew between API instances) is still accepted.
_ISSUED_AT_SKEW_SECONDS = 60
_VISITOR_TOKEN_BYTES = 32
# ASCII-only character classes: every captured field is later ASCII-encoded for the HMAC, and
# `\d` would also accept non-ASCII Unicode digits.
_VISITOR_TOKEN_RE = re.compile(r"^v3\.([0-9]{10})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$")
# Purpose label for the visitor-cookie key derived from CSRF_SECRET (same pattern as T-16's
# upload-token key): distinct from every CSRF message prefix and from the T-16 label.
_VISITOR_KEY_LABEL = b"dormiostay:t27:property-view-visitor:v1"

# T-27M native transport. The app has no cookie jar, so the same signed visitor value travels in
# a request header and is returned in a response header only when newly established. First
# contact is keyed by a random per-process UUIDv4 nonce chosen by the app.
NATIVE_VISITOR_HEADER = "X-Property-View-Visitor"
NATIVE_NONCE_HEADER = "X-Property-View-Nonce"
MAX_NATIVE_VISITOR_HEADER_LENGTH = 128
MAX_NATIVE_NONCE_HEADER_LENGTH = 36
_NATIVE_NONCE_RE = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
)
_NATIVE_FINGERPRINT_PREFIX = "native-nonce:v1|"

# First contact: adopt the browser's shared value if one was issued moments ago, else store ours.
# Returns nil (never an unstored value) if neither happened, which the caller treats as failure.
_ADOPT_VISITOR_LUA = """
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'EX', tonumber(ARGV[2])) then
    return ARGV[1]
end
return redis.call('GET', KEYS[1])
"""

# Claims the deduplication record with this request's own random claim value.
_CLAIM_VIEW_LUA = """
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'EX', tonumber(ARGV[2])) then
    return 1
end
return 0
"""

# Removes the record only while it still holds this request's claim value.
_RELEASE_VIEW_LUA = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0
"""

ViewOutcome = Literal[
    "counted",
    "duplicate",
    "not_public",
    "excluded_viewer",
    "dedup_unavailable",
    "lookup_failed",
    "write_failed",
    "write_outcome_unknown",
]


@dataclass(frozen=True)
class ViewRecordResult:
    outcome: ViewOutcome
    view_count: int | None = None


def _now() -> int:
    return int(time.time())


def visitor_signing_key(settings: Settings) -> bytes | None:
    """Purpose-separated HMAC key for visitor cookies, or None without a valid server secret.

    Derived from the validated `CSRF_SECRET` exactly like the T-16 upload-token key, under its own
    label, so a visitor tag can never be produced from or used as a CSRF or upload-token MAC.
    """
    try:
        root = get_csrf_signing_key(settings)
    except RuntimeError:
        return None
    return hmac.new(root, _VISITOR_KEY_LABEL, hashlib.sha256).digest()


def _visitor_tag(key: bytes, issued: str, identity: str) -> str:
    message = f"property-view-visitor:v3:{issued}:{identity}".encode("ascii")
    digest = hmac.new(key, message, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def new_visitor_token(settings: Settings, now: int | None = None) -> str:
    """Return a new authenticated visitor-session value: issue time, 32 random bytes and tag."""
    key = visitor_signing_key(settings)
    if key is None:
        raise RuntimeError("PROPERTY_VIEW_SIGNING_KEY_UNAVAILABLE")
    issued = f"{_now() if now is None else now:010d}"
    identity = secrets.token_urlsafe(_VISITOR_TOKEN_BYTES)
    return f"v3.{issued}.{identity}.{_visitor_tag(key, issued, identity)}"


def visitor_session_remaining(
    settings: Settings, value: str | None, now: int | None = None
) -> int | None:
    """Seconds until `issued_at + PROPERTY_VIEW_SESSION_SECONDS`, or None if invalid/expired.

    The tag is checked (constant time) before the issue time or identity is trusted, so an
    altered identity, issue time or tag, a malformed value, or a missing server secret is invalid.
    The identity is valid exactly while this is positive, and the deduplication record's TTL is
    this same value, so identity and record end at the same instant on the claiming clock. It is
    deliberately not clamped: for a value issued slightly in the future (accepted skew) a clamp
    would let the identity outlive its record and be counted twice.
    """
    if not isinstance(value, str):
        return None
    match = _VISITOR_TOKEN_RE.fullmatch(value)
    if match is None:
        return None
    key = visitor_signing_key(settings)
    if key is None:
        return None
    issued_text, identity, tag = match.groups()
    if not hmac.compare_digest(tag, _visitor_tag(key, issued_text, identity)):
        return None
    current = _now() if now is None else now
    issued = int(issued_text)
    if issued > current + _ISSUED_AT_SKEW_SECONDS:
        return None
    remaining = issued + PROPERTY_VIEW_SESSION_SECONDS - current
    return remaining if remaining > 0 else None


def is_valid_visitor_token(settings: Settings, value: str | None, now: int | None = None) -> bool:
    return visitor_session_remaining(settings, value, now) is not None


def _digest(value: str) -> str:
    # The raw visitor value, IP and User-Agent never appear in a Redis key.
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:32]


def view_dedup_key(property_id: UUID, visitor_token: str) -> str:
    return f"pv:v2:seen:{property_id}:{_digest(visitor_token)}"


def first_contact_key(client_fingerprint: str) -> str:
    # Per browser, not per listing, so concurrent first loads of different listings agree too.
    return f"pv:v2:first:{_digest(client_fingerprint)}"


async def _eval(settings: Settings, script: str, keys: list[str], args: list[str]) -> Any:
    """Run one Lua script; returns None when Redis is unavailable or the call fails."""
    async with acquire_redis_client(settings) as client:
        if client is None:
            return None
        try:
            return await asyncio.wait_for(
                client.eval(script, len(keys), *keys, *args),
                timeout=settings.rate_limit_connect_timeout_seconds,
            )
        except Exception as exc:  # noqa: BLE001 - any Redis failure means "cannot deduplicate"
            logger.warning(
                "Property view Redis operation failed (%s).",
                type(exc).__name__,
                extra={"event_code": "PROPERTY_VIEW_REDIS_UNAVAILABLE"},
            )
            return None


def _text(value: Any) -> str | None:
    if isinstance(value, bytes):
        return value.decode("utf-8", "replace")
    return value if isinstance(value, str) else None


@dataclass(frozen=True)
class VisitorResolution:
    """The visitor identity for one request.

    `token` is None when no identity with its deduplication guarantees could be established: the
    request then counts nothing and sets no cookie. `set_cookie` is True only for a successfully
    adopted first-contact identity.
    """

    token: str | None
    set_cookie: bool


async def resolve_visitor_token(
    settings: Settings, presented: str | None, client_fingerprint: str
) -> VisitorResolution:
    """Resolve the visitor identity for one request.

    A valid (authenticated, unexpired) value is kept as is. Otherwise concurrent first-contact
    requests from one browser adopt one shared value, so every response sets the same cookie. If
    the shared adoption does not succeed (Redis unavailable, unknown outcome or an invalid stored
    value), or visitor cookies cannot be authenticated, nothing is counted and no cookie is set,
    so this response can never overwrite an identity that another concurrent response adopted.
    """
    now = _now()
    if visitor_signing_key(settings) is None:
        return VisitorResolution(None, False)
    if is_valid_visitor_token(settings, presented, now):
        return VisitorResolution(presented, False)
    candidate = new_visitor_token(settings, now)
    adopted = _text(
        await _eval(
            settings,
            _ADOPT_VISITOR_LUA,
            [first_contact_key(client_fingerprint)],
            [candidate, str(PROPERTY_VIEW_FIRST_CONTACT_SECONDS)],
        )
    )
    if adopted is None or not is_valid_visitor_token(settings, adopted, now):
        logger.warning(
            "Property view first-contact identity not established; view not counted.",
            extra={"event_code": "PROPERTY_VIEW_FIRST_CONTACT_FAILED"},
        )
        return VisitorResolution(None, False)
    return VisitorResolution(adopted, True)


def single_native_header(values: list[str], max_length: int) -> str | None:
    """The one bounded, printable-ASCII value of a native header, else None (treated as absent).

    Repeated, empty, oversized or non-ASCII values are refused before any parsing, hashing or
    Redis key construction.
    """
    if len(values) != 1:
        return None
    value = values[0]
    if not value or len(value) > max_length or not value.isascii() or not value.isprintable():
        return None
    return value


def native_first_contact_fingerprint(nonce: str | None) -> str | None:
    """Adoption material for a native first contact: the app's random UUIDv4 nonce, else None.

    The prefix keeps native nonces in their own space, apart from Web's `<ip>|<user-agent>`
    material. Only the SHA-256 digest of this value ever reaches a Redis key.
    """
    if nonce is None or _NATIVE_NONCE_RE.fullmatch(nonce) is None:
        return None
    return f"{_NATIVE_FINGERPRINT_PREFIX}{nonce}"


async def resolve_native_visitor_token(
    settings: Settings, presented: str | None, nonce: str | None
) -> VisitorResolution:
    """Resolve the visitor identity for one native request (T-27M).

    Identical to the Web resolution (same signed v3 value, key, validity window and adoption
    script), except that first contact is keyed by the app's per-process random nonce instead of
    IP and User-Agent, which many devices share. A valid presented value is kept; otherwise,
    without a well-formed nonce, nothing is adopted and nothing is counted.
    """
    if visitor_signing_key(settings) is not None and is_valid_visitor_token(settings, presented):
        return VisitorResolution(presented, False)
    fingerprint = native_first_contact_fingerprint(nonce)
    if fingerprint is None:
        return VisitorResolution(None, False)
    return await resolve_visitor_token(settings, None, fingerprint)


async def claim_view(
    settings: Settings, property_id: UUID, visitor_token: str
) -> tuple[bool | None, str]:
    """Claim the record for (listing, visitor session) with a random claim value.

    Returns (True, claim) when claimed, (False, claim) for a duplicate, (None, claim) when Redis is
    unavailable or the visitor session is invalid or has expired. The TTL is the session's
    remaining lifetime.
    """
    claim = secrets.token_hex(16)
    remaining = visitor_session_remaining(settings, visitor_token)
    if remaining is None:
        return None, claim
    result = await _eval(
        settings,
        _CLAIM_VIEW_LUA,
        [view_dedup_key(property_id, visitor_token)],
        [claim, str(remaining)],
    )
    if result is None:
        return None, claim
    return bool(int(result)), claim


async def release_view_claim(
    settings: Settings, property_id: UUID, visitor_token: str, claim: str
) -> bool:
    """Compare-and-delete: remove the record only if it still holds this request's claim."""
    result = await _eval(
        settings, _RELEASE_VIEW_LUA, [view_dedup_key(property_id, visitor_token)], [claim]
    )
    if result is None:
        logger.warning(
            "Property view claim release failed; the claim is kept until it expires.",
            extra={"event_code": "PROPERTY_VIEW_RELEASE_FAILED"},
        )
        return False
    return bool(int(result))


async def record_public_view(
    *,
    session_factory: async_sessionmaker[AsyncSession],
    settings: Settings,
    slug: str,
    visitor_token: str,
    viewer: User | None,
) -> ViewRecordResult:
    """Count one deduplicated view of a publicly visible listing; never raises for failures."""
    try:
        async with verified_transaction(session_factory, role="guest") as session:
            target = await property_repo.get_public_view_target(session, slug)
    except Exception as exc:  # noqa: BLE001 - counting is best-effort
        logger.warning(
            "Property view lookup failed (%s); view not counted.",
            type(exc).__name__,
            extra={"event_code": "PROPERTY_VIEW_LOOKUP_FAILED"},
        )
        return ViewRecordResult("lookup_failed")
    if target is None:
        return ViewRecordResult("not_public")
    if viewer is not None and (viewer.role == "admin" or viewer.id == target.owner_id):
        return ViewRecordResult("excluded_viewer")

    claimed, claim = await claim_view(settings, target.property_id, visitor_token)
    if claimed is None:
        return ViewRecordResult("dedup_unavailable")
    if not claimed:
        return ViewRecordResult("duplicate")

    new_count: Any = None
    body_completed = False
    try:
        async with verified_transaction(session_factory, role="system") as session:
            new_count = await property_repo.increment_public_view_count(
                session,
                target.property_id,
                viewer_id=viewer.id if viewer is not None else None,
            )
            if new_count is not None:
                # One transaction: the lifetime total and the daily history never disagree.
                await property_repo.record_daily_view(session, target.property_id)
            # Leaving the block now commits. A failure after this point may follow a durable
            # COMMIT whose acknowledgement was lost.
            body_completed = True
    except Exception as exc:  # noqa: BLE001 - statement, rollback or commit failure
        if body_completed and new_count is not None:
            logger.warning(
                "Property view commit outcome unknown (%s); claim kept to avoid a duplicate.",
                type(exc).__name__,
                extra={"event_code": "PROPERTY_VIEW_WRITE_OUTCOME_UNKNOWN"},
            )
            return ViewRecordResult("write_outcome_unknown")
        # The body never completed (so the transaction was rolled back), or the UPDATE matched no
        # row: the increment certainly did not persist and the claim can be released.
        logger.warning(
            "Property view increment failed (%s); claim released for a later retry.",
            type(exc).__name__,
            extra={"event_code": "PROPERTY_VIEW_WRITE_FAILED"},
        )
        await release_view_claim(settings, target.property_id, visitor_token, claim)
        return ViewRecordResult("write_failed")
    if new_count is None:
        # Hidden or moderated between the read and the write: nothing was counted.
        await release_view_claim(settings, target.property_id, visitor_token, claim)
        return ViewRecordResult("not_public")
    return ViewRecordResult("counted", int(new_count))
