"""Real restricted-role PostgreSQL (and disposable Redis) integration tests for T-27.

Covers the public property-detail projection, Owner/Admin preview authorization and the
deduplicated view counter. Writes go only to the validated disposable database (runtime role
`dormiostay_app`) and to uniquely named keys in the disposable Redis DB 15, which are deleted.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest
import redis.asyncio as aioredis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.rate_limit import (
    close_redis_client,
    set_redis_client_override,
    validate_disposable_redis_url,
)
from app.core.security import hash_password
from app.db.models import (
    Amenity,
    HostApplication,
    Institution,
    Location,
    Property,
    PropertyAmenity,
    PropertyCategory,
    PropertyImage,
    PropertyLocation,
    RoomConfiguration,
    User,
    UserSession,
)
from app.db.repositories import property_repo
from app.db.session import (
    create_engine,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.services import property_view_service
from app.services.geo_service import haversine_distance_km

# CI runs this suite before 0017_listing_daily_views.
pytestmark = [
    pytest.mark.anyio,
    pytest.mark.usefixtures("stub_daily_view_write", "stub_pre_reviews"),
]

# Authorized loopback endpoints for the local and CI T-27 gates (the T-24 disposable targets).
_T27_TARGETS = {
    "dormiostay_t03_test_t24": 5433,
    "dormiostay_t03_test_reviews": 55439,
    "dormiostay_t03_test_ci": 5432,
}
_ORIGIN = "http://localhost:5173"
_PRIVATE_ADDRESS = "House 42, Secret Lane, T27"
_PRIVATE_LAT, _PRIVATE_LON = 27.3157, 88.6023
_PUBLIC_LAT, _PUBLIC_LON = 27.3300, 88.6200
_FORBIDDEN_KEYS = {
    "owner_id",
    "status",
    "view_count",
    "review_notes",
    "rejection_reason",
    "suspension_reason",
    "reviewed_by",
    "verified_by",
    "private_full_address",
    "latitude",
    "longitude",
    "show_exact_location",
    "contact_phone",
    "email",
}


def _postgres_env_or_fail() -> tuple[str, str]:
    enabled = os.environ.get("T06_POSTGRES_TEST") == "1"
    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not enabled:
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    if not raw_url or not db_name:
        pytest.fail("T06_POSTGRES_TEST=1 requires TEST_DATABASE_URL and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    if db_name not in _T27_TARGETS or (
        validated.host,
        validated.port or 5432,
        validated.username,
    ) != ("127.0.0.1", _T27_TARGETS[db_name], "dormiostay_app"):
        pytest.fail("Unexpected T-27 runtime endpoint or login.")
    return str(validated.render_as_string(hide_password=False)), db_name


def _redis_env_or_fail() -> str:
    # The T-27 counter gate needs real Redis deduplication; a missing target is a failure.
    if os.environ.get("T08_REDIS_TEST") != "1":
        pytest.fail("The T-27 view-counter gate requires T08_REDIS_TEST=1 and REDIS_URL.")
    return validate_disposable_redis_url(os.environ.get("REDIS_URL", ""))


def _settings(db_url: str, redis_url: str | None = None) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin=_ORIGIN,  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t27-pg-integration-csrf-secret-key-32chars",
        rate_limit_enabled=False,
        redis_url=redis_url,
    )


def _make_app(cfg: Settings) -> Any:
    app = create_app(cfg)
    app.dependency_overrides[get_settings] = lambda: cfg
    return app


def _session_headers(raw_token: str, settings: Settings) -> dict[str, str]:
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    csrf = generate_session_csrf_token(token_hash, get_csrf_signing_key(settings))
    return {"Origin": _ORIGIN, "X-CSRF-Token": csrf}


@asynccontextmanager
async def _engine(db_url: str, db_name: str) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_engine(db_url)
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            assert await conn.scalar(text("SELECT current_user")) == "dormiostay_app"
        factory = async_sessionmaker(engine, expire_on_commit=False)
        async with factory() as guard:
            await verify_runtime_role(guard)
            # The counter relies on the existing T-18 table grant only: no new privilege.
            assert await guard.scalar(
                text("SELECT has_table_privilege('dormiostay_app', 'public.properties', 'UPDATE')")
            )
            assert not await guard.scalar(
                text("SELECT has_table_privilege('dormiostay_app', 'public.properties', 'DELETE')")
            )
        yield factory
    finally:
        await engine.dispose()


async def _seed_user(
    factory: async_sessionmaker[AsyncSession], *, email: str, role: str, status: str = "active"
) -> User:
    async with system_transaction(factory) as session:
        user = User(
            id=uuid4(),
            email=email,
            password_hash=hash_password("StrongPassword!123"),
            role=role,
            status=status,
            email_verified_at=datetime.now(UTC),
        )
        session.add(user)
        await session.flush()
        await session.refresh(user)
        return user


async def _seed_session(
    factory: async_sessionmaker[AsyncSession], user: User, *, mfa: bool = False
) -> str:
    raw = f"t27-{user.role}-{uuid4().hex}"
    now = datetime.now(UTC)
    async with system_transaction(factory) as session:
        session.add(
            UserSession(
                id=uuid4(),
                user_id=user.id,
                token_hash=hashlib.sha256(raw.encode()).hexdigest(),
                expires_at=now + timedelta(hours=2),
                absolute_expires_at=now + timedelta(days=7),
                last_activity_at=now,
                mfa_verified_at=now if mfa else None,
            )
        )
    return raw


class _World:
    """Per-run isolated fixtures (unique names and slugs)."""

    def __init__(self, uid: str) -> None:
        self.uid = uid
        self.props: dict[str, Property] = {}


async def _seed_world(factory: async_sessionmaker[AsyncSession]) -> tuple[_World, dict[str, Any]]:
    uid = uuid4().hex[:10]
    world = _World(uid)
    admin = await _seed_user(factory, email=f"t27-admin-{uid}@example.com", role="admin")
    owner = await _seed_user(factory, email=f"t27-owner-{uid}@example.com", role="owner")
    other_owner = await _seed_user(factory, email=f"t27-other-{uid}@example.com", role="owner")
    susp_owner = await _seed_user(factory, email=f"t27-susp-{uid}@example.com", role="owner")
    unapproved_owner = await _seed_user(factory, email=f"t27-unapp-{uid}@example.com", role="owner")
    tenant = await _seed_user(factory, email=f"t27-tenant-{uid}@example.com", role="tenant")
    async with system_transaction(factory) as s:
        for user, app_status in (
            (owner, "approved"),
            (other_owner, "approved"),
            (susp_owner, "approved"),
            (unapproved_owner, "rejected"),
        ):
            s.add(
                HostApplication(
                    id=uuid4(),
                    owner_id=user.id,
                    status=app_status,
                    legal_name=f"T27 Legal {uid}",
                    contact_phone="+919800000027",
                    property_address="Owner private host address",
                )
            )
    async with verified_transaction(factory, role="admin", user_id=admin.id) as s:
        category = PropertyCategory(id=uuid4(), name=f"T27 PG {uid}", is_active=True)
        locality = Location(
            id=uuid4(), name=f"T27 Tadong {uid}", type="neighbourhood", is_active=True
        )
        institution = Institution(
            id=uuid4(),
            name=f"T27 Campus {uid}",
            location_id=locality.id,
            latitude=27.3100,
            longitude=88.5950,
            is_active=True,
        )
        inactive_inst = Institution(
            id=uuid4(),
            name=f"T27 Closed Campus {uid}",
            location_id=locality.id,
            latitude=27.31,
            longitude=88.59,
            is_active=False,
        )
        wifi = Amenity(id=uuid4(), name=f"T27 Wi-Fi {uid}", icon="wifi", is_active=True)
        retired = Amenity(id=uuid4(), name=f"T27 Retired {uid}", icon="ban", is_active=False)
        s.add_all([category, locality])
        await s.flush()
        s.add_all([institution, inactive_inst, wifi, retired])

    ts = datetime.now(UTC) - timedelta(days=3)

    async def listing(key: str, owner_user: User, status: str, *, exact: bool) -> Property:
        prop = Property(
            id=uuid4(),
            owner_id=owner_user.id,
            name=f"T27 {key} {uid}",
            slug=f"t27-{key}-{uid}",
            category_id=category.id,
            description=f"Description for {key}",
            gender_policy="girls",
            food_policy="included",
            visitor_policy="restricted",
            curfew_time="22:00",
            smoking_policy="not_allowed",
            status=status,
            verification_status="verified" if status == "approved" else "unverified",
            review_notes="Internal moderator note T27",
            rejection_reason="Internal rejection T27" if status == "rejected" else None,
            suspension_reason="Internal suspension T27" if status == "suspended" else None,
            published_at=ts if status == "approved" else None,
            last_availability_update_at=ts,
        )
        async with system_transaction(factory) as s:
            s.add(prop)
            await s.flush()
            s.add(
                PropertyLocation(
                    id=uuid4(),
                    property_id=prop.id,
                    location_id=locality.id,
                    private_full_address=_PRIVATE_ADDRESS,
                    public_address_text=f"Tadong area {uid}",
                    latitude=_PRIVATE_LAT,
                    longitude=_PRIVATE_LON,
                    public_latitude=_PRIVATE_LAT if exact else _PUBLIC_LAT,
                    public_longitude=_PRIVATE_LON if exact else _PUBLIC_LON,
                    show_exact_location=exact,
                    landmark="Near the T27 gate",
                )
            )
            s.add_all(
                [
                    RoomConfiguration(
                        id=uuid4(),
                        property_id=prop.id,
                        sharing_type="double",
                        monthly_rent=7500,
                        security_deposit=15000,
                        total_beds=4,
                        available_beds=2,
                        is_active=True,
                    ),
                    RoomConfiguration(
                        id=uuid4(),
                        property_id=prop.id,
                        sharing_type="single",
                        monthly_rent=11000,
                        security_deposit=22000,
                        total_beds=2,
                        available_beds=0,
                        is_active=True,
                    ),
                    RoomConfiguration(
                        id=uuid4(),
                        property_id=prop.id,
                        sharing_type="triple",
                        monthly_rent=1,
                        security_deposit=1,
                        total_beds=3,
                        available_beds=3,
                        is_active=False,
                    ),
                ]
            )
            s.add_all(
                [
                    PropertyImage(
                        id=uuid4(),
                        property_id=prop.id,
                        cloudinary_public_id=f"t27/{prop.id}/b",
                        url=f"https://res.cloudinary.com/demo/image/upload/{prop.slug}-b.jpg",
                        alt_text="Second photo",
                        sort_order=1,
                        is_cover=False,
                        is_active=True,
                    ),
                    PropertyImage(
                        id=uuid4(),
                        property_id=prop.id,
                        cloudinary_public_id=f"t27/{prop.id}/a",
                        url=f"https://res.cloudinary.com/demo/image/upload/{prop.slug}-a.jpg",
                        alt_text="Cover photo",
                        sort_order=0,
                        is_cover=True,
                        is_active=True,
                    ),
                    PropertyImage(
                        id=uuid4(),
                        property_id=prop.id,
                        cloudinary_public_id=f"t27/{prop.id}/retired",
                        url=f"https://res.cloudinary.com/demo/image/upload/{prop.slug}-x.jpg",
                        alt_text="Retired photo",
                        sort_order=2,
                        is_cover=False,
                        is_active=False,
                    ),
                ]
            )
            s.add_all(
                [
                    PropertyAmenity(id=uuid4(), property_id=prop.id, amenity_id=wifi.id),
                    PropertyAmenity(id=uuid4(), property_id=prop.id, amenity_id=retired.id),
                ]
            )
        world.props[key] = prop
        return prop

    await listing("approx", owner, "approved", exact=False)
    await listing("exact", owner, "approved", exact=True)
    await listing("second", other_owner, "approved", exact=False)
    await listing("pending", owner, "pending_review", exact=False)
    for hidden_status in ("draft", "changes_requested", "rejected", "suspended", "archived"):
        await listing(hidden_status, owner, hidden_status, exact=False)
    await listing("susp-owner", susp_owner, "approved", exact=False)
    await listing("unapproved-owner", unapproved_owner, "draft", exact=False)
    async with system_transaction(factory) as s:
        suspended = await s.get(User, susp_owner.id)
        assert suspended is not None
        suspended.status = "suspended"
    refs = {
        "admin": admin,
        "owner": owner,
        "other_owner": other_owner,
        "susp_owner": susp_owner,
        "unapproved_owner": unapproved_owner,
        "tenant": tenant,
        "institution": institution,
        "inactive_inst": inactive_inst,
        "wifi": wifi,
        "retired": retired,
        "locality": locality,
    }
    return world, refs


async def _snapshot(factory: async_sessionmaker[AsyncSession], prop_id: UUID) -> dict[str, Any]:
    """Independent committed read of the counter and every state it must not change."""
    async with system_transaction(factory) as s:
        row = (
            await s.execute(
                text(
                    "SELECT view_count, updated_at, last_availability_update_at, status, "
                    "verification_status, published_at, review_version FROM public.properties "
                    "WHERE id = :id"
                ),
                {"id": prop_id},
            )
        ).one()
    return dict(row._mapping)


async def _get(
    client: httpx.AsyncClient, url: str, session_token: str | None = None, **kw: Any
) -> httpx.Response:
    """GET with exactly the given session cookie (or none) set on the client."""
    client.cookies.clear()
    if session_token:
        client.cookies.set("dormiostay_session", session_token)
    return await client.get(url, **kw)


def _assert_public_safe(body: dict[str, Any], raw_text: str) -> None:
    assert _FORBIDDEN_KEYS.isdisjoint(body)
    assert _FORBIDDEN_KEYS.isdisjoint(body.get("location") or {})
    for secret in (
        _PRIVATE_ADDRESS,
        "Internal moderator note T27",
        "Internal rejection T27",
        "Internal suspension T27",
        "+919800000027",
        "Owner private host address",
        "@example.com",
    ):
        assert secret not in raw_text


async def test_t27_01_public_detail_projection_privacy_and_distance() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world, refs = await _seed_world(factory)
        cfg = _settings(db_url)
        app = _make_app(cfg)
        inst: Institution = refs["institution"]
        tenant_tok = await _seed_session(factory, refs["tenant"])
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://localhost"
        ) as client:
            approx = world.props["approx"]
            res = await client.get(
                f"/api/v1/properties/{approx.slug}", params={"institution_id": str(inst.id)}
            )
            assert res.status_code == 200, res.text
            assert res.headers["cache-control"] == "no-cache"
            body = res.json()
            _assert_public_safe(body, res.text)
            assert body["is_preview"] is False
            assert body["category_name"] == f"T27 PG {world.uid}"
            assert body["updated_at"] is not None
            assert body["last_availability_update_at"] is not None
            loc = body["location"]
            assert (loc["public_latitude"], loc["public_longitude"]) == (_PUBLIC_LAT, _PUBLIC_LON)
            assert loc["is_exact_location"] is False
            assert loc["location_name"] == refs["locality"].name
            # Only active rooms, cheapest first, integer rupees.
            assert [
                (r["sharing_type"], r["monthly_rent"], r["security_deposit"]) for r in body["rooms"]
            ] == [("double", 7500, 15000), ("single", 11000, 22000)]
            assert all(r["is_active"] for r in body["rooms"])
            # Only active photographs, in display order.
            assert [i["alt_text"] for i in body["images"]] == ["Cover photo", "Second photo"]
            # Named amenities include only active catalog entries; links stay backward compatible.
            assert body["amenities"] == [
                {"id": str(refs["wifi"].id), "name": refs["wifi"].name, "icon": "wifi"}
            ]
            assert set(body["amenity_ids"]) == {str(refs["wifi"].id), str(refs["retired"].id)}
            expected_km = haversine_distance_km(27.31, 88.595, _PUBLIC_LAT, _PUBLIC_LON)
            assert body["distance_km"] == pytest.approx(round(expected_km, 4), abs=1e-6)
            assert body["distance_is_approximate"] is True
            assert body["distance_label"] == (
                f"{round(expected_km, 4):.1f} km from {inst.name} (straight-line, approximate)"
            )
            private_km = haversine_distance_km(27.31, 88.595, _PRIVATE_LAT, _PRIVATE_LON)
            assert abs(body["distance_km"] - private_km) > 0.5  # never the hidden point

            exact = world.props["exact"]
            res = await _get(
                client, f"/api/v1/properties/{exact.slug}?institution_id={inst.id}", tenant_tok
            )
            assert res.status_code == 200
            body = res.json()
            assert body["location"]["is_exact_location"] is True
            assert body["distance_is_approximate"] is False
            assert body["distance_label"].endswith("(straight-line)")
            no_inst = (await client.get(f"/api/v1/properties/{exact.slug}")).json()
            assert (no_inst["distance_km"], no_inst["distance_label"]) == (None, None)

            for bad in (str(uuid4()), str(refs["inactive_inst"].id)):
                for slug in (exact.slug, f"t27-unknown-{world.uid}"):
                    res = await client.get(f"/api/v1/properties/{slug}?institution_id={bad}")
                    assert res.status_code == 422
                    assert res.json()["error"]["code"] == "INVALID_INSTITUTION"

            hidden = [
                f"t27-unknown-{world.uid}",
                *(
                    world.props[k].slug
                    for k in (
                        "pending",
                        "draft",
                        "changes_requested",
                        "rejected",
                        "suspended",
                        "archived",
                        "susp-owner",
                    )
                ),
            ]
            bodies = []
            for slug in hidden:
                for tok in (None, tenant_tok):
                    res = await _get(client, f"/api/v1/properties/{slug}", tok)
                    assert res.status_code == 404, slug
                    assert res.headers["cache-control"] == "private, no-store"
                    err = res.json()["error"]
                    bodies.append((err["code"], err["message"], repr(err.get("fields"))))
            assert len(set(bodies)) == 1


async def test_t27_02_owner_admin_preview_authorization_and_cache_isolation() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world, refs = await _seed_world(factory)
        cfg = _settings(db_url)
        app = _make_app(cfg)
        pending = world.props["pending"]
        before = await _snapshot(factory, pending.id)
        tokens = {
            "owner": await _seed_session(factory, refs["owner"]),
            "other_owner": await _seed_session(factory, refs["other_owner"]),
            "tenant": await _seed_session(factory, refs["tenant"]),
            "admin_mfa": await _seed_session(factory, refs["admin"], mfa=True),
            "admin_no_mfa": await _seed_session(factory, refs["admin"]),
            "unapproved_owner": await _seed_session(factory, refs["unapproved_owner"]),
            "susp_owner": await _seed_session(factory, refs["susp_owner"]),
        }
        url = f"/api/v1/properties/{pending.slug}?preview=true"
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://localhost"
        ) as client:
            denied_bodies = set()
            for name in (None, "tenant", "other_owner", "admin_no_mfa", "unapproved_owner"):
                res = await _get(client, url, tokens[name] if name else None)
                assert res.status_code == 404, name
                assert res.headers["cache-control"] == "private, no-store"
                err = res.json()["error"]
                denied_bodies.add((err["code"], err["message"]))
            # A suspended Owner's own suspended-owner listing and their draft stay hidden.
            res = await _get(
                client,
                f"/api/v1/properties/{world.props['susp-owner'].slug}?preview=true",
                tokens["susp_owner"],
            )
            assert res.status_code == 404
            res = await _get(
                client,
                f"/api/v1/properties/{world.props['unapproved-owner'].slug}?preview=true",
                tokens["unapproved_owner"],
            )
            assert res.status_code == 404
            # Native Bearer over plain HTTP is refused before any session lookup: still a 404.
            res = await _get(client, url, headers={"Authorization": f"Bearer {tokens['owner']}"})
            assert res.status_code == 404
            assert len(denied_bodies) == 1

            # Without an explicit preview request the Owner sees the uniform public 404 (T-22).
            res = await _get(client, f"/api/v1/properties/{pending.slug}", tokens["owner"])
            assert res.status_code == 404

            for name in ("owner", "admin_mfa"):
                res = await _get(
                    client, f"{url}&institution_id={refs['institution'].id}", tokens[name]
                )
                assert res.status_code == 200, (name, res.text)
                assert res.headers["cache-control"] == "private, no-store"
                vary = {v.strip() for v in res.headers["vary"].split(",")}
                assert {"Cookie", "Authorization"} <= vary
                body = res.json()
                assert body["is_preview"] is True
                assert body["slug"] == pending.slug
                _assert_public_safe(body, res.text)
                assert (
                    body["location"]["public_latitude"],
                    body["location"]["public_longitude"],
                ) == (_PUBLIC_LAT, _PUBLIC_LON)
                assert body["distance_is_approximate"] is True
                assert [r["monthly_rent"] for r in body["rooms"]] == [7500, 11000]
                assert len(body["images"]) == 2

            # Owner preview of another Owner's listing stays hidden; Admin may preview any.
            other_hidden = world.props["rejected"].slug
            res = await _get(
                client, f"/api/v1/properties/{other_hidden}?preview=true", tokens["other_owner"]
            )
            assert res.status_code == 404
            res = await _get(
                client, f"/api/v1/properties/{other_hidden}?preview=true", tokens["admin_mfa"]
            )
            assert res.status_code == 200 and res.json()["is_preview"] is True

            # A public listing requested with preview=true is the public projection, not a preview.
            res = await _get(
                client,
                f"/api/v1/properties/{world.props['approx'].slug}?preview=true",
                tokens["owner"],
            )
            assert res.status_code == 200 and res.json()["is_preview"] is False
            assert res.headers["cache-control"] == "private, no-store"

            # Logout/revocation: the same credential can no longer obtain the preview.
            async with system_transaction(factory) as s:
                await s.execute(
                    text(
                        "UPDATE public.user_sessions SET revoked_at = now() WHERE token_hash = :h"
                    ),
                    {"h": hashlib.sha256(tokens["owner"].encode()).hexdigest()},
                )
            res = await _get(client, url, tokens["owner"])
            assert res.status_code == 404

            # Preview pages never count views: the view endpoint ignores non-public listings.
            admin_headers = _session_headers(tokens["admin_mfa"], cfg)
            client.cookies.clear()
            client.cookies.set("dormiostay_session", tokens["admin_mfa"])
            res = await client.post(
                f"/api/v1/properties/{pending.slug}/views", headers=admin_headers
            )
            assert res.status_code == 204
        after = await _snapshot(factory, pending.id)
        assert after == before


async def _anon_csrf(client: httpx.AsyncClient) -> str:
    res = await client.get("/api/v1/auth/csrf")
    assert res.status_code == 200
    for name, value in res.cookies.items():
        client.cookies.set(name, value)
    return str(res.json()["token"])


@asynccontextmanager
async def _visitor(
    app: Any, *, ua: str, view_cookie: str | None = None
) -> AsyncIterator[tuple[httpx.AsyncClient, dict[str, str]]]:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost",
        headers={"User-Agent": ua},
    ) as client:
        token = await _anon_csrf(client)
        if view_cookie:
            client.cookies.set(property_view_service.PROPERTY_VIEW_COOKIE_NAME, view_cookie)
        yield client, {"Origin": _ORIGIN, "X-CSRF-Token": token}


async def _post_view(client: httpx.AsyncClient, headers: dict[str, str], slug: str) -> None:
    res = await client.post(f"/api/v1/properties/{slug}/views", headers=headers)
    assert res.status_code == 204, res.text
    assert res.content == b""
    issued = res.cookies.get(property_view_service.PROPERTY_VIEW_COOKIE_NAME)
    if issued:
        # Keep exactly one visitor cookie, as a browser would for this host and path.
        client.cookies.delete(property_view_service.PROPERTY_VIEW_COOKIE_NAME)
        client.cookies.set(property_view_service.PROPERTY_VIEW_COOKIE_NAME, issued)


async def test_t27_03_view_counter_dedup_concurrency_failures_and_isolation() -> None:
    db_url, db_name = _postgres_env_or_fail()
    redis_url = _redis_env_or_fail()
    redis = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=2)
    await asyncio.wait_for(redis.ping(), timeout=2)
    adoption_before = set(await redis.keys("pv:v2:first:*"))
    world: _World | None = None
    try:
        async with _engine(db_url, db_name) as factory:
            world, refs = await _seed_world(factory)
            cfg = _settings(db_url, redis_url)
            app = _make_app(cfg)
            approx, second = world.props["approx"], world.props["second"]
            base_approx = await _snapshot(factory, approx.id)
            base_second = await _snapshot(factory, second.id)

            real_increment = property_repo.increment_public_view_count
            increments: list[UUID] = []

            async def counting_increment(session: AsyncSession, pid: UUID, **kw: Any) -> Any:
                increments.append(pid)
                return await real_increment(session, pid, **kw)

            async def count(prop: Property) -> int:
                return int((await _snapshot(factory, prop.id))["view_count"])

            with patch.object(property_repo, "increment_public_view_count", counting_increment):
                # 1. First view counts and issues the visitor cookie; repeats do not count.
                async with _visitor(app, ua="t27-visitor-a") as (client, headers):
                    await _post_view(client, headers, approx.slug)
                    token_a = client.cookies.get(property_view_service.PROPERTY_VIEW_COOKIE_NAME)
                    assert property_view_service.is_valid_visitor_token(cfg, token_a)
                    for _ in range(3):
                        await _post_view(client, headers, approx.slug)
                    # Multiple tabs sharing the cookie, fired concurrently: still one view.
                    async with asyncio.timeout(20):
                        await asyncio.gather(
                            *(_post_view(client, headers, approx.slug) for _ in range(10))
                        )
                    # Another listing is counted independently for the same visitor.
                    await _post_view(client, headers, second.slug)
                assert await count(approx) == base_approx["view_count"] + 1
                assert await count(second) == base_second["view_count"] + 1
                assert increments == [approx.id, second.id]
                assert token_a is not None
                ttl = await redis.ttl(property_view_service.view_dedup_key(approx.id, token_a))
                assert 86_000 < ttl <= 86_400

                # 2. A new visitor (valid cookie, first use) with 12 concurrent requests: one view.
                increments.clear()
                token_b = property_view_service.new_visitor_token(cfg)
                async with _visitor(app, ua="t27-visitor-b", view_cookie=token_b) as (
                    client,
                    headers,
                ):
                    async with asyncio.timeout(20):
                        await asyncio.gather(
                            *(_post_view(client, headers, approx.slug) for _ in range(12))
                        )
                assert increments == [approx.id]
                assert await count(approx) == base_approx["view_count"] + 2

                # 3. Simultaneous cookieless first loads from one browser: one view.
                increments.clear()
                async with asyncio.timeout(20):

                    async def cookieless_tab() -> None:
                        async with _visitor(app, ua="t27-visitor-c") as (client, headers):
                            await _post_view(client, headers, approx.slug)

                    await asyncio.gather(*(cookieless_tab() for _ in range(5)))
                assert increments == [approx.id]
                assert await count(approx) == base_approx["view_count"] + 3

                # 4. Hidden, unknown and suspended-owner listings are never counted or claimed.
                increments.clear()
                guarded = ("pending", "draft", "rejected", "suspended", "susp-owner")
                before_hidden = {k: await _snapshot(factory, world.props[k].id) for k in guarded}
                async with _visitor(app, ua="t27-visitor-d") as (client, headers):
                    for key in guarded:
                        await _post_view(client, headers, world.props[key].slug)
                    await _post_view(client, headers, f"t27-unknown-{world.uid}")
                assert increments == []
                for key in guarded:
                    assert await _snapshot(factory, world.props[key].id) == before_hidden[key]
                    assert not await redis.keys(f"pv:*:{world.props[key].id}:*")

                # 5. Owner and Admin views are excluded; a tenant's view counts.
                owner_tok = await _seed_session(factory, refs["owner"])
                admin_tok = await _seed_session(factory, refs["admin"], mfa=True)
                tenant_tok = await _seed_session(factory, refs["tenant"])
                counted_before = await count(approx)
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app), base_url="http://localhost"
                ) as client:
                    for tok, ua in ((owner_tok, "owner"), (admin_tok, "admin"), (tenant_tok, "t")):
                        client.cookies.clear()
                        client.cookies.set("dormiostay_session", tok)
                        res = await client.post(
                            f"/api/v1/properties/{approx.slug}/views",
                            headers={**_session_headers(tok, cfg), "User-Agent": f"t27-{ua}"},
                        )
                        assert res.status_code == 204
                assert await count(approx) == counted_before + 1

                # 6. Visitor session lifetime (C3), on a controlled clock across the existing
                # 86,400-second boundary. The deduplication record lives exactly as long as the
                # session; at the boundary the session ends and a new one starts.
                increments.clear()
                t0 = int(time.time())
                clock = {"now": t0}
                with patch.object(property_view_service, "_now", lambda: clock["now"]):
                    token_e = property_view_service.new_visitor_token(cfg, t0)
                    async with _visitor(
                        app, ua=f"t27-visitor-e-{world.uid}", view_cookie=token_e
                    ) as (
                        client,
                        headers,
                    ):
                        await _post_view(client, headers, second.slug)
                        record = property_view_service.view_dedup_key(second.id, token_e)
                        assert 86_390 <= await redis.ttl(record) <= 86_400
                        for offset in (3_600, 43_200, 86_399):  # same session: never again
                            clock["now"] = t0 + offset
                            await _post_view(client, headers, second.slug)
                            assert (
                                client.cookies.get(property_view_service.PROPERTY_VIEW_COOKIE_NAME)
                                == token_e
                            )
                        assert increments == [second.id]
                        # The session ends at the boundary: a new session value is issued and
                        # its first view counts once; repeats in the new session do not.
                        clock["now"] = t0 + 86_400
                        await _post_view(client, headers, second.slug)
                        token_e2 = client.cookies.get(
                            property_view_service.PROPERTY_VIEW_COOKIE_NAME
                        )
                        assert token_e2 != token_e
                        assert (
                            property_view_service.visitor_session_remaining(
                                cfg, token_e2, t0 + 86_400
                            )
                            == 86_400
                        )
                        clock["now"] = t0 + 86_401
                        await _post_view(client, headers, second.slug)
                assert increments == [second.id, second.id]

                # 6b. Concurrent requests at the expiry boundary (owner-approved definition: a
                # visitor session ends when the cookie is discarded or 24 hours after issue).
                increments.clear()
                view_name = property_view_service.PROPERTY_VIEW_COOKIE_NAME
                view_url = f"/api/v1/properties/{second.slug}/views"
                ua_h = f"t27-visitor-h-{world.uid}"
                with patch.object(property_view_service, "_now", lambda: clock["now"]):
                    token_h = property_view_service.new_visitor_token(cfg, t0)
                    record_h = property_view_service.view_dedup_key(second.id, token_h)
                    # Last seconds of the session: eight concurrent first views count once, and
                    # the record lives exactly until the session's end.
                    clock["now"] = t0 + 86_390
                    async with _visitor(app, ua=ua_h, view_cookie=token_h) as (client, headers):
                        async with asyncio.timeout(5):
                            last = await asyncio.gather(
                                *(client.post(view_url, headers=headers) for _ in range(8))
                            )
                        assert all(r.status_code == 204 for r in last)
                        assert all(r.cookies.get(view_name) is None for r in last)
                        assert 1 <= await redis.ttl(record_h) <= 10
                    assert increments == [second.id]
                    # At the boundary the identity has ended: eight concurrent requests still
                    # carrying it adopt one new session (whatever the arrival order) and count once.
                    clock["now"] = t0 + 86_400
                    assert not property_view_service.is_valid_visitor_token(cfg, token_h)
                    async with _visitor(app, ua=ua_h, view_cookie=token_h) as (client, headers):
                        async with asyncio.timeout(10):
                            edge = await asyncio.gather(
                                *(client.post(view_url, headers=headers) for _ in range(8))
                            )
                    assert all(r.status_code == 204 for r in edge)
                    renewed = {r.cookies.get(view_name) for r in edge}
                    assert len(renewed) == 1 and token_h not in renewed, renewed
                    token_h2 = renewed.pop()
                    assert token_h2 is not None
                    assert property_view_service.visitor_session_remaining(cfg, token_h2) == 86_400
                    assert increments == [second.id, second.id]
                    # The ended identity can never claim again, even while its old record is
                    # still in Redis; the new session's repeats are duplicates.
                    assert (await property_view_service.claim_view(cfg, second.id, token_h))[
                        0
                    ] is None
                    clock["now"] = t0 + 86_401
                    async with _visitor(app, ua=ua_h, view_cookie=token_h2) as (client, headers):
                        await _post_view(client, headers, second.slug)
                        await _post_view(client, headers, second.slug)
                    assert increments == [second.id, second.id]

                # 7. Redis outage: deduplication cannot be established, so nothing is counted.
                class _DownRedis:
                    async def eval(self, *_a: Any) -> Any:
                        raise ConnectionError("redis down")

                    async def delete(self, *_a: Any) -> Any:
                        raise ConnectionError("redis down")

                increments.clear()
                outage_before = await count(second)
                ua_f = f"t27-visitor-f-{world.uid}"
                set_redis_client_override(_DownRedis())
                try:
                    async with _visitor(app, ua=ua_f) as (client, headers):
                        res = await client.post(
                            f"/api/v1/properties/{second.slug}/views", headers=headers
                        )
                        # No identity could be established: nothing counted, no cookie issued.
                        assert res.status_code == 204 and _issued_cookie(res) is None
                finally:
                    set_redis_client_override(None)
                assert increments == []
                assert await count(second) == outage_before
                # Redis recovers: the same browser's next visit establishes an identity and
                # counts once; its repeats are duplicates.
                async with _visitor(app, ua=ua_f) as (client, headers):
                    for _ in range(3):
                        await _post_view(client, headers, second.slug)
                    assert property_view_service.is_valid_visitor_token(
                        cfg, client.cookies.get(property_view_service.PROPERTY_VIEW_COOKIE_NAME)
                    )
                assert increments == [second.id]
                assert await count(second) == outage_before + 1

                # 7b. Cookie integrity (C3). A genuine first-contact cookie counts once. Altered
                # issue times, identities and tags of that cookie are never accepted as another
                # session: no claim is made for them, and the response restores the genuine
                # identity through the shared adoption, so none of them counts again.
                increments.clear()
                c3_before = await count(approx)
                ua_c3 = f"t27-visitor-c3-{world.uid}"
                async with _visitor(app, ua=ua_c3) as (client, headers):
                    await _post_view(client, headers, approx.slug)
                    genuine = client.cookies.get(property_view_service.PROPERTY_VIEW_COOKIE_NAME)
                assert genuine is not None
                _, issued, identity, tag = genuine.split(".")
                other_char = {True: "C", False: "B"}
                altered = [
                    f"v3.{int(issued) - 1:010d}.{identity}.{tag}",
                    f"v3.{int(issued) - 7_200:010d}.{identity}.{tag}",
                    f"v3.{int(issued) + 30:010d}.{identity}.{tag}",
                    f"v3.{issued}.{identity[:-1]}{other_char[identity[-1] == 'B']}.{tag}",
                    f"v3.{issued}.{identity}.{tag[:-1]}{other_char[tag[-1] == 'B']}",
                    f"v2.{issued}.{identity}",
                    "malformed",
                ]
                for value in altered:
                    async with _visitor(app, ua=ua_c3, view_cookie=value) as (client, headers):
                        res = await client.post(
                            f"/api/v1/properties/{approx.slug}/views", headers=headers
                        )
                        assert _issued_cookie(res) == genuine, value
                    assert not await redis.exists(
                        property_view_service.view_dedup_key(approx.id, value)
                    ), value
                assert increments == [approx.id]
                assert await count(approx) == c3_before + 1

            # 8. Database failure releases the claim; the next attempt (retry) counts once.
            fail_once = {"left": 1}

            async def flaky_increment(session: AsyncSession, pid: UUID, **kw: Any) -> Any:
                if fail_once["left"]:
                    fail_once["left"] -= 1
                    raise RuntimeError("simulated database failure")
                return await real_increment(session, pid, **kw)

            token_g = property_view_service.new_visitor_token(cfg)
            retry_before = await count(second)
            with patch.object(property_repo, "increment_public_view_count", flaky_increment):
                async with _visitor(app, ua="t27-visitor-g", view_cookie=token_g) as (
                    client,
                    headers,
                ):
                    await _post_view(client, headers, second.slug)
                    assert await count(second) == retry_before
                    assert not await redis.exists(
                        property_view_service.view_dedup_key(second.id, token_g)
                    )
                    await _post_view(client, headers, second.slug)
                    await _post_view(client, headers, second.slug)
            assert await count(second) == retry_before + 1

            # Counting never changed freshness, moderation or availability state.
            final_approx = await _snapshot(factory, approx.id)
            final_second = await _snapshot(factory, second.id)
            for base, final in ((base_approx, final_approx), (base_second, final_second)):
                assert {k: v for k, v in final.items() if k != "view_count"} == {
                    k: v for k, v in base.items() if k != "view_count"
                }
            assert final_approx["view_count"] == base_approx["view_count"] + 5
            assert final_second["view_count"] == base_second["view_count"] + 7
    finally:
        try:
            if world is not None:
                for prop in world.props.values():
                    keys = await redis.keys(f"pv:*:{prop.id}:*")
                    if keys:
                        await redis.delete(*keys)
            created = set(await redis.keys("pv:v2:first:*")) - adoption_before
            if created:
                await redis.delete(*created)
        finally:
            await redis.aclose()
            await close_redis_client()


def _issued_cookie(res: httpx.Response) -> str | None:
    assert res.status_code == 204, res.text
    return res.cookies.get(property_view_service.PROPERTY_VIEW_COOKIE_NAME)


async def test_t27_04_first_contact_identity_and_commit_outcome() -> None:
    """C1: concurrent first contacts share one identity; C2: ambiguous commits keep claims."""
    db_url, db_name = _postgres_env_or_fail()
    redis_url = _redis_env_or_fail()
    redis = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=2)
    await asyncio.wait_for(redis.ping(), timeout=2)
    adoption_before = set(await redis.keys("pv:v2:first:*"))
    world: _World | None = None
    try:
        async with _engine(db_url, db_name) as factory:
            world, _refs = await _seed_world(factory)
            cfg = _settings(db_url, redis_url)
            app = _make_app(cfg)
            approx, second = world.props["approx"], world.props["second"]
            base = {p.id: await _snapshot(factory, p.id) for p in (approx, second)}

            async def count(prop: Property) -> int:
                return int((await _snapshot(factory, prop.id))["view_count"])

            async def follow_up(ua: str, cookie: str, *props: Property) -> None:
                # The browser's next request, carrying whichever cookie it stored last.
                async with _visitor(app, ua=ua, view_cookie=cookie) as (client, headers):
                    for prop in props:
                        await _post_view(client, headers, prop.slug)

            # --- C1a: two concurrent first-contact requests (no cookie yet), one listing.
            ua = f"t27-c1-pair-{world.uid}"
            async with (
                _visitor(app, ua=ua) as (tab1, h1),
                _visitor(app, ua=ua) as (tab2, h2),
                asyncio.timeout(20),
            ):
                r1, r2 = await asyncio.gather(
                    tab1.post(f"/api/v1/properties/{approx.slug}/views", headers=h1),
                    tab2.post(f"/api/v1/properties/{approx.slug}/views", headers=h2),
                )
            pair = [_issued_cookie(r1), _issued_cookie(r2)]
            assert all(property_view_service.is_valid_visitor_token(cfg, c) for c in pair)
            assert await count(approx) == base[approx.id]["view_count"] + 1
            # Either response may arrive last and be the cookie the browser keeps: test both.
            for final in (pair[0], pair[1]):
                assert final is not None
                await follow_up(ua, final, approx)
            assert await count(approx) == base[approx.id]["view_count"] + 1, (
                "a concurrent first-contact response left an unclaimed visitor identity"
            )

            # --- C1b: several tabs opened at once across two listings, before any cookie.
            ua_multi = f"t27-c1-tabs-{world.uid}"
            async with asyncio.timeout(20):

                async def first_tab(prop: Property) -> str | None:
                    async with _visitor(app, ua=ua_multi) as (client, headers):
                        res = await client.post(
                            f"/api/v1/properties/{prop.slug}/views", headers=headers
                        )
                        return _issued_cookie(res)

                tabs = await asyncio.gather(
                    *(first_tab(p) for p in (approx, second, approx, second, approx))
                )
            assert all(property_view_service.is_valid_visitor_token(cfg, c) for c in tabs)
            assert await count(approx) == base[approx.id]["view_count"] + 2
            assert await count(second) == base[second.id]["view_count"] + 1
            for final in dict.fromkeys(tabs):  # every possible final cookie, in order
                assert final is not None
                await follow_up(ua_multi, final, approx, second)
            assert await count(approx) == base[approx.id]["view_count"] + 2
            assert await count(second) == base[second.id]["view_count"] + 1

            # --- C1c: the first adoption fails while every later Redis operation succeeds.
            class _FirstAdoptionFails:
                def __init__(self, inner: Any, failures: int = 1) -> None:
                    self.inner = inner
                    self.failures = failures
                    self.adoptions = 0

                async def eval(self, script: str, *args: Any) -> Any:
                    if script == property_view_service._ADOPT_VISITOR_LUA:
                        self.adoptions += 1
                        if self.failures:
                            self.failures -= 1
                            raise ConnectionError("first adoption lost")
                    return await self.inner.eval(script, *args)

                def __getattr__(self, name: str) -> Any:
                    return getattr(self.inner, name)

            real_increment_c1 = property_repo.increment_public_view_count
            c1_calls: list[UUID] = []

            async def counted_increment(session: AsyncSession, pid: UUID, **kw: Any) -> Any:
                c1_calls.append(pid)
                return await real_increment_c1(session, pid, **kw)

            async def flaky_first_contact(ua: str, props: list[Property]) -> list[str | None]:
                inner = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=2)
                flaky = _FirstAdoptionFails(inner)
                set_redis_client_override(flaky)
                try:
                    async with asyncio.timeout(20):

                        async def tab(prop: Property) -> str | None:
                            async with _visitor(app, ua=ua) as (client, headers):
                                res = await client.post(
                                    f"/api/v1/properties/{prop.slug}/views", headers=headers
                                )
                                return _issued_cookie(res)

                        cookies = await asyncio.gather(*(tab(p) for p in props))
                finally:
                    set_redis_client_override(None)
                    await inner.aclose()
                # The injected failure was reached exactly once, on an adoption.
                assert flaky.failures == 0 and flaky.adoptions == len(props), flaky.adoptions
                return cookies

            with patch.object(property_repo, "increment_public_view_count", counted_increment):
                # Two concurrent first contacts, one listing.
                ua_c1 = f"t27-c1-flaky-pair-{world.uid}"
                before_pair = await count(approx)
                pair_cookies = await flaky_first_contact(ua_c1, [approx, approx])
                # The failed request set no cookie; the other set the shared identity.
                assert sorted(c is None for c in pair_cookies) == [False, True], pair_cookies
                adopted_c1 = next(c for c in pair_cookies if c is not None)
                assert property_view_service.is_valid_visitor_token(cfg, adopted_c1)
                assert c1_calls == [approx.id]
                assert await count(approx) == before_pair + 1
                # Either response may arrive last. The failed one carries no Set-Cookie, so in
                # both orders the browser's final cookie is the adopted identity; the immediate
                # next request with it is a duplicate.
                for order in (pair_cookies, pair_cookies[::-1]):
                    stored: str | None = None
                    for cookie in order:
                        stored = cookie if cookie is not None else stored
                    assert stored == adopted_c1
                    await follow_up(ua_c1, stored, approx)
                assert c1_calls == [approx.id]
                assert await count(approx) == before_pair + 1

                # Several tabs across two listings, with the first adoption failing.
                c1_calls.clear()
                ua_tabs = f"t27-c1-flaky-tabs-{world.uid}"
                before_tabs = {p.id: await count(p) for p in (approx, second)}
                tab_props = [approx, second, approx, second, approx]
                tab_cookies = await flaky_first_contact(ua_tabs, tab_props)
                assert sum(c is None for c in tab_cookies) == 1
                issued_tabs = {c for c in tab_cookies if c is not None}
                assert len(issued_tabs) == 1
                final_tabs = issued_tabs.pop()
                assert sorted(c1_calls) == sorted([approx.id, second.id])
                await follow_up(ua_tabs, final_tabs, approx, second, approx)
                assert sorted(c1_calls) == sorted([approx.id, second.id])
                assert await count(approx) == before_tabs[approx.id] + 1
                assert await count(second) == before_tabs[second.id] + 1

                # Every first-contact adoption fails: nothing counted, no cookie; once Redis
                # works again the browser's next request establishes one identity and counts once.
                c1_calls.clear()
                ua_all = f"t27-c1-all-fail-{world.uid}"
                inner_all = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=2)
                set_redis_client_override(_FirstAdoptionFails(inner_all, failures=3))
                try:
                    async with asyncio.timeout(20):

                        async def failing_tab() -> str | None:
                            async with _visitor(app, ua=ua_all) as (client, headers):
                                res = await client.post(
                                    f"/api/v1/properties/{second.slug}/views", headers=headers
                                )
                                return _issued_cookie(res)

                        all_failed = await asyncio.gather(*(failing_tab() for _ in range(3)))
                finally:
                    set_redis_client_override(None)
                    await inner_all.aclose()
                assert all_failed == [None, None, None]
                assert c1_calls == []
                async with _visitor(app, ua=ua_all) as (client, headers):
                    await _post_view(client, headers, second.slug)
                    await _post_view(client, headers, second.slug)
                assert c1_calls == [second.id]
            # C1a +1, C1b +1, C1c pair +1 and tabs +1; C1b +1, C1c tabs +1 and recovery +1.
            assert await count(approx) == base[approx.id]["view_count"] + 4
            assert await count(second) == base[second.id]["view_count"] + 3

            # --- C2: persisted increment whose commit acknowledgement is lost.
            # `async with session.begin()` commits through the synchronous
            # SessionTransaction.__exit__, never AsyncSessionTransaction.commit, so the lost
            # acknowledgement is injected there: the COMMIT is durable, then the call fails.
            from sqlalchemy.orm.session import SessionTransaction

            real_commit = SessionTransaction.commit
            real_increment = property_repo.increment_public_view_count
            armed = {"increment": False, "lose_ack": 0, "fired": 0}
            calls: list[UUID] = []

            async def tracked_increment(session: AsyncSession, pid: UUID, **kw: Any) -> Any:
                calls.append(pid)
                value = await real_increment(session, pid, **kw)
                armed["increment"] = True
                return value

            def lossy_commit(self: SessionTransaction, *args: Any, **kw: Any) -> Any:
                result = real_commit(self, *args, **kw)
                if armed["increment"]:
                    armed["increment"] = False
                    if armed["lose_ack"]:
                        armed["lose_ack"] -= 1
                        armed["fired"] += 1
                        raise ConnectionResetError("simulated lost COMMIT acknowledgement")
                return result

            lost_before = await count(second)
            token_lost = property_view_service.new_visitor_token(cfg)
            with (
                patch.object(property_repo, "increment_public_view_count", tracked_increment),
                patch.object(SessionTransaction, "commit", lossy_commit),
            ):
                armed["lose_ack"] = 1
                ua_lost = f"t27-c2-lost-{world.uid}"
                async with _visitor(app, ua=ua_lost, view_cookie=token_lost) as (client, headers):
                    await _post_view(client, headers, second.slug)
                    # The increment persisted although the request saw a failure.
                    assert await count(second) == lost_before + 1
                    # Retries (sequential and concurrent) must not count it again.
                    await _post_view(client, headers, second.slug)
                    async with asyncio.timeout(20):
                        await asyncio.gather(
                            *(_post_view(client, headers, second.slug) for _ in range(4))
                        )
            # The injected failure was actually reached, once, after a durable COMMIT.
            assert armed["fired"] == 1 and armed["lose_ack"] == 0, armed
            assert calls == [second.id], calls
            assert await count(second) == lost_before + 1, "ambiguous commit was counted twice"

            # --- C2: confirmed pre-write failure and confirmed rollback both release the claim.
            async def raise_before(session: AsyncSession, pid: UUID, **kw: Any) -> Any:
                raise RuntimeError("simulated failure before the UPDATE")

            async def raise_after_update(session: AsyncSession, pid: UUID, **kw: Any) -> Any:
                await real_increment(session, pid, **kw)  # executed, then rolled back
                raise RuntimeError("simulated failure after the UPDATE, before COMMIT")

            for label, failing in (("before", raise_before), ("rollback", raise_after_update)):
                failed_before = await count(second)
                token_f = property_view_service.new_visitor_token(cfg)
                ua_f = f"t27-c2-{label}-{world.uid}"
                with patch.object(property_repo, "increment_public_view_count", failing):
                    async with _visitor(app, ua=ua_f, view_cookie=token_f) as (client, headers):
                        await _post_view(client, headers, second.slug)
                assert await count(second) == failed_before, label  # nothing persisted
                assert not await redis.exists(
                    property_view_service.view_dedup_key(second.id, token_f)
                ), label
                async with _visitor(app, ua=ua_f, view_cookie=token_f) as (client, headers):
                    await _post_view(client, headers, second.slug)  # the retry counts once
                    await _post_view(client, headers, second.slug)
                assert await count(second) == failed_before + 1, label

            # --- C2: a concurrent retry while the first write is still in flight is a duplicate.
            gate = asyncio.Event()
            entered = asyncio.Event()
            slow_calls: list[UUID] = []

            async def slow_increment(session: AsyncSession, pid: UUID, **kw: Any) -> Any:
                slow_calls.append(pid)
                entered.set()
                await gate.wait()
                return await real_increment(session, pid, **kw)

            slow_before = await count(second)
            token_s = property_view_service.new_visitor_token(cfg)
            with patch.object(property_repo, "increment_public_view_count", slow_increment):
                async with _visitor(app, ua=f"t27-c2-slow-{world.uid}", view_cookie=token_s) as (
                    client,
                    headers,
                ):
                    async with asyncio.timeout(20):
                        first_view = asyncio.create_task(_post_view(client, headers, second.slug))
                        await entered.wait()
                        await asyncio.gather(
                            *(_post_view(client, headers, second.slug) for _ in range(3))
                        )
                        gate.set()
                        await first_view
            assert slow_calls == [second.id]
            assert await count(second) == slow_before + 1

            # --- C2: Redis fails while releasing a claim after a pre-write failure. The claim
            # stays until it expires: the view is missed rather than possibly double counted.
            class _FailingCleanup:
                def __init__(self, inner: Any) -> None:
                    self.inner = inner

                async def eval(self, script: str, *args: Any) -> Any:
                    if "'DEL'" in script:
                        raise ConnectionError("redis down during cleanup")
                    return await self.inner.eval(script, *args)

                async def delete(self, *_a: Any) -> Any:
                    raise ConnectionError("redis down during cleanup")

                def __getattr__(self, name: str) -> Any:
                    return getattr(self.inner, name)

            cleanup_before = await count(second)
            token_r = property_view_service.new_visitor_token(cfg)
            ua_r = f"t27-c2-cleanup-{world.uid}"
            cleanup_client = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=2)
            set_redis_client_override(_FailingCleanup(cleanup_client))
            try:
                with patch.object(property_repo, "increment_public_view_count", raise_before):
                    async with _visitor(app, ua=ua_r, view_cookie=token_r) as (client, headers):
                        await _post_view(client, headers, second.slug)
            finally:
                set_redis_client_override(None)
                await cleanup_client.aclose()
            record_r = property_view_service.view_dedup_key(second.id, token_r)
            assert await redis.exists(record_r)  # the claim survived the failed cleanup
            assert await redis.ttl(record_r) > 0  # and is still bounded
            async with _visitor(app, ua=ua_r, view_cookie=token_r) as (client, headers):
                await _post_view(client, headers, second.slug)
            assert await count(second) == cleanup_before  # missed, never duplicated

            # Counting never changed freshness, moderation or availability state.
            for prop in (approx, second):
                final_state = await _snapshot(factory, prop.id)
                assert {k: v for k, v in final_state.items() if k != "view_count"} == {
                    k: v for k, v in base[prop.id].items() if k != "view_count"
                }
    finally:
        try:
            if world is not None:
                for prop in world.props.values():
                    keys = await redis.keys(f"pv:*:{prop.id}:*")
                    if keys:
                        await redis.delete(*keys)
            created = set(await redis.keys("pv:v2:first:*")) - adoption_before
            if created:
                await redis.delete(*created)
        finally:
            await redis.aclose()
            await close_redis_client()


# --- T-27M native transport --------------------------------------------------------------------

_NATIVE_HEADERS = {"X-Client-Type": "native", "Content-Type": "application/json"}


def _nonce() -> str:
    return str(uuid4())  # canonical lowercase UUIDv4, the app's nonce format


@asynccontextmanager
async def _native(app: Any) -> AsyncIterator[httpx.AsyncClient]:
    """An app-like client: HTTPS, no Origin, and no cookie jar (every cookie is discarded)."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="https://localhost"
    ) as client:
        yield client


