"""Offline unit and HTTP security tests for T-13 Admin Bootstrap and TOTP MFA."""

from __future__ import annotations

import asyncio
import base64
from collections.abc import AsyncIterator, Iterator
from contextlib import ExitStack, asynccontextmanager, contextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import clear_in_memory_rate_limits_sync
from app.core.security import generate_session_token, hash_password, hash_session_token
from app.core.totp import (
    build_totp_uri,
    compute_totp_code,
    decrypt_totp_secret,
    encrypt_totp_secret,
    generate_recovery_codes,
    generate_totp_secret,
    hash_recovery_code,
    verify_totp_code,
)
from app.db.models import (
    AuditLog,
    User,
    UserSession,
)
from app.db.models.admin_mfa import AdminMfa, AdminMfaChallenge, AdminRecoveryCode
from app.db.session import get_session, get_session_factory
from app.main import create_app


def _test_settings(
    *, auth_enabled: bool = True, totp_key: str = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_t03_test_ci",
        frontend_origin=AnyHttpUrl("http://localhost:3000"),
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="T13-Unit-Test-Csrf-Secret-Key-At-Least-32-Chars!",
        totp_encryption_key=totp_key,
    )


def test_totp_crypto_aad_replay_and_recovery_codes() -> None:
    settings = _test_settings()
    uid1, uid2 = uuid4(), uuid4()
    secret = generate_totp_secret()
    enc = encrypt_totp_secret(secret, uid1, settings)
    assert decrypt_totp_secret(enc, uid1, settings) == secret

    assert encrypt_totp_secret(secret, uid1, settings) != enc
    tampered = bytearray(base64.urlsafe_b64decode(enc[3:]))
    tampered[-1] ^= 1
    with pytest.raises(ValueError, match="authenticate"):
        decrypt_totp_secret("v1:" + base64.urlsafe_b64encode(tampered).decode(), uid1, settings)
    with pytest.raises(ValueError):
        _test_settings(totp_key="arbitrary text which is not a random AES key")
    # Cross-user AAD binding prevents transplanting encrypted secret
    with pytest.raises(ValueError, match="authenticate"):
        decrypt_totp_secret(enc, uid2, settings)

    # Missing TOTP_ENCRYPTION_KEY fails closed
    no_key_settings = _test_settings(totp_key="")
    with pytest.raises(AppError) as exc_info:
        encrypt_totp_secret(secret, uid1, no_key_settings)
    assert exc_info.value.code == "MFA_NOT_CONFIGURED"
    assert exc_info.value.status_code == 503

    # RFC 6238 +/- 1 step tolerance and replay prevention
    now = datetime(2026, 12, 3, 12, 0, 15, tzinfo=UTC)
    step = int(now.timestamp()) // 30
    code_prev = compute_totp_code(secret, step - 1)
    code_curr = compute_totp_code(secret, step)
    uri = build_totp_uri(secret, "admin@dormiostay.in")
    assert "otpauth://totp/DormioStay:admin%40dormiostay.in" in uri
    assert secret in uri

    matched_prev = verify_totp_code(secret, code_prev, now=now, last_used_step=None, window=1)
    assert matched_prev == step - 1
    assert verify_totp_code(secret, code_prev, now=now, last_used_step=step - 1, window=1) is None
    matched_curr = verify_totp_code(secret, code_curr, now=now, last_used_step=step - 1, window=1)
    assert matched_curr == step
    assert verify_totp_code(secret, code_curr, now=now, last_used_step=step, window=1) is None

    # RFC 6238 Appendix B, SHA-1 at Unix second 59, truncated to six digits.
    assert compute_totp_code("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1) == "287082"
    assert verify_totp_code(secret, "１２３４５６", now=now) is None
    codes = generate_recovery_codes()
    assert len(codes) == 10
    assert len(set(codes)) == 10
    assert hash_recovery_code(codes[0] + "!") != hash_recovery_code(codes[0])
    assert hash_recovery_code(codes[0]) == hash_recovery_code(codes[0].replace("-", "").lower())


def test_disabled_auth_hides_admin_mfa_routes_and_openapi() -> None:
    settings = _test_settings(auth_enabled=False, totp_key="")
    app = create_app(settings=settings)
    client = TestClient(app)

    openapi = client.get("/openapi.json").json()
    assert not any("admin" in p for p in openapi["paths"])

    for ep in (
        "/api/v1/auth/admin/login",
        "/api/v1/auth/admin/mfa/setup",
        "/api/v1/auth/admin/mfa/enable",
        "/api/v1/auth/admin/mfa/verify",
        "/api/v1/auth/admin/mfa/recovery-codes/regenerate",
    ):
        assert client.post(ep, json={}).status_code == 404
    assert client.get("/api/v1/auth/admin/session").status_code == 404


def test_get_session_rejects_unverified_admin_role_on_request_state() -> None:
    async def _run() -> None:
        settings = _test_settings()
        mock_factory = MagicMock()
        mock_app = MagicMock()
        mock_app.state = MagicMock(settings=settings)

        req = MagicMock(spec=Request)
        req.app = mock_app
        admin_user = User(
            id=uuid4(), email="a@d.in", password_hash="x", role="admin", status="active"
        )
        unverified_sess = UserSession(
            id=uuid4(),
            user_id=admin_user.id,
            token_hash="a" * 64,
            last_activity_at=datetime.now(UTC),
            expires_at=datetime.now(UTC) + timedelta(minutes=15),
            absolute_expires_at=datetime.now(UTC) + timedelta(hours=8),
            mfa_verified_at=None,
        )
        req.state = MagicMock(
            role="admin",
            auth_transport="web",
            user=admin_user,
            user_session=unverified_sess,
            user_id=admin_user.id,
        )

        with patch("app.db.session.get_session_factory", return_value=mock_factory):
            with pytest.raises(ValueError, match="Invalid or privileged role"):
                gen = get_session(req)
                await gen.__anext__()

    asyncio.run(_run())


class _InMemoryMfaStore:
    def __init__(self) -> None:
        self.users: dict[UUID, User] = {}
        self.sessions: dict[UUID, UserSession] = {}
        self.mfa: dict[UUID, AdminMfa] = {}
        self.challenges: dict[UUID, AdminMfaChallenge] = {}
        self.recovery_codes: list[AdminRecoveryCode] = []
        self.audit_logs: list[AuditLog] = []

    def add_user(self, email: str, password: str, role: str) -> User:
        now = datetime.now(UTC)
        u = User(
            id=uuid4(),
            email=email.lower(),
            password_hash=hash_password(password),
            role=role,
            status="active",
            email_verified_at=now,
            failed_login_count=0,
            created_at=now,
            updated_at=now,
        )
        self.users[u.id] = u
        return u


def _csrf_headers(client: TestClient, origin: str = "http://localhost:3000") -> dict[str, str]:
    r = client.get("/api/v1/auth/csrf")
    assert r.status_code == 200
    token = r.json()["token"]
    return {"Origin": origin, "X-CSRF-Token": token}


_ADMIN_EMAIL = "admin@dormiostay.in"
_ADMIN_PASSWORD = "AdminStrongPass#2026"


@contextmanager
def _mfa_app(store: _InMemoryMfaStore) -> Iterator[tuple[FastAPI, Settings]]:
    """The real application, with its repositories answered from `store`."""
    clear_in_memory_rate_limits_sync()
    settings = _test_settings()

    app: FastAPI = create_app(settings=settings)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session_factory] = lambda: MagicMock()

    mock_sess = AsyncMock(spec=AsyncSession)
    app.dependency_overrides[get_session] = lambda: mock_sess
    mock_sess.add = MagicMock(
        side_effect=lambda obj: store.audit_logs.append(obj) if isinstance(obj, AuditLog) else None
    )
    mock_sess.flush = AsyncMock()

    @asynccontextmanager
    async def _noop_tx(*args: Any, **kwargs: Any) -> AsyncIterator[AsyncSession]:
        yield mock_sess

    async def _get_by_email(_s: Any, email: str) -> User | None:
        return next((u for u in store.users.values() if u.email == email.strip().lower()), None)

    async def _get_by_id(_s: Any, uid: UUID) -> User | None:
        return store.users.get(uid)

    async def _update_login_success(_s: Any, uid: UUID, dt: datetime) -> None:
        if uid in store.users:
            store.users[uid].failed_login_count = 0
            store.users[uid].last_login_at = dt

    async def _create_session(
        session: Any,
        user_id: UUID,
        token_hash: str,
        expires_at: datetime,
        absolute_expires_at: datetime,
        created_at: datetime | None = None,
        mfa_verified_at: datetime | None = None,
    ) -> UserSession:
        _ = session
        us = UserSession(
            id=uuid4(),
            user_id=user_id,
            token_hash=token_hash,
            last_activity_at=created_at or datetime.now(UTC),
            expires_at=expires_at,
            absolute_expires_at=absolute_expires_at,
            mfa_verified_at=mfa_verified_at,
        )
        store.sessions[us.id] = us
        return us

    async def _get_sess_user(_s: Any, token_hash: str) -> tuple[UserSession, User] | None:
        for us in store.sessions.values():
            if us.token_hash == token_hash:
                return us, store.users[us.user_id]
        return None

    async def _revoke_sess(
        session: Any, session_id: UUID, revoked_at: datetime, reason: str = "logout"
    ) -> None:
        _ = session
        if session_id in store.sessions:
            store.sessions[session_id].revoked_at = revoked_at
            store.sessions[session_id].revocation_reason = reason

    async def _revoke_all(_s: Any, user_id: UUID, now: datetime, reason: str) -> int:
        n = 0
        for us in store.sessions.values():
            if us.user_id == user_id and us.revoked_at is None:
                us.revoked_at = now
                us.revocation_reason = reason
                n += 1
        return n

    async def _get_mfa(_s: Any, uid: UUID, *, for_update: bool = False) -> AdminMfa | None:
        _ = for_update
        return store.mfa.get(uid)

    async def _stage_mfa(_s: Any, uid: UUID, pending: str, token_hash: str) -> AdminMfa:
        rec = store.mfa.get(uid)
        if rec is None:
            rec = AdminMfa(id=uuid4(), user_id=uid, pending_encrypted_totp_secret=pending)
            store.mfa[uid] = rec
        else:
            rec.pending_encrypted_totp_secret = pending
        rec.pending_token_hash = token_hash
        return rec

    async def _activate_mfa(
        _s: Any,
        rec: AdminMfa,
        *,
        encrypted_totp_secret: str,
        enabled_at: datetime,
        last_used_step: int,
    ) -> AdminMfa:
        rec.encrypted_totp_secret = encrypted_totp_secret
        rec.pending_encrypted_totp_secret = None
        rec.enabled_at = enabled_at
        rec.last_used_step = last_used_step
        return rec

    async def _update_step(_s: Any, uid: UUID, step: int) -> None:
        if uid in store.mfa:
            store.mfa[uid].last_used_step = step

    async def _create_ch(
        _s: Any, *, user_id: UUID, token_hash: str, purpose: str, expires_at: datetime
    ) -> AdminMfaChallenge:
        ch = AdminMfaChallenge(
            id=uuid4(),
            user_id=user_id,
            token_hash=token_hash,
            purpose=purpose,
            expires_at=expires_at,
        )
        store.challenges[ch.id] = ch
        return ch

    async def _get_ch(_s: Any, token_hash: str) -> AdminMfaChallenge | None:
        return next((c for c in store.challenges.values() if c.token_hash == token_hash), None)

    async def _consume_ch(_s: Any, ch_id: UUID, dt: datetime) -> bool:
        ch = store.challenges.get(ch_id)
        if ch and ch.consumed_at is None:
            ch.consumed_at = dt
            return True
        return False

    async def _inv_ch(_s: Any, uid: UUID, dt: datetime) -> None:
        for ch in store.challenges.values():
            if ch.user_id == uid and ch.consumed_at is None:
                ch.consumed_at = dt

    async def _inv_rec(_s: Any, uid: UUID, dt: datetime) -> None:
        for rc in store.recovery_codes:
            if rc.user_id == uid and rc.used_at is None:
                rc.used_at = dt

    async def _create_rec(_s: Any, uid: UUID, hashes: list[str]) -> None:
        for h in hashes:
            store.recovery_codes.append(AdminRecoveryCode(id=uuid4(), user_id=uid, code_hash=h))

    async def _consume_rec(_s: Any, uid: UUID, code_hash: str, dt: datetime) -> bool:
        for rc in store.recovery_codes:
            if rc.user_id == uid and rc.code_hash == code_hash and rc.used_at is None:
                rc.used_at = dt
                return True
        return False

    async def _owner(s: Any, token_hash: str) -> UUID | None:
        challenge = await _get_ch(s, token_hash)
        return challenge.user_id if challenge else None

    async def _live(s: Any, token_hash: str, *, idle_minutes: int | None = None) -> User | None:
        row = await _get_sess_user(s, token_hash)
        return row[1] if row and row[0].mfa_verified_at and not row[0].revoked_at else None

    patches: list[Any] = [
        patch("app.db.repositories.admin_mfa_repo.challenge_owner", _owner),
        patch("app.db.repositories.admin_mfa_repo.lock_admin_web_session", _live),
        patch("app.core.permissions.verified_transaction", _noop_tx),
        patch("app.db.session.verified_transaction", _noop_tx),
        patch("app.core.csrf.verified_transaction", _noop_tx),
        patch("app.api.v1.auth.verified_transaction", _noop_tx),
        patch("app.api.deps.verified_transaction", _noop_tx),
        patch("app.services.auth_service.verified_transaction", _noop_tx),
        patch("app.services.admin_mfa_service.verified_transaction", _noop_tx),
        patch("app.services.admin_mfa_service.set_session_identity", AsyncMock()),
        patch("app.db.session.set_session_identity", AsyncMock()),
        patch("app.services.admin_mfa_service.user_repo.get_user_by_email_ci", _get_by_email),
        patch("app.services.admin_mfa_service.user_repo.get_user_by_id_for_update", _get_by_id),
        patch(
            "app.services.admin_mfa_service.user_repo.update_login_success", _update_login_success
        ),
        patch("app.services.admin_mfa_service.session_repo.create_session", _create_session),
        patch(
            "app.services.auth_service.session_repo.get_session_with_user_by_token_hash",
            _get_sess_user,
        ),
        patch("app.services.auth_service.session_repo.revoke_session", _revoke_sess),
        patch("app.services.auth_service.session_repo.revoke_all_user_sessions", _revoke_all),
        patch(
            "app.services.auth_service.session_repo.update_session_activity",
            AsyncMock(return_value=True),
        ),
        patch("app.services.admin_mfa_service.admin_mfa_repo.get_admin_mfa_by_user_id", _get_mfa),
        patch(
            "app.services.admin_mfa_service.admin_mfa_repo.stage_pending_totp_secret", _stage_mfa
        ),
        patch("app.services.admin_mfa_service.admin_mfa_repo.activate_totp_secret", _activate_mfa),
        patch("app.services.admin_mfa_service.admin_mfa_repo.update_last_used_step", _update_step),
        patch("app.services.admin_mfa_service.admin_mfa_repo.create_challenge", _create_ch),
        patch(
            "app.services.admin_mfa_service.admin_mfa_repo.get_challenge_by_token_hash_for_update",
            _get_ch,
        ),
        patch("app.services.admin_mfa_service.admin_mfa_repo.consume_challenge", _consume_ch),
        patch("app.services.admin_mfa_service.admin_mfa_repo.invalidate_user_challenges", _inv_ch),
        patch("app.db.repositories.admin_mfa_repo.invalidate_user_challenges", _inv_ch),
        patch(
            "app.services.admin_mfa_service.admin_mfa_repo.invalidate_unused_recovery_codes",
            _inv_rec,
        ),
        patch("app.services.admin_mfa_service.admin_mfa_repo.create_recovery_codes", _create_rec),
        patch("app.services.admin_mfa_service.admin_mfa_repo.consume_recovery_code", _consume_rec),
    ]
    with ExitStack() as stack:
        for p in patches:
            stack.enter_context(p)
        yield app, settings


