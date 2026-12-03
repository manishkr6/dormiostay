"""Comprehensive unit and regression tests for T-11 Password Reset & Session Revocation."""

from __future__ import annotations

import asyncio
import math
import re
import time
from collections.abc import AsyncIterator, Generator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.parse import parse_qs, urlsplit
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import (
    generate_anonymous_csrf_token,
    generate_session_csrf_token,
    get_csrf_signing_key,
)
from app.core.errors import AppError
from app.core.rate_limit import reset_rate_limit_state, set_redis_client_override
from app.core.security import (
    generate_action_token,
    generate_session_token,
    hash_action_token,
    hash_password,
    hash_session_token,
    verify_password,
)
from app.db.models import PasswordResetToken, User, UserProfile, UserSession
from app.db.models.email_outbox import EmailOutbox
from app.db.repositories import password_reset_repo, session_repo, user_repo
from app.db.session import get_session_factory
from app.main import create_app
from app.services import auth_service

_ACTIVE_PATCHERS: list[Any] = []


class AsyncMockRedis:
    """In-memory Redis test double executing ATOMIC_RATE_LIMIT_LUA semantics."""

    def __init__(self) -> None:
        self.store: dict[str, int] = {}
        self.ttls: dict[str, float] = {}
        self._lock = asyncio.Lock()

    async def eval(self, script: str, numkeys: int, *args: Any) -> list[int]:
        _ = (script, numkeys)
        async with self._lock:
            key = str(args[0])
            window = int(args[1])
            limit = int(args[2])
            now = time.monotonic()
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
            return [0, 0, ttl]

    async def aclose(self) -> None:
        pass


@pytest.fixture(autouse=True)
def cleanup_patchers() -> Generator[None, None, None]:
    asyncio.run(reset_rate_limit_state())
    set_redis_client_override(None)
    yield
    while _ACTIVE_PATCHERS:
        p = _ACTIVE_PATCHERS.pop()
        p.stop()
    asyncio.run(reset_rate_limit_state())
    set_redis_client_override(None)


def create_test_settings(
    *,
    auth_enabled: bool = True,
    csrf_enabled: bool = True,
    rate_limit_enabled: bool = False,
    frontend_origin: str = "https://app.dormiostay.com",
) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://test:test@localhost:5432/neondb",
        frontend_origin=AnyHttpUrl(frontend_origin),
        auth_endpoints_enabled=auth_enabled,
        csrf_protection_enabled=csrf_enabled,
        rate_limit_enabled=rate_limit_enabled,
        session_cookie_name="dormiostay_session",
        csrf_secret_key="test-csrf-secret-key-at-least-32-bytes-long",
    )


class InMemoryResetDb:
    """In-memory data store simulating PostgreSQL tables for T-11 password reset."""

    def __init__(self) -> None:
        self.users: dict[UUID, User] = {}
        self.profiles: dict[UUID, UserProfile] = {}
        self.sessions: dict[UUID, UserSession] = {}
        self.sessions_by_hash: dict[str, UserSession] = {}
        self.tokens: dict[UUID, PasswordResetToken] = {}
        self.tokens_by_hash: dict[str, PasswordResetToken] = {}
        self.outbox: list[EmailOutbox] = []

    def add_user(
        self,
        email: str,
        *,
        password: str = "OldStrongPassword123!",
        role: str = "tenant",
        status: str = "active",
        full_name: str = "Test User",
    ) -> User:
        user_id = uuid4()
        now = datetime.now(UTC)
        user = User(
            id=user_id,
            email=email.strip().lower(),
            password_hash=hash_password(password),
            role=role,
            status=status,
            email_verified_at=now,
            failed_login_count=0,
            last_login_at=None,
            created_at=now,
            updated_at=now,
        )
        profile = UserProfile(
            id=uuid4(),
            user_id=user_id,
            full_name=full_name,
            phone="+1234567890",
            avatar_url=None,
            gender=None,
            preferred_budget_min=None,
            preferred_budget_max=None,
            preferred_areas=[],
            institution_id=None,
            created_at=now,
            updated_at=now,
        )
        self.users[user_id] = user
        self.profiles[user_id] = profile
        return user

    def add_token(
        self,
        user_id: UUID,
        raw_token: str,
        *,
        expires_in_minutes: int = 30,
        is_used: bool = False,
    ) -> PasswordResetToken:
        token_id = uuid4()
        now = datetime.now(UTC)
        token_hash = hash_action_token(raw_token)
        tok = PasswordResetToken(
            id=token_id,
            user_id=user_id,
            token_hash=token_hash,
            expires_at=now + timedelta(minutes=expires_in_minutes),
            used_at=now if is_used else None,
            created_at=now,
            updated_at=now,
        )
        self.tokens[token_id] = tok
        self.tokens_by_hash[token_hash] = tok
        return tok

    def add_session(self, user: User, raw_token: str) -> UserSession:
        session_id = uuid4()
        now = datetime.now(UTC)
        token_hash = hash_session_token(raw_token)
        sess = UserSession(
            id=session_id,
            user_id=user.id,
            token_hash=token_hash,
            last_activity_at=now,
            expires_at=now + timedelta(minutes=30),
            absolute_expires_at=now + timedelta(days=14),
            revoked_at=None,
            revocation_reason=None,
            created_at=now,
            updated_at=now,
        )
        self.sessions[session_id] = sess
        self.sessions_by_hash[token_hash] = sess
        return sess


