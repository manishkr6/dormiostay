"""Unit and ASGI security tests for T-14P Shared Own-Profile API."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import patch
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.security import generate_session_token, hash_session_token
from app.db.session import get_session, get_session_factory
from app.main import create_app


def _settings(*, auth_enabled: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t14p-unit-test-csrf-secret-key-at-least-32-chars",
        session_cookie_name="dormiostay_session",
        session_idle_timeout_minutes=30,
        session_absolute_timeout_days=14,
        admin_session_idle_timeout_minutes=15,
        admin_session_absolute_timeout_hours=8,
    )


class _DummySession:
    def __init__(self) -> None:
        self.info: dict[str, Any] = {}

    async def commit(self) -> None:
        pass

    async def rollback(self) -> None:
        pass


class _InMemoryProfileStore:
    def __init__(self) -> None:
        self.users: dict[UUID, Any] = {}
        self.profiles: dict[UUID, Any] = {}
        self.sessions: dict[str, Any] = {}

    def add_user(
        self,
        *,
        role: str,
        status: str = "active",
        email: str | None = None,
        full_name: str = "Test User",
        phone: str | None = "+91 98765 43210",
        gender: str | None = None,
        budget_min: int | None = None,
        budget_max: int | None = None,
        preferred_areas: list[str] | None = None,
        mfa_verified_at: datetime | None = None,
    ) -> tuple[UUID, str]:
        user_id = uuid4()
        now = datetime.now(UTC)
        user = SimpleNamespace(
            id=user_id,
            email=email or f"{role}-{user_id.hex[:6]}@dormiostay.test",
            role=role,
            status=status,
            email_verified_at=now,
            created_at=now,
        )
        profile = SimpleNamespace(
            user_id=user_id,
            full_name=full_name,
            phone=phone,
            avatar_url=None,
            gender=gender,
            preferred_budget_min=budget_min,
            preferred_budget_max=budget_max,
            preferred_areas=preferred_areas if preferred_areas is not None else [],
            institution_id=None,
        )
        raw_token = generate_session_token()
        token_hash = hash_session_token(raw_token)
        sess = SimpleNamespace(
            id=uuid4(),
            user_id=user_id,
            token_hash=token_hash,
            revoked_at=None,
            expires_at=now + timedelta(days=7),
            absolute_expires_at=now + timedelta(days=14),
            last_activity_at=now,
            mfa_verified_at=mfa_verified_at,
        )
        self.users[user_id] = user
        self.profiles[user_id] = profile
        self.sessions[token_hash] = sess
        return user_id, raw_token


def _make_client(store: _InMemoryProfileStore, settings: Settings) -> TestClient:
    app = create_app(settings)

    async def _override_get_session() -> AsyncGenerator[_DummySession, None]:
        yield _DummySession()

    @asynccontextmanager
    async def _fake_tx(_factory: Any = None, **_kwargs: Any) -> AsyncGenerator[_DummySession, None]:
        yield _DummySession()

    async def _get_session_with_user(_session: Any, token_hash: str) -> tuple[Any, Any] | None:
        sess = store.sessions.get(token_hash)
        if not sess:
            return None
        return sess, store.users.get(sess.user_id)

    async def _touch(*_args: Any, **_kwargs: Any) -> bool:
        return True

    async def _get_user_with_profile(_session: Any, user_id: UUID) -> tuple[Any, Any] | None:
        user = store.users.get(user_id)
        if not user:
            return None
        return user, store.profiles.get(user_id)

    async def _update_profile_fields(*, session: Any, user_id: UUID, values: dict[str, Any]) -> Any:
        profile = store.profiles[user_id]
        for k, v in values.items():
            setattr(profile, k, v)
        return profile

    app.dependency_overrides[get_session] = _override_get_session
    app.dependency_overrides[get_session_factory] = lambda: object()
    app.dependency_overrides[get_settings] = lambda: settings

    async def _lock_user(_session: Any, user_id: UUID) -> Any:
        return store.users.get(user_id)

    patchers: list[Any] = [
        patch("app.services.profile_service.user_repo.get_user_by_id_for_update", _lock_user),
        patch("app.core.config.get_settings", return_value=settings),
        patch("app.core.csrf.get_settings", return_value=settings),
        patch("app.core.csrf.verified_transaction", _fake_tx),
        patch("app.api.deps.get_settings", return_value=settings),
        patch("app.api.deps.get_session_factory", return_value=object()),
        patch("app.api.deps.verified_transaction", _fake_tx),
        patch(
            "app.services.auth_service.session_repo.get_session_with_user_by_token_hash",
            _get_session_with_user,
        ),
        patch("app.services.auth_service.session_repo.update_session_activity", _touch),
        patch(
            "app.services.profile_service.user_repo.get_user_with_profile", _get_user_with_profile
        ),
        patch(
            "app.services.profile_service.user_repo.update_user_profile_fields",
            _update_profile_fields,
        ),
    ]
    for p in patchers:
        p.start()

    client = TestClient(app, base_url="https://testserver")
    client._t14p_patchers = patchers
    return client


@pytest.fixture
def store_and_client() -> Any:
    store = _InMemoryProfileStore()
    settings = _settings(auth_enabled=True)
    client = _make_client(store, settings)
    try:
        yield store, settings, client
    finally:
        for p in client._t14p_patchers:
            p.stop()


def test_disabled_auth_returns_404_and_hides_routes_from_openapi() -> None:
    store = _InMemoryProfileStore()
    client = _make_client(store, _settings(auth_enabled=False))
    try:
        assert client.get("/api/v1/users/me/profile").status_code == 404
        assert (
            client.patch("/api/v1/users/me/profile", json={"full_name": "Test"}).status_code == 404
        )
        openapi = client.get("/openapi.json")
        assert openapi.status_code == 200
        assert "/api/v1/users/me/profile" not in openapi.json().get("paths", {})
    finally:
        for p in client._t14p_patchers:
            p.stop()


def test_unauthenticated_and_invalid_session_return_401(store_and_client: Any) -> None:
    _store, _settings_obj, client = store_and_client
    assert client.get("/api/v1/users/me/profile").status_code == 401
    assert (
        client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": "Bearer invalid-token-value"},
        ).status_code
        == 401
    )


def test_tenant_get_and_patch_via_web_cookie_and_csrf(store_and_client: Any) -> None:
    store, settings, client = store_and_client
    _uid, raw_token = store.add_user(
        role="tenant",
        full_name="Aarav Sharma",
        phone="+91 98765 00001",
        gender="male",
        budget_min=6000,
        budget_max=11000,
        preferred_areas=["Tadong"],
    )
    client.cookies.set(settings.session_cookie_name, raw_token)
    csrf = generate_session_csrf_token(
        hash_session_token(raw_token), get_csrf_signing_key(settings)
    )

    get_resp = client.get("/api/v1/users/me/profile")
    assert get_resp.status_code == 200
    assert "no-store" in get_resp.headers.get("Cache-Control", "")
    body = get_resp.json()
    assert body["account"]["role"] == "tenant"
    assert body["account"]["owner_application_status"] is None
    assert body["profile"]["full_name"] == "Aarav Sharma"

    # Missing CSRF rejected
    no_csrf = client.patch(
        "/api/v1/users/me/profile",
        json={"full_name": "Aarav Updated"},
        headers={"Origin": "http://localhost:5173"},
    )
    assert no_csrf.status_code == 403

    # Mismatched Origin rejected
    bad_origin = client.patch(
        "/api/v1/users/me/profile",
        json={"full_name": "Aarav Updated"},
        headers={"Origin": "https://evil.example", "X-CSRF-Token": csrf},
    )
    assert bad_origin.status_code == 403

    # Valid Web PATCH updates and deduplicates areas
    patch_resp = client.patch(
        "/api/v1/users/me/profile",
        json={
            "full_name": "Aarav K. Sharma",
            "preferred_areas": ["Tadong", "tadong", " 5th Mile "],
        },
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf},
    )
    assert patch_resp.status_code == 200
    updated = patch_resp.json()
    assert updated["profile"]["full_name"] == "Aarav K. Sharma"
    assert updated["profile"]["phone"] == "+91 98765 00001"
    assert updated["profile"]["preferred_budget_min"] == 6000
    assert updated["profile"]["preferred_areas"] == ["Tadong", "5th Mile"]


def test_owner_get_and_native_bearer_patch_without_csrf(store_and_client: Any) -> None:
    store, _settings_obj, client = store_and_client
    _uid, raw_token = store.add_user(role="owner", full_name="Karma Bhutia")

    headers = {"Authorization": f"Bearer {raw_token}"}
    get_resp = client.get("/api/v1/users/me/profile", headers=headers)
    assert get_resp.status_code == 200
    assert get_resp.json()["account"]["owner_application_status"] == "not_available"

    patch_resp = client.patch(
        "/api/v1/users/me/profile",
        json={"full_name": "Karma T. Bhutia", "phone": None},
        headers=headers,
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["profile"]["full_name"] == "Karma T. Bhutia"
    assert patch_resp.json()["profile"]["phone"] is None


def test_admin_and_suspended_users_rejected(store_and_client: Any) -> None:
    store, _settings_obj, client = store_and_client
    _admin_id, admin_token = store.add_user(role="admin", mfa_verified_at=datetime.now(UTC))
    assert (
        client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {admin_token}"},
        ).status_code
        == 403
    )

    client.cookies.set(_settings_obj.session_cookie_name, admin_token)
    assert client.get("/api/v1/users/me/profile").status_code == 403
    client.cookies.clear()

    _susp_id, susp_token = store.add_user(role="tenant", status="suspended")
    assert (
        client.get(
            "/api/v1/users/me/profile",
            headers={"Authorization": f"Bearer {susp_token}"},
        ).status_code
        == 403
    )


@pytest.mark.parametrize(
    "bad_payload",
    [
        {"id": str(uuid4())},
        {"email": "attacker@dormiostay.test"},
        {"password_hash": "x"},
        {"role": "admin"},
        {"status": "active"},
        {"email_verified": True},
        {"owner_application_status": "approved"},
        {"mfa_verified_at": "2026-01-01T00:00:00Z"},
        {"avatar_url": "https://evil.test/a.png"},
        {"institution_id": str(uuid4())},
        {"unknown_field": "x"},
        {"full_name": None},
        {"full_name": "A"},
        {"phone": "abc"},
        {"preferred_budget_min": True},
        {"preferred_budget_max": "40000"},
        {"gender": "invalid_enum"},
        {"preferred_budget_min": 15000, "preferred_budget_max": 10000},
        {"preferred_budget_max": 4000},  # < persisted budget_min=6000
        {"preferred_areas": [f"Area {i}" for i in range(11)]},
    ],
)
def test_protected_fields_and_validation_reject_422(
    store_and_client: Any, bad_payload: dict[str, Any]
) -> None:
    store, _settings_obj, client = store_and_client
    _uid, raw_token = store.add_user(role="tenant", budget_min=6000, budget_max=12000)

    resp = client.patch(
        "/api/v1/users/me/profile",
        json=bad_payload,
        headers={"Authorization": f"Bearer {raw_token}"},
    )
    assert resp.status_code == 422


def test_owner_cannot_set_tenant_only_preference_fields(store_and_client: Any) -> None:
    store, _settings_obj, client = store_and_client
    _uid, raw_token = store.add_user(role="owner")

    for field_payload in [
        {"gender": "female"},
        {"preferred_budget_min": 5000},
        {"preferred_budget_max": 9000},
        {"preferred_areas": ["Tadong"]},
    ]:
        resp = client.patch(
            "/api/v1/users/me/profile",
            json=field_payload,
            headers={"Authorization": f"Bearer {raw_token}"},
        )
        assert resp.status_code == 422


def test_t14p_gate_rejects_contradictory_root_counts(tmp_path: Path) -> None:
    """Synthetic checker evidence only. No PostgreSQL operations are simulated here."""
    from scripts.check_t06_pg_junit import (
        EXPECTED_T14P_POSTGRES_MODULE,
        EXPECTED_T14P_POSTGRES_TESTS,
        validate_t14p_pg_junit,
    )

    (name,) = EXPECTED_T14P_POSTGRES_TESTS
    xml = tmp_path / "report.xml"
    xml.write_text(
        '<testsuites skipped="1"><testsuite tests="1" skipped="0" errors="0" failures="0">'
        f'<testcase classname="{EXPECTED_T14P_POSTGRES_MODULE}" name="{name}"/>'
        "</testsuite></testsuites>"
    )
    with pytest.raises(ValueError, match="Contradictory JUnit testsuites skipped"):
        validate_t14p_pg_junit(
            xml,
            env={
                "T06_POSTGRES_TEST": "1",
                "TEST_DATABASE_URL": "postgresql://dormiostay_app@localhost/dormiostay_t03_test_unit",
                "TEST_DATABASE_NAME": "dormiostay_t03_test_unit",
            },
        )


def test_native_profile_rejects_ambient_cookies_before_writing(store_and_client: Any) -> None:
    store, settings, client = store_and_client
    uid, token = store.add_user(role="tenant")
    client.cookies.set(settings.csrf_anon_cookie_name, "fixture")
    result = client.patch(
        "/api/v1/users/me/profile",
        json={"full_name": "Updated"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert result.status_code == 400
    assert result.json()["error"]["code"] == "AMBIGUOUS_CREDENTIALS"
    assert store.profiles[uid].full_name == "Test User"