def test_full_web_admin_mfa_enrollment_verify_recovery_rotation_and_rate_limit() -> None:
    store = _InMemoryMfaStore()
    admin_email, admin_pwd = _ADMIN_EMAIL, _ADMIN_PASSWORD
    tenant_email = "tenant@dormiostay.in"
    store.add_user(admin_email, admin_pwd, "admin")
    store.add_user(tenant_email, admin_pwd, "tenant")
    with _mfa_app(store) as (app, settings):
        client = TestClient(app)
        hdrs = _csrf_headers(client)

        for suffix, body in (
            ("login", {"email": admin_email, "password": admin_pwd}),
            ("mfa/setup", {}),
            ("mfa/enable", {"code": "123456"}),
            ("mfa/verify", {"code": "123456"}),
            ("mfa/recovery-codes/regenerate", {"current_password": admin_pwd}),
        ):
            url = "/api/v1/auth/admin/" + suffix
            for invalid in (
                {"Origin": "http://localhost:3000"},
                {**hdrs, "Origin": "https://other.invalid"},
                [*hdrs.items(), ("Origin", hdrs["Origin"])],
            ):
                assert client.post(url, json=body, headers=invalid).status_code == 403
        assert not store.sessions and not store.challenges
        # 1. Tenant & native rejected
        r_ten = client.post(
            "/api/v1/auth/admin/login",
            json={"email": tenant_email, "password": admin_pwd},
            headers=hdrs,
        )
        assert r_ten.status_code == 403
        assert r_ten.json()["error"]["code"] == "FORBIDDEN_ROLE"

        r_nat = client.post(
            "/api/v1/auth/admin/login",
            json={"email": admin_email, "password": admin_pwd},
            headers={"Origin": "http://localhost:3000", "X-Client-Type": "native"},
        )
        assert r_nat.status_code == 403
        assert r_nat.json()["error"]["code"] == "ADMIN_NATIVE_ACCESS_DISALLOWED"

        # 2. Admin login issues pre-MFA challenge cookie (not session cookie)
        r_login = client.post(
            "/api/v1/auth/admin/login",
            json={"email": admin_email, "password": admin_pwd},
            headers=hdrs,
        )
        assert r_login.status_code == 200
        assert r_login.json()["mfa_required"] is True
        assert r_login.json()["mfa_enrolled"] is False
        assert settings.admin_mfa_challenge_cookie_name in client.cookies
        assert settings.session_cookie_name not in client.cookies
        assert client.get("/api/v1/auth/admin/session").status_code == 401

        # 3. Enrollment setup + invalid code rejection + valid enable
        r_setup = client.post("/api/v1/auth/admin/mfa/setup", json={}, headers=hdrs)
        assert r_setup.status_code == 200
        assert "no-store" in r_setup.headers.get("Cache-Control", "")
        secret1 = r_setup.json()["secret"]

        assert (
            client.post(
                "/api/v1/auth/admin/mfa/enable", json={"code": "invalid"}, headers=hdrs
            ).status_code
            == 401
        )

        step_now = int(datetime.now(UTC).timestamp()) // 30
        code1 = compute_totp_code(secret1, step_now)
        r_enable = client.post("/api/v1/auth/admin/mfa/enable", json={"code": code1}, headers=hdrs)
        assert r_enable.status_code == 200
        recovery_codes = r_enable.json()["recovery_codes"]
        assert len(recovery_codes) == 10
        assert settings.session_cookie_name in client.cookies

        hdrs_sess = _csrf_headers(client)
        assert client.get("/api/v1/auth/admin/session").status_code == 200

        # 4. Logout & re-login: TOTP replay rejected, recovery code works once
        assert client.post("/api/v1/auth/logout", headers=hdrs_sess).status_code == 200
        hdrs_anon = _csrf_headers(client)
        r_login2 = client.post(
            "/api/v1/auth/admin/login",
            json={"email": admin_email, "password": admin_pwd},
            headers=hdrs_anon,
        )
        assert r_login2.status_code == 200
        assert r_login2.json()["mfa_enrolled"] is True

        assert (
            client.post(
                "/api/v1/auth/admin/mfa/verify", json={"code": code1}, headers=hdrs_anon
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/api/v1/auth/admin/mfa/verify",
                json={"code": recovery_codes[0]},
                headers=hdrs_anon,
            ).status_code
            == 200
        )
        assert client.get("/api/v1/auth/admin/session").status_code == 200

        # 5. Stricter admin login rate limit (3rd login triggers 429 fallback limit=2)
        hdrs_sess2 = _csrf_headers(client)
        assert client.post("/api/v1/auth/logout", headers=hdrs_sess2).status_code == 200
        hdrs_anon2 = _csrf_headers(client)
        r_rl = client.post(
            "/api/v1/auth/admin/login",
            json={"email": admin_email, "password": admin_pwd},
            headers=hdrs_anon2,
        )
        assert r_rl.status_code == 429
        assert "Retry-After" in r_rl.headers