def setup_reset_test_app(
    db: InMemoryResetDb,
    settings: Settings | None = None,
) -> tuple[TestClient, Settings, FastAPI]:
    resolved_settings = settings or create_test_settings()
    app = create_app(resolved_settings)

    mock_db_session = AsyncMock()
    mock_db_session.execute = AsyncMock()
    mock_db_session.commit = AsyncMock()
    mock_db_session.rollback = AsyncMock()
    mock_db_session.flush = AsyncMock()

    def mock_add(item: Any) -> None:
        if isinstance(item, EmailOutbox):
            db.outbox.append(item)
        elif isinstance(item, PasswordResetToken):
            db.tokens[item.id] = item
            db.tokens_by_hash[item.token_hash] = item

    mock_db_session.add = MagicMock(side_effect=mock_add)

    @asynccontextmanager
    async def mock_begin_nested() -> AsyncIterator[None]:
        yield

    mock_db_session.begin_nested = mock_begin_nested
    mock_db_session.begin = mock_begin_nested

    @asynccontextmanager
    async def mock_factory_context() -> AsyncIterator[Any]:
        yield mock_db_session

    mock_session_factory = MagicMock(side_effect=lambda: mock_factory_context())
    app.dependency_overrides[get_session_factory] = lambda: mock_session_factory
    app.dependency_overrides[get_settings] = lambda: resolved_settings

    async def mock_get_user_by_email_ci(
        session: Any, email: str, *, for_update: bool = False
    ) -> User | None:
        _ = (session, for_update)
        target = email.strip().lower()
        return next((u for u in db.users.values() if u.email == target), None)

    async def mock_get_user_by_id(session: Any, user_id: UUID) -> User | None:
        _ = session
        return db.users.get(user_id)

    async def mock_get_user_with_profile(
        session: Any, user_id: UUID
    ) -> tuple[User, UserProfile | None] | None:
        _ = session
        u = db.users.get(user_id)
        return (u, db.profiles.get(user_id)) if u else None

    async def mock_update_user_password_hash(
        session: Any, user_id: UUID, password_hash: str
    ) -> None:
        _ = session
        if user_id in db.users:
            db.users[user_id].password_hash = password_hash

    async def mock_create_reset_token(
        session: Any, user_id: UUID, token_hash: str, expires_at: datetime
    ) -> PasswordResetToken:
        _ = session
        now = datetime.now(UTC)
        tok = PasswordResetToken(
            id=uuid4(),
            user_id=user_id,
            token_hash=token_hash,
            expires_at=expires_at,
            used_at=None,
            created_at=now,
            updated_at=now,
        )
        db.tokens[tok.id] = tok
        db.tokens_by_hash[token_hash] = tok
        return tok

    async def mock_get_reset_token_by_hash(
        session: Any, token_hash: str, *, populate_existing: bool = False
    ) -> PasswordResetToken | None:
        _ = (session, populate_existing)
        return db.tokens_by_hash.get(token_hash)

    async def mock_mark_token_used(session: Any, token_id: UUID, now: datetime) -> bool:
        _ = session
        await asyncio.sleep(0.001)
        tok = db.tokens.get(token_id)
        if tok and tok.used_at is None and tok.expires_at > now:
            tok.used_at = now
            return True
        return False

    async def mock_invalidate_user_reset_tokens(session: Any, user_id: UUID, now: datetime) -> int:
        _ = session
        count = 0
        for tok in db.tokens.values():
            if tok.user_id == user_id and tok.used_at is None and tok.expires_at > now:
                tok.used_at = now
                count += 1
        return count

    async def mock_revoke_all_user_sessions(
        session: Any, user_id: UUID, revoked_at: datetime, reason: str
    ) -> int:
        _ = session
        count = 0
        for s in db.sessions.values():
            if s.user_id == user_id and s.revoked_at is None:
                s.revoked_at = revoked_at
                s.revocation_reason = reason
                count += 1
        return count

    async def mock_get_session_with_user_by_token_hash(
        session: Any, token_hash: str
    ) -> tuple[UserSession, User] | None:
        _ = session
        s = db.sessions_by_hash.get(token_hash)
        if not s:
            return None
        u = db.users.get(s.user_id)
        return (s, u) if u else None

    for p in (
        patch("app.db.session.verify_runtime_role", AsyncMock(return_value=None)),
        patch.object(user_repo, "get_user_by_email_ci", mock_get_user_by_email_ci),
        patch.object(user_repo, "get_user_by_id", mock_get_user_by_id),
        patch.object(user_repo, "get_user_by_id_for_update", mock_get_user_by_id),
        patch.object(user_repo, "get_user_with_profile", mock_get_user_with_profile),
        patch.object(user_repo, "update_user_password_hash", mock_update_user_password_hash),
        patch.object(user_repo, "update_login_success", AsyncMock()),
        patch.object(user_repo, "update_login_failure", AsyncMock()),
        patch.object(password_reset_repo, "create_reset_token", mock_create_reset_token),
        patch.object(password_reset_repo, "get_reset_token_by_hash", mock_get_reset_token_by_hash),
        patch.object(password_reset_repo, "mark_token_used", mock_mark_token_used),
        patch.object(
            password_reset_repo, "invalidate_user_reset_tokens", mock_invalidate_user_reset_tokens
        ),
        patch.object(session_repo, "revoke_all_user_sessions", mock_revoke_all_user_sessions),
        patch.object(
            session_repo,
            "get_session_with_user_by_token_hash",
            mock_get_session_with_user_by_token_hash,
        ),
        patch.object(session_repo, "update_session_activity", AsyncMock(return_value=True)),
    ):
        p.start()
        _ACTIVE_PATCHERS.append(p)

    client = TestClient(app)
    if resolved_settings.csrf_protection_enabled and resolved_settings.auth_endpoints_enabled:
        signing_key = get_csrf_signing_key(resolved_settings)
        anon_ctx = "0123456789abcdef0123456789abcdef"
        csrf_token = generate_anonymous_csrf_token(signing_key, anon_context=anon_ctx)
        client.cookies.set(resolved_settings.csrf_anon_cookie_name, anon_ctx)
        client.headers.update(
            {
                "Origin": str(resolved_settings.frontend_origin).rstrip("/"),
                "X-CSRF-Token": csrf_token,
            }
        )
    return client, resolved_settings, app


