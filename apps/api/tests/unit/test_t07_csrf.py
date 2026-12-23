"""Comprehensive security regression tests for T-07 CSRF and Origin Protection."""

import importlib.util
import time
from pathlib import Path
from typing import Any, cast
from unittest.mock import patch

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl

from app.core.config import AppEnvironment, Settings
from app.core.csrf import (
    generate_anonymous_csrf_token,
    generate_session_csrf_token,
    get_csrf_signing_key,
    verify_anonymous_csrf_token,
    verify_session_csrf_token,
)
from app.core.security import generate_session_token
from tests.support import ACCEPTED_POLICIES


def _load_t06_auth() -> Any:
    path = Path(__file__).resolve().parent / "test_t06_auth.py"
    spec = importlib.util.spec_from_file_location("t06_auth_helper_mod", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_t06 = _load_t06_auth()
InMemoryAuthDb = _t06.InMemoryAuthDb
create_test_settings = _t06.create_test_settings
setup_auth_test_app = _t06.setup_auth_test_app


@pytest.fixture(autouse=True)
def _cleanup_t06_patchers() -> Any:
    yield
    while _t06._ACTIVE_PATCHERS:
        _t06._ACTIVE_PATCHERS.pop().stop()


def _csrf_settings(
    *,
    auth_enabled: bool = True,
    app_env: AppEnvironment = "development",
    csrf_secret: str = "test-csrf-secret-key-at-least-32-chars",
    frontend_origin: str = "http://localhost:5173",
) -> Settings:
    s = cast(Settings, create_test_settings(auth_enabled=auth_enabled))
    s.app_env = app_env
    s.csrf_secret_key = csrf_secret
    s.frontend_origin = AnyHttpUrl(frontend_origin)
    return s


def _bootstrap_web_csrf(client: TestClient) -> str:
    r = client.get("/api/v1/auth/csrf")
    assert r.status_code == 200
    assert "no-store" in r.headers.get("Cache-Control", "")
    token = r.json()["token"]
    assert isinstance(token, str) and token.startswith("anon.")
    return token


def test_t07_anonymous_bootstrap_signup_login_and_context_binding() -> None:
    """Anonymous Web CSRF bootstrap binds to browser context and protects signup/login."""
    db = InMemoryAuthDb()
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)

    anon_token = _bootstrap_web_csrf(client)
    assert len(db.sessions) == 0

    # Context-bound token from another anonymous context (no cookie / different cookie) fails
    other_client = TestClient(client.app)
    r_other = other_client.post(
        "/api/v1/auth/signup",
        json={
            "email": "attacker@example.com",
            "password": "StrongPassword123!",
            "role": "tenant",
            "full_name": "Attacker",
            **ACCEPTED_POLICIES,
        },
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_token},
    )
    assert r_other.status_code == 403
    assert r_other.json()["error"]["code"] == "CSRF_TOKEN_INVALID"

    # Valid signup with same context + exact Origin
    r_signup = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "alice@example.com",
            "password": "StrongPassword123!",
            "role": "tenant",
            "full_name": "Alice Tenant",
            **ACCEPTED_POLICIES,
        },
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_token},
    )
    assert r_signup.status_code == 201

    # Valid web login with anonymous token
    r_login = client.post(
        "/api/v1/auth/login",
        json={"email": "alice@example.com", "password": "StrongPassword123!", "client_type": "web"},
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_token},
    )
    assert r_login.status_code == 200
    assert settings.session_cookie_name in r_login.cookies


def test_t07_anonymous_token_missing_malformed_tampered_expired() -> None:
    """Missing, malformed, tampered, or expired anonymous tokens fail 403 without DB writes."""
    db = InMemoryAuthDb()
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)

    valid_tok = _bootstrap_web_csrf(client)
    tampered_tok = valid_tok[:-4] + ("0000" if not valid_tok.endswith("0000") else "1111")

    for bad_headers, expected_code in [
        ({"Origin": "http://localhost:5173"}, "CSRF_TOKEN_MISSING"),
        ({"Origin": "http://localhost:5173", "X-CSRF-Token": "bad.format"}, "CSRF_TOKEN_INVALID"),
        ({"Origin": "http://localhost:5173", "X-CSRF-Token": tampered_tok}, "CSRF_TOKEN_INVALID"),
    ]:
        r = client.post(
            "/api/v1/auth/signup",
            json={
                "email": "fail@example.com",
                "password": "StrongPassword123!",
                "role": "tenant",
                "full_name": "Fail User",
                **ACCEPTED_POLICIES,
            },
            headers=bad_headers,
        )
        assert r.status_code == 403
        assert r.json()["error"]["code"] == expected_code

    # Expired anonymous token
    key = get_csrf_signing_key(settings)
    with patch("app.core.csrf.time.time", return_value=int(time.time()) - 4000):
        old_tok = generate_anonymous_csrf_token(key, anon_context="a" * 32, expire_seconds=3600)
    ok, code = verify_anonymous_csrf_token(old_tok, key, anon_context="a" * 32, expire_seconds=3600)
    assert ok is False and code == "CSRF_TOKEN_EXPIRED"
    assert len(db.users) == 0