_SIGN_IN_STEPS: dict[str, dict[str, str]] = {
    "login": {"email": _ADMIN_EMAIL, "password": _ADMIN_PASSWORD},
    "mfa/setup": {},
    "mfa/enable": {"code": "123456"},
    "mfa/verify": {"code": "123456"},
}
_DEAD = ("idle_expired", "absolute_expired", "revoked", "deleted", "empty")


def _session_cookie(store: _InMemoryMfaStore, user: User, state: str) -> str:
    """The cookie value of a session of `user` in the given state."""
    raw, now = generate_session_token(), datetime.now(UTC)
    past, later = now - timedelta(minutes=1), now + timedelta(minutes=10)
    if state == "empty":
        return ""
    if state != "deleted":
        row = UserSession(
            id=uuid4(),
            user_id=user.id,
            token_hash=hash_session_token(raw),
            last_activity_at=now,
            expires_at=past if state == "idle_expired" else later,
            absolute_expires_at=past if state == "absolute_expired" else later,
            revoked_at=past if state == "revoked" else None,
            mfa_verified_at=now if user.role == "admin" else None,
        )
        store.sessions[row.id] = row
    return raw


def _browser(app: FastAPI, settings: Settings, **cookies: str) -> TestClient:
    """A browser that holds `session` and `challenge` cookies, as this host would have set them."""
    names = {
        "session": settings.session_cookie_name,
        "challenge": settings.admin_mfa_challenge_cookie_name,
    }
    client = TestClient(app, raise_server_exceptions=False)
    for kind, value in cookies.items():
        client.cookies.set(names[kind], value, domain="testserver.local", path="/")
    return client