async def _native_post(
    client: httpx.AsyncClient,
    slug: str,
    *,
    nonce: str | None = None,
    visitor: str | None = None,
    bearer: str | None = None,
) -> httpx.Response:
    headers: dict[str, str] = dict(_NATIVE_HEADERS)
    if nonce is not None:
        headers[property_view_service.NATIVE_NONCE_HEADER] = nonce
    if visitor is not None:
        headers[property_view_service.NATIVE_VISITOR_HEADER] = visitor
    if bearer is not None:
        headers["Authorization"] = f"Bearer {bearer}"
    client.cookies.clear()
    res = await client.post(f"/api/v1/properties/{slug}/views", headers=headers, content=b"{}")
    assert res.status_code == 204, res.text
    assert res.content == b""
    assert res.headers["cache-control"] == "private, no-store"
    assert "set-cookie" not in res.headers  # a native client never receives the Web cookie
    client.cookies.clear()
    return res


def _issued_header(res: httpx.Response) -> str | None:
    value: str | None = res.headers.get(property_view_service.NATIVE_VISITOR_HEADER)
    return value


async def test_t27_05_native_visitor_transport_dedup_and_isolation() -> None:
    """T-27M: native guests and Bearer users count once per listing per native visitor session."""
    db_url, db_name = _postgres_env_or_fail()
    redis_url = _redis_env_or_fail()
    redis = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=2)
    await asyncio.wait_for(redis.ping(), timeout=2)
    adoption_before = set(await redis.keys("pv:v2:first:*"))
    world: _World | None = None
    try:
        async with _engine(db_url, db_name) as factory:
            world, refs = await _seed_world(factory)
            cfg = _settings(db_url, redis_url)
            app = _make_app(cfg)
            approx, second, exact = (world.props[k] for k in ("approx", "second", "exact"))
            base = {p.id: await _snapshot(factory, p.id) for p in (approx, second, exact)}

            async def count(prop: Property) -> int:
                return int((await _snapshot(factory, prop.id))["view_count"])

            async def delta(prop: Property) -> int:
                return await count(prop) - int(base[prop.id]["view_count"])

            async with _native(app) as client:
                # First contact issues the identity in a header; repeats with it never recount.
                n1 = _nonce()
                first = await _native_post(client, approx.slug, nonce=n1)
                t1 = _issued_header(first)
                assert t1 is not None and property_view_service.is_valid_visitor_token(cfg, t1)
                assert await delta(approx) == 1
                repeat = await _native_post(client, approx.slug, nonce=n1, visitor=t1)
                assert _issued_header(repeat) is None
                # A lost first response: the app resends with the same nonce and no identity.
                lost = await _native_post(client, approx.slug, nonce=n1)
                assert _issued_header(lost) == t1
                assert await delta(approx) == 1
                # The same native session counts another listing once.
                await _native_post(client, second.slug, nonce=n1, visitor=t1)
                await _native_post(client, second.slug, nonce=n1, visitor=t1)
                assert await delta(second) == 1
                # Only digests reach Redis keys; neither the nonce nor the identity appears.
                keys = await redis.keys("pv:v2:*")
                assert not any(n1 in k or t1 in k for k in keys)
                first_key = property_view_service.first_contact_key(f"native-nonce:v1|{n1}")
                assert await redis.get(first_key) == t1
                assert 0 < await redis.ttl(first_key) <= 60

                # Concurrent first loads from one app process (same nonce) share one identity.
                n2 = _nonce()
                async with asyncio.timeout(20):
                    burst = await asyncio.gather(
                        *(
                            _native_post(client, (approx if i % 2 else second).slug, nonce=n2)
                            for i in range(8)
                        )
                    )
                shared = {_issued_header(r) for r in burst}
                assert len(shared) == 1 and None not in shared and t1 not in shared
                assert await delta(approx) == 2 and await delta(second) == 2

                # Another device (another nonce) is another visitor: never merged.
                n3 = _nonce()
                other = _issued_header(await _native_post(client, approx.slug, nonce=n3))
                assert other not in {t1, *shared}
                assert await delta(approx) == 3

                # Listing existence is never disclosed: hidden and unknown slugs get the same
                # empty 204 and the same header behaviour, and nothing is written.
                hidden_base = {
                    k: await _snapshot(factory, world.props[k].id)
                    for k in ("pending", "suspended", "susp-owner")
                }
                for key in hidden_base:
                    res = await _native_post(client, world.props[key].slug, nonce=_nonce())
                    assert _issued_header(res) is not None
                    assert await _snapshot(factory, world.props[key].id) == hidden_base[key]
                unknown = await _native_post(client, f"t27-missing-{world.uid}", nonce=_nonce())
                assert _issued_header(unknown) is not None

            # Signed-in native users use their Bearer session: Owners are excluded on their own
            # listing; tenants count once per native visitor session.
            owner_token = await _seed_session(factory, refs["owner"])
            tenant_token = await _seed_session(factory, refs["tenant"])
            async with _native(app) as client:
                n4 = _nonce()
                own = await _native_post(client, exact.slug, nonce=n4, bearer=owner_token)
                t4 = _issued_header(own)
                assert t4 is not None
                await _native_post(client, exact.slug, nonce=n4, visitor=t4, bearer=owner_token)
                assert await delta(exact) == 0
                n5 = _nonce()
                ten = await _native_post(client, exact.slug, nonce=n5, bearer=tenant_token)
                t5 = _issued_header(ten)
                await _native_post(client, exact.slug, nonce=n5, visitor=t5, bearer=tenant_token)
                assert await delta(exact) == 1
                # A rejected Bearer is never downgraded to the guest exemption.
                bad = await client.post(
                    f"/api/v1/properties/{exact.slug}/views",
                    headers={
                        **_NATIVE_HEADERS,
                        "Authorization": "Bearer t27-not-a-session",
                        property_view_service.NATIVE_NONCE_HEADER: _nonce(),
                    },
                    content=b"{}",
                )
                assert bad.status_code == 401
                assert property_view_service.NATIVE_VISITOR_HEADER not in bad.headers
                assert await delta(exact) == 1
                # Mixed credentials and browser signals are refused before any counting.
                mixed = await client.post(
                    f"/api/v1/properties/{exact.slug}/views",
                    headers={**_NATIVE_HEADERS, "Origin": _ORIGIN},
                    content=b"{}",
                )
                assert mixed.status_code == 403
                client.cookies.set("dormiostay_session", tenant_token)
                both = await client.post(
                    f"/api/v1/properties/{exact.slug}/views",
                    headers={**_NATIVE_HEADERS, "Authorization": f"Bearer {tenant_token}"},
                    content=b"{}",
                )
                client.cookies.clear()
                assert both.status_code == 400
                assert await delta(exact) == 1

            # Web and native identities never cross: a Web visitor presenting a native header
            # gets its own cookie identity, and the native value is not adopted.
            async with _visitor(app, ua=f"t27m-web-{world.uid}") as (web, headers):
                res = await web.post(
                    f"/api/v1/properties/{second.slug}/views",
                    headers={
                        **headers,
                        property_view_service.NATIVE_VISITOR_HEADER: t1,
                        property_view_service.NATIVE_NONCE_HEADER: n1,
                    },
                )
            assert res.status_code == 204
            assert property_view_service.NATIVE_VISITOR_HEADER not in res.headers
            web_cookie = res.cookies.get(property_view_service.PROPERTY_VIEW_COOKIE_NAME)
            assert web_cookie is not None and web_cookie not in {t1, *shared}
            assert await delta(second) == 3  # a separate (Web) visitor session

            # Native counting never changed freshness, moderation or availability state.
            for prop in (approx, second, exact):
                final_state = await _snapshot(factory, prop.id)
                assert {k: v for k, v in final_state.items() if k != "view_count"} == {
                    k: v for k, v in base[prop.id].items() if k != "view_count"
                }
            assert await delta(approx) == 3 and await delta(second) == 3
            assert await delta(exact) == 1
    finally:
        try:
            if world is not None:
                for prop in world.props.values():
                    keys = await redis.keys(f"pv:*:{prop.id}:*")
                    if keys:
                        await redis.delete(*keys)
            created = set(await redis.keys("pv:v2:first:*")) - adoption_before
            if created:
                await redis.delete(*created)
        finally:
            await redis.aclose()
            await close_redis_client()