def test_t07_authenticated_browser_csrf_and_rotation_isolation() -> None:
    """Session-bound CSRF prevents cross-session, anonymous, rotated, and missing-token writes."""
    db = InMemoryAuthDb()
    u1 = db.add_user(email="u1@example.com", password="StrongPassword123!")
    u2 = db.add_user(email="u2@example.com", password="StrongPassword123!")
    s1, tok1 = db.add_session(user=u1, raw_token=generate_session_token())
    _, tok2 = db.add_session(user=u2, raw_token=generate_session_token())
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)

    # Bootstrap anon token first
    anon_tok = _bootstrap_web_csrf(client)

    # Set u2 cookie to get u2's session-bound CSRF token
    client.cookies.set(settings.session_cookie_name, tok2)
    r_csrf2 = client.get("/api/v1/auth/csrf")
    sess2_csrf = r_csrf2.json()["token"]
    assert sess2_csrf.startswith("sess.")

    # Switch to u1's cookie
    client.cookies.set(settings.session_cookie_name, tok1)
    r_csrf1 = client.get("/api/v1/auth/csrf")
    sess1_csrf = r_csrf1.json()["token"]
    assert sess1_csrf.startswith("sess.")

    # Anonymous token, cross-session token, and missing token all fail on u1 logout (no write!)
    for hdrs in (
        {"Origin": "http://localhost:5173"},
        {"Origin": "http://localhost:5173", "X-CSRF-Token": anon_tok},
        {"Origin": "http://localhost:5173", "X-CSRF-Token": sess2_csrf},
    ):
        r_bad = client.post("/api/v1/auth/logout", headers=hdrs)
        assert r_bad.status_code == 403
        assert s1.revoked_at is None

    # Valid session-bound token succeeds on logout
    r_ok = client.post(
        "/api/v1/auth/logout",
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": sess1_csrf},
    )
    assert r_ok.status_code == 200
    assert s1.revoked_at is not None

    # Revoked session cannot be used again
    r_revoked = client.post(
        "/api/v1/auth/logout",
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": sess1_csrf},
    )
    assert r_revoked.status_code == 401

    # Expired session-bound CSRF token check
    key = get_csrf_signing_key(settings)
    with patch("app.core.csrf.time.time", return_value=int(time.time()) - 4000):
        exp_sess_tok = generate_session_csrf_token("abc", key, expire_seconds=3600)
    ok, code = verify_session_csrf_token(exp_sess_tok, "abc", key, expire_seconds=3600)
    assert ok is False and code == "CSRF_TOKEN_EXPIRED"


@pytest.mark.parametrize(
    "bad_origin",
    [
        None,
        "",
        "null",
        "https://localhost:5173",
        "http://localhost:5174",
        "http://evil.com",
        "http://localhost:5173.evil.com",
        "http://sub.localhost:5173",
        "http://localhost:5173/path",
        "http://localhost:5173?q=1",
        "http://user@localhost:5173",
        "http://localhost:5173, http://evil.com",
    ],
)
def test_t07_origin_boundaries(bad_origin: str | None) -> None:
    """Exact Origin rejects missing, null, wrong scheme/port/host, lookalike, and malformed."""
    db = InMemoryAuthDb()
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)
    anon_tok = _bootstrap_web_csrf(client)

    headers: dict[str, str] = {"X-CSRF-Token": anon_tok}
    if bad_origin is not None:
        headers["Origin"] = bad_origin

    resp = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "origin@example.com",
            "password": "StrongPassword123!",
            "role": "tenant",
            "full_name": "Origin Test",
            **ACCEPTED_POLICIES,
        },
        headers=headers,
    )
    assert resp.status_code == 403
    assert resp.json()["error"]["code"] == "FORBIDDEN_ORIGIN"


def test_t07_native_bearer_exemption_and_denials() -> None:
    """Valid cookie-free Tenant/Owner Bearer is exempt from CSRF; invalid/Admin/mixed fail."""
    db = InMemoryAuthDb()
    user = db.add_user(email="nat@example.com", password="StrongPassword123!", role="tenant")
    admin = db.add_user(email="adm@example.com", password="StrongPassword123!", role="admin")
    _, valid_tok = db.add_session(user=user, raw_token=generate_session_token())
    _, expired_tok = db.add_session(
        user=user, raw_token=generate_session_token(), idle_minutes_remaining=-1
    )
    _, revoked_tok = db.add_session(user=user, raw_token=generate_session_token(), is_revoked=True)
    _, admin_tok = db.add_session(user=admin, raw_token=generate_session_token())
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(
        db, settings=settings, base_url="https://testserver", csrf_aware=False
    )

    # Invalid/expired/revoked/malformed Bearer never bypasses
    for bad_auth, expected_status in [
        ("Bearer nonexistent-tok", 401),
        (f"Bearer {expired_tok}", 401),
        (f"Bearer {revoked_tok}", 401),
        ("Basic abc123", 401),
        (f"Bearer {admin_tok}", 403),
    ]:
        r = client.post("/api/v1/auth/logout", headers={"Authorization": bad_auth})
        assert r.status_code == expected_status

    # Mixed cookie + invalid bearer -> 400 (no fallback)
    r_mix = client.post(
        "/api/v1/auth/logout",
        cookies={settings.session_cookie_name: valid_tok},
        headers={"Authorization": "Bearer wrong"},
    )
    assert r_mix.status_code == 400

    # Valid cookie-free Bearer logout without CSRF token -> 200
    r_ok = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {valid_tok}"})
    assert r_ok.status_code == 200