def _changes_session_cookie(response: Any, settings: Settings) -> bool:
    return any(
        header.startswith(f"{settings.session_cookie_name}=")
        for header in response.headers.get_list("set-cookie")
    )


def _code(response: Any) -> str:
    return str(response.json()["error"]["code"])


@pytest.mark.parametrize("state", _DEAD)
@pytest.mark.parametrize("role", ["tenant", "admin"])
def test_dead_session_cookie_does_not_block_admin_sign_in(role: str, state: str) -> None:
    store = _InMemoryMfaStore()
    admin = store.add_user(_ADMIN_EMAIL, _ADMIN_PASSWORD, "admin")
    tenant = store.add_user("tenant@dormiostay.in", _ADMIN_PASSWORD, "tenant")
    with _mfa_app(store) as (app, settings):

        def start() -> tuple[TestClient, str, dict[str, str]]:
            dead = _session_cookie(store, admin if role == "admin" else tenant, state)
            client = _browser(app, settings, session=dead)
            headers = _csrf_headers(client)
            assert headers["X-CSRF-Token"].startswith("anon.")
            return client, dead, headers

        def post(client: TestClient, headers: dict[str, str], step: str, **body: str) -> Any:
            url = f"/api/v1/auth/admin/{step}"
            return client.post(url, json=body or _SIGN_IN_STEPS[step], headers=headers)

        # First sign-in: the challenge, and never the dead cookie, authorizes the enrolment.
        client, dead, headers = start()
        for step in ("login", "mfa/setup"):
            response = post(client, headers, step)
            assert response.status_code == 200, response.text
            assert not _changes_session_cookie(response, settings)
        secret = response.json()["secret"]
        wrong = post(client, headers, "mfa/enable", code="invalid")
        assert (wrong.status_code, _code(wrong)) == (401, "INVALID_MFA_CODE")
        assert not _changes_session_cookie(wrong, settings)
        assert client.cookies.get(settings.session_cookie_name) == dead
        code = compute_totp_code(secret, int(datetime.now(UTC).timestamp()) // 30)
        enabled = post(client, headers, "mfa/enable", code=code)
        assert enabled.status_code == 200, enabled.text
        assert client.cookies.get(settings.session_cookie_name) != dead
        assert client.get("/api/v1/auth/admin/session").status_code == 200

        # A later sign-in over another dead cookie, with the second step.
        clear_in_memory_rate_limits_sync()
        client, dead, headers = start()
        assert post(client, headers, "login").status_code == 200
        wrong = post(client, headers, "mfa/verify", code="AAAA-AAAA-AAAA-AAAA")
        assert (wrong.status_code, _code(wrong)) == (401, "INVALID_MFA_CODE")
        assert not _changes_session_cookie(wrong, settings)
        recovery = enabled.json()["recovery_codes"][0]
        assert post(client, headers, "mfa/verify", code=recovery).status_code == 200
        assert client.cookies.get(settings.session_cookie_name) != dead
        assert client.get("/api/v1/auth/admin/session").status_code == 200


@pytest.mark.parametrize("state", _DEAD)
def test_dead_session_cookie_leaves_the_enrolment_challenge_mandatory(state: str) -> None:
    store = _InMemoryMfaStore()
    admin = store.add_user(_ADMIN_EMAIL, _ADMIN_PASSWORD, "admin")

    def challenge(purpose: str, minutes: int = 5, consumed: bool = False) -> str:
        raw, now = generate_session_token(), datetime.now(UTC)
        row = AdminMfaChallenge(
            id=uuid4(),
            user_id=admin.id,
            token_hash=hash_session_token(raw),
            purpose=purpose,
            expires_at=now + timedelta(minutes=minutes),
            consumed_at=now if consumed else None,
        )
        store.challenges[row.id] = row
        return raw

    with _mfa_app(store) as (app, settings):
        for step in ("mfa/setup", "mfa/enable"):
            for cookies, expected in (
                ({}, "MFA_CHALLENGE_REQUIRED"),
                ({"challenge": "unknown"}, "MFA_CHALLENGE_INVALID"),
                ({"challenge": challenge("login")}, "MFA_CHALLENGE_INVALID"),
                ({"challenge": challenge("enroll", consumed=True)}, "MFA_CHALLENGE_INVALID"),
                ({"challenge": challenge("enroll", minutes=-1)}, "MFA_CHALLENGE_EXPIRED"),
            ):
                clear_in_memory_rate_limits_sync()
                # Even the session of an administrator grants nothing after its end.
                dead = _session_cookie(store, admin, state)
                client = _browser(app, settings, session=dead, **cookies)
                response = client.post(
                    f"/api/v1/auth/admin/{step}",
                    json=_SIGN_IN_STEPS[step],
                    headers=_csrf_headers(client),
                )
                assert (response.status_code, _code(response)) == (401, expected), step
                assert not _changes_session_cookie(response, settings)
        assert not store.mfa


@pytest.mark.parametrize("step", _SIGN_IN_STEPS)
@pytest.mark.parametrize("role", ["tenant", "owner", "admin"])
def test_live_session_still_refuses_admin_sign_in_and_stays_valid(role: str, step: str) -> None:
    store = _InMemoryMfaStore()
    store.add_user(_ADMIN_EMAIL, _ADMIN_PASSWORD, "admin")
    user = store.add_user(f"{role}@example.com", _ADMIN_PASSWORD, role)
    with _mfa_app(store) as (app, settings):
        cookie = _session_cookie(store, user, "live")
        client = _browser(app, settings, session=cookie, challenge="any")
        headers = _csrf_headers(client)
        [row] = store.sessions.values()
        before = (row.last_activity_at, row.expires_at)
        assert headers["X-CSRF-Token"].startswith("sess.")
        anonymous = _csrf_headers(_browser(app, settings))
        for sent in (headers, anonymous):
            response = client.post(
                f"/api/v1/auth/admin/{step}", json=_SIGN_IN_STEPS[step], headers=sent
            )
            assert (response.status_code, _code(response)) == (400, "AMBIGUOUS_CREDENTIALS")
            assert not _changes_session_cookie(response, settings)
        assert row.revoked_at is None and (row.last_activity_at, row.expires_at) == before
        assert _csrf_headers(client)["X-CSRF-Token"].startswith("sess.")
        assert not store.challenges and not store.mfa


@pytest.mark.parametrize("step", _SIGN_IN_STEPS)
def test_admin_sign_in_with_a_session_cookie_fails_closed(step: str) -> None:
    store = _InMemoryMfaStore()
    store.add_user(_ADMIN_EMAIL, _ADMIN_PASSWORD, "admin")
    tenant = store.add_user("tenant@dormiostay.in", _ADMIN_PASSWORD, "tenant")
    url = f"/api/v1/auth/admin/{step}"
    lookup = "app.services.auth_service.session_repo.get_session_with_user_by_token_hash"
    with _mfa_app(store) as (app, settings):

        def refused(client: TestClient, headers: dict[str, str]) -> tuple[int, str]:
            response = client.post(url, json=_SIGN_IN_STEPS[step], headers=headers)
            assert not _changes_session_cookie(response, settings)
            return response.status_code, _code(response)

        live = _browser(app, settings, session=_session_cookie(store, tenant, "live"))
        of_session = _csrf_headers(live)
        for state in _DEAD:
            cookie = _session_cookie(store, tenant, state)
            client = _browser(app, settings, session=cookie, challenge="any")
            good = _csrf_headers(client)
            origin = {"Origin": good["Origin"]}
            of_other_browser = _csrf_headers(_browser(app, settings))
            assert refused(client, origin) == (403, "CSRF_TOKEN_MISSING")
            for token in (of_session, of_other_browser, {"X-CSRF-Token": "forged"}):
                assert refused(client, {**token, **origin}) == (403, "CSRF_TOKEN_INVALID")
            # The Origin comes first: a foreign page learns nothing about the session.
            with patch(lookup, AsyncMock(side_effect=AssertionError("looked up"))):
                foreign = {**good, "Origin": "https://other.invalid"}
                assert refused(client, foreign) == (403, "FORBIDDEN_ORIGIN")
                assert refused(live, foreign) == (403, "FORBIDDEN_ORIGIN")

        # Anything else than a dead session is not taken for one.
        anonymous = _browser(app, settings)
        headers = _csrf_headers(anonymous)
        anonymous.cookies.set(
            settings.session_cookie_name,
            _session_cookie(store, tenant, "live"),
            domain="testserver.local",
            path="/",
        )
        with patch(lookup, AsyncMock(side_effect=RuntimeError("database is down"))):
            assert refused(anonymous, headers) == (500, "INTERNAL_SERVER_ERROR")
        for status in ("suspended", "banned"):
            tenant.status = status
            assert refused(anonymous, headers) == (403, "ACCOUNT_DISABLED")
        assert not store.challenges and not store.mfa


def test_create_admin_script_and_audit_log() -> None:
    from scripts.create_admin import bootstrap_admin

    added: list[Any] = []
    existing: User | None = None

    mock_sess = AsyncMock(spec=AsyncSession)
    mock_sess.add = MagicMock(side_effect=lambda obj: added.append(obj))
    mock_sess.flush = AsyncMock()

    @asynccontextmanager
    async def _sys_tx() -> AsyncIterator[AsyncSession]:
        yield mock_sess

    async def _reserve(_s: Any, _email: str) -> None:
        if existing:
            raise RuntimeError("Administrator already exists.")

    async def _audit(_s: Any, event: AuditLog) -> None:
        added.append(event)

    with (
        patch("scripts.create_admin.bootstrap_transaction", _sys_tx),
        patch("scripts.create_admin.admin_mfa_repo.reserve_initial_admin", _reserve),
        patch("scripts.create_admin.admin_mfa_repo.append_audit", _audit),
    ):
        asyncio.run(bootstrap_admin("rootadmin@dormiostay.in", "AdminBootstrap#2026"))
        assert isinstance(added[0], User)
        assert added[0].role == "admin"
        assert added[0].status == "active"
        assert added[0].email_verified_at is not None
        assert isinstance(added[1], AuditLog)
        assert added[1].action == "admin_bootstrap_created"

        existing = added[0]
        with pytest.raises(RuntimeError, match="already exists"):
            asyncio.run(bootstrap_admin("rootadmin@dormiostay.in", "AdminBootstrap#2026"))


def test_login_rejects_password_changed_by_locked_refresh() -> None:
    from app.db.repositories import admin_mfa_repo, user_repo
    from app.services import admin_mfa_service as mfa

    user = _InMemoryMfaStore().add_user("admin@example.invalid", "OriginalPassword123!", "admin")

    async def refresh(*args: Any) -> User:
        user.password_hash = hash_password("ReplacementPassword123!")
        return user

    with (
        patch.object(mfa, "set_session_identity", AsyncMock()),
        patch.object(user_repo, "get_user_by_email_ci", AsyncMock(return_value=user)),
        patch.object(user_repo, "get_user_by_id_for_update", refresh),
        patch.object(admin_mfa_repo, "create_challenge", AsyncMock()) as issued,
        pytest.raises(AppError) as error,
    ):
        asyncio.run(
            mfa.admin_login(
                AsyncMock(),
                email=user.email,
                password="OriginalPassword123!",
                settings=_test_settings(),
                session_factory=MagicMock(),
            )
        )
    assert error.value.code == "AUTHENTICATION_FAILED"
    issued.assert_not_awaited()
