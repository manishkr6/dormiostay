"""GET /api/v1/geo/reverse: access, validation, limits, provider failures and privacy."""

from __future__ import annotations

import hashlib
import logging
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl

from app.core.config import Settings, get_settings
from app.core.logging import JsonFormatter
from app.core.rate_limit import RULE_GEO_REVERSE_USER, clear_in_memory_rate_limits_sync
from app.db.session import get_session_factory
from app.main import create_app
from app.services import geo_service
from scripts.seed_locations import GANGTOK_NEIGHBOURHOODS, LOCATION_COORDINATES

KEY = "fake-geoapify-server-key-never-leak-777"
TOKEN = "geo-reverse-session-token-with-sufficient-entropy-01"
PATH = "/api/v1/geo/reverse"
HERE = {"lat": 27.311594, "lon": 88.592207}
ADDRESS = "1 Synthetic Road, Tadong, Gangtok - 737102, SK, India"


def _answer(**properties: object) -> dict[str, object]:
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [88.5922, 27.3116]},
                "properties": {
                    "formatted": ADDRESS,
                    "address_line1": "1 Synthetic Road",
                    "suburb": "Tadong",
                    "city": "Gangtok",
                    "country_code": "in",
                    **properties,
                },
            }
        ],
    }


class _Api:
    def __init__(self) -> None:
        self.settings = Settings(  # type: ignore[call-arg]
            _env_file=None,
            app_env="development",
            database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
            frontend_origin=AnyHttpUrl("http://localhost:5173"),
            auth_endpoints_enabled=True,
            csrf_secret_key="geo-reverse-unit-test-csrf-secret-32-chars",
            rate_limit_enabled=True,
            geoapify_api_key=KEY,
        )
        self.user = SimpleNamespace(
            id=uuid4(),
            email="owner@dormiostay.test",
            role="owner",
            status="active",
            email_verified_at=datetime.now(UTC),
        )
        self.reply: Callable[[httpx.Request], httpx.Response] = lambda _request: httpx.Response(
            200, json=_answer()
        )
        self.sent: list[httpx.Request] = []
        self.client: TestClient

    def provider(self, request: httpx.Request) -> httpx.Response:
        self.sent.append(request)
        return self.reply(request)

    def get(self, params: dict[str, Any] | None = None, *, signed_in: bool = True) -> Any:
        headers = {"Authorization": f"Bearer {TOKEN}"} if signed_in else {}
        return self.client.get(PATH, params=HERE if params is None else params, headers=headers)


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch) -> Iterator[_Api]:
    clear_in_memory_rate_limits_sync()
    api = _Api()
    app = create_app(api.settings)
    digest = hashlib.sha256(TOKEN.encode()).hexdigest()
    now = datetime.now(UTC)
    session = SimpleNamespace(
        id=uuid4(),
        user_id=api.user.id,
        token_hash=digest,
        revoked_at=None,
        absolute_expires_at=now + timedelta(days=1),
        expires_at=now + timedelta(hours=1),
        last_activity_at=now,
    )

    @asynccontextmanager
    async def transaction(*_args: object, **_kwargs: object) -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    async def lookup(_session: object, token_hash: str) -> tuple[object, object] | None:
        return (session, api.user) if token_hash == digest else None

    monkeypatch.setattr("app.api.deps.verified_transaction", transaction)
    monkeypatch.setattr(
        "app.db.repositories.session_repo.get_session_with_user_by_token_hash", lookup
    )
    monkeypatch.setattr(
        "app.db.repositories.session_repo.update_session_activity", AsyncMock(return_value=True)
    )
    real = geo_service._call_geoapify

    async def through(*args: Any, **kwargs: Any) -> Any:
        async with httpx.AsyncClient(transport=httpx.MockTransport(api.provider)) as provider:
            return await real(*args, **{**kwargs, "http_client": provider})

    monkeypatch.setattr(geo_service, "_call_geoapify", through)
    app.dependency_overrides[get_settings] = lambda: api.settings
    app.dependency_overrides[get_session_factory] = lambda: object()
    with TestClient(app, base_url="https://testserver") as client:
        api.client = client
        yield api
    clear_in_memory_rate_limits_sync()


def test_needs_a_session(api: _Api) -> None:
    response = api.get(signed_in=False)
    assert response.status_code == 401
    assert response.headers["Cache-Control"] == "no-store"
    assert api.sent == []


