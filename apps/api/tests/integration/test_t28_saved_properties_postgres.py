"""Real restricted-role PostgreSQL integration tests for T-28 saved properties.

Covers the 0010 schema, forced RLS and least-privilege grants, the HTTP contract (idempotent
save/remove, uniform not-found, unavailable entries, detail-visibility parity), tenant role and
account-status restrictions, Web CSRF and native Bearer transports, private caching, concurrent
duplicate saves, the concurrency-safe 200-bookmark limit (including a race from exactly 199),
overlapping removals and saves, per-tenant lock independence and the single read snapshot.

Writes go only to the validated disposable database through the runtime role `dormiostay_app`.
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
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.security import hash_password
from app.db.models import (
    HostApplication,
    Location,
    Property,
    PropertyCategory,
    PropertyLocation,
    RoomConfiguration,
    User,
    UserSession,
)
from app.db.repositories import property_repo
from app.db.session import (
    create_engine,
    system_transaction,
    verified_read_snapshot,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.saved_property import SAVED_PROPERTY_LIMIT
from app.services import saved_property_service

pytestmark = pytest.mark.anyio

# Authorized loopback endpoints: the local T-28 disposable database and the CI service database.
_T28_TARGETS = {
    "dormiostay_t03_test_t28": 5433,
    "dormiostay_t03_test_reviews": 55439,
    "dormiostay_t03_test_ci": 5432,
}
_ORIGIN = "http://localhost:5173"
_NO_STORE = "private, no-store"
_PRIVATE_ADDRESS = "House 28, Hidden Lane, T28"
_DETAIL_KEYS = {"name", "slug", "location", "cover_image", "category_name", "amenities"}
_HIDDEN_STATUSES = ("draft", "pending_review", "changes_requested", "rejected", "suspended")


def _postgres_env_or_fail() -> tuple[str, str]:
    enabled = os.environ.get("T06_POSTGRES_TEST") == "1"
    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not enabled:
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    if not raw_url or not db_name:
        pytest.fail("T06_POSTGRES_TEST=1 requires TEST_DATABASE_URL and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    if db_name not in _T28_TARGETS or (
        validated.host,
        validated.port or 5432,
        validated.username,
    ) != ("127.0.0.1", _T28_TARGETS[db_name], "dormiostay_app"):
        pytest.fail("Unexpected T-28 runtime endpoint or login.")
    return str(validated.render_as_string(hide_password=False)), db_name


def _settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin=_ORIGIN,  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t28-pg-integration-csrf-secret-key-32chars",
        rate_limit_enabled=False,
    )


def _make_app(cfg: Settings) -> Any:
    app = create_app(cfg)
    app.dependency_overrides[get_settings] = lambda: cfg
    return app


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
            # The 0010 schema must be present (the runtime role cannot read alembic_version).
            assert await guard.scalar(
                text("SELECT to_regclass('public.saved_properties') IS NOT NULL")
            )
        yield factory
    finally:
        await engine.dispose()


async def _seed_user(
    factory: async_sessionmaker[AsyncSession],
    *,
    email: str,
    role: str,
    status: str = "active",
    verified: bool = True,
) -> User:
    async with system_transaction(factory) as session:
        user = User(
            id=uuid4(),
            email=email,
            password_hash=hash_password("StrongPassword!123"),
            role=role,
            status=status,
            email_verified_at=datetime.now(UTC) if verified else None,
        )
        session.add(user)
        await session.flush()
        await session.refresh(user)
        return user


async def _seed_session(
    factory: async_sessionmaker[AsyncSession], user: User, *, mfa: bool = False
) -> str:
    raw = f"t28-{user.role}-{uuid4().hex}"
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
    """Per-run isolated fixtures (unique e-mail addresses, names and slugs)."""

    def __init__(self, uid: str) -> None:
        self.uid = uid
        self.users: dict[str, User] = {}
        self.props: dict[str, Property] = {}
        self.bulk: list[Property] = []
        self.category_id: UUID | None = None
        self.locality_id: UUID | None = None


async def _seed_world(factory: async_sessionmaker[AsyncSession], *, bulk: int = 0) -> _World:
    uid = uuid4().hex[:10]
    world = _World(uid)
    specs = {
        "admin": ("admin", "active", True),
        "owner": ("owner", "active", True),
        "susp_owner": ("owner", "active", True),
        "tenant": ("tenant", "active", True),
        "tenant_b": ("tenant", "active", True),
        "unverified": ("tenant", "active", False),
        "suspended": ("tenant", "suspended", True),
        "banned": ("tenant", "banned", True),
    }
    for key, (role, status, verified) in specs.items():
        world.users[key] = await _seed_user(
            factory,
            email=f"t28-{key}-{uid}@example.com",
            role=role,
            status=status,
            verified=verified,
        )
    async with system_transaction(factory) as s:
        for key in ("owner", "susp_owner"):
            s.add(
                HostApplication(
                    id=uuid4(),
                    owner_id=world.users[key].id,
                    status="approved",
                    legal_name=f"T28 Legal {uid}",
                    contact_phone="+919800000028",
                    property_address="Owner private host address",
                )
            )
    admin = world.users["admin"]
    async with verified_transaction(factory, role="admin", user_id=admin.id) as s:
        category = PropertyCategory(id=uuid4(), name=f"T28 PG {uid}", is_active=True)
        locality = Location(
            id=uuid4(), name=f"T28 Tadong {uid}", type="neighbourhood", is_active=True
        )
        s.add_all([category, locality])
    world.category_id, world.locality_id = category.id, locality.id

    published = datetime.now(UTC) - timedelta(days=2)

    def make(key: str, owner: User, status: str) -> Property:
        return Property(
            id=uuid4(),
            owner_id=owner.id,
            name=f"T28 {key} {uid}",
            slug=f"t28-{key}-{uid}",
            category_id=category.id,
            description=f"Description for {key}",
            gender_policy="girls",
            status=status,
            verification_status="verified" if status == "approved" else "unverified",
            review_notes="Internal moderator note T28",
            published_at=published if status == "approved" else None,
            last_availability_update_at=published,
        )

    async with system_transaction(factory) as s:
        keys = [("a", "approved"), ("b", "approved"), ("c", "approved"), ("d", "approved")]
        keys += [(f"h-{st}", st) for st in _HIDDEN_STATUSES]
        for key, status in keys:
            world.props[key] = make(key, world.users["owner"], status)
        world.props["susp-owner"] = make("susp-owner", world.users["susp_owner"], "approved")
        world.bulk = [make(f"bulk{i:03d}", world.users["owner"], "approved") for i in range(bulk)]
        s.add_all([*world.props.values(), *world.bulk])
        await s.flush()
        for prop in world.props.values():
            s.add(
                PropertyLocation(
                    id=uuid4(),
                    property_id=prop.id,
                    location_id=locality.id,
                    private_full_address=_PRIVATE_ADDRESS,
                    public_address_text=f"Tadong area {uid}",
                    latitude=27.3157,
                    longitude=88.6023,
                    public_latitude=27.33,
                    public_longitude=88.62,
                    show_exact_location=False,
                    landmark="Near the T28 gate",
                )
            )
            s.add(
                RoomConfiguration(
                    id=uuid4(),
                    property_id=prop.id,
                    sharing_type="double",
                    monthly_rent=7000,
                    security_deposit=14000,
                    total_beds=4,
                    available_beds=2,
                    is_active=True,
                )
            )
    return world


async def _set_listing_status(
    factory: async_sessionmaker[AsyncSession], world: _World, prop: Property, status: str
) -> None:
    async with verified_transaction(factory, role="admin", user_id=world.users["admin"].id) as s:
        await s.execute(
            text("UPDATE public.properties SET status = :st WHERE id = :pid"),
            {"st": status, "pid": prop.id},
        )


async def _set_user_status(
    factory: async_sessionmaker[AsyncSession], user: User, status: str
) -> None:
    async with system_transaction(factory) as s:
        row = await s.get(User, user.id)
        assert row is not None
        row.status = status


async def _saved_ids(factory: async_sessionmaker[AsyncSession], user: User) -> list[UUID]:
    """Independent committed read of a tenant's bookmarks under that tenant's own context."""
    async with verified_transaction(factory, role="tenant", user_id=user.id) as s:
        rows = await s.execute(
            text(
                "SELECT property_id FROM public.saved_properties WHERE user_id = :u "
                "ORDER BY saved_at DESC, property_id ASC"
            ),
            {"u": user.id},
        )
        return [r[0] for r in rows.all()]


async def _bulk_save(
    factory: async_sessionmaker[AsyncSession], user: User, props: list[Property]
) -> None:
    async with verified_transaction(factory, role="tenant", user_id=user.id) as s:
        await s.execute(
            text(
                "INSERT INTO public.saved_properties (user_id, property_id) "
                "SELECT CAST(:u AS uuid), unnest(CAST(:ids AS uuid[]))"
            ),
            {"u": str(user.id), "ids": [str(p.id) for p in props]},
        )


def _web(client: httpx.AsyncClient, token: str, cfg: Settings) -> dict[str, str]:
    client.cookies.set(cfg.session_cookie_name, token)
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    return {
        "Origin": _ORIGIN,
        "X-CSRF-Token": generate_session_csrf_token(token_hash, get_csrf_signing_key(cfg)),
    }


def _client(app: Any, *, https: bool = False) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="https://localhost" if https else "http://localhost",
    )


def _error(res: httpx.Response) -> tuple[int, str, str]:
    body = res.json()["error"]
    return res.status_code, body["code"], body["message"]


async def _activity(factory: async_sessionmaker[AsyncSession], token: str) -> datetime:
    async with system_transaction(factory) as s:
        value = await s.scalar(
            text("SELECT last_activity_at FROM public.user_sessions WHERE token_hash = :h"),
            {"h": hashlib.sha256(token.encode()).hexdigest()},
        )
    assert isinstance(value, datetime)
    return value


async def test_t28_01_schema_rls_catalog_and_least_privilege_grants() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory, factory() as s:
        cols = (
            await s.execute(
                text(
                    "SELECT column_name, data_type, is_nullable, column_default "
                    "FROM information_schema.columns WHERE table_schema = 'public' "
                    "AND table_name = 'saved_properties' ORDER BY ordinal_position"
                )
            )
        ).all()
        assert [(c[0], c[1], c[2]) for c in cols] == [
            ("user_id", "uuid", "NO"),
            ("property_id", "uuid", "NO"),
            ("saved_at", "timestamp with time zone", "NO"),
        ]
        assert cols[2][3] == "now()"

        constraints = {
            row[0]: row[1]
            for row in (
                await s.execute(
                    text(
                        "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint "
                        "WHERE conrelid = 'public.saved_properties'::regclass AND contype <> 'n'"
                    )
                )
            ).all()
        }
        assert constraints == {
            "pk_saved_properties": "PRIMARY KEY (user_id, property_id)",
            "fk_saved_properties_user_id_users": (
                "FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE"
            ),
            "fk_saved_properties_property_id_properties": (
                "FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE"
            ),
        }
        indexes = {
            row[0]: row[1]
            for row in (
                await s.execute(
                    text(
                        "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' "
                        "AND tablename = 'saved_properties'"
                    )
                )
            ).all()
        }
        assert set(indexes) == {"pk_saved_properties", "ix_saved_properties_property_id"}
        assert indexes["ix_saved_properties_property_id"].endswith("(property_id)")

        rls = (
            await s.execute(
                text(
                    "SELECT relrowsecurity, relforcerowsecurity FROM pg_class "
                    "WHERE oid = 'public.saved_properties'::regclass"
                )
            )
        ).one()
        assert tuple(rls) == (True, True)
        policies = {
            row[0]: (row[1], row[2], row[3], row[4])
            for row in (
                await s.execute(
                    text(
                        "SELECT policyname, cmd, permissive, qual, with_check FROM pg_policies "
                        "WHERE schemaname = 'public' AND tablename = 'saved_properties'"
                    )
                )
            ).all()
        }
        assert {name: p[0] for name, p in policies.items()} == {
            "saved_properties_select": "SELECT",
            "saved_properties_insert": "INSERT",
            "saved_properties_delete": "DELETE",
        }
        assert all(p[1] == "PERMISSIVE" for p in policies.values())
        for name in ("saved_properties_select", "saved_properties_delete"):
            qual = policies[name][2]
            assert "'tenant'" in qual and "dormiostay_current_user_id()" in qual
            assert "'admin'" not in qual and "'system'" not in qual
        check = policies["saved_properties_insert"][3]
        assert "'tenant'" in check and "'active'" in check and "'approved'" in check
        assert "dormiostay_is_eligible_owner" in check
        assert "'admin'" not in check and "'system'" not in check

        def priv(column: str | None, action: str) -> Any:
            if column is None:
                sql = "SELECT has_table_privilege('dormiostay_app', 'public.saved_properties', :a)"
                return s.scalar(text(sql), {"a": action})
            sql = "SELECT has_column_privilege('dormiostay_app', 'public.saved_properties', :c, :a)"
            return s.scalar(text(sql), {"c": column, "a": action})

        assert await priv(None, "SELECT") and await priv(None, "DELETE")
        for denied in ("UPDATE", "TRUNCATE", "REFERENCES", "TRIGGER", "INSERT"):
            assert not await priv(None, denied), denied
        assert await priv("user_id", "INSERT") and await priv("property_id", "INSERT")
        assert not await priv("saved_at", "INSERT")
        for column in ("user_id", "property_id", "saved_at"):
            assert not await priv(column, "UPDATE"), column
        # No grant beyond the runtime role: PUBLIC holds nothing on the table.
        public_acl = await s.scalar(
            text(
                "SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a WHERE "
                "c.oid = 'public.saved_properties'::regclass AND a.grantee = 0"
            )
        )
        assert public_acl == 0
        grantees = set(
            (
                await s.scalars(
                    text(
                        "SELECT DISTINCT grantee FROM information_schema.role_table_grants "
                        "WHERE table_schema = 'public' AND table_name = 'saved_properties' "
                        "AND grantee <> (SELECT tableowner FROM pg_tables "
                        "WHERE schemaname = 'public' AND tablename = 'saved_properties')"
                    )
                )
            ).all()
        )
        assert grantees == {"dormiostay_app"}


async def test_t28_02_direct_rls_cross_account_context_and_status_isolation() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world = await _seed_world(factory)
        tenant, tenant_b = world.users["tenant"], world.users["tenant_b"]
        visible, other, hidden = world.props["a"], world.props["b"], world.props["h-draft"]
        insert_sql = text(
            "INSERT INTO public.saved_properties (user_id, property_id) VALUES (:u, :p)"
        )

        async def denied(role: str | None, user_id: str | None, user: UUID, prop: UUID) -> None:
            with pytest.raises(DBAPIError) as exc:
                async with factory() as s, s.begin():
                    if role is not None:
                        await s.execute(
                            text(
                                "SELECT set_config('app.user_id', :u, true), "
                                "set_config('app.role', :r, true)"
                            ),
                            {"u": user_id or "", "r": role},
                        )
                    await s.execute(insert_sql, {"u": user, "p": prop})
            assert getattr(exc.value.orig, "sqlstate", None) == "42501", (role, user_id)

        # Own insert of a publicly visible listing succeeds under the tenant context.
        await _bulk_save(factory, tenant, [visible])
        await _bulk_save(factory, tenant_b, [other])
        # Cross-account insert, hidden listings and ineligible owners are rejected by RLS.
        await denied("tenant", str(tenant.id), tenant_b.id, visible.id)
        await denied("tenant", str(tenant.id), tenant.id, hidden.id)
        await denied("tenant", str(tenant.id), tenant.id, world.props["h-suspended"].id)
        # Missing, empty, malformed and non-tenant contexts fail closed.
        await denied(None, None, tenant.id, visible.id)
        await denied("tenant", "", tenant.id, visible.id)
        await denied("tenant", "not-a-uuid", tenant.id, visible.id)
        for role in ("guest", "owner", "account", "admin", "system", "worker"):
            await denied(role, str(tenant.id), tenant.id, world.props["c"].id)
        # A forged tenant context for an Owner, suspended or banned account is rejected.
        for key in ("owner", "suspended", "banned"):
            user = world.users[key]
            await denied("tenant", str(user.id), user.id, world.props["c"].id)

        async def visible_rows(role: str | None, user_id: str | None) -> list[tuple[Any, ...]]:
            async with factory() as s, s.begin():
                if role is not None:
                    await s.execute(
                        text(
                            "SELECT set_config('app.user_id', :u, true), "
                            "set_config('app.role', :r, true)"
                        ),
                        {"u": user_id or "", "r": role},
                    )
                rows = await s.execute(
                    text("SELECT user_id, property_id FROM public.saved_properties")
                )
                return [tuple(r) for r in rows.all()]

        # Each tenant reads only its own rows even with an unfiltered statement.
        assert {r[0] for r in await visible_rows("tenant", str(tenant.id))} == {tenant.id}
        assert {r[0] for r in await visible_rows("tenant", str(tenant_b.id))} == {tenant_b.id}
        contexts: list[tuple[str | None, str | None]] = [
            (None, None),
            ("tenant", ""),
            ("tenant", "not-a-uuid"),
            ("guest", ""),
            ("system", ""),
            ("worker", ""),
            ("admin", str(world.users["admin"].id)),
            ("owner", str(world.users["owner"].id)),
            ("account", str(tenant.id)),
        ]
        for ctx_role, ctx_uid in contexts:
            assert await visible_rows(ctx_role, ctx_uid) == [], (ctx_role, ctx_uid)

        # Cross-account delete affects nothing; UPDATE and TRUNCATE are not granted at all.
        async with verified_transaction(factory, role="tenant", user_id=tenant.id) as s:
            gone = await s.execute(
                text("DELETE FROM public.saved_properties WHERE user_id = :u"), {"u": tenant_b.id}
            )
            assert getattr(gone, "rowcount", None) == 0
        for statement in (
            f"UPDATE public.saved_properties SET saved_at = now() WHERE user_id = '{tenant.id}'",
            "TRUNCATE public.saved_properties",
        ):
            with pytest.raises(DBAPIError) as exc:
                async with verified_transaction(factory, role="tenant", user_id=tenant.id) as s:
                    await s.execute(text(statement))
            assert getattr(exc.value.orig, "sqlstate", None) == "42501", statement
        assert await _saved_ids(factory, tenant) == [visible.id]
        assert await _saved_ids(factory, tenant_b) == [other.id]
        # The owner can still delete their own row directly.
        async with verified_transaction(factory, role="tenant", user_id=tenant_b.id) as s:
            gone = await s.execute(
                text("DELETE FROM public.saved_properties WHERE property_id = :p"), {"p": other.id}
            )
            assert getattr(gone, "rowcount", None) == 1
        assert await _saved_ids(factory, tenant_b) == []


async def test_t28_03_save_list_remove_idempotency_unavailable_and_detail_parity(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # At 0010 only the later rating aggregate is absent. Keep detail visibility real.
    monkeypatch.setattr(property_repo, "get_detail_rating", AsyncMock(return_value=(None, 0)))
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world = await _seed_world(factory)
        cfg = _settings(db_url)
        app = _make_app(cfg)
        # D1: an active tenant whose e-mail is not yet verified may save.
        tenant = world.users["unverified"]
        token = await _seed_session(factory, tenant)
        a, b, c = world.props["a"], world.props["b"], world.props["c"]
        async with _client(app) as client:
            headers = _web(client, token, cfg)

            async def listing() -> dict[str, Any]:
                res = await client.get("/api/v1/saved")
                assert res.status_code == 200, res.text
                assert res.headers["cache-control"] == _NO_STORE
                body: dict[str, Any] = res.json()
                assert body["total"] == len(body["items"])
                assert body["limit"] == SAVED_PROPERTY_LIMIT
                return body

            assert await listing() == {"items": [], "total": 0, "limit": SAVED_PROPERTY_LIMIT}
            for prop in (a, b, c):
                for _ in range(2):  # repeated saves are successful no-ops
                    res = await client.post(f"/api/v1/saved/{prop.id}", headers=headers)
                    assert res.status_code == 204, res.text
                    assert res.content == b""
                    assert res.headers["cache-control"] == _NO_STORE
            assert await _saved_ids(factory, tenant) == [c.id, b.id, a.id]

            body = await listing()
            assert [i["property_id"] for i in body["items"]] == [str(c.id), str(b.id), str(a.id)]
            stamps = [datetime.fromisoformat(i["saved_at"]) for i in body["items"]]
            assert stamps == sorted(stamps, reverse=True)
            first = body["items"][0]
            assert first["available"] is True
            card = first["property"]
            assert card["slug"] == c.slug and card["name"] == c.name
            assert card["category_name"] == f"T28 PG {world.uid}"
            assert card["starting_monthly_rent"] == 7000
            assert card["location"]["public_address_text"] == f"Tadong area {world.uid}"
            assert _PRIVATE_ADDRESS not in str(body) and "owner_id" not in str(body)
            assert "review_notes" not in str(body) and "Internal moderator" not in str(body)

            # Uniform not-found for unknown, hidden, ineligible-owner and malformed ids.
            expected = (404, "PROPERTY_NOT_FOUND", "Property not found.")
            targets = [str(uuid4()), "not-a-uuid", str(world.props["susp-owner"].id)]
            await _set_user_status(factory, world.users["susp_owner"], "suspended")
            targets += [str(world.props[f"h-{st}"].id) for st in _HIDDEN_STATUSES]
            for target in targets:
                res = await client.post(f"/api/v1/saved/{target}", headers=headers)
                assert _error(res) == expected, target
                assert res.headers["cache-control"] == _NO_STORE
            assert len(await _saved_ids(factory, tenant)) == 3

            # A saved listing that becomes unavailable: no detail fields, no POST bypass,
            # removal still possible; availability matches the public detail page exactly.
            await _set_listing_status(factory, world, b, "suspended")
            body = await listing()
            entry = next(i for i in body["items"] if i["property_id"] == str(b.id))
            assert entry == {
                "property_id": str(b.id),
                "saved_at": entry["saved_at"],
                "available": False,
                "property": None,
            }
            assert b.slug not in str(body) and b.name not in str(body)
            assert body["total"] == 3
            res = await client.post(f"/api/v1/saved/{b.id}", headers=headers)
            assert _error(res) == expected
            for prop in (a, b, c):
                detail = await client.get(f"/api/v1/properties/{prop.slug}")
                item = next(i for i in body["items"] if i["property_id"] == str(prop.id))
                assert (detail.status_code == 200) is item["available"], prop.slug

            # Owner eligibility parity: a suspended Owner's saved listing turns unavailable.
            await _bulk_save(factory, tenant, [world.props["d"]])
            await _set_user_status(factory, world.users["owner"], "suspended")
            body = await listing()
            assert [i["available"] for i in body["items"]] == [False, False, False, False]
            assert all(i["property"] is None for i in body["items"])
            for prop in (a, c, world.props["d"]):
                assert (await client.get(f"/api/v1/properties/{prop.slug}")).status_code == 404
            await _set_user_status(factory, world.users["owner"], "active")
            body = await listing()
            avail = {i["property_id"]: i["available"] for i in body["items"]}
            assert avail == {
                str(a.id): True,
                str(b.id): False,
                str(c.id): True,
                str(world.props["d"].id): True,
            }

            # Removal: unavailable entries and repeated deletes succeed; unknown ids too.
            for doomed in (b.id, b.id, uuid4(), a.id):
                res = await client.delete(f"/api/v1/saved/{doomed}", headers=headers)
                assert res.status_code == 204, res.text
                assert res.headers["cache-control"] == _NO_STORE
            res = await client.delete("/api/v1/saved/not-a-uuid", headers=headers)
            assert _error(res) == expected
            assert await _saved_ids(factory, tenant) == [world.props["d"].id, c.id]
            body = await listing()
            assert body["total"] == 2

            # A removed listing can be saved again once it is publicly visible again.
            await _set_listing_status(factory, world, b, "approved")
            assert (await client.post(f"/api/v1/saved/{b.id}", headers=headers)).status_code == 204
            assert (await _saved_ids(factory, tenant))[0] == b.id


async def test_t28_04_roles_status_csrf_bearer_mixed_credentials_and_cache() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world = await _seed_world(factory)
        cfg = _settings(db_url)
        app = _make_app(cfg)
        prop = world.props["a"]
        tenant = world.users["tenant"]
        tokens = {
            key: await _seed_session(factory, world.users[key])
            for key in ("tenant", "owner", "suspended", "banned")
        }
        tokens["admin"] = await _seed_session(factory, world.users["admin"], mfa=True)
        url = f"/api/v1/saved/{prop.id}"

        async with _client(app) as client:
            # Guests: 401 on every endpoint, still private and uncached.
            for method in ("GET", "POST", "DELETE"):
                target = "/api/v1/saved" if method == "GET" else url
                res = await client.request(method, target, headers={"Origin": _ORIGIN})
                assert res.status_code in (401, 403), (method, res.text)
                assert res.headers["cache-control"] == _NO_STORE

            # Owners, Admins, suspended and banned accounts never gain saving privileges.
            for key, code in (
                ("owner", "FORBIDDEN_ROLE"),
                ("admin", "FORBIDDEN_ROLE"),
                ("suspended", "ACCOUNT_DISABLED"),
                ("banned", "ACCOUNT_DISABLED"),
            ):
                client.cookies.clear()
                headers = _web(client, tokens[key], cfg)
                for method in ("GET", "POST", "DELETE"):
                    target = "/api/v1/saved" if method == "GET" else url
                    res = await client.request(method, target, headers=headers)
                    assert res.status_code == 403, (key, method, res.text)
                    assert res.json()["error"]["code"] == code, (key, method)
                    assert res.headers["cache-control"] == _NO_STORE
            client.cookies.clear()

            # Web CSRF: missing token or a foreign Origin is rejected before session activity.
            headers = _web(client, tokens["tenant"], cfg)
            before = await _activity(factory, tokens["tenant"])
            for bad in (
                {"Origin": _ORIGIN},
                {"Origin": "https://evil.example", "X-CSRF-Token": headers["X-CSRF-Token"]},
                {"X-CSRF-Token": headers["X-CSRF-Token"]},
                {"Origin": _ORIGIN, "X-CSRF-Token": "sess.1.2.3"},
            ):
                for method in ("POST", "DELETE"):
                    res = await client.request(method, url, headers=bad)
                    assert res.status_code == 403, (bad, res.text)
                    assert res.headers["cache-control"] == _NO_STORE
            assert await _activity(factory, tokens["tenant"]) == before
            assert await _saved_ids(factory, tenant) == []
            res = await client.post(url, headers=headers)
            assert res.status_code == 204, res.text
            assert await _activity(factory, tokens["tenant"]) > before

            # Mixed credentials: cookie plus any Authorization header never falls back.
            for auth in (f"Bearer {tokens['tenant']}", "Bearer not-a-session", "Basic abc"):
                for method in ("GET", "POST", "DELETE"):
                    target = "/api/v1/saved" if method == "GET" else url
                    res = await client.request(
                        method, target, headers={**headers, "Authorization": auth}
                    )
                    assert _error(res)[:2] == (400, "AMBIGUOUS_CREDENTIALS"), (auth, method)
                    assert res.headers["cache-control"] == _NO_STORE
            assert await _saved_ids(factory, tenant) == [prop.id]
            client.cookies.clear()

            # Native Bearer over plain HTTP is refused.
            res = await client.post(url, headers={"Authorization": f"Bearer {tokens['tenant']}"})
            assert _error(res)[:2] == (403, "INSECURE_TRANSPORT")

        # Native transport: validated cookie-free HTTPS Bearer, exempt from browser CSRF.
        async with _client(app, https=True) as native:
            bearer = {"Authorization": f"Bearer {tokens['tenant']}"}
            other = world.props["b"]
            res = await native.post(f"/api/v1/saved/{other.id}", headers=bearer)
            assert res.status_code == 204, res.text
            assert res.headers["cache-control"] == _NO_STORE
            res = await native.get("/api/v1/saved", headers=bearer)
            assert res.status_code == 200 and res.headers["cache-control"] == _NO_STORE
            assert [i["property_id"] for i in res.json()["items"]] == [str(other.id), str(prop.id)]
            res = await native.delete(f"/api/v1/saved/{other.id}", headers=bearer)
            assert res.status_code == 204
            for bad_auth in ("Bearer not-a-session", "Bearer ", "Token abc"):
                res = await native.post(url, headers={"Authorization": bad_auth})
                assert res.status_code == 401, (bad_auth, res.text)
                assert res.headers["cache-control"] == _NO_STORE
            res = await native.post(url, headers={"Authorization": f"Bearer {tokens['owner']}"})
            assert _error(res)[:2] == (403, "FORBIDDEN_ROLE")
            res = await native.get(
                "/api/v1/saved", headers={"Authorization": f"Bearer {tokens['suspended']}"}
            )
            assert _error(res)[:2] == (403, "ACCOUNT_DISABLED")
        assert await _saved_ids(factory, tenant) == [prop.id]

        # A revoked session immediately loses access.
        async with system_transaction(factory) as s:
            await s.execute(
                text("UPDATE public.user_sessions SET revoked_at = now() WHERE token_hash = :h"),
                {"h": hashlib.sha256(tokens["tenant"].encode()).hexdigest()},
            )
        async with _client(app) as client:
            headers = _web(client, tokens["tenant"], cfg)
            res = await client.get("/api/v1/saved")
            assert res.status_code == 401 and res.headers["cache-control"] == _NO_STORE

        # With AUTH-02 closed the routes do not exist (and stay uncached).
        closed = create_app(
            Settings(  # type: ignore[call-arg]
                _env_file=None,
                app_env="development",
                database_url=db_url,
                frontend_origin=_ORIGIN,  # type: ignore[arg-type]
                auth_endpoints_enabled=False,
            )
        )
        async with _client(closed) as client:
            for method, target in (("GET", "/api/v1/saved"), ("POST", url), ("DELETE", url)):
                res = await client.request(method, target)
                assert res.status_code == 404 and res.headers["cache-control"] == _NO_STORE
            spec = (await client.get("/openapi.json")).json()
            assert not any(path.startswith("/api/v1/saved") for path in spec["paths"])


async def _advisory_waiters(factory: async_sessionmaker[AsyncSession], user: User) -> int:
    async with factory() as s:
        return int(
            await s.scalar(
                text(
                    "WITH k AS (SELECT hashtext(:key)::bigint AS v) "
                    "SELECT count(*) FROM pg_locks, k WHERE locktype = 'advisory' "
                    "AND NOT granted AND database = (SELECT oid FROM pg_database "
                    "WHERE datname = current_database()) "
                    "AND classid::bigint = ((k.v >> 32) & 4294967295) "
                    "AND objid::bigint = (k.v & 4294967295)"
                ),
                {"key": f"saved_properties:{user.id}"},
            )
            or 0
        )


async def _contend(
    factory: async_sessionmaker[AsyncSession],
    user: User,
    requests: list[Any],
) -> list[httpx.Response]:
    """Hold the tenant's save lock until every request is queued on it, then release it.

    This makes the race deterministic: all requests have passed authentication and the
    visibility check and are contending for the same serialization point at once.
    """
    async with verified_transaction(factory, role="tenant", user_id=user.id) as holder:
        await holder.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
            {"key": f"saved_properties:{user.id}"},
        )
        tasks = [asyncio.create_task(req) for req in requests]
        deadline = time.monotonic() + 20
        while await _advisory_waiters(factory, user) < len(tasks):
            if time.monotonic() > deadline or any(t.done() for t in tasks):
                for t in tasks:
                    t.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
                pytest.fail("Saves did not all queue on the tenant serialization lock.")
            await asyncio.sleep(0.02)
    return list(await asyncio.wait_for(asyncio.gather(*tasks), timeout=30))


async def test_t28_05_concurrent_duplicates_and_limit_enforcement() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world = await _seed_world(factory, bulk=SAVED_PROPERTY_LIMIT + 5)
        cfg = _settings(db_url)
        app = _make_app(cfg)
        tenant = world.users["tenant"]
        token = await _seed_session(factory, tenant)
        async with _client(app) as client:
            headers = _web(client, token, cfg)
            target = world.props["a"]

            # Duplicate saves of one listing, all queued at once: every one succeeds, one row.
            dupes = [client.post(f"/api/v1/saved/{target.id}", headers=headers) for _ in range(8)]
            results = await _contend(factory, tenant, dupes)
            assert [r.status_code for r in results] == [204] * 8
            assert await _saved_ids(factory, tenant) == [target.id]
            # An uncoordinated burst is also harmless.
            burst = await asyncio.gather(
                *(client.post(f"/api/v1/saved/{target.id}", headers=headers) for _ in range(10))
            )
            assert {r.status_code for r in burst} == {204}
            assert await _saved_ids(factory, tenant) == [target.id]

            # Fill to two below the limit, then race five new saves: exactly two succeed.
            await _bulk_save(factory, tenant, world.bulk[: SAVED_PROPERTY_LIMIT - 3])
            assert len(await _saved_ids(factory, tenant)) == SAVED_PROPERTY_LIMIT - 2
            racers = world.bulk[SAVED_PROPERTY_LIMIT - 3 : SAVED_PROPERTY_LIMIT + 2]
            results = await _contend(
                factory,
                tenant,
                [client.post(f"/api/v1/saved/{p.id}", headers=headers) for p in racers],
            )
            codes = sorted(r.status_code for r in results)
            assert codes == [204, 204, 409, 409, 409]
            limited = [r for r in results if r.status_code == 409]
            for res in limited:
                status, code, message = _error(res)
                assert code == "SAVED_LIMIT_REACHED"
                assert "200" in message
                assert res.headers["cache-control"] == _NO_STORE
            saved = await _saved_ids(factory, tenant)
            assert len(saved) == SAVED_PROPERTY_LIMIT
            assert len(set(saved)) == SAVED_PROPERTY_LIMIT

            # At the limit: an existing save stays an idempotent success, a new one is refused.
            assert (
                await client.post(f"/api/v1/saved/{target.id}", headers=headers)
            ).status_code == 204
            extra = world.bulk[-1]
            res = await client.post(f"/api/v1/saved/{extra.id}", headers=headers)
            assert _error(res)[:2] == (409, "SAVED_LIMIT_REACHED")
            # A hidden listing still answers the uniform 404 at the limit (no limit oracle).
            res = await client.post(f"/api/v1/saved/{world.props['h-draft'].id}", headers=headers)
            assert _error(res)[:2] == (404, "PROPERTY_NOT_FOUND")
            res = await client.get("/api/v1/saved")
            assert res.status_code == 200
            assert res.json()["total"] == SAVED_PROPERTY_LIMIT
            assert len(res.json()["items"]) == SAVED_PROPERTY_LIMIT  # never truncated

            # Removing one frees exactly one slot.
            assert (
                await client.delete(f"/api/v1/saved/{target.id}", headers=headers)
            ).status_code == 204
            assert (
                await client.post(f"/api/v1/saved/{extra.id}", headers=headers)
            ).status_code == 204
            res = await client.post(f"/api/v1/saved/{target.id}", headers=headers)
            assert _error(res)[:2] == (409, "SAVED_LIMIT_REACHED")
            assert len(await _saved_ids(factory, tenant)) == SAVED_PROPERTY_LIMIT

        # Another tenant's limit is independent.
        other = world.users["tenant_b"]
        other_token = await _seed_session(factory, other)
        async with _client(app) as client:
            headers = _web(client, other_token, cfg)
            res = await client.post(f"/api/v1/saved/{world.bulk[0].id}", headers=headers)
            assert res.status_code == 204
        assert await _saved_ids(factory, other) == [world.bulk[0].id]


async def test_t28_06_read_snapshot_consistency_ordering_and_totals() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world = await _seed_world(factory)
        tenant = world.users["tenant"]
        a, b, c, d = (world.props[k] for k in ("a", "b", "c", "d"))
        # Two saves in one transaction share saved_at: the tie breaks on property id.
        await _bulk_save(factory, tenant, [a, b])
        await _bulk_save(factory, tenant, [c])
        tied = sorted([a.id, b.id])
        expected_order = [c.id, *tied]

        async with verified_read_snapshot(factory, tenant.id, "tenant") as snap:
            before = await saved_property_service.list_saved_properties(snap, tenant)
            assert [i.property_id for i in before.items] == expected_order
            assert before.total == 3 and all(i.available for i in before.items)
            # Commits made while the snapshot is open: a new bookmark and a hidden listing.
            await _bulk_save(factory, tenant, [d])
            await _set_listing_status(factory, world, c, "suspended")
            again = await saved_property_service.list_saved_properties(snap, tenant)
            assert again == before
        with pytest.raises(DBAPIError):  # the snapshot is read-only
            async with verified_read_snapshot(factory, tenant.id, "tenant") as snap:
                await snap.execute(
                    text("DELETE FROM public.saved_properties WHERE user_id = :u"),
                    {"u": tenant.id},
                )

        async with verified_read_snapshot(factory, tenant.id, "tenant") as snap:
            after = await saved_property_service.list_saved_properties(snap, tenant)
        assert [i.property_id for i in after.items] == [d.id, c.id, *tied]
        assert [i.available for i in after.items] == [True, False, True, True]
        assert after.items[1].property is None
        assert after.total == 4
        # The tenant identity of the snapshot governs RLS: another tenant sees nothing.
        async with verified_read_snapshot(factory, world.users["tenant_b"].id, "tenant") as snap:
            empty = await saved_property_service.list_saved_properties(
                snap, world.users["tenant_b"]
            )
        assert empty.items == [] and empty.total == 0


class _Rollback(Exception):
    """Raised inside a transaction context to roll it back deliberately."""


async def _lock_holders(factory: async_sessionmaker[AsyncSession], user: User) -> int:
    """Granted holders of one tenant's save lock (0 or 1)."""
    async with factory() as s:
        return int(
            await s.scalar(
                text(
                    "WITH k AS (SELECT hashtext(:key)::bigint AS v) "
                    "SELECT count(*) FROM pg_locks, k WHERE locktype = 'advisory' "
                    "AND granted AND database = (SELECT oid FROM pg_database "
                    "WHERE datname = current_database()) "
                    "AND classid::bigint = ((k.v >> 32) & 4294967295) "
                    "AND objid::bigint = (k.v & 4294967295)"
                ),
                {"key": f"saved_properties:{user.id}"},
            )
            or 0
        )


