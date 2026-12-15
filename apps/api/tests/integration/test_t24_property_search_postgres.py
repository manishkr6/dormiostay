"""Real restricted-role PostgreSQL integration, RLS, privacy, and performance tests for T-24."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import time
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import event, insert, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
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
from app.db.session import (
    Role,
    create_engine,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.property import SearchBoundingBox
from app.services.geo_service import haversine_distance_km

pytestmark = pytest.mark.anyio


# Authorized loopback endpoints for the local and CI T-24 gates.
_T24_TARGETS = {
    "dormiostay_t03_test_t24": (5433, "dormiostay_local_admin"),
    "dormiostay_t03_test_ci": (5432, "neondb_owner"),
}


def _postgres_env_or_skip() -> tuple[str, str]:
    enabled = os.environ.get("T06_POSTGRES_TEST") == "1"
    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not enabled:
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    if not raw_url or not db_name:
        pytest.fail("T06_POSTGRES_TEST=1 requires TEST_DATABASE_URL and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    if db_name not in _T24_TARGETS or (
        validated.host,
        validated.port or 5432,
        validated.username,
    ) != ("127.0.0.1", _T24_TARGETS[db_name][0], "dormiostay_app"):
        pytest.fail("Unexpected T-24 runtime endpoint or login.")
    return str(validated.render_as_string(hide_password=False)), db_name


def _test_settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t24-pg-integration-csrf-secret-key-32chars",
        rate_limit_enabled=False,
    )


# Bulk-seeded tables whose stale planner statistics produced the T-24 CI plans (see the
# T-24 Verification Report performance correction). Other touched tables gain only a few rows.
_T24_PLANNER_STATISTICS_TABLES = (
    "properties",
    "property_locations",
    "room_configurations",
    "property_images",
    "property_amenities",
)


async def _refresh_search_planner_statistics(db_name: str, minimum_rows: dict[str, int]) -> None:
    """Owner-approved benchmark preparation: ANALYZE the bulk-seeded search tables.

    The restricted runtime role cannot ANALYZE tables it does not own, so the existing
    migration-owner connection (`DATABASE_URL_DIRECT`) is used for this single purpose. It is
    validated against the approved disposable database, runs only ANALYZE, and is disposed
    before any measured request; the application under test never receives it.
    """
    raw_url = os.environ.get("DATABASE_URL_DIRECT", "").strip()
    if not raw_url:
        pytest.fail("T-24 performance preparation requires DATABASE_URL_DIRECT for ANALYZE.")
    url = validate_test_url(raw_url, db_name)
    port, owner = _T24_TARGETS[db_name]
    if (url.host, url.port or 5432, url.username) != ("127.0.0.1", port, owner):
        pytest.fail("Unexpected T-24 statistics endpoint or migration login.")
    stats_engine = create_engine(url.render_as_string(hide_password=False))
    try:
        async with stats_engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            identity = (await conn.execute(text("SELECT current_user, session_user"))).one()
            assert tuple(identity) == (owner, owner)
            started = await conn.scalar(text("SELECT clock_timestamp()"))
            await conn.execute(
                text("ANALYZE " + ", ".join(f"public.{t}" for t in _T24_PLANNER_STATISTICS_TABLES))
            )
            await conn.commit()
            # PostgreSQL publishes manual ANALYZE counters asynchronously. Require fresh
            # evidence for each table even if a previous run already populated reltuples.
            deadline = time.monotonic() + 5
            while True:
                analyzed = await conn.scalar(
                    text(
                        "SELECT count(*) FROM pg_stat_all_tables WHERE schemaname = 'public' "
                        "AND relname = ANY(:tables) AND last_analyze >= :started"
                    ),
                    {"tables": list(_T24_PLANNER_STATISTICS_TABLES), "started": started},
                )
                await conn.commit()  # Release the statistics snapshot before checking again.
                if analyzed == len(_T24_PLANNER_STATISTICS_TABLES):
                    break
                if time.monotonic() >= deadline:
                    pytest.fail("Missing fresh manual ANALYZE evidence for T-24 search tables.")
                await asyncio.sleep(0.1)
            reltuples = {
                str(row[0]): float(row[1])
                for row in (
                    await conn.execute(
                        text(
                            "SELECT c.relname, c.reltuples FROM pg_class c "
                            "JOIN pg_namespace n ON n.oid = c.relnamespace "
                            "WHERE n.nspname = 'public' AND c.relname = ANY(:tables)"
                        ),
                        {"tables": list(_T24_PLANNER_STATISTICS_TABLES)},
                    )
                ).all()
            }
    finally:
        await stats_engine.dispose()
    for table_name, minimum in minimum_rows.items():
        assert reltuples[table_name] >= minimum, (table_name, reltuples.get(table_name), minimum)


async def _seed_user(
    factory: async_sessionmaker[AsyncSession],
    *,
    email: str,
    role: str,
    status: str = "active",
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
    factory: async_sessionmaker[AsyncSession],
    *,
    user_id: UUID,
    raw_token: str,
) -> UserSession:
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    now = datetime.now(UTC)
    async with system_transaction(factory) as session:
        user_session = UserSession(
            id=uuid4(),
            user_id=user_id,
            token_hash=token_hash,
            expires_at=now + timedelta(hours=2),
            absolute_expires_at=now + timedelta(days=7),
            last_activity_at=now,
        )
        session.add(user_session)
        await session.flush()
        return user_session


async def test_t24_01_search_filters_sorting_privacy_and_rls() -> None:
    db_url, db_name = _postgres_env_or_skip()
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    uid = uuid4().hex[:8]
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            assert await conn.scalar(text("SELECT current_user")) == "dormiostay_app"
        async with factory() as guard:
            await verify_runtime_role(guard)
            assert (
                await guard.scalar(
                    text(
                        "SELECT has_table_privilege('dormiostay_app', "
                        "'public.public_property_locations', 'SELECT')"
                    )
                )
                is True
            )
            for denied_priv in ("INSERT", "UPDATE", "DELETE"):
                assert (
                    await guard.scalar(
                        text(
                            f"SELECT has_table_privilege('dormiostay_app', "
                            f"'public.public_property_locations', '{denied_priv}')"
                        )
                    )
                    is False
                )
            # Missing RLS context must fail closed.
            assert (
                await guard.scalar(text("SELECT count(*) FROM public.public_property_locations"))
                == 0
            )
            await guard.execute(
                text(
                    "SELECT set_config('app.role', 'tenant', true), "
                    "set_config('app.user_id', 'not-a-uuid', true)"
                )
            )
            assert (
                await guard.scalar(text("SELECT count(*) FROM public.public_property_locations"))
                == 0
            )

        admin = await _seed_user(factory, email=f"t24-admin-{uid}@example.com", role="admin")
        owner_ok = await _seed_user(factory, email=f"t24-owner-ok-{uid}@example.com", role="owner")
        owner_susp = await _seed_user(
            factory, email=f"t24-owner-susp-{uid}@example.com", role="owner", status="suspended"
        )
        owner_rej = await _seed_user(
            factory, email=f"t24-owner-rej-{uid}@example.com", role="owner"
        )
        tenant = await _seed_user(factory, email=f"t24-tenant-{uid}@example.com", role="tenant")

        async with system_transaction(factory) as s:
            s.add_all(
                [
                    HostApplication(
                        id=uuid4(),
                        owner_id=owner_ok.id,
                        status="approved",
                        legal_name="Approved Host",
                        contact_phone="9876500001",
                        property_address="Secret Host Address",
                    ),
                    HostApplication(
                        id=uuid4(),
                        owner_id=owner_susp.id,
                        status="approved",
                        legal_name="Suspended Host",
                        contact_phone="9876500002",
                        property_address="Gangtok",
                    ),
                    HostApplication(
                        id=uuid4(),
                        owner_id=owner_rej.id,
                        status="rejected",
                        legal_name="Rejected Host",
                        contact_phone="9876500003",
                        property_address="Gangtok",
                    ),
                ]
            )

        async with verified_transaction(factory, role="admin", user_id=admin.id) as s:
            cat = PropertyCategory(id=uuid4(), name=f"PG T24 {uid}", is_active=True)
            root_city = Location(
                id=uuid4(),
                name=f"Gangtok {uid}",
                type="city",
                aliases=["Gtk"],
                is_active=True,
            )
            tadong = Location(
                id=uuid4(),
                name="Tadong",
                type="neighbourhood",
                parent_id=root_city.id,
                aliases=["Upper Tadong", "5th Mile"],
                is_active=True,
            )
            sichey = Location(
                id=uuid4(),
                name="Sichey",
                type="neighbourhood",
                parent_id=root_city.id,
                aliases=["Lower Sichey"],
                is_active=True,
            )
            far_town = Location(
                id=uuid4(),
                name=f"Rangpo {uid}",
                type="city",
                aliases=["Border Town"],
                is_active=True,
            )
            inactive_loc = Location(
                id=uuid4(),
                name=f"ClosedLoc-{uid}",
                type="neighbourhood",
                parent_id=root_city.id,
                is_active=False,
            )
            inst_icfai = Institution(
                id=uuid4(),
                name=f"ICFAI-{uid}",
                location_id=tadong.id,
                latitude=27.3100,
                longitude=88.5950,
                is_active=True,
            )
            inst_no_coords = Institution(
                id=uuid4(),
                name=f"NoCoords-{uid}",
                location_id=root_city.id,
                latitude=None,
                longitude=None,
                is_active=True,
            )
            inst_inactive = Institution(
                id=uuid4(),
                name=f"InactiveInst-{uid}",
                location_id=root_city.id,
                latitude=27.31,
                longitude=88.59,
                is_active=False,
            )
            amen_wifi = Amenity(id=uuid4(), name=f"WiFi-{uid}", icon="wifi", is_active=True)
            amen_geyser = Amenity(id=uuid4(), name=f"Geyser-{uid}", icon="flame", is_active=True)
            amen_inactive = Amenity(id=uuid4(), name=f"OldAmen-{uid}", icon="ban", is_active=False)
            s.add_all(
                [
                    cat,
                    root_city,
                    tadong,
                    sichey,
                    far_town,
                    inactive_loc,
                    inst_icfai,
                    inst_no_coords,
                    inst_inactive,
                    amen_wifi,
                    amen_geyser,
                    amen_inactive,
                ]
            )

        base_t = datetime.now(UTC) - timedelta(days=2)

        async def _create_prop(
            *,
            slug_prefix: str,
            name: str,
            owner: User,
            loc: Location,
            status_val: str = "approved",
            verified: str = "unverified",
            gender: str = "coed",
            pub_lat: float = 27.3120,
            pub_lon: float = 88.5970,
            exact_lat: float = 27.3120,
            exact_lon: float = 88.5970,
            show_exact: bool = True,
            priv_addr: str = "Private Building Secret 42",
            rooms: list[tuple[str, int, int, int]] | None = None,
            amenity_list: list[Amenity] | None = None,
            age_hours: int = 0,
        ) -> Property:
            ts = base_t + timedelta(hours=age_hours)
            prop = Property(
                id=uuid4(),
                owner_id=owner.id,
                name=name,
                slug=f"{slug_prefix}-{uid}",
                category_id=cat.id,
                gender_policy=gender,
                food_policy="optional",
                visitor_policy="allowed_daytime",
                smoking_policy="not_allowed",
                status=status_val,
                verification_status=verified,
                review_notes="Internal moderator note secret",
                rejection_reason="Internal rejection secret" if status_val == "rejected" else None,
                suspension_reason="Internal suspension secret"
                if status_val == "suspended"
                else None,
                published_at=ts if status_val == "approved" else None,
                last_availability_update_at=ts,
            )
            async with system_transaction(factory) as s:
                s.add(prop)
                await s.flush()
                s.add(
                    PropertyLocation(
                        id=uuid4(),
                        property_id=prop.id,
                        location_id=loc.id,
                        private_full_address=priv_addr,
                        public_address_text=f"Public area in {loc.name}",
                        latitude=exact_lat,
                        longitude=exact_lon,
                        public_latitude=pub_lat,
                        public_longitude=pub_lon,
                        show_exact_location=show_exact,
                        landmark="Near Main Junction",
                    )
                )
                for r_type, r_rent, r_tot, r_avail in rooms or [("double", 6000, 4, 2)]:
                    s.add(
                        RoomConfiguration(
                            id=uuid4(),
                            property_id=prop.id,
                            sharing_type=r_type,
                            monthly_rent=r_rent,
                            security_deposit=r_rent,
                            total_beds=r_tot,
                            available_beds=r_avail,
                            is_active=True,
                        )
                    )
                s.add(
                    PropertyImage(
                        id=uuid4(),
                        property_id=prop.id,
                        cloudinary_public_id=f"t24/{prop.id}",
                        url=f"https://res.cloudinary.com/demo/image/upload/{prop.slug}.jpg",
                        alt_text=f"{name} cover",
                        sort_order=0,
                        is_cover=True,
                        is_active=True,
                    )
                )
                for am in amenity_list or []:
                    s.add(PropertyAmenity(id=uuid4(), property_id=prop.id, amenity_id=am.id))
            return prop

        # Key approved fixtures:
        # p_tadong_approx: hidden exact coords are VERY close (27.3101, 88.5951 -> ~0.015 km)
        # while public coords are further (27.3400, 88.6200 -> ~4.1 km).
        # p_sichey_exact: exact coords = public coords (27.3200, 88.6050 -> ~1.5 km).
        # Distance sorting MUST rank p_sichey_exact BEFORE p_tadong_approx!
        p_tadong_approx = await _create_prop(
            slug_prefix="tadong-approx",
            name="Tadong Approx Stay",
            owner=owner_ok,
            loc=tadong,
            verified="verified",
            gender="girls",
            exact_lat=27.3101,
            exact_lon=88.5951,
            pub_lat=27.3400,
            pub_lon=88.6200,
            show_exact=False,
            priv_addr="Secret Tadong Lane 7B",
            rooms=[
                ("single", 4000, 2, 0),  # Cheaper single, 0 available
                ("double", 7500, 4, 3),  # Matching double, 3 available
                ("triple", 5500, 6, 1),  # Cheaper triple, 1 available
            ],
            amenity_list=[amen_wifi, amen_geyser, amen_inactive],
            age_hours=10,
        )
        p_sichey_exact = await _create_prop(
            slug_prefix="sichey-exact",
            name="Sichey Exact Stay",
            owner=owner_ok,
            loc=sichey,
            verified="unverified",
            gender="coed",
            exact_lat=27.3200,
            exact_lon=88.6050,
            pub_lat=27.3200,
            pub_lon=88.6050,
            show_exact=True,
            priv_addr="Secret Sichey House 11",
            rooms=[("double", 5000, 4, 2)],
            amenity_list=[amen_wifi],
            age_hours=20,
        )
        # Far approved listing (~25 km away in Rangpo) - proves NO radius cutoff!
        p_far = await _create_prop(
            slug_prefix="rangpo-far",
            name="Rangpo Far Residency",
            owner=owner_ok,
            loc=far_town,
            verified="verified",
            gender="boys",
            exact_lat=27.1750,
            exact_lon=88.5320,
            pub_lat=27.1750,
            pub_lon=88.5320,
            show_exact=True,
            rooms=[("single", 4500, 2, 1)],
            amenity_list=[amen_wifi, amen_geyser],
            age_hours=30,
        )

        # 12 more approved Gangtok-Tadong listings to test 12-item pagination (total 14 in Gangtok)
        extra_gangtok: list[Property] = []
        for idx in range(12):
            extra_gangtok.append(
                await _create_prop(
                    slug_prefix=f"page-tadong-{idx:02d}",
                    name=f"Tadong Page Stay {idx:02d}",
                    owner=owner_ok,
                    loc=tadong,
                    verified="unverified",
                    gender="coed",
                    exact_lat=27.3130 + idx * 0.0005,
                    exact_lon=88.5980 + idx * 0.0005,
                    pub_lat=27.3100 if idx < 2 else 27.3130 + idx * 0.0005,
                    pub_lon=88.5950 if idx < 2 else 88.5980 + idx * 0.0005,
                    show_exact=idx >= 2,
                    rooms=[("triple", 6000 + idx * 100, 3, 1)],
                    amenity_list=[amen_wifi],
                    age_hours=max(1, idx),
                )
            )

        # Non-public listings that MUST NEVER appear
        hidden_props: list[Property] = []
        for bad_status in (
            "draft",
            "pending_review",
            "changes_requested",
            "rejected",
            "suspended",
            "archived",
        ):
            hidden_props.append(
                await _create_prop(
                    slug_prefix=f"hidden-{bad_status}",
                    name=f"Hidden {bad_status}",
                    owner=owner_ok,
                    loc=tadong,
                    status_val=bad_status,
                    verified="verified",
                )
            )
        hidden_props.append(
            await _create_prop(
                slug_prefix="hidden-susp-owner",
                name="Hidden Suspended Owner Stay",
                owner=owner_susp,
                loc=tadong,
                status_val="approved",
            )
        )
        hidden_props.append(
            await _create_prop(
                slug_prefix="hidden-rej-owner",
                name="Hidden Rejected Owner Stay",
                owner=owner_rej,
                loc=tadong,
                status_val="approved",
            )
        )

        # All application identities receive the same restricted public projection.
        public_ids = {p.id for p in [p_tadong_approx, p_sichey_exact, p_far, *extra_gangtok]}
        fixture_ids = [*public_ids, *(p.id for p in hidden_props)]
        for role, identity in (
            ("guest", None),
            ("tenant", tenant.id),
            ("owner", owner_ok.id),
            ("owner", owner_rej.id),
            ("admin", admin.id),
        ):
            async with verified_transaction(factory, role=cast(Role, role), user_id=identity) as rs:
                projection = (
                    (
                        await rs.execute(
                            text(
                                "SELECT * FROM public.public_property_locations "
                                "WHERE property_id=ANY(:ids) ORDER BY public_latitude,property_id"
                            ),
                            {"ids": fixture_ids},
                        )
                    )
                    .mappings()
                    .all()
                )
                assert {row["property_id"] for row in projection} == public_ids
                assert set(projection[0]) == {
                    "property_id",
                    "location_id",
                    "public_address_text",
                    "public_latitude",
                    "public_longitude",
                    "show_exact_location",
                    "landmark",
                }
                hidden = next(row for row in projection if row["property_id"] == p_tadong_approx.id)
                assert (hidden["public_latitude"], hidden["public_longitude"]) == (27.34, 88.62)

        # Direct RLS check as guest/tenant
        for role, uid_val in (("guest", None), ("tenant", tenant.id)):
            async with verified_transaction(factory, role=cast(Role, role), user_id=uid_val) as rs:
                assert await rs.scalar(text("SELECT count(*) FROM public.property_locations")) == 0
                hidden_ids = [p.id for p in hidden_props]
                assert (
                    await rs.scalar(
                        text(
                            "SELECT count(*) FROM public.public_property_locations "
                            "WHERE property_id = ANY(:ids)"
                        ),
                        {"ids": hidden_ids},
                    )
                    == 0
                )

        # Sessions for tenant, owner, admin callers
        tok_tenant = f"t24-tenant-tok-{uid}"
        tok_owner = f"t24-owner-tok-{uid}"
        tok_admin = f"t24-admin-tok-{uid}"
        await _seed_session(factory, user_id=tenant.id, raw_token=tok_tenant)
        await _seed_session(factory, user_id=owner_ok.id, raw_token=tok_owner)
        await _seed_session(factory, user_id=admin.id, raw_token=tok_admin)

        app = create_app(_test_settings(db_url))
        app.state.database_engine = engine
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost",
        ) as client:
            # 1. Guest, Tenant, Owner, Admin all see identical safe public results under Gangtok.
            for tok in (None, tok_tenant, tok_owner, tok_admin):
                client.cookies.clear()
                if tok is not None:
                    client.cookies.set("dormiostay_session", tok)
                res = await client.get(f"/api/v1/properties?location_id={root_city.id}")
                assert res.status_code == 200
                body = res.json()
                assert body["total"] == 14
                assert body["page"] == 1
                assert body["page_size"] == 12
                assert len(body["items"]) == 12
                raw = json.dumps(body)
                for secret in (
                    "Secret Tadong Lane 7B",
                    "Secret Sichey House 11",
                    "Internal moderator note secret",
                    "9876500001",
                    owner_ok.email,
                ):
                    assert secret not in raw
                for h in hidden_props:
                    assert h.slug not in raw
            client.cookies.clear()

            # 2. Pagination page 2 returns remaining 2 distinct items
            p1_ids = {
                item["id"]
                for item in (
                    await client.get(f"/api/v1/properties?location_id={root_city.id}&page=1")
                ).json()["items"]
            }
            res_p2 = await client.get(f"/api/v1/properties?location_id={root_city.id}&page=2")
            assert res_p2.status_code == 200
            p2_body = res_p2.json()
            assert p2_body["total"] == 14
            assert len(p2_body["items"]) == 2
            p2_ids = {item["id"] for item in p2_body["items"]}
            assert p1_ids.isdisjoint(p2_ids)

            beyond = await client.get(f"/api/v1/properties?location_id={root_city.id}&page=500")
            assert beyond.status_code == 200
            assert beyond.json() == {"items": [], "page": 500, "page_size": 12, "total": 14}
            # 3. Case-insensitive, alias, and pg_trgm typo matching (scoped to root_city)
            for q_text in ("tadong", "TADONG", "5th Mile", "tadng"):
                r_q = await client.get(
                    f"/api/v1/properties?location_id={root_city.id}&location_query={q_text}"
                )
                assert r_q.status_code == 200
                slugs = {i["slug"] for i in r_q.json()["items"]}
                assert p_tadong_approx.slug in slugs, f"Query {q_text!r} missed Tadong"
                assert p_sichey_exact.slug not in slugs

            # Combined location_id + location_query (intersecting vs disjoint)
            r_comb = await client.get(
                f"/api/v1/properties?location_id={root_city.id}&location_query=Sichey"
            )
            assert r_comb.status_code == 200
            assert [i["slug"] for i in r_comb.json()["items"]] == [p_sichey_exact.slug]

            r_disjoint = await client.get(
                f"/api/v1/properties?location_id={tadong.id}&location_query=Sichey"
            )
            assert r_disjoint.status_code == 200
            assert r_disjoint.json()["total"] == 0

            # 4. Same-room pricing & availability correctness:
            # single @ 4000 (0 avail), double @ 7500 (3 avail), triple @ 5500 (1 avail).
            r_default_price = await client.get(
                f"/api/v1/properties?location_id={tadong.id}&verified_only=true"
            )
            assert r_default_price.status_code == 200
            tadong_item = r_default_price.json()["items"][0]
            assert tadong_item["starting_monthly_rent"] == 4000
            assert tadong_item["total_available_beds"] == 4
            assert tadong_item["matching_available_beds"] == 4

            r_double_avail = await client.get(
                f"/api/v1/properties?location_id={tadong.id}&sharing_type=double&available_only=true"
            )
            assert r_double_avail.status_code == 200
            assert r_double_avail.json()["total"] == 1
            d_item = r_double_avail.json()["items"][0]
            assert d_item["starting_monthly_rent"] == 7500
            assert d_item["matching_available_beds"] == 3
            assert d_item["total_available_beds"] == 4

            r_single_avail = await client.get(
                f"/api/v1/properties?location_id={tadong.id}&sharing_type=single&available_only=true"
            )
            assert r_single_avail.status_code == 200
            assert r_single_avail.json()["total"] == 0

            r_rent_avail = await client.get(
                f"/api/v1/properties?location_id={tadong.id}&min_rent=3500&max_rent=5000&available_only=true"
            )
            assert r_rent_avail.status_code == 200
            assert r_rent_avail.json()["total"] == 0

            # 5. Amenities all-of & inactive amenity exclusion
            r_both_am = await client.get(
                f"/api/v1/properties?location_id={root_city.id}&amenities={amen_wifi.id}&amenities={amen_geyser.id}"
            )
            assert r_both_am.status_code == 200
            assert [i["slug"] for i in r_both_am.json()["items"]] == [p_tadong_approx.slug]
            returned_amen_ids = {a["id"] for a in r_both_am.json()["items"][0]["amenities"]}
            assert str(amen_inactive.id) not in returned_amen_ids

            # 6. Gender policy & verified_only
            r_girls = await client.get(
                f"/api/v1/properties?location_id={root_city.id}&gender_policy=girls"
            )
            assert [i["slug"] for i in r_girls.json()["items"]] == [p_tadong_approx.slug]

            # 7. Price sorting (asc & desc) uses matching-room rent
            r_pasc = await client.get(
                f"/api/v1/properties?location_id={root_city.id}&sort=price_asc&page=1"
            )
            rents_asc = [i["starting_monthly_rent"] for i in r_pasc.json()["items"]]
            assert rents_asc == sorted(rents_asc)
            r_pdesc = await client.get(
                f"/api/v1/properties?location_id={root_city.id}&sort=price_desc&page=1"
            )
            rents_desc = [i["starting_monthly_rent"] for i in r_pdesc.json()["items"]]
            assert rents_desc == sorted(rents_desc, reverse=True)

            # 8. Recent sorting
            r_rec = await client.get(f"/api/v1/properties?location_id={root_city.id}&sort=recent")
            assert r_rec.status_code == 200
            assert r_rec.json()["total"] == 14

            # 9. Institution Haversine distance, NO radius cutoff, and hidden coordinate safety.
            r_dist = await client.get(
                f"/api/v1/properties?institution_id={inst_icfai.id}&sort=distance"
            )
            assert r_dist.status_code == 200
            # Verify far listing (~16+ km away) is included in total / search with institution_id
            r_far_check = await client.get(
                f"/api/v1/properties?location_id={far_town.id}&institution_id={inst_icfai.id}&sort=distance"
            )
            assert r_far_check.status_code == 200
            far_item = r_far_check.json()["items"][0]
            assert far_item["slug"] == p_far.slug
            assert far_item["distance_km"] > 10.0

            # Compare p_sichey_exact vs p_tadong_approx under distance sort (filtered by wifi).
            r_cmp = await client.get(
                f"/api/v1/properties?location_id={root_city.id}&amenities={amen_wifi.id}"
                f"&institution_id={inst_icfai.id}&sort=distance"
            )
            assert r_cmp.status_code == 200
            # Collect all 14 across page 1 & 2
            all_cmp = (
                r_cmp.json()["items"]
                + (
                    await client.get(
                        f"/api/v1/properties?location_id={root_city.id}&amenities={amen_wifi.id}"
                        f"&institution_id={inst_icfai.id}&sort=distance&page=2"
                    )
                ).json()["items"]
            )
            order_slugs = [i["slug"] for i in all_cmp]
            # p_sichey_exact (public ~1.5 km) must rank before p_tadong_approx (public ~4.1 km).
            assert order_slugs.index(p_sichey_exact.slug) < order_slugs.index(p_tadong_approx.slug)
            by_slug = {i["slug"]: i for i in all_cmp}
            expected_tadong_pub_dist = haversine_distance_km(27.3100, 88.5950, 27.3400, 88.6200)
            assert by_slug[p_tadong_approx.slug]["distance_km"] == pytest.approx(
                expected_tadong_pub_dist, rel=1e-4
            )
            assert by_slug[p_tadong_approx.slug]["distance_is_approximate"] is True
            assert by_slug[p_sichey_exact.slug]["distance_is_approximate"] is False

            # Two distinct private pins share one public point at the institution.
            twins = sorted([str(p.id) for p in extra_gangtok[:2]])
            twin_items = [item for item in all_cmp if item["id"] in twins]
            assert [item["id"] for item in twin_items] == twins
            assert all(
                item["distance_km"] == 0 and item["distance_is_approximate"] for item in twin_items
            )

            unknown = await client.get(
                "/api/v1/properties",
                params={"location_id": str(root_city.id), "location_query": "Qxzv'_%"},
            )
            assert unknown.status_code == 200 and unknown.json()["total"] == 0
            repeated = await client.get(
                "/api/v1/properties",
                params=[
                    ("location_id", str(root_city.id)),
                    ("amenities", str(amen_wifi.id)),
                    ("amenities", str(amen_wifi.id)),
                    ("amenities", str(amen_geyser.id)),
                    ("min_rent", "7500"),
                    ("max_rent", "7500"),
                ],
            )
            assert repeated.status_code == 200
            assert [i["starting_monthly_rent"] for i in repeated.json()["items"]] == [7500]

            # 10. Invalid / inactive catalog & missing institution coords
            assert (
                await client.get(f"/api/v1/properties?location_id={inactive_loc.id}")
            ).status_code == 422
            assert (
                await client.get(f"/api/v1/properties?institution_id={inst_inactive.id}")
            ).status_code == 422
            assert (
                await client.get(f"/api/v1/properties?amenities={amen_inactive.id}")
            ).status_code == 422
            assert (
                await client.get(
                    f"/api/v1/properties?institution_id={inst_no_coords.id}&sort=distance"
                )
            ).status_code == 422
            r_nc_rel = await client.get(
                f"/api/v1/properties?location_id={root_city.id}&institution_id={inst_no_coords.id}"
            )
            assert r_nc_rel.status_code == 200
            assert r_nc_rel.json()["items"][0]["distance_km"] is None

            # Commit moderation after the request establishes its catalog snapshot.
            # The next request observes suspension.
            from app.db.repositories import property_repo

            original_search = property_repo.search_public_properties

            async def suspend_then_search(*args: Any, **kwargs: Any) -> Any:
                async with system_transaction(factory) as writer:
                    saved = await writer.get(Property, p_sichey_exact.id)
                    assert saved and saved.status == "approved"
                    saved.status = "suspended"
                return await original_search(*args, **kwargs)

            with patch.object(property_repo, "search_public_properties", suspend_then_search):
                snapshot_page = await client.get(f"/api/v1/properties?location_id={sichey.id}")
            assert [item["id"] for item in snapshot_page.json()["items"]] == [
                str(p_sichey_exact.id)
            ]
            assert (await client.get(f"/api/v1/properties?location_id={sichey.id}")).json()[
                "total"
            ] == 0

            # Moderation committing between page selection and card enrichment: the request
            # keeps one REPEATABLE READ, READ ONLY snapshot, so page ids, total and card data
            # all describe the same pre-commit state (no KeyError/500, no mixed card state).
            race_url = f"/api/v1/properties?location_id={tadong.id}&sort=recent"
            before_race = await client.get(race_url)
            assert before_race.status_code == 200
            before_body = before_race.json()
            assert before_body["total"] > 0 and before_body["items"]
            race_target = UUID(before_body["items"][0]["id"])
            enrichment_writes: list[str] = []

            async def commit_during_enrichment(session: AsyncSession, *args: Any, **kw: Any) -> Any:
                isolation = await session.scalar(
                    text("SELECT current_setting('transaction_isolation')")
                )
                read_only = await session.scalar(
                    text("SELECT current_setting('transaction_read_only')")
                )
                assert (isolation, read_only) == ("repeatable read", "on")
                original_scalars = session.scalars

                async def scalars_after_page_selection(*s_args: Any, **s_kw: Any) -> Any:
                    if not enrichment_writes:
                        async with system_transaction(factory) as writer:
                            owner_row = await writer.get(User, owner_ok.id)
                            assert owner_row is not None and owner_row.status == "active"
                            owner_row.status = "suspended"
                            changed = await writer.execute(
                                text(
                                    "UPDATE public.room_configurations SET available_beds = 0 "
                                    "WHERE property_id = :pid AND available_beds > 0"
                                ),
                                {"pid": race_target},
                            )
                            assert cast(Any, changed).rowcount >= 1
                        enrichment_writes.append("owner_suspended+availability_zeroed")
                    return await original_scalars(*s_args, **s_kw)

                session.scalars = scalars_after_page_selection  # type: ignore[method-assign]
                try:
                    return await original_search(session, *args, **kw)
                finally:
                    del session.scalars

            with patch.object(property_repo, "search_public_properties", commit_during_enrichment):
                during_race = await client.get(race_url)
            assert enrichment_writes == ["owner_suspended+availability_zeroed"]
            assert during_race.status_code == 200, during_race.text
            assert during_race.json() == before_body
            after_race = await client.get(race_url)
            assert after_race.status_code == 200
            assert after_race.json()["total"] == 0 and after_race.json()["items"] == []
            async with system_transaction(factory) as checker:
                beds = await checker.scalar(
                    text(
                        "SELECT COALESCE(sum(available_beds), 0) FROM public.room_configurations "
                        "WHERE property_id = :pid"
                    ),
                    {"pid": race_target},
                )
                assert beds == 0
                assert (await checker.get(User, owner_ok.id)).status == "suspended"  # type: ignore[union-attr]

            # Verify DELETE via dormiostay_app on public_property_locations fails in SQL.
            with pytest.raises(DBAPIError):
                async with verified_transaction(factory, role="guest") as gs:
                    await gs.execute(
                        text("DELETE FROM public.public_property_locations WHERE property_id=:id"),
                        {"id": p_sichey_exact.id},
                    )
    finally:
        await engine.dispose()


async def test_t24_02_thousand_listing_search_performance() -> None:
    db_url, db_name = _postgres_env_or_skip()
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    uid = uuid4().hex[:8]
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            assert await conn.scalar(text("SELECT current_user")) == "dormiostay_app"
        async with factory() as guard:
            await verify_runtime_role(guard)

        admin = await _seed_user(factory, email=f"t24-perf-admin-{uid}@example.com", role="admin")
        owners: list[User] = []
        async with system_transaction(factory) as s:
            for idx in range(5):
                u = User(
                    id=uuid4(),
                    email=f"t24-perf-owner-{idx}-{uid}@example.com",
                    password_hash="x",
                    role="owner",
                    status="active",
                    email_verified_at=datetime.now(UTC),
                )
                owners.append(u)
            s.add_all(owners)
            await s.flush()
            s.add_all(
                [
                    HostApplication(
                        id=uuid4(),
                        owner_id=u.id,
                        status="approved",
                        legal_name=f"Perf Host {i}",
                        contact_phone="9876501000",
                        property_address="Gangtok",
                    )
                    for i, u in enumerate(owners)
                ]
            )

        async with verified_transaction(factory, role="admin", user_id=admin.id) as s:
            cat = PropertyCategory(id=uuid4(), name=f"PerfPG-{uid}", is_active=True)
            city = Location(
                id=uuid4(),
                name=f"GangtokPerf-{uid}",
                type="city",
                aliases=[f"GtkPerf-{uid}"],
                is_active=True,
            )
            tadong = Location(
                id=uuid4(),
                name=f"TadongPerf-{uid}",
                type="neighbourhood",
                parent_id=city.id,
                aliases=[f"5th Mile Perf {uid}", f"Upper Tadong {uid}"],
                is_active=True,
            )
            sichey = Location(
                id=uuid4(),
                name=f"SicheyPerf-{uid}",
                type="neighbourhood",
                parent_id=city.id,
                aliases=[f"Lower Sichey {uid}"],
                is_active=True,
            )
            deorali = Location(
                id=uuid4(),
                name=f"DeoraliPerf-{uid}",
                type="neighbourhood",
                parent_id=city.id,
                aliases=[f"Deorali Bazar {uid}"],
                is_active=True,
            )
            inst = Institution(
                id=uuid4(),
                name=f"ICFAI Perf {uid}",
                location_id=tadong.id,
                latitude=27.3100,
                longitude=88.5950,
                is_active=True,
            )
            amen1 = Amenity(id=uuid4(), name=f"PerfWiFi-{uid}", icon="wifi", is_active=True)
            amen2 = Amenity(id=uuid4(), name=f"PerfMeals-{uid}", icon="utensils", is_active=True)
            s.add_all([cat, city, tadong, sichey, deorali, inst, amen1, amen2])

        locs = [tadong, sichey, deorali]
        genders = ["boys", "girls", "coed"]
        sharing = ["single", "double", "triple", "four"]
        now = datetime.now(UTC)

        prop_rows: list[dict[str, object]] = []
        loc_rows: list[dict[str, object]] = []
        room_rows: list[dict[str, object]] = []
        img_rows: list[dict[str, object]] = []
        amen_rows: list[dict[str, object]] = []

        total_seeded = 1050
        for i in range(total_seeded):
            pid = uuid4()
            is_approved = i < 1000
            loc = locs[i % 3]
            lat = 27.30 + (i % 50) * 0.001
            lon = 88.59 + (i % 40) * 0.001
            prop_rows.append(
                {
                    "id": pid,
                    "owner_id": owners[i % len(owners)].id,
                    "name": f"Perf Stay {i:04d}",
                    "slug": f"perf-stay-{i:04d}-{uid}",
                    "category_id": cat.id,
                    "gender_policy": genders[i % 3],
                    "food_policy": "optional",
                    "visitor_policy": "allowed_daytime",
                    "smoking_policy": "not_allowed",
                    "status": "approved" if is_approved else "draft",
                    "verification_status": "verified" if i % 4 == 0 else "unverified",
                    "published_at": now - timedelta(minutes=i) if is_approved else None,
                    "last_availability_update_at": now - timedelta(minutes=i),
                }
            )
            loc_rows.append(
                {
                    "id": uuid4(),
                    "property_id": pid,
                    "location_id": loc.id,
                    "private_full_address": f"Secret Door {i}",
                    "public_address_text": f"Public Area {loc.name}",
                    "latitude": lat,
                    "longitude": lon,
                    "public_latitude": lat + 0.002,
                    "public_longitude": lon + 0.002,
                    "show_exact_location": False,
                    "landmark": "Main Road",
                }
            )
            room_rows.append(
                {
                    "id": uuid4(),
                    "property_id": pid,
                    "sharing_type": sharing[i % 4],
                    "monthly_rent": 4500 + (i % 20) * 350,
                    "security_deposit": 5000,
                    "total_beds": 4,
                    "available_beds": 0 if i % 5 == 0 else (i % 3) + 1,
                    "is_active": True,
                }
            )
            img_rows.append(
                {
                    "id": uuid4(),
                    "property_id": pid,
                    "cloudinary_public_id": f"perf/{uid}/{i}",
                    "url": f"https://res.cloudinary.com/demo/image/upload/perf_{i}.jpg",
                    "alt_text": f"Perf Stay {i}",
                    "sort_order": 0,
                    "is_cover": True,
                    "is_active": True,
                }
            )
            if i % 2 == 0:
                amen_rows.append({"id": uuid4(), "property_id": pid, "amenity_id": amen1.id})
            if i % 3 == 0:
                amen_rows.append({"id": uuid4(), "property_id": pid, "amenity_id": amen2.id})

        async with system_transaction(factory) as s:
            await s.execute(insert(Property), prop_rows)
            await s.execute(insert(PropertyLocation), loc_rows)
            await s.execute(insert(RoomConfiguration), room_rows)
            await s.execute(insert(PropertyImage), img_rows)
            await s.execute(insert(PropertyAmenity), amen_rows)

        # Fixture preparation is committed; refresh planner statistics before any measured
        # request (owner-approved methodology). This is not an API request and is not timed.
        await _refresh_search_planner_statistics(
            db_name,
            {
                "properties": len(prop_rows),
                "property_locations": len(loc_rows),
                "room_configurations": len(room_rows),
                "property_images": len(img_rows),
                "property_amenities": len(amen_rows),
            },
        )
        app = create_app(_test_settings(db_url))
        scenarios = [
            ("default", "/api/v1/properties"),
            ("exact_location", f"/api/v1/properties?location_query=TadongPerf-{uid}"),
            ("alias_match", f"/api/v1/properties?location_query=5th%20Mile%20Perf%20{uid}"),
            ("fuzzy_match", f"/api/v1/properties?location_query=TadngPerf-{uid}"),
            (
                "combined_rooms",
                f"/api/v1/properties?location_id={city.id}&min_rent=4500&max_rent=8000&sharing_type=double&available_only=true",
            ),
            (
                "amenities_all_of",
                f"/api/v1/properties?location_id={city.id}&amenities={amen1.id}&amenities={amen2.id}",
            ),
            ("price_asc", "/api/v1/properties?sort=price_asc"),
            ("price_desc", "/api/v1/properties?sort=price_desc"),
            ("distance", f"/api/v1/properties?institution_id={inst.id}&sort=distance"),
            # T-26 viewport search over the seeded public coordinates (27.302-27.351 N,
            # 88.592-88.631 E), alone and with room, location and distance filters.
            ("bbox_viewport", "/api/v1/properties?bbox=88.59,27.30,88.64,27.36"),
            (
                "bbox_combined",
                f"/api/v1/properties?bbox=88.59,27.30,88.64,27.36&location_id={city.id}"
                f"&sharing_type=double&available_only=true&institution_id={inst.id}"
                "&sort=distance",
            ),
        ]
        app.state.database_engine = engine
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost",
        ) as client:
            queries: list[str] = []

            @event.listens_for(engine.sync_engine, "before_cursor_execute")
            def count_query(*args: Any) -> None:
                queries.append(args[2])

            for label, url in scenarios:
                queries.clear()
                t0 = time.perf_counter()
                res = await client.get(url)
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                assert res.status_code == 200, f"{label} failed: {res.text}"
                body = res.json()
                assert body["total"] > 0, f"{label} returned zero results"
                assert len(body["items"]) == 12, f"{label} returned {len(body['items'])} items"
                print(
                    f"T24 {label}: {elapsed_ms:.2f} ms, {len(queries)} statements, "
                    f"{body['total']} matches"
                )
                assert len(queries) <= 15
                # The app's per-request runtime-role guard ran inside the measured session.
                assert any("rolbypassrls" in q for q in queries), label
                assert elapsed_ms < 500.0, f"{label} took {elapsed_ms:.1f} ms (>= 500 ms)"

        # Security state of the measured restricted connection (checked after measurement so the
        # first measured request keeps its original pool/cache conditions).
        async with engine.connect() as conn:
            runtime = (
                await conn.execute(
                    text(
                        "SELECT current_user, session_user, r.rolsuper, r.rolbypassrls "
                        "FROM pg_roles r WHERE r.rolname = current_user"
                    )
                )
            ).one()
            assert tuple(runtime) == ("dormiostay_app", "dormiostay_app", False, False)
            forced = (
                await conn.execute(
                    text(
                        "SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c "
                        "JOIN pg_namespace n ON n.oid = c.relnamespace "
                        "WHERE n.nspname = 'public' AND c.relname = ANY(:tables)"
                    ),
                    {"tables": list(_T24_PLANNER_STATISTICS_TABLES)},
                )
            ).all()
            assert sorted(forced) == sorted((t, True, True) for t in _T24_PLANNER_STATISTICS_TABLES)
            view_privileges = await conn.scalar(
                text(
                    "SELECT array_agg(p ORDER BY p) FROM unnest(ARRAY['SELECT','INSERT','UPDATE',"
                    "'DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS p "
                    "WHERE has_table_privilege('dormiostay_app', "
                    "'public.public_property_locations', p)"
                )
            )
            assert view_privileges == ["SELECT"]
            public_view_grants = await conn.scalar(
                text(
                    "SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a "
                    "WHERE c.oid = 'public.public_property_locations'::regclass "
                    "AND a.grantee = 0"
                )
            )
            assert public_view_grants == 0
    finally:
        await engine.dispose()


# Migration 0009: public Owner eligibility is evaluated as one statement-local set.
_OWNER_SET_FN = "dormiostay_public_listing_owner_ids"
_OWNER_SET_SIG = f"'public.{_OWNER_SET_FN}()'::regprocedure"
_PUBLIC_SELECT_POLICIES = {
    ("properties", "properties_select"),
    ("room_configurations", "room_configurations_select"),
    ("property_images", "property_images_select"),
    ("property_amenities", "property_amenities_select"),
}
_PUBLIC_VIEW_COLUMNS = [
    "property_id",
    "location_id",
    "public_address_text",
    "public_latitude",
    "public_longitude",
    "show_exact_location",
    "landmark",
]
_ZERO_BEDS = "UPDATE public.room_configurations SET available_beds = 0 WHERE property_id = :id"
_BEDS = "SELECT sum(available_beds) FROM public.room_configurations WHERE property_id = :id"
_GUEST_CONTEXT = "SELECT set_config('app.user_id', '', true), set_config('app.role', 'guest', true)"
_ELIGIBLE_LISTINGS = (
    "SELECT id, owner_id FROM public.properties WHERE id = ANY(:ids) "
    "AND status = 'approved' AND public.dormiostay_is_eligible_owner(owner_id)"
)
_OBSERVED_PATHS = {
    "properties": "SELECT id FROM public.properties WHERE id = ANY(:ids)",
    "rooms": "SELECT property_id FROM public.room_configurations WHERE property_id = ANY(:ids)",
    "images": "SELECT property_id FROM public.property_images WHERE property_id = ANY(:ids)",
    "amenities": "SELECT property_id FROM public.property_amenities WHERE property_id = ANY(:ids)",
    "view": (
        "SELECT property_id FROM public.public_property_locations WHERE property_id = ANY(:ids)"
    ),
    "visible_owner_ids": "SELECT DISTINCT owner_id FROM public.properties WHERE id = ANY(:ids)",
}
_PUBLIC_READ_PLAN = (
    "EXPLAIN (ANALYZE, VERBOSE, FORMAT JSON) SELECT p.id, v.location_id, "
    "(SELECT min(r.monthly_rent) FROM public.room_configurations r "
    "WHERE r.property_id = p.id), "
    "(SELECT count(*) FROM public.property_amenities pa WHERE pa.property_id = p.id), "
    "(SELECT count(*) FROM public.property_images pi WHERE pi.property_id = p.id) "
    "FROM public.properties p "
    "LEFT JOIN public.public_property_locations v ON v.property_id = p.id "
    "WHERE p.id = ANY(:ids)"
)


def _plan_nodes(node: dict[str, Any]) -> list[dict[str, Any]]:
    nodes = [node]
    for child in node.get("Plans", []):
        nodes.extend(_plan_nodes(child))
    return nodes


def _raw_context(role: str, user_id: str) -> str:
    return (
        f"SELECT set_config('app.role', '{role}', true), "
        f"set_config('app.user_id', '{user_id}', true)"
    )


async def _assert_owner_set_objects(guard: AsyncSession) -> None:
    """Installed 0009 objects, read from the catalog as the restricted runtime role."""
    owner = await guard.scalar(
        text(
            "SELECT relowner::regrole::text FROM pg_class WHERE oid = 'public.properties'::regclass"
        )
    )
    assert owner and owner != "dormiostay_app"
    fn = (
        await guard.execute(
            text(
                "SELECT proowner::regrole::text, prosecdef, provolatile::text, proconfig, "
                "proretset, pg_get_function_arguments(oid) FROM pg_proc "
                f"WHERE oid = {_OWNER_SET_SIG}"
            )
        )
    ).one()
    assert tuple(fn) == (owner, True, "s", ["search_path=pg_catalog"], True, "")
    grants = (
        await guard.execute(
            text(
                "SELECT CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END, "
                "a.privilege_type FROM pg_proc p, aclexplode(p.proacl) a "
                f"WHERE p.oid = {_OWNER_SET_SIG}"
            )
        )
    ).all()
    assert sorted(tuple(g) for g in grants) == sorted(
        [(owner, "EXECUTE"), ("dormiostay_app", "EXECUTE")]
    )
    readers = (
        await guard.execute(
            text(
                "SELECT tablename, roles::text[], cmd, qual FROM pg_policies "
                "WHERE schemaname = 'public' AND policyname = 'listing_owner_set_reader'"
            )
        )
    ).all()
    assert sorted(tuple(r) for r in readers) == [
        (t, [owner], "SELECT", "true") for t in ("host_applications", "properties", "users")
    ]
    member = await guard.scalar(
        text("SELECT pg_has_role('dormiostay_app', :r, 'MEMBER')"), {"r": owner}
    )
    assert member is False
    quals = {
        (str(t), str(n)): str(q)
        for t, n, q in (
            await guard.execute(
                text(
                    "SELECT tablename, policyname, qual FROM pg_policies "
                    "WHERE schemaname = 'public' AND cmd = 'SELECT'"
                )
            )
        ).all()
    }
    for key in _PUBLIC_SELECT_POLICIES:
        assert _OWNER_SET_FN in quals[key], key
        assert "dormiostay_is_eligible_owner" not in quals[key], key
    view_def, view_opts = (
        await guard.execute(
            text(
                "SELECT pg_get_viewdef(oid), reloptions FROM pg_class "
                "WHERE oid = 'public.public_property_locations'::regclass"
            )
        )
    ).one()
    assert _OWNER_SET_FN in view_def and "dormiostay_is_eligible_owner" not in view_def
    assert view_opts == ["security_barrier=true"]
    view_cols = (
        await guard.scalars(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = 'public' AND table_name = 'public_property_locations' "
                "ORDER BY ordinal_position"
            )
        )
    ).all()
    assert view_cols == _PUBLIC_VIEW_COLUMNS


async def test_t24_03_public_listing_owner_set_security_and_equivalence() -> None:
    """Migration 0009 keeps the 0008 eligibility semantics without per-row evaluation."""
    db_url, db_name = _postgres_env_or_skip()
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    uid = uuid4().hex[:8]
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            assert await conn.scalar(text("SELECT current_user")) == "dormiostay_app"
        async with factory() as guard:
            await verify_runtime_role(guard)
            await _assert_owner_set_objects(guard)

        # Owners: A, E, F eligible with approved listings; B eligible without an approved
        # listing; C suspended and D rejected, both with approved listings.
        admin = await _seed_user(factory, email=f"t24-set-admin-{uid}@example.com", role="admin")
        tenant = await _seed_user(factory, email=f"t24-set-tenant-{uid}@example.com", role="tenant")
        owners = {
            key: await _seed_user(
                factory,
                email=f"t24-set-owner-{key.lower()}-{uid}@example.com",
                role="owner",
                status="suspended" if key == "C" else "active",
            )
            for key in "ABCDEF"
        }
        host_apps = {key: uuid4() for key in owners}
        async with system_transaction(factory) as s:
            s.add_all(
                [
                    HostApplication(
                        id=host_apps[key],
                        owner_id=user.id,
                        status="rejected" if key == "D" else "approved",
                        legal_name=f"Set Host {key}",
                        contact_phone="9876500009",
                        property_address="Gangtok",
                    )
                    for key, user in owners.items()
                ]
            )
        async with verified_transaction(factory, role="admin", user_id=admin.id) as s:
            cat = PropertyCategory(id=uuid4(), name=f"SetCat-{uid}", is_active=True)
            loc = Location(
                id=uuid4(), name=f"SetLoc-{uid}", type="city", aliases=[], is_active=True
            )
            amen = Amenity(id=uuid4(), name=f"SetAmen-{uid}", icon="wifi", is_active=True)
            s.add_all([cat, loc, amen])
        layout = {
            "A1": ("A", "approved"),
            "A2": ("A", "approved"),
            "A3": ("A", "draft"),
            "B1": ("B", "draft"),
            "C1": ("C", "approved"),
            "D1": ("D", "approved"),
            "E1": ("E", "approved"),
            "F1": ("F", "approved"),
        }
        props = {key: uuid4() for key in layout}
        now = datetime.now(UTC)
        async with system_transaction(factory) as s:
            for key, (owner_key, status_val) in layout.items():
                s.add(
                    Property(
                        id=props[key],
                        owner_id=owners[owner_key].id,
                        name=f"Set Stay {key}",
                        slug=f"set-stay-{key.lower()}-{uid}",
                        category_id=cat.id,
                        gender_policy="coed",
                        food_policy="optional",
                        visitor_policy="allowed_daytime",
                        smoking_policy="not_allowed",
                        status=status_val,
                        verification_status="unverified",
                        published_at=now if status_val == "approved" else None,
                        last_availability_update_at=now,
                    )
                )
            await s.flush()
            for key, pid in props.items():
                s.add_all(
                    [
                        PropertyLocation(
                            id=uuid4(),
                            property_id=pid,
                            location_id=loc.id,
                            private_full_address=f"Private Door {key}",
                            public_address_text="Public area",
                            latitude=27.31,
                            longitude=88.59,
                            public_latitude=27.32,
                            public_longitude=88.60,
                            show_exact_location=False,
                            landmark="Junction",
                        ),
                        RoomConfiguration(
                            id=uuid4(),
                            property_id=pid,
                            sharing_type="double",
                            monthly_rent=6000,
                            security_deposit=6000,
                            total_beds=4,
                            available_beds=2,
                            is_active=True,
                        ),
                        PropertyImage(
                            id=uuid4(),
                            property_id=pid,
                            cloudinary_public_id=f"t24set/{pid}",
                            url=f"https://res.cloudinary.com/demo/image/upload/{pid}.jpg",
                            alt_text="cover",
                            sort_order=0,
                            is_cover=True,
                            is_active=True,
                        ),
                        PropertyAmenity(id=uuid4(), property_id=pid, amenity_id=amen.id),
                    ]
                )
        pids = list(props.values())
        owner_ids = [user.id for user in owners.values()]
        all_pids = set(pids)
        by_owner = {k: {props[p] for p, (o, _) in layout.items() if o == k} for k in owners}

        async def oracle() -> tuple[set[UUID], set[UUID]]:
            """The preserved scalar rule (0008 semantics), evaluated in system context."""
            async with system_transaction(factory) as s:
                rows = (await s.execute(text(_ELIGIBLE_LISTINGS), {"ids": pids})).all()
            return {r[0] for r in rows}, {r[1] for r in rows}

        async def observe(session: AsyncSession) -> dict[str, set[UUID]]:
            seen = {
                name: set((await session.scalars(text(sql), {"ids": pids})).all())
                for name, sql in _OBSERVED_PATHS.items()
            }
            owner_set_sql = f"SELECT o FROM public.{_OWNER_SET_FN}() o WHERE o = ANY(:owners)"
            seen["owner_set"] = set(
                (await session.scalars(text(owner_set_sql), {"owners": owner_ids})).all()
            )
            return seen

        public, owner_set = await oracle()
        assert public == {props["A1"], props["A2"], props["E1"], props["F1"]}
        assert owner_set == {owners[k].id for k in "AEF"}

        # Old/new equivalence per supported context; the owner set never exceeds the Owner
        # IDs that context can already read, and excludes Owners without an approved listing.
        contexts: list[tuple[str, Role, UUID | None, set[UUID], set[UUID]]] = [
            ("guest", "guest", None, public, public),
            ("tenant", "tenant", tenant.id, public, public),
            ("owning owner", "owner", owners["A"].id, public | by_owner["A"], public),
            ("unrelated owner", "owner", owners["F"].id, public | by_owner["F"], public),
            ("rejected owner", "owner", owners["D"].id, public | by_owner["D"], public),
            ("suspended owner", "owner", owners["C"].id, public | by_owner["C"], public),
            ("admin", "admin", admin.id, all_pids, public),
            ("system", "system", None, all_pids, set()),
        ]
        for label, role, user_id, rows_expected, view_expected in contexts:
            async with verified_transaction(factory, user_id, role) as s:
                seen = await observe(s)
            for path in ("properties", "rooms", "images", "amenities"):
                assert seen[path] == rows_expected, (label, path)
            assert seen["view"] == view_expected, label
            assert seen["owner_set"] == owner_set, label
            assert seen["owner_set"] <= seen["visible_owner_ids"], label
        invalid_contexts = {
            "missing": None,
            "malformed identity": _raw_context("tenant", "not-a-uuid"),
            "guest with identity": _raw_context("guest", str(tenant.id)),
            "unknown role": _raw_context("superuser", ""),
            "system with identity": _raw_context("system", str(admin.id)),
        }
        for label, context_sql in invalid_contexts.items():
            async with factory() as s, s.begin():
                await verify_runtime_role(s)
                if context_sql:
                    await s.execute(text(context_sql))
                seen = await observe(s)
            assert all(not v for v in seen.values()), (label, seen)

        # Direct restricted-role SQL: hidden coordinates and private addresses stay unavailable.
        async with verified_transaction(factory, role="guest") as s:
            for private_cols in ("private_full_address", "latitude, longitude"):
                with pytest.raises(DBAPIError):
                    async with s.begin_nested():
                        await s.execute(
                            text(f"SELECT {private_cols} FROM public.public_property_locations")
                        )
            hidden = await s.scalar(
                text(
                    "SELECT count(*) FROM public.property_locations WHERE property_id = ANY(:ids)"
                ),
                {"ids": pids},
            )
            assert hidden == 0

        async def guest_visible() -> tuple[set[UUID], set[UUID]]:
            async with verified_transaction(factory, role="guest") as s:
                seen = await observe(s)
            assert seen["rooms"] == seen["properties"] == seen["view"]
            return seen["properties"], seen["owner_set"]

        # One REPEATABLE READ, READ ONLY guest snapshot keeps its view of a committed Owner
        # suspension; the next transaction observes it.
        async with factory() as snap, snap.begin():
            await snap.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
            await snap.execute(text(_GUEST_CONTEXT))
            await verify_runtime_role(snap)
            assert (await observe(snap))["properties"] == public
            async with system_transaction(factory) as w:
                row = await w.get(User, owners["E"].id)
                assert row is not None
                row.status = "suspended"
            in_flight = await observe(snap)
            assert in_flight["properties"] == public
            assert owners["E"].id in in_flight["owner_set"]
        without_e = (public - {props["E1"]}, owner_set - {owners["E"].id})
        assert await guest_visible() == without_e

        with_b = public | {props["B1"]}
        owners_with_b = owner_set | {owners["B"].id}
        users_sql = "UPDATE public.users SET status = :v WHERE id = :id"
        host_sql = "UPDATE public.host_applications SET status = :v WHERE id = :id"
        listing_sql = (
            "UPDATE public.properties SET status = :v, published_at = now() WHERE id = :id"
        )
        transitions = [
            ("owner reactivation", users_sql, "active", owners["E"].id, (public, owner_set)),
            ("host application rejection", host_sql, "rejected", host_apps["E"], without_e),
            (
                "host application approval",
                host_sql,
                "approved",
                host_apps["E"],
                (public, owner_set),
            ),
            ("listing approval", listing_sql, "approved", props["B1"], (with_b, owners_with_b)),
            (
                "listing suspension",
                listing_sql,
                "suspended",
                props["A1"],
                (with_b - {props["A1"]}, owners_with_b),
            ),
        ]
        for label, sql, value, target, expected in transitions:
            async with system_transaction(factory) as w:
                changed = await w.execute(text(sql), {"v": value, "id": target})
                assert cast(Any, changed).rowcount == 1, label
            assert await oracle() == expected, label
            assert await guest_visible() == expected, label
        async with system_transaction(factory) as w:
            await w.execute(
                text(_ZERO_BEDS),
                {"id": props["A2"]},
            )
        async with verified_transaction(factory, role="guest") as s:
            beds = await s.scalar(
                text(_BEDS),
                {"id": props["A2"]},
            )
        assert beds == 0

        # Execution evidence: each policy/view instance builds the owner set once, and the
        # per-row scalar eligibility function is absent from the public read path.
        async with factory() as s, s.begin():
            await s.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
            await s.execute(text(_GUEST_CONTEXT))
            await verify_runtime_role(s)
            raw_plan = await s.scalar(text(_PUBLIC_READ_PLAN), {"ids": pids})
        plan_doc = raw_plan if isinstance(raw_plan, list) else json.loads(raw_plan)
        nodes = _plan_nodes(plan_doc[0]["Plan"])
        set_nodes = [n for n in nodes if any(_OWNER_SET_FN in o for o in n.get("Output", []))]
        loops = [n["Actual Loops"] for n in set_nodes]
        # Each instance is built at most once (0 when PostgreSQL short-circuits its branch).
        assert max(loops) == 1 and loops.count(1) >= 4, loops
        assert "dormiostay_is_eligible_owner" not in json.dumps(plan_doc)
    finally:
        await engine.dispose()


async def test_t24_04_viewport_bbox_privacy_filters_and_pagination() -> None:
    """T-26 `bbox`: public coordinates only, all filters intersected, totals before paging."""
    db_url, db_name = _postgres_env_or_skip()
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    uid = uuid4().hex[:8]
    # A per-run area far from every other fixture; two-decimal values round-trip exactly.
    lat0 = round(-40 + int(uid[:4], 16) % 8000 / 100, 2)
    lon0 = round(-170 + int(uid[4:8], 16) % 30000 / 100, 2)

    def at(dlat: float, dlon: float) -> tuple[float, float]:
        return round(lat0 + dlat, 3), round(lon0 + dlon, 3)

    def bbox(w: float, s: float, e: float, n: float) -> str:
        return ",".join(repr(round(v, 3)) for v in (lon0 + w, lat0 + s, lon0 + e, lat0 + n))

    area = bbox(0, 0, 0.2, 0.2)
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            assert await conn.scalar(text("SELECT current_user")) == "dormiostay_app"
        async with factory() as guard:
            await verify_runtime_role(guard)

        admin = await _seed_user(factory, email=f"t26-admin-{uid}@example.com", role="admin")
        owner_ok = await _seed_user(factory, email=f"t26-owner-{uid}@example.com", role="owner")
        owner_susp = await _seed_user(
            factory, email=f"t26-owner-susp-{uid}@example.com", role="owner", status="suspended"
        )
        async with system_transaction(factory) as s:
            s.add_all(
                [
                    HostApplication(
                        id=uuid4(),
                        owner_id=o.id,
                        status="approved",
                        legal_name="T26 Host",
                        contact_phone="9876500026",
                        property_address="Gangtok",
                    )
                    for o in (owner_ok, owner_susp)
                ]
            )
        async with verified_transaction(factory, role="admin", user_id=admin.id) as s:
            cat = PropertyCategory(id=uuid4(), name=f"PG T26 {uid}", is_active=True)
            city = Location(id=uuid4(), name=f"T26City-{uid}", type="city", is_active=True)
            hood = Location(
                id=uuid4(),
                name=f"T26Hood-{uid}",
                type="neighbourhood",
                parent_id=city.id,
                is_active=True,
            )
            inst_lat, inst_lon = at(0.1, 0.1)
            inst = Institution(
                id=uuid4(),
                name=f"T26 Campus {uid}",
                location_id=city.id,
                latitude=inst_lat,
                longitude=inst_lon,
                is_active=True,
            )
            a1 = Amenity(id=uuid4(), name=f"T26WiFi-{uid}", icon="wifi", is_active=True)
            a2 = Amenity(id=uuid4(), name=f"T26Meals-{uid}", icon="utensils", is_active=True)
            a_only = Amenity(id=uuid4(), name=f"T26NoLoc-{uid}", icon="tag", is_active=True)
            s.add_all([cat, city, hood, inst, a1, a2, a_only])

        async def make(
            name: str,
            *,
            public: tuple[float, float] | None,
            private: tuple[float, float] | None = None,
            owner: User = owner_ok,
            loc: Location = city,
            status_val: str = "approved",
            verified: str = "unverified",
            gender: str = "coed",
            rooms: list[tuple[str, int, int, int]] | None = None,
            amenities: list[Amenity] | None = None,
        ) -> Property:
            prop = Property(
                id=uuid4(),
                owner_id=owner.id,
                name=name,
                slug=f"t26-{name.lower().replace(' ', '-')}-{uid}",
                category_id=cat.id,
                gender_policy=gender,
                food_policy="optional",
                visitor_policy="allowed_daytime",
                smoking_policy="not_allowed",
                status=status_val,
                verification_status=verified,
                published_at=datetime.now(UTC) if status_val == "approved" else None,
                last_availability_update_at=datetime.now(UTC),
            )
            async with system_transaction(factory) as s:
                s.add(prop)
                await s.flush()
                if public is not None:
                    exact = private is None
                    priv = public if private is None else private
                    s.add(
                        PropertyLocation(
                            id=uuid4(),
                            property_id=prop.id,
                            location_id=loc.id,
                            private_full_address=f"Secret door {name}",
                            public_address_text=f"Public area {loc.name}",
                            latitude=priv[0],
                            longitude=priv[1],
                            public_latitude=public[0],
                            public_longitude=public[1],
                            show_exact_location=exact,
                        )
                    )
                for r_type, rent, total_beds, avail in rooms or [("double", 6000, 4, 2)]:
                    s.add(
                        RoomConfiguration(
                            id=uuid4(),
                            property_id=prop.id,
                            sharing_type=r_type,
                            monthly_rent=rent,
                            security_deposit=rent,
                            total_beds=total_beds,
                            available_beds=avail,
                            is_active=True,
                        )
                    )
                for am in amenities or []:
                    s.add(PropertyAmenity(id=uuid4(), property_id=prop.id, amenity_id=am.id))
            return prop

        genders = ("boys", "girls", "coed")
        inside: list[Property] = []
        meta: dict[UUID, dict[str, Any]] = {}
        for i in range(14):
            sharing = "double" if i % 2 == 0 else "single"
            prop = await make(
                f"Inside {i:02d}",
                public=at(0.01 + 0.01 * i, 0.01 + 0.01 * i),
                loc=hood if i % 2 else city,
                verified="verified" if i % 4 == 0 else "unverified",
                gender=genders[i % 3],
                rooms=[(sharing, 5000 + 100 * i, 4, 1 + i % 3)],
                amenities=[a1, a2] if i % 3 == 0 else [a1],
            )
            inside.append(prop)
            meta[prop.id] = {"i": i, "sharing": sharing, "gender": genders[i % 3]}
        same_room = await make(
            "Same Room",
            public=at(0.15, 0.05),
            rooms=[("single", 4000, 2, 0), ("double", 9000, 4, 2)],
        )
        edge_sw = await make("Edge SW", public=at(0, 0))
        edge_ne = await make("Edge NE", public=at(0.2, 0.2))
        # Hidden exact point inside, permitted public point outside the east edge: excluded.
        priv_in = await make("Private Inside", public=at(0.1, 0.203), private=at(0.1, 0.199))
        # Hidden exact point outside, permitted public point inside: included.
        pub_in = await make("Public Inside", public=at(0.1, 0.196), private=at(0.1, 0.204))
        outside = await make("Outside", public=at(0.3, 0.1))
        hidden = [
            await make(f"Hidden {st}", public=at(0.05, 0.12), status_val=st)
            for st in ("draft", "pending_review", "changes_requested", "rejected", "suspended")
        ]
        hidden.append(await make("Hidden Owner", public=at(0.05, 0.13), owner=owner_susp))
        no_location = await make("No Location", public=None, amenities=[a_only])

        expected = {p.id for p in inside} | {same_room.id, edge_sw.id, edge_ne.id, pub_in.id}
        excluded = {priv_in.id, outside.id, no_location.id, *(p.id for p in hidden)}
        assert len(expected) == 18

        app = create_app(_test_settings(db_url))
        app.state.database_engine = engine
        statements: list[str] = []

        @event.listens_for(engine.sync_engine, "before_cursor_execute")
        def capture(*args: Any) -> None:
            statements.append(args[2])

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://localhost"
        ) as client:

            async def get(**params: Any) -> dict[str, Any]:
                res = await client.get("/api/v1/properties", params=params)
                assert res.status_code == 200, res.text
                body = cast(dict[str, Any], res.json())
                # Every area response confirms the canonical applied area; others never carry it.
                if "bbox" in params:
                    expected_area = SearchBoundingBox.parse(params["bbox"]).canonical
                    assert body.get("applied_bbox") == expected_area, params
                else:
                    assert "applied_bbox" not in body, params
                return body

            async def all_ids(**params: Any) -> list[UUID]:
                first = await get(**params, page=1)
                pages = [first]
                for page in range(2, -(-first["total"] // 12) + 1):
                    pages.append(await get(**params, page=page))
                ids = [UUID(item["id"]) for p in pages for item in p["items"]]
                assert len(ids) == len(set(ids)) == first["total"], params
                return ids

            # Totals and pagination are computed after the area filter; > 12 matches, 2 pages.
            for sort in ("relevance", "price_asc", "price_desc", "recent"):
                p1 = await get(bbox=area, sort=sort)
                assert (p1["total"], len(p1["items"]), p1["page_size"]) == (18, 12, 12), sort
                p2 = await get(bbox=area, sort=sort, page=2)
                assert len(p2["items"]) == 6
                assert (await get(bbox=area, sort=sort))["items"] == p1["items"]  # stable
                ids = {UUID(i["id"]) for i in p1["items"] + p2["items"]}
                assert ids == expected and not ids & excluded, sort
            assert (await get(bbox=area, page=3))["items"] == []
            cheapest = (await get(bbox=area, sort="price_asc"))["items"]
            rents = [i["starting_monthly_rent"] for i in cheapest]
            assert rents == sorted(rents)

            # Private-coordinate regression and approximate projection.
            private_area = bbox(0.198, 0.099, 0.2, 0.101)
            only_private = await get(bbox=private_area)
            assert only_private == {
                "items": [],
                "total": 0,
                "page": 1,
                "page_size": 12,
                "applied_bbox": SearchBoundingBox.parse(private_area).canonical,
            }
            only_public = await get(bbox=bbox(0.195, 0.099, 0.197, 0.101))
            assert [i["id"] for i in only_public["items"]] == [str(pub_in.id)]
            loc = only_public["items"][0]["location"]
            assert (loc["public_latitude"], loc["public_longitude"]) == at(0.1, 0.196)
            assert loc["is_exact_location"] is False
            assert "latitude" not in loc and "private_full_address" not in loc

            # Inclusive edges, empty viewport, and listings without a public location.
            edges = await all_ids(bbox=bbox(-0.001, -0.001, 0.0, 0.0))
            assert edges == [edge_sw.id]
            assert (await get(bbox=bbox(0.5, 0.5, 0.6, 0.6)))["total"] == 0
            no_loc_plain = await get(amenities=str(a_only.id))
            assert [i["id"] for i in no_loc_plain["items"]] == [str(no_location.id)]
            assert no_loc_plain["items"][0]["location"] is None
            assert (await get(amenities=str(a_only.id), bbox=area))["total"] == 0

            # Every existing filter intersects with the area.
            in_hood = {p.id for p in inside if meta[p.id]["i"] % 2}
            assert set(await all_ids(bbox=area, location_id=str(hood.id))) == in_hood
            girls = {p.id for p in inside if meta[p.id]["gender"] == "girls"}
            assert set(await all_ids(bbox=area, gender_policy="girls")) == girls
            both = {p.id for p in inside if meta[p.id]["i"] % 3 == 0}
            assert set(await all_ids(bbox=area, amenities=[str(a1.id), str(a2.id)])) == both
            verified = {p.id for p in inside if meta[p.id]["i"] % 4 == 0}
            assert set(await all_ids(bbox=area, verified_only="true")) == verified
            # Same-room matching: the single room has no beds, so `single+available` excludes it.
            singles = {p.id for p in inside if meta[p.id]["sharing"] == "single"}
            assert (
                set(await all_ids(bbox=area, sharing_type="single", available_only="true"))
                == singles
            )
            dbl = await get(bbox=area, sharing_type="double", min_rent=8500, available_only="true")
            assert [i["id"] for i in dbl["items"]] == [str(same_room.id)]
            assert dbl["items"][0]["starting_monthly_rent"] == 9000
            assert dbl["items"][0]["matching_available_beds"] == 2

            # Distance semantics are unchanged: straight-line from the campus to public points.
            dist_ids = await all_ids(bbox=area, institution_id=str(inst.id), sort="distance")
            assert set(dist_ids) == expected
            dist_items = (await get(bbox=area, institution_id=str(inst.id), sort="distance"))[
                "items"
            ]
            dists = [i["distance_km"] for i in dist_items]
            assert dists == sorted(dists)
            for item in dist_items:
                pl = item["location"]
                want = haversine_distance_km(
                    inst_lat, inst_lon, pl["public_latitude"], pl["public_longitude"]
                )
                assert abs(item["distance_km"] - want) <= 0.001

            # Omitting bbox is unchanged, and an all-covering bbox is equivalent for this city.
            city_ids = await all_ids(location_id=str(city.id))
            assert set(city_ids) == expected | {priv_in.id, outside.id}
            for page in (1, 2):
                plain = await get(location_id=str(city.id), page=page)
                covered_bbox = bbox(-1, -1, 1, 1)
                covered = await get(location_id=str(city.id), bbox=covered_bbox, page=page)
                # Only the T-26 confirmation differs; an ordinary search never carries it.
                assert "applied_bbox" not in plain
                applied = covered.pop("applied_bbox")
                assert applied == SearchBoundingBox.parse(covered_bbox).canonical
                assert plain == covered

            # Invalid bounds are rejected before any search runs.
            for bad in ("1,2,3", "10,0,9,1", "179,0,-179,1", "0,0,6,1", "nan,0,1,1"):
                res = await client.get("/api/v1/properties", params={"bbox": bad})
                assert res.status_code == 422 and "bbox" in res.json()["error"]["fields"]

            # The area predicate reads only the restricted public projection.
            statements.clear()
            await get(bbox=area)
            joined = "\n".join(statements)
            assert "public_property_locations" in joined
            assert "rolbypassrls" in joined
            assert re.search(r"(?<![\w.])property_locations\b", joined) is None
            assert "private_full_address" not in joined
        event.remove(engine.sync_engine, "before_cursor_execute", capture)
    finally:
        await engine.dispose()