def _extract_reset_fragment_token(html_content: str) -> str:
    match = re.search(r"https://[^\"'\s<>]+/reset-password#token=([^\"'\s<>]+)", html_content)
    assert match is not None, "Reset link with #token= fragment missing."
    parsed = urlsplit(match.group(0))
    assert parsed.query == "", "Reset token must not appear in URL query string."
    tokens = parse_qs(parsed.fragment).get("token")
    assert tokens and len(tokens) == 1
    return tokens[0]


def test_01_forgot_password_eligible_creates_hashed_token_and_fragment_link() -> None:
    db = InMemoryResetDb()
    user = db.add_user("alice@example.com", full_name='Alice <script>"X"</script>')
    client, _, _ = setup_reset_test_app(db)

    resp = client.post("/api/v1/auth/forgot-password", json={"email": "  ALICE@Example.com  "})
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "message": "If that email exists, we sent a link."}

    assert len(db.tokens) == 1
    tok = next(iter(db.tokens.values()))
    assert tok.user_id == user.id
    assert tok.used_at is None
    assert re.fullmatch(r"[0-9a-f]{64}", tok.token_hash) is not None
    delta = tok.expires_at - tok.created_at
    assert timedelta(minutes=29) <= delta <= timedelta(minutes=31)

    assert len(db.outbox) == 1
    mail = db.outbox[0]
    assert mail.metadata_payload == {"action": "password_reset", "user_id": str(user.id)}
    assert "<script>" not in mail.html_content
    raw_token = _extract_reset_fragment_token(mail.html_content)
    assert hash_action_token(raw_token) == tok.token_hash
    assert raw_token not in tok.token_hash
    assert "30 minutes" in mail.text_content


def test_02_forgot_password_anti_enumeration_absent_and_ineligible() -> None:
    db = InMemoryResetDb()
    db.add_user("suspended@example.com", status="suspended")
    db.add_user("banned@example.com", status="banned")
    client, _, _ = setup_reset_test_app(db)

    for email in ("nobody@example.com", "suspended@example.com", "banned@example.com"):
        resp = client.post("/api/v1/auth/forgot-password", json={"email": email})
        assert resp.status_code == 200
        assert resp.json() == {"status": "ok", "message": "If that email exists, we sent a link."}

    assert len(db.tokens) == 0
    assert len(db.outbox) == 0