async def _await_queued(
    factory: async_sessionmaker[AsyncSession], user: User, tasks: list[asyncio.Task[Any]]
) -> None:
    """Bounded wait until every task is blocked on the tenant's save lock (none finished)."""
    deadline = time.monotonic() + 20
    while await _advisory_waiters(factory, user) < len(tasks):
        if time.monotonic() > deadline or any(t.done() for t in tasks):
            for t in tasks:
                t.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            pytest.fail("Saves did not all queue on the tenant serialization lock.")
        await asyncio.sleep(0.02)


async def _hold_lock(session: AsyncSession, user: User) -> None:
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
        {"key": f"saved_properties:{user.id}"},
    )


async def test_t28_07_concurrent_saves_starting_at_exactly_199() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world = await _seed_world(factory, bulk=SAVED_PROPERTY_LIMIT + 5)
        cfg = _settings(db_url)
        app = _make_app(cfg)
        tenant = world.users["tenant"]
        token = await _seed_session(factory, tenant)
        await _bulk_save(factory, tenant, world.bulk[: SAVED_PROPERTY_LIMIT - 1])
        before = await _saved_ids(factory, tenant)
        assert len(before) == SAVED_PROPERTY_LIMIT - 1 == 199
        existing = world.bulk[0]
        newcomers = world.bulk[SAVED_PROPERTY_LIMIT - 1 : SAVED_PROPERTY_LIMIT + 4]
        assert len(newcomers) == 5 and not {p.id for p in newcomers} & set(before)

        async with _client(app) as client:
            headers = _web(client, token, cfg)
            # Five new saves and a re-save of an existing bookmark, all queued at once on the
            # tenant lock with 199 saved: exactly one new save takes the last slot.
            requests = [client.post(f"/api/v1/saved/{p.id}", headers=headers) for p in newcomers]
            requests.append(client.post(f"/api/v1/saved/{existing.id}", headers=headers))
            results = await _contend(factory, tenant, requests)

        new_results, existing_result = results[:-1], results[-1]
        assert existing_result.status_code == 204  # idempotent, whatever the order
        assert sorted(r.status_code for r in new_results) == [204, 409, 409, 409, 409]
        for res in new_results:
            if res.status_code == 409:
                assert _error(res)[:2] == (409, "SAVED_LIMIT_REACHED")
                assert res.headers["cache-control"] == _NO_STORE
        winner = next(
            p for p, r in zip(newcomers, new_results, strict=True) if r.status_code == 204
        )
        after = await _saved_ids(factory, tenant)
        assert len(after) == SAVED_PROPERTY_LIMIT and len(set(after)) == SAVED_PROPERTY_LIMIT
        assert set(after) == {*before, winner.id}
        # Every queued request reached the lock and none is still waiting.
        assert await _advisory_waiters(factory, tenant) == 0


