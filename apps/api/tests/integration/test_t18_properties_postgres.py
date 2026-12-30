"""Real PostgreSQL integration, RLS, privacy, and suspension tests for T-18."""

from __future__ import annotations

import asyncio
import hashlib
import os
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.errors import AppError
from app.core.security import hash_password
from app.db.models import (
    Amenity,
    HostApplication,
    Location,
    PropertyCategory,
    User,
    UserSession,
)
from app.db.repositories import property_repo, report_repo
from app.db.session import (
    Role,
    create_engine,
    system_transaction,
    verified_transaction,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.host_application import AdminOwnerAccountStatusRequest
from app.schemas.property import PropertyCreateRequest
from app.services import host_application_service, notification_service, property_service

pytestmark = pytest.mark.anyio


@pytest.fixture(autouse=True)
def _suspension_before_later_schemas(monkeypatch: pytest.MonkeyPatch) -> None:
    """CI runs this suite before 0014/0015, whose tables a suspension also writes to.

    Only those two writes are stubbed. The account status, session revocation and audit row stay
    real here; the T-32 PostgreSQL suite covers the stubbed writes against 0015.
    """
    monkeypatch.setattr(report_repo, "insert_moderation_action", AsyncMock())
    monkeypatch.setattr(notification_service, "notify_account_status", AsyncMock())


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
        csrf_secret_key="t18-pg-integration-csrf-secret-key-32chars",
        rate_limit_enabled=False,
    )


