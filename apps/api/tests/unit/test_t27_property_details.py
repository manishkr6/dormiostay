"""Unit and ASGI tests for T-27 property details, preview headers and view-count semantics."""

from __future__ import annotations

import ast
import importlib
import os
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

import httpx
import pytest

from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.db.models import Institution, Property, PropertyImage, RoomConfiguration, User
from app.db.repositories import property_repo
from app.db.repositories.property_repo import PropertyDetailProjection, PublicViewTarget
from app.db.session import get_public_search_session, get_session_factory
from app.main import create_app
from app.schemas.property import PublicPropertyLocationResponse
from app.services import property_service, property_view_service

pytestmark = pytest.mark.anyio

_NOW = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)


def _settings(*, auth_enabled: bool = True, rate_limit_enabled: bool = False) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t27-unit-test-csrf-secret-key-32bytes!!",
        rate_limit_enabled=rate_limit_enabled,
    )


def _app(cfg: Settings, *, skip_csrf: bool = True) -> Any:
    app = create_app(cfg)

    async def _fake_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    async def _no_csrf() -> None:
        return None

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_public_search_session] = _fake_session
    app.dependency_overrides[get_session_factory] = lambda: object()
    if skip_csrf:
        app.dependency_overrides[verify_csrf] = _no_csrf
    return app


def _client(app: Any) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost")


def _projection(*, exact: bool = False, with_location: bool = True) -> PropertyDetailProjection:
    prop_id = uuid4()
    prop = Property(
        id=prop_id,
        owner_id=uuid4(),
        name="Kanchenjunga View PG",
        slug="kanchenjunga-view-pg",
        category_id=uuid4(),
        description="Bright rooms near the campus road.",
        gender_policy="girls",
        food_policy="included",
        visitor_policy="restricted",
        curfew_time="22:00",
        smoking_policy="not_allowed",
        status="approved",
        verification_status="verified",
        published_at=_NOW,
        last_availability_update_at=_NOW,
        view_count=41,
        review_notes="internal moderator note",
        created_at=_NOW,
        updated_at=_NOW,
    )
    room = RoomConfiguration(
        id=uuid4(),
        property_id=prop_id,
        sharing_type="double",
        description=None,
        monthly_rent=7500,
        security_deposit=15000,
        additional_charges=None,
        total_beds=4,
        available_beds=2,
        is_active=True,
        created_at=_NOW,
        updated_at=_NOW,
    )
    image = PropertyImage(
        id=uuid4(),
        property_id=prop_id,
        cloudinary_public_id="dormiostay/properties/x/cover",
        url="https://res.cloudinary.com/demo/image/upload/cover.jpg",
        alt_text="Front of the building",
        sort_order=0,
        is_cover=True,
        is_active=True,
    )
    location = (
        PublicPropertyLocationResponse(
            location_id=uuid4(),
            public_address_text="Tadong, Gangtok",
            public_latitude=27.31,
            public_longitude=88.6,
            landmark="Near the college gate",
            location_name="Tadong",
            is_exact_location=exact,
        )
        if with_location
        else None
    )
    wifi = uuid4()
    return PropertyDetailProjection(
        prop=prop,
        category_name="PG",
        location=location,
        rooms=[room],
        images=[image],
        amenity_ids=[wifi],
        amenities=[(wifi, "Wi-Fi", "wifi")],
    )


_FORBIDDEN_TOP_LEVEL = {
    "owner_id",
    "status",
    "view_count",
    "review_notes",
    "rejection_reason",
    "suspension_reason",
    "reviewed_by",
    "verified_by",
    "submitted_at",
    "review_version",
}
_FORBIDDEN_LOCATION = {"private_full_address", "latitude", "longitude", "show_exact_location"}


async def test_t27_routes_absent_when_auth_disabled() -> None:
    app = create_app(_settings(auth_enabled=False))
    async with _client(app) as client:
        assert (await client.get("/api/v1/properties/x")).status_code == 404
        assert (await client.post("/api/v1/properties/x/views")).status_code == 404
        paths = (await client.get("/openapi.json")).json()["paths"]
        assert "/api/v1/properties/{slug}" not in paths
        assert "/api/v1/properties/{slug}/views" not in paths


async def test_t27_public_detail_additive_fields_privacy_and_cache_headers() -> None:
    app = _app(_settings())
    loaded = _projection(exact=False)
    with patch.object(
        property_repo, "get_public_visible_property_by_slug", AsyncMock(return_value=loaded)
    ):
        async with _client(app) as client:
            res = await client.get("/api/v1/properties/kanchenjunga-view-pg")
    assert res.status_code == 200
    assert res.headers["cache-control"] == "no-cache"
    body = res.json()
    assert body["category_name"] == "PG"
    assert body["amenities"] == [
        {"id": str(loaded.amenity_ids[0]), "name": "Wi-Fi", "icon": "wifi"}
    ]
    assert body["amenity_ids"] == [str(loaded.amenity_ids[0])]  # backward compatible
    assert body["updated_at"].startswith("2026-12-01T10:00")
    assert body["location"]["location_name"] == "Tadong"
    assert body["location"]["is_exact_location"] is False
    assert body["rooms"][0]["monthly_rent"] == 7500
    assert body["rooms"][0]["security_deposit"] == 15000
    assert isinstance(body["rooms"][0]["monthly_rent"], int)
    assert body["is_preview"] is False
    assert body["distance_km"] is None
    assert body["distance_is_approximate"] is None
    assert body["distance_label"] is None
    assert _FORBIDDEN_TOP_LEVEL.isdisjoint(body)
    assert _FORBIDDEN_LOCATION.isdisjoint(body["location"])
    assert "internal moderator note" not in res.text


