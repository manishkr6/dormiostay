"""Application permission dependency tests for T-12 (`app/core/permissions.py`)."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Generator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID, uuid4

import pytest
from fastapi import Depends, Request
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.permissions import (
    is_owner_approved,
    require_admin,
    require_approved_owner,
    require_role,
    require_user,
    require_verified,
)
from app.core.security import generate_session_token, hash_password, hash_session_token
from app.db.models import User, UserSession
from app.db.repositories import session_repo
from app.db.session import get_session, get_session_factory
from app.main import create_app

_ACTIVE_PATCHERS: list[Any] = []


@pytest.fixture(autouse=True)
def cleanup_patchers() -> Generator[None, None, None]:
    yield
    while _ACTIVE_PATCHERS:
        _ACTIVE_PATCHERS.pop().stop()


def _test_settings() -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://test:test@localhost:5432/neondb",
        frontend_origin=AnyHttpUrl("https://app.dormiostay.com"),
        auth_endpoints_enabled=True,
        csrf_protection_enabled=True,
        csrf_secret_key="test-csrf-secret-key-at-least-32-bytes-long",
        rate_limit_enabled=False,
    )


def _make_user(
    *,
    role: str = "tenant",
    status: str = "active",
    verified: bool = True,
) -> User:
    now = datetime.now(UTC)
    return User(
        id=uuid4(),
        email=f"{role}-{uuid4().hex[:6]}@example.com",
        password_hash=hash_password("StrongPassword123!"),
        role=role,
        status=status,
        email_verified_at=now if verified else None,
        failed_login_count=0,
        last_login_at=None,
        created_at=now,
        updated_at=now,
    )


def _setup_perm_app() -> tuple[TestClient, dict[str, tuple[UserSession, User]], Settings]:
    settings = _test_settings()
    app = create_app(settings)
    sessions: dict[str, tuple[UserSession, User]] = {}

    mock_session = AsyncMock()

    @asynccontextmanager
    async def _begin() -> AsyncIterator[None]:
        yield

    mock_session.begin = _begin
    mock_session.begin_nested = _begin
    mock_session.scalar = AsyncMock(return_value=None)

    @asynccontextmanager
    async def _ctx() -> AsyncIterator[Any]:
        yield mock_session

    mock_factory = MagicMock(side_effect=lambda: _ctx())
    app.dependency_overrides[get_session_factory] = lambda: mock_factory
    app.dependency_overrides[get_session] = lambda: mock_session
    app.dependency_overrides[get_settings] = lambda: settings

    async def _get_sess_by_hash(session: Any, token_hash: str) -> tuple[UserSession, User] | None:
        _ = session
        return sessions.get(token_hash)

    for p in (
        patch("app.db.session.verify_runtime_role", AsyncMock(return_value=None)),
        patch.object(session_repo, "get_session_with_user_by_token_hash", _get_sess_by_hash),
        patch.object(session_repo, "update_session_activity", AsyncMock(return_value=True)),
    ):
        p.start()
        _ACTIVE_PATCHERS.append(p)

    @app.get("/test/user")
    async def ep_user(user: Annotated[User, Depends(require_user)]) -> dict[str, str]:
        return {"user_id": str(user.id), "role": user.role}

    @app.get("/test/verified")
    async def ep_verified(user: Annotated[User, Depends(require_verified)]) -> dict[str, str]:
        return {"user_id": str(user.id)}

    @app.get("/test/tenant-or-owner")
    async def ep_role(
        user: Annotated[User, Depends(require_role("tenant", "owner"))],
    ) -> dict[str, str]:
        return {"role": user.role}

    @app.get("/test/approved-owner")
    async def ep_owner(user: Annotated[User, Depends(require_approved_owner)]) -> dict[str, str]:
        return {"owner": str(user.id)}

    @app.get("/test/admin")
    async def ep_admin(user: Annotated[User, Depends(require_admin)]) -> dict[str, str]:
        return {"admin": str(user.id)}

    @app.get("/test/admin-mfa")
    async def ep_admin_mfa(request: Request) -> dict[str, Any]:
        # Simulate T-13 MFA completion on request.state before calling require_admin
        request.state.mfa_completed = True
        raw = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        row = sessions[hash_session_token(raw)]
        admin = await require_admin(row, request, mock_factory)
        return {"admin": str(admin.id)}

    async def _resolve_user(request: Request) -> User:
        raw = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        row = sessions[hash_session_token(raw)]
        return row[1]

    client = TestClient(app, base_url="https://testserver")
    return client, sessions, settings


def _issue_session(
    sessions: dict[str, tuple[UserSession, User]],
    user: User,
) -> str:
    raw = generate_session_token()
    th = hash_session_token(raw)
    now = datetime.now(UTC)
    sess = UserSession(
        id=uuid4(),
        user_id=user.id,
        token_hash=th,
        last_activity_at=now,
        expires_at=now + timedelta(minutes=30),
        absolute_expires_at=now + timedelta(days=14),
    )
    sessions[th] = (sess, user)
    return raw


def test_require_user_and_account_state() -> None:
    client, sessions, settings = _setup_perm_app()
    assert client.get("/test/user").status_code == 401

    tenant = _make_user(role="tenant", status="active")
    tok = _issue_session(sessions, tenant)
    r_ok = client.get("/test/user", headers={"Authorization": f"Bearer {tok}"})
    assert r_ok.status_code == 200
    assert r_ok.json()["role"] == "tenant"

    # Mixed credentials rejected
    r_mix = client.get(
        "/test/user",
        headers={"Authorization": f"Bearer {tok}"},
        cookies={settings.session_cookie_name: tok},
    )
    assert r_mix.status_code == 400
    assert r_mix.json()["error"]["code"] == "AMBIGUOUS_CREDENTIALS"

    for bad_status in ("suspended", "banned"):
        u = _make_user(role="tenant", status=bad_status)
        t_bad = _issue_session(sessions, u)
        r = client.get("/test/user", headers={"Authorization": f"Bearer {t_bad}"})
        assert r.status_code == 403
        assert r.json()["error"]["code"] == "ACCOUNT_DISABLED"


def test_require_verified_and_require_role() -> None:
    client, sessions, _ = _setup_perm_app()
    unverified = _make_user(role="tenant", verified=False)
    verified = _make_user(role="owner", verified=True)
    admin = _make_user(role="admin", verified=True)

    t_unv = _issue_session(sessions, unverified)
    t_ver = _issue_session(sessions, verified)
    t_adm = _issue_session(sessions, admin)

    r_unv = client.get("/test/verified", headers={"Authorization": f"Bearer {t_unv}"})
    assert r_unv.status_code == 403
    assert r_unv.json()["error"]["code"] == "EMAIL_NOT_VERIFIED"

    assert (
        client.get("/test/verified", headers={"Authorization": f"Bearer {t_ver}"}).status_code
        == 200
    )

    # Role check ignores spoofed client headers
    assert (
        client.get(
            "/test/tenant-or-owner",
            headers={"Authorization": f"Bearer {t_ver}", "X-User-Role": "admin"},
        ).status_code
        == 200
    )
    r_adm_forbidden = client.get(
        "/test/tenant-or-owner",
        cookies={"dormiostay_session": t_adm},
        headers={"X-User-Role": "tenant"},
    )
    assert r_adm_forbidden.status_code == 403
    assert r_adm_forbidden.json()["error"]["code"] == "FORBIDDEN_ROLE"


def test_require_approved_owner_fails_closed_pending_t16() -> None:
    client, sessions, _ = _setup_perm_app()
    tenant = _make_user(role="tenant", verified=True)
    owner = _make_user(role="owner", verified=True)
    t_ten = _issue_session(sessions, tenant)
    t_own = _issue_session(sessions, owner)

    r_ten = client.get("/test/approved-owner", headers={"Authorization": f"Bearer {t_ten}"})
    assert r_ten.status_code == 403
    assert r_ten.json()["error"]["code"] == "FORBIDDEN_ROLE"

    r_own = client.get(
        "/test/approved-owner",
        headers={"Authorization": f"Bearer {t_own}", "X-Owner-Approved": "true"},
    )
    assert r_own.status_code == 403
    assert r_own.json()["error"]["code"] == "OWNER_NOT_APPROVED"

    # Direct helper fails closed when no approved application exists and passes when approved
    mock_sess = AsyncMock()
    mock_sess.scalar.return_value = None
    assert asyncio.run(is_owner_approved(mock_sess, UUID(int=1))) is False
    mock_sess.scalar.return_value = UUID(int=2)
    assert asyncio.run(is_owner_approved(mock_sess, UUID(int=1))) is True


def test_require_admin_web_only_and_mfa_boundary() -> None:
    client, sessions, settings = _setup_perm_app()
    tenant = _make_user(role="tenant")
    admin = _make_user(role="admin")
    t_ten = _issue_session(sessions, tenant)
    t_adm = _issue_session(sessions, admin)

    # Tenant rejected
    r_ten = client.get("/test/admin", cookies={settings.session_cookie_name: t_ten})
    assert r_ten.status_code == 403
    assert r_ten.json()["error"]["code"] == "FORBIDDEN_ROLE"

    # Native Admin Bearer rejected by session validation
    r_nat = client.get("/test/admin", headers={"Authorization": f"Bearer {t_adm}"})
    assert r_nat.status_code == 403
    assert r_nat.json()["error"]["code"] == "ADMIN_NATIVE_ACCESS_DISALLOWED"

    # Web Admin without mfa_completed=True fails closed with MFA_REQUIRED
    r_no_mfa = client.get("/test/admin", cookies={settings.session_cookie_name: t_adm})
    assert r_no_mfa.status_code == 403
    assert r_no_mfa.json()["error"]["code"] == "MFA_REQUIRED"

    # Direct require_admin rejects native transport even if session has mfa_verified_at
    fake_req = MagicMock(spec=Request)
    fake_req.state = MagicMock(auth_transport="native", mfa_completed=True)
    mfa_sess = UserSession(
        id=uuid4(),
        user_id=admin.id,
        token_hash="a" * 64,
        last_activity_at=datetime.now(UTC),
        expires_at=datetime.now(UTC) + timedelta(minutes=15),
        absolute_expires_at=datetime.now(UTC) + timedelta(hours=8),
        mfa_verified_at=datetime.now(UTC),
    )
    with pytest.raises(Exception) as exc_info:
        asyncio.run(require_admin((mfa_sess, admin), fake_req, MagicMock()))
    assert getattr(exc_info.value, "code", None) == "ADMIN_NATIVE_ACCESS_DISALLOWED"

    # Forged request.state.mfa_completed=True cannot bypass missing session mfa_verified_at
    no_mfa_sess = UserSession(
        id=uuid4(),
        user_id=admin.id,
        token_hash="b" * 64,
        last_activity_at=datetime.now(UTC),
        expires_at=datetime.now(UTC) + timedelta(minutes=15),
        absolute_expires_at=datetime.now(UTC) + timedelta(hours=8),
        mfa_verified_at=None,
    )
    fake_web_req = MagicMock(spec=Request)
    fake_web_req.state = MagicMock(auth_transport="web", mfa_completed=True)
    with pytest.raises(AppError, match="MFA"):
        asyncio.run(require_admin((no_mfa_sess, admin), fake_web_req, MagicMock()))

    # A fabricated ORM session cannot establish privilege.
    with pytest.raises(AppError, match="MFA"):
        asyncio.run(require_admin((mfa_sess, admin), fake_web_req, MagicMock()))