def test_03_forgot_password_rate_limit_healthy_degraded_and_normalization() -> None:
    db = InMemoryResetDb()
    db.add_user("ratelimit@example.com")

    # Healthy Redis: 3/hr per normalized email
    fake_redis = AsyncMockRedis()
    set_redis_client_override(fake_redis)
    settings = create_test_settings(rate_limit_enabled=True)
    client, _, _ = setup_reset_test_app(db, settings=settings)

    for variant in ("ratelimit@example.com", "RATELIMIT@EXAMPLE.COM", "  RateLimit@example.com "):
        r = client.post("/api/v1/auth/forgot-password", json={"email": variant})
        assert r.status_code == 200
    r4 = client.post("/api/v1/auth/forgot-password", json={"email": "ratelimit@example.com"})
    assert r4.status_code == 429
    assert int(r4.headers["Retry-After"]) >= 1
    assert len(db.tokens) == 3

    # Degraded mode (no Redis): stricter 2/hr per email
    asyncio.run(reset_rate_limit_state())
    set_redis_client_override(None)
    db2 = InMemoryResetDb()
    db2.add_user("degraded@example.com")
    client2, _, _ = setup_reset_test_app(db2, settings=settings)
    r1 = client2.post("/api/v1/auth/forgot-password", json={"email": "degraded@example.com"})
    r2 = client2.post("/api/v1/auth/forgot-password", json={"email": "degraded@example.com"})
    assert r1.status_code == 200
    assert r2.status_code == 200
    r3 = client2.post("/api/v1/auth/forgot-password", json={"email": "degraded@example.com"})
    assert r3.status_code == 429
    assert len(db2.tokens) == 2


def test_04_forgot_password_supersedes_prior_unused_tokens() -> None:
    db = InMemoryResetDb()
    user = db.add_user("supersede@example.com")
    old_raw = generate_action_token()
    old_tok = db.add_token(user.id, old_raw)
    client, _, _ = setup_reset_test_app(db)

    resp = client.post("/api/v1/auth/forgot-password", json={"email": "supersede@example.com"})
    assert resp.status_code == 200
    assert old_tok.used_at is not None

    # Old superseded token is rejected on reset-password
    r_old = client.post(
        "/api/v1/auth/reset-password",
        json={"token": old_raw, "new_password": "BrandNewPassword123!"},
    )
    assert r_old.status_code == 400
    assert r_old.json()["error"]["code"] == "TOKEN_ALREADY_USED"


def test_05_reset_password_success_revokes_all_sessions_and_invalidates_other_tokens() -> None:
    db = InMemoryResetDb()
    user = db.add_user("bob@example.com", password="OldPassword123!")
    other = db.add_user("other@example.com", password="OtherPassword123!")

    raw_s1 = generate_session_token()
    raw_s2 = generate_session_token()
    raw_other = generate_session_token()
    s1 = db.add_session(user, raw_s1)
    s2 = db.add_session(user, raw_s2)
    s_other = db.add_session(other, raw_other)

    raw_tok = generate_action_token()
    tok = db.add_token(user.id, raw_tok)
    other_tok = db.add_token(user.id, generate_action_token())

    client, _, _ = setup_reset_test_app(db)
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_tok, "new_password": "NewStrongPassword456!"},
    )
    assert resp.status_code == 200
    assert tok.used_at is not None
    assert other_tok.used_at is not None
    assert verify_password("NewStrongPassword456!", user.password_hash)
    assert not verify_password("OldPassword123!", user.password_hash)
    assert s1.revoked_at is not None and s1.revocation_reason == "password_reset"
    assert s2.revoked_at is not None and s2.revocation_reason == "password_reset"
    assert s_other.revoked_at is None