@pytest.mark.parametrize(
    ("exact", "suffix"), [(True, "(straight-line)"), (False, "(straight-line, approximate)")]
)
async def test_t27_institution_distance_and_labels(exact: bool, suffix: str) -> None:
    app = _app(_settings())
    inst = Institution(id=uuid4(), name="ICFAI University", latitude=27.30, longitude=88.60)
    with (
        patch.object(
            property_repo,
            "get_public_visible_property_by_slug",
            AsyncMock(return_value=_projection(exact=exact)),
        ),
        patch.object(property_repo, "get_active_institution", AsyncMock(return_value=inst)),
    ):
        async with _client(app) as client:
            res = await client.get(
                f"/api/v1/properties/kanchenjunga-view-pg?institution_id={inst.id}"
            )
    body = res.json()
    assert res.status_code == 200
    assert body["distance_km"] == pytest.approx(1.112, abs=0.01)  # 0.01 deg latitude
    assert body["distance_is_approximate"] is (not exact)
    assert body["distance_label"] == f"1.1 km from ICFAI University {suffix}"


async def test_t27_institution_without_coordinates_or_listing_without_location() -> None:
    app = _app(_settings())
    no_coords = Institution(id=uuid4(), name="No Coords", latitude=None, longitude=None)
    with_coords = Institution(id=uuid4(), name="Campus", latitude=27.3, longitude=88.6)
    cases = [(no_coords, _projection()), (with_coords, _projection(with_location=False))]
    for inst, loaded in cases:
        with (
            patch.object(
                property_repo, "get_public_visible_property_by_slug", AsyncMock(return_value=loaded)
            ),
            patch.object(property_repo, "get_active_institution", AsyncMock(return_value=inst)),
        ):
            async with _client(app) as client:
                res = await client.get(f"/api/v1/properties/x?institution_id={inst.id}")
        assert res.status_code == 200
        assert res.json()["distance_km"] is None
        assert res.json()["distance_label"] is None


async def test_t27_invalid_institution_is_rejected_before_listing_lookup() -> None:
    app = _app(_settings())
    lookup = AsyncMock(return_value=None)
    with (
        patch.object(property_repo, "get_public_visible_property_by_slug", lookup),
        patch.object(property_repo, "get_active_institution", AsyncMock(return_value=None)),
    ):
        async with _client(app) as client:
            res = await client.get(f"/api/v1/properties/unknown-slug?institution_id={uuid4()}")
            malformed = await client.get("/api/v1/properties/x?institution_id=not-a-uuid")
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "INVALID_INSTITUTION"
    assert res.json()["error"]["fields"] == {
        "institution_id": "Selected institution is invalid or inactive."
    }
    lookup.assert_not_awaited()
    assert malformed.status_code == 422
    assert malformed.json()["error"]["code"] == "VALIDATION_ERROR"


async def test_t27_uniform_not_found_for_unknown_hidden_and_unauthorized_preview() -> None:
    app = _app(_settings())
    resolver = AsyncMock(return_value=None)
    bodies: list[dict[str, Any]] = []
    with (
        patch.object(
            property_repo, "get_public_visible_property_by_slug", AsyncMock(return_value=None)
        ),
        patch("app.api.v1.public_properties._resolve_preview_viewer", resolver),
    ):
        async with _client(app) as client:
            for url, cookies in (
                ("/api/v1/properties/missing", None),
                ("/api/v1/properties/hidden?preview=true", None),
                ("/api/v1/properties/hidden?preview=true", {"dormiostay_session": "tok"}),
            ):
                client.cookies.clear()
                for name, value in (cookies or {}).items():
                    client.cookies.set(name, value)
                res = await client.get(url)
                assert res.status_code == 404
                assert res.headers["cache-control"] == "private, no-store"
                err = res.json()["error"]
                bodies.append({k: v for k, v in err.items() if k != "request_id"})
    assert bodies[0] == bodies[1] == bodies[2]
    assert bodies[0]["code"] == "PROPERTY_NOT_FOUND"