def test_t07_native_preauth_and_browser_spoofing_protection() -> None:
    """Native pre-auth requires HTTPS, X-Client-Type: native, JSON, no Origin, and no cookie."""
    db = InMemoryAuthDb()
    settings = _csrf_settings()
    https_client, _ = setup_auth_test_app(
        db, settings=settings, base_url="https://testserver", csrf_aware=False
    )
    http_client, _ = setup_auth_test_app(
        db, settings=settings, base_url="http://testserver", csrf_aware=False
    )

    # Valid native signup & login over HTTPS
    r_up = https_client.post(
        "/api/v1/auth/signup",
        json={
            "email": "mob@example.com",
            "password": "StrongPassword123!",
            "role": "tenant",
            "full_name": "Mobile User",
            **ACCEPTED_POLICIES,
        },
        headers={"X-Client-Type": "native"},
    )
    assert r_up.status_code == 201

    r_in = https_client.post(
        "/api/v1/auth/login",
        json={
            "email": "mob@example.com",
            "password": "StrongPassword123!",
            "client_type": "native",
        },
        headers={"X-Client-Type": "native"},
    )
    assert r_in.status_code == 200
    assert "token" in r_in.json()

    # Browser Origin present -> 403 NATIVE_ORIGIN_PROHIBITED
    r_origin = https_client.post(
        "/api/v1/auth/login",
        json={
            "email": "mob@example.com",
            "password": "StrongPassword123!",
            "client_type": "native",
        },
        headers={"X-Client-Type": "native", "Origin": "http://localhost:5173"},
    )
    assert r_origin.status_code == 403
    assert r_origin.json()["error"]["code"] == "NATIVE_ORIGIN_PROHIBITED"

    # Browser-compatible form submission attempting native exemption -> 415 INVALID_CONTENT_TYPE
    r_form = https_client.post(
        "/api/v1/auth/login",
        data="email=mob@example.com&password=StrongPassword123!",
        headers={
            "X-Client-Type": "native",
            "Content-Type": "application/x-www-form-urlencoded",
        },
    )
    assert r_form.status_code == 415
    assert r_form.json()["error"]["code"] == "INVALID_CONTENT_TYPE"

    # Insecure HTTP and spoofed X-Forwarded-Proto -> 403 INSECURE_TRANSPORT
    r_http = http_client.post(
        "/api/v1/auth/login",
        json={
            "email": "mob@example.com",
            "password": "StrongPassword123!",
            "client_type": "native",
        },
        headers={"X-Client-Type": "native", "X-Forwarded-Proto": "https"},
    )
    assert r_http.status_code == 403
    assert r_http.json()["error"]["code"] == "INSECURE_TRANSPORT"


def test_t07_disabled_auth_and_production_csrf_secret_validation() -> None:
    """Disabled auth omits /auth/csrf (404) and allows startup without CSRF_SECRET."""
    from unittest.mock import AsyncMock

    db = InMemoryAuthDb()
    s_disabled = _csrf_settings(auth_enabled=False, app_env="staging", csrf_secret="")
    client, _ = setup_auth_test_app(db, settings=s_disabled, csrf_aware=False)

    assert client.get("/api/v1/auth/csrf").status_code == 404
    assert client.post("/api/v1/auth/signup", json={"bad": 1}).status_code == 404
    assert client.post("/api/v1/auth/login", json={"bad": 1}).status_code == 404
    assert client.post("/api/v1/auth/logout").status_code == 404
    assert client.get("/api/v1/auth/me").status_code == 404
    assert len(db.users) == 0

    with patch("app.api.v1.health.check_runtime_database", AsyncMock(return_value=None)):
        assert client.get("/healthz").status_code == 200
        assert client.get("/readyz").status_code == 200
        assert client.get("/api/v1/healthz").status_code == 200
        assert client.get("/api/v1/readyz").status_code == 200

    openapi_paths = client.get("/openapi.json").json()["paths"]
    assert not any(p.startswith("/api/v1/auth") for p in openapi_paths)

    # Enabled in staging/production without CSRF_SECRET fails closed
    with pytest.raises(ValueError, match="CSRF_SECRET"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="staging",
            database_url="postgresql+asyncpg://u:p@localhost:5432/db",
            frontend_origin=AnyHttpUrl("https://dormiostay-web.onrender.com"),
            auth_endpoints_enabled=True,
            csrf_secret_key="",
        )


def test_t07_multiple_origin_headers_and_rotated_session_csrf_rejected() -> None:
    """Multiple Origin headers and rotated-session CSRF tokens are rejected with 403."""
    db = InMemoryAuthDb()
    db.add_user(email="rot@example.com", password="StrongPassword123!")
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)

    anon_tok = _bootstrap_web_csrf(client)
    # Multiple Origin headers via list of tuples
    r_multi = client.post(
        "/api/v1/auth/login",
        json={"email": "rot@example.com", "password": "StrongPassword123!", "client_type": "web"},
        headers=[
            ("origin", "http://localhost:5173"),
            ("origin", "https://evil.com"),
            ("x-csrf-token", anon_tok),
        ],
    )
    assert r_multi.status_code == 403
    assert r_multi.json()["error"]["code"] == "FORBIDDEN_ORIGIN"

    # Login -> get session 1 CSRF token -> re-login (rotates session) -> old CSRF token fails
    r_l1 = client.post(
        "/api/v1/auth/login",
        json={"email": "rot@example.com", "password": "StrongPassword123!", "client_type": "web"},
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_tok},
    )
    assert r_l1.status_code == 200
    old_sess_csrf = client.get("/api/v1/auth/csrf").json()["token"]
    assert old_sess_csrf.startswith("sess.")

    r_l2 = client.post(
        "/api/v1/auth/login",
        json={"email": "rot@example.com", "password": "StrongPassword123!", "client_type": "web"},
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": old_sess_csrf},
    )
    assert r_l2.status_code == 200

    # Old session's CSRF token is now invalid against the rotated session
    r_stale_csrf = client.post(
        "/api/v1/auth/logout",
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": old_sess_csrf},
    )
    assert r_stale_csrf.status_code == 403
    assert r_stale_csrf.json()["error"]["code"] == "CSRF_TOKEN_INVALID"


