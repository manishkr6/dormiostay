"""NET-02 temporary proxy diagnostic: closed by default, staging only, secret, minimal output."""

from __future__ import annotations

import hmac
import logging
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from pydantic import ValidationError

from app.core.config import Settings
from app.main import create_app

PATH = "/api/v1/_diagnostics/proxy"
SECRET = "q7Lz2Vn9Xc4Rb8Tk1Wd6Yh3Mf5Jp0GsA"
AUTH = {"X-Proxy-Diagnostics-Secret": SECRET}
PEER = "10.20.0.7"
CLIENT_IP = "203.0.113.9"
FORWARDED = {
    "X-Forwarded-For": f"{CLIENT_IP}, 10.20.0.8",
    "CF-Connecting-IP": CLIENT_IP,
    "True-Client-IP": CLIENT_IP,
    "CF-Ray": "8f00ba4dcafe-SIN",
    "X-Forwarded-Proto": "https",
}


def _settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "app_env": "staging",
        "database_url": "postgresql+asyncpg://dormiostay_app:pw@db.example.test/dormiostay",
        "frontend_origin": "https://app.example.test",
        "proxy_diagnostics_enabled": True,
        "proxy_diagnostics_secret": SECRET,
        **overrides,
    }
    # `None` leaves a setting out, so its built-in default applies.
    return Settings.model_validate({k: v for k, v in values.items() if v is not None})


def _client(settings: Settings) -> TestClient:
    # Plain HTTP from a private peer, as an API behind a TLS-terminating proxy sees it.
    return TestClient(
        create_app(settings),
        base_url="http://api.example.test",
        client=(PEER, 50000),
        follow_redirects=False,
    )


def _assert_same_as_unknown_path(client: TestClient, response: Response) -> None:
    unknown = client.get("/api/v1/_diagnostics/unknown")
    assert response.status_code == unknown.status_code == 404
    bodies = [response.json()["error"], unknown.json()["error"]]
    headers = [dict(response.headers), dict(unknown.headers)]
    for body in bodies:
        assert body.pop("request_id")
    for header in headers:
        assert header.pop("x-request-id")
    assert bodies[0] == bodies[1]
    assert headers[0] == headers[1]


def test_disabled_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("PROXY_DIAGNOSTICS_ENABLED", raising=False)
    settings = _settings(proxy_diagnostics_enabled=None)
    assert settings.app_env == "staging"
    assert settings.proxy_diagnostics_enabled is False
    client = _client(settings)
    _assert_same_as_unknown_path(client, client.get(PATH, headers=AUTH))


@pytest.mark.parametrize("app_env", ["development", "production"])
def test_flag_is_ignored_outside_staging(app_env: str) -> None:
    client = _client(_settings(app_env=app_env))
    _assert_same_as_unknown_path(client, client.get(PATH, headers=AUTH))


@pytest.mark.parametrize(
    "headers",
    [
        [],
        [("X-Proxy-Diagnostics-Secret", "")],
        [("X-Proxy-Diagnostics-Secret", SECRET[:-1])],
        [("X-Proxy-Diagnostics-Secret", SECRET.lower())],
        [("X-Proxy-Diagnostics-Secret", b"\xff" * 32)],
        [("X-Proxy-Diagnostics-Secret", SECRET), ("X-Proxy-Diagnostics-Secret", SECRET)],
        [("Authorization", f"Bearer {SECRET}")],
    ],
    ids=["missing", "empty", "short", "wrong-case", "non-ascii", "duplicate", "other-header"],
)
def test_missing_or_bad_secret_is_an_ordinary_404(headers: list[tuple[str, str | bytes]]) -> None:
    client = _client(_settings())
    raw = [(k.encode(), v if isinstance(v, bytes) else v.encode()) for k, v in headers]
    _assert_same_as_unknown_path(client, client.get(PATH, headers=raw))
    # The route is live, so the refusal came from the secret check.
    assert client.get(PATH, headers=AUTH).status_code == 200


def test_other_methods_and_trailing_slash_do_not_reveal_the_route() -> None:
    client = _client(_settings())
    for method in ("POST", "PUT", "PATCH", "DELETE", "OPTIONS", "TRACE"):
        _assert_same_as_unknown_path(client, client.request(method, PATH))
        _assert_same_as_unknown_path(client, client.request(method, PATH, headers=AUTH))
    _assert_same_as_unknown_path(client, client.get(f"{PATH}/"))
    assert client.head(PATH).status_code == 404
    assert "_diagnostics" not in client.get("/openapi.json").text