def test_06_reset_password_rejections_boundary_and_disabled() -> None:
    db = InMemoryResetDb()
    user = db.add_user("cases@example.com")
    suspended = db.add_user("susp@example.com", status="suspended")

    used_raw = generate_action_token()
    db.add_token(user.id, used_raw, is_used=True)

    expired_raw = generate_action_token()
    exp_tok = db.add_token(user.id, expired_raw)
    exp_tok.expires_at = datetime.now(UTC)

    susp_used_raw = generate_action_token()
    db.add_token(suspended.id, susp_used_raw, is_used=True)

    susp_exp_raw = generate_action_token()
    susp_exp_tok = db.add_token(suspended.id, susp_exp_raw)
    susp_exp_tok.expires_at = datetime.now(UTC) - timedelta(seconds=1)

    susp_raw = generate_action_token()
    db.add_token(suspended.id, susp_raw)

    client, _, _ = setup_reset_test_app(db)

    r_weak = client.post(
        "/api/v1/auth/reset-password",
        json={"token": generate_action_token(), "new_password": "short"},
    )
    assert r_weak.status_code == 422
    assert r_weak.json()["error"]["code"] == "WEAK_PASSWORD"
    assert "short" not in r_weak.text

    r_bad = client.post(
        "/api/v1/auth/reset-password",
        json={"token": "bad-token-xyz", "new_password": "NewStrongPassword456!"},
    )
    assert r_bad.status_code == 400
    assert r_bad.json()["error"]["code"] == "TOKEN_INVALID"
    assert "bad-token-xyz" not in r_bad.text
    assert "NewStrongPassword456!" not in r_bad.text

    r_used = client.post(
        "/api/v1/auth/reset-password",
        json={"token": used_raw, "new_password": "NewStrongPassword456!"},
    )
    assert r_used.status_code == 400
    assert r_used.json()["error"]["code"] == "TOKEN_ALREADY_USED"

    r_exp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": expired_raw, "new_password": "NewStrongPassword456!"},
    )
    assert r_exp.status_code == 400
    assert r_exp.json()["error"]["code"] == "TOKEN_EXPIRED"

    # Used/expired tokens on suspended account must not leak post-expiry/post-use suspension
    r_susp_used = client.post(
        "/api/v1/auth/reset-password",
        json={"token": susp_used_raw, "new_password": "NewStrongPassword456!"},
    )
    assert r_susp_used.status_code == 400
    assert r_susp_used.json()["error"]["code"] == "TOKEN_ALREADY_USED"

    r_susp_exp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": susp_exp_raw, "new_password": "NewStrongPassword456!"},
    )
    assert r_susp_exp.status_code == 400
    assert r_susp_exp.json()["error"]["code"] == "TOKEN_EXPIRED"

    r_susp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": susp_raw, "new_password": "NewStrongPassword456!"},
    )
    assert r_susp.status_code == 403
    assert r_susp.json()["error"]["code"] == "ACCOUNT_DISABLED"


def test_07_reset_password_clears_same_user_cookie_and_preserves_unrelated_user() -> None:
    db = InMemoryResetDb()
    user = db.add_user("cookie@example.com")
    unrelated = db.add_user("unrelated@example.com")
    raw_sess = generate_session_token()
    sess = db.add_session(user, raw_sess)
    raw_unrelated = generate_session_token()
    sess_unrelated = db.add_session(unrelated, raw_unrelated)

    raw_tok_1 = generate_action_token()
    db.add_token(user.id, raw_tok_1)
    raw_tok_2 = generate_action_token()
    db.add_token(user.id, raw_tok_2)

    client, settings, app = setup_reset_test_app(db)
    signing_key = get_csrf_signing_key(settings)

    # 1. Resetting user B's password with unrelated user A's active cookie preserves user A's cookie
    other_csrf = generate_session_csrf_token(
        session_token_hash=sess_unrelated.token_hash, secret_key=signing_key
    )
    other_client = TestClient(app)
    other_client.cookies.set(settings.session_cookie_name, raw_unrelated)
    r_other = other_client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_tok_1, "new_password": "NewStrongPassword456!"},
        headers={
            "Origin": str(settings.frontend_origin).rstrip("/"),
            "X-CSRF-Token": other_csrf,
        },
    )
    assert r_other.status_code == 200
    assert settings.session_cookie_name not in r_other.headers.get("set-cookie", "")
    assert sess_unrelated.revoked_at is None

    # 2. Issue fresh token for user, then reset with user's OWN cookie -> cookie IS cleared
    raw_tok_3 = generate_action_token()
    db.add_token(user.id, raw_tok_3)
    sess.revoked_at = None
    sess_csrf = generate_session_csrf_token(
        session_token_hash=sess.token_hash, secret_key=signing_key
    )
    client.cookies.set(settings.session_cookie_name, raw_sess)
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_tok_3, "new_password": "NewStrongPassword789!"},
        headers={"X-CSRF-Token": sess_csrf},
    )
    assert resp.status_code == 200
    set_cookie = resp.headers.get("set-cookie", "")
    assert settings.session_cookie_name in set_cookie
    assert "Max-Age=0" in set_cookie or "expires=" in set_cookie.lower()

    # A revoked cookie with valid anonymous CSRF can complete reset and is cleared.
    stale_token = generate_action_token()
    db.add_token(user.id, stale_token)
    client.cookies.set(settings.session_cookie_name, raw_sess)
    stale_reply = client.post(
        "/api/v1/auth/reset-password",
        json={"token": stale_token, "new_password": "FreshPassword789!"},
    )
    assert stale_reply.status_code == 200
    assert "Max-Age=0" in stale_reply.headers["set-cookie"]


