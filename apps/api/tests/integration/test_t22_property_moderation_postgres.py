"""Real restricted-role PostgreSQL integration, RLS, and concurrency tests for T-22."""

from __future__ import annotations

import asyncio
import hashlib
import os
from datetime import UTC, datetime, timedelta
from typing import cast
from unittest.mock import MagicMock
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.errors import AppError
from app.core.security import hash_password
from app.db.models import (
    AuditLog,
    HostApplication,
    Location,
    Property,
    PropertyCategory,
    PropertyImage,
    PropertyLocation,
    RoomConfiguration,
    User,
    UserSession,
)
from app.db.models.email_outbox import EmailOutbox
from app.db.repositories import host_application_repo, property_repo
from app.db.session import (
    Role,
    create_engine,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.host_application import AdminOwnerAccountStatusRequest
from app.schemas.property import AdminPropertyModerationRequest
from app.services import email_service, host_application_service, property_service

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
        csrf_secret_key="t22-pg-integration-csrf-secret-key-32chars",
        rate_limit_enabled=False,
    )


def _csrf_headers(raw_token: str, settings: Settings) -> dict[str, str]:
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    csrf = generate_session_csrf_token(token_hash, get_csrf_signing_key(settings))
    return {"Origin": "http://localhost:5173", "X-CSRF-Token": csrf}


async def _seed_user(factory: async_sessionmaker[AsyncSession], *, email: str, role: str) -> User:
    async with system_transaction(factory) as session:
        user = User(
            id=uuid4(),
            email=email,
            password_hash=hash_password("StrongPassword!123"),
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
    mfa_verified: bool = False,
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
            mfa_verified_at=now if mfa_verified else None,
        )
        session.add(user_session)
        await session.flush()
        await session.refresh(user_session)
        return user_session


async def _wait_for_blocked_requests(holder: AsyncSession, count: int = 1) -> None:
    # pg_blocking_pids reports hard and queue-order blockers. Clear the activity
    # snapshot between polls while holding the original transaction open.
    async with asyncio.timeout(8):
        while True:
            await holder.execute(text("SELECT pg_stat_clear_snapshot()"))
            waiting = await holder.scalar(
                text("""
                SELECT count(*) FROM pg_stat_activity a WHERE a.datname=current_database()
                  AND pg_backend_pid() = ANY(pg_blocking_pids(a.pid))
            """)
            )
            if waiting == count:
                return
            await asyncio.sleep(0.01)


async def _seed_listing(
    factory: async_sessionmaker[AsyncSession], owner: User, admin: User, uid: str
) -> tuple[Property, RoomConfiguration]:
    async with verified_transaction(factory, role="admin", user_id=admin.id) as admin_session:
        category = PropertyCategory(
            id=uuid4(),
            name=f"T22 PG {uid}",
            is_active=True,
        )
        location = Location(
            id=uuid4(),
            name=f"T22 Gangtok {uid}",
            type="city",
            latitude=27.33,
            longitude=88.61,
            is_active=True,
        )
        admin_session.add_all([category, location])
        await admin_session.flush()

    async with system_transaction(factory) as session:
        app_row = HostApplication(
            id=uuid4(),
            owner_id=owner.id,
            status="approved",
            legal_name="T22 Owner Legal",
            business_name="T22 Stay",
            contact_phone="+919876543210",
            property_address="Tadong, Gangtok",
            submitted_at=datetime.now(UTC),
            reviewed_by=admin.id,
            reviewed_at=datetime.now(UTC),
        )
        session.add(app_row)
        await session.flush()

        prop = Property(
            id=uuid4(),
            owner_id=owner.id,
            name="T22 Emerald Hostel",
            slug=f"t22-emerald-{uid}",
            category_id=category.id,
            description=None,
            gender_policy="coed",
            food_policy="included",
            visitor_policy="allowed_daytime",
            smoking_policy="not_allowed",
            status="draft",
            verification_status="unverified",
            review_version=1,
        )
        session.add(prop)
        await session.flush()

        prop_loc = PropertyLocation(
            id=uuid4(),
            property_id=prop.id,
            location_id=location.id,
            private_full_address="House 42, Secret Lane, Tadong",
            public_address_text="Tadong area, Gangtok",
            latitude=27.3145,
            longitude=88.6012,
            public_latitude=27.31,
            public_longitude=88.60,
            show_exact_location=False,
            landmark="Near Main Gate",
        )
        room = RoomConfiguration(
            id=uuid4(),
            property_id=prop.id,
            sharing_type="single",
            monthly_rent=9500,
            security_deposit=5000,
            total_beds=10,
            available_beds=4,
            is_active=True,
        )
        session.add_all([prop_loc, room])
        await session.flush()

    return prop, room