async def test_t28_08_overlapping_delete_and_save_at_the_limit() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world = await _seed_world(factory, bulk=SAVED_PROPERTY_LIMIT + 5)
        cfg = _settings(db_url)
        app = _make_app(cfg)
        tenant = world.users["tenant"]
        token = await _seed_session(factory, tenant)
        await _bulk_save(factory, tenant, world.bulk[:SAVED_PROPERTY_LIMIT])
        assert len(await _saved_ids(factory, tenant)) == SAVED_PROPERTY_LIMIT
        x, y, z = world.bulk[SAVED_PROPERTY_LIMIT : SAVED_PROPERTY_LIMIT + 3]

        async with _client(app) as client:
            headers = _web(client, token, cfg)

            # 1. A save queued behind the tenant lock at the limit; a removal is not serialized
            #    by that lock, completes and commits meanwhile; the save then sees the freed slot.
            freed = world.bulk[0]
            async with verified_transaction(factory, role="tenant", user_id=tenant.id) as holder:
                await _hold_lock(holder, tenant)
                save_x = asyncio.create_task(client.post(f"/api/v1/saved/{x.id}", headers=headers))
                await _await_queued(factory, tenant, [save_x])
                removal = await asyncio.wait_for(
                    client.delete(f"/api/v1/saved/{freed.id}", headers=headers), timeout=10
                )
                assert removal.status_code == 204
                assert not save_x.done()  # still waiting for the lock
            assert (await asyncio.wait_for(save_x, timeout=10)).status_code == 204
            ids = await _saved_ids(factory, tenant)
            assert len(ids) == SAVED_PROPERTY_LIMIT and x.id in ids and freed.id not in ids

            # 2. A removal still uncommitted when a save is evaluated: the save is refused (an
            #    uncommitted removal never frees a slot); rolling the removal back keeps 200.
            victim = world.bulk[1]
            pending = verified_transaction(factory, role="tenant", user_id=tenant.id)
            with pytest.raises(_Rollback):
                async with pending as remover:
                    deleted = await remover.execute(
                        text(
                            "DELETE FROM public.saved_properties "
                            "WHERE user_id = :u AND property_id = :p"
                        ),
                        {"u": tenant.id, "p": victim.id},
                    )
                    assert getattr(deleted, "rowcount", 0) == 1
                    res = await asyncio.wait_for(
                        client.post(f"/api/v1/saved/{y.id}", headers=headers), timeout=10
                    )
                    assert _error(res)[:2] == (409, "SAVED_LIMIT_REACHED")
                    raise _Rollback
            ids = await _saved_ids(factory, tenant)
            assert len(ids) == SAVED_PROPERTY_LIMIT and victim.id in ids and y.id not in ids
            # Once a removal commits, the next save succeeds.
            assert (
                await client.delete(f"/api/v1/saved/{victim.id}", headers=headers)
            ).status_code == 204
            assert (await client.post(f"/api/v1/saved/{y.id}", headers=headers)).status_code == 204

            # 3. The same listing: a save holding the lock with its insert uncommitted, and a
            #    removal of that listing meanwhile. Neither blocks or fails; the outcome follows
            #    commit order (the removal saw no committed row, so the committed save stands).
            room = world.bulk[2]
            assert (
                await client.delete(f"/api/v1/saved/{room.id}", headers=headers)
            ).status_code == 204
            async with verified_transaction(factory, role="tenant", user_id=tenant.id) as saver:
                await saved_property_service.save_property(saver, tenant, z.id)
                assert await _lock_holders(factory, tenant) == 1
                overlap = await asyncio.wait_for(
                    client.delete(f"/api/v1/saved/{z.id}", headers=headers), timeout=10
                )
                assert overlap.status_code == 204
            ids = await _saved_ids(factory, tenant)
            assert z.id in ids
            # A removal after the save committed removes it.
            assert (
                await client.delete(f"/api/v1/saved/{z.id}", headers=headers)
            ).status_code == 204
            ids = await _saved_ids(factory, tenant)
            assert z.id not in ids and len(ids) == SAVED_PROPERTY_LIMIT - 1
            assert len(set(ids)) == len(ids)
        assert await _advisory_waiters(factory, tenant) == 0
        assert await _lock_holders(factory, tenant) == 0