def test_08_transport_boundaries_get_405_and_disabled_404() -> None:
    db = InMemoryResetDb()
    user = db.add_user("transport@example.com")
    raw_tok = generate_action_token()
    tok = db.add_token(user.id, raw_tok)
    raw_sess = generate_session_token()
    sess = db.add_session(user, raw_sess)
    orig_activity = sess.last_activity_at

    client, settings, app = setup_reset_test_app(db)
    https_client = TestClient(app, base_url="https://testserver")

    # GET does not consume token
    r_get = https_client.get(f"/api/v1/auth/reset-password?token={raw_tok}")
    assert r_get.status_code == 405
    assert tok.used_at is None

    # Native insecure HTTP rejected
    assert (
        client.post(
            "/api/v1/auth/forgot-password",
            json={"email": "transport@example.com"},
            headers={"X-Client-Type": "native", "Content-Type": "application/json"},
        ).status_code
        == 403
    )

    # Native with browser Origin rejected
    assert (
        https_client.post(
            "/api/v1/auth/forgot-password",
            json={"email": "transport@example.com"},
            headers={
                "X-Client-Type": "native",
                "Origin": "https://app.dormiostay.com",
                "Content-Type": "application/json",
            },
        ).status_code
        == 403
    )

    # Mixed cookie + Bearer rejected
    assert (
        https_client.post(
            "/api/v1/auth/reset-password",
            json={"token": raw_tok, "new_password": "NewStrongPassword456!"},
            headers={"Authorization": f"Bearer {raw_sess}"},
            cookies={settings.session_cookie_name: raw_sess},
        ).json()["error"]["code"]
        == "AMBIGUOUS_CREDENTIALS"
    )

    # Validated Bearer over HTTPS on ACTION_PATH succeeds without refreshing session activity
    r_bearer_fp = https_client.post(
        "/api/v1/auth/forgot-password",
        json={"email": "transport@example.com"},
        headers={"Authorization": f"Bearer {raw_sess}"},
    )
    assert r_bearer_fp.status_code == 200
    assert sess.last_activity_at == orig_activity

    # Issue a fresh token and confirm Native HTTPS JSON pre-auth succeeds without CSRF
    raw_tok2 = generate_action_token()
    db.add_token(user.id, raw_tok2)
    r_native = https_client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_tok2, "new_password": "NewStrongPassword456!"},
        headers={"X-Client-Type": "native", "Content-Type": "application/json"},
    )
    assert r_native.status_code == 200

    # Disabled auth returns 404 NOT_FOUND and omits routes from OpenAPI
    db2 = InMemoryResetDb()
    disabled_settings = create_test_settings(auth_enabled=False)
    disabled_client, _, _ = setup_reset_test_app(db2, settings=disabled_settings)
    r_fp_dis = disabled_client.post("/api/v1/auth/forgot-password", json={"email": "a@b.com"})
    assert r_fp_dis.status_code == 404
    assert r_fp_dis.json()["error"]["code"] == "NOT_FOUND"
    r_rp_dis = disabled_client.post(
        "/api/v1/auth/reset-password",
        json={"token": raw_tok2, "new_password": "NewStrongPassword456!"},
    )
    assert r_rp_dis.status_code == 404
    assert r_rp_dis.json()["error"]["code"] == "NOT_FOUND"
    spec = disabled_client.get("/openapi.json").json()
    assert not any("/auth/" in p for p in spec["paths"])