async def test_t27_06_native_failures_expiry_and_commit_outcome() -> None:
    """T-27M: failed adoption, outage, expiry and ambiguous commits never duplicate a count."""
    db_url, db_name = _postgres_env_or_fail()
    redis_url = _redis_env_or_fail()
    redis = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=2)
    await asyncio.wait_for(redis.ping(), timeout=2)
    adoption_before = set(await redis.keys("pv:v2:first:*"))
    world: _World | None = None
    try:
        async with _engine(db_url, db_name) as factory:
            world, _refs = await _seed_world(factory)
            cfg = _settings(db_url, redis_url)
            app = _make_app(cfg)
            approx, second = world.props["approx"], world.props["second"]
            base = {p.id: await _snapshot(factory, p.id) for p in (approx, second)}

            async def count(prop: Property) -> int:
                return int((await _snapshot(factory, prop.id))["view_count"])

            # --- The first adoption fails while later Redis operations succeed: the failed
            # request gets no identity and counts nothing; the others share one identity.
            class _FirstAdoptionFails:
                def __init__(self, inner: Any) -> None:
                    self.inner = inner
                    self.failures = 1
                    self.fired = 0

                async def eval(self, script: str, *args: Any) -> Any:
                    if script == property_view_service._ADOPT_VISITOR_LUA and self.failures:
                        self.failures -= 1
                        self.fired += 1
                        raise ConnectionError("first adoption lost")
                    return await self.inner.eval(script, *args)

                def __getattr__(self, name: str) -> Any:
                    return getattr(self.inner, name)

            inner = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=2)
            flaky = _FirstAdoptionFails(inner)
            before = await count(approx)
            set_redis_client_override(flaky)
            try:
                async with _native(app) as client, asyncio.timeout(20):
                    n_flaky = _nonce()
                    results = await asyncio.gather(
                        *(_native_post(client, approx.slug, nonce=n_flaky) for _ in range(5))
                    )
            finally:
                set_redis_client_override(None)
                await inner.aclose()
            issued = [_issued_header(r) for r in results]
            assert flaky.fired == 1 and issued.count(None) == 1
            assert len({i for i in issued if i is not None}) == 1
            assert await count(approx) == before + 1

            # --- Redis outage: nothing is counted and no identity is issued; after recovery the
            # app's next visit (same pending nonce) counts once, and its repeat does not.
            down = _settings(db_url, "redis://127.0.0.1:6398/15")
            object.__setattr__(down, "rate_limit_connect_timeout_seconds", 0.5)
            down_app = _make_app(down)
            before = await count(second)
            n_out = _nonce()
            async with _native(down_app) as client:
                assert _issued_header(await _native_post(client, second.slug, nonce=n_out)) is None
            assert await count(second) == before
            await close_redis_client()
            async with _native(app) as client:
                recovered = _issued_header(await _native_post(client, second.slug, nonce=n_out))
                assert recovered is not None
                await _native_post(client, second.slug, nonce=n_out, visitor=recovered)
            assert await count(second) == before + 1

            # --- Expiry: a native identity issued just under 24 hours ago still dedups (its
            # record lives only for the remaining seconds); an expired one is replaced through
            # the nonce adoption, counts once in its new session, and can never claim again.
            near_end = property_view_service.new_visitor_token(
                cfg, now=property_view_service._now() - 86_400 + 8
            )
            before = await count(approx)
            async with _native(app) as client:
                await _native_post(client, approx.slug, nonce=_nonce(), visitor=near_end)
                await _native_post(client, approx.slug, nonce=_nonce(), visitor=near_end)
            assert await count(approx) == before + 1
            record = property_view_service.view_dedup_key(approx.id, near_end)
            assert 0 < await redis.ttl(record) <= 8
            expired = property_view_service.new_visitor_token(
                cfg, now=property_view_service._now() - 86_400 - 1
            )
            n_exp = _nonce()
            async with _native(app) as client, asyncio.timeout(20):
                boundary = await asyncio.gather(
                    *(
                        _native_post(client, approx.slug, nonce=n_exp, visitor=expired)
                        for _ in range(6)
                    )
                )
            renewed = {_issued_header(r) for r in boundary}
            assert len(renewed) == 1 and None not in renewed and expired not in renewed
            assert await count(approx) == before + 2
            assert not await redis.exists(property_view_service.view_dedup_key(approx.id, expired))

            # --- Ambiguous commit: the increment is durable but its acknowledgement is lost.
            # Sequential and concurrent native retries with the same identity never recount.
            from sqlalchemy.orm.session import SessionTransaction

            real_commit = SessionTransaction.commit
            real_increment = property_repo.increment_public_view_count
            armed = {"increment": False, "lose_ack": 1, "fired": 0}
            calls: list[UUID] = []

            async def tracked_increment(session: AsyncSession, pid: UUID, **kw: Any) -> Any:
                calls.append(pid)
                value = await real_increment(session, pid, **kw)
                armed["increment"] = True
                return value

            def lossy_commit(self: SessionTransaction, *args: Any, **kw: Any) -> Any:
                result = real_commit(self, *args, **kw)
                if armed["increment"]:
                    armed["increment"] = False
                    if armed["lose_ack"]:
                        armed["lose_ack"] -= 1
                        armed["fired"] += 1
                        raise ConnectionResetError("simulated lost COMMIT acknowledgement")
                return result

            before = await count(second)
            n_lost = _nonce()
            with (
                patch.object(property_repo, "increment_public_view_count", tracked_increment),
                patch.object(SessionTransaction, "commit", lossy_commit),
            ):
                async with _native(app) as client:
                    lost_id = _issued_header(await _native_post(client, second.slug, nonce=n_lost))
                    assert lost_id is not None
                    assert await count(second) == before + 1
                    await _native_post(client, second.slug, nonce=n_lost, visitor=lost_id)
                    # The app also may not know its identity (response lost): same nonce.
                    await _native_post(client, second.slug, nonce=n_lost)
                    async with asyncio.timeout(20):
                        await asyncio.gather(
                            *(
                                _native_post(client, second.slug, nonce=n_lost, visitor=lost_id)
                                for _ in range(4)
                            )
                        )
            assert armed["fired"] == 1 and calls == [second.id], (armed, calls)
            assert await count(second) == before + 1, "ambiguous native commit counted twice"

            # --- A confirmed pre-write failure releases the claim; the next visit counts once.
            async def raise_before(session: AsyncSession, pid: UUID, **kw: Any) -> Any:
                raise ConnectionResetError("simulated failure before the UPDATE")

            before = await count(approx)
            n_pre = _nonce()
            async with _native(app) as client:
                with patch.object(property_repo, "increment_public_view_count", raise_before):
                    pre_id = _issued_header(await _native_post(client, approx.slug, nonce=n_pre))
                assert await count(approx) == before
                await _native_post(client, approx.slug, nonce=n_pre, visitor=pre_id)
                await _native_post(client, approx.slug, nonce=n_pre, visitor=pre_id)
            assert await count(approx) == before + 1

            for prop in (approx, second):
                final_state = await _snapshot(factory, prop.id)
                assert {k: v for k, v in final_state.items() if k != "view_count"} == {
                    k: v for k, v in base[prop.id].items() if k != "view_count"
                }
    finally:
        try:
            if world is not None:
                for prop in world.props.values():
                    keys = await redis.keys(f"pv:*:{prop.id}:*")
                    if keys:
                        await redis.delete(*keys)
            created = set(await redis.keys("pv:v2:first:*")) - adoption_before
            if created:
                await redis.delete(*created)
        finally:
            await redis.aclose()
            await close_redis_client()


@pytest.fixture
def stub_pre_reviews(monkeypatch: pytest.MonkeyPatch) -> None:
    from unittest.mock import AsyncMock

    from app.db.repositories import property_repo

    monkeypatch.setattr(property_repo, "get_detail_rating", AsyncMock(return_value=(None, 0)))