async def test_t28_09_tenant_progress_is_independent_of_another_tenants_lock() -> None:
    db_url, db_name = _postgres_env_or_fail()
    async with _engine(db_url, db_name) as factory:
        world = await _seed_world(factory)
        cfg = _settings(db_url)
        app = _make_app(cfg)
        first, second = world.users["tenant"], world.users["tenant_b"]
        first_token = await _seed_session(factory, first)
        second_token = await _seed_session(factory, second)
        async with factory() as s:
            keys = await s.execute(
                text("SELECT hashtext(:a), hashtext(:b)"),
                {"a": f"saved_properties:{first.id}", "b": f"saved_properties:{second.id}"},
            )
            key_a, key_b = keys.one()
        assert key_a != key_b  # distinct lock keys, so the scenario below is meaningful
        a, b, c = world.props["a"], world.props["b"], world.props["c"]

        async with _client(app) as first_client, _client(app) as second_client:
            first_headers = _web(first_client, first_token, cfg)
            second_headers = _web(second_client, second_token, cfg)
            async with verified_transaction(factory, role="tenant", user_id=first.id) as holder:
                await _hold_lock(holder, first)
                blocked = asyncio.create_task(
                    first_client.post(f"/api/v1/saved/{a.id}", headers=first_headers)
                )
                await _await_queued(factory, first, [blocked])
                # The other tenant saves, lists and removes without waiting.
                started = time.monotonic()
                for pid in (a.id, b.id):
                    res = await asyncio.wait_for(
                        second_client.post(f"/api/v1/saved/{pid}", headers=second_headers),
                        timeout=10,
                    )
                    assert res.status_code == 204
                res = await asyncio.wait_for(second_client.get("/api/v1/saved"), timeout=10)
                assert res.status_code == 200 and res.json()["total"] == 2
                res = await asyncio.wait_for(
                    second_client.delete(f"/api/v1/saved/{b.id}", headers=second_headers),
                    timeout=10,
                )
                assert res.status_code == 204
                assert time.monotonic() - started < 10
                assert await _advisory_waiters(factory, second) == 0
                # The first tenant's save is still queued, and its own removals are not blocked.
                assert not blocked.done()
                assert await _advisory_waiters(factory, first) == 1
                res = await asyncio.wait_for(
                    first_client.delete(f"/api/v1/saved/{c.id}", headers=first_headers),
                    timeout=10,
                )
                assert res.status_code == 204
                assert await _saved_ids(factory, second) == [a.id]
                assert await _saved_ids(factory, first) == []
            assert (await asyncio.wait_for(blocked, timeout=10)).status_code == 204
        assert await _saved_ids(factory, first) == [a.id]
        assert await _saved_ids(factory, second) == [a.id]
        assert await _advisory_waiters(factory, first) == 0