async def _seed_user(
    factory: async_sessionmaker[AsyncSession],
    *,
    email: str,
    role: str,
    password: str,
) -> User:
    async with system_transaction(factory) as session:
        user = User(
            id=uuid4(),
            email=email,
            password_hash=hash_password(password),
            role=role,
            status="active",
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
    async with system_transaction(factory) as session:
        user_session = UserSession(
            id=uuid4(),
            user_id=user_id,
            token_hash=token_hash,
            expires_at=datetime.now(UTC) + timedelta(hours=2),
            absolute_expires_at=datetime.now(UTC) + timedelta(days=7),
            last_activity_at=datetime.now(UTC),
        )
        session.add(user_session)
        await session.flush()
        await session.refresh(user_session)
        return user_session


async def _seed_approved_application(
    factory: async_sessionmaker[AsyncSession],
    *,
    owner_id: UUID,
    admin_id: UUID,
    status_value: str = "approved",
) -> HostApplication:
    async with system_transaction(factory) as session:
        app_row = HostApplication(
            id=uuid4(),
            owner_id=owner_id,
            status=status_value,
            legal_name="Test Owner Legal",
            business_name="Test PG",
            contact_phone="+919876543210",
            property_address="Tadong, Gangtok",
            submitted_at=datetime.now(UTC) if status_value != "draft" else None,
            reviewed_by=admin_id if status_value == "approved" else None,
            reviewed_at=datetime.now(UTC) if status_value == "approved" else None,
        )
        session.add(app_row)
        await session.flush()
        await session.refresh(app_row)
        return app_row


async def test_t18_property_lifecycle_rls_privacy_and_suspension(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # This historical CI gate runs at 0008 and 0009, before property_reviews exists.
    monkeypatch.setattr(property_repo, "get_detail_rating", AsyncMock(return_value=(None, 0)))
    db_url, db_name = _postgres_env_or_skip()
    engine = create_engine(db_url)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            role_name = await conn.scalar(text("SELECT current_user"))
            assert role_name == "dormiostay_app"

            assert not await conn.scalar(
                text("SELECT has_table_privilege(current_user, 'property_images','INSERT')")
            )
            assert not await conn.scalar(
                text(
                    "SELECT has_function_privilege(current_user, "
                    "'public.dormiostay_lookup_owner_eligibility(uuid)', 'EXECUTE')"
                )
            )
            assert (
                await conn.scalar(
                    text(
                        "SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace "
                        "AND relrowsecurity AND relforcerowsecurity AND relname IN "
                        "('properties','property_locations','room_configurations','property_images','property_amenities')"
                    )
                )
                == 5
            )

        settings = _test_settings(db_url)
        app = create_app(settings)
        app.dependency_overrides[get_settings] = lambda: settings
        app.state.database_engine = engine
        app.state.session_factory = session_factory

        suffix = uuid4().hex[:8]
        admin = await _seed_user(
            session_factory,
            email=f"t18-admin-{suffix}@dormiostay.test",
            role="admin",
            password="PassWord123!",
        )
        owner_a = await _seed_user(
            session_factory,
            email=f"t18-ownera-{suffix}@dormiostay.test",
            role="owner",
            password="PassWord123!",
        )
        owner_b = await _seed_user(
            session_factory,
            email=f"t18-ownerb-{suffix}@dormiostay.test",
            role="owner",
            password="PassWord123!",
        )
        owner_unapproved = await _seed_user(
            session_factory,
            email=f"t18-unapp-{suffix}@dormiostay.test",
            role="owner",
            password="PassWord123!",
        )
        tenant = await _seed_user(
            session_factory,
            email=f"t18-tenant-{suffix}@dormiostay.test",
            role="tenant",
            password="PassWord123!",
        )

        await _seed_approved_application(
            session_factory, owner_id=owner_a.id, admin_id=admin.id, status_value="approved"
        )
        await _seed_approved_application(
            session_factory, owner_id=owner_b.id, admin_id=admin.id, status_value="approved"
        )
        await _seed_approved_application(
            session_factory, owner_id=owner_unapproved.id, admin_id=admin.id, status_value="draft"
        )

        tok_a_web = f"t18-a-web-{uuid4().hex}-{uuid4().hex}"
        tok_a_native = f"t18-a-nat-{uuid4().hex}-{uuid4().hex}"
        tok_b = f"t18-b-nat-{uuid4().hex}-{uuid4().hex}"
        tok_unapp = f"t18-u-nat-{uuid4().hex}-{uuid4().hex}"
        tok_tenant = f"t18-t-nat-{uuid4().hex}-{uuid4().hex}"

        await _seed_session(session_factory, user_id=owner_a.id, raw_token=tok_a_web)
        await _seed_session(session_factory, user_id=owner_a.id, raw_token=tok_a_native)
        await _seed_session(session_factory, user_id=owner_b.id, raw_token=tok_b)
        await _seed_session(session_factory, user_id=owner_unapproved.id, raw_token=tok_unapp)
        await _seed_session(session_factory, user_id=tenant.id, raw_token=tok_tenant)

        async with verified_transaction(session_factory, role="admin", user_id=admin.id) as s:
            cat_active = PropertyCategory(id=uuid4(), name=f"T18 PG {suffix}", is_active=True)
            cat_inactive = PropertyCategory(id=uuid4(), name=f"T18 Old {suffix}", is_active=False)
            loc_active = Location(
                id=uuid4(), name=f"Tadong {suffix}", type="neighbourhood", is_active=True
            )
            loc_inactive = Location(
                id=uuid4(), name=f"Inactive {suffix}", type="neighbourhood", is_active=False
            )
            am_wifi = Amenity(id=uuid4(), name=f"T18 Wi-Fi {suffix}", is_active=True)
            am_inactive = Amenity(id=uuid4(), name=f"T18 Inactive {suffix}", is_active=False)
            s.add_all([cat_active, cat_inactive, loc_active, loc_inactive, am_wifi, am_inactive])
            await s.flush()

        tok_a_web_hash = hashlib.sha256(tok_a_web.encode()).hexdigest()
        csrf_a = generate_session_csrf_token(tok_a_web_hash, get_csrf_signing_key(settings))

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as client:
            # 1. Guest, Tenant, Unapproved Owner denied
            assert (await client.get("/api/v1/owner/properties")).status_code == 401
            assert (
                await client.post(
                    "/api/v1/owner/properties",
                    json={"name": "Blocked", "category_id": str(cat_active.id)},
                )
            ).status_code == 403
            assert (
                await client.post(
                    "/api/v1/owner/properties",
                    json={"name": "Blocked Tenant", "category_id": str(cat_active.id)},
                    headers={"Authorization": f"Bearer {tok_tenant}"},
                )
            ).status_code == 403
            assert (
                await client.post(
                    "/api/v1/owner/properties",
                    json={"name": "Blocked Unapproved", "category_id": str(cat_active.id)},
                    headers={"Authorization": f"Bearer {tok_unapp}"},
                )
            ).status_code == 403

            writers: list[tuple[Role, UUID | None]] = [
                ("guest", None),
                ("tenant", tenant.id),
                ("owner", owner_unapproved.id),
            ]
            for role, uid in writers:
                async with verified_transaction(session_factory, role=role, user_id=uid) as s:
                    with pytest.raises(DBAPIError) as denied:
                        async with s.begin_nested():
                            await s.execute(
                                text(
                                    "INSERT INTO properties(owner_id,category_id,name,slug) "
                                    "VALUES (:uid,:cat,'Denied property',:slug)"
                                ),
                                {
                                    "uid": uid or owner_a.id,
                                    "cat": cat_active.id,
                                    "slug": f"denied-{suffix}",
                                },
                            )
                    assert getattr(denied.value.orig, "sqlstate", None) == "42501"
            async with system_transaction(session_factory) as check:
                assert (
                    await check.scalar(
                        text("SELECT count(*) FROM properties WHERE slug=:slug"),
                        {"slug": f"denied-{suffix}"},
                    )
                    == 0
                )

            # 2. Owner A creates draft via Web cookie + CSRF
            client.cookies.set(settings.session_cookie_name, tok_a_web)
            bad_origin = await client.post(
                "/api/v1/owner/properties",
                json={"name": "Blocked origin", "category_id": str(cat_active.id)},
                headers={"Origin": "https://different.test", "X-CSRF-Token": csrf_a},
            )
            assert bad_origin.json()["error"]["code"] == "FORBIDDEN_ORIGIN"
            mixed = await client.post(
                "/api/v1/owner/properties",
                json={"name": "Mixed credentials", "category_id": str(cat_active.id)},
                headers={"Authorization": f"Bearer {tok_a_native}"},
            )
            assert mixed.json()["error"]["code"] == "AMBIGUOUS_CREDENTIALS"
            create_resp = await client.post(
                "/api/v1/owner/properties",
                json={"name": f"T18 Sunrise PG {suffix}", "category_id": str(cat_active.id)},
                headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_a},
            )
            assert create_resp.status_code == 201
            prop1 = create_resp.json()
            prop1_id = UUID(prop1["id"])
            assert prop1["status"] == "draft"
            assert prop1["verification_status"] == "unverified"
            client.cookies.clear()

            # 3. Draft-only property for reactivation test
            draft_resp = await client.post(
                "/api/v1/owner/properties",
                json={"name": f"T18 Hidden Draft {suffix}", "category_id": str(cat_active.id)},
                headers={"Authorization": f"Bearer {tok_a_native}"},
            )
            assert draft_resp.status_code == 201
            draft_slug = draft_resp.json()["slug"]

            # 4. Concurrent slug collision test
            name = f"T18 Concurrent Villa {suffix}"
            request = PropertyCreateRequest(name=name, category_id=cat_active.id)
            waiter = asyncio.get_running_loop().create_future()

            async def second_insert() -> str:
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_b.id
                ) as s:
                    waiter.set_result(await s.scalar(text("SELECT pg_backend_pid()")))
                    result = await property_service.create_property_draft(s, owner_b, request)
                    return result.slug

            async with asyncio.timeout(10), asyncio.TaskGroup() as tasks:
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_a.id
                ) as first:
                    primary = await property_service.create_property_draft(first, owner_a, request)
                    second = tasks.create_task(second_insert())
                    pid = await waiter
                    while not await first.scalar(
                        text("select pg_backend_pid() = any(pg_blocking_pids(:pid))"), {"pid": pid}
                    ):
                        await asyncio.sleep(0.01)
            assert second.result() != primary.slug
            async with system_transaction(session_factory) as check:
                saved = await check.scalars(
                    text("SELECT slug FROM properties WHERE name=:name"), {"name": name}
                )
                assert sorted(saved) == sorted([primary.slug, second.result()])

            suffix_calls: list[int] = []

            def colliding_suffix(size: int) -> str:
                suffix_calls.append(size)
                return second.result().rsplit("-", 1)[1]

            with monkeypatch.context() as patch:
                patch.setattr("app.services.property_service.secrets.token_hex", colliding_suffix)
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_a.id
                ) as s:
                    with pytest.raises(AppError) as exhausted:
                        await property_service.create_property_draft(s, owner_a, request)
                    assert exhausted.value.code == "SLUG_GENERATION_FAILED"
                    assert (
                        await s.scalar(
                            text("SELECT count(*) FROM properties WHERE name=:name"), {"name": name}
                        )
                        == 1
                    )
            assert suffix_calls == [3] * 5

            # 5. Step-based updates: basic, rules, location, amenities, rooms (Native Bearer)
            auth_a = {"Authorization": f"Bearer {tok_a_native}"}
            step_basic = await client.patch(
                f"/api/v1/owner/properties/{prop1_id}",
                json={
                    "step": "basic",
                    "basic": {"description": "Quiet student rooms near campus."},
                },
                headers=auth_a,
            )
            assert step_basic.status_code == 200
            assert step_basic.json()["description"] == "Quiet student rooms near campus."

            rules_resp = await client.put(
                f"/api/v1/owner/properties/{prop1_id}/rules",
                json={
                    "gender_policy": "boys",
                    "food_policy": "included",
                    "visitor_policy": "allowed_daytime",
                    "curfew_time": "22:00",
                    "smoking_policy": "not_allowed",
                },
                headers=auth_a,
            )
            assert rules_resp.status_code == 200
            assert rules_resp.json()["gender_policy"] == "boys"

            exact_lat, exact_lon = 27.318456, 88.602345
            loc_resp = await client.put(
                f"/api/v1/owner/properties/{prop1_id}/location",
                json={
                    "location_id": str(loc_active.id),
                    "private_full_address": f"Secret House 99, Tadong {suffix}",
                    "public_address_text": "Tadong, Gangtok",
                    "latitude": exact_lat,
                    "longitude": exact_lon,
                    "show_exact_location": False,
                    "landmark": "Near ICFAI Bus Stop",
                },
                headers=auth_a,
            )
            assert loc_resp.status_code == 200
            assert (
                loc_resp.json()["location"]["private_full_address"]
                == f"Secret House 99, Tadong {suffix}"
            )
            assert loc_resp.json()["location"]["public_latitude"] != exact_lat

            # Invalid inactive amenity rejected and rolled back
            bad_am = await client.put(
                f"/api/v1/owner/properties/{prop1_id}/amenities",
                json={"amenity_ids": [str(am_wifi.id), str(am_inactive.id)]},
                headers=auth_a,
            )
            assert bad_am.status_code == 422

            ok_am = await client.put(
                f"/api/v1/owner/properties/{prop1_id}/amenities",
                json={"amenity_ids": [str(am_wifi.id)]},
                headers=auth_a,
            )
            assert ok_am.status_code == 200
            assert ok_am.json()["amenity_ids"] == [str(am_wifi.id)]

            path = f"/api/v1/owner/properties/{prop1_id}"
            bad_ref = await client.patch(
                path,
                json={"step": "amenities", "amenities": {"amenity_ids": [str(uuid4())]}},
                headers=auth_a,
            )
            assert bad_ref.json()["error"]["code"] == "INVALID_AMENITIES"
            persisted = (await client.get(path, headers=auth_a)).json()
            assert persisted["amenity_ids"] == [str(am_wifi.id)]
            rules = await client.patch(
                path, json={"step": "rules", "rules": {"curfew_time": None}}, headers=auth_a
            )
            assert rules.json()["curfew_time"] is None and rules.json()["food_policy"] == "included"
            location = {
                key: loc_resp.json()["location"][key]
                for key in (
                    "location_id",
                    "latitude",
                    "longitude",
                    "private_full_address",
                    "public_address_text",
                )
            }
            retained = await client.patch(
                path, json={"step": "location", "location": location}, headers=auth_a
            )
            assert retained.json()["location"]["landmark"] == "Near ICFAI Bus Stop"
            bad_loc = await client.put(
                path + "/location",
                json={**location, "location_id": str(loc_inactive.id)},
                headers=auth_a,
            )
            assert bad_loc.json()["error"]["code"] == "INVALID_LOCATION"
            bad_cat = await client.patch(
                path,
                json={"step": "basic", "basic": {"category_id": str(cat_inactive.id)}},
                headers=auth_a,
            )
            assert bad_cat.json()["error"]["code"] == "INVALID_CATEGORY"

            # Room configurations: add, edit, invalid bed boundary, soft-delete, re-add
            room_add = await client.post(
                f"/api/v1/owner/properties/{prop1_id}/rooms",
                json={
                    "sharing_type": "double",
                    "monthly_rent": 6500,
                    "security_deposit": 6500,
                    "total_beds": 4,
                    "available_beds": 2,
                },
                headers=auth_a,
            )
            assert room_add.status_code == 201
            room_id = room_add.json()["id"]

            room_bad = await client.patch(
                f"/api/v1/owner/properties/{prop1_id}/rooms/{room_id}",
                json={"available_beds": 5},
                headers=auth_a,
            )
            assert room_bad.status_code == 422

            room_ok = await client.patch(
                f"/api/v1/owner/properties/{prop1_id}/rooms/{room_id}",
                json={"available_beds": 1},
                headers=auth_a,
            )
            assert room_ok.status_code == 200
            assert room_ok.json()["available_beds"] == 1

            room_del = await client.delete(
                f"/api/v1/owner/properties/{prop1_id}/rooms/{room_id}",
                headers=auth_a,
            )
            assert room_del.status_code == 200
            assert room_del.json()["is_active"] is False
            assert room_del.json()["available_beds"] == 0

            invalid = await client.get(
                "/api/v1/owner/properties", headers={"Authorization": "Bearer expired-fixture"}
            )
            assert invalid.status_code == 401
            async with verified_transaction(session_factory, role="owner", user_id=owner_a.id) as s:
                params = {
                    "pid": prop1_id,
                    "owner": owner_a.id,
                    "other": owner_b.id,
                    "cat": cat_active.id,
                }
                for field, value in (
                    ("status", "'approved'"),
                    ("verification_status", "'verified'"),
                    ("verified_by", ":other"),
                    ("verified_at", "now()"),
                    ("published_at", "now()"),
                    ("view_count", "3"),
                ):
                    for statement in (
                        f"INSERT INTO properties(owner_id, name, slug, category_id, {field}) "
                        f"VALUES (:owner, 'Fixture', 'protected-insert', :cat, {value})",
                        f"UPDATE properties SET {field}={value} WHERE id=:pid",
                    ):
                        with pytest.raises(DBAPIError) as denied:
                            async with s.begin_nested():
                                await s.execute(text(statement), params)
                        assert getattr(denied.value.orig, "sqlstate", None) == "42501"
                for statement in (
                    "UPDATE properties SET owner_id=:other WHERE id=:pid",
                    "INSERT INTO properties(owner_id,name,slug,category_id) "
                    "VALUES (:other,'Fixture','protected-insert',:cat)",
                    "UPDATE room_configurations SET property_id=:draft WHERE id=:room",
                ):
                    with pytest.raises(DBAPIError) as denied:
                        async with s.begin_nested():
                            await s.execute(
                                text(statement),
                                {
                                    **params,
                                    "draft": UUID(draft_resp.json()["id"]),
                                    "room": UUID(room_id),
                                },
                            )
                    assert getattr(denied.value.orig, "sqlstate", None) == "42501"

            # 6. Cross-owner isolation (API + RLS)
            auth_b = {"Authorization": f"Bearer {tok_b}"}
            assert (
                await client.get(f"/api/v1/owner/properties/{prop1_id}", headers=auth_b)
            ).status_code == 404
            assert (
                await client.put(
                    f"/api/v1/owner/properties/{prop1_id}/rules",
                    json={"gender_policy": "girls"},
                    headers=auth_b,
                )
            ).status_code == 404

            async with verified_transaction(session_factory, role="owner", user_id=owner_b.id) as s:
                row = await s.scalar(
                    text("SELECT count(*) FROM properties WHERE id = :pid"),
                    {"pid": prop1_id},
                )
                assert row == 0
                assert (
                    await s.scalar(
                        text("DELETE FROM property_amenities WHERE property_id=:pid RETURNING id"),
                        {"pid": prop1_id},
                    )
                    is None
                )
                assert (
                    await s.scalar(
                        text(
                            "UPDATE room_configurations SET monthly_rent=1 "
                            "WHERE id=:room RETURNING id"
                        ),
                        {"room": UUID(room_id)},
                    )
                    is None
                )

            # 7. Missing-context fail closed & DELETE denied on restricted role
            async with session_factory() as bare_session:
                async with bare_session.begin():
                    assert await bare_session.scalar(text("SELECT count(*) FROM properties")) == 0
                    with pytest.raises(DBAPIError):
                        await bare_session.execute(
                            text("DELETE FROM properties WHERE id = :pid"), {"pid": prop1_id}
                        )

            # 8. Under-review editing blocked at API and SQL trigger/RLS
            async with system_transaction(session_factory) as s:
                await s.execute(
                    text("UPDATE properties SET status = 'pending_review' WHERE id = :pid"),
                    {"pid": prop1_id},
                )
            assert (
                await client.patch(
                    f"/api/v1/owner/properties/{prop1_id}",
                    json={"step": "basic", "basic": {"description": "Should fail"}},
                    headers=auth_a,
                )
            ).status_code == 409

            with pytest.raises(DBAPIError):
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_a.id
                ) as s:
                    await s.execute(
                        text("UPDATE properties SET description = 'Bypass' WHERE id = :pid"),
                        {"pid": prop1_id},
                    )

            async with verified_transaction(session_factory, role="owner", user_id=owner_a.id) as s:
                assert (
                    await s.scalar(
                        text(
                            "UPDATE room_configurations SET monthly_rent=1 "
                            "WHERE id=:room RETURNING id"
                        ),
                        {"room": UUID(room_id)},
                    )
                    is None
                )
                assert (
                    await s.scalar(
                        text("DELETE FROM property_amenities WHERE property_id=:pid RETURNING id"),
                        {"pid": prop1_id},
                    )
                    is None
                )
                with pytest.raises(DBAPIError) as denied:
                    async with s.begin_nested():
                        await s.execute(
                            text(
                                "INSERT INTO property_amenities(property_id,amenity_id) "
                                "VALUES (:pid,:aid)"
                            ),
                            {"pid": prop1_id, "aid": am_inactive.id},
                        )
                assert getattr(denied.value.orig, "sqlstate", None) == "42501"

            # 9. Approve prop1 and verify public projection privacy + T-17 suspension/reactivation
            async with verified_transaction(session_factory, role="admin", user_id=admin.id) as s:
                await s.execute(
                    text(
                        "UPDATE properties SET status = 'approved', published_at = now() "
                        "WHERE id = :pid"
                    ),
                    {"pid": prop1_id},
                )

            async with verified_transaction(session_factory, role="guest") as s:
                pub = await property_service.get_public_property_by_slug(s, prop1["slug"])
                assert pub is not None
                dumped = pub.model_dump()
                assert "private_full_address" not in str(dumped)
                assert loc_resp.json()["location"]["private_full_address"] not in str(dumped)
                assert "owner_id" not in dumped
                assert dumped["location"]["public_latitude"] != exact_lat
                assert await property_service.get_public_property_by_slug(s, draft_slug) is None

            readers: list[tuple[Role, UUID | None]] = [
                ("guest", None),
                ("tenant", tenant.id),
                ("owner", owner_b.id),
            ]
            for reader, uid in readers:
                async with verified_transaction(session_factory, role=reader, user_id=uid) as s:
                    assert (
                        await s.execute(
                            text(
                                "SELECT private_full_address, latitude, longitude "
                                "FROM property_locations WHERE property_id=:pid"
                            ),
                            {"pid": prop1_id},
                        )
                    ).first() is None
                    assert (
                        await s.scalar(
                            text(
                                "SELECT public_address_text FROM dormiostay_public_location(:pid)"
                            ),
                            {"pid": prop1_id},
                        )
                        == "Tadong, Gangtok"
                    )
                    assert (
                        await s.scalar(
                            text("SELECT count(*) FROM room_configurations WHERE property_id=:pid"),
                            {"pid": prop1_id},
                        )
                        == 0
                    )
            async with system_transaction(session_factory) as s:
                assert (
                    await s.scalar(
                        text("SELECT monthly_rent FROM room_configurations WHERE id=:room"),
                        {"room": UUID(room_id)},
                    )
                    == 6500
                )
                assert (
                    await s.scalar(
                        text("SELECT amenity_id FROM property_amenities WHERE property_id=:pid"),
                        {"pid": prop1_id},
                    )
                    == am_wifi.id
                )

            locked = await client.put(
                path + "/rules", json={"gender_policy": "girls"}, headers=auth_a
            )
            assert locked.status_code == 409 and locked.json()["error"]["code"] == "PROPERTY_LOCKED"
            async with session_factory() as bare:
                for role, identity in (
                    ("guest", "invalid"),
                    ("tenant", "invalid"),
                    ("unknown", str(tenant.id)),
                ):
                    await bare.execute(
                        text(
                            "SELECT set_config('app.role',:role,true), "
                            "set_config('app.user_id',:uid,true)"
                        ),
                        {"role": role, "uid": identity},
                    )
                    assert (
                        await bare.scalar(
                            text("SELECT count(*) FROM dormiostay_public_location(:pid)"),
                            {"pid": prop1_id},
                        )
                        == 0
                    )
                    assert not await bare.scalar(
                        text("SELECT dormiostay_is_eligible_owner(:oid)"), {"oid": owner_a.id}
                    )

            hidden = [draft_slug]
            async with system_transaction(session_factory) as s:
                for state in ("rejected", "archived", "suspended", "pending_review"):
                    slug = f"t18-{state}-{suffix}"
                    await s.execute(
                        text(
                            "INSERT INTO properties(owner_id,category_id,name,slug,status) "
                            "VALUES (:owner,:cat,'Hidden property',:slug,:state)"
                        ),
                        {"owner": owner_a.id, "cat": cat_active.id, "slug": slug, "state": state},
                    )
                    hidden.append(slug)

            # Admin suspends Owner A -> listing excluded, sessions revoked, mutations blocked
            writer_pid = asyncio.get_running_loop().create_future()
            race_name = f"Denied race {suffix}"

            async def waiting_writer() -> None:
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_a.id
                ) as tx:
                    writer_pid.set_result(await tx.scalar(text("select pg_backend_pid()")))
                    with pytest.raises(AppError) as denied_write:
                        await property_service.create_property_draft(
                            tx,
                            owner_a,
                            PropertyCreateRequest(name=race_name, category_id=cat_active.id),
                        )
                    assert denied_write.value.code == "OWNER_NOT_APPROVED"

            async with asyncio.timeout(10), asyncio.TaskGroup() as tasks:
                async with verified_transaction(
                    session_factory, role="admin", user_id=admin.id
                ) as s:
                    susp = await host_application_service.update_owner_account_status(
                        s,
                        admin_user=admin,
                        owner_id=owner_a.id,
                        payload=AdminOwnerAccountStatusRequest(
                            action="suspend", reason="Compliance check"
                        ),
                    )
                    assert susp.owner_account_status == "suspended"
                    assert susp.sessions_revoked == 2
                    tasks.create_task(waiting_writer())
                    pid = await writer_pid
                    while not await s.scalar(
                        text("select pg_backend_pid() = any(pg_blocking_pids(:pid))"), {"pid": pid}
                    ):
                        await asyncio.sleep(0.01)
            async with system_transaction(session_factory) as check:
                assert (
                    await check.scalar(
                        text("SELECT count(*) FROM properties WHERE name=:name"),
                        {"name": race_name},
                    )
                    == 0
                )

            assert (
                await client.patch(
                    f"/api/v1/owner/properties/{prop1_id}",
                    json={"step": "basic", "basic": {"description": "Revoked"}},
                    headers=auth_a,
                )
            ).status_code == 401

            async with verified_transaction(session_factory, role="tenant", user_id=tenant.id) as s:
                assert await property_service.get_public_property_by_slug(s, prop1["slug"]) is None
                cnt = await s.scalar(
                    text("SELECT count(*) FROM properties WHERE id = :pid"), {"pid": prop1_id}
                )
                assert cnt == 0

            async with verified_transaction(session_factory, role="owner", user_id=owner_a.id) as s:
                assert (
                    await s.scalar(
                        text(
                            "UPDATE properties SET description='Denied' "
                            "WHERE slug=:slug RETURNING id"
                        ),
                        {"slug": draft_slug},
                    )
                    is None
                )

            # Admin reactivates Owner A -> old sessions stay revoked; approved visible; draft hidden
            async with verified_transaction(session_factory, role="admin", user_id=admin.id) as s:
                react = await host_application_service.update_owner_account_status(
                    s,
                    admin_user=admin,
                    owner_id=owner_a.id,
                    payload=AdminOwnerAccountStatusRequest(action="reactivate", reason="Cleared"),
                )
                assert react.owner_account_status == "active"

            assert (
                await client.get(f"/api/v1/owner/properties/{prop1_id}", headers=auth_a)
            ).status_code == 401

            async with verified_transaction(session_factory, role="guest") as s:
                assert (
                    await property_service.get_public_property_by_slug(s, prop1["slug"]) is not None
                )
                for slug in hidden:
                    assert await property_service.get_public_property_by_slug(s, slug) is None

            # 10. Pooled connection identity cleanup check
            async with session_factory() as pooled_check:
                role_val = await pooled_check.scalar(
                    text("SELECT current_setting('app.role', true)")
                )
                uid_val = await pooled_check.scalar(
                    text("SELECT current_setting('app.user_id', true)")
                )
                assert not role_val
                assert not uid_val
    finally:
        await engine.dispose()