def test_t07_rejected_csrf_does_not_extend_session_or_touch_state() -> None:
    """Correction 1: Rejected CSRF writes on active Web sessions never extend session lifetime."""
    db = InMemoryAuthDb()
    user_a = db.add_user(email="a@example.com", password="StrongPassword123!")
    user_b = db.add_user(email="b@example.com", password="StrongPassword123!")
    sess_a, tok_a = db.add_session(user=user_a, raw_token=generate_session_token())
    sess_b, _ = db.add_session(user=user_b, raw_token=generate_session_token())
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)
    key = get_csrf_signing_key(settings)
    other_csrf = generate_session_csrf_token(sess_b.token_hash, key)

    orig_activity = sess_a.last_activity_at
    orig_expires = sess_a.expires_at
    orig_revoked = sess_a.revoked_at

    from app.db.repositories import session_repo

    orig_update_fn = session_repo.update_session_activity
    activity_calls = {"count": 0}

    async def spy_update_activity(*args: Any, **kwargs: Any) -> bool:
        activity_calls["count"] += 1
        return bool(await orig_update_fn(*args, **kwargs))

    with patch(
        "app.services.auth_service.session_repo.update_session_activity",
        spy_update_activity,
    ):
        for bad_headers in [
            {"Origin": "http://localhost:5173"},
            {"Origin": "http://localhost:5173", "X-CSRF-Token": "sess.123.bad.sig"},
            {"Origin": "http://localhost:5173", "X-CSRF-Token": other_csrf},
        ]:
            r = client.post(
                "/api/v1/auth/logout",
                cookies={settings.session_cookie_name: tok_a},
                headers=bad_headers,
            )
            assert r.status_code == 403
            assert sess_a.last_activity_at == orig_activity
            assert sess_a.expires_at == orig_expires
            assert sess_a.revoked_at == orig_revoked
            assert activity_calls["count"] == 0

        # Valid protected write updates activity once and revokes
        valid_csrf = generate_session_csrf_token(sess_a.token_hash, key)
        r_ok = client.post(
            "/api/v1/auth/logout",
            cookies={settings.session_cookie_name: tok_a},
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": valid_csrf},
        )
        assert r_ok.status_code == 200
        assert activity_calls["count"] == 1
        assert sess_a.last_activity_at > orig_activity
        assert sess_a.expires_at > orig_expires
        assert sess_a.revoked_at is not None


def test_t07_session_bound_relogin_and_stale_cookie_recovery() -> None:
    """Correction 2: Active session re-login requires session CSRF; stale cookies recover safely."""
    db = InMemoryAuthDb()
    user = db.add_user(email="relogin@example.com", password="StrongPassword123!")
    sess, tok = db.add_session(user=user, raw_token=generate_session_token())
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)

    # 1. Active session re-login with anonymous CSRF -> 403, session untouched
    anon_tok = _bootstrap_web_csrf(client)
    r_bad = client.post(
        "/api/v1/auth/login",
        json={
            "email": "relogin@example.com",
            "password": "StrongPassword123!",
            "client_type": "web",
        },
        cookies={settings.session_cookie_name: tok},
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_tok},
    )
    assert r_bad.status_code == 403
    assert r_bad.json()["error"]["code"] == "CSRF_TOKEN_INVALID"
    assert sess.revoked_at is None

    # 2. Valid session-bound re-login succeeds and rotates session
    sess_csrf = generate_session_csrf_token(sess.token_hash, get_csrf_signing_key(settings))
    r_good = client.post(
        "/api/v1/auth/login",
        json={
            "email": "relogin@example.com",
            "password": "StrongPassword123!",
            "client_type": "web",
        },
        cookies={settings.session_cookie_name: tok},
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": sess_csrf},
    )
    assert r_good.status_code == 200
    assert sess.revoked_at is not None

    # 3. Expired, revoked, and unknown cookies recover cleanly on GET /csrf + fresh login
    _, exp_tok = db.add_session(
        user=user, raw_token=generate_session_token(), idle_minutes_remaining=-5
    )
    _, rev_tok = db.add_session(user=user, raw_token=generate_session_token(), is_revoked=True)
    for stale_tok in (exp_tok, rev_tok, "unknown-stale-cookie-token"):
        c = TestClient(client.app)
        c.cookies.set(settings.session_cookie_name, stale_tok)
        r_csrf = c.get("/api/v1/auth/csrf")
        assert r_csrf.status_code == 200
        assert r_csrf.json()["token"].startswith("anon.")
        set_cookies = r_csrf.headers.get_list("set-cookie")
        assert not any(f"{settings.session_cookie_name}=" in sc for sc in set_cookies)
        r_fresh = c.post(
            "/api/v1/auth/login",
            json={
                "email": "relogin@example.com",
                "password": "StrongPassword123!",
                "client_type": "web",
            },
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": r_csrf.json()["token"]},
        )
        assert r_fresh.status_code == 200


def test_t07_get_csrf_propagates_db_and_role_failures() -> None:
    """Correction 2: Infrastructure/DB failures in GET /csrf return 500, never anonymous 200."""
    db = InMemoryAuthDb()
    user = db.add_user(email="dbfail@example.com", password="StrongPassword123!")
    _, tok = db.add_session(user=user, raw_token=generate_session_token())
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)

    async def boom(*args: Any, **kwargs: Any) -> Any:
        raise RuntimeError("simulated db failure")

    with (
        patch("app.core.csrf.auth_service.validate_session", boom),
        TestClient(client.app, raise_server_exceptions=False) as safe_client,
    ):
        r = safe_client.get(
            "/api/v1/auth/csrf",
            cookies={settings.session_cookie_name: tok},
        )
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
    assert "simulated db failure" not in r.text