def test_09_sqlalchemy_atomic_commit_rollback_and_race() -> None:
    """Verify genuine SQLAlchemy transaction commit/rollback and populate_existing race."""
    from sqlalchemy import text as sa_text

    engine = create_engine("sqlite:///:memory:")
    with engine.begin() as conn:
        conn.execute(
            sa_text(
                """
                CREATE TABLE users (
                    id CHAR(32) PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    role TEXT NOT NULL,
                    status TEXT NOT NULL,
                    email_verified_at DATETIME,
                    failed_login_count INTEGER DEFAULT 0 NOT NULL,
                    locked_until DATETIME,
                    last_login_at DATETIME,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
                )
                """
            )
        )
        conn.execute(
            sa_text(
                """
                CREATE TABLE password_reset_tokens (
                    id CHAR(32) PRIMARY KEY,
                    user_id CHAR(32) NOT NULL,
                    token_hash TEXT NOT NULL UNIQUE,
                    expires_at DATETIME NOT NULL,
                    used_at DATETIME,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
                )
                """
            )
        )
        conn.execute(
            sa_text(
                """
                CREATE TABLE user_sessions (
                    id CHAR(32) PRIMARY KEY,
                    user_id CHAR(32) NOT NULL,
                    token_hash TEXT NOT NULL UNIQUE,
                    last_activity_at DATETIME NOT NULL,
                    expires_at DATETIME NOT NULL,
                    absolute_expires_at DATETIME NOT NULL,
                    revoked_at DATETIME,
                    revocation_reason TEXT,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
                )
                """
            )
        )
        # Deliberately retain the pre-0004 schema for ordinary-account compatibility.
    sm = sessionmaker(bind=engine, expire_on_commit=False)

    class SqliteAsyncSession:
        def __init__(self, sync_s: Session) -> None:
            self._s = sync_s

        def add(self, obj: Any) -> None:
            self._s.add(obj)

        async def execute(self, stmt: Any) -> Any:
            return self._s.execute(stmt)

        async def flush(self) -> None:
            self._s.flush()

        async def commit(self) -> None:
            self._s.commit()

        async def rollback(self) -> None:
            self._s.rollback()

    user_id = uuid4()
    raw_tok = generate_action_token()
    tok_hash = hash_action_token(raw_tok)
    now = datetime.now(UTC)

    with sm() as s1:
        s1.add(
            User(
                id=user_id,
                email="sql@example.com",
                password_hash=hash_password("OldPassword123!"),
                role="tenant",
                status="active",
                email_verified_at=now,
            )
        )
        s1.add(
            PasswordResetToken(
                id=uuid4(),
                user_id=user_id,
                token_hash=tok_hash,
                expires_at=now + timedelta(minutes=30),
            )
        )
        s1.add(
            UserSession(
                id=uuid4(),
                user_id=user_id,
                token_hash=hash_session_token(generate_session_token()),
                last_activity_at=now,
                expires_at=now + timedelta(minutes=30),
                absolute_expires_at=now + timedelta(days=14),
            )
        )
        s1.commit()

    async def _run() -> None:
        # 1. Rollback on failure leaves token unused, password unchanged, session active
        with sm() as s2:
            as2: Any = SqliteAsyncSession(s2)
            with patch(
                "app.services.auth_service.revoke_all_sessions",
                side_effect=RuntimeError("Simulated failure"),
            ):
                with pytest.raises(RuntimeError, match="Simulated failure"):
                    try:
                        await auth_service.reset_password(as2, raw_tok, "NewStrongPassword456!")
                    except Exception:
                        await as2.rollback()
                        raise

        with sm() as s3:
            tok_db = s3.execute(
                select(PasswordResetToken).where(PasswordResetToken.token_hash == tok_hash)
            ).scalar_one()
            assert tok_db.used_at is None
            u_db = s3.execute(select(User).where(User.id == user_id)).scalar_one()
            assert verify_password("OldPassword123!", u_db.password_hash)
            sess_db = s3.execute(
                select(UserSession).where(UserSession.user_id == user_id)
            ).scalar_one()
            assert sess_db.revoked_at is None

        # 2. Simulate losing race where ORM identity map had a stale unconsumed token
        #    even though another writer already marked it used -> populate_existing reads fresh DB!
        with sm() as s4, sm() as s_other:
            as4: Any = SqliteAsyncSession(s4)
            # Load stale token into s4 identity map first
            stale = await password_reset_repo.get_reset_token_by_hash(as4, tok_hash)
            assert stale is not None and stale.used_at is None

            # Concurrent session consumes the token in DB
            as_other: Any = SqliteAsyncSession(s_other)
            await auth_service.reset_password(as_other, raw_tok, "WinnerPassword123!")
            await user_repo.update_user_status(as_other, user_id, "suspended")
            await as_other.commit()

            # Force a stale initial read. The post-lock refresh must precede status disclosure.
            orig_get = password_reset_repo.get_reset_token_by_hash

            async def _first_stale_then_fresh(
                sess: Any, th: str, *, populate_existing: bool = False
            ) -> PasswordResetToken | None:
                if not populate_existing:
                    return stale
                return await orig_get(sess, th, populate_existing=True)

            with patch.object(
                password_reset_repo,
                "get_reset_token_by_hash",
                side_effect=_first_stale_then_fresh,
            ):
                with pytest.raises(AppError) as exc_info:
                    await auth_service.reset_password(as4, raw_tok, "LoserPassword456!")
                assert exc_info.value.code == "TOKEN_ALREADY_USED"

    asyncio.run(_run())


