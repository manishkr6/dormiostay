"""Unit and ASGI tests for the T-27M native view-counting transport and its CSRF boundary."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
import pytest
from starlette.requests import Request

from app.core import csrf
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.models import User
from app.db.session import get_public_search_session, get_session_factory
from app.main import create_app
from app.services import auth_service
from app.services import property_view_service as pvs

pytestmark = pytest.mark.anyio

_NATIVE = {"X-Client-Type": "native", "Content-Type": "application/json"}
_NONCE_A = "3f1c2b8e-9d4a-4c6b-8e2f-1a2b3c4d5e6f"
_NONCE_B = "7a6b5c4d-3e2f-4a1b-9c8d-0e1f2a3b4c5d"
_VIEW = "/api/v1/properties/pine-ridge-2/views"


def _settings(*, rate_limit_enabled: bool = False) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t27m-unit-test-csrf-secret-key-32bytes!",
        rate_limit_enabled=rate_limit_enabled,
        redis_url=None,  # deterministic: never the environment's Redis
    )


def _app(cfg: Settings) -> Any:
    app = create_app(cfg)

    async def _fake_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_public_search_session] = _fake_session
    app.dependency_overrides[get_session_factory] = lambda: object()
    return app


def _client(app: Any, *, scheme: str = "https") -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url=f"{scheme}://localhost"
    )


class _FakeRedis:
    """In-memory first-contact adoption (SET NX + GET), atomic under one event loop."""

    def __init__(self, *, fail_first: int = 0) -> None:
        self.store: dict[str, str] = {}
        self.fail_first = fail_first
        self.keys: list[str] = []

    async def eval(self, script: str, numkeys: int, *args: Any) -> Any:
        assert script == pvs._ADOPT_VISITOR_LUA
        self.keys.append(args[0])
        if self.fail_first:
            self.fail_first -= 1
            raise ConnectionError("adoption lost")
        return self.store.setdefault(args[0], args[numkeys])


def _recorder() -> AsyncMock:
    return AsyncMock(return_value=pvs.ViewRecordResult("counted", 1))


@asynccontextmanager
async def _no_transaction(*_args: Any, **_kwargs: Any) -> AsyncIterator[object]:
    yield object()


def _request(
    path: str,
    *,
    method: str = "POST",
    scheme: str = "https",
    headers: dict[str, str] | None = None,
) -> Request:
    raw = [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in (headers or {}).items()]
    scope = {
        "type": "http",
        "method": method,
        "scheme": scheme,
        "server": ("localhost", 443),
        "client": ("203.0.113.9", 1234),
        "path": path,
        "raw_path": path.encode("latin-1", "replace"),
        "query_string": b"",
        "root_path": "",
        "headers": raw,
    }
    return Request(scope)


async def _verify(request: Request, cfg: Settings) -> None:
    await csrf.verify_csrf(request, cfg, object())  # type: ignore[arg-type]


# --- CSRF boundary --------------------------------------------------------------------------


async def test_t27m_native_guest_exemption_is_exactly_the_view_path() -> None:
    cfg = _settings()
    ok = _request(_VIEW, headers=_NATIVE)
    await _verify(ok, cfg)
    assert ok.state.property_view_transport == "native"
    longest = "a" * 120
    await _verify(_request(f"/api/v1/properties/{longest}/views", headers=_NATIVE), cfg)

    adjacent = [
        f"{_VIEW}/",
        "/api/v1/properties/pine-ridge-2/viewsx",
        "/api/v1/properties/pine-ridge-2/views/extra",
        "/api/v1/properties/pine-ridge-2",
        "/api/v1/properties/Pine-Ridge/views",
        "/api/v1/properties/pine_ridge/views",
        "/api/v1/properties/-pine/views",
        "/api/v1/properties/pine-/views",
        "/api/v1/properties//views",
        "/api/v1/properties/a/b/views",
        "/api/v1/properties/../views",
        f"/api/v1/properties/{'a' * 121}/views",
        "/api/v1/properties/café/views",
        "/api/v1/properties/pine١/views",
        "/api/v1/properties/pine%2Fridge/views",
        "/api/v1/properties/pine ridge/views",
        "/api/v1/properties/pine-ridge-2/views\n",
        "/api/v2/properties/pine-ridge-2/views",
        "/api/v1/owner/properties/pine-ridge-2/views",
        "/api/v1/auth/logout",
        "/api/v1/saved/pine-ridge-2",
        "/x/api/v1/properties/pine-ridge-2/views",
    ]
    for path in adjacent:
        with pytest.raises(AppError) as exc:
            await _verify(_request(path, headers=_NATIVE), cfg)
        assert exc.value.code == "UNAUTHORIZED", path
        assert exc.value.status_code == 401
    for method in ("PUT", "PATCH", "DELETE"):
        with pytest.raises(AppError) as exc:
            await _verify(_request(_VIEW, method=method, headers=_NATIVE), cfg)
        assert exc.value.code == "UNAUTHORIZED", method


@pytest.mark.parametrize(
    ("change", "code", "status"),
    [
        ({"scheme": "http"}, "INSECURE_TRANSPORT", 403),
        ({"Origin": "http://localhost:5173"}, "NATIVE_ORIGIN_PROHIBITED", 403),
        ({"Cookie": "dormiostay_session=abc"}, "AMBIGUOUS_CREDENTIALS", 400),
        ({"Content-Type": "text/plain"}, "INVALID_CONTENT_TYPE", 415),
        ({"Content-Type": ""}, "INVALID_CONTENT_TYPE", 415),
        ({"X-Client-Type": "web"}, "FORBIDDEN_ORIGIN", 403),
        ({"X-Client-Type": None}, "FORBIDDEN_ORIGIN", 403),
    ],
)
async def test_t27m_native_guest_exemption_requires_every_native_condition(
    change: dict[str, str | None], code: str, status: int
) -> None:
    cfg = _settings()
    headers: dict[str, str] = dict(_NATIVE)
    scheme = "https"
    for key, value in change.items():
        if key == "scheme":
            scheme = str(value)
        elif value is None:
            headers.pop(key, None)
        else:
            headers[key] = value
    request = _request(_VIEW, scheme=scheme, headers=headers)
    with pytest.raises(AppError) as exc:
        await _verify(request, cfg)
    assert (exc.value.code, exc.value.status_code) == (code, status)
    assert getattr(request.state, "property_view_transport", None) is None


async def test_t27m_authorization_is_never_exempted_and_bearer_rules_are_unchanged() -> None:
    cfg = _settings()
    # Mixed credentials are rejected before anything else.
    mixed = _request(
        _VIEW,
        headers={**_NATIVE, "Authorization": "Bearer abc", "Cookie": "dormiostay_session=x"},
    )
    with pytest.raises(AppError) as exc:
        await _verify(mixed, cfg)
    assert exc.value.code == "AMBIGUOUS_CREDENTIALS"
    # A malformed or empty Authorization header never falls back to the guest exemption.
    for value, expected in (("Basic abc", "INVALID_AUTHORIZATION_HEADER"), ("Bearer ", "")):
        request = _request(_VIEW, headers={**_NATIVE, "Authorization": value})
        with pytest.raises(AppError) as exc:
            await _verify(request, cfg)
        if expected:
            assert exc.value.code == expected
        assert exc.value.status_code == 401
        assert getattr(request.state, "property_view_transport", None) is None
    # An invalid Bearer is rejected by the existing validation (no cookie or guest fallback).
    rejecting = AsyncMock(
        side_effect=AppError(code="SESSION_INVALID", message="x", status_code=401)
    )
    with (
        patch.object(csrf, "verified_transaction", _no_transaction),
        patch.object(auth_service, "validate_session", rejecting),
    ):
        request = _request(_VIEW, headers={**_NATIVE, "Authorization": "Bearer bad-token"})
        with pytest.raises(AppError) as exc:
            await _verify(request, cfg)
    assert exc.value.code == "SESSION_INVALID"
    assert getattr(request.state, "property_view_transport", None) is None
    # A valid Bearer keeps the existing native authenticated path (activity update included).
    user = User(id=uuid4(), role="tenant", email="t@example.test")
    accepting = AsyncMock(return_value=(object(), user))
    with (
        patch.object(csrf, "verified_transaction", _no_transaction),
        patch.object(auth_service, "validate_session", accepting),
    ):
        request = _request(_VIEW, headers={"Authorization": "Bearer good-token"})
        await _verify(request, cfg)
    assert request.state.auth_transport == "native" and request.state.user is user
    assert accepting.await_args is not None
    assert accepting.await_args.kwargs["update_activity"] is True
    assert getattr(request.state, "property_view_transport", None) is None


async def test_t27m_native_client_header_grants_nothing_elsewhere() -> None:
    """The native classification never opens another write or a private read."""
    cfg = _settings()
    app = _app(cfg)
    async with _client(app) as client:
        write = await client.post("/api/v1/auth/logout", headers=_NATIVE, json={})
        private = await client.get("/api/v1/auth/me", headers=_NATIVE)
    assert write.status_code == 401
    assert private.status_code == 401


# --- Route transport ------------------------------------------------------------------------


async def test_t27m_native_guest_first_contact_header_and_reuse() -> None:
    cfg = _settings()
    app = _app(cfg)
    recorder = _recorder()
    redis = _FakeRedis()
    with (
        patch.object(pvs, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", redis),
    ):
        async with _client(app) as client:
            first = await client.post(
                _VIEW, headers={**_NATIVE, pvs.NATIVE_NONCE_HEADER: _NONCE_A}, json={}
            )
            token = first.headers[pvs.NATIVE_VISITOR_HEADER]
            repeat = await client.post(
                _VIEW,
                headers={
                    **_NATIVE,
                    pvs.NATIVE_VISITOR_HEADER: token,
                    pvs.NATIVE_NONCE_HEADER: _NONCE_A,
                },
                json={},
            )
            # A lost first response: the same nonce within the window adopts the same identity.
            lost_retry = await client.post(
                _VIEW, headers={**_NATIVE, pvs.NATIVE_NONCE_HEADER: _NONCE_A}, json={}
            )
            other_device = await client.post(
                _VIEW, headers={**_NATIVE, pvs.NATIVE_NONCE_HEADER: _NONCE_B}, json={}
            )
    for res in (first, repeat, lost_retry, other_device):
        assert res.status_code == 204 and res.content == b""
        assert res.headers["cache-control"] == "private, no-store"
        assert "set-cookie" not in res.headers  # native never receives the Web cookie
    assert pvs.is_valid_visitor_token(cfg, token)
    assert pvs.NATIVE_VISITOR_HEADER not in repeat.headers  # only newly established values
    assert lost_retry.headers[pvs.NATIVE_VISITOR_HEADER] == token
    other = other_device.headers[pvs.NATIVE_VISITOR_HEADER]
    assert other != token and pvs.is_valid_visitor_token(cfg, other)
    tokens = [call.kwargs["visitor_token"] for call in recorder.await_args_list]
    assert tokens == [token, token, token, other]
    assert all(call.kwargs["viewer"] is None for call in recorder.await_args_list)
    # Redis keys hold only digests, in the native space, never the nonce itself.
    assert redis.keys[0] == pvs.first_contact_key(f"native-nonce:v1|{_NONCE_A}")
    assert all(_NONCE_A not in key and _NONCE_B not in key for key in redis.keys)


async def test_t27m_concurrent_native_first_contacts_share_one_identity() -> None:
    cfg = _settings()
    app = _app(cfg)
    recorder = _recorder()
    with (
        patch.object(pvs, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", _FakeRedis()),
    ):
        async with _client(app) as client:
            responses = await asyncio.gather(
                *(
                    client.post(
                        f"/api/v1/properties/listing-{i % 2}/views",
                        headers={**_NATIVE, pvs.NATIVE_NONCE_HEADER: _NONCE_A},
                        json={},
                    )
                    for i in range(6)
                )
            )
    issued = {res.headers[pvs.NATIVE_VISITOR_HEADER] for res in responses}
    assert len(issued) == 1
    assert {c.kwargs["visitor_token"] for c in recorder.await_args_list} == issued


async def test_t27m_native_failed_adoption_and_missing_secret_issue_nothing() -> None:
    cfg = _settings()
    app = _app(cfg)
    recorder = _recorder()
    with (
        patch.object(pvs, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", _FakeRedis(fail_first=1)),
    ):
        async with _client(app) as client:
            failed = await client.post(
                _VIEW, headers={**_NATIVE, pvs.NATIVE_NONCE_HEADER: _NONCE_A}, json={}
            )
            recovered = await client.post(
                _VIEW, headers={**_NATIVE, pvs.NATIVE_NONCE_HEADER: _NONCE_A}, json={}
            )
    assert failed.status_code == 204 and pvs.NATIVE_VISITOR_HEADER not in failed.headers
    token = recovered.headers[pvs.NATIVE_VISITOR_HEADER]
    assert [c.kwargs["visitor_token"] for c in recorder.await_args_list] == [token]
    # Redis unavailable (no client): nothing counted, no identity issued.
    recorder.reset_mock()
    with patch.object(pvs, "record_public_view", recorder):
        async with _client(app) as client:
            down = await client.post(
                _VIEW, headers={**_NATIVE, pvs.NATIVE_NONCE_HEADER: _NONCE_B}, json={}
            )
    assert down.status_code == 204 and pvs.NATIVE_VISITOR_HEADER not in down.headers
    recorder.assert_not_awaited()
    # Without a usable server secret nothing is counted and nothing is issued (the CSRF layer
    # already refuses every write in that configuration; the resolver is fail-safe on its own).
    weak = _settings()
    object.__setattr__(weak, "csrf_secret_key", "")
    redis = _FakeRedis()
    with patch("app.core.rate_limit._redis_client_override", redis):
        unsigned = await pvs.resolve_native_visitor_token(weak, token, _NONCE_A)
    assert unsigned == pvs.VisitorResolution(None, False)
    assert redis.keys == []


async def test_t27m_malformed_native_values_are_refused_before_redis() -> None:
    cfg = _settings()
    app = _app(cfg)
    genuine = pvs.new_visitor_token(cfg)
    _, issued, identity, tag = genuine.split(".")
    bad_nonces: list[list[tuple[str, str]]] = [
        [],
        [(pvs.NATIVE_NONCE_HEADER, "")],
        [(pvs.NATIVE_NONCE_HEADER, _NONCE_A.upper())],
        [(pvs.NATIVE_NONCE_HEADER, "3f1c2b8e-9d4a-1c6b-8e2f-1a2b3c4d5e6f")],  # version 1
        [(pvs.NATIVE_NONCE_HEADER, "3f1c2b8e-9d4a-4c6b-7e2f-1a2b3c4d5e6f")],  # bad variant
        [(pvs.NATIVE_NONCE_HEADER, _NONCE_A + "0")],
        [(pvs.NATIVE_NONCE_HEADER, _NONCE_A.replace("-", ""))],
        [(pvs.NATIVE_NONCE_HEADER, "x" * 5000)],
        [(pvs.NATIVE_NONCE_HEADER, _NONCE_A), (pvs.NATIVE_NONCE_HEADER, _NONCE_B)],
        [(pvs.NATIVE_NONCE_HEADER, _NONCE_A), (pvs.NATIVE_NONCE_HEADER, _NONCE_A)],
    ]
    for case in bad_nonces:
        recorder = _recorder()
        redis = _FakeRedis()
        headers = httpx.Headers([*_NATIVE.items(), *case])
        with (
            patch.object(pvs, "record_public_view", recorder),
            patch("app.core.rate_limit._redis_client_override", redis),
        ):
            async with _client(app) as client:
                res = await client.post(_VIEW, headers=headers, content=b"{}")
        assert res.status_code == 204 and res.content == b"", case
        assert pvs.NATIVE_VISITOR_HEADER not in res.headers, case
        recorder.assert_not_awaited()
        assert redis.keys == [], case
    # Non-ASCII nonce bytes on the wire (latin-1 decoded by the server) are refused too.
    assert pvs.single_native_header([_NONCE_A[:-1] + "é"], 36) is None
    assert pvs.native_first_contact_fingerprint(_NONCE_A[:-1] + "١") is None

    # Invalid visitor values are treated as absent: with a valid nonce they are replaced through
    # the shared adoption; they are never counted themselves.
    expired = pvs.new_visitor_token(cfg, now=pvs._now() - pvs.PROPERTY_VIEW_SESSION_SECONDS - 5)
    invalid_visitors: list[list[tuple[str, str]]] = [
        [(pvs.NATIVE_VISITOR_HEADER, f"v3.{issued}.{identity}.{'A' * 43}")],
        [(pvs.NATIVE_VISITOR_HEADER, f"v3.{int(issued) - 1}.{identity}.{tag}")],
        [(pvs.NATIVE_VISITOR_HEADER, expired)],
        [(pvs.NATIVE_VISITOR_HEADER, genuine + "x" * 200)],
        [(pvs.NATIVE_VISITOR_HEADER, "corrupt")],
        [(pvs.NATIVE_VISITOR_HEADER, genuine), (pvs.NATIVE_VISITOR_HEADER, genuine)],
    ]
    for case in invalid_visitors:
        recorder = _recorder()
        headers = httpx.Headers([*_NATIVE.items(), (pvs.NATIVE_NONCE_HEADER, _NONCE_A), *case])
        with (
            patch.object(pvs, "record_public_view", recorder),
            patch("app.core.rate_limit._redis_client_override", _FakeRedis()),
        ):
            async with _client(app) as client:
                res = await client.post(_VIEW, headers=headers, content=b"{}")
        replacement = res.headers[pvs.NATIVE_VISITOR_HEADER]
        assert replacement not in {value for _, value in case}
        assert pvs.is_valid_visitor_token(cfg, replacement)
        assert [c.kwargs["visitor_token"] for c in recorder.await_args_list] == [replacement]
    # Unicode visitor values never reach parsing.
    unicode_value = f"v3.{''.join(chr(0x0660 + int(d)) for d in issued)}.{identity}.{tag}"
    assert pvs.single_native_header([unicode_value], 128) is None


async def test_t27m_web_and_native_transports_never_cross() -> None:
    cfg = _settings()
    genuine = pvs.new_visitor_token(cfg)
    # Web (CSRF satisfied elsewhere): native headers are ignored; the cookie transport is used.
    web_app = _app(cfg)

    async def _no_csrf() -> None:
        return None

    web_app.dependency_overrides[csrf.verify_csrf] = _no_csrf
    recorder = _recorder()
    with (
        patch.object(pvs, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", _FakeRedis()),
    ):
        async with _client(web_app, scheme="http") as client:
            res = await client.post(
                _VIEW,
                headers={pvs.NATIVE_VISITOR_HEADER: genuine, pvs.NATIVE_NONCE_HEADER: _NONCE_A},
            )
    assert pvs.NATIVE_VISITOR_HEADER not in res.headers
    cookie = res.cookies[pvs.PROPERTY_VIEW_COOKIE_NAME]
    assert cookie != genuine
    assert [c.kwargs["visitor_token"] for c in recorder.await_args_list] == [cookie]

    # Native Bearer: a stray visitor cookie is neither read nor replaced; the header is used.
    native_app = _app(cfg)
    owner = User(id=uuid4(), role="owner", email="o@example.test")
    accepting = AsyncMock(return_value=(object(), owner))
    recorder = _recorder()
    with (
        patch.object(csrf, "verified_transaction", _no_transaction),
        patch.object(auth_service, "validate_session", accepting),
        patch.object(pvs, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", _FakeRedis()),
    ):
        async with _client(native_app) as client:
            client.cookies.set(pvs.PROPERTY_VIEW_COOKIE_NAME, genuine, path="/api/v1/properties")
            res = await client.post(
                _VIEW,
                headers={"Authorization": "Bearer good", pvs.NATIVE_NONCE_HEADER: _NONCE_B},
            )
    assert res.status_code == 204 and "set-cookie" not in res.headers
    issued_native = res.headers[pvs.NATIVE_VISITOR_HEADER]
    assert issued_native != genuine
    call = recorder.await_args_list[0]
    assert call.kwargs["visitor_token"] == issued_native
    assert call.kwargs["viewer"] is owner  # Owner/Admin exclusion stays with the counter


async def test_t27m_native_views_share_the_ip_rate_limit() -> None:
    cfg = _settings(rate_limit_enabled=True)
    app = _app(cfg)  # no Redis: in-process fallback threshold
    statuses: list[int] = []
    with patch.object(pvs, "record_public_view", _recorder()):
        async with _client(app) as client:
            for _ in range(21):
                res = await client.post(
                    _VIEW, headers={**_NATIVE, pvs.NATIVE_NONCE_HEADER: _NONCE_A}, json={}
                )
                statuses.append(res.status_code)
    assert statuses[:20] == [204] * 20 and statuses[20] == 429


def test_t27m_native_resolution_helpers() -> None:
    cfg = _settings()
    assert pvs.native_first_contact_fingerprint(_NONCE_A) == f"native-nonce:v1|{_NONCE_A}"
    assert pvs.native_first_contact_fingerprint(None) is None
    # Native and Web adoption material never share a key space.
    assert pvs.first_contact_key(f"native-nonce:v1|{_NONCE_A}") != pvs.first_contact_key(_NONCE_A)
    assert pvs.single_native_header(["ok"], 2) == "ok"
    assert pvs.single_native_header(["ok", "ok"], 2) is None
    assert pvs.single_native_header(["toolong"], 2) is None
    assert pvs.single_native_header(["a\tb"], 8) is None
    token = pvs.new_visitor_token(cfg)
    assert len(token) <= pvs.MAX_NATIVE_VISITOR_HEADER_LENGTH


async def test_t27m_valid_native_value_is_kept_without_redis() -> None:
    cfg = _settings()
    token = pvs.new_visitor_token(cfg)
    redis = _FakeRedis()
    with patch("app.core.rate_limit._redis_client_override", redis):
        kept = await pvs.resolve_native_visitor_token(cfg, token, _NONCE_A)
        no_nonce = await pvs.resolve_native_visitor_token(cfg, None, None)
    assert kept == pvs.VisitorResolution(token, False)
    assert no_nonce == pvs.VisitorResolution(None, False)
    assert redis.keys == []


# --- Anonymous native exemption: no Cookie header at all (ASGI) ------------------------------

_VISITOR_COOKIE = f"{pvs.PROPERTY_VIEW_COOKIE_NAME}=v3.1765843200.{'a' * 43}.{'b' * 43}"


@asynccontextmanager
async def _view_spies() -> AsyncIterator[tuple[AsyncMock, AsyncMock]]:
    """Spy on the native visitor resolver and the view write; no Redis or database is used."""
    resolver = AsyncMock(return_value=pvs.VisitorResolution(None, False))
    recorder = _recorder()
    with (
        patch.object(pvs, "resolve_native_visitor_token", resolver),
        patch.object(pvs, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", _FakeRedis()),
    ):
        yield resolver, recorder


def _native_guest_headers(*extra: tuple[str, str]) -> list[tuple[str, str]]:
    return [
        ("X-Client-Type", "native"),
        ("Content-Type", "application/json"),
        (pvs.NATIVE_NONCE_HEADER, _NONCE_A),
        *extra,
    ]


@pytest.mark.parametrize(
    ("cookie_headers", "code", "status"),
    [
        pytest.param([("Cookie", "unrelated=value")], "UNAUTHORIZED", 401, id="unrelated"),
        pytest.param(
            [("Cookie", "dormiostay_csrf_anon=context")], "UNAUTHORIZED", 401, id="anon-csrf"
        ),
        pytest.param([("Cookie", _VISITOR_COOKIE)], "UNAUTHORIZED", 401, id="visitor"),
        pytest.param(
            [("Cookie", "dormiostay_session=abc")], "AMBIGUOUS_CREDENTIALS", 400, id="session"
        ),
        pytest.param([("Cookie", "")], "UNAUTHORIZED", 401, id="empty"),
        pytest.param([("Cookie", "=;;=garbage; ;")], "UNAUTHORIZED", 401, id="malformed"),
        pytest.param(
            [("Cookie", ""), ("Cookie", "unrelated=value")], "UNAUTHORIZED", 401, id="empty-first"
        ),
        pytest.param([("Cookie", "a=1"), ("Cookie", "b=2")], "UNAUTHORIZED", 401, id="repeated"),
        pytest.param([("Cookie", ""), ("Cookie", "")], "UNAUTHORIZED", 401, id="repeated-empty"),
    ],
)
async def test_t27m_anonymous_native_exemption_requires_no_cookie_header(
    cookie_headers: list[tuple[str, str]], code: str, status: int
) -> None:
    """Any Cookie header, whatever its value, denies the anonymous native exemption."""
    app = _app(_settings())
    async with _view_spies() as (resolver, recorder), _client(app) as client:
        res = await client.post(_VIEW, headers=_native_guest_headers(*cookie_headers), json={})
    reached = resolver.await_count
    assert (res.status_code, reached) == (status, 0), "anonymous native exemption granted"
    assert res.json()["error"]["code"] == code
    assert pvs.NATIVE_VISITOR_HEADER not in res.headers and "set-cookie" not in res.headers
    recorder.assert_not_awaited()


async def test_t27m_anonymous_native_view_without_cookies_still_succeeds() -> None:
    app = _app(_settings())
    async with _view_spies() as (resolver, recorder), _client(app) as client:
        res = await client.post(_VIEW, headers=_native_guest_headers(), json={})
    assert res.status_code == 204
    resolver.assert_awaited_once()
    assert resolver.await_args is not None
    assert resolver.await_args.args[1:] == (None, _NONCE_A)
    recorder.assert_not_awaited()  # the mocked resolver established no identity


async def test_t27m_cookie_boundary_keeps_origin_route_and_method_protection() -> None:
    app = _app(_settings())
    origin = ("Origin", "http://localhost:5173")
    async with _view_spies() as (resolver, recorder), _client(app) as client:
        with_origin = await client.post(_VIEW, headers=_native_guest_headers(origin), json={})
        both = await client.post(
            _VIEW, headers=_native_guest_headers(origin, ("Cookie", "unrelated=value")), json={}
        )
        similar = [
            await client.post(path, headers=_native_guest_headers(), json={})
            for path in (
                f"{_VIEW}/",
                "/api/v1/properties/pine-ridge-2/viewsx",
                "/api/v1/properties/pine-ridge-2",
                "/api/v1/auth/logout",
            )
        ]
        wrong_methods = [
            await client.request(method, _VIEW, headers=_native_guest_headers(), json={})
            for method in ("PUT", "PATCH", "DELETE")
        ]
    assert with_origin.status_code == 403
    assert with_origin.json()["error"]["code"] == "NATIVE_ORIGIN_PROHIBITED"
    assert both.status_code == 403
    # 307 is the framework's trailing-slash redirect (not followed); nothing reaches the counter.
    assert [res.status_code for res in similar] == [307, 404, 405, 401]
    assert [res.status_code for res in wrong_methods] == [405, 405, 405]
    resolver.assert_not_awaited()
    recorder.assert_not_awaited()


async def test_t27m_web_cookie_and_csrf_view_behaviour_is_unchanged() -> None:
    cfg = _settings()
    app = _app(cfg)
    context = "0123456789abcdef0123456789abcdef"
    token = csrf.generate_anonymous_csrf_token(
        secret_key=csrf.get_csrf_signing_key(cfg),
        anon_context=context,
        expire_seconds=cfg.csrf_token_expire_seconds,
    )
    web = [
        ("Origin", "http://localhost:5173"),
        ("Content-Type", "application/json"),
        ("Cookie", f"{cfg.csrf_anon_cookie_name}={context}"),
    ]
    recorder = _recorder()
    native_resolver = AsyncMock()
    with (
        patch.object(pvs, "resolve_native_visitor_token", native_resolver),
        patch.object(pvs, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", _FakeRedis()),
    ):
        async with _client(app, scheme="http") as client:
            accepted = await client.post(_VIEW, headers=[*web, ("X-CSRF-Token", token)], json={})
            missing = await client.post(_VIEW, headers=web, json={})
    assert accepted.status_code == 204
    issued = accepted.cookies[pvs.PROPERTY_VIEW_COOKIE_NAME]
    assert [c.kwargs["visitor_token"] for c in recorder.await_args_list] == [issued]
    assert missing.status_code == 403
    assert missing.json()["error"]["code"] == "CSRF_TOKEN_MISSING"
    native_resolver.assert_not_awaited()


async def test_t27m_authenticated_native_bearer_behaviour_is_unchanged() -> None:
    """The no-Cookie rule is for the anonymous exemption only; Bearer rules are as before."""
    app = _app(_settings())
    user = User(id=uuid4(), role="tenant", email="t@example.test")
    accepting = AsyncMock(return_value=(object(), user))
    async with _view_spies() as (resolver, recorder), _client(app) as client:
        with (
            patch.object(csrf, "verified_transaction", _no_transaction),
            patch.object(auth_service, "validate_session", accepting),
        ):
            plain = await client.post(
                _VIEW, headers=[("Authorization", "Bearer good"), *_native_guest_headers()]
            )
            stray_cookie = await client.post(
                _VIEW,
                headers=[
                    ("Authorization", "Bearer good"),
                    ("Cookie", "unrelated=value"),
                    *_native_guest_headers(),
                ],
            )
            mixed = await client.post(
                _VIEW,
                headers=[
                    ("Authorization", "Bearer good"),
                    ("Cookie", "dormiostay_session=x"),
                    *_native_guest_headers(),
                ],
            )
    assert plain.status_code == 204 and stray_cookie.status_code == 204
    assert mixed.status_code == 400
    assert mixed.json()["error"]["code"] == "AMBIGUOUS_CREDENTIALS"
    assert accepting.await_count == 2
    assert resolver.await_count == 2  # the authenticated native transport, as before
