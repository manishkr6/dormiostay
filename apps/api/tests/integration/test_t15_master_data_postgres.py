"""Real PostgreSQL integration and RLS tests for T-15 Master Data & seed_locations."""

from __future__ import annotations

import asyncio
import os
import time
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.security import hash_password
from app.core.totp import compute_totp_code, encrypt_totp_secret, generate_totp_secret
from app.db.models import (
    Amenity,
    AuditLog,
    Institution,
    Location,
    PropertyCategory,
    User,
    UserProfile,
)
from app.db.models.admin_mfa import AdminMfa
from app.db.session import (
    create_engine,
    system_transaction,
    verified_transaction,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.master_data import LocationCreateRequest, LocationUpdateRequest
from app.services import master_data_service
from scripts.seed_locations import (
    LOCATION_COORDINATES,
    SEED_RLS_ADMIN_UUID,
    seed_master_data,
)

pytestmark = pytest.mark.anyio


def _postgres_env_or_skip() -> tuple[str, str]:
    enabled = os.environ.get("T06_POSTGRES_TEST") == "1"
    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not enabled:
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    if not raw_url or not db_name:
        pytest.fail("T06_POSTGRES_TEST=1 requires TEST_DATABASE_URL and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    return str(validated.render_as_string(hide_password=False)), db_name


def _test_settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t15-pg-integration-csrf-secret-key-32chars",
        totp_encryption_key="MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
        rate_limit_enabled=False,
    )


async def _verify_concurrent_create(factory: async_sessionmaker[AsyncSession], actor: UUID) -> None:
    name = f"Concurrent city {uuid4()}"
    payload = LocationCreateRequest(name=name, type="city")
    loop = asyncio.get_running_loop()
    contender_pid: asyncio.Future[int] = loop.create_future()

    async def create_again() -> None:
        async with verified_transaction(factory, actor, "admin") as s:
            contender_pid.set_result(await s.scalar(text("SELECT pg_backend_pid()")))
            await master_data_service.create_location(s, actor_id=actor, payload=payload, ip=None)

    async with asyncio.timeout(8):
        task = None
        try:
            async with verified_transaction(factory, actor, "admin") as first:
                winner = await master_data_service.create_location(
                    first, actor_id=actor, payload=payload, ip=None
                )
                assert await first.scalar(text("SELECT current_setting('app.role')")) == "admin"
                task = asyncio.create_task(create_again())
                pid = await contender_pid
                while not await first.scalar(
                    text("SELECT pg_backend_pid() = ANY(pg_blocking_pids(:pid))"), {"pid": pid}
                ):
                    await asyncio.sleep(0.01)
            with pytest.raises(AppError) as conflict:
                await task
            assert conflict.value.code == "DUPLICATE_LOCATION"
        finally:
            if task is not None and not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
    async with verified_transaction(factory, actor, "admin") as observer:
        assert (
            await observer.scalars(select(Location.id).where(Location.name == name))
        ).one() == winner.id
        log = (
            await observer.scalars(select(AuditLog).where(AuditLog.target_id == winner.id))
        ).one()
        assert (log.actor_id, log.action) == (actor, "location.create")

    # A missing audit actor violates the real foreign key after the catalog INSERT.
    failed = LocationCreateRequest(name=f"Rolled back {uuid4()}", type="city")
    with pytest.raises(IntegrityError) as audit_error:
        async with verified_transaction(factory, actor, "admin") as s:
            await master_data_service.create_location(s, actor_id=uuid4(), payload=failed, ip=None)
    assert getattr(audit_error.value.orig, "sqlstate", None) == "23503"
    async with verified_transaction(factory, actor, "admin") as observer:
        assert (
            await observer.scalar(select(Location.id).where(Location.name == failed.name)) is None
        )


async def _verify_opposing_parent_updates(
    factory: async_sessionmaker[AsyncSession], actor: UUID
) -> None:
    # Each edit alone can turn one root city into a neighbourhood of the other.
    async with verified_transaction(factory, actor, "admin") as s:
        roots = [
            await master_data_service.create_location(
                s,
                actor_id=actor,
                payload=LocationCreateRequest(name=f"Root {uuid4()}", type="city"),
                ip=None,
            )
            for _ in range(2)
        ]
    a, b = (row.id for row in roots)
    pid_future: asyncio.Future[int] = asyncio.get_running_loop().create_future()

    async def reverse() -> None:
        async with verified_transaction(factory, actor, "admin") as s:
            pid_future.set_result(await s.scalar(text("SELECT pg_backend_pid()")))
            await master_data_service.update_location(
                s,
                actor_id=actor,
                location_id=b,
                payload=LocationUpdateRequest(type="neighbourhood", parent_id=a),
                ip=None,
            )

    async with asyncio.timeout(8):
        contender = None
        try:
            async with verified_transaction(factory, actor, "admin") as first:
                await master_data_service.update_location(
                    first,
                    actor_id=actor,
                    location_id=a,
                    payload=LocationUpdateRequest(type="neighbourhood", parent_id=b),
                    ip=None,
                )
                contender = asyncio.create_task(reverse())
                pid = await pid_future
                while not await first.scalar(
                    text("SELECT pg_backend_pid() = ANY(pg_blocking_pids(:pid))"), {"pid": pid}
                ):
                    await asyncio.sleep(0.01)
            with pytest.raises(AppError) as rejected:
                await contender
            assert rejected.value.code == "INVALID_LOCATION_HIERARCHY"
        finally:
            if contender is not None and not contender.done():
                contender.cancel()
                await asyncio.gather(contender, return_exceptions=True)
    async with verified_transaction(factory, actor, "admin") as observer:
        rows = (await observer.scalars(select(Location).where(Location.id.in_([a, b])))).all()
        assert {row.id: (row.type, row.parent_id) for row in rows} == {
            a: ("neighbourhood", b),
            b: ("city", None),
        }
        updates = (
            await observer.scalars(
                select(AuditLog.target_id).where(
                    AuditLog.target_id.in_([a, b]), AuditLog.action == "location.update"
                )
            )
        ).all()
        assert updates == [a]


async def test_t15_master_data_crud_rls_audit_and_seed() -> None:
    db_url, db_name = _postgres_env_or_skip()

    settings = _test_settings(db_url)
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings
    engine = create_engine(db_url)
    app.state.database_engine = engine
    async with engine.connect() as conn:
        await verify_test_connection(conn, db_name)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    created_user_ids: list[str] = []
    created_location_ids: list[str] = []
    created_institution_ids: list[str] = []
    created_amenity_ids: list[str] = []
    created_category_ids: list[str] = []

    try:
        # 1. Verify seed_locations.py idempotency + non-reactivation
        async with verified_transaction(factory, user_id=SEED_RLS_ADMIN_UUID, role="admin") as s:
            first_counts = await seed_master_data(s)
            assert first_counts["locations"] >= 0
            second_counts = await seed_master_data(s)
            assert second_counts == {
                "locations": 0,
                "institutions": 0,
                "amenities": 0,
                "categories": 0,
            }
            # Only an empty pair of coordinates is filled. A saved one is kept.
            async with s.begin_nested() as probe:
                places = {
                    loc.name: loc
                    for loc in await s.scalars(
                        select(Location).where(Location.name.in_(("Tadong", "Rangpo")))
                    )
                }
                places["Tadong"].latitude = places["Tadong"].longitude = None
                places["Rangpo"].latitude, places["Rangpo"].longitude = 27.0, 88.0
                await s.flush()
                assert (await seed_master_data(s))["locations"] == 1
                stored = {
                    name: (latitude, longitude)
                    for name, latitude, longitude in await s.execute(
                        select(Location.name, Location.latitude, Location.longitude).where(
                            Location.name.in_(places)
                        )
                    )
                }
                assert stored == {
                    "Tadong": LOCATION_COORDINATES[("neighbourhood", "Tadong")],
                    "Rangpo": (27.0, 88.0),
                }
                await probe.rollback()

        # 2. Verify non-admin RLS blocks direct INSERT on catalog tables
        with pytest.raises(DBAPIError):
            async with verified_transaction(factory, role="guest") as s:
                s.add(PropertyCategory(name=f"Blocked-{uuid4()}"))
                await s.flush()

        with pytest.raises(DBAPIError):
            async with verified_transaction(factory, user_id=uuid4(), role="tenant") as s:
                s.add(Amenity(name=f"Blocked-{uuid4()}"))
                await s.flush()

        # 3. Create verified tenant + MFA-verified admin users
        tenant_email = f"t15-tenant-{uuid4().hex[:8]}@dormiostay.test"
        admin_email = f"t15-admin-{uuid4().hex[:8]}@dormiostay.test"
        password = "StrongPassword#2026!"
        totp_secret = generate_totp_secret()

        async with system_transaction(factory) as s:
            pw_hash = hash_password(password)
            t_user = User(
                email=tenant_email,
                password_hash=pw_hash,
                role="tenant",
                status="active",
            )
            s.add(t_user)
            await s.flush()
            await s.refresh(t_user)
            t_user.email_verified_at = t_user.created_at
            s.add(UserProfile(user_id=t_user.id, full_name="T15 Tenant"))
            created_user_ids.append(str(t_user.id))

            a_user = User(
                email=admin_email,
                password_hash=pw_hash,
                role="admin",
                status="active",
                email_verified_at=t_user.created_at,
            )
            s.add(a_user)
            await s.flush()
            created_user_ids.append(str(a_user.id))

            s.add(
                AdminMfa(
                    user_id=a_user.id,
                    encrypted_totp_secret=encrypt_totp_secret(totp_secret, a_user.id, settings),
                    enabled_at=t_user.created_at,
                )
            )
            await s.flush()

        transport = httpx.ASGITransport(app=app)
        headers = {"Origin": "http://localhost:5173"}

        async with (
            httpx.AsyncClient(transport=transport, base_url="http://localhost") as anon,
            httpx.AsyncClient(transport=transport, base_url="http://localhost") as tenant_client,
            httpx.AsyncClient(transport=transport, base_url="http://localhost") as admin_client,
        ):
            # Tenant login
            csrf_t = await tenant_client.get("/api/v1/auth/csrf")
            assert csrf_t.status_code == 200
            t_csrf = csrf_t.json()["token"]
            t_login = await tenant_client.post(
                "/api/v1/auth/login",
                json={"email": tenant_email, "password": password, "client_type": "web"},
                headers={**headers, "X-CSRF-Token": t_csrf},
            )
            assert t_login.status_code == 200
            t_csrf = (await tenant_client.get("/api/v1/auth/csrf")).json()["token"]

            # Non-admin write returns 403 FORBIDDEN_ROLE
            for resource, create_body in (
                ("locations", {"name": "Forbidden", "type": "city"}),
                ("institutions", {"name": "Forbidden", "location_id": str(uuid4())}),
                ("amenities", {"name": "Forbidden"}),
                ("property-categories", {"name": "Forbidden"}),
            ):
                for method, suffix, body in (
                    ("POST", "", create_body),
                    ("PATCH", f"/{uuid4()}", {"is_active": False}),
                ):
                    denied = await tenant_client.request(
                        method,
                        f"/api/v1/admin/{resource}{suffix}",
                        json=body,
                        headers={**headers, "X-CSRF-Token": t_csrf},
                    )
                    assert denied.status_code == 403
                    assert denied.json()["error"]["code"] == "FORBIDDEN_ROLE"

            # Unauthenticated admin write returns 401/403
            r_anon = await anon.post(
                "/api/v1/admin/amenities",
                json={"name": f"Anon-{uuid4().hex[:6]}"},
                headers=headers,
            )
            assert r_anon.status_code in (401, 403)

            # Admin login + MFA
            a_csrf = (await admin_client.get("/api/v1/auth/csrf")).json()["token"]
            a_login = await admin_client.post(
                "/api/v1/auth/admin/login",
                json={"email": admin_email, "password": password},
                headers={**headers, "X-CSRF-Token": a_csrf},
            )
            assert a_login.status_code == 200
            a_csrf = (await admin_client.get("/api/v1/auth/csrf")).json()["token"]
            mfa_verify = await admin_client.post(
                "/api/v1/auth/admin/mfa/verify",
                json={
                    "code": compute_totp_code(totp_secret, int(time.time()) // 30),
                },
                headers={**headers, "X-CSRF-Token": a_csrf},
            )
            assert mfa_verify.status_code == 200
            a_csrf = (await admin_client.get("/api/v1/auth/csrf")).json()["token"]

            # Admin creates Location -> Institution -> Amenity -> Category
            city_res = await admin_client.post(
                "/api/v1/admin/locations",
                json={
                    "name": f"Namchi-{uuid4().hex[:6]}",
                    "type": "city",
                    "aliases": ["South Sikkim Hub"],
                    "display_order": 99,
                    "latitude": 27.1667,
                    "longitude": 88.3639,
                },
                headers={**headers, "X-CSRF-Token": a_csrf},
            )
            assert city_res.status_code == 201, city_res.text
            city_id = city_res.json()["id"]
            created_location_ids.append(city_id)

            inst_res = await admin_client.post(
                "/api/v1/admin/institutions",
                json={
                    "name": f"Sikkim Govt College {uuid4().hex[:6]}",
                    "location_id": city_id,
                    "latitude": 27.167,
                    "longitude": 88.364,
                    "aliases": ["SGC"],
                },
                headers={**headers, "X-CSRF-Token": a_csrf},
            )
            assert inst_res.status_code == 201, inst_res.text
            inst_id = inst_res.json()["id"]
            created_institution_ids.append(inst_id)

            am_res = await admin_client.post(
                "/api/v1/admin/amenities",
                json={"name": f"Solar Heater {uuid4().hex[:6]}", "icon": "sun"},
                headers={**headers, "X-CSRF-Token": a_csrf},
            )
            assert am_res.status_code == 201
            am_id = am_res.json()["id"]
            created_amenity_ids.append(am_id)

            cat_res = await admin_client.post(
                "/api/v1/admin/property-categories",
                json={"name": f"Studio PG {uuid4().hex[:6]}"},
                headers={**headers, "X-CSRF-Token": a_csrf},
            )
            assert cat_res.status_code == 201
            cat_id = cat_res.json()["id"]
            created_category_ids.append(cat_id)

            # Public read endpoints return newly created active records
            pub_locs = await anon.get("/api/v1/locations")
            assert pub_locs.status_code == 200
            assert any(item["id"] == city_id for item in pub_locs.json()["items"])

            # Soft-deactivate city & institution -> hidden from public, visible to admin, FKs intact
            deact_city = await admin_client.patch(
                f"/api/v1/admin/locations/{city_id}",
                json={"is_active": False},
                headers={**headers, "X-CSRF-Token": a_csrf},
            )
            assert deact_city.status_code == 200
            assert deact_city.json()["is_active"] is False

            pub_locs_after = await anon.get("/api/v1/locations")
            assert not any(item["id"] == city_id for item in pub_locs_after.json()["items"])

            admin_locs = await admin_client.get("/api/v1/admin/locations")
            assert any(
                item["id"] == city_id and item["is_active"] is False
                for item in admin_locs.json()["items"]
            )

            # Exercise a real seed natural key. Roll back the verification-only change.
            async with verified_transaction(
                factory, user_id=SEED_RLS_ADMIN_UUID, role="admin"
            ) as s:
                async with s.begin_nested() as probe:
                    wifi = (await s.scalars(select(Amenity).where(Amenity.name == "Wi-Fi"))).one()
                    wifi.is_active = False
                    await s.flush()
                    counts = await seed_master_data(s)
                    assert not any(counts.values())
                    await s.refresh(wifi)
                    assert wifi.is_active is False
                    wifi.name = f"Renamed {uuid4()}"
                    await s.flush()
                    assert (await seed_master_data(s))["amenities"] == 1
                    seeded = (await s.scalars(select(Amenity).where(Amenity.name == "Wi-Fi"))).one()
                    log = (
                        await s.scalars(select(AuditLog).where(AuditLog.target_id == seeded.id))
                    ).one()
                    assert (log.actor_id, log.action, log.after) == (
                        None,
                        "amenity.seed",
                        {"name": "Wi-Fi"},
                    )
                    await probe.rollback()

            await _verify_concurrent_create(factory, a_user.id)
            await _verify_opposing_parent_updates(factory, a_user.id)
            async with verified_transaction(factory, a_user.id, "admin") as s:
                inst = await s.get(Institution, inst_id)
                assert inst is not None and str(inst.location_id) == city_id
                with pytest.raises(AppError, match="child"):
                    gangtok = (
                        await s.scalars(
                            select(Location).where(
                                Location.name == "Gangtok", Location.type == "city"
                            )
                        )
                    ).first()
                    assert gangtok is not None
                    await master_data_service.update_location(
                        s,
                        actor_id=a_user.id,
                        location_id=gangtok.id,
                        payload=LocationUpdateRequest(type="neighbourhood"),
                        ip=None,
                    )

            # Verify audit_logs persisted create + deactivate
            async with verified_transaction(factory, user_id=a_user.id, role="admin") as s:
                audit_count = (
                    await s.execute(
                        select(func.count())
                        .select_from(AuditLog)
                        .where(AuditLog.target_id == city_id)
                    )
                ).scalar_one()
                assert audit_count == 2
    finally:
        await engine.dispose()