def test_t07_unambiguous_native_transport_and_media_type() -> None:
    """Correction 3: Web CSRF cannot issue native tokens; media-type essence must match exactly."""
    db = InMemoryAuthDb()
    user = db.add_user(email="nat@example.com", password="StrongPassword123!")
    _, rot_tok = db.add_session(user=user, raw_token=generate_session_token())
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(
        db, settings=settings, base_url="https://testserver", csrf_aware=False
    )

    # 1. Web CSRF + body client_type=native WITHOUT X-Client-Type: native -> 400 AMBIGUOUS_TRANSPORT
    anon_tok = _bootstrap_web_csrf(client)
    r_shortcut = client.post(
        "/api/v1/auth/login",
        json={
            "email": "nat@example.com",
            "password": "StrongPassword123!",
            "client_type": "native",
        },
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_tok},
    )
    assert r_shortcut.status_code == 400
    assert r_shortcut.json()["error"]["code"] == "AMBIGUOUS_TRANSPORT"
    assert "token" not in r_shortcut.text

    # 2. Prefix-lookalike Content-Type rejected (415); charset parameter accepted (200)
    r_prefix = client.post(
        "/api/v1/auth/login",
        content=b'{"email":"nat@example.com","password":"StrongPassword123!","client_type":"native"}',
        headers={"X-Client-Type": "native", "Content-Type": "application/json-invalid"},
    )
    assert r_prefix.status_code == 415
    assert r_prefix.json()["error"]["code"] == "INVALID_CONTENT_TYPE"

    r_charset = client.post(
        "/api/v1/auth/login",
        content=b'{"email":"nat@example.com","password":"StrongPassword123!","client_type":"native"}',
        headers={
            "X-Client-Type": "native",
            "Content-Type": "application/json; charset=utf-8",
            "Authorization": f"Bearer {rot_tok}",
        },
    )
    assert r_charset.status_code == 200
    assert "token" in r_charset.json()

    # 3. Unexpected Authorization on native signup -> 400
    r_signup_auth = client.post(
        "/api/v1/auth/signup",
        json={
            "email": "new2@example.com",
            "password": "StrongPassword123!",
            "role": "tenant",
            "full_name": "New Two",
            **ACCEPTED_POLICIES,
        },
        headers={"X-Client-Type": "native", "Authorization": f"Bearer {rot_tok}"},
    )
    assert r_signup_auth.status_code == 400
    assert r_signup_auth.json()["error"]["code"] == "AMBIGUOUS_CREDENTIALS"


def test_t07_native_bearer_requires_https_on_me_and_logout() -> None:
    """Correction 4: HTTP Bearer requests on /auth/me and /auth/logout fail 403 before activity."""
    db = InMemoryAuthDb()
    user = db.add_user(email="httpsonly@example.com", password="StrongPassword123!")
    sess, tok = db.add_session(user=user, raw_token=generate_session_token())
    settings = _csrf_settings()
    http_client, _ = setup_auth_test_app(
        db, settings=settings, base_url="http://testserver", csrf_aware=False
    )

    orig_activity = sess.last_activity_at
    for method, path in [("GET", "/api/v1/auth/me"), ("POST", "/api/v1/auth/logout")]:
        r = http_client.request(
            method,
            path,
            headers={"Authorization": f"Bearer {tok}", "X-Forwarded-Proto": "https"},
        )
        assert r.status_code == 403
        assert r.json()["error"]["code"] == "INSECURE_TRANSPORT"
        assert sess.last_activity_at == orig_activity
        assert sess.revoked_at is None


def test_t07_fail_closed_csrf_configuration() -> None:
    """Correction 5: Settings rejects disabled CSRF, weak/missing secret, or colliding cookies."""
    # 1. Enabled auth + disabled CSRF -> ValueError
    with pytest.raises(ValueError, match="csrf_protection_enabled"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="development",
            database_url="postgresql+asyncpg://u:p@localhost:5432/db",
            frontend_origin=AnyHttpUrl("http://localhost:5173"),
            auth_endpoints_enabled=True,
            csrf_protection_enabled=False,
            csrf_secret_key="a-valid-secret-key-with-plenty-of-entropy-12345",
        )

    # 2. Enabled auth + weak/short secret -> ValueError
    with pytest.raises(ValueError, match="CSRF_SECRET"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="development",
            database_url="postgresql+asyncpg://u:p@localhost:5432/db",
            frontend_origin=AnyHttpUrl("http://localhost:5173"),
            auth_endpoints_enabled=True,
            csrf_secret_key="too-short",
        )

    # 3. Colliding cookie names -> ValueError
    with pytest.raises(ValueError, match="distinct"):
        Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="development",
            database_url="postgresql+asyncpg://u:p@localhost:5432/db",
            frontend_origin=AnyHttpUrl("http://localhost:5173"),
            auth_endpoints_enabled=False,
            session_cookie_name="same_cookie",
            csrf_anon_cookie_name="same_cookie",
        )


def test_t07_strict_origin_token_parsing_and_no_webhook_exemption() -> None:
    """Corrections 6 & 7: Strict token/Origin parsing and removal of /api/v1/webhooks exemption."""
    db = InMemoryAuthDb()
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)
    key = get_csrf_signing_key(settings)
    anon_ctx = "b" * 32

    # Noncanonical timestamps, non-ASCII signatures, wrong lengths, future >60s
    now = int(time.time())
    valid_sig = "a" * 64
    for bad_tok in [
        f"anon.+{now}.{'0' * 16}.{valid_sig}",
        f"anon.0{now}.{'0' * 16}.{valid_sig}",
        f"anon.1_000.{'0' * 16}.{valid_sig}",
        f"anon.{now}.{'0' * 16}.{'é' * 64}",
        f"anon.{now}.{'0' * 16}.abcd",
        f"anon.{now}.badnonce.{valid_sig}",
    ]:
        ok, code = verify_anonymous_csrf_token(bad_tok, key, anon_context=anon_ctx)
        assert ok is False and code == "CSRF_TOKEN_INVALID"
        ok_s, code_s = verify_session_csrf_token(bad_tok.replace("anon.", "sess.", 1), "hash", key)
        assert ok_s is False and code_s == "CSRF_TOKEN_INVALID"

    with patch("app.core.csrf.time.time", return_value=now + 61):
        future_tok = generate_anonymous_csrf_token(key, anon_context=anon_ctx)
    ok_fut, code_fut = verify_anonymous_csrf_token(future_tok, key, anon_context=anon_ctx)
    assert ok_fut is False and code_fut == "CSRF_TOKEN_INVALID"

    # Malformed Origin inputs including empty ? / # delimiters and parser failures
    anon_tok = _bootstrap_web_csrf(client)
    for bad_origin in [
        "http://localhost:5173?",
        "http://localhost:5173#",
        "http://[::1",
        "http://localhost:5173/",
    ]:
        r = client.post(
            "/api/v1/auth/signup",
            json={
                "email": "orig@example.com",
                "password": "StrongPassword123!",
                "role": "tenant",
                "full_name": "Orig",
                **ACCEPTED_POLICIES,
            },
            headers={"Origin": bad_origin, "X-CSRF-Token": anon_tok},
        )
        assert r.status_code == 403
        assert r.json()["error"]["code"] == "FORBIDDEN_ORIGIN"

    # Webhook-prefix route is NOT exempt from CSRF
    from app.core.csrf import verify_csrf

    def _dummy_webhook_csrf() -> dict[str, str]:
        return {"status": "ok"}

    cast(FastAPI, client.app).add_api_route(
        "/api/v1/webhooks/test-check",
        _dummy_webhook_csrf,
        methods=["POST"],
        dependencies=[Depends(verify_csrf)],
    )

    r_wh = client.post("/api/v1/webhooks/test-check")
    assert r_wh.status_code == 403
    assert r_wh.json()["error"]["code"] == "FORBIDDEN_ORIGIN"