async def test_t27_authorized_preview_is_flagged_and_never_cacheable() -> None:
    app = _app(_settings())
    viewer = User(id=uuid4(), role="owner", status="active", email="o@example.com")
    preview = property_service._to_public_detail_response(_projection(), None, is_preview=True)

    @asynccontextmanager
    async def _fake_preview_session(_request: Any) -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    with (
        patch.object(
            property_repo, "get_public_visible_property_by_slug", AsyncMock(return_value=None)
        ),
        patch(
            "app.api.v1.public_properties._resolve_preview_viewer",
            AsyncMock(return_value=viewer),
        ),
        patch("app.api.v1.public_properties._open_preview_session", _fake_preview_session),
        patch.object(
            property_service, "get_preview_property_by_slug", AsyncMock(return_value=preview)
        ) as preview_lookup,
    ):
        async with _client(app) as client:
            res = await client.get("/api/v1/properties/kanchenjunga-view-pg?preview=true")
            plain = await client.get("/api/v1/properties/kanchenjunga-view-pg")
    assert res.status_code == 200
    assert res.json()["is_preview"] is True
    assert res.headers["cache-control"] == "private, no-store"
    assert {"Cookie", "Authorization"} <= {v.strip() for v in res.headers["vary"].split(",")}
    assert _FORBIDDEN_TOP_LEVEL.isdisjoint(res.json())
    # Without the explicit preview request the same caller gets the uniform public 404.
    assert plain.status_code == 404
    assert preview_lookup.await_count == 1


async def test_t27_preview_service_requires_live_owner_or_admin() -> None:
    session = AsyncMock()
    owner = User(id=uuid4(), role="owner", status="active", email="o@example.com")
    tenant = User(id=uuid4(), role="tenant", status="active", email="t@example.com")
    admin = User(id=uuid4(), role="admin", status="active", email="a@example.com")
    loader = AsyncMock(return_value=_projection())
    with (
        patch.object(property_repo, "get_preview_property_by_slug", loader),
        patch("app.services.property_service.is_owner_approved", AsyncMock(return_value=False)),
    ):
        assert await property_service.get_preview_property_by_slug(session, "s", owner) is None
        assert await property_service.get_preview_property_by_slug(session, "s", tenant) is None
        loader.assert_not_awaited()
        result = await property_service.get_preview_property_by_slug(session, "s", admin)
        assert result is not None and result.is_preview is True
        assert loader.await_args is not None and loader.await_args.kwargs == {"owner_id": None}
    with (
        patch.object(property_repo, "get_preview_property_by_slug", loader),
        patch("app.services.property_service.is_owner_approved", AsyncMock(return_value=True)),
    ):
        result = await property_service.get_preview_property_by_slug(session, "s", owner)
        assert result is not None and result.is_preview is True
        assert loader.await_args is not None and loader.await_args.kwargs == {"owner_id": owner.id}


async def test_t27_view_endpoint_requires_csrf_origin_for_anonymous_web_writes() -> None:
    app = _app(_settings(), skip_csrf=False)
    async with _client(app) as client:
        res = await client.post("/api/v1/properties/x/views")
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "FORBIDDEN_ORIGIN"


class _FakeAdoptionRedis:
    """In-memory first-contact adoption (SET NX + GET), atomic under one event loop."""

    def __init__(self, *, fail_first: int = 0) -> None:
        self.store: dict[str, str] = {}
        self.fail_first = fail_first

    async def eval(self, script: str, numkeys: int, *args: Any) -> Any:
        assert script == property_view_service._ADOPT_VISITOR_LUA
        if self.fail_first:
            self.fail_first -= 1
            raise ConnectionError("adoption lost")
        return self.store.setdefault(args[0], args[numkeys])