async def _seed_cover(
    factory: async_sessionmaker[AsyncSession], prop: Property, uid: str
) -> PropertyImage:
    async with system_transaction(factory) as session:
        img = PropertyImage(
            id=uuid4(),
            property_id=prop.id,
            cloudinary_public_id=f"t22/cover-{uid}",
            url=f"https://res.cloudinary.com/demo/image/upload/t22-{uid}.jpg",
            alt_text="Hostel exterior",
            sort_order=0,
            is_cover=True,
            is_active=True,
        )
        session.add(img)
        await session.flush()

    return img


async def test_t22_property_moderation_rls_concurrency_and_public_visibility(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db_url, db_name = _postgres_env_or_skip()
    settings = _test_settings(db_url)
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            role_name = await conn.scalar(text("SELECT current_user"))
            assert role_name == "dormiostay_app"

        async with factory() as guard:
            await verify_runtime_role(guard)

        uid = uuid4().hex[:8]
        owner = await _seed_user(factory, email=f"t22-owner-{uid}@example.com", role="owner")
        other_owner = await _seed_user(
            factory, email=f"t22-other-owner-{uid}@example.com", role="owner"
        )
        admin1 = await _seed_user(factory, email=f"t22-admin1-{uid}@example.com", role="admin")
        admin2 = await _seed_user(factory, email=f"t22-admin2-{uid}@example.com", role="admin")
        tenant = await _seed_user(factory, email=f"t22-tenant-{uid}@example.com", role="tenant")

        owner_tok = f"t22-owner-{uuid4().hex}"
        other_owner_tok = f"t22-other-owner-{uuid4().hex}"
        tenant_tok = f"t22-tenant-{uuid4().hex}"
        admin1_tok = f"t22-admin1-{uuid4().hex}"
        admin2_tok = f"t22-admin2-{uuid4().hex}"
        await _seed_session(factory, user_id=owner.id, raw_token=owner_tok)
        await _seed_session(factory, user_id=other_owner.id, raw_token=other_owner_tok)
        await _seed_session(factory, user_id=tenant.id, raw_token=tenant_tok)
        await _seed_session(factory, user_id=admin1.id, raw_token=admin1_tok, mfa_verified=True)
        await _seed_session(factory, user_id=admin2.id, raw_token=admin2_tok, mfa_verified=True)

        prop, room = await _seed_listing(factory, owner, admin1, uid)

        app = create_app(settings)
        app.dependency_overrides[get_settings] = lambda: settings
        app.state.database_engine = engine
        app.state.session_factory = factory
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="https://localhost",
        ) as client:
            submit_url = f"/api/v1/owner/properties/{prop.id}/submit"
            for token in (other_owner_tok, tenant_tok):
                denied_submit = await client.post(
                    submit_url, headers={"Authorization": f"Bearer {token}"}
                )
                assert denied_submit.status_code == 403, denied_submit.text
            forged = await client.post(
                submit_url,
                headers={"Authorization": f"Bearer {owner_tok}"},
                json={"verification_status": "verified", "paid": True},
            )
            assert forged.status_code == 422
            mixed = await client.post(
                submit_url,
                headers={"Authorization": f"Bearer {owner_tok}"},
                cookies={"dormiostay_session": owner_tok},
            )
            assert mixed.status_code in (400, 403)
            without_mfa = uuid4().hex
            await _seed_session(factory, user_id=admin1.id, raw_token=without_mfa)
            denied_detail = await client.get(
                f"/api/v1/admin/properties/{prop.id}", cookies={"dormiostay_session": without_mfa}
            )
            assert denied_detail.status_code == 403

            # 1. Incomplete listing (no photos yet) fails submission with 422
            res_incomplete = await client.post(
                f"/api/v1/owner/properties/{prop.id}/submit",
                cookies={"dormiostay_session": owner_tok},
                headers=_csrf_headers(owner_tok, settings),
            )
            assert res_incomplete.status_code == 422
            assert res_incomplete.json()["error"]["code"] == "LISTING_INCOMPLETE"

            # 1b. Direct SQL UPDATE on incomplete listing cannot bypass completeness validation
            with pytest.raises(DBAPIError):
                async with verified_transaction(
                    factory, role="owner", user_id=owner.id
                ) as owner_session:
                    await owner_session.execute(
                        text(
                            "UPDATE public.properties "
                            "SET status = 'pending_review', submitted_at = now(), "
                            "review_version = review_version + 1 "
                            "WHERE id = :pid"
                        ),
                        {"pid": prop.id},
                    )

            # Add active cover photo via system_transaction
            img = await _seed_cover(factory, prop, uid)

            async with system_transaction(factory) as seed:
                seed.add(
                    HostApplication(
                        owner_id=other_owner.id,
                        status="approved",
                        legal_name="Other owner",
                        contact_phone="+919876543211",
                        property_address="Tadong",
                    )
                )
            cross_submit = await client.post(
                submit_url, headers={"Authorization": f"Bearer {other_owner_tok}"}
            )
            assert cross_submit.status_code == 404
            assert cross_submit.json()["error"]["code"] == "PROPERTY_NOT_FOUND"

            # 2. Owner cannot directly bypass moderation, forge metadata, or cross-owner update
            for bad_sql in (
                "UPDATE public.properties SET status='pending_review', submitted_at=now(), "
                "review_version=2 WHERE id=:pid",
                "UPDATE public.properties SET status='archived' WHERE id=:pid",
                "UPDATE public.properties SET submitted_at=now() WHERE id=:pid",
                "UPDATE public.properties SET reviewed_by=owner_id WHERE id=:pid",
                "UPDATE public.properties SET rejection_reason='fixture' WHERE id=:pid",
                "UPDATE public.properties SET suspension_reason='fixture' WHERE id=:pid",
                "UPDATE public.properties SET published_at=now() WHERE id=:pid",
                "UPDATE public.properties SET verified_at=now(), verified_by=owner_id "
                "WHERE id=:pid",
                "UPDATE public.properties SET status = 'approved' WHERE id = :pid",
                "UPDATE public.properties SET status = 'suspended' WHERE id = :pid",
                "UPDATE public.properties SET review_version = review_version + 3 WHERE id = :pid",
                (
                    "UPDATE public.properties SET status = 'pending_review', "
                    "submitted_at = now() - interval '1 day', "
                    "review_version = review_version + 1 WHERE id = :pid"
                ),
                (
                    "UPDATE public.properties SET status = 'pending_review', "
                    "submitted_at = now(), review_version = review_version + 1, "
                    "verification_status = 'verified' WHERE id = :pid"
                ),
                (
                    "UPDATE public.properties SET reviewed_at = now(), "
                    "review_notes = 'forged' WHERE id = :pid"
                ),
            ):
                with pytest.raises(DBAPIError) as denied:
                    async with verified_transaction(
                        factory, role="owner", user_id=owner.id
                    ) as owner_session:
                        await owner_session.execute(text(bad_sql), {"pid": prop.id})
                assert getattr(denied.value.orig, "sqlstate", None) == "42501"

            async with verified_transaction(
                factory, role="owner", user_id=other_owner.id
            ) as other_session:
                cross_res = await other_session.execute(
                    text(
                        "UPDATE public.properties SET name = 'Hijacked' "
                        "WHERE id = :pid RETURNING id"
                    ),
                    {"pid": prop.id},
                )
                assert cross_res.all() == []

            # A child writer commits first. The waiting submit must reload persisted children.
            for model, child, missing in (
                (RoomConfiguration, room, "room configuration"),
                (PropertyImage, img, "active photo"),
            ):
                async with asyncio.timeout(12), asyncio.TaskGroup() as group:
                    async with verified_transaction(
                        factory, role="owner", user_id=owner.id
                    ) as writer:
                        if model is RoomConfiguration:
                            await property_service.remove_room_configuration(
                                writer, owner, prop.id, room.id
                            )
                        else:
                            await writer.execute(
                                text(
                                    "UPDATE public.property_images SET is_active=false "
                                    "WHERE id=:id RETURNING id"
                                ),
                                {"id": img.id},
                            )
                        submit = group.create_task(
                            client.post(
                                f"/api/v1/owner/properties/{prop.id}/submit",
                                headers={"Authorization": f"Bearer {owner_tok}"},
                            )
                        )
                        await _wait_for_blocked_requests(writer)
                assert submit.result().status_code == 422, submit.result().text
                assert missing in submit.result().json()["error"]["message"]
                async with system_transaction(factory) as check:
                    persisted = await check.get(Property, prop.id)
                    assert persisted and (persisted.status, persisted.review_version) == (
                        "draft",
                        1,
                    )
                    saved_child = await check.get(model, child.id)
                    assert isinstance(saved_child, (RoomConfiguration, PropertyImage))
                    assert not saved_child.is_active
                    saved_child.is_active = True

            # 3. Concurrent Owner submission requests -> exactly one 200 and one 409
            second_owner_tok = uuid4().hex
            await _seed_session(factory, user_id=owner.id, raw_token=second_owner_tok)
            async with asyncio.timeout(12), asyncio.TaskGroup() as group:
                async with factory.begin() as holder:
                    await property_repo.acquire_property_moderation_lock(holder, prop.id)
                    first = group.create_task(
                        client.post(submit_url, headers={"Authorization": f"Bearer {owner_tok}"})
                    )
                    await _wait_for_blocked_requests(holder)
                    duplicate = group.create_task(
                        client.post(
                            submit_url, headers={"Authorization": f"Bearer {second_owner_tok}"}
                        )
                    )
                    await _wait_for_blocked_requests(holder, 2)
            sub1, sub2 = first.result(), duplicate.result()
            assert sorted([sub1.status_code, sub2.status_code]) == [200, 409]
            submit_body = (sub1 if sub1.status_code == 200 else sub2).json()
            assert submit_body["status"] == "pending_review"
            assert submit_body["review_version"] == 2

            # 4. Unapproved listing is hidden at API (even for Admin/Owner) and RLS levels
            for tok in (None, tenant_tok, other_owner_tok, owner_tok, admin1_tok):
                cookies = {"dormiostay_session": tok} if tok else None
                res_pub_pending = await client.get(
                    f"/api/v1/properties/{prop.slug}", cookies=cookies
                )
                assert res_pub_pending.status_code == 404

            for role, user_id in (("guest", None), ("tenant", tenant.id)):
                r: Role = "guest" if role == "guest" else "tenant"
                async with verified_transaction(factory, role=r, user_id=user_id) as rls_session:
                    visible = await rls_session.scalar(
                        select(Property.id).where(Property.id == prop.id)
                    )
                    assert visible is None

            # T-17 suspension commits while the independent approving Admin waits.
            async with asyncio.timeout(12), asyncio.TaskGroup() as group:
                async with verified_transaction(factory, role="admin", user_id=admin2.id) as holder:
                    await host_application_service.update_owner_account_status(
                        holder,
                        admin_user=admin2,
                        owner_id=owner.id,
                        payload=AdminOwnerAccountStatusRequest(
                            action="suspend", reason="Fixture suspension"
                        ),
                    )
                    approval = group.create_task(
                        client.patch(
                            f"/api/v1/admin/properties/{prop.id}/moderation",
                            cookies={"dormiostay_session": admin1_tok},
                            headers=_csrf_headers(admin1_tok, settings),
                            json={
                                "action": "approve",
                                "notes": "Listing reviewed",
                                "expected_review_version": 2,
                            },
                        )
                    )
                    await _wait_for_blocked_requests(holder)
            assert approval.result().status_code == 409
            assert approval.result().json()["error"]["code"] == "OWNER_NOT_APPROVED"
            assert (await client.get(f"/api/v1/properties/{prop.slug}")).status_code == 404
            async with verified_transaction(factory, role="admin", user_id=admin2.id) as holder:
                persisted = await holder.get(Property, prop.id)
                inactive = await holder.get(User, owner.id)
                assert inactive and inactive.status == "suspended"
                assert persisted and (persisted.status, persisted.review_version) == (
                    "pending_review",
                    2,
                )
                await host_application_service.update_owner_account_status(
                    holder,
                    admin_user=admin2,
                    owner_id=owner.id,
                    payload=AdminOwnerAccountStatusRequest(
                        action="reactivate", reason="Fixture reactivation"
                    ),
                )
            owner_tok = uuid4().hex
            await _seed_session(factory, user_id=owner.id, raw_token=owner_tok)

            # T-31 AC2 / B1: exercise the real queue_email_as_system inside session.begin_nested()
            # so an outbox failure rolls back only the savepoint without nuking the outer tx.
            failed_queue = MagicMock(side_effect=RuntimeError("outbox fixture failure"))
            with monkeypatch.context() as patch:
                patch.setattr(email_service, "queue_email", failed_queue)
                async with verified_transaction(factory, role="admin", user_id=admin1.id) as failed:
                    res = await property_service.moderate_admin_property(
                        failed,
                        admin_user=admin1,
                        property_id=prop.id,
                        payload=AdminPropertyModerationRequest(
                            action="approve", notes="Review complete", expected_review_version=2
                        ),
                    )
                    assert res.status == "approved"
                    assert res.review_version == 3
                    # Verify caller identity survived savepoint rollback
                    assert (
                        await failed.scalar(text("SELECT current_setting('app.role')")) == "admin"
                    )
                    assert await failed.scalar(
                        text("SELECT current_setting('app.user_id')")
                    ) == str(admin1.id)
                    # Roll back the fixture transaction so the concurrency test below starts at v2.
                    await failed.rollback()
            failed_queue.assert_called_once()
            async with verified_transaction(factory, role="admin", user_id=admin1.id) as check:
                item = await check.get(Property, prop.id)
                assert item and (item.status, item.review_version) == ("pending_review", 2)
                assert (
                    await check.scalar(
                        select(func.count())
                        .select_from(AuditLog)
                        .where(AuditLog.target_id == prop.id, AuditLog.action == "property.approve")
                    )
                    == 0
                )

            # Both HTTP sessions queue on the *same* moderation lock. Release only
            # after PostgreSQL observes both waiting; the first waiter wins.
            async with asyncio.timeout(12), asyncio.TaskGroup() as group:
                async with factory.begin() as holder:
                    await property_repo.acquire_property_moderation_lock(holder, prop.id)
                    approve = group.create_task(
                        client.patch(
                            f"/api/v1/admin/properties/{prop.id}/moderation",
                            cookies={"dormiostay_session": admin1_tok},
                            headers=_csrf_headers(admin1_tok, settings),
                            json={
                                "action": "approve",
                                "notes": "Listing reviewed",
                                "expected_review_version": 2,
                            },
                        )
                    )
                    await _wait_for_blocked_requests(holder)
                    reject = group.create_task(
                        client.patch(
                            f"/api/v1/admin/properties/{prop.id}/moderation",
                            cookies={"dormiostay_session": admin2_tok},
                            headers=_csrf_headers(admin2_tok, settings),
                            json={
                                "action": "reject",
                                "notes": "Conflicting decision",
                                "expected_review_version": 2,
                            },
                        )
                    )
                    await _wait_for_blocked_requests(holder, 2)
            res1, res2 = approve.result(), reject.result()
            statuses = sorted([res1.status_code, res2.status_code])
            assert statuses == [200, 409]
            winner = res1 if res1.status_code == 200 else res2
            loser = res2 if res1.status_code == 200 else res1
            assert loser.json()["error"]["code"] == "STALE_PROPERTY_STATE"
            winner_body = winner.json()
            assert winner_body["review_version"] == 3

            assert res1.status_code == 200 and winner_body["verification_status"] == "unverified"
            current_version = winner_body["review_version"]
            async with verified_transaction(factory, role="admin", user_id=admin2.id) as check:
                decisions = (
                    await check.scalars(
                        select(AuditLog.action).where(AuditLog.target_id == prop.id)
                    )
                ).all()
                assert sorted(decisions) == ["property.approve", "property.submitted"]
            async with system_transaction(factory) as check:
                emails = (
                    await check.scalars(
                        select(EmailOutbox).where(EmailOutbox.recipient == owner.email)
                    )
                ).all()
                assert sum("property_moderation" in (email.tags or []) for email in emails) == 1

            # 6. Approved listing is visible at API & RLS, excluding private address & exact coords
            res_pub_approved = await client.get(f"/api/v1/properties/{prop.slug}")
            assert res_pub_approved.status_code == 200
            pub_json = res_pub_approved.json()
            assert pub_json["location"]["public_address_text"] == "Tadong area, Gangtok"
            assert "private_full_address" not in pub_json["location"]
            assert pub_json["location"]["public_latitude"] == pytest.approx(27.31)

            async with verified_transaction(
                factory, role="tenant", user_id=tenant.id
            ) as tenant_session:
                visible_id = await tenant_session.scalar(
                    select(Property.id).where(Property.id == prop.id)
                )
                assert visible_id == prop.id

            # 7. Separate Verified badge award & removal with separate audit entries
            res_award = await client.patch(
                f"/api/v1/admin/properties/{prop.id}/verification",
                cookies={"dormiostay_session": admin1_tok},
                headers=_csrf_headers(admin1_tok, settings),
                json={"action": "award", "expected_review_version": current_version},
            )
            assert res_award.status_code == 200
            assert res_award.json()["verification_status"] == "verified"
            current_version = res_award.json()["review_version"]

            res_remove = await client.patch(
                f"/api/v1/admin/properties/{prop.id}/verification",
                cookies={"dormiostay_session": admin2_tok},
                headers=_csrf_headers(admin2_tok, settings),
                json={
                    "action": "remove",
                    "reason": "Inspection certificate expired",
                    "expected_review_version": current_version,
                },
            )
            assert res_remove.status_code == 200
            assert res_remove.json()["verification_status"] == "unverified"
            current_version = res_remove.json()["review_version"]

            # 7b. Concurrent verification vs moderation on same review_version -> [200, 409]
            async with asyncio.timeout(12), asyncio.TaskGroup() as group:
                async with factory.begin() as holder:
                    await property_repo.acquire_property_moderation_lock(holder, prop.id)
                    change = group.create_task(
                        client.patch(
                            f"/api/v1/admin/properties/{prop.id}/moderation",
                            cookies={"dormiostay_session": admin2_tok},
                            headers=_csrf_headers(admin2_tok, settings),
                            json={
                                "action": "request_changes",
                                "notes": "Update curfew notes",
                                "expected_review_version": current_version,
                            },
                        )
                    )
                    await _wait_for_blocked_requests(holder)
                    award = group.create_task(
                        client.patch(
                            f"/api/v1/admin/properties/{prop.id}/verification",
                            cookies={"dormiostay_session": admin1_tok},
                            headers=_csrf_headers(admin1_tok, settings),
                            json={"action": "award", "expected_review_version": current_version},
                        )
                    )
                    await _wait_for_blocked_requests(holder, 2)
            assert change.result().status_code == 200
            assert award.result().status_code == 409
            assert award.result().json()["error"]["code"] == "STALE_PROPERTY_STATE"
            corrected = await client.post(
                submit_url, headers={"Authorization": f"Bearer {owner_tok}"}
            )
            assert corrected.status_code == 200
            # Hold an actual approval open while a different Admin suspends the Owner.
            async with asyncio.timeout(12), asyncio.TaskGroup() as group:
                async with verified_transaction(factory, role="admin", user_id=admin1.id) as holder:
                    approved = await property_service.moderate_admin_property(
                        holder,
                        admin_user=admin1,
                        property_id=prop.id,
                        payload=AdminPropertyModerationRequest(
                            action="approve",
                            notes="Corrected listing reviewed",
                            expected_review_version=corrected.json()["review_version"],
                        ),
                    )
                    suspension = group.create_task(
                        client.patch(
                            f"/api/v1/admin/hosts/owners/{owner.id}/status",
                            cookies={"dormiostay_session": admin2_tok},
                            headers=_csrf_headers(admin2_tok, settings),
                            json={
                                "action": "suspend",
                                "reason": "Fixture suspension after approval",
                            },
                        )
                    )
                    await _wait_for_blocked_requests(holder)
            assert suspension.result().status_code == 200
            current_version = approved.review_version
            assert (await client.get(f"/api/v1/properties/{prop.slug}")).status_code == 404
            async with verified_transaction(factory, role="guest", user_id=None) as guest:
                assert await guest.get(Property, prop.id) is None
            async with verified_transaction(factory, role="admin", user_id=admin2.id) as holder:
                saved = await holder.get(Property, prop.id)
                assert saved and (saved.status, saved.review_version) == (
                    "approved",
                    current_version,
                )
                await host_application_service.update_owner_account_status(
                    holder,
                    admin_user=admin2,
                    owner_id=owner.id,
                    payload=AdminOwnerAccountStatusRequest(
                        action="reactivate", reason="Fixture reactivation"
                    ),
                )
            assert (
                await client.post(submit_url, headers={"Authorization": f"Bearer {owner_tok}"})
            ).status_code == 401
            owner_tok = uuid4().hex
            await _seed_session(factory, user_id=owner.id, raw_token=owner_tok)

            # 8. Suspend listing -> disappears from public API & RLS while Owner remains active
            res_suspend = await client.patch(
                f"/api/v1/admin/properties/{prop.id}/moderation",
                cookies={"dormiostay_session": admin1_tok},
                headers=_csrf_headers(admin1_tok, settings),
                json={
                    "action": "suspend",
                    "notes": "Safety compliance check pending",
                    "expected_review_version": current_version,
                },
            )
            assert res_suspend.status_code == 200
            assert res_suspend.json()["status"] == "suspended"

            assert (await client.get(f"/api/v1/properties/{prop.slug}")).status_code == 404

            # Exercise a real rejection on a fixture placed back into the review queue.
            async with system_transaction(factory) as seed:
                saved = await seed.get(Property, prop.id)
                assert saved
                saved.status = "pending_review"
            rejected = await client.patch(
                f"/api/v1/admin/properties/{prop.id}/moderation",
                cookies={"dormiostay_session": admin1_tok},
                headers=_csrf_headers(admin1_tok, settings),
                json={
                    "action": "reject",
                    "notes": "Listing rejected after review",
                    "expected_review_version": res_suspend.json()["review_version"],
                },
            )
            assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
            headers = {"Authorization": f"Bearer {owner_tok}"}
            assert (await client.post(submit_url, headers=headers)).status_code == 409
            locked_edit = await client.patch(
                f"/api/v1/owner/properties/{prop.id}",
                headers=headers,
                json={"step": "basic", "basic": {"name": "Attempted edit"}},
            )
            assert (
                locked_edit.status_code == 409
                and locked_edit.json()["error"]["code"] == "PROPERTY_LOCKED"
            )
            async with verified_transaction(factory, role="admin", user_id=admin1.id) as check:
                actions = (
                    await check.scalars(
                        select(AuditLog.action).where(AuditLog.target_id == prop.id)
                    )
                ).all()
                assert sorted(actions) == sorted(
                    ["property.submitted"] * 2
                    + ["property.approve"] * 2
                    + [
                        "property.verification_award",
                        "property.verification_remove",
                        "property.request_changes",
                        "property.suspend",
                        "property.reject",
                    ]
                )
            async with system_transaction(factory) as check:
                emails = (
                    await check.scalars(
                        select(EmailOutbox).where(EmailOutbox.recipient == owner.email)
                    )
                ).all()
                assert sorted(
                    tag
                    for email in emails
                    if "property_moderation" in email.tags
                    for tag in email.tags
                    if tag != "property_moderation"
                ) == sorted(
                    [
                        "property_approved",
                        "property_approved",
                        "property_verification_award",
                        "property_verification_remove",
                        "property_changes_requested",
                        "property_suspended",
                        "property_rejected",
                    ]
                )
            # Context-specific direct reads may include private rows for the owning
            # Owner and Admin. The public endpoint must still apply its predicate.
            for listing_status in (
                "draft",
                "pending_review",
                "changes_requested",
                "approved",
                "rejected",
                "suspended",
                "archived",
            ):
                async with system_transaction(factory) as seed:
                    saved = await seed.get(Property, prop.id)
                    assert saved
                    saved.status = listing_status
                    saved.verification_status = "verified"
                for public_token in (None, tenant_tok, other_owner_tok, owner_tok, admin1_tok):
                    response = await client.get(
                        f"/api/v1/properties/{prop.slug}",
                        cookies={"dormiostay_session": public_token} if public_token else None,
                    )
                    assert response.status_code == (200 if listing_status == "approved" else 404)
                    if response.status_code == 200:
                        assert {
                            "owner_id",
                            "review_notes",
                            "reviewed_by",
                            "verified_by",
                            "rejection_reason",
                        }.isdisjoint(response.json())
                for reader, identity in (
                    ("guest", None),
                    ("tenant", tenant.id),
                    ("owner", other_owner.id),
                ):
                    async with verified_transaction(
                        factory, role=cast(Role, reader), user_id=identity
                    ) as reader_session:
                        assert (await reader_session.get(Property, prop.id) is not None) == (
                            listing_status == "approved"
                        )
    finally:
        await engine.dispose()