def test_10_t11_pg_junit_enforcement_checker(tmp_path: Any) -> None:
    """Verify check_t06_pg_junit --suite t11 enforces all 3 mandatory T-11 PG identities."""
    from scripts.check_t06_pg_junit import (
        EXPECTED_T11_POSTGRES_MODULE,
        EXPECTED_T11_POSTGRES_TESTS,
        main,
        validate_t11_pg_junit,
    )

    env = {
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_URL": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_t03_test_ci",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
    }
    cases = "".join(
        f'<testcase classname="{EXPECTED_T11_POSTGRES_MODULE}" name="{name}" time="0.1"/>'
        for name in EXPECTED_T11_POSTGRES_TESTS
    )
    xml_ok = tmp_path / "ok.xml"
    n_tests = len(EXPECTED_T11_POSTGRES_TESTS)
    xml_ok.write_text(
        f'<testsuite tests="{n_tests}" errors="0" failures="0" skipped="0">{cases}</testsuite>',
        encoding="utf-8",
    )
    total, verified = validate_t11_pg_junit(xml_ok, env=env)
    assert total == 3
    assert len(verified) == 3

    xml_skip = tmp_path / "skip.xml"
    xml_skip.write_text(
        '<testsuite tests="3" errors="0" failures="0" skipped="1">'
        f'<testcase classname="{EXPECTED_T11_POSTGRES_MODULE}" '
        f'name="{EXPECTED_T11_POSTGRES_TESTS[0]}"><skipped/></testcase>'
        "</testsuite>",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="skipped"):
        validate_t11_pg_junit(xml_skip, env=env)

    # Reject missing opt-in, unsafe DB target, wrong runtime role, wrong module, duplicate, error
    with pytest.raises(ValueError, match="T06_POSTGRES_TEST"):
        validate_t11_pg_junit(xml_ok, env={**env, "T06_POSTGRES_TEST": "0"})
    with pytest.raises(ValueError, match="safe disposable"):
        validate_t11_pg_junit(
            xml_ok,
            env={**env, "TEST_DATABASE_URL": "postgresql+asyncpg://dormiostay_app:pw@neon.tech/db"},
        )
    with pytest.raises(ValueError, match="restricted runtime user"):
        validate_t11_pg_junit(
            xml_ok,
            env={
                **env,
                "TEST_DATABASE_URL": "postgresql+asyncpg://neondb_owner:pw@localhost:5432/dormiostay_t03_test_ci",
            },
        )
    xml_wrong_mod = tmp_path / "wrong_mod.xml"
    xml_wrong_mod.write_text(
        '<testsuite tests="1" errors="0" failures="0" skipped="0">'
        f'<testcase classname="tests.wrong" name="{EXPECTED_T11_POSTGRES_TESTS[0]}"/>'
        "</testsuite>",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="Unexpected or mismatched"):
        validate_t11_pg_junit(xml_wrong_mod, env=env)

    xml_dup = tmp_path / "dup.xml"
    t_name = EXPECTED_T11_POSTGRES_TESTS[0]
    dup_case = f'<testcase classname="{EXPECTED_T11_POSTGRES_MODULE}" name="{t_name}"/>'
    xml_dup.write_text(
        f'<testsuite tests="2" errors="0" failures="0" skipped="0">{dup_case}{dup_case}'
        "</testsuite>",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="Duplicate"):
        validate_t11_pg_junit(xml_dup, env=env)

    xml_bad_count = tmp_path / "bad_count.xml"
    xml_bad_count.write_text(
        f'<testsuite tests="99" errors="0" failures="0" skipped="0">{cases}</testsuite>',
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="Contradictory"):
        validate_t11_pg_junit(xml_bad_count, env=env)

    with patch.dict("os.environ", env, clear=False):
        assert main(["--suite", "t11", str(xml_ok)]) == 0
        assert main(["--suite", "t11", str(xml_skip)]) == 1

    # Ensure EXPECTED_T11_POSTGRES_TESTS matches actual async def test_* in integration file
    import ast
    from pathlib import Path

    pg_file = (
        Path(__file__).resolve().parents[1] / "integration" / "test_t11_password_reset_postgres.py"
    )
    tree = ast.parse(pg_file.read_text(encoding="utf-8"))
    actual_names = tuple(
        f"{node.name}[asyncio]"
        for node in tree.body
        if isinstance(node, ast.AsyncFunctionDef) and node.name.startswith("test_pg_t11_")
    )
    assert actual_names == EXPECTED_T11_POSTGRES_TESTS
