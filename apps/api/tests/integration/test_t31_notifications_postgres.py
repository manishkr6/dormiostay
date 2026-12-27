"""Real restricted-role PostgreSQL integration tests for T-31 notifications & event emails.

Covers the 0014 schema, forced RLS, immutability trigger, least-privilege grants, idempotent
read/read-all, uniform 404, same-transaction notification + email_outbox writes, dedupe_key,
LEFT JOIN property_name resolution under recipient RLS, PR #55 tenant-visibility guard on
owner-triggered tenant emails, failed email non-blocking behavior, and the Web Admin email
delivery summary.
"""

from __future__ import annotations

import hashlib
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import MagicMock, patch
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import insert, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.security import hash_password
from app.db.models import (
    HostApplication,
    Location,
    Notification,
    Property,
    PropertyCategory,
    RoomConfiguration,
    User,
    UserProfile,
    UserSession,
)
from app.db.models.email_outbox import EmailOutbox
from app.db.session import (
    create_engine,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.services import notification_service

pytestmark = pytest.mark.anyio

_T31_TARGETS = {
    "dormiostay_t03_test_t31": 5433,
    "dormiostay_t03_test_ci": 5432,
}
_ORIGIN = "http://localhost:5173"
_NO_STORE = "private, no-store"


def _postgres_env_or_fail() -> tuple[str, str]:
    enabled = os.environ.get("T06_POSTGRES_TEST") == "1"
    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not enabled:
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    if not raw_url or not db_name:
        pytest.fail("T06_POSTGRES_TEST=1 requires TEST_DATABASE_URL and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    if db_name not in _T31_TARGETS or (
        validated.host,
        validated.port or 5432,
    ) not in {("localhost", _T31_TARGETS[db_name]), ("127.0.0.1", _T31_TARGETS[db_name])}:
        pytest.fail("Disallowed database target for T-31 PostgreSQL integration tests.")
    return raw_url, db_name


def _test_settings(db_url: str) -> Settings:
    return Settings.model_validate(
        {
            "app_env": "development",
            "database_url": db_url,
            "frontend_origin": _ORIGIN,
            "auth_endpoints_enabled": True,
            "csrf_secret_key": "t31-pg-test-csrf-secret-at-least-32-chars",
            "redis_url": "",
        }
    )


@asynccontextmanager
async def _runtime_harness() -> AsyncIterator[
    tuple[async_sessionmaker[AsyncSession], httpx.AsyncClient, Settings]
]:
    db_url, db_name = _postgres_env_or_fail()
    settings = _test_settings(db_url)
    engine = create_engine(settings.database_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    app = create_app(settings)
    app.state.database_engine = engine
    app.dependency_overrides[get_settings] = lambda: settings

    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
        async with factory() as session:
            await verify_runtime_role(session)
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport,
            base_url="http://localhost:8000",
        ) as client:
            yield factory, client, settings
    finally:
        await engine.dispose()


async def _create_user_and_session(
    factory: async_sessionmaker[AsyncSession],
    *,
    role: str,
    status: str = "active",
    verified: bool = True,
    mfa_verified: bool = False,
) -> tuple[User, str, str]:
    raw_token = f"t31_{uuid4().hex}_{uuid4().hex}"
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    now = datetime.now(UTC)
    async with system_transaction(factory) as session:
        user = User(
            id=uuid4(),
            email=f"t31_{role}_{uuid4().hex[:8]}@example.com",
            password_hash=hash_password("StrongPass#2026"),
            role=role,
            status=status,
            email_verified_at=now if verified else None,
        )
        session.add(user)
        await session.flush()
        sess = UserSession(
            id=uuid4(),
            user_id=user.id,
            token_hash=token_hash,
            expires_at=now + timedelta(days=1),
            absolute_expires_at=now + timedelta(days=7),
            last_activity_at=now,
            mfa_verified_at=now if mfa_verified else None,
        )
        session.add(sess)
        await session.flush()
    return user, raw_token, token_hash


def _web_headers(settings: Settings, token_hash: str) -> dict[str, str]:
    csrf = generate_session_csrf_token(
        token_hash,
        get_csrf_signing_key(settings),
    )
    return {"Origin": _ORIGIN, "X-CSRF-Token": csrf}


async def _seed_listing_and_room(
    factory: async_sessionmaker[AsyncSession],
    *,
    owner_id: UUID,
    prop_status: str = "approved",
    create_host_app: bool = True,
) -> tuple[Property, RoomConfiguration]:
    now = datetime.now(UTC)
    admin, _, _ = await _create_user_and_session(factory, role="admin")
    loc = Location(
        id=uuid4(),
        name=f"Area {uuid4().hex[:6]}",
        type="neighbourhood",
        is_active=True,
    )
    cat = PropertyCategory(
        id=uuid4(),
        name=f"PG {uuid4().hex[:6]}",
        is_active=True,
    )
    async with verified_transaction(factory, admin.id, "admin") as session:
        session.add_all([loc, cat])
        await session.flush()

    async with system_transaction(factory) as session:
        if create_host_app:
            ha = HostApplication(
                id=uuid4(),
                owner_id=owner_id,
                legal_name="T31 Host",
                contact_phone="+919800000001",
                property_address="MG Marg, Gangtok",
                status="approved",
                submitted_at=now,
                reviewed_at=now,
            )
            session.add(ha)
        prop = Property(
            id=uuid4(),
            owner_id=owner_id,
            category_id=cat.id,
            name=f"Kanchenjunga Nest {uuid4().hex[:6]}",
            slug=f"kanchenjunga-nest-{uuid4().hex[:8]}",
            description="Student accommodation",
            status=prop_status,
            verification_status="verified",
        )
        session.add(prop)
        await session.flush()

        room = RoomConfiguration(
            id=uuid4(),
            property_id=prop.id,
            sharing_type="single",
            monthly_rent=7500,
            security_deposit=7500,
            total_beds=5,
            available_beds=3,
            is_active=True,
        )
        session.add(room)
        await session.flush()
    return prop, room


async def test_t31_01_schema_rls_grants_and_immutability() -> None:
    async with _runtime_harness() as (factory, client, settings):
        tenant_a, tok_a, hash_a = await _create_user_and_session(factory, role="tenant")
        tenant_b, tok_b, hash_b = await _create_user_and_session(factory, role="tenant")

        # 1. Verify RLS, trigger, and least-privilege grants
        async with system_transaction(factory) as s:
            rls_forced = await s.scalar(
                text(
                    "SELECT relrowsecurity AND relforcerowsecurity "
                    "FROM pg_class WHERE relname = 'notifications'"
                )
            )
            assert rls_forced is True

            can_delete = await s.scalar(
                text("SELECT has_table_privilege('dormiostay_app', 'notifications', 'DELETE')")
            )
            assert can_delete is False

            can_update_title = await s.scalar(
                text(
                    "SELECT has_column_privilege("
                    "'dormiostay_app', 'notifications', 'title', 'UPDATE')"
                )
            )
            assert can_update_title is False

            # Unsafe link rejected by DB CHECK constraint
            with pytest.raises(DBAPIError):
                await s.execute(
                    text("""
                        INSERT INTO public.notifications (user_id, type, title, body, link)
                        VALUES (:uid, 'visit_accepted', 'Hi', 'Body', '//evil.example')
                    """),
                    {"uid": tenant_a.id},
                )

        # 2. Seed two notifications for A and one for B
        async with system_transaction(factory) as s:
            n_a1 = Notification(
                id=uuid4(),
                user_id=tenant_a.id,
                type="visit_accepted",
                title="Accepted",
                body="Visit accepted",
                link="/tenant/visits",
            )
            n_a2 = Notification(
                id=uuid4(),
                user_id=tenant_a.id,
                type="visit_rejected",
                title="Declined",
                body="Visit declined",
                link="/tenant/visits",
            )
            n_b1 = Notification(
                id=uuid4(),
                user_id=tenant_b.id,
                type="visit_accepted",
                title="Other",
                body="Other body",
                link="/tenant/visits",
            )
            s.add_all([n_a1, n_a2, n_b1])
            await s.flush()

        # 3. Cross-user isolation & uniform 404
        res_list_a = await client.get(
            "/api/v1/notifications",
            cookies={settings.session_cookie_name: tok_a},
        )
        assert res_list_a.status_code == 200
        assert res_list_a.headers["cache-control"] == _NO_STORE
        body_a = res_list_a.json()
        assert body_a["unread_count"] == 2
        assert {item["id"] for item in body_a["items"]} == {str(n_a1.id), str(n_a2.id)}

        # Tenant A cannot mark Tenant B's notification (uniform 404)
        res_foreign = await client.post(
            f"/api/v1/notifications/{n_b1.id}/read",
            cookies={settings.session_cookie_name: tok_a},
            headers=_web_headers(settings, hash_a),
        )
        assert res_foreign.status_code == 404
        assert res_foreign.json()["error"]["code"] == "NOTIFICATION_NOT_FOUND"

        res_missing = await client.post(
            f"/api/v1/notifications/{uuid4()}/read",
            cookies={settings.session_cookie_name: tok_a},
            headers=_web_headers(settings, hash_a),
        )
        assert res_missing.status_code == 404
        assert res_missing.json()["error"]["code"] == "NOTIFICATION_NOT_FOUND"

        # 4. Idempotent read (second call returns 204 without hitting immutability trigger)
        res_read1 = await client.post(
            f"/api/v1/notifications/{n_a1.id}/read",
            cookies={settings.session_cookie_name: tok_a},
            headers=_web_headers(settings, hash_a),
        )
        assert res_read1.status_code == 204

        res_read2 = await client.post(
            f"/api/v1/notifications/{n_a1.id}/read",
            cookies={settings.session_cookie_name: tok_a},
            headers=_web_headers(settings, hash_a),
        )
        assert res_read2.status_code == 204

        # Direct UPDATE on already-read row hits immutability trigger
        async with verified_transaction(factory, user_id=tenant_a.id, role="tenant") as s:
            with pytest.raises(DBAPIError):
                await s.execute(
                    text(
                        "UPDATE public.notifications SET read_at = now(), updated_at = now() "
                        "WHERE id = :nid"
                    ),
                    {"nid": n_a1.id},
                )

        # 5. Read-all marks remaining unread for A and leaves B untouched
        res_all = await client.post(
            "/api/v1/notifications/read-all",
            cookies={settings.session_cookie_name: tok_a},
            headers=_web_headers(settings, hash_a),
        )
        assert res_all.status_code == 204

        res_list_b = await client.get(
            "/api/v1/notifications",
            cookies={settings.session_cookie_name: tok_b},
        )
        assert res_list_b.status_code == 200
        assert res_list_b.json()["unread_count"] == 1


async def test_t31_02_same_tx_writes_left_join_dedupe_and_pr55() -> None:
    async with _runtime_harness() as (factory, client, settings):
        owner, tok_owner, hash_owner = await _create_user_and_session(factory, role="owner")
        tenant, tok_tenant, hash_tenant = await _create_user_and_session(factory, role="tenant")
        prop, room = await _seed_listing_and_room(
            factory, owner_id=owner.id, prop_status="approved"
        )

        # 1. Tenant creates a visit -> Owner gets in-app notification + linked email_outbox row
        future_dt = (datetime.now(UTC) + timedelta(days=3)).isoformat()
        res_create = await client.post(
            "/api/v1/visits",
            json={
                "property_id": str(prop.id),
                "room_configuration_id": str(room.id),
                "requested_datetime": future_dt,
                "message": "Interested in single room",
            },
            cookies={settings.session_cookie_name: tok_tenant},
            headers=_web_headers(settings, hash_tenant),
        )
        assert res_create.status_code == 201
        visit_id = UUID(res_create.json()["id"])

        async with system_transaction(factory) as s:
            notif_row = (
                (
                    await s.execute(
                        text(
                            "SELECT type, email_outbox_id, dedupe_key FROM public.notifications "
                            "WHERE user_id = :uid AND type = 'visit_requested'"
                        ),
                        {"uid": owner.id},
                    )
                )
                .mappings()
                .first()
            )
            assert notif_row is not None
            assert notif_row["email_outbox_id"] is not None
            assert notif_row["dedupe_key"] == f"visit:{visit_id}:requested"

        # 2. Owner proposes new time -> Tenant gets in-app + email;
        #    Tenant confirms new time -> Owner gets in-app ONLY
        proposed_dt = (datetime.now(UTC) + timedelta(days=4)).isoformat()
        res_prop = await client.patch(
            f"/api/v1/visits/{visit_id}",
            json={"action": "propose-new-time", "proposed_datetime": proposed_dt},
            cookies={settings.session_cookie_name: tok_owner},
            headers=_web_headers(settings, hash_owner),
        )
        assert res_prop.status_code == 200

        res_conf = await client.patch(
            f"/api/v1/visits/{visit_id}",
            json={"action": "confirm-new-time"},
            cookies={settings.session_cookie_name: tok_tenant},
            headers=_web_headers(settings, hash_tenant),
        )
        assert res_conf.status_code == 200

        async with system_transaction(factory) as s:
            conf_notif = (
                (
                    await s.execute(
                        text(
                            "SELECT email_outbox_id FROM public.notifications "
                            "WHERE user_id = :uid AND type = 'visit_confirm_new_time'"
                        ),
                        {"uid": owner.id},
                    )
                )
                .mappings()
                .first()
            )
            assert conf_notif is not None
            assert conf_notif["email_outbox_id"] is None

        # 3. Hide listing -> Tenant's existing notification stays visible with property_name=None
        #    AND PR #55: owner-triggered tenant cancel email omits listing name/slug!
        async with system_transaction(factory) as s:
            await s.execute(
                text("UPDATE public.properties SET status = 'suspended' WHERE id = :pid"),
                {"pid": prop.id},
            )

        res_tenant_list = await client.get(
            "/api/v1/notifications",
            cookies={settings.session_cookie_name: tok_tenant},
        )
        assert res_tenant_list.status_code == 200
        tenant_items = res_tenant_list.json()["items"]
        assert len(tenant_items) == 1
        assert tenant_items[0]["property_id"] == str(prop.id)
        assert tenant_items[0]["property_name"] is None

        res_cancel = await client.patch(
            f"/api/v1/visits/{visit_id}",
            json={"action": "cancel", "note": "Unavailable"},
            cookies={settings.session_cookie_name: tok_owner},
            headers=_web_headers(settings, hash_owner),
        )
        assert res_cancel.status_code == 200

        async with system_transaction(factory) as s:
            cancel_email = (
                (
                    await s.execute(
                        text(
                            "SELECT eo.subject, eo.html_content, eo.text_content "
                            "FROM public.notifications n "
                            "JOIN public.email_outbox eo ON eo.id = n.email_outbox_id "
                            "WHERE n.user_id = :uid AND n.type = 'visit_cancelled'"
                        ),
                        {"uid": tenant.id},
                    )
                )
                .mappings()
                .first()
            )
            assert cancel_email is not None
            assert prop.name not in cancel_email["subject"]
            assert prop.name not in cancel_email["html_content"]
            assert prop.name not in cancel_email["text_content"]
            assert prop.slug not in cancel_email["text_content"]

        # 4. Dedupe key prevents duplicate insert
        async with system_transaction(factory) as s:
            dup = await notification_service.create_notification(
                s,
                actor_id=None,
                restore_role="system",
                user_id=owner.id,
                event_type="visit_requested",
                title="Dup",
                body="Dup",
                link="/owner/visits",
                dedupe_key=f"visit:{visit_id}:requested",
            )
            assert dup is None

        # 5. B1 regression: real failure inside queue_email_as_system savepoint during
        #    moderate_admin_property preserves outer tx, caller identity, moderation, audit,
        #    and notification (with email_outbox_id IS NULL) and writes 0 outbox rows.
        from app.schemas.property import AdminPropertyModerationRequest
        from app.services import email_service, property_service

        admin_user, _, _ = await _create_user_and_session(factory, role="admin", mfa_verified=True)
        mod_prop, _ = await _seed_listing_and_room(
            factory, owner_id=owner.id, prop_status="pending_review", create_host_app=False
        )
        failed_queue = MagicMock(side_effect=RuntimeError("savepoint boom"))
        with patch.object(email_service, "queue_email", failed_queue):
            async with verified_transaction(factory, user_id=admin_user.id, role="admin") as s:
                mod_res = await property_service.moderate_admin_property(
                    s,
                    admin_user=admin_user,
                    property_id=mod_prop.id,
                    payload=AdminPropertyModerationRequest(
                        action="reject",
                        notes="Rejected despite email failure",
                        expected_review_version=1,
                    ),
                )
                assert mod_res.status == "rejected"
                assert await s.scalar(text("SELECT current_setting('app.role')")) == "admin"
                assert await s.scalar(text("SELECT current_setting('app.user_id')")) == str(
                    admin_user.id
                )

        failed_queue.assert_called_once()

        async with verified_transaction(factory, user_id=admin_user.id, role="admin") as s:
            audit_count = await s.scalar(
                text(
                    "SELECT count(*) FROM public.audit_logs "
                    "WHERE target_id = :pid AND action = 'property.reject'"
                ),
                {"pid": mod_prop.id},
            )
            assert audit_count == 1

        async with system_transaction(factory) as s:
            prop_row = (
                (
                    await s.execute(
                        text(
                            "SELECT status, review_version FROM public.properties WHERE id = :pid"
                        ),
                        {"pid": mod_prop.id},
                    )
                )
                .mappings()
                .first()
            )
            assert prop_row is not None
            assert prop_row["status"] == "rejected"
            assert prop_row["review_version"] == mod_prop.review_version + 1

            notif_mod = (
                (
                    await s.execute(
                        text(
                            "SELECT id, email_outbox_id FROM public.notifications "
                            "WHERE property_id = :pid AND type = 'listing_rejected'"
                        ),
                        {"pid": mod_prop.id},
                    )
                )
                .mappings()
                .first()
            )
            assert notif_mod is not None
            assert notif_mod["email_outbox_id"] is None

            outbox_count = await s.scalar(
                text(
                    "SELECT count(*) FROM public.email_outbox WHERE metadata->>'property_id' = :pid"
                ),
                {"pid": str(mod_prop.id)},
            )
            assert outbox_count == 0

        # 6. Outer transaction rollback leaves neither notification nor outbox row
        rollback_visit_id = uuid4()
        try:
            async with system_transaction(factory) as s:
                await notification_service.notify_visit_requested(
                    s,
                    tenant_id=tenant.id,
                    visit_id=rollback_visit_id,
                    property_id=prop.id,
                    scheduled_datetime=datetime.now(UTC) + timedelta(days=6),
                )
                raise RuntimeError("force rollback")
        except RuntimeError:
            pass

        async with system_transaction(factory) as s:
            rolled_back = await s.scalar(
                text("SELECT count(*) FROM public.notifications WHERE dedupe_key = :dk"),
                {"dk": f"visit:{rollback_visit_id}:requested"},
            )
            assert rolled_back == 0
            outbox_rolled_back = await s.scalar(
                text("SELECT count(*) FROM public.email_outbox WHERE metadata->>'visit_id' = :vid"),
                {"vid": str(rollback_visit_id)},
            )
            assert outbox_rolled_back == 0


async def test_t31_03_admin_email_status_and_role_boundaries() -> None:
    async with _runtime_harness() as (factory, client, settings):
        admin, tok_admin, _ = await _create_user_and_session(
            factory, role="admin", mfa_verified=True
        )
        tenant, tok_tenant, _ = await _create_user_and_session(factory, role="tenant")

        async with system_transaction(factory) as s:
            await s.execute(
                text("""
                    INSERT INTO public.email_outbox
                        (recipient, subject, html_content, text_content,
                         tags, status, last_error)
                    VALUES
                        ('secret@example.com', 'Secret Subject', '<p>Body</p>',
                         'Body', ARRAY['visit'], 'failed', 'SMTP 550 raw error')
                """)
            )

        # Admin rejected on /notifications
        res_admin_notif = await client.get(
            "/api/v1/notifications",
            cookies={settings.session_cookie_name: tok_admin},
        )
        assert res_admin_notif.status_code == 403

        # Tenant rejected on /admin/email-status
        res_tenant_admin = await client.get(
            "/api/v1/admin/email-status",
            cookies={settings.session_cookie_name: tok_tenant},
        )
        assert res_tenant_admin.status_code == 403

        # Tenant/Owner/anonymous cannot read admin_email_outbox_summary under dormiostay_app
        for role_ctx in ("tenant", "owner", ""):
            async with system_transaction(factory) as s:
                await s.execute(
                    text("SELECT set_config('app.role', :r, true)"),
                    {"r": role_ctx},
                )
                rows = (
                    await s.execute(text("SELECT id FROM public.admin_email_outbox_summary"))
                ).all()
                assert rows == []

        # Admin gets the recipient summary, but no subject, body or raw error
        res_status = await client.get(
            "/api/v1/admin/email-status?status=failed&q=secret%40example.com",
            cookies={settings.session_cookie_name: tok_admin},
        )
        assert res_status.status_code == 200
        first = res_status.json()["items"][0]
        assert first["recipient"] == {
            "email": "secret@example.com",
            "full_name": None,
            "role": None,
            "avatar_url": None,
        }
        assert (first["status"], first["category"]) == ("failed", "visit")
        assert first["error_code"] == "UNKNOWN_ERROR"
        for secret in ("Secret Subject", "Body", "SMTP 550"):
            assert secret not in res_status.text


_ERROR_CODES = {
    "[DEV MODE] Simulated dispatch - no verified sender": "SIMULATED_NOT_SENT",
    "Provider authentication error: HTTP 401 Unauthorized": "PROVIDER_AUTH_FAILED",
    "Max attempts (5) reached. Last transient error: HTTP 503": "MAX_ATTEMPTS_REACHED",
    "Transient error (attempt 1/5): HTTP 429": "PROVIDER_RATE_LIMITED",
    "Transient error (attempt 1/5): Brevo network connection error: X": "PROVIDER_UNREACHABLE",
    "Transient error (attempt 1/5): HTTP 503": "PROVIDER_UNAVAILABLE",
    "Permanent error: EMAIL_FROM_ADDRESS is not configured": "SENDER_NOT_CONFIGURED",
    "Permanent error: HTTP 400 Bad Request": "PROVIDER_REJECTED",
    "Brevo delivery failure: hard_bounce (550 raw-provider-text)": "HARD_BOUNCE",
    "Brevo delivery failure: soft_bounce (raw-provider-text)": "SOFT_BOUNCE",
    "Brevo delivery failure: bounce (raw-provider-text)": "BOUNCED",
    "Brevo delivery failure: blocked (raw-provider-text)": "BLOCKED",
    "Brevo delivery failure: spam (raw-provider-text)": "MARKED_AS_SPAM",
    "Brevo delivery failure: invalid_email (raw-provider-text)": "INVALID_ADDRESS",
    "Brevo delivery failure: error (raw-provider-text)": "DELIVERY_ERROR",
    "Brevo delivery failure: brand_new (raw-provider-text)": "UNKNOWN_ERROR",
    "token=raw-provider-text": "UNKNOWN_ERROR",
}


async def test_t31_04_admin_email_delivery_summary() -> None:
    """Recipients, codes, filters and database counts; other rows in the table do not matter."""
    async with _runtime_harness() as (factory, client, settings):
        _, token, _ = await _create_user_and_session(factory, role="admin", mfa_verified=True)
        _, no_mfa, _ = await _create_user_and_session(factory, role="admin")
        owner, tok_owner, _ = await _create_user_and_session(factory, role="owner")
        mark = f"m{uuid4().hex[:10]}"
        path = "/api/v1/admin/email-status"

        async def read(query: str = "") -> dict[str, Any]:
            response = await client.get(
                f"{path}?{query}", cookies={settings.session_cookie_name: token}
            )
            assert response.status_code == 200, response.text
            assert response.headers["cache-control"] == "no-store, no-cache, must-revalidate"
            for secret in ("TOPSECRET", "raw-provider-text", "password_hash", "metadata", "<p>"):
                assert secret not in response.text
            body: dict[str, Any] = response.json()
            return body

        async def add(email: str, tags: list[str], **values: Any) -> None:
            columns = {"recipient": email, "tags": tags, "subject": "TOPSECRET", **values}
            columns |= {"html_content": "<p>TOPSECRET</p>", "text_content": "TOPSECRET"}
            async with system_transaction(factory) as s:
                await s.execute(insert(EmailOutbox).values(**columns).inline())

        for denied in (None, no_mfa, tok_owner):
            cookies = {settings.session_cookie_name: denied} if denied else {}
            client.cookies.clear()
            response = await client.get(path, cookies=cookies)
            assert response.status_code == (403 if denied else 401)
            assert "summary" not in response.text
        client.cookies.clear()

        async with system_transaction(factory) as s:
            s.add(
                UserProfile(
                    user_id=owner.id, full_name=f"Karma {mark}", avatar_url="http://plain.test/a"
                )
            )
        before = (await read())["summary"]
        now = datetime.now(UTC)

        def minutes(count: int) -> datetime:
            return now - timedelta(minutes=count)

        verification = ["auth", "verification"]
        # The owner's address is matched in any letter case.
        await add(owner.email.upper(), verification, created_at=minutes(31), recipient_name="Old")
        await add(f"new.{mark}@example.com", ["auth", "password_reset"], created_at=minutes(29))
        await add(
            f"a_b.{mark}@example.com",
            ["visit", "visit_accepted"],
            status="delivered",
            recipient_name=f"Pema {mark}",
            attempts=1,
            provider_message_id="live-1",
            sent_at=minutes(90),
            delivered_at=minutes(89),
        )
        await add(
            f"aXb.{mark}@example.com",
            ["TOPSECRET", "TOPSECRET"],
            status="delivered",
            sent_at=minutes(25 * 60),
            delivered_at=minutes(25 * 60),
        )
        await add(
            f"dev.{mark}@example.com",
            ["host-application", "submitted"],
            status="accepted_by_provider",
            sent_at=minutes(5),
            provider_message_id="dev-1",
            last_error="[DEV MODE] Simulated dispatch",
        )
        await add(
            f"late.{mark}@example.com", ["visit"], status="failed", failed_at=minutes(25 * 60)
        )

        after = (await read())["summary"]
        grown = {k: after["counts"][k] - before["counts"][k] for k in after["counts"]}
        assert grown == {
            "queued": 2,
            "sending": 0,
            "accepted_by_provider": 1,
            "delivered": 2,
            "failed": 1,
        }
        assert after["stale_queued"] - before["stale_queued"] == 1
        assert after["delivered_24h"] - before["delivered_24h"] == 1
        assert after["failed_24h"] == before["failed_24h"]
        assert datetime.fromisoformat(after["oldest_queued_at"]) <= minutes(31)
        # Only the real send counts: 90 minutes ago is the hour before the last one.
        sends = [a - b for a, b in zip(after["hourly_sends"], before["hourly_sends"], strict=True)]
        assert sends == [0] * 22 + [1, 0]

        async def found(query: str) -> list[str]:
            page = await read(query)
            assert page["total"] == len(page["items"])
            return sorted(item["recipient"]["email"].split(".")[0] for item in page["items"])

        linked = await read(f"q=karma%20{mark}")
        assert linked["total"] == 1
        assert linked["items"][0]["recipient"] == {
            "email": owner.email.upper(),
            "full_name": f"Karma {mark}",
            "role": "owner",
            "avatar_url": None,  # not https
        }
        assert linked["items"][0]["event_label"] == "Email verification"
        assert linked["summary"]["counts"] == after["counts"]  # not narrowed by the filter
        unlinked = (await read(f"q=pema%20{mark}"))["items"][0]
        assert unlinked["recipient"]["full_name"] == f"Pema {mark}"
        assert unlinked["recipient"]["role"] is None

        assert await found(f"q={mark}%40example&status=queued") == ["new"]
        assert await found(f"q={mark}%40example&category=visit") == ["a_b", "late"]
        assert await found(f"q={mark}%40example&category=host_application") == ["dev"]
        assert await found(f"q={mark}%40example&category=other") == ["aXb"]
        assert await found(f"q=a_b.{mark}") == ["a_b"]  # "_" is not a wildcard
        assert await found(f"q=%25{mark}") == []
        by_event = await read("q=Password%20RES&limit=50")
        assert {item["event_type"] for item in by_event["items"]} == {"password_reset"}

        for index, error in enumerate(_ERROR_CODES):
            await add(f"e{index}.{mark}-err@example.com", ["visit"], last_error=error)
        errors = await read(f"q={mark}-err&limit=50")
        codes = {
            item["recipient"]["email"].split(".")[0]: item["error_code"] for item in errors["items"]
        }
        assert codes == {f"e{i}": code for i, code in enumerate(_ERROR_CODES.values())}

        page = await read(f"q={mark}-err&limit=5&offset=15")
        assert (page["total"], len(page["items"])) == (len(_ERROR_CODES), 2)
        for bad in ("status=lost", "category=auths", "q=" + "x" * 101, "limit=51"):
            response = await client.get(
                f"{path}?{bad}", cookies={settings.session_cookie_name: token}
            )
            assert response.status_code == 422