async def test_t22_installed_moderation_triggers() -> None:
    """A revision stamp alone cannot attest that these bindings exist and fire."""
    db_url, db_name = _postgres_env_or_skip()
    engine = create_engine(db_url)
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            assert await conn.scalar(text("SELECT current_user")) == "dormiostay_app"
            bindings = (
                await conn.execute(
                    text("""
                SELECT c.relname, t.tgname, p.proname
                FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
                JOIN pg_proc p ON p.oid=t.tgfoid
                JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname='public' AND t.tgenabled='O' AND NOT t.tgisinternal
                  AND c.relrowsecurity AND c.relforcerowsecurity AND NOT p.prosecdef
                  AND 'search_path=pg_catalog'=ANY(p.proconfig)
                  AND t.tgname IN ('apply_listing_submission','lock_editable_parent')
                  AND NOT has_function_privilege(current_user,p.oid,'EXECUTE')
            """)
                )
            ).all()
            expected = {
                (table, "lock_editable_parent", "dormiostay_lock_editable_parent")
                for table in (
                    "property_locations",
                    "room_configurations",
                    "property_images",
                    "property_amenities",
                )
            }
            expected.add(
                ("audit_logs", "apply_listing_submission", "dormiostay_apply_listing_submission")
            )
            assert set(bindings) == expected
    finally:
        await engine.dispose()


