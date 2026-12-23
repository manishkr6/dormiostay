"""T-45 API hardening: response headers, hidden interactive docs, strict availability body."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import pytest
from fastapi import FastAPI, Response
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.security_headers import STRICT_TRANSPORT_SECURITY
from app.main import create_app
from app.schemas.owner_dashboard import RoomAvailabilityUpdateRequest

_WEB = "https://app.example.test"
_BASE = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
}
_HOSTED = ("staging", "production")


def _settings(app_env: str, *, auth_enabled: bool = False) -> Settings:
    return Settings.model_validate(
        {
            "app_env": app_env,
            "database_url": "postgresql+asyncpg://dormiostay_app:pw@db.example.test/dormiostay",
            "frontend_origin": _WEB,
            "auth_endpoints_enabled": auth_enabled,
            "csrf_secret_key": "k9vP2mX7qL4nR8wZ1cB5tY3hJ6fN0dG8",
        }
    )


@contextmanager
def _client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, base_url="https://api.example.test", raise_server_exceptions=False) as c:
        yield c


def _security(headers: Any) -> dict[str, str]:
    names = (*_BASE, "strict-transport-security")
    for name in names:
        assert len(headers.get_list(name)) <= 1, name
    return {name: headers[name] for name in names if name in headers}


@pytest.mark.parametrize("app_env", ["development", *_HOSTED])
def test_every_kind_of_response_has_the_security_headers(app_env: str) -> None:
    app = create_app(_settings(app_env))

    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError("unexpected")

    expected = dict(_BASE)
    if app_env != "development":
        expected["strict-transport-security"] = STRICT_TRANSPORT_SECURITY
    preflight = {"Origin": _WEB, "Access-Control-Request-Method": "GET"}
    with _client(app) as client:
        responses = {
            200: client.get("/healthz"),
            404: client.get("/missing"),
            405: client.delete("/healthz"),
            500: client.get("/boom"),
        }
        responses_by_name = {str(code): response for code, response in responses.items()}
        responses_by_name["preflight"] = client.options("/healthz", headers=preflight)
        responses_by_name["schema"] = client.get("/openapi.json")
    for code, response in responses.items():
        assert response.status_code == code
        assert response.headers["x-request-id"]
    for name, response in responses_by_name.items():
        assert _security(response.headers) == expected, name
    assert responses[500].json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
    assert responses[404].json()["error"]["code"] == "NOT_FOUND"


def test_cors_answers_are_unchanged() -> None:
    preflight = {"Access-Control-Request-Method": "PATCH"}
    with _client(create_app(_settings("staging"))) as client:
        allowed = client.options("/healthz", headers={"Origin": _WEB, **preflight})
        refused = client.options(
            "/healthz", headers={"Origin": "https://evil.example.test", **preflight}
        )
    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == _WEB
    assert allowed.headers["access-control-allow-credentials"] == "true"
    assert refused.status_code == 400
    assert "access-control-allow-origin" not in refused.headers


def test_route_headers_and_cookies_are_kept() -> None:
    app = create_app(_settings("production"))

    @app.get("/own-headers")
    async def own_headers(response: Response) -> None:
        response.headers["Cache-Control"] = "public, max-age=300"
        response.headers["Referrer-Policy"] = "same-origin"
        response.set_cookie("a", "1", httponly=True, secure=True, samesite="lax")
        response.set_cookie("b", "2")

    with _client(app) as client:
        response = client.get("/own-headers")
    assert response.headers["cache-control"] == "public, max-age=300"
    assert response.headers.get_list("referrer-policy") == ["same-origin"]
    cookies = response.headers.get_list("set-cookie")
    assert cookies == ["a=1; HttpOnly; Path=/; SameSite=lax; Secure", "b=2; Path=/; SameSite=lax"]


def test_interactive_docs_exist_only_in_development() -> None:
    with _client(create_app(_settings("development"))) as client:
        for path in ("/docs", "/redoc"):
            assert client.get(path).status_code == 200, path
    for app_env in _HOSTED:
        with _client(create_app(_settings(app_env))) as client:
            for path in ("/docs", "/docs/oauth2-redirect", "/redoc"):
                response = client.get(path)
                assert response.status_code == 404, (app_env, path)
                assert response.json()["error"]["code"] == "NOT_FOUND"


@pytest.mark.parametrize("app_env", _HOSTED)
def test_the_schema_still_proves_that_disabled_routes_are_absent(app_env: str) -> None:
    with _client(create_app(_settings(app_env))) as client:
        response = client.get("/openapi.json")
    assert response.status_code == 200
    paths = response.json()["paths"]
    assert "/healthz" in paths
    assert not [path for path in paths if "/auth" in path or "/admin" in path]


@pytest.mark.parametrize("extra", ["total_beds", "is_active", "property_id", "owner_id"])
def test_an_availability_update_rejects_unknown_fields(extra: str) -> None:
    body = {"available_beds": 1, "expected_updated_at": "2026-12-23T06:00:00Z"}
    RoomAvailabilityUpdateRequest.model_validate(body)
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        RoomAvailabilityUpdateRequest.model_validate({**body, extra: 1})