async def test_t27_view_cookie_attributes_and_reuse() -> None:
    cfg = _settings()
    app = _app(cfg)
    recorder = AsyncMock(return_value=property_view_service.ViewRecordResult("counted", 1))
    with (
        patch.object(property_view_service, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", _FakeAdoptionRedis()),
    ):
        async with _client(app) as client:
            first = await client.post("/api/v1/properties/x/views")
            cookie_header = first.headers["set-cookie"]
            token = first.cookies[property_view_service.PROPERTY_VIEW_COOKIE_NAME]
            client.cookies.set(
                property_view_service.PROPERTY_VIEW_COOKIE_NAME,
                token,
                path=property_view_service.PROPERTY_VIEW_COOKIE_PATH,
            )
            second = await client.post("/api/v1/properties/x/views")
            client.cookies.clear()
            client.cookies.set(
                property_view_service.PROPERTY_VIEW_COOKIE_NAME,
                "tampered",
                path=property_view_service.PROPERTY_VIEW_COOKIE_PATH,
            )
            tampered = await client.post("/api/v1/properties/x/views")
    assert first.status_code == second.status_code == tampered.status_code == 204
    assert first.content == b""
    assert first.headers["cache-control"] == "private, no-store"
    lowered = cookie_header.lower()
    assert "httponly" in lowered and "samesite=lax" in lowered
    assert "path=/api/v1/properties" in lowered
    assert "domain=" not in lowered and "max-age" not in lowered and "expires" not in lowered
    assert "secure" not in lowered  # development only; staging/production set Secure
    assert property_view_service.is_valid_visitor_token(cfg, token)
    assert "set-cookie" not in second.headers
    assert "set-cookie" in tampered.headers
    calls = recorder.await_args_list
    assert calls[0].kwargs["visitor_token"] == token  # the issued cookie is the counted value
    assert calls[1].kwargs["visitor_token"] == token
    # An invalid cookie is replaced through the shared first-contact adoption, never by a
    # conflicting value: inside the adoption window the browser gets its adopted identity back.
    assert calls[2].kwargs["visitor_token"] == token
    assert tampered.cookies[property_view_service.PROPERTY_VIEW_COOKIE_NAME] == token
    assert "client_fingerprint" not in calls[0].kwargs  # IP/UA never reach the counter


async def test_t27_view_cookie_secure_outside_development() -> None:
    cfg = _settings()
    object.__setattr__(cfg, "app_env", "staging")
    app = _app(cfg)
    with (
        patch.object(
            property_view_service,
            "record_public_view",
            AsyncMock(return_value=property_view_service.ViewRecordResult("counted", 1)),
        ),
        patch("app.core.rate_limit._redis_client_override", _FakeAdoptionRedis()),
    ):
        async with _client(app) as client:
            res = await client.post("/api/v1/properties/x/views")
    assert "secure" in res.headers["set-cookie"].lower()


async def test_t27_view_endpoint_is_uniform_and_rate_limited() -> None:
    cfg = _settings(rate_limit_enabled=True)
    app = _app(cfg)  # no Redis: stricter in-memory fallback
    outcomes = ["counted", "duplicate", "not_public", "dedup_unavailable", "write_failed"]
    recorder = AsyncMock(
        side_effect=[property_view_service.ViewRecordResult(o) for o in outcomes] * 10  # type: ignore[arg-type]
    )
    established = property_view_service.VisitorResolution(
        property_view_service.new_visitor_token(cfg), False
    )
    statuses: list[int] = []
    with (
        patch.object(property_view_service, "record_public_view", recorder),
        patch.object(
            property_view_service, "resolve_visitor_token", AsyncMock(return_value=established)
        ),
    ):
        async with _client(app) as client:
            for _ in range(21):
                res = await client.post("/api/v1/properties/any/views")
                statuses.append(res.status_code)
    assert statuses[:20] == [204] * 20  # identical for every outcome
    assert statuses[20] == 429
    assert recorder.await_count == 20


def _factory_with(session: AsyncMock) -> Any:
    @asynccontextmanager
    async def _tx(*_args: Any, **_kwargs: Any) -> AsyncIterator[AsyncMock]:
        yield session

    return _tx


def _factory_failing_on_commit(session: AsyncMock) -> Any:
    """A transaction whose body runs and whose COMMIT then reports a failure."""

    @asynccontextmanager
    async def _tx(*_args: Any, **kwargs: Any) -> AsyncIterator[AsyncMock]:
        yield session
        if kwargs.get("role") == "system":
            raise ConnectionResetError("commit acknowledgement lost")

    return _tx


async def test_t27_record_view_fail_safe_paths() -> None:
    cfg = _settings()
    target = PublicViewTarget(property_id=uuid4(), owner_id=uuid4())
    token = property_view_service.new_visitor_token(cfg)
    base: dict[str, Any] = {
        "session_factory": object(),
        "settings": cfg,
        "slug": "s",
        "visitor_token": token,
        "viewer": None,
    }
    session = AsyncMock()
    claimed = AsyncMock(return_value=(True, "claim-1"))
    with patch.object(property_view_service, "verified_transaction", _factory_with(session)):
        # Not public: no Redis, no write.
        with (
            patch.object(property_repo, "get_public_view_target", AsyncMock(return_value=None)),
            patch.object(property_view_service, "claim_view", AsyncMock()) as claim,
        ):
            assert (await property_view_service.record_public_view(**base)).outcome == "not_public"
            claim.assert_not_awaited()
        with patch.object(property_repo, "get_public_view_target", AsyncMock(return_value=target)):
            # Owner and Admin views are excluded before any claim.
            for viewer in (
                SimpleNamespace(id=target.owner_id, role="owner"),
                SimpleNamespace(id=uuid4(), role="admin"),
            ):
                with patch.object(property_view_service, "claim_view", AsyncMock()) as claim:
                    result = await property_view_service.record_public_view(
                        **{**base, "viewer": viewer}
                    )
                    assert result.outcome == "excluded_viewer"
                    claim.assert_not_awaited()
            # Redis unavailable: never counted, never written.
            with (
                patch.object(
                    property_view_service, "claim_view", AsyncMock(return_value=(None, "c"))
                ),
                patch.object(property_repo, "increment_public_view_count", AsyncMock()) as inc,
            ):
                result = await property_view_service.record_public_view(**base)
                assert result.outcome == "dedup_unavailable"
                inc.assert_not_awaited()
            # Duplicate claim: not written.
            with (
                patch.object(
                    property_view_service, "claim_view", AsyncMock(return_value=(False, "c"))
                ),
                patch.object(property_repo, "increment_public_view_count", AsyncMock()) as inc,
            ):
                assert (await property_view_service.record_public_view(**base)).outcome == (
                    "duplicate"
                )
                inc.assert_not_awaited()
            # Failure before the body completed (rolled back): this request's claim is released.
            with (
                patch.object(property_view_service, "claim_view", claimed),
                patch.object(
                    property_repo,
                    "increment_public_view_count",
                    AsyncMock(side_effect=RuntimeError("db down")),
                ),
                patch.object(property_view_service, "release_view_claim", AsyncMock()) as release,
            ):
                result = await property_view_service.record_public_view(**base)
                assert result.outcome == "write_failed"
                release.assert_awaited_once_with(cfg, target.property_id, token, "claim-1")
            # Became hidden between read and write: released, not counted.
            with (
                patch.object(property_view_service, "claim_view", claimed),
                patch.object(
                    property_repo, "increment_public_view_count", AsyncMock(return_value=None)
                ),
                patch.object(property_view_service, "release_view_claim", AsyncMock()) as release,
            ):
                assert (await property_view_service.record_public_view(**base)).outcome == (
                    "not_public"
                )
                release.assert_awaited_once()
            with (
                patch.object(property_view_service, "claim_view", claimed),
                patch.object(
                    property_repo, "increment_public_view_count", AsyncMock(return_value=42)
                ),
            ):
                result = await property_view_service.record_public_view(**base)
                assert (result.outcome, result.view_count) == ("counted", 42)
        # Lookup failure is swallowed.
        with patch.object(
            property_repo, "get_public_view_target", AsyncMock(side_effect=RuntimeError("x"))
        ):
            assert (await property_view_service.record_public_view(**base)).outcome == (
                "lookup_failed"
            )

    # C2: the UPDATE ran and COMMIT then failed: the outcome is unknown, so the claim is kept.
    with (
        patch.object(
            property_view_service, "verified_transaction", _factory_failing_on_commit(session)
        ),
        patch.object(property_repo, "get_public_view_target", AsyncMock(return_value=target)),
        patch.object(property_view_service, "claim_view", claimed),
        patch.object(property_repo, "increment_public_view_count", AsyncMock(return_value=7)),
        patch.object(property_view_service, "release_view_claim", AsyncMock()) as release,
    ):
        result = await property_view_service.record_public_view(**base)
        assert result.outcome == "write_outcome_unknown"
        release.assert_not_awaited()
    # A COMMIT failure after an UPDATE that matched no row cannot have persisted an increment.
    with (
        patch.object(
            property_view_service, "verified_transaction", _factory_failing_on_commit(session)
        ),
        patch.object(property_repo, "get_public_view_target", AsyncMock(return_value=target)),
        patch.object(property_view_service, "claim_view", claimed),
        patch.object(property_repo, "increment_public_view_count", AsyncMock(return_value=None)),
        patch.object(property_view_service, "release_view_claim", AsyncMock()) as release,
    ):
        assert (await property_view_service.record_public_view(**base)).outcome == "write_failed"
        release.assert_awaited_once()


async def test_t27_redis_helpers_handle_missing_and_failing_redis() -> None:
    cfg = _settings()
    token = property_view_service.new_visitor_token(cfg)
    pid = uuid4()
    none = property_view_service.VisitorResolution(None, False)
    # No REDIS_URL: cannot deduplicate, release reports failure, and first contact establishes no
    # identity (nothing counted, no cookie) instead of issuing an unshared value.
    assert (await property_view_service.claim_view(cfg, pid, token))[0] is None
    assert await property_view_service.release_view_claim(cfg, pid, token, "c") is False
    assert await property_view_service.resolve_visitor_token(cfg, None, "ip|ua") == none
    # An established identity is still recognised (its claim then reports "unavailable").
    assert await property_view_service.resolve_visitor_token(cfg, token, "ip|ua") == (
        property_view_service.VisitorResolution(token, False)
    )

    class _Broken:
        async def eval(self, *_args: Any) -> Any:
            raise ConnectionError("down")

    with patch("app.core.rate_limit._redis_client_override", _Broken()):
        assert (await property_view_service.claim_view(cfg, pid, token))[0] is None
        assert await property_view_service.release_view_claim(cfg, pid, token, "c") is False
        assert await property_view_service.resolve_visitor_token(cfg, None, "ip|ua") == none


async def test_t27_first_contact_adopts_one_shared_visitor_value() -> None:
    cfg = _settings()
    shared = property_view_service.new_visitor_token(cfg)

    class _Adopting:
        def __init__(self, existing: str | None, *, nil: bool = False) -> None:
            self.existing = existing
            self.nil = nil
            self.calls: list[tuple[Any, ...]] = []

        async def eval(self, script: str, numkeys: int, *args: Any) -> Any:
            self.calls.append(args)
            if self.nil:
                return None
            return self.existing if self.existing is not None else args[numkeys]

    adopting = _Adopting(shared)
    with patch("app.core.rate_limit._redis_client_override", adopting):
        adopted = await property_view_service.resolve_visitor_token(
            cfg, None, "203.0.113.5|Mozilla"
        )
        # A valid presented value is kept without touching Redis.
        kept = await property_view_service.resolve_visitor_token(cfg, shared, "x|y")
    assert adopted == property_view_service.VisitorResolution(shared, True)
    assert kept == property_view_service.VisitorResolution(shared, False)
    assert len(adopting.calls) == 1
    key = adopting.calls[0][0]
    assert key == property_view_service.first_contact_key("203.0.113.5|Mozilla")
    assert "203.0.113.5" not in key and "Mozilla" not in key
    # Our own candidate stored first is handed out (healthy first contact).
    with patch("app.core.rate_limit._redis_client_override", _Adopting(None)):
        own = await property_view_service.resolve_visitor_token(cfg, None, "ip|ua")
    assert own.set_cookie and property_view_service.is_valid_visitor_token(cfg, own.token)
    # A corrupt, forged or nil adoption result is a failed first contact: no identity, no cookie.
    forged = shared.rsplit(".", 1)[0] + "." + "A" * 43
    for fake in (_Adopting("not-a-token"), _Adopting(forged), _Adopting(None, nil=True)):
        with patch("app.core.rate_limit._redis_client_override", fake):
            result = await property_view_service.resolve_visitor_token(cfg, None, "ip|ua")
        assert result == property_view_service.VisitorResolution(None, False)


async def test_t27_failed_first_contact_counts_nothing_and_sets_no_cookie() -> None:
    """C1: a failed first adoption never counts and never overwrites a concurrent cookie."""
    cfg = _settings()
    app = _app(cfg)
    recorder = AsyncMock(return_value=property_view_service.ViewRecordResult("counted", 1))
    fake = _FakeAdoptionRedis(fail_first=1)
    with (
        patch.object(property_view_service, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", fake),
    ):
        async with _client(app) as client:
            failed = await client.post("/api/v1/properties/x/views")
            adopted = await client.post("/api/v1/properties/x/views")
    assert failed.status_code == adopted.status_code == 204
    assert failed.content == adopted.content == b""
    assert "set-cookie" not in failed.headers  # nothing that could overwrite another response
    token = adopted.cookies[property_view_service.PROPERTY_VIEW_COOKIE_NAME]
    assert property_view_service.is_valid_visitor_token(cfg, token)
    # Only the request with an established identity reached the counter.
    assert [c.kwargs["visitor_token"] for c in recorder.await_args_list] == [token]
    # Without a usable server secret nothing is counted and no cookie is issued either.
    weak = _settings()
    object.__setattr__(weak, "csrf_secret_key", "")
    weak_app = _app(weak)
    recorder.reset_mock()
    with (
        patch.object(property_view_service, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", _FakeAdoptionRedis()),
    ):
        async with _client(weak_app) as client:
            res = await client.post("/api/v1/properties/x/views")
    assert res.status_code == 204 and "set-cookie" not in res.headers
    recorder.assert_not_awaited()


async def test_t27_non_ascii_adoption_values_are_rejected_through_the_route() -> None:
    """A corrupt adoption value with non-ASCII digits is invalid: empty 204, no cookie, no count."""
    cfg = _settings()
    app = _app(cfg)
    genuine = property_view_service.new_visitor_token(cfg)
    _, issued, identity, tag = genuine.split(".")

    class _FixedAdoptionRedis:
        def __init__(self, value: str) -> None:
            self.value = value

        async def eval(self, script: str, numkeys: int, *args: Any) -> Any:
            assert script == property_view_service._ADOPT_VISITOR_LUA
            return self.value

    arabic_indic = "".join(chr(0x0660 + int(d)) for d in issued)  # Unicode Nd, not ASCII
    fullwidth = "".join(chr(0xFF10 + int(d)) for d in issued)
    invalid = {
        "non-ASCII digits": f"v3.{arabic_indic}.{identity}.{tag}",
        "full-width digits": f"v3.{fullwidth}.{identity}.{tag}",
        "mixed ASCII and non-ASCII digits": f"v3.{issued[:9]}{arabic_indic[9]}.{identity}.{tag}",
        "malformed": "corrupt",
        "missing tag": f"v3.{issued}.{identity}",
        "unauthenticated v2 form": f"v2.{issued}.{identity}",
        "altered tag": f"v3.{issued}.{identity}.{'A' * 43}",
    }
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    for label, value in invalid.items():
        # Validation itself never raises for these values.
        assert not property_view_service.is_valid_visitor_token(cfg, value), label
        recorder = AsyncMock(return_value=property_view_service.ViewRecordResult("counted", 1))
        with (
            patch.object(property_view_service, "record_public_view", recorder),
            patch("app.core.rate_limit._redis_client_override", _FixedAdoptionRedis(value)),
        ):
            async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as c:
                res = await c.post("/api/v1/properties/x/views")
        assert res.status_code == 204, (label, res.status_code)
        assert res.content == b"", label
        assert "set-cookie" not in res.headers, label
        recorder.assert_not_awaited()
    # A valid signed value adopted from Redis is issued and counted.
    recorder = AsyncMock(return_value=property_view_service.ViewRecordResult("counted", 1))
    with (
        patch.object(property_view_service, "record_public_view", recorder),
        patch("app.core.rate_limit._redis_client_override", _FixedAdoptionRedis(genuine)),
    ):
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as c:
            res = await c.post("/api/v1/properties/x/views")
    assert res.status_code == 204 and res.content == b""
    assert res.cookies[property_view_service.PROPERTY_VIEW_COOKIE_NAME] == genuine
    assert [call.kwargs["visitor_token"] for call in recorder.await_args_list] == [genuine]


def test_t27_visitor_session_lifetime_bounds_identity_and_dedup_record() -> None:
    cfg = _settings()
    session = property_view_service.PROPERTY_VIEW_SESSION_SECONDS
    assert session == 86_400
    t0 = 1_800_000_000
    token = property_view_service.new_visitor_token(cfg, t0)

    def remaining(value: str, now: int) -> int | None:
        return property_view_service.visitor_session_remaining(cfg, value, now)

    assert remaining(token, t0) == session
    assert remaining(token, t0 + 3_600) == session - 3_600
    assert remaining(token, t0 + session - 1) == 1  # last second of the session
    assert remaining(token, t0 + session) is None  # the session (and its record) has ended
    assert remaining(token, t0 + session + 1) is None
    # Small clock skew between instances is tolerated, but never lengthens the session: it still
    # ends at issued_at + 24 hours, so the record TTL is not clamped to 24 hours.
    assert remaining(token, t0 - 30) == session + 30
    assert remaining(token, t0 - 60) == session + 60
    assert remaining(token, t0 - 61) is None  # beyond the accepted skew
    assert remaining(property_view_service.new_visitor_token(cfg, t0 + 3_600), t0) is None
    # Alignment: a record claimed at any instant `c` of the session expires at c + remaining(c),
    # which is exactly when the identity stops being valid (issued_at + 24 hours).
    for c in (*range(t0 - 60, t0 + 61), *range(t0 + session - 120, t0 + session)):
        assert c + (remaining(token, c) or 0) == t0 + session
        assert property_view_service.is_valid_visitor_token(cfg, token, t0 + session - 1)
        assert not property_view_service.is_valid_visitor_token(cfg, token, t0 + session)


def test_t27_visitor_cookie_integrity_rejects_any_modification() -> None:
    """C3: the identity, its issue time and the tag are authenticated together."""
    cfg = _settings()
    t0 = 1_800_000_000
    valid = property_view_service.is_valid_visitor_token
    genuine = property_view_service.new_visitor_token(cfg, t0)
    version, issued, identity, tag = genuine.split(".")
    assert version == "v3" and issued == f"{t0:010d}" and len(identity) == len(tag) == 43
    assert valid(cfg, genuine, t0)

    def flip(text: str, index: int) -> str:
        swapped = "B" if text[index] != "B" else "C"
        return text[:index] + swapped + text[index + 1 :]

    modified = {
        # Same identity, any other issue time (earlier, later, within the session).
        "timestamp earlier": f"v3.{t0 - 1:010d}.{identity}.{tag}",
        "timestamp later": f"v3.{t0 + 1:010d}.{identity}.{tag}",
        "timestamp an hour earlier": f"v3.{t0 - 3_600:010d}.{identity}.{tag}",
        # Same issue time, another identity.
        "identity first char": f"v3.{issued}.{flip(identity, 0)}.{tag}",
        "identity last char": f"v3.{issued}.{flip(identity, 42)}.{tag}",
        # Tag changes.
        "tag first char": f"v3.{issued}.{identity}.{flip(tag, 0)}",
        "tag last char": f"v3.{issued}.{identity}.{flip(tag, 42)}",
        "tag of another value": f"v3.{issued}.{identity}."
        + property_view_service.new_visitor_token(cfg, t0).rsplit(".", 1)[1],
        "version": f"v2.{issued}.{identity}.{tag}",
    }
    for label, value in modified.items():
        assert value != genuine, label
        assert not valid(cfg, value, t0), label
        assert property_view_service.visitor_session_remaining(cfg, value, t0) is None, label
    random_part = "a" * 43
    for malformed in (
        None,
        "",
        "tampered",
        random_part,
        f"v2.{issued}.{identity}",  # the pre-correction unauthenticated format
        f"v3.{issued}.{identity}",
        f"v3.{issued}.{identity}.{tag}.",
        f"v3.{issued}.{identity}.{tag[:-1]}",
        f"v3.{issued}.{identity}.{tag}=",
        f"v3.{issued[1:]}.{identity}.{tag}",
        f"v3.{issued}.{identity[:-1]}!.{tag}",
        f" {genuine}",
        f"{genuine}\n",
        genuine.upper(),
    ):
        assert not valid(cfg, malformed, t0), malformed
    # Another deployment's secret, or no valid secret at all, never validates the cookie.
    other = _settings()
    object.__setattr__(other, "csrf_secret_key", "another-deployment-secret-value-32chars!")
    assert not valid(other, genuine, t0)
    missing = _settings()
    object.__setattr__(missing, "csrf_secret_key", "")
    assert not valid(missing, genuine, t0)
    assert property_view_service.visitor_signing_key(missing) is None
    with pytest.raises(RuntimeError):
        property_view_service.new_visitor_token(missing, t0)
    # The derived key is purpose-separated: not the CSRF key and not the T-16 upload-token key.
    from app.core import r2
    from app.core.csrf import get_csrf_signing_key

    derived = property_view_service.visitor_signing_key(cfg)
    assert derived is not None and len(derived) == 32
    assert derived != get_csrf_signing_key(cfg)
    assert derived != r2._token_secret(cfg)
    # Expired and beyond-skew values are rejected even with a genuine tag.
    assert not valid(cfg, genuine, t0 + 86_400)
    assert not valid(cfg, property_view_service.new_visitor_token(cfg, t0 + 61), t0)
    assert valid(cfg, property_view_service.new_visitor_token(cfg, t0 + 60), t0)


def test_t27_visitor_tokens_and_keys_never_expose_raw_values() -> None:
    cfg = _settings()
    tokens = {property_view_service.new_visitor_token(cfg) for _ in range(200)}
    assert len(tokens) == 200
    assert all(property_view_service.is_valid_visitor_token(cfg, t) for t in tokens)
    token = next(iter(tokens))
    pid = UUID(int=7)
    key = property_view_service.view_dedup_key(pid, token)
    first = property_view_service.first_contact_key("203.0.113.5|Mozilla")
    assert token not in key and "203.0.113.5" not in first and "Mozilla" not in first
    assert key.startswith(f"pv:v2:seen:{pid}:") and first.startswith("pv:v2:first:")


def test_t27_increment_sql_changes_only_view_count() -> None:
    sql = str(property_repo._INCREMENT_PUBLIC_VIEW_SQL).lower()
    set_clause = sql.split("set", 1)[1].split("where", 1)[0]
    assert set_clause.strip() == "view_count = view_count + 1"
    assert "updated_at" not in sql and "last_availability_update_at" not in sql
    assert "status = 'approved'" in sql
    assert "dormiostay_is_eligible_owner(owner_id) is true" in sql
    assert "owner_id is distinct from" in sql


@pytest.mark.parametrize(
    ("script", "suite_name", "module_attr", "tests_attr", "integ_file", "prefix", "needs_pg"),
    [
        (
            "check_t06_pg_junit",
            "t27",
            "EXPECTED_T27_POSTGRES_MODULE",
            "EXPECTED_T27_POSTGRES_TESTS",
            "test_t27_property_details_postgres.py",
            "T27_PG",
            True,
        ),
        (
            "check_t08_redis_junit",
            "t27",
            "EXPECTED_T27_REDIS_MODULE",
            "EXPECTED_T27_REDIS_TESTS",
            "test_t27_property_views_redis.py",
            "T27_REDIS",
            False,
        ),
    ],
)
def test_t27_junit_enforcement_checkers(
    tmp_path: Path,
    script: str,
    suite_name: str,
    module_attr: str,
    tests_attr: str,
    integ_file: str,
    prefix: str,
    needs_pg: bool,
) -> None:
    checker = importlib.import_module(f"scripts.{script}")
    module = getattr(checker, module_attr)
    names = getattr(checker, tests_attr)
    env = dict(os.environ)
    env.pop("PYTHONPATH", None)
    env.update(T08_REDIS_TEST="1", REDIS_URL="redis://localhost:6379/15")
    if needs_pg:
        env.update(
            T06_POSTGRES_TEST="1",
            TEST_DATABASE_NAME="dormiostay_t03_test_ci",
            TEST_DATABASE_URL="postgresql://dormiostay_app@localhost/dormiostay_t03_test_ci",
        )
    cases = [f'<testcase classname="{module}" name="{n}"/>' for n in names]

    def suite(records: list[str]) -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}</testsuite>"

    valid = suite(cases)
    xml = tmp_path / "t27.xml"

    def check(data: str, config: dict[str, str], expected: int) -> str:
        xml.write_text(data)
        result = subprocess.run(
            [sys.executable, f"scripts/{script}.py", "--suite", suite_name, str(xml)],
            cwd=Path(__file__).resolve().parents[2],
            env=config,
            capture_output=True,
            text=True,
            timeout=10,
        )
        assert result.returncode == expected, result.stderr
        return result.stdout

    total = len(names)
    assert f"{prefix}_CI_ENFORCEMENT_PASSED: total={total}, mandatory={total}" in check(
        valid, env, 0
    )
    bad_env: list[tuple[str, str]] = [
        ("T08_REDIS_TEST", ""),
        ("REDIS_URL", ""),
        ("REDIS_URL", "redis://remote.invalid:6379/15"),
        ("REDIS_URL", "redis://localhost:6379/0"),
    ]
    if needs_pg:
        bad_env += [
            ("T06_POSTGRES_TEST", ""),
            ("TEST_DATABASE_URL", ""),
            ("TEST_DATABASE_NAME", ""),
            ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("dormiostay_app", "owner")),
            ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("localhost", "remote.invalid")),
        ]
    for key, value in bad_env:
        check(valid, {**env, key: value}, 1)
    for invalid in (
        suite(cases[:-1]),
        suite(cases + [cases[0]]),
        valid.replace(module, "wrong.Class", 1),
        *(
            valid.replace("/>", f"><{tag}/></testcase>", 1)
            for tag in ("skipped", "error", "failure")
        ),
        "<bad",
        valid.replace(f'tests="{total}"', 'tests="0"'),
    ):
        check(invalid, env, 1)

    integ_path = Path(__file__).resolve().parents[1] / "integration" / integ_file
    tree = ast.parse(integ_path.read_text())
    discovered = tuple(
        f"{n.name}[asyncio]"
        for n in tree.body
        if isinstance(n, ast.AsyncFunctionDef) and n.name.startswith("test_t27_")
    )
    assert discovered == names