def test_t07_cookie_attributes_and_cors_preflight() -> None:
    """Verify anon cookie flags (Secure in staging) and exact-origin CORS preflight."""
    db = InMemoryAuthDb()
    s_staging = _csrf_settings(
        app_env="staging", frontend_origin="https://dormiostay-web.onrender.com"
    )
    client, _ = setup_auth_test_app(
        db, settings=s_staging, base_url="https://dormiostay-api.onrender.com", csrf_aware=False
    )

    r_csrf = client.get("/api/v1/auth/csrf")
    assert r_csrf.status_code == 200
    sc = r_csrf.headers.get("set-cookie", "")
    assert "HttpOnly" in sc
    assert "SameSite=lax" in sc or "samesite=lax" in sc.lower()
    assert "Path=/" in sc
    assert "Secure" in sc

    # Allowed preflight
    r_ok = client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": "https://dormiostay-web.onrender.com",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "X-CSRF-Token, X-Client-Type, Content-Type",
        },
    )
    assert r_ok.status_code == 200
    assert r_ok.headers.get("access-control-allow-origin") == "https://dormiostay-web.onrender.com"
    allow_headers = r_ok.headers.get("access-control-allow-headers", "").lower()
    assert "x-csrf-token" in allow_headers
    assert "x-client-type" in allow_headers

    # Foreign preflight denied
    r_bad = client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": "https://evil.example.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert r_bad.headers.get("access-control-allow-origin") is None


def test_t07_stale_responses_cannot_delete_newer_session_cookie() -> None:
    """Delayed stale bootstrap/signup responses never delete newer session cookies."""
    import httpx

    db = InMemoryAuthDb()
    user = db.add_user(email="race@example.com", password="StrongPassword123!")
    _, stale_tok = db.add_session(
        user=user, raw_token=generate_session_token(), idle_minutes_remaining=-5
    )
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(
        db, settings=settings, base_url="https://testserver", csrf_aware=False
    )

    for order in ("new_first", "old_first"):
        client.cookies.clear()
        jar = httpx.Cookies()
        jar.set(settings.session_cookie_name, stale_tok, domain="testserver.local", path="/")

        # Obtain anon context & token before login
        r_boot_init = client.get("/api/v1/auth/csrf")
        assert r_boot_init.status_code == 200
        for h in r_boot_init.headers.get_list("set-cookie"):
            jar.extract_cookies(
                httpx.Response(
                    200,
                    headers=[("set-cookie", h)],
                    request=httpx.Request("GET", "https://testserver/api/v1/auth/csrf"),
                )
            )
        anon_tok = r_boot_init.json()["token"]

        # Simulate stale-cookie GET /csrf and stale-cookie POST /signup responses
        r_stale_csrf = client.get(
            "/api/v1/auth/csrf",
            cookies={settings.session_cookie_name: stale_tok},
        )
        assert r_stale_csrf.status_code == 200

        r_stale_signup = client.post(
            "/api/v1/auth/signup",
            json={
                "email": f"signup_{order}@example.com",
                "password": "StrongPassword123!",
                "role": "tenant",
                "full_name": "Signup Race",
                **ACCEPTED_POLICIES,
            },
            cookies={
                settings.session_cookie_name: stale_tok,
                settings.csrf_anon_cookie_name: jar.get(settings.csrf_anon_cookie_name) or "",
            },
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_tok},
        )
        assert r_stale_signup.status_code == 201

        # Fresh login issuing a new session cookie
        r_login = client.post(
            "/api/v1/auth/login",
            json={
                "email": "race@example.com",
                "password": "StrongPassword123!",
                "client_type": "web",
            },
            cookies={settings.csrf_anon_cookie_name: jar.get(settings.csrf_anon_cookie_name) or ""},
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_tok},
        )
        assert r_login.status_code == 200

        def _apply_cookies(resp: Any, path: str, target_jar: httpx.Cookies = jar) -> None:
            for sc_val in resp.headers.get_list("set-cookie"):
                target_jar.extract_cookies(
                    httpx.Response(
                        resp.status_code,
                        headers=[("set-cookie", sc_val)],
                        request=httpx.Request("POST", f"https://testserver{path}"),
                    )
                )

        if order == "old_first":
            _apply_cookies(r_stale_csrf, "/api/v1/auth/csrf")
            _apply_cookies(r_stale_signup, "/api/v1/auth/signup")
            _apply_cookies(r_login, "/api/v1/auth/login")
        else:
            _apply_cookies(r_login, "/api/v1/auth/login")
            _apply_cookies(r_stale_csrf, "/api/v1/auth/csrf")
            _apply_cookies(r_stale_signup, "/api/v1/auth/signup")

        # Newer session cookie MUST remain intact in the shared browser cookie jar
        assert jar.get(settings.session_cookie_name) is not None
        assert jar.get(settings.session_cookie_name) != stale_tok

        # /auth/me recognizes the new session
        r_me = client.get("/api/v1/auth/me", cookies=jar)
        assert r_me.status_code == 200
        assert r_me.json()["user"]["email"] == "race@example.com"

        # Subsequent protected write succeeds with new session's CSRF token
        r_sess_csrf = client.get("/api/v1/auth/csrf", cookies=jar)
        assert r_sess_csrf.status_code == 200
        sess_csrf = r_sess_csrf.json()["token"]
        assert sess_csrf.startswith("sess.")
        r_logout = client.post(
            "/api/v1/auth/logout",
            cookies=jar,
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": sess_csrf},
        )
        assert r_logout.status_code == 200