async def test_t22_submission_requires_bound_owner_and_commits_once() -> None:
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
        owner = await _seed_user(factory, email=f"t22-owner-{uid}@example.com", role="owner")
        admin = await _seed_user(factory, email=f"t22-admin1-{uid}@example.com", role="admin")
        prop, _ = await _seed_listing(factory, owner, admin, uid)
        with pytest.raises(AppError) as incomplete:
            async with verified_transaction(factory, role="owner", user_id=owner.id) as session:
                await property_service.submit_owner_property(session, owner, prop.id)
        assert incomplete.value.code == "LISTING_INCOMPLETE"

        await _seed_cover(factory, prop, uid)
        # The ordinary audit writer and stale or mismatched event bindings must
        # all fail even though every persisted listing prerequisite now holds.
        event = uuid4()
        for binding in (
            None,
            "invalid",
            f"{admin.id}/{prop.id}/{event}",
            f"{owner.id}/{uuid4()}/{event}",
            f"{owner.id}/{prop.id}/{uuid4()}",
        ):
            with pytest.raises(DBAPIError) as denied:
                async with system_transaction(factory) as writer:
                    if binding is not None:
                        await writer.execute(
                            text("SELECT set_config('app.listing_submission', :v, true)"),
                            {"v": binding},
                        )
                    await host_application_repo.insert_audit_as_system(
                        writer,
                        event_id=event,
                        actor_id=owner.id,
                        target_id=prop.id,
                        target_type="property",
                        action="property.submitted",
                        before={"status": "draft", "review_version": 1},
                        after={"status": "pending_review", "review_version": 2},
                    )
            assert getattr(denied.value.orig, "sqlstate", None) == "42501"

        async with verified_transaction(factory, role="owner", user_id=owner.id) as session:
            result = await property_service.submit_owner_property(session, owner, prop.id)
            assert (result.status, result.review_version) == ("pending_review", 2)
            assert tuple(
                (
                    await session.execute(
                        text(
                            "SELECT current_setting('app.role'),current_setting('app.user_id'),"
                            "current_setting('app.listing_submission')"
                        )
                    )
                ).one()
            ) == ("owner", str(owner.id), "")

        async with verified_transaction(factory, role="admin", user_id=admin.id) as check:
            saved = await check.get(Property, prop.id)
            assert (
                saved
                and saved.submitted_at
                and (saved.status, saved.review_version) == ("pending_review", 2)
            )
            audit = (
                await check.scalars(select(AuditLog).where(AuditLog.target_id == prop.id))
            ).one()
            assert audit.action == "property.submitted" and audit.actor_id == owner.id
            assert audit.before == {"status": "draft", "review_version": 1}
            assert audit.after == {"status": "pending_review", "review_version": 2}
        async with system_transaction(factory) as check:
            assert (
                await check.scalar(
                    select(func.count())
                    .select_from(EmailOutbox)
                    .where(EmailOutbox.recipient == owner.email)
                )
                == 0
            )
    finally:
        await engine.dispose()
