"""T-45 cross-feature security suite against real PostgreSQL at migration 0017.

Requests run through the HTTP application as `dormiostay_app` under forced RLS. It covers what no
single feature suite does: every table at the final schema, every protected route with a dead
session on both transports, hostile input across features, and three journeys that span features.

Storage, photo and address providers are replaced by in-process transports, so nothing leaves the
machine. The table owner reads rows that the runtime role may not see. It writes only in one
transaction that is always rolled back (`_platform_setting_is_hidden`).
"""

from __future__ import annotations

import hashlib
import json
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Any, Final
from unittest.mock import AsyncMock
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from app.core import cloudinary
from app.core.config import Settings, get_settings
from app.core.policies import PRIVACY_VERSION, TERMS_VERSION
from app.core.r2 import verify_r2_object
from app.core.security import generate_action_token
from app.db.grant_allowlist import read_runtime_privileges, unexpected_privileges
from app.db.migration_inventory import REVISION_CHAIN
from app.db.models import Location, Property, PropertyLocation
from app.db.session import (
    Role,
    create_engine,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.services import (
    auth_service,
    geo_service,
    host_application_service,
)
from tests.integration.test_t32_reports_postgres import (
    Account,
    Harness,
    _code,
    _decision,
    _listing_body,
)
from tests.security.test_t45_route_matrix import _ACCESS
from tests.support import ACCEPTED_POLICIES

pytestmark = pytest.mark.anyio

_T45_TARGETS = {"dormiostay_t03_test_t45": 5433, "dormiostay_t03_test_ci": 5432}
_ORIGIN = "http://localhost:5173"
_PASSWORD = "StrongPass#2026"
_CLOUD = "t45-test"
_PDF = b"%PDF-1.7 synthetic"

_CATALOGUE = ("amenities", "institutions", "locations", "property_categories")
# Every table that holds data about one account, and the column that names the row's owner. Listing
# tables name the listing instead.
_PRIVATE: Final = {
    "users": "id",
    "user_profiles": "user_id",
    "user_sessions": "user_id",
    "email_verification_tokens": "user_id",
    "password_reset_tokens": "user_id",
    "admin_mfa": "user_id",
    "admin_mfa_challenges": "user_id",
    "admin_recovery_codes": "user_id",
    "host_applications": "owner_id",
    "verification_documents": "owner_id",
    "properties": "id",
    "property_locations": "property_id",
    "room_configurations": "property_id",
    "property_images": "property_id",
    "property_amenities": "property_id",
    "listing_daily_views": "property_id",
    "saved_properties": "user_id",
    "visits": "tenant_id",
    "visit_events": "actor_id",
    "notifications": "user_id",
    "reports": "reporter_id",
    "moderation_actions": "admin_id",
    "audit_logs": "actor_id",
    "policy_acceptances": "user_id",
}
_TABLES = {
    *_CATALOGUE,
    *_PRIVATE,
    "email_outbox",
    "platform_settings",
    "property_reviews",
    "home_hero_themes",
}
_DELETABLE = {"property_amenities", "saved_properties"}


def _url(variable: str) -> tuple[str, str]:
    if os.environ.get("T06_POSTGRES_TEST") != "1":
        pytest.skip("Requires T06_POSTGRES_TEST=1 and a disposable PostgreSQL database.")
    raw, name = os.environ.get(variable, "").strip(), os.environ.get("TEST_DATABASE_NAME", "")
    if not raw or not name:
        pytest.fail(f"T06_POSTGRES_TEST=1 requires {variable} and TEST_DATABASE_NAME.")
    if (validate_test_url(raw, name).port or 5432) != _T45_TARGETS.get(name):
        pytest.fail("Disallowed database target for T-45 PostgreSQL integration tests.")
    return raw, name


@dataclass
class _Providers:
    """In-process stand-ins for private storage, the photo service and the address service."""

    documents: dict[str, bytes] = field(default_factory=dict)
    photo: dict[str, Any] = field(default_factory=dict)
    geo_requests: list[httpx.Request] = field(default_factory=list)
    action_tokens: list[str] = field(default_factory=list)

    def storage(self, request: httpx.Request) -> httpx.Response:
        data = self.documents.get(request.url.path)
        if data is None:
            return httpx.Response(404)
        return httpx.Response(
            206,
            headers={"content-range": f"bytes 0-15/{len(data)}", "content-type": "application/pdf"},
            content=data[:16],
        )

    def photos(self, request: httpx.Request) -> httpx.Response:
        public_id = request.url.path.split("/resources/image/upload/", 1)[1]
        body = {
            "public_id": public_id,
            "resource_type": "image",
            "type": "upload",
            "format": "jpg",
            "bytes": 450_000,
            "width": 1200,
            "height": 900,
            "secure_url": f"https://res.cloudinary.com/{_CLOUD}/image/upload/v1/{public_id}.jpg",
            **self.photo,
        }
        return httpx.Response(200, json=body)

    def geo(self, request: httpx.Request) -> httpx.Response:
        self.geo_requests.append(request)
        return httpx.Response(200, json={"type": "FeatureCollection", "features": []})


@dataclass
class _Suite(Harness):
    owner: AsyncEngine
    providers: _Providers

    async def read(self, sql: str, **params: Any) -> list[dict[str, Any]]:
        """Read as the table owner; app.role satisfies the Admin policies if RLS binds it."""
        async with self.owner.connect() as conn:
            await conn.execute(
                text(
                    "SELECT set_config('app.role', 'admin', true), "
                    "set_config('app.user_id', :id, true)"
                ),
                {"id": str(uuid4())},
            )
            return [dict(row) for row in (await conn.execute(text(sql), params)).mappings()]

    async def force(self, sql: str, **params: Any) -> None:
        """Set a state that no route produces on demand, such as an expired session."""
        async with system_transaction(self.factory) as session:
            changed = await session.execute(text(f"{sql} RETURNING 1"), params)
            assert len(changed.all()) >= 1, sql

    async def anonymous(self, path: str, json: Any) -> httpx.Response:
        self.client.cookies.clear()
        token = (await self.client.get("/api/v1/auth/csrf")).json()["token"]
        return await self.client.post(
            f"/api/v1{path}", json=json, headers={"Origin": _ORIGIN, "X-CSRF-Token": token}
        )


@asynccontextmanager
async def _suite(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[_Suite]:
    db_url, db_name = _url("TEST_DATABASE_URL")
    owner_url, _ = _url("DATABASE_URL_DIRECT")
    settings = Settings.model_validate(
        {
            "app_env": "development",
            "database_url": db_url,
            "frontend_origin": _ORIGIN,
            "auth_endpoints_enabled": True,
            "csrf_secret_key": "t45-pg-test-csrf-secret-at-least-32-chars",
            "redis_url": "",
            # T-08 and the Redis suites cover the limits; hundreds of calls share one address here.
            "rate_limit_enabled": False,
            "r2_account_id": "t45account",
            "r2_access_key_id": "synthetic-access",
            "r2_secret_access_key": "synthetic-secret",
            "r2_bucket_private": "t45-private",
            "cloudinary_cloud_name": _CLOUD,
            "cloudinary_api_key": "synthetic-key",
            "cloudinary_api_secret": "synthetic-photo-secret",
            "geoapify_api_key": "synthetic-geo-key",
        }
    )
    providers = _Providers()

    def recorded_token() -> str:
        providers.action_tokens.append(generate_action_token())
        return providers.action_tokens[-1]

    engine, owner = create_engine(settings.database_url), create_async_engine(owner_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    app = create_app(settings)
    app.state.database_engine = engine
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        for target in (engine, owner):
            async with target.connect() as conn:
                await verify_test_connection(conn, db_name)
        async with factory() as session:
            await verify_runtime_role(session)
        async with (
            httpx.AsyncClient(transport=httpx.MockTransport(providers.photos)) as photos,
            httpx.AsyncClient(transport=httpx.MockTransport(providers.geo)) as geo,
            httpx.AsyncClient(
                # Failures inside the app become a 500 response, as in production.
                transport=httpx.ASGITransport(
                    app=app, client=("203.0.113.45", 4000), raise_app_exceptions=False
                ),
                base_url="https://api.test",
            ) as client,
        ):
            monkeypatch.setattr(auth_service, "generate_action_token", recorded_token)
            # These two refuse every call while limits are off, so only their counters are replaced.
            for counter in (
                "app.api.v1.geo.check_geo_autocomplete_rate_limit",
                "app.api.v1.geo.check_geo_reverse_rate_limit",
                "app.api.v1.owner_property_images.check_property_image_sign_rate_limit",
            ):
                monkeypatch.setattr(counter, AsyncMock())
            monkeypatch.setattr(
                host_application_service,
                "verify_r2_object",
                partial(
                    verify_r2_object,
                    transport=httpx.MockTransport(providers.storage),
                ),
            )
            for module, name, provider in (
                (cloudinary, "fetch_verified_cloudinary_asset", photos),
                (geo_service, "_call_geoapify", geo),
            ):
                real = getattr(module, name)

                async def through(
                    *args: Any, _real: Any = real, _client: Any = provider, **kwargs: Any
                ) -> Any:
                    return await _real(*args, **{**kwargs, "http_client": _client})

                monkeypatch.setattr(module, name, through)
            yield _Suite(factory, client, settings, owner, providers)
    finally:
        await engine.dispose()
        await owner.dispose()


def _sqlstate(error: DBAPIError) -> str | None:
    return getattr(error.orig, "sqlstate", None)


async def _rows_or_denied(
    h: _Suite, role: Role, user_id: UUID | None, sql: str, params: dict[str, Any] | None = None
) -> int:
    """How many rows the statement returns, where a missing privilege counts as none."""
    try:
        async with verified_transaction(h.factory, user_id, role) as session:
            return len((await session.execute(text(sql), params or {})).all())
    except DBAPIError as error:
        assert _sqlstate(error) == "42501", (role, sql, str(error.orig))
        return 0


# -------------------------------------------------------------------- tables and isolation


async def test_t45_01_all_30_tables_force_rls_and_refuse_removal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _suite(monkeypatch) as h:
        catalog = await h.read(
            "SELECT relname, relrowsecurity AND relforcerowsecurity AS forced FROM pg_class "
            "WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') "
            "AND relname <> 'alembic_version'"
        )
        assert {row["relname"] for row in catalog} == _TABLES and len(_TABLES) == 32
        assert [row["relname"] for row in catalog if not row["forced"]] == []
        assert await h.read("SELECT version_num FROM alembic_version") == [
            {"version_num": REVISION_CHAIN[-1]}
        ]

        # The runtime role holds nothing beyond the reviewed allowlist for this revision.
        async with h.owner.connect() as conn:
            held = await read_runtime_privileges(conn)
        assert held and unexpected_privileges(held, REVISION_CHAIN[-1]) == frozenset()

        before = await _totals(h)
        someone = uuid4()
        callers: tuple[tuple[Role, UUID | None], ...] = (
            ("guest", None),
            ("tenant", someone),
            ("owner", someone),
            ("admin", someone),
            ("system", None),
            ("worker", None),
        )
        for table in sorted(_TABLES):
            for role, user_id in callers:
                for verb in ("DELETE FROM", "TRUNCATE"):
                    if verb == "DELETE FROM" and table in _DELETABLE:
                        continue  # test 02: another account's rows survive
                    with pytest.raises(DBAPIError) as caught:
                        async with verified_transaction(h.factory, user_id, role) as session:
                            await session.execute(text(f"{verb} public.{table}"))
                    assert _sqlstate(caught.value) == "42501", (role, verb, table)
        assert await _totals(h) == before


async def _totals(h: _Suite) -> dict[str, int]:
    sql = " UNION ALL ".join(
        f"SELECT '{table}' AS name, count(*) AS total FROM public.{table}"
        for table in sorted(_TABLES)
    )
    return {row["name"]: row["total"] for row in await h.read(sql)}


@dataclass
class _World:
    """One Tenant, one Owner and one Admin with a row in every private table."""

    tenant: Account
    owner: Account
    admin: Account
    live: Property
    draft: Property
    visit: UUID
    report: UUID

    def key(self, table: str) -> list[UUID]:
        if table.startswith("propert") or table in {"room_configurations", "listing_daily_views"}:
            return [self.draft.id]
        return [self.tenant.id, self.owner.id, self.admin.id]


async def _world(h: _Suite) -> _World:
    tenant, owner, admin = [await h.account(role) for role in ("tenant", "owner", "admin")]
    live, draft = await h.listing(owner), await h.listing(owner, status="draft")
    visit = await h.visit(tenant, live)
    assert (await h.native(tenant, "POST", f"/saved/{live.id}")).status_code == 204
    reported = await h.report_listing(tenant, live)
    assert reported.status_code == 201, reported.text
    report = UUID(reported.json()["id"])
    decided = await h.web(admin, "PATCH", f"/admin/reports/{report}", _decision("investigate"))
    assert decided.status_code == 200, decided.text

    now = datetime.now(UTC)
    later = now + timedelta(hours=1)
    amenity, hidden = uuid4(), uuid4()
    async with verified_transaction(h.factory, admin.id, "admin") as session:
        await session.execute(
            text(
                "INSERT INTO public.amenities (id, name, is_active) VALUES (:a, :an, true), "
                "(:b, :bn, false)"
            ),
            {"a": amenity, "an": f"Wifi {amenity.hex}", "b": hidden, "bn": f"Old {hidden.hex}"},
        )
        await session.execute(
            text("INSERT INTO public.property_categories (name, is_active) VALUES (:n, false)"),
            {"n": f"Old {uuid4().hex}"},
        )
        area = await session.scalar(
            text(
                "INSERT INTO public.locations (name, type, is_active) "
                "VALUES (:n, 'neighbourhood', false) RETURNING id"
            ),
            {"n": f"Old {uuid4().hex}"},
        )
        await session.execute(
            text(
                "INSERT INTO public.institutions (name, location_id, is_active) "
                "VALUES (:n, :area, false)"
            ),
            {"n": f"Old {uuid4().hex}", "area": area},
        )
    digest = {"u": admin.id, "later": later}
    statements: tuple[tuple[str, dict[str, Any]], ...] = (
        (
            "INSERT INTO public.user_profiles (user_id, full_name, phone) "
            "VALUES (:u, 'Private Name', '+919800000045')",
            {"u": tenant.id},
        ),
        (
            "INSERT INTO public.email_verification_tokens (user_id, token_hash, expires_at) "
            "VALUES (:u, :h, :later)",
            {**digest, "h": _hash()},
        ),
        (
            "INSERT INTO public.password_reset_tokens (user_id, token_hash, expires_at) "
            "VALUES (:u, :h, :later)",
            {**digest, "h": _hash()},
        ),
        ("INSERT INTO public.admin_mfa (user_id) VALUES (:u)", {"u": admin.id}),
        (
            "INSERT INTO public.admin_mfa_challenges (user_id, token_hash, purpose, expires_at) "
            "VALUES (:u, :h, 'login', :later)",
            {**digest, "h": _hash()},
        ),
        (
            "INSERT INTO public.admin_recovery_codes (user_id, code_hash) VALUES (:u, :h)",
            {"u": admin.id, "h": _hash()},
        ),
        (
            "INSERT INTO public.policy_acceptances (user_id, document, version) "
            "VALUES (:u, 'terms', :v)",
            {"u": tenant.id, "v": TERMS_VERSION},
        ),
        (
            "INSERT INTO public.verification_documents (application_id, owner_id, doc_type, "
            "storage_key, content_type, size_bytes) SELECT id, owner_id, 'government_id', :k, "
            "'application/pdf', 20 FROM public.host_applications WHERE owner_id = :u",
            {"u": owner.id, "k": f"host-applications/{owner.id}/{uuid4()}.pdf"},
        ),
        (
            "INSERT INTO public.property_amenities (property_id, amenity_id) VALUES (:p, :a)",
            {"p": draft.id, "a": amenity},
        ),
        (
            "INSERT INTO public.listing_daily_views (property_id, view_date, view_count) "
            "VALUES (:p, current_date, 3)",
            {"p": draft.id},
        ),
    )
    async with system_transaction(h.factory) as session:
        for sql, params in statements:
            await session.execute(text(sql), params)
        for prop in (live, draft):
            await session.execute(
                text(
                    "INSERT INTO public.property_locations (id, property_id, location_id, "
                    "private_full_address, public_address_text, latitude, longitude, "
                    "public_latitude, public_longitude) VALUES (:id, :p, :area, :private, "
                    "'Near Tadong', 27.3389, 88.6065, 27.34, 88.61)"
                ),
                {
                    "id": uuid4(),
                    "p": prop.id,
                    "area": area,
                    "private": f"PRIVATE-ADDRESS {prop.id}",
                },
            )
            name = f"dormiostay/properties/{prop.id}/{uuid4().hex}"
            await session.execute(
                text(
                    "INSERT INTO public.property_images (id, property_id, cloudinary_public_id, "
                    "url, alt_text, sort_order, is_cover, is_active) "
                    "VALUES (:id, :p, :n, :url, 'Room', 0, true, true)"
                ),
                {"id": uuid4(), "p": prop.id, "n": name, "url": f"https://img.test/{name}.jpg"},
            )
    return _World(tenant, owner, admin, live, draft, visit, report)


def _hash() -> str:
    return hashlib.sha256(uuid4().bytes).hexdigest()


async def _platform_setting_is_hidden(h: _Suite, outsiders: list[tuple[Role, UUID | None]]) -> None:
    """Two separate locks: the runtime role has no privilege, and RLS hides an existing row."""
    settings = "SELECT key FROM public.platform_settings"
    for role, user_id in outsiders:
        with pytest.raises(DBAPIError) as caught:
            async with verified_transaction(h.factory, user_id, role) as session:
                await session.execute(text(settings))
        assert _sqlstate(caught.value) == "42501", role

    # No route writes this table. The row and the privilege needed to reach the policy exist only
    # inside this transaction, which is rolled back.
    before = await h.read(settings)
    context = text(
        "SELECT set_config('app.role', :role, true), set_config('app.user_id', :user_id, true)"
    )
    key = {"key": f"t45-{uuid4().hex}"}
    async with h.owner.connect() as conn:
        await conn.execute(context, {"role": "admin", "user_id": str(uuid4())})
        await conn.execute(
            text("INSERT INTO public.platform_settings (key, value) VALUES (:key, '{}')"), key
        )
        await conn.execute(text("GRANT SELECT ON public.platform_settings TO dormiostay_app"))
        await conn.execute(text("SET LOCAL ROLE dormiostay_app"))
        mine = text(f"{settings} WHERE key = :key")
        assert len((await conn.execute(mine, key)).all()) == 1  # an Admin sees the row
        for role, user_id in outsiders:
            await conn.execute(context, {"role": role, "user_id": str(user_id or "")})
            assert (await conn.execute(text(settings))).all() == [], role
        await conn.rollback()
    assert await h.read(settings) == before
    async with h.owner.connect() as conn:
        held = await read_runtime_privileges(conn)
    assert not [token for token in held if "platform_settings" in token]


async def test_t45_02_rls_hides_every_private_row_from_other_accounts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _suite(monkeypatch) as h:
        world = await _world(h)
        outsiders: list[tuple[Role, UUID | None]] = [
            ("guest", None),
            ("tenant", (await h.account("tenant")).id),
            ("owner", (await h.account("owner")).id),
        ]
        for table, column in _PRIVATE.items():
            params = {"keys": world.key(table)}
            where = f"FROM public.{table} WHERE {column} = ANY(:keys)"
            stored = await h.read(f"SELECT 1 {where}", **params)
            assert stored, f"{table} has no row, so its check would prove nothing"
            for role, user_id in outsiders:
                seen = await _rows_or_denied(h, role, user_id, f"SELECT 1 {where}", params)
                assert seen == 0, (table, role)
                changed = await _rows_or_denied(
                    h,
                    role,
                    user_id,
                    f"UPDATE public.{table} SET {column} = {column} "
                    f"WHERE {column} = ANY(:keys) RETURNING 1",
                    params,
                )
                assert changed == 0, (table, role)
                if table in _DELETABLE:
                    removed = await _rows_or_denied(
                        h, role, user_id, f"DELETE {where} RETURNING 1", params
                    )
                    assert removed == 0, (table, role)
            assert len(await h.read(f"SELECT 1 {where}", **params)) == len(stored), table

        for role, user_id in outsiders:
            # A live listing is public; its private address and exact position are not.
            live = {"p": world.live.id}
            assert await _rows_or_denied(
                h, role, user_id, "SELECT 1 FROM public.properties WHERE id = :p", live
            )
            private = "SELECT 1 FROM public.property_locations WHERE property_id = :p"
            assert await _rows_or_denied(h, role, user_id, private, live) == 0, role
            for table in _CATALOGUE:
                inactive = f"SELECT 1 FROM public.{table} WHERE NOT is_active"
                assert await h.read(inactive)
                assert await _rows_or_denied(h, role, user_id, inactive) == 0, (table, role)
        assert await h.read("SELECT 1 FROM public.email_outbox LIMIT 1")
        for role, user_id in outsiders:
            assert not await _rows_or_denied(h, role, user_id, "SELECT * FROM public.email_outbox")
        await _platform_setting_is_hidden(h, outsiders)

        # Without any identity every private table is empty or refused.
        for table, column in _PRIVATE.items():
            try:
                async with h.factory() as session, session.begin():
                    rows = await session.execute(
                        text(f"SELECT 1 FROM public.{table} WHERE {column} = ANY(:keys)"),
                        {"keys": world.key(table)},
                    )
                    assert rows.all() == [], table
            except DBAPIError as error:
                assert _sqlstate(error) == "42501", table

        # The other side of the boundary: each account still reads its own rows.
        for account, table in (
            (world.tenant, "saved_properties"),
            (world.tenant, "visits"),
            (world.owner, "host_applications"),
            (world.owner, "verification_documents"),
        ):
            own = f"SELECT 1 FROM public.{table} WHERE {_PRIVATE[table]} = :u"
            assert await _rows_or_denied(h, account.role, account.id, own, {"u": account.id}), table


# ------------------------------------------------------------------------- sessions

_PUBLIC = {"public", "public_write", "webhook", "admin_sign_in"}
_PROTECTED = [(key, access) for key, access in _ACCESS.items() if access not in _PUBLIC]


def _request(key: str) -> tuple[str, str]:
    """The method and path below /api/v1, with well-formed identifiers that name nothing."""
    method, template = key.split(" ", 1)
    path = template.removeprefix("/api/v1")
    while "{" in path:
        start, rest = path.split("{", 1)
        path = f"{start}{uuid4()}{rest.split('}', 1)[1]}"
    query = {"/geo/autocomplete": "?text=tadong", "/geo/reverse": "?lat=27.3&lon=88.6"}
    return method, path + query.get(path, "")


async def test_t45_03_dead_sessions_and_disabled_accounts_reach_no_route(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    past = datetime.now(UTC) - timedelta(minutes=1)
    # The state, the code for the first request and the code for every later one.
    session_states: dict[str, tuple[str, str]] = {
        "revoked": ("revoked_at", "SESSION_REVOKED"),
        "idle": ("expires_at", "SESSION_EXPIRED"),
        "absolute": ("absolute_expires_at", "SESSION_EXPIRED"),
    }
    row = (
        "SELECT last_activity_at, revoked_at IS NOT NULL AS dead, revocation_reason AS reason "
        "FROM public.user_sessions WHERE token_hash = :h"
    )
    async with _suite(monkeypatch) as h:
        assert len(_PROTECTED) == 83
        for role in ("tenant", "owner", "admin"):
            routes = [
                key
                for key, access in _PROTECTED
                if access in {"any_user", "account"} or access.startswith(role)
            ]
            assert len(routes) >= 13, role
            for state in (*session_states, "suspended", "banned"):
                # One session for each transport, so neither can hide the other's first refusal.
                browser = await h.account(role)
                phone = await h.second_session(browser)
                assert (await h.web(browser, "GET", "/auth/me")).status_code == 200
                usable = await h.native(phone, "GET", "/auth/me")
                assert usable.status_code == (403 if role == "admin" else 200), usable.text
                if state in session_states:
                    column, first = session_states[state]
                    status, later = 401, "SESSION_REVOKED"
                    await h.force(
                        f"UPDATE public.user_sessions SET {column} = :past WHERE user_id = :u",
                        u=browser.id,
                        past=past,
                    )
                else:
                    status, first, later = 403, "ACCOUNT_DISABLED", "ACCOUNT_DISABLED"
                    await h.force(
                        "UPDATE public.users SET status = :s WHERE id = :u", s=state, u=browser.id
                    )
                expires = first == "SESSION_EXPIRED"
                for send, session in ((h.web, browser), (h.native, phone)):
                    [before] = await h.read(row, h=session.token_hash)
                    # The other transport's refusals have not touched this session.
                    assert before["dead"] is (state == "revoked"), (role, state, send.__name__)
                    after = {**before, "dead": True, "reason": f"{state}_expiry"}
                    for number, key in enumerate(routes):
                        method, path = _request(key)
                        body: Any = None if method in {"GET", "DELETE"} else {}
                        response = await send(session, method, path, body)
                        answer = (role, state, key, send.__name__, response.text)
                        assert response.status_code == status, answer
                        assert _code(response) == (later if number else first), answer
                        if number == 0:
                            # The first refusal of an expired session is stored at once.
                            stored = await h.read(row, h=session.token_hash)
                            assert stored == [after if expires else before], answer
                    assert await h.read(row, h=session.token_hash) == [after if expires else before]


async def test_t45_04_credentials_that_are_mixed_forged_or_unprotected_are_refused(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _suite(monkeypatch) as h:
        tenant, other = await h.account("tenant"), await h.account("tenant")
        path, body = "/api/v1/users/me/profile", {"full_name": "Changed Name"}
        assert (await h.web(tenant, "PATCH", "/users/me/profile", body)).status_code == 200
        cookie = {"Cookie": f"{h.settings.session_cookie_name}={tenant.token}", "Origin": _ORIGIN}
        bearer = {"Authorization": f"Bearer {tenant.token}"}
        h.client.cookies.clear()
        anonymous = (await h.client.get("/api/v1/auth/csrf")).json()["token"]
        h.client.cookies.clear()
        theirs = await h.web(other, "GET", "/auth/csrf")
        h.client.cookies.clear()

        refused: tuple[tuple[dict[str, str], int, str], ...] = (
            ({**cookie, **bearer}, 400, "AMBIGUOUS_CREDENTIALS"),
            (cookie, 403, "CSRF_"),
            ({**cookie, "X-CSRF-Token": anonymous}, 403, "CSRF_"),
            ({**cookie, "X-CSRF-Token": theirs.json()["token"]}, 403, "CSRF_"),
            ({**cookie, "Origin": "https://evil.test"}, 403, "FORBIDDEN_ORIGIN"),
            ({"Origin": _ORIGIN, "X-CSRF-Token": anonymous}, 403, "CSRF_"),
            ({"Authorization": "Bearer "}, 401, ""),
            ({"Authorization": f"Bearer {uuid4().hex}"}, 401, "SESSION_INVALID"),
            ({"Authorization": f"Basic {tenant.token}"}, 401, "INVALID_AUTHORIZATION_HEADER"),
            # A stored hash is not a credential.
            ({"Authorization": f"Bearer {tenant.token_hash}"}, 401, "SESSION_INVALID"),
        )
        stored = "SELECT full_name FROM public.user_profiles WHERE user_id = :u"
        for headers, status, code in refused:
            response = await h.client.patch(path, json={"full_name": "Attacker"}, headers=headers)
            assert response.status_code == status, (headers.keys(), response.text)
            assert _code(response).startswith(code), response.text
            assert await h.read(stored, u=tenant.id) == [{"full_name": "Changed Name"}]
        insecure = await h.client.get("http://api.test/api/v1/auth/me", headers=bearer)
        assert (insecure.status_code, _code(insecure)) == (403, "INSECURE_TRANSPORT")

        # Signing out on one device ends that session only, and at once.
        phone = await h.second_session(tenant)
        assert (await h.native(phone, "POST", "/auth/logout")).status_code in {200, 204}
        assert (await h.native(phone, "GET", "/auth/me")).status_code == 401
        assert (await h.web(tenant, "GET", "/auth/me")).status_code == 200


# ------------------------------------------------------------------- roles and ownership


async def test_t45_05_wrong_roles_cannot_decide_and_owners_stay_apart(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _suite(monkeypatch) as h:
        world = await _world(h)
        application = (
            await h.read(
                "SELECT id, updated_at FROM public.host_applications WHERE owner_id = :u",
                u=world.owner.id,
            )
        )[0]
        live = f"/admin/properties/{world.live.id}"
        reason = {"internal_note": "Synthetic note", "user_facing_reason": "Synthetic reason"}
        decisions: tuple[tuple[str, dict[str, Any]], ...] = (
            (
                f"/admin/hosts/{application['id']}",
                {
                    "action": "reject",
                    "review_notes": "Not acceptable",
                    "expected_updated_at": application["updated_at"].isoformat(),
                },
            ),
            (
                f"/admin/hosts/owners/{world.owner.id}/status",
                {"action": "suspend", "reason": "Synthetic reason"},
            ),
            (
                f"{live}/moderation",
                {"action": "suspend", "notes": "Synthetic reason", "expected_review_version": 1},
            ),
            (f"{live}/verification", {"action": "award", "expected_review_version": 1}),
            (f"/admin/reports/{world.report}", _decision("resolve", 2)),
            (f"/admin/users/{world.tenant.id}/status", {"action": "suspend", **reason}),
        )
        state = (
            "SELECT (SELECT status FROM public.host_applications WHERE id = :a) AS application, "
            "(SELECT array_agg(status ORDER BY id) FROM public.users WHERE id = ANY(:u)) AS users, "
            "(SELECT status || verification_status FROM public.properties WHERE id = :p) AS live, "
            "(SELECT status FROM public.reports WHERE id = :r) AS report, "
            "(SELECT count(*) FROM public.audit_logs) AS audits, "
            "(SELECT count(*) FROM public.moderation_actions) AS actions"
        )
        params = {
            "a": application["id"],
            "u": [world.owner.id, world.tenant.id],
            "p": world.live.id,
            "r": world.report,
        }
        no_mfa = await h.account("admin")
        await h.force(
            "UPDATE public.user_sessions SET mfa_verified_at = NULL WHERE user_id = :u", u=no_mfa.id
        )
        before = await h.read(state, **params)
        for path, body in decisions:
            for account, code in (
                (world.tenant, "FORBIDDEN_ROLE"),
                (world.owner, "FORBIDDEN_ROLE"),
                (no_mfa, "MFA_REQUIRED"),
            ):
                response = await h.web(account, "PATCH", path, body)
                assert (response.status_code, _code(response)) == (403, code), (path, account.role)
            for account in (world.tenant, world.owner, world.admin):
                response = await h.native(account, "PATCH", path, body)
                assert response.status_code == 403, (path, account.role, response.text)
        assert await h.read(state, **params) == before

        # D5: an Admin moderates; the Owner's and Tenant's own actions are not open to an Admin.
        room = (
            await h.read(
                "SELECT id, updated_at FROM public.room_configurations WHERE property_id = :p",
                p=world.live.id,
            )
        )[0]
        beds = {"available_beds": 0, "expected_updated_at": room["updated_at"].isoformat()}
        listing = f"/owner/properties/{world.draft.id}"
        rename = {"step": "basic", "basic": {"name": "Renamed by someone else"}}
        for method, path, body in (
            ("PATCH", listing, rename),
            ("PATCH", f"/owner/rooms/{room['id']}/availability", beds),
            ("PATCH", f"/visits/{world.visit}", {"action": "accept"}),
        ):
            response = await h.web(world.admin, method, path, body)
            assert (response.status_code, _code(response)) == (403, "FORBIDDEN_ROLE"), path
        # D5: a pending Owner may not create even a draft listing.
        pending = await h.account("owner")
        category = {"name": "Early draft", "category_id": str(world.live.category_id)}
        for send in (h.web, h.native):
            response = await send(pending, "POST", "/owner/properties", category)
            assert (response.status_code, _code(response)) == (403, "OWNER_NOT_APPROVED")
            response = await send(pending, "PATCH", f"/owner/rooms/{room['id']}/availability", beds)
            assert response.status_code == 404, response.text

        # Another approved Owner and another Tenant get the answer for a record that is not there.
        rival, stranger = await h.account("owner"), await h.account("tenant")
        await h.listing(rival)
        image = (
            await h.read(
                "SELECT id FROM public.property_images WHERE property_id = :p", p=world.draft.id
            )
        )[0]["id"]
        note = (
            await h.read(
                "SELECT id FROM public.notifications WHERE user_id = :u LIMIT 1", u=world.owner.id
            )
        )[0]["id"]
        rent = {"monthly_rent": 1}
        photo = {"content_type": "image/jpeg", "size_bytes": 1000}
        attempts: tuple[tuple[Account, str, str, Any], ...] = (
            (rival, "GET", listing, None),
            (rival, "PATCH", listing, rename),
            (rival, "PUT", f"{listing}/amenities", {"amenity_ids": []}),
            (rival, "PUT", f"{listing}/rules", {"gender_policy": "boys"}),
            (rival, "POST", f"{listing}/submit", {}),
            (rival, "PATCH", f"{listing}/rooms/{room['id']}", rent),
            (rival, "DELETE", f"{listing}/rooms/{room['id']}", None),
            (rival, "POST", f"{listing}/images/sign", photo),
            (rival, "PATCH", f"{listing}/images/{image}", {"alt_text": "Changed"}),
            (rival, "PUT", f"{listing}/images/order", {"image_ids": [str(image)]}),
            (rival, "DELETE", f"{listing}/images/{image}", None),
            (rival, "PATCH", f"/owner/rooms/{room['id']}/availability", beds),
            (rival, "PATCH", f"/visits/{world.visit}", {"action": "accept"}),
            (stranger, "PATCH", f"/visits/{world.visit}", {"action": "cancel"}),
            (stranger, "POST", f"/notifications/{note}/read", None),
            (stranger, "POST", f"/saved/{world.draft.id}", None),
            (stranger, "POST", "/reports", _listing_body(world.draft.id)),
        )
        totals = await _totals(h)
        for account, method, path, body in attempts:
            for send in (h.web, h.native):
                response = await send(account, method, path, body)
                assert response.status_code == 404, (method, path, response.text)
        assert await _totals(h) == totals
        # An Owner whose approval was withdrawn cannot change even their own listing's beds.
        await h.force(
            "UPDATE public.host_applications SET status = 'needs_info' WHERE owner_id = :u",
            u=world.owner.id,
        )
        for send in (h.web, h.native):
            own_room = f"/owner/rooms/{room['id']}/availability"
            response = await send(world.owner, "PATCH", own_room, beds)
            assert (response.status_code, _code(response)) == (403, "OWNER_NOT_APPROVED")
        # Nor can they answer their own listing's waiting visit, until they are approved again.
        history = (
            "SELECT v.status, v.updated_at, (SELECT count(*) FROM public.visit_events e "
            "WHERE e.visit_id = v.id) AS events FROM public.visits v WHERE v.id = :v"
        )
        waiting = await h.read(history, v=world.visit)
        assert [(one["status"], one["events"]) for one in waiting] == [("pending", 1)]
        answer = {"action": "accept"}
        for send in (h.web, h.native):
            response = await send(world.owner, "PATCH", f"/visits/{world.visit}", answer)
            assert (response.status_code, _code(response)) == (403, "OWNER_APPROVAL_REQUIRED")
        assert await h.read(history, v=world.visit) == waiting
        await h.force(
            "UPDATE public.host_applications SET status = 'approved' WHERE owner_id = :u",
            u=world.owner.id,
        )
        response = await h.web(world.owner, "PATCH", f"/visits/{world.visit}", answer)
        assert (response.status_code, response.json()["status"]) == (200, "accepted")
        names = await h.read("SELECT name FROM public.properties WHERE id = :p", p=world.draft.id)
        assert names == [{"name": world.draft.name}]


# --------------------------------------------------------------------------- hostile input

# Fuzzy place search compares three-letter groups and ignores punctuation. Each value therefore
# needs enough letters outside 0-9a-f to stay unlike the random suffixes in the shared CI database.
_HOSTILE = (
    "' OR '1'='1",
    "'; DROP TABLE public.users; --",
    "1 UNION SELECT password_hash FROM users",
    "%' AND pg_sleep(5) --",
    "<script>alert(1)</script>",
    '"><img src=x onerror=alert(1)>',
    "../../../../etc/passwd",
    "..%2f..%2fowner",
    "http://169.254.169.254/latest/meta-data/",
    "file:///etc/passwd",
    "zyxwv{{7*7}}${7*7}",
    "\u202egnp.exe",
    "%_%_%",
    "\\",
)


async def _searchable_lookalikes(h: _Suite, world: _World) -> None:
    """List a home in areas whose random-looking suffixes are the closest possible to a payload.

    Place search is fuzzy, and other suites leave areas with random hexadecimal suffixes behind.
    `7` and `2fad` once resembled two payloads closely enough to match as ordinary text.
    """
    for prefix in ("7", "2fad"):
        suffix = (prefix + uuid4().hex)[:8]
        area = Location(
            id=uuid4(),
            name=f"Lookalike-{suffix}",
            type="neighbourhood",
            aliases=[f"Lkl-{suffix}"],
            is_active=True,
        )
        async with verified_transaction(h.factory, world.admin.id, "admin") as session:
            session.add(area)
        listing = await h.listing(world.owner)
        async with system_transaction(h.factory) as session:
            session.add(
                PropertyLocation(
                    id=uuid4(),
                    property_id=listing.id,
                    location_id=area.id,
                    private_full_address="House 6, Hidden Lane",
                    public_address_text="Lookalike area",
                    latitude=27.33,
                    longitude=88.61,
                    public_latitude=27.332,
                    public_longitude=88.612,
                    show_exact_location=False,
                )
            )
        # The search does work and does reach this home, so an empty answer below means something.
        found = await h.client.get(
            "/api/v1/properties", params={"location_query": f"Lookalike-{suffix}"}
        )
        assert str(listing.id) in {item["id"] for item in found.json()["items"]}, found.text


async def test_t45_06_hostile_search_slug_and_address_input_is_only_data(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _suite(monkeypatch) as h:
        world = await _world(h)
        await _searchable_lookalikes(h, world)
        before = await _totals(h)
        for value in _HOSTILE:
            found = await h.client.get("/api/v1/properties", params={"location_query": value})
            assert found.status_code == 200, (value, found.text)
            assert found.json()["items"] == [], value
            for name in ("location_id", "institution_id", "amenities", "sort", "sharing_type"):
                bad = await h.client.get("/api/v1/properties", params={name: value})
                assert bad.status_code == 422, (name, value, bad.text)
            slug = httpx.URL("https://api.test/").copy_with(
                raw_path=b"/api/v1/properties/" + _quote(value)
            )
            detail = await h.client.get(slug)
            assert detail.status_code == 404, (value, detail.text)
            assert "Traceback" not in detail.text and "sqlalchemy" not in detail.text.lower()
            missing = await h.native(world.tenant, "POST", f"/saved/{_quote(value).decode()}")
            assert missing.status_code == 404, (value, missing.text)

        for bbox in (
            "a,b,c,d",
            "88,27,87,28",
            "88,28,89,27",
            "0,0,90,90",
            "nan,nan,nan,nan",
            "inf,0,1,1",
            "181,0,182,1",
            "88,27,89",
            "88,27,89,28;DROP TABLE visits",
        ):
            bad = await h.client.get("/api/v1/properties", params={"bbox": bbox})
            assert bad.status_code == 422, (bbox, bad.text)
        place = {
            "location_id": str(uuid4()),
            "private_full_address": "House 1, Tadong",
            "public_address_text": "Near Tadong",
            "latitude": 27.3,
            "longitude": 88.6,
        }
        for change in (
            {"latitude": 90.1},
            {"longitude": -180.1},
            {"latitude": "NaN"},
            {"longitude": "Infinity"},
            {"latitude": None},
            {"public_latitude": 27.3},
            {"public_address_text": "House 1, Tadong"},
        ):
            path = f"/owner/properties/{world.draft.id}/location"
            bad = await h.native(world.owner, "PUT", path, {**place, **change})
            assert bad.status_code == 422, (change, bad.text)

        # Address text is one query value for one fixed provider; it never chooses the host.
        for value in _HOSTILE:
            h.providers.geo_requests.clear()
            query = httpx.QueryParams({"text": value})
            answer = await h.native(world.tenant, "GET", f"/geo/autocomplete?{query}")
            if sum(not c.isspace() for c in value) < 3:
                assert (answer.status_code, h.providers.geo_requests) == (422, [])
                continue
            assert answer.status_code == 200, (value, answer.text)
            (sent,) = h.providers.geo_requests
            assert (sent.url.scheme, sent.url.host) == ("https", "api.geoapify.com")
            assert sent.url.path == "/v1/geocode/autocomplete"
            assert sent.url.params.get_list("text") == [" ".join(value.split())]
            assert "synthetic-geo-key" not in answer.text
        assert await _totals(h) == before

        # An Owner without an approved application needs this to fill the application in.
        applicant = await h.account("owner")
        h.providers.geo_requests.clear()
        for send in (h.web, h.native):
            answer = await send(applicant, "GET", "/geo/reverse?lat=27.3&lon=88.6")
            assert answer.status_code == 200, answer.text
            assert "synthetic-geo-key" not in answer.text
        assert {sent.url.path for sent in h.providers.geo_requests} == {"/v1/geocode/reverse"}

        # Stored markup comes back as JSON text that a browser may not sniff into a page.
        script = "<script>alert(1)</script>"
        path = f"/owner/properties/{world.draft.id}"
        saved = await h.native(
            world.owner, "PATCH", path, {"step": "basic", "basic": {"description": script}}
        )
        assert saved.status_code == 200, saved.text
        shown = await h.native(world.owner, "GET", path)
        assert shown.json()["description"] == script
        assert shown.headers["content-type"] == "application/json"
        assert shown.headers["x-content-type-options"] == "nosniff"


def _quote(value: str) -> bytes:
    """Percent-encode everything, so that the value stays one path segment."""
    return "".join(f"%{byte:02X}" for byte in value.encode()).encode()


async def test_t45_07_uploads_are_checked_before_and_after_the_transfer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _suite(monkeypatch) as h:
        world = await _world(h)
        applicant = await h.account("owner")
        assert (
            await h.native(applicant, "POST", "/owner/application", _application("draft"))
        ).status_code == 200
        presign, confirm = "/owner/documents/presign", "/owner/documents"
        document = {"doc_type": "property_proof", "content_type": "application/pdf", "size": 18}
        for change in (
            {"content_type": "text/html"},
            {"content_type": "image/svg+xml"},
            {"content_type": "application/x-msdownload"},
            {"size": 0},
            {"size": -1},
            {"size": 5 * 1024 * 1024 + 1},
            {"doc_type": "../../secrets"},
            {"storage_key": "host-applications/other.pdf"},
        ):
            bad = await h.native(applicant, "POST", presign, {**document, **change})
            assert bad.status_code == 422, (change, bad.text)
        signed = await h.native(applicant, "POST", presign, document)
        assert signed.status_code == 200, signed.text
        link = signed.json()
        assert link["storage_key"].startswith(f"host-applications/{applicant.id}/")
        body = {name: link[name] for name in ("storage_key", "upload_token")}
        body["doc_type"] = "property_proof"
        count = "SELECT count(*) AS n FROM public.verification_documents WHERE owner_id = :u"

        async def refuse(account: Account, changes: dict[str, Any], *statuses: int) -> None:
            bad = await h.native(account, "POST", confirm, {**body, **changes})
            assert bad.status_code in statuses, (changes, bad.text)
            assert await h.read(count, u=applicant.id) == [{"n": 0}]

        await refuse(applicant, {}, 400)  # nothing was uploaded
        object_path = urlsplit(link["upload_url"]).path
        for content in (b"<html>not a pdf</html>", b"MZ" + bytes(16), _PDF + b"extra"):
            h.providers.documents[object_path] = content
            await refuse(applicant, {}, 422)
        h.providers.documents[object_path] = _PDF
        await refuse(applicant, {"upload_token": link["upload_token"][:-1] + "x"}, 400, 422)
        await refuse(applicant, {"doc_type": "government_id"}, 403)
        await refuse(applicant, {"storage_key": f"host-applications/{uuid4()}/a.pdf"}, 403)
        thief = await h.account("owner")
        await h.native(thief, "POST", "/owner/application", _application("draft"))
        await refuse(thief, {}, 400, 403, 422)
        assert (await h.native(applicant, "POST", confirm, body)).status_code in {200, 201}
        assert await h.read(count, u=applicant.id) == [{"n": 1}]

        images = f"/owner/properties/{world.draft.id}/images"
        photo = {"content_type": "image/jpeg", "size_bytes": 450_000}
        for change in (
            {"content_type": "image/svg+xml"},
            {"content_type": "application/pdf"},
            {"size_bytes": 0},
            {"size_bytes": 10 * 1024 * 1024 + 1},
            {"public_id": "someone/else"},
        ):
            bad = await h.native(world.owner, "POST", f"{images}/sign", {**photo, **change})
            assert bad.status_code == 422, (change, bad.text)
        signed = await h.native(world.owner, "POST", f"{images}/sign", photo)
        assert signed.status_code == 200, signed.text
        assert "synthetic-photo-secret" not in signed.text
        attach = {"upload_token": signed.json()["upload_token"], "alt_text": "Front view"}
        pictures = "SELECT count(*) AS n FROM public.property_images WHERE property_id = :p"
        before = await h.read(pictures, p=world.draft.id)
        for fault in (
            {"format": "svg"},
            {"resource_type": "raw"},
            {"bytes": 10 * 1024 * 1024 + 1},
            {"width": 0, "height": 799},
            {"public_id": "someone/else"},
            {"secure_url": "https://evil.test/image.jpg"},
            {"secure_url": "javascript:alert(1)"},
        ):
            h.providers.photo = fault
            bad = await h.native(world.owner, "POST", images, attach)
            assert bad.status_code in {422, 502}, (fault, bad.text)
            assert await h.read(pictures, p=world.draft.id) == before
        h.providers.photo = {}
        forged = {**attach, "upload_token": attach["upload_token"][:-1] + "x"}
        assert (await h.native(world.owner, "POST", images, forged)).status_code == 422
        other = f"/owner/properties/{world.live.id}/images"
        assert (await h.native(world.owner, "POST", other, attach)).status_code in {403, 409}
        assert (await h.native(world.owner, "POST", images, attach)).status_code == 201
        for path in (images, f"{images}/sign"):
            files = await h.client.post(
                f"/api/v1{path}",
                files={"file": ("a.jpg", b"\xff\xd8\xff", "image/jpeg")},
                headers={"Authorization": f"Bearer {world.owner.token}"},
            )
            assert (files.status_code, _code(files)) == (415, "JSON_REQUIRED")


def _application(action: str) -> dict[str, Any]:
    return {
        "action": action,
        "legal_name": "Karma Bhutia",
        "contact_phone": "+91 98000 00045",
        "property_address": "5th Mile, Tadong, Gangtok",
    }


# --------------------------------------------------------------------------------- journeys


async def _sign_up(h: _Suite, role: str, *, native: bool) -> Account:
    """Sign up, verify the address with the emailed token and sign in, all through the API."""
    email = f"t45_{uuid4().hex[:12]}@example.com"
    form: dict[str, Any] = {
        "email": email,
        "password": _PASSWORD,
        "role": role,
        "full_name": "Pema Sherpa",
        **ACCEPTED_POLICIES,
    }
    headers = {"X-Client-Type": "native", "Content-Type": "application/json"}

    async def send(path: str, body: dict[str, Any]) -> httpx.Response:
        if native:
            return await h.client.post(f"/api/v1{path}", json=body, headers=headers)
        return await h.anonymous(path, body)

    created = await send("/auth/signup", form)
    assert created.status_code == 201, created.text
    user_id = UUID(created.json()["id"])
    accepted = await h.read(
        "SELECT document, version FROM public.policy_acceptances WHERE user_id = :u "
        "ORDER BY document",
        u=user_id,
    )
    assert accepted == [
        {"document": "privacy", "version": PRIVACY_VERSION},
        {"document": "terms", "version": TERMS_VERSION},
    ]
    token = h.providers.action_tokens[-1]
    assert token not in created.text
    login = {"email": email, "password": _PASSWORD}
    if native:
        login["client_type"] = "native"

    async def sign_in() -> Account:
        response = await send("/auth/login", login)
        assert response.status_code == 200, response.text
        if native:
            raw = response.json()["token"]
        else:
            raw = response.cookies[h.settings.session_cookie_name]
            assert raw not in response.text
        h.client.cookies.clear()
        rows = await h.system_rows("SELECT role FROM public.users WHERE id = :u", u=user_id)
        assert rows == [{"role": role}]
        return Account(_AccountUser(user_id, email, role), raw, _digest(raw))  # type: ignore[arg-type]

    unverified = await sign_in()
    blocked = await (h.native if native else h.web)(
        unverified,
        "POST",
        "/visits" if role == "tenant" else "/owner/application",
        {"property_id": str(uuid4()), "requested_datetime": _in(3)}
        if role == "tenant"
        else _application("draft"),
    )
    assert (blocked.status_code, _code(blocked)) == (403, "EMAIL_NOT_VERIFIED")
    verified = await send("/auth/verify-email", {"token": token})
    assert verified.status_code == 200, verified.text
    assert (await send("/auth/verify-email", {"token": token})).status_code >= 400
    return await sign_in()


@dataclass
class _AccountUser:
    id: UUID
    email: str
    role: str


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _in(days: int) -> str:
    return (datetime.now(UTC) + timedelta(days=days)).isoformat()


async def test_t45_08_journey_student_searches_saves_and_visits(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _suite(monkeypatch) as h:
        owner = await h.account("owner")
        for native in (False, True):
            prop = await h.listing(owner)
            student = await _sign_up(h, "tenant", native=native)
            call = h.native if native else h.web
            # Discovery needs no account.
            found = await h.client.get("/api/v1/properties", params={"sort": "recent"})
            assert found.status_code == 200, found.text
            detail = await h.client.get(f"/api/v1/properties/{prop.slug}")
            assert detail.json()["id"] == str(prop.id)
            assert str(owner.id) not in detail.text and owner.user.email not in detail.text

            assert (await call(student, "POST", f"/saved/{prop.id}")).status_code == 204
            saved = (await call(student, "GET", "/saved")).json()
            assert saved["total"] == 1 and prop.slug in json.dumps(saved)

            asked = await call(
                student,
                "POST",
                "/visits",
                {"property_id": str(prop.id), "requested_datetime": _in(3), "message": "Hello"},
            )
            assert asked.status_code == 201, asked.text
            visit = asked.json()["id"]
            assert visit in (await h.web(owner, "GET", "/visits")).text
            replied = await h.web(
                owner,
                "PATCH",
                f"/visits/{visit}",
                {"action": "propose-new-time", "proposed_datetime": _in(4)},
            )
            assert replied.status_code == 200, replied.text
            unread = await call(student, "GET", "/notifications/unread-count")
            assert unread.json()["unread_count"] >= 1
            agreed = await call(
                student, "PATCH", f"/visits/{visit}", {"action": "confirm-new-time"}
            )
            assert agreed.json()["status"] == "confirmed", agreed.text
            events = await h.read(
                "SELECT to_status FROM public.visit_events WHERE visit_id = :v ORDER BY created_at",
                v=UUID(visit),
            )
            assert [row["to_status"] for row in events] == [
                "pending",
                "reschedule_requested",
                "confirmed",
            ]
            assert (await call(student, "POST", "/auth/logout")).status_code in {200, 204}
            assert (await call(student, "GET", "/saved")).status_code == 401


async def test_t45_09_journey_owner_applies_lists_and_goes_live(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _suite(monkeypatch) as h:
        admin = await h.account("admin")
        helper = await h.listing(await h.account("owner"))  # an active category
        area = (await h.read("SELECT id FROM public.locations WHERE is_active LIMIT 1"))[0]["id"]
        owner = await _sign_up(h, "owner", native=True)
        listing = {"name": "Journey House", "category_id": str(helper.category_id)}

        # Application with a private document.
        draft = await h.native(owner, "POST", "/owner/application", _application("draft"))
        assert draft.status_code == 200, draft.text
        early = await h.native(owner, "POST", "/owner/properties", listing)
        assert _code(early) == "OWNER_NOT_APPROVED"
        link = (
            await h.native(
                owner,
                "POST",
                "/owner/documents/presign",
                {
                    "doc_type": "property_proof",
                    "content_type": "application/pdf",
                    "size": len(_PDF),
                },
            )
        ).json()
        h.providers.documents[urlsplit(link["upload_url"]).path] = _PDF
        document = await h.native(
            owner,
            "POST",
            "/owner/documents",
            {
                "storage_key": link["storage_key"],
                "upload_token": link["upload_token"],
                "doc_type": "property_proof",
            },
        )
        assert document.status_code in {200, 201}, document.text
        sent = await h.native(owner, "POST", "/owner/application", _application("submit"))
        assert sent.json()["status"] == "submitted", sent.text

        review = f"/admin/hosts/{sent.json()['id']}"
        seen = (await h.web(admin, "GET", review)).json()
        assert "storage_key" not in json.dumps(seen)
        decision = {
            "action": "approve",
            "review_notes": "Documents match",
            "expected_updated_at": seen["updated_at"],
        }
        approved = await h.web(admin, "PATCH", review, decision)
        assert approved.json()["status"] == "approved", approved.text
        assert (await h.web(admin, "PATCH", review, decision)).status_code == 409

        # Wizard and photo.
        created = await h.native(owner, "POST", "/owner/properties", listing)
        assert created.status_code == 201, created.text
        prop, slug = created.json()["id"], created.json()["slug"]
        base = f"/owner/properties/{prop}"
        incomplete = await h.native(owner, "POST", f"{base}/submit", {})
        assert incomplete.status_code == 422, incomplete.text
        steps: tuple[tuple[str, str, dict[str, Any]], ...] = (
            ("PATCH", base, {"step": "basic", "basic": {"description": "Quiet student house"}}),
            (
                "PUT",
                f"{base}/location",
                {
                    "location_id": str(area),
                    "private_full_address": "House 45, Hidden Lane, Tadong",
                    "public_address_text": "Near Tadong market",
                    "latitude": 27.331234,
                    "longitude": 88.612345,
                },
            ),
            (
                "PUT",
                f"{base}/rules",
                {
                    "gender_policy": "coed",
                    "food_policy": "included",
                    "visitor_policy": "allowed_daytime",
                    "smoking_policy": "not_allowed",
                },
            ),
            (
                "POST",
                f"{base}/rooms",
                {
                    "sharing_type": "double",
                    "monthly_rent": 8000,
                    "total_beds": 4,
                    "available_beds": 2,
                },
            ),
        )
        for method, path, body in steps:
            answer = await h.native(owner, method, path, body)
            assert answer.status_code in {200, 201}, (path, answer.text)
        signed = await h.native(
            owner,
            "POST",
            f"{base}/images/sign",
            {"content_type": "image/jpeg", "size_bytes": 450_000},
        )
        photo = await h.native(
            owner,
            "POST",
            f"{base}/images",
            {"upload_token": signed.json()["upload_token"], "alt_text": "Front view"},
        )
        assert photo.status_code == 201, photo.text
        submitted = await h.native(owner, "POST", f"{base}/submit", {})
        assert submitted.json()["status"] == "pending_review", submitted.text
        assert (await h.client.get(f"/api/v1/properties/{slug}")).status_code == 404

        # Approval makes it public, without the private address or exact position.
        live = await h.web(
            admin,
            "PATCH",
            f"/admin/properties/{prop}/moderation",
            {
                "action": "approve",
                "notes": "Looks complete",
                "expected_review_version": submitted.json()["review_version"],
            },
        )
        assert live.json()["status"] == "approved", live.text
        public = await h.client.get(f"/api/v1/properties/{slug}")
        assert public.status_code == 200, public.text
        for hidden in ("Hidden Lane", "27.331234", "88.612345", str(owner.id), owner.user.email):
            assert hidden not in public.text, hidden
        found = await h.client.get("/api/v1/properties", params={"sort": "recent"})
        assert slug in {item["slug"] for item in found.json()["items"]}

        room = (await h.native(owner, "GET", base)).json()["rooms"][0]
        beds = {"available_beds": 1, "expected_updated_at": room["updated_at"]}
        path = f"/owner/rooms/{room['id']}/availability"
        extra = await h.native(owner, "PATCH", path, {**beds, "total_beds": 99})
        assert extra.status_code == 422, extra.text
        assert (await h.native(owner, "PATCH", path, beds)).status_code == 200
        actions = await h.read(
            "SELECT action FROM public.audit_logs WHERE actor_id = :a ORDER BY created_at",
            a=admin.id,
        )
        assert len(actions) >= 2, actions


async def test_t45_10_journey_report_is_handled_and_sanctions_apply_at_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with _suite(monkeypatch) as h:
        owner, admin = await h.account("owner"), await h.account("admin")
        prop = await h.listing(owner)
        student = await _sign_up(h, "tenant", native=True)
        filed = await h.report_listing(student, prop)
        assert filed.status_code == 201, filed.text
        report = f"/admin/reports/{filed.json()['id']}"
        # Oldest first, and earlier suites leave open reports: the new one is on the last page.
        queue = "/admin/reports?status=open&page_size=50&page="
        total = (await h.web(admin, "GET", f"{queue}1")).json()["total"]
        last = await h.web(admin, "GET", f"{queue}{(total + 49) // 50}")
        assert filed.json()["id"] == last.json()["items"][-1]["id"]

        first = await h.web(admin, "PATCH", report, _decision("investigate"))
        assert first.json()["status"] == "under_investigation", first.text
        stale = await h.web(admin, "PATCH", report, _decision("resolve"))
        assert stale.status_code == 409, stale.text
        version = (
            await h.read("SELECT review_version FROM public.properties WHERE id = :p", p=prop.id)
        )[0]["review_version"]
        hidden = await h.web(
            admin,
            "PATCH",
            report,
            _decision(
                "hide_listing",
                2,
                user_facing_reason="The photos are misleading",
                expected_listing_version=version,
            ),
        )
        assert hidden.status_code == 200, hidden.text
        assert (await h.client.get(f"/api/v1/properties/{prop.slug}")).status_code == 404

        # The reporter sees a status, never the Admin's note; the Owner never learns who reported.
        mine = await h.native(student, "GET", "/reports")
        assert "INTERNAL-NOTE" not in mine.text and str(admin.id) not in mine.text
        told = await h.web(owner, "GET", "/notifications")
        assert [item["type"] for item in told.json()["items"]] == ["listing_suspended"]
        for secret in (str(student.id), student.user.email, "INTERNAL-NOTE"):
            assert secret not in told.text

        # A suspension ends every session of the account at once, on both transports.
        phone = await h.second_session(student)
        suspended = await h.web(
            admin,
            "PATCH",
            f"/admin/users/{student.id}/status",
            {
                "action": "suspend",
                "internal_note": "Repeated false reports",
                "user_facing_reason": "Repeated false reports",
            },
        )
        assert suspended.json()["sessions_revoked"] >= 2, suspended.text
        for session in (student, phone):
            for send in (h.native, h.web):
                assert (await send(session, "GET", "/auth/me")).status_code in {401, 403}
        assert (await h.native_login(student)).status_code in {401, 403}