def test_t07_narrow_stale_recovery_and_runtime_role_failure() -> None:
    """Disabled/forbidden-role denials and runtime-role errors never become anon success."""
    from contextlib import asynccontextmanager
    from unittest.mock import AsyncMock

    from app.db.session import get_session_factory, verified_transaction

    db = InMemoryAuthDb()
    user_disabled = db.add_user(
        email="disabled@example.com", password="StrongPassword123!", status="suspended"
    )
    _, disabled_tok = db.add_session(user=user_disabled, raw_token=generate_session_token())

    user_bad_role = db.add_user(
        email="badrole@example.com", password="StrongPassword123!", role="guest"
    )
    _, badrole_tok = db.add_session(user=user_bad_role, raw_token=generate_session_token())

    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)
    anon_tok = _bootstrap_web_csrf(client)

    # 1. Disabled account and forbidden role must return 403 on GET /csrf and POST /login
    for tok, expected_code in [
        (disabled_tok, "ACCOUNT_DISABLED"),
        (badrole_tok, "FORBIDDEN_ROLE"),
    ]:
        r_csrf = client.get("/api/v1/auth/csrf", cookies={settings.session_cookie_name: tok})
        assert r_csrf.status_code == 403
        assert r_csrf.json()["error"]["code"] == expected_code
        assert "token" not in r_csrf.text

        r_login = client.post(
            "/api/v1/auth/login",
            json={
                "email": "disabled@example.com",
                "password": "StrongPassword123!",
                "client_type": "web",
            },
            cookies={settings.session_cookie_name: tok},
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_tok},
        )
        assert r_login.status_code == 403
        assert r_login.json()["error"]["code"] == expected_code

    # 2. Actual verify_runtime_role failure inside verified_transaction returns 500
    fake_db_session = AsyncMock()

    @asynccontextmanager
    async def _begin_cm() -> Any:
        yield None

    fake_db_session.begin = lambda: _begin_cm()
    fake_db_session.execute = AsyncMock()
    fake_factory = lambda: AsyncMock(  # noqa: E731
        __aenter__=AsyncMock(return_value=fake_db_session),
        __aexit__=AsyncMock(return_value=None),
    )

    cast(FastAPI, client.app).dependency_overrides[get_session_factory] = lambda: fake_factory
    with (
        patch("app.api.v1.auth.verified_transaction", verified_transaction),
        patch(
            "app.db.session.verify_runtime_role",
            AsyncMock(side_effect=RuntimeError("UNSAFE_RUNTIME_ROLE")),
        ),
        TestClient(client.app, raise_server_exceptions=False) as safe_client,
    ):
        r_role_fail = safe_client.get(
            "/api/v1/auth/csrf",
            cookies={settings.session_cookie_name: disabled_tok},
        )
    assert r_role_fail.status_code == 500
    assert r_role_fail.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
    assert "token" not in r_role_fail.text
    assert "UNSAFE_RUNTIME_ROLE" not in r_role_fail.text


def test_t07_bounded_timestamp_and_exact_clock_boundaries() -> None:
    """Oversized timestamps return 403 and exact skew/expiry boundaries hold."""
    db = InMemoryAuthDb()
    user = db.add_user(email="clock@example.com", password="StrongPassword123!")
    sess, tok = db.add_session(user=user, raw_token=generate_session_token())
    settings = _csrf_settings()
    client, _ = setup_auth_test_app(db, settings=settings, csrf_aware=False)
    key = get_csrf_signing_key(settings)
    anon_ctx = "c" * 32
    fixed_now = 1_750_000_000

    # Oversized decimal timestamps (exceeding Python int-str limit and >15 digits) -> 403, not 500
    for oversized in ("9" * 5000, "9" * 16):
        bad_anon = f"anon.{oversized}.{'0' * 16}.{'a' * 64}"
        bad_sess = f"sess.{oversized}.{'0' * 16}.{'a' * 64}"
        ok_a, code_a = verify_anonymous_csrf_token(bad_anon, key, anon_context=anon_ctx)
        ok_s, code_s = verify_session_csrf_token(bad_sess, sess.token_hash, key)
        assert ok_a is False and code_a == "CSRF_TOKEN_INVALID"
        assert ok_s is False and code_s == "CSRF_TOKEN_INVALID"

        r_http = client.post(
            "/api/v1/auth/logout",
            cookies={settings.session_cookie_name: tok},
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": bad_sess},
        )
        assert r_http.status_code == 403
        assert r_http.json()["error"]["code"] == "CSRF_TOKEN_INVALID"
        assert sess.revoked_at is None

    # Exact deterministic boundaries with fixed clock
    with patch("app.core.csrf.time.time", return_value=fixed_now):
        anon_at_now = generate_anonymous_csrf_token(key, anon_context=anon_ctx)
        sess_at_now = generate_session_csrf_token(sess.token_hash, key)

    # Exact accepted lifetime boundary (now - issued_at == 3600)
    with patch("app.core.csrf.time.time", return_value=fixed_now + 3600):
        assert verify_anonymous_csrf_token(anon_at_now, key, anon_context=anon_ctx) == (True, "")
        assert verify_session_csrf_token(sess_at_now, sess.token_hash, key) == (True, "")

    # First rejected lifetime boundary (now - issued_at == 3601)
    with patch("app.core.csrf.time.time", return_value=fixed_now + 3601):
        assert verify_anonymous_csrf_token(anon_at_now, key, anon_context=anon_ctx) == (
            False,
            "CSRF_TOKEN_EXPIRED",
        )
        assert verify_session_csrf_token(sess_at_now, sess.token_hash, key) == (
            False,
            "CSRF_TOKEN_EXPIRED",
        )

    # Exact accepted future-skew boundary (issued_at - now == 60)
    with patch("app.core.csrf.time.time", return_value=fixed_now - 60):
        assert verify_anonymous_csrf_token(anon_at_now, key, anon_context=anon_ctx) == (True, "")
        assert verify_session_csrf_token(sess_at_now, sess.token_hash, key) == (True, "")

    # First rejected future-skew boundary (issued_at - now == 61)
    with patch("app.core.csrf.time.time", return_value=fixed_now - 61):
        assert verify_anonymous_csrf_token(anon_at_now, key, anon_context=anon_ctx) == (
            False,
            "CSRF_TOKEN_INVALID",
        )
        assert verify_session_csrf_token(sess_at_now, sess.token_hash, key) == (
            False,
            "CSRF_TOKEN_INVALID",
        )