def test_answers_an_owner_who_is_not_approved(api: _Api, monkeypatch: pytest.MonkeyPatch) -> None:
    # The approval of an Owner is never looked up, so no application status can refuse the call.
    approval = AsyncMock(side_effect=AssertionError("approval must not be checked"))
    monkeypatch.setattr("app.db.repositories.host_application_repo.get_by_owner_id", approval)
    response = api.get()
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    assert response.json() == {
        "result": {
            "attribution": None,
            "formatted": ADDRESS,
            "address_line1": "1 Synthetic Road",
            "suburb": "Tadong",
            "city": "Gangtok",
            "lat": 27.3116,
            "lon": 88.5922,
            "place_id": None,
            "country_code": "in",
        }
    }
    approval.assert_not_called()
    (sent,) = api.sent
    assert (sent.url.host, sent.url.path) == ("api.geoapify.com", "/v1/geocode/reverse")
    assert KEY not in response.text


def test_refuses_a_disabled_account(api: _Api) -> None:
    api.user.status = "suspended"
    assert api.get().json()["error"]["code"] == "ACCOUNT_DISABLED"
    assert api.sent == []


@pytest.mark.parametrize(
    "change",
    [
        {"lat": 90.1},
        {"lat": -90.1},
        {"lon": 180.1},
        {"lon": -180.1},
        {"lat": "NaN"},
        {"lon": "Infinity"},
        {"lat": "north"},
        {"lat": None},
    ],
)
def test_refuses_invalid_coordinates(api: _Api, change: dict[str, Any]) -> None:
    params = {name: value for name, value in {**HERE, **change}.items() if value is not None}
    response = api.get(params)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert api.sent == []


def test_no_address_nearby_is_not_an_error(api: _Api) -> None:
    api.reply = lambda _request: httpx.Response(
        200, json={"type": "FeatureCollection", "features": []}
    )
    response = api.get()
    assert (response.status_code, response.json()) == (200, {"result": None})


def test_limits_each_user_on_its_own_counter(api: _Api) -> None:
    for _ in range(RULE_GEO_REVERSE_USER.fallback_max_requests):
        assert api.get().status_code == 200
    limited = api.get()
    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"
    assert int(limited.headers["Retry-After"]) > 0
    assert len(api.sent) == RULE_GEO_REVERSE_USER.fallback_max_requests
    # The address search of the listing wizard keeps its own allowance.
    search = api.client.get(
        "/api/v1/geo/autocomplete?text=Tadong", headers={"Authorization": f"Bearer {TOKEN}"}
    )
    assert search.status_code == 200
    api.user.id = uuid4()
    assert api.get().status_code == 200


@pytest.mark.parametrize("change", [{"geoapify_api_key": None}, {"rate_limit_enabled": False}])
def test_is_unavailable_without_a_key_or_limits(api: _Api, change: dict[str, Any]) -> None:
    api.settings = api.settings.model_copy(update=change)
    response = api.get()
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "GEO_UNAVAILABLE"
    assert api.sent == []


def _timeout(request: httpx.Request) -> httpx.Response:
    raise httpx.ReadTimeout(f"Timeout on {request.url}")


@pytest.mark.parametrize(
    ("reply", "status", "code"),
    [
        (_timeout, 504, "GEO_TIMEOUT"),
        (lambda _request: httpx.Response(429), 503, "GEO_QUOTA_EXCEEDED"),
        (lambda _request: httpx.Response(500), 502, "GEO_PROVIDER_ERROR"),
    ],
)
def test_provider_failures_are_never_a_500(
    api: _Api, reply: Callable[[httpx.Request], httpx.Response], status: int, code: str
) -> None:
    api.reply = reply
    response = api.get()
    assert (response.status_code, response.json()["error"]["code"]) == (status, code)
    assert KEY not in response.text


@pytest.mark.parametrize("fails", [False, True])
def test_logs_neither_the_position_nor_the_address(
    api: _Api, caplog: pytest.LogCaptureFixture, fails: bool
) -> None:
    if fails:
        api.reply = _timeout
    caplog.set_level(logging.INFO)
    api.get()
    # What the server's own access log would pass on for this request.
    logging.getLogger("uvicorn.access").info(
        '%s - "%s %s HTTP/%s" %d', "203.0.113.1:1", "GET", str(api.sent[0].url), "1.1", 200
    )
    formatter = JsonFormatter()
    output = "\n".join(formatter.format(record) for record in caplog.records)
    assert output
    for private in ("27.31", "88.59", "Synthetic Road", KEY):
        assert private not in output
    # Records of the application itself do not even carry them.
    for record in caplog.records:
        if record.name.startswith("app."):
            text = record.getMessage() + str(record.__dict__)
            assert "27.31" not in text and "Synthetic Road" not in text


def test_seeded_places_lie_in_sikkim() -> None:
    names = {("city", "Gangtok"), *(("neighbourhood", row[0]) for row in GANGTOK_NEIGHBOURHOODS)}
    assert set(LOCATION_COORDINATES) == names
    for latitude, longitude in LOCATION_COORDINATES.values():
        assert 27.07 <= latitude <= 28.13 and 88.0 <= longitude <= 88.93