def test_secret_uses_constant_time_comparison(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[tuple[bytes, bytes]] = []
    real = hmac.compare_digest

    def spy(a: bytes, b: bytes) -> bool:
        calls.append((a, b))
        return real(a, b)

    monkeypatch.setattr("app.api.v1.proxy_diagnostics.hmac.compare_digest", spy)
    client = _client(_settings())
    assert client.get(PATH, headers={"X-Proxy-Diagnostics-Secret": "wrong"}).status_code == 404
    assert client.get(PATH, headers=AUTH).status_code == 200
    assert calls == [(b"wrong", SECRET.encode()), (SECRET.encode(), SECRET.encode())]


@pytest.mark.parametrize(
    ("trusted", "resolved_ip", "resolved_proto"),
    [([], PEER, "http"), (["10.20.0.0/24"], CLIENT_IP, "https")],
    ids=["no-trusted-proxies", "trusted-chain"],
)
def test_valid_secret_returns_only_the_proxy_fields(
    trusted: list[str], resolved_ip: str, resolved_proto: str
) -> None:
    client = _client(_settings(trusted_proxies=trusted))
    private = {"Cookie": "dormiostay_session=cookie-canary", "Authorization": "Bearer auth-canary"}
    response = client.get(PATH, headers={**AUTH, **FORWARDED, **private})
    assert response.status_code == 200
    assert response.headers.get_list("cache-control") == ["no-store"]
    assert response.json() == {
        "client_host": PEER,
        "x_forwarded_for": [FORWARDED["X-Forwarded-For"]],
        "cf_connecting_ip": [CLIENT_IP],
        "true_client_ip": [CLIENT_IP],
        "cf_ray": [FORWARDED["CF-Ray"]],
        "x_forwarded_proto": ["https"],
        "request_scheme": "http",
        "resolved_client_ip": resolved_ip,
        "resolved_proto": resolved_proto,
    }
    everything = response.text + str(response.headers)
    for canary in ("cookie-canary", "auth-canary", SECRET):
        assert canary not in everything


def test_absent_and_duplicate_forwarding_headers_stay_visible() -> None:
    client = _client(_settings(trusted_proxies=[PEER]))
    absent = client.get(PATH, headers=AUTH).json()
    assert absent["x_forwarded_for"] == absent["cf_connecting_ip"] == []
    duplicate = client.get(
        PATH,
        headers=[
            *AUTH.items(),
            ("X-Forwarded-For", CLIENT_IP),
            ("X-Forwarded-For", "198.51.100.4"),
        ],
    ).json()
    assert duplicate["x_forwarded_for"] == [CLIENT_IP, "198.51.100.4"]
    assert duplicate["resolved_client_ip"] == PEER


def test_application_logs_carry_no_request_data(caplog: pytest.LogCaptureFixture) -> None:
    client = _client(_settings())
    private = {"Cookie": "dormiostay_session=cookie-canary", "Authorization": "Bearer auth-canary"}
    with caplog.at_level(logging.DEBUG):
        client.get(PATH, headers={**AUTH, **FORWARDED, **private})
        client.get(PATH, headers={**FORWARDED, **private})
    logged = " ".join(str(vars(record)) for record in caplog.records)
    for value in (SECRET, CLIENT_IP, PEER, "cookie-canary", "auth-canary"):
        assert value not in logged


@pytest.mark.parametrize("secret", ["", "too-short", "a" * 40, f"{'x' * 5}{' ' * 40}"])
def test_enabled_staging_requires_a_strong_secret(secret: str) -> None:
    with pytest.raises(ValidationError) as error:
        _settings(proxy_diagnostics_secret=secret)
    assert "PROXY_DIAGNOSTICS_SECRET" in str(error.value)
    # Unused configuration must not stop another environment from starting.
    assert _settings(app_env="production", proxy_diagnostics_secret=secret)
    assert _settings(proxy_diagnostics_enabled=False, proxy_diagnostics_secret=secret)


def test_secret_is_redacted_from_settings_output() -> None:
    settings = _settings()
    assert SECRET not in repr(settings)
    assert settings.model_dump()["proxy_diagnostics_secret"] == "***"