def test_t07_pg_junit_ci_enforcement(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Positive and negative checks for T-07 PostgreSQL JUnit CI enforcement."""
    from scripts.check_t06_pg_junit import (
        EXPECTED_T07_POSTGRES_TESTS,
        main,
        validate_t07_pg_junit,
    )

    valid_env = {
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_URL": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_t03_test_ci",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
    }
    t07_name = EXPECTED_T07_POSTGRES_TESTS[0]

    # Positive pass via CLI
    good_xml = tmp_path / "t07-good.xml"
    good_xml.write_text(f'<testsuite tests="1"><testcase name="{t07_name}"/></testsuite>')
    total, verified = validate_t07_pg_junit(good_xml, env=valid_env)
    assert total == 1 and verified == [t07_name]

    with patch.dict("os.environ", valid_env, clear=False):
        rc = main(["--suite", "t07", str(good_xml)])
    assert rc == 0
    assert "T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1" in capsys.readouterr().out

    # Negative: missing opt-in, skipped, failed, errored, wrong/dup identity, missing DB
    for bad_env in [
        {**valid_env, "T06_POSTGRES_TEST": "0"},
        {**valid_env, "TEST_DATABASE_URL": ""},
        {**valid_env, "TEST_DATABASE_NAME": ""},
    ]:
        with pytest.raises(ValueError):
            validate_t07_pg_junit(good_xml, env=bad_env)

    dup_xml = (
        f'<testsuite tests="2"><testcase name="{t07_name}"/>'
        f'<testcase name="{t07_name}"/></testsuite>'
    )
    for idx, xml_body in enumerate(
        [
            '<testsuite tests="0"></testsuite>',
            '<testsuite tests="1"><testcase name="wrong_name[asyncio]"/></testsuite>',
            dup_xml,
            f'<testsuite tests="1"><testcase name="{t07_name}"><skipped/></testcase></testsuite>',
            f'<testsuite tests="1"><testcase name="{t07_name}"><failure/></testcase></testsuite>',
            f'<testsuite tests="1"><testcase name="{t07_name}"><error/></testcase></testsuite>',
            "<not-valid-xml",
        ]
    ):
        bad_xml = tmp_path / f"t07-bad-{idx}.xml"
        bad_xml.write_text(xml_body)
        with pytest.raises(ValueError):
            validate_t07_pg_junit(bad_xml, env=valid_env)

    with pytest.raises(ValueError):
        validate_t07_pg_junit(tmp_path / "nonexistent.xml", env=valid_env)


@pytest.mark.anyio
async def test_t07_pg_fixture_rejects_unsafe_role_before_seed_writes() -> None:
    """Unsafe runtime role aborts T-07 PostgreSQL fixture before any seed INSERT."""
    from contextlib import asynccontextmanager
    from unittest.mock import AsyncMock

    pg_path = Path(__file__).resolve().parents[1] / "integration" / "test_t07_csrf_postgres.py"
    spec = importlib.util.spec_from_file_location("t07_pg_helper_mod", pg_path)
    assert spec is not None and spec.loader is not None
    pg_mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(pg_mod)

    executed_sql: list[str] = []
    fake_session = AsyncMock()

    @asynccontextmanager
    async def _begin_cm() -> Any:
        yield None

    async def _record_execute(stmt: Any, *args: Any, **kwargs: Any) -> Any:
        executed_sql.append(str(stmt))
        return AsyncMock()

    fake_session.begin = lambda: _begin_cm()
    fake_session.execute = _record_execute
    fake_factory = lambda: AsyncMock(  # noqa: E731
        __aenter__=AsyncMock(return_value=fake_session),
        __aexit__=AsyncMock(return_value=None),
    )
    fake_engine = AsyncMock()

    @asynccontextmanager
    async def _conn_cm() -> Any:
        yield AsyncMock()

    fake_engine.connect = lambda: _conn_cm()

    with (
        patch.dict(
            "os.environ",
            {
                "T06_POSTGRES_TEST": "1",
                "TEST_DATABASE_URL": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_t03_test_ci",
                "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
            },
            clear=False,
        ),
        patch.object(pg_mod, "create_engine", return_value=fake_engine),
        patch.object(pg_mod, "async_sessionmaker", return_value=fake_factory),
        patch.object(pg_mod, "verify_test_connection", AsyncMock(return_value=None)),
        patch(
            "app.db.session.verify_runtime_role",
            AsyncMock(side_effect=RuntimeError("UNSAFE_RUNTIME_ROLE")),
        ),
    ):
        with pytest.raises(RuntimeError, match="UNSAFE_RUNTIME_ROLE"):
            await pg_mod.test_pg_t07_rejected_csrf_preserves_activity_and_expired_revokes()

    assert not any("INSERT" in sql.upper() or "UPDATE" in sql.upper() for sql in executed_sql)
