"""Unit, cache, distance, and ASGI security tests for T-19 Geoapify service."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import math
import traceback
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl
from redis.exceptions import ConnectionError as RedisConnectionError

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.logging import JsonFormatter
from app.core.rate_limit import (
    RULE_GEO_AUTOCOMPLETE_USER,
    clear_in_memory_rate_limits_sync,
    set_redis_client_override,
)
from app.core.sentry import sanitize_event
from app.db.session import get_session_factory
from app.main import create_app
from app.schemas.geo import GeoAutocompleteResponse
from app.services import geo_service
from scripts.check_t08_redis_junit import (
    EXPECTED_T19_REDIS_MODULE,
    EXPECTED_T19_REDIS_TESTS,
    validate_t19_redis_junit,
)

pytestmark = pytest.mark.anyio

FAKE_API_KEY = "fake-geoapify-server-key-never-leak-999"


def _settings(
    *,
    auth_enabled: bool = True,
    api_key: str | None = FAKE_API_KEY,
    rate_limit_enabled: bool = True,
) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t19-unit-test-csrf-secret-key-at-least-32-chars",
        rate_limit_enabled=rate_limit_enabled,
        geoapify_api_key=api_key,
    )


class _FakeRedis:
    def __init__(self, *, fail_get: bool = False, fail_set: bool = False) -> None:
        self.store: dict[str, tuple[str, int | None]] = {}
        self.fail_get = fail_get
        self.fail_set = fail_set

    async def get(self, key: str) -> str | None:
        if self.fail_get:
            raise RedisConnectionError("redis down")
        entry = self.store.get(key)
        return entry[0] if entry is not None else None

    async def set(self, key: str, value: str, ex: int | None = None) -> None:
        if self.fail_set:
            raise RedisConnectionError("redis down")
        self.store[key] = (value, ex)


def _geojson_response(
    *,
    formatted: str = "Tadong, Gangtok, Sikkim 737102, India",
    lon: float = 88.602,
    lat: float = 27.318,
) -> dict[str, object]:
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                "properties": {
                    "formatted": formatted,
                    "datasource": {"attribution": "Synthetic source credit"},
                    "address_line1": "Tadong",
                    "suburb": "Tadong",
                    "city": "Gangtok",
                    "place_id": "place-123",
                    "country_code": "in",
                },
            }
        ],
    }


def test_haversine_distance_km_and_validation() -> None:
    assert geo_service.haversine_distance_km(27.3314, 88.6138, 27.3314, 88.6138) == 0.0

    # Gangtok MG Marg to Tadong (~1.9 km straight-line)
    d_ab = geo_service.haversine_distance_km(27.3314, 88.6138, 27.3180, 88.6020)
    d_ba = geo_service.haversine_distance_km(27.3180, 88.6020, 27.3314, 88.6138)
    assert d_ab == pytest.approx(d_ba, rel=1e-12)
    assert 1.5 <= d_ab <= 2.5

    # Equator 1 degree longitude (~111.195 km)
    eq_deg = geo_service.haversine_distance_km(0.0, 0.0, 0.0, 1.0)
    assert 111.0 <= eq_deg <= 111.5

    # Antimeridian crossing (0.2 deg apart, not 359.8 deg)
    antimeridian = geo_service.haversine_distance_km(0.0, 179.9, 0.0, -179.9)
    assert 20.0 <= antimeridian <= 25.0

    # Antipodal poles
    poles = geo_service.haversine_distance_km(90.0, 0.0, -90.0, 0.0)
    assert math.isfinite(poles)
    assert 20000.0 <= poles <= 20020.0

    for bad_lat, bad_lon in [
        (90.1, 88.6),
        (-90.1, 88.6),
        (27.3, 180.1),
        (27.3, -180.1),
        (float("nan"), 88.6),
        (27.3, float("inf")),
        (True, 88.6),
    ]:
        with pytest.raises(AppError) as exc_info:
            geo_service.haversine_distance_km(bad_lat, bad_lon, 27.3, 88.6)
        assert exc_info.value.code == "INVALID_COORDINATES"


async def test_geoapify_provider_contract_and_24h_cache_behavior() -> None:
    fake_redis = _FakeRedis()
    set_redis_client_override(fake_redis)
    captured_requests: list[httpx.Request] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        captured_requests.append(request)
        path = request.url.path
        if path.endswith("/autocomplete"):
            return httpx.Response(200, json=_geojson_response())
        if path.endswith("/search"):
            return httpx.Response(200, json=_geojson_response(formatted="ICFAI University Sikkim"))
        if path.endswith("/reverse"):
            return httpx.Response(200, json=_geojson_response(formatted="Near Tadong, Gangtok"))
        return httpx.Response(404)

    try:
        cfg = _settings()
        async with httpx.AsyncClient(transport=httpx.MockTransport(_handler)) as client:
            first = await geo_service.autocomplete(
                "  Tadong   Gangtok ", settings=cfg, http_client=client
            )
            assert first.cached is False
            assert len(first.suggestions) == 1
            assert first.suggestions[0].attribution == "Synthetic source credit"
            assert first.suggestions[0].lat == 27.318
            assert first.suggestions[0].lon == 88.602

            # Verify query parameters sent to Geoapify
            req = captured_requests[0]
            assert req.headers["Accept-Encoding"] == "identity"
            assert str(req.url).startswith("https://api.geoapify.com/v1/geocode/autocomplete")
            assert req.url.params["text"] == "Tadong Gangtok"
            assert req.url.params["filter"] == "countrycode:in"
            assert req.url.params["bias"] == "proximity:88.61,27.33"
            assert req.url.params["limit"] == "5"
            assert req.url.params["lang"] == "en"
            assert req.url.params["apiKey"] == FAKE_API_KEY

            # Repeat equivalent query hits cache (provider call count remains 1)
            second = await geo_service.autocomplete(
                "tadong gangtok", settings=cfg, http_client=client
            )
            assert second.cached is True
            assert len(captured_requests) == 1

            # Verify 24h TTL and no secret/raw query in cache key
            assert len(fake_redis.store) == 1
            cache_key, (_, ttl) = next(iter(fake_redis.store.items()))
            assert ttl == 86400
            assert FAKE_API_KEY not in cache_key
            assert "tadong" not in cache_key.lower()

            # Forward & reverse geocode use distinct cache keys and hit respective endpoints
            fwd = await geo_service.forward_geocode(
                "ICFAI Sikkim", settings=cfg, http_client=client
            )
            assert fwd is not None and fwd.formatted == "ICFAI University Sikkim"
            rev = await geo_service.reverse_geocode(
                27.318, 88.602, settings=cfg, http_client=client
            )
            assert rev is not None and rev.formatted == "Near Tadong, Gangtok"
            assert len(captured_requests) == 3
            assert captured_requests[1].url.path.endswith("/geocode/search")
            assert captured_requests[1].url.params["limit"] == "1"
            assert captured_requests[2].url.path.endswith("/geocode/reverse")
            assert captured_requests[2].url.params["lat"] == "27.318"
            assert captured_requests[2].url.params["lon"] == "88.602"
            changed = await geo_service.autocomplete(
                "Tadong Gangtok",
                settings=cfg.model_copy(update={"geoapify_lang": "hi"}),
                http_client=client,
            )
            assert not changed.cached and len(captured_requests) == 4
            stored = json.loads(fake_redis.store[cache_key][0])
            assert stored == [item.model_dump() for item in first.suggestions]
            assert FAKE_API_KEY not in fake_redis.store[cache_key][0]

            # Malformed cache entry treated as recoverable miss
            fake_redis.store[cache_key] = ('[{"formatted":"bad","lat":91,"lon":80}]', 86400)
            refetched = await geo_service.autocomplete(
                "tadong gangtok", settings=cfg, http_client=client
            )
            assert refetched.cached is False
            assert len(captured_requests) == 5
    finally:
        set_redis_client_override(None)


async def test_geoapify_error_handling_empty_results_and_secret_redaction(
    caplog: pytest.LogCaptureFixture,
) -> None:
    fake_redis = _FakeRedis()
    set_redis_client_override(fake_redis)
    cfg = _settings()
    assert FAKE_API_KEY not in repr(cfg)
    assert FAKE_API_KEY not in cfg.model_dump_json()
    private_text = "Private Address Fixture"
    diagnostic = (
        f"https://api.geoapify.com/v1/geocode/search?text={private_text}&apiKey={FAKE_API_KEY}"
    )
    record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, "%s", (diagnostic,), None)
    safe_outputs = [
        JsonFormatter().format(record),
        str(
            sanitize_event(
                {
                    "request": {"url": diagnostic},
                    "message": diagnostic,
                    "breadcrumbs": {"values": [{"message": diagnostic}]},
                    "exception": {"values": [{"value": diagnostic}]},
                },
                {},
            )
        ),
    ]
    for output in safe_outputs:
        assert FAKE_API_KEY not in output and private_text not in output

    try:
        # 1. Empty results
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(
                lambda _req: httpx.Response(200, json={"type": "FeatureCollection", "features": []})
            )
        ) as client:
            empty_res = await geo_service.autocomplete(
                "zzz unknown place", settings=cfg, http_client=client
            )
            assert empty_res.suggestions == []

            repeat = await geo_service.autocomplete(
                "zzz unknown place", settings=cfg, http_client=client
            )
            assert repeat.cached and not repeat.suggestions
        fake_redis.store.clear()

        async def unexpected_body() -> AsyncIterator[bytes]:
            pytest.fail("Encoded body should be rejected before reading")
            yield b""

        for response in (
            httpx.Response(200, headers={"Content-Encoding": "gzip"}, content=unexpected_body()),
            httpx.Response(
                200,
                content=b" " * geo_service._MAX_RESULT_BYTES
                + json.dumps(_geojson_response()).encode(),
            ),
        ):
            transport = httpx.MockTransport(lambda _req, reply=response: reply)
            async with httpx.AsyncClient(transport=transport) as client:
                with pytest.raises(AppError) as invalid:
                    await geo_service.autocomplete(
                        "Large response", settings=cfg, http_client=client
                    )
            assert invalid.value.code == "GEO_INVALID_RESPONSE"
            assert not fake_redis.store

        # 2. Provider 401, 429, 500, invalid payload, timeout, network error (none cached!)
        for status_code, body, expected_code in [
            (302, _geojson_response(), "GEO_PROVIDER_ERROR"),
            (200, _geojson_response(formatted=FAKE_API_KEY), "GEO_INVALID_RESPONSE"),
            (
                200,
                {**_geojson_response(), "metadata": {"apiKey": FAKE_API_KEY}},
                "GEO_INVALID_RESPONSE",
            ),
            (401, {"message": "bad key"}, "GEO_PROVIDER_AUTH_FAILED"),
            (429, {"message": "quota"}, "GEO_QUOTA_EXCEEDED"),
            (500, {"message": "oops"}, "GEO_PROVIDER_ERROR"),
            (
                200,
                {
                    "type": "FeatureCollection",
                    "features": [
                        {
                            "type": "Feature",
                            "geometry": {"type": "Point", "coordinates": [200.0, 27.0]},
                            "properties": {"formatted": "Bad"},
                        }
                    ],
                },
                "GEO_INVALID_RESPONSE",
            ),
        ]:
            async with httpx.AsyncClient(
                transport=httpx.MockTransport(
                    lambda _req, sc=status_code, b=body: httpx.Response(sc, json=b)
                )
            ) as client:
                with pytest.raises(AppError) as exc_info:
                    await geo_service.autocomplete(
                        "Tadong Gangtok", settings=cfg, http_client=client
                    )
                assert exc_info.value.code == expected_code
                assert FAKE_API_KEY not in exc_info.value.message
                assert len(fake_redis.store) == 0

        # Network exception containing secret URL must never leak apiKey to logs or AppError
        def _raise_connect(req: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError(f"Failed connecting to {req.url}")

        with caplog.at_level(logging.WARNING):
            async with httpx.AsyncClient(transport=httpx.MockTransport(_raise_connect)) as client:
                with pytest.raises(AppError) as net_exc:
                    await geo_service.autocomplete(
                        "Tadong Gangtok", settings=cfg, http_client=client
                    )
                assert net_exc.value.code == "GEO_NETWORK_ERROR"
                assert FAKE_API_KEY not in "".join(traceback.format_exception(net_exc.value))
                assert net_exc.value.__context__ is None

        def _raise_timeout(req: httpx.Request) -> httpx.Response:
            raise httpx.ReadTimeout(f"Timeout on {req.url}")

        with caplog.at_level(logging.WARNING):
            async with httpx.AsyncClient(transport=httpx.MockTransport(_raise_timeout)) as client:
                with pytest.raises(AppError) as to_exc:
                    await geo_service.autocomplete(
                        "Tadong Gangtok", settings=cfg, http_client=client
                    )
                assert to_exc.value.code == "GEO_TIMEOUT"
                assert FAKE_API_KEY not in "".join(traceback.format_exception(to_exc.value))

        async def slow(_request: httpx.Request) -> httpx.Response:
            await asyncio.sleep(1)
            return httpx.Response(200, json=_geojson_response())

        async with httpx.AsyncClient(transport=httpx.MockTransport(slow)) as client:
            with pytest.raises(AppError) as deadline:
                await geo_service.autocomplete(
                    "Delayed lookup",
                    settings=cfg.model_copy(update={"geoapify_timeout_seconds": 0.02}),
                    http_client=client,
                )
            assert deadline.value.code == "GEO_TIMEOUT"

        for rec in caplog.records:
            assert FAKE_API_KEY not in rec.getMessage()

        # 3. Missing API key returns GEO_UNAVAILABLE while app startup/healthz still succeed
        no_key_cfg = _settings(api_key=None)
        with pytest.raises(AppError) as unavail_exc:
            await geo_service.autocomplete("Tadong Gangtok", settings=no_key_cfg)
        assert unavail_exc.value.code == "GEO_UNAVAILABLE"

        # 4. Redis outage falls back cleanly to provider
        set_redis_client_override(_FakeRedis(fail_get=True, fail_set=True))
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(
                lambda _req: httpx.Response(200, json=_geojson_response())
            )
        ) as client:
            res = await geo_service.autocomplete("Tadong Gangtok", settings=cfg, http_client=client)
            assert res.cached is False
            assert len(res.suggestions) == 1
    finally:
        set_redis_client_override(None)


def test_geo_autocomplete_endpoint_auth_rate_limit_and_disabled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clear_in_memory_rate_limits_sync()
    readiness_check = AsyncMock()
    monkeypatch.setattr("app.api.v1.health.check_database", readiness_check)
    disabled_app = create_app(_settings(auth_enabled=False, api_key=None))
    with TestClient(disabled_app) as client:
        assert client.get("/healthz").status_code == 200
        assert client.get("/readyz").json() == {"status": "ready"}
        readiness_check.assert_awaited_once_with(disabled_app.state.settings)
        assert client.get("/api/v1/geo/autocomplete?text=Tadong").status_code == 404
        schema = client.get("/openapi.json")
        assert schema.status_code == 200
        paths = schema.json()["paths"]
        assert "/healthz" in paths and "/api/v1/geo/autocomplete" not in paths

    cfg = _settings(auth_enabled=True, rate_limit_enabled=True)
    app = create_app(cfg)
    user_id = uuid4()
    raw_token = "t19-valid-session-token-with-sufficient-entropy-0001"
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()

    active_user = SimpleNamespace(
        id=user_id,
        email="user@dormiostay.test",
        role="tenant",
        status="active",
        email_verified_at=datetime.now(UTC),
    )
    suspended_user = SimpleNamespace(
        id=user_id,
        email="user@dormiostay.test",
        role="tenant",
        status="suspended",
        email_verified_at=datetime.now(UTC),
    )
    valid_session = SimpleNamespace(
        id=uuid4(),
        user_id=user_id,
        token_hash=token_hash,
        revoked_at=None,
        absolute_expires_at=datetime.now(UTC) + timedelta(days=1),
        expires_at=datetime.now(UTC) + timedelta(hours=1),
        last_activity_at=datetime.now(UTC),
    )
    current: dict[str, object] = {"user": active_user}

    @asynccontextmanager
    async def _fake_verified_tx(*_args: object, **_kwargs: object) -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    async def lookup(_session: object, digest: str) -> tuple[object, object] | None:
        return (valid_session, current["user"]) if digest == token_hash else None

    monkeypatch.setattr("app.api.deps.verified_transaction", _fake_verified_tx)
    monkeypatch.setattr(
        "app.db.repositories.session_repo.get_session_with_user_by_token_hash", lookup
    )
    monkeypatch.setattr(
        "app.db.repositories.session_repo.update_session_activity", AsyncMock(return_value=True)
    )
    real_autocomplete = geo_service.autocomplete
    monkeypatch.setattr(
        geo_service,
        "autocomplete",
        AsyncMock(return_value=GeoAutocompleteResponse(suggestions=[], cached=False)),
    )

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_session_factory] = lambda: object()

    with TestClient(app, base_url="https://testserver") as client:
        assert client.get("/api/v1/geo/autocomplete?text=Tadong").status_code == 401
        assert (
            client.get(
                "/api/v1/geo/autocomplete?text=Tadong",
                cookies={cfg.session_cookie_name: raw_token},
                headers={"Authorization": f"Bearer {raw_token}"},
            ).status_code
            == 400
        )

        # Web cookie request
        web_ok = client.get(
            "/api/v1/geo/autocomplete?text=Tadong",
            cookies={cfg.session_cookie_name: raw_token},
        )
        assert web_ok.status_code == 200
        assert FAKE_API_KEY not in str(app.openapi())
        assert FAKE_API_KEY not in web_ok.text
        assert web_ok.headers["Cache-Control"] == "no-store"
        app.dependency_overrides[get_settings] = lambda: cfg.model_copy(
            update={"rate_limit_enabled": False}
        )
        blocked = client.get(
            "/api/v1/geo/autocomplete?text=Tadong", cookies={cfg.session_cookie_name: raw_token}
        )
        assert blocked.status_code == 503
        assert blocked.json()["error"]["code"] == "GEO_UNAVAILABLE"
        assert blocked.headers["Cache-Control"] == "no-store"
        app.dependency_overrides[get_settings] = lambda: cfg

        # Native Bearer request
        native_ok = client.get(
            "/api/v1/geo/autocomplete?text=Tadong",
            headers={"Authorization": f"Bearer {raw_token}"},
        )
        assert native_ok.status_code == 200

        # Suspended user rejected
        current["user"] = suspended_user
        assert (
            client.get(
                "/api/v1/geo/autocomplete?text=Tadong",
                headers={"Authorization": f"Bearer {raw_token}"},
            ).status_code
            == 403
        )
        current["user"] = active_user

        # Short/whitespace query rejected (use real _normalize_query_text via unmocked validation)
        monkeypatch.setattr(geo_service, "autocomplete", real_autocomplete)
        bad = client.get(
            "/api/v1/geo/autocomplete?text=Tadong", headers={"Authorization": "Bearer unknown"}
        )
        assert bad.json()["error"]["code"] == "SESSION_INVALID"
        assert bad.headers["Cache-Control"] == "no-store"
        valid_session.revoked_at = datetime.now(UTC)
        assert (
            client.get(
                "/api/v1/geo/autocomplete?text=Tadong",
                headers={"Authorization": f"Bearer {raw_token}"},
            ).json()["error"]["code"]
            == "SESSION_REVOKED"
        )
        valid_session.revoked_at = None
        active_user.status = "banned"
        assert (
            client.get(
                "/api/v1/geo/autocomplete?text=Tadong",
                headers={"Authorization": f"Bearer {raw_token}"},
            ).json()["error"]["code"]
            == "ACCOUNT_DISABLED"
        )
        active_user.status = "active"
        assert (
            client.get(
                "/api/v1/geo/autocomplete?text=a%20b",
                headers={"Authorization": f"Bearer {raw_token}"},
            ).status_code
            == 422
        )

        # Enforce in-memory fallback rate limit (20/min)
        monkeypatch.setattr(
            geo_service,
            "autocomplete",
            AsyncMock(return_value=GeoAutocompleteResponse(suggestions=[], cached=True)),
        )
        # Already used 3 requests above out of fallback_max_requests=20
        for _ in range(RULE_GEO_AUTOCOMPLETE_USER.fallback_max_requests - 3):
            assert (
                client.get(
                    "/api/v1/geo/autocomplete?text=Tadong",
                    headers={"Authorization": f"Bearer {raw_token}"},
                ).status_code
                == 200
            )
        rate_limited = client.get(
            "/api/v1/geo/autocomplete?text=Tadong",
            headers={"Authorization": f"Bearer {raw_token}"},
        )
        assert rate_limited.status_code == 429
        assert int(rate_limited.headers["Retry-After"]) > 0
        assert rate_limited.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"
        original_id = active_user.id
        active_user.id = uuid4()
        assert (
            client.get(
                "/api/v1/geo/autocomplete?text=Tadong",
                headers={"Authorization": f"Bearer {raw_token}"},
            ).status_code
            == 200
        )
        active_user.id = original_id
    clear_in_memory_rate_limits_sync()


def test_t19_redis_junit_checker_enforces_mandatory_identities(tmp_path: Path) -> None:
    xml_path = tmp_path / "t19.xml"
    cases = "\n".join(
        f'    <testcase classname="{EXPECTED_T19_REDIS_MODULE}" name="{name}" time="0.1"/>'
        for name in EXPECTED_T19_REDIS_TESTS
    )
    xml_path.write_text(
        f'<?xml version="1.0" encoding="utf-8"?>\n'
        f'<testsuites><testsuite name="pytest" tests="{len(EXPECTED_T19_REDIS_TESTS)}" '
        f'errors="0" failures="0" skipped="0">\n{cases}\n</testsuite></testsuites>\n',
        encoding="utf-8",
    )
    env = {"T08_REDIS_TEST": "1", "REDIS_URL": "redis://localhost:6379/15"}
    total, verified = validate_t19_redis_junit(xml_path, env=env)
    assert total == len(EXPECTED_T19_REDIS_TESTS)
    assert verified == list(EXPECTED_T19_REDIS_TESTS)

    with pytest.raises(ValueError, match="6379"):
        validate_t19_redis_junit(
            xml_path, env={"T08_REDIS_TEST": "1", "REDIS_URL": "redis://localhost:6380/15"}
        )

    valid = xml_path.read_text()
    for invalid in (
        valid.replace("</testsuites>", ""),
        valid.replace(cases, "").replace('tests="1"', 'tests="0"'),
        valid.replace(cases, cases * 2).replace('tests="1"', 'tests="2"'),
        *(valid.replace("/>", f"><{tag}/></testcase>") for tag in ("skipped", "failure", "error")),
        valid.replace("<testsuites>", '<testsuites tests="2">'),
        valid.replace("</testsuite>", "<extension><testcase/></extension></testsuite>"),
        valid.replace("</testsuite>", "<testsuite/></testsuite>"),
        valid.replace("</testsuite>", "<extension><failure/></extension></testsuite>"),
        valid.replace("</testsuites>", "<extension/></testsuites>"),
    ):
        xml_path.write_text(invalid)
        with pytest.raises(ValueError):
            validate_t19_redis_junit(xml_path, env=env)
