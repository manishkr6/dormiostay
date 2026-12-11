"""Real PostgreSQL integration, RLS, and concurrency tests for T-17 Admin host review."""

from __future__ import annotations

import asyncio
import hashlib
import os
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.permissions import is_owner_approved
from app.core.security import hash_password
from app.db.models import AuditLog, HostApplication, User, UserSession
from app.db.models.email_outbox import EmailOutbox
from app.db.repositories import host_application_repo
from app.db.session import (
    create_engine,
    set_session_identity,
    system_transaction,
    verified_transaction,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.host_application import (
    AdminHostApplicationDecisionRequest,
    AdminOwnerAccountStatusRequest,
)
from app.services import host_application_service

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
        csrf_secret_key="t17-pg-integration-csrf-secret-key-32chars",
        r2_account_id="acct-t17-test",
        r2_access_key_id="key-t17-test",
        r2_secret_access_key="secret-t17-test",
        r2_bucket_private="dormiostay-private-test",
        r2_presign_expiry_seconds=300,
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


async def _seed_web_session(
    factory: async_sessionmaker[AsyncSession],
    *,
    user_id: UUID,
    raw_token: str,
    mfa_verified: bool = False,
) -> UserSession:
    now = datetime.now(UTC)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    async with system_transaction(factory) as session:
        sess = UserSession(
            id=uuid4(),
            user_id=user_id,
            token_hash=token_hash,
            expires_at=now + timedelta(hours=1),
            absolute_expires_at=now + timedelta(days=1),
            mfa_verified_at=now if mfa_verified else None,
        )
        session.add(sess)
        await session.flush()
        await session.refresh(sess)
        return sess


async def _csrf_headers(client: httpx.AsyncClient) -> dict[str, str]:
    resp = await client.get("/api/v1/auth/csrf")
    assert resp.status_code == 200
    token = resp.json()["token"]
    return {
        "Origin": "http://localhost:5173",
        "X-CSRF-Token": token,
    }


async def test_t17_admin_review_rls_concurrency_and_lifecycle(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db_url, db_name = _postgres_env_or_skip()
    settings = _test_settings(db_url)
    engine = create_engine(db_url)
    async with engine.connect() as conn:
        await verify_test_connection(conn, db_name)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    # Local R2 GET verification stub for owner upload confirmation
    monkeypatch.setattr(
        host_application_service,
        "verify_r2_object",
        lambda *_args, **_kwargs: asyncio.sleep(0),
    )

    suffix = uuid4().hex[:8]
    owner = await _seed_user(
        factory,
        email=f"t17-owner-{suffix}@dormiostay.local",
        role="owner",
        password="OwnerPass!123",
    )
    tenant = await _seed_user(
        factory,
        email=f"t17-tenant-{suffix}@dormiostay.local",
        role="tenant",
        password="TenantPass!123",
    )
    admin_1 = await _seed_user(
        factory,
        email=f"t17-admin1-{suffix}@dormiostay.local",
        role="admin",
        password="AdminPass!123",
    )
    admin_2 = await _seed_user(
        factory,
        email=f"t17-admin2-{suffix}@dormiostay.local",
        role="admin",
        password="AdminPass!123",
    )

    owner_token = f"owner-tok-{suffix}-" + ("a" * 32)
    tenant_token = f"tenant-tok-{suffix}-" + ("b" * 32)
    admin_no_mfa_token = f"admin-nomfa-{suffix}-" + ("c" * 32)
    admin1_token = f"admin1-mfa-{suffix}-" + ("d" * 32)
    admin2_token = f"admin2-mfa-{suffix}-" + ("e" * 32)

    await _seed_web_session(factory, user_id=owner.id, raw_token=owner_token, mfa_verified=False)
    await _seed_web_session(factory, user_id=tenant.id, raw_token=tenant_token, mfa_verified=False)
    await _seed_web_session(
        factory, user_id=admin_1.id, raw_token=admin_no_mfa_token, mfa_verified=False
    )
    await _seed_web_session(factory, user_id=admin_1.id, raw_token=admin1_token, mfa_verified=True)
    await _seed_web_session(factory, user_id=admin_2.id, raw_token=admin2_token, mfa_verified=True)

    app = create_app(settings=settings)
    app.dependency_overrides[get_settings] = lambda: settings
    app.state.database_engine = engine

    try:
        # 1. Owner creates draft, confirms PDF, and submits application
        async with system_transaction(factory) as sys_sess:
            assert not await is_owner_approved(sys_sess, owner.id)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: owner_token},
        ) as owner_client:
            hdrs = await _csrf_headers(owner_client)
            draft_resp = await owner_client.post(
                "/api/v1/owner/application",
                headers=hdrs,
                json={
                    "action": "draft",
                    "legal_name": "Tenzing Sherpa",
                    "business_name": "Sherpa Residency",
                    "contact_phone": "+91 98765 43210",
                    "property_address": "MG Marg, Gangtok",
                    "city_location_id": None,
                    "notes": "12 rooms near campus",
                },
            )
            assert draft_resp.status_code == 200
            app_id = draft_resp.json()["id"]

            presign_resp = await owner_client.post(
                "/api/v1/owner/documents/presign",
                headers=hdrs,
                json={
                    "doc_type": "property_proof",
                    "content_type": "application/pdf",
                    "size": 2048,
                },
            )
            assert presign_resp.status_code == 200
            presign_data = presign_resp.json()

            confirm_resp = await owner_client.post(
                "/api/v1/owner/documents",
                headers=hdrs,
                json={
                    "storage_key": presign_data["storage_key"],
                    "doc_type": "property_proof",
                    "upload_token": presign_data["upload_token"],
                },
            )
            assert confirm_resp.status_code == 201
            doc_id = confirm_resp.json()["id"]

            submit_resp = await owner_client.post(
                "/api/v1/owner/application",
                headers=hdrs,
                json={
                    "action": "submit",
                    "legal_name": "Tenzing Sherpa",
                    "business_name": "Sherpa Residency",
                    "contact_phone": "+91 98765 43210",
                    "property_address": "MG Marg, Gangtok",
                    "city_location_id": None,
                    "notes": "12 rooms near campus",
                },
            )
            assert submit_resp.status_code == 200
            assert submit_resp.json()["status"] == "submitted"

        # 2. Cross-role, non-MFA, and native Admin rejections
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: owner_token},
        ) as c:
            assert (await c.get("/api/v1/admin/hosts")).status_code == 403
            assert (await c.get(f"/api/v1/admin/documents/{doc_id}/link")).status_code == 403

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: tenant_token},
        ) as c:
            assert (await c.get("/api/v1/admin/hosts")).status_code == 403

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: admin_no_mfa_token},
        ) as c:
            assert (await c.get("/api/v1/admin/hosts")).status_code == 403

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="https://localhost:5173",
            headers={"Authorization": f"Bearer {admin1_token}"},
        ) as c:
            assert (await c.get("/api/v1/admin/hosts")).status_code == 403

        # 3. Admin MFA session lists queue, opens detail, views signed link, requests needs_info
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: admin1_token},
        ) as admin1_client:
            admin_hdrs = await _csrf_headers(admin1_client)
            q_resp = await admin1_client.get(
                "/api/v1/admin/hosts?status=submitted&page=1&page_size=20"
            )
            assert q_resp.status_code == 200
            q_data = q_resp.json()
            assert any(item["id"] == app_id for item in q_data["items"])
            # List summary never exposes storage_key
            assert "storage_key" not in str(q_data)

            detail_resp = await admin1_client.get(f"/api/v1/admin/hosts/{app_id}")
            assert detail_resp.status_code == 200
            assert detail_resp.json()["documents"][0]["id"] == doc_id

            link_resp = await admin1_client.get(f"/api/v1/admin/documents/{doc_id}/link")
            assert link_resp.status_code == 200
            link_data = link_resp.json()
            assert link_data["expires_in"] == 300
            assert link_data["url"].startswith("https://acct-t17-test.r2.cloudflarestorage.com/")

            needs_info_resp = await admin1_client.patch(
                f"/api/v1/admin/hosts/{app_id}",
                headers=admin_hdrs,
                json={
                    "action": "needs_info",
                    "expected_updated_at": detail_resp.json()["updated_at"],
                    "review_notes": "Please add clearer property entrance note.",
                },
            )
            assert needs_info_resp.status_code == 200
            assert needs_info_resp.json()["status"] == "needs_info"

        # 4. Owner still not approved, updates & resubmits
        async with system_transaction(factory) as sys_sess:
            assert not await is_owner_approved(sys_sess, owner.id)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: owner_token},
        ) as owner_client:
            hdrs = await _csrf_headers(owner_client)
            resub_resp = await owner_client.post(
                "/api/v1/owner/application",
                headers=hdrs,
                json={
                    "action": "submit",
                    "legal_name": "Tenzing Sherpa",
                    "business_name": "Sherpa Residency",
                    "contact_phone": "+91 98765 43210",
                    "property_address": "MG Marg, Near Taxi Stand, Gangtok",
                    "city_location_id": None,
                    "notes": "Updated entrance details",
                },
            )
            assert resub_resp.status_code == 200
            assert resub_resp.json()["status"] == "submitted"

        # A review prepared before correction cannot act on the resubmitted version.
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: admin1_token},
        ) as client:
            stale = await client.patch(
                f"/api/v1/admin/hosts/{app_id}",
                headers=await _csrf_headers(client),
                json={
                    "action": "approve",
                    "review_notes": "Earlier submission checked",
                    "expected_updated_at": detail_resp.json()["updated_at"],
                },
            )
            assert (
                stale.status_code == 409
                and stale.json()["error"]["code"] == "STALE_APPLICATION_STATE"
            )

        # Hold a suspension open until PostgreSQL confirms a second Admin is waiting.
        # The review transaction deliberately starts with an active User in its identity map.
        reviewer_pid: asyncio.Future[int] = asyncio.get_running_loop().create_future()

        async def competing_approval() -> None:
            async with verified_transaction(factory, role="admin", user_id=admin_2.id) as review:
                cached_owner = await review.get(User, owner.id)
                assert cached_owner is not None and cached_owner.status == "active"
                reviewer_pid.set_result(int(await review.scalar(text("select pg_backend_pid()"))))
                await host_application_service.review_host_application(
                    review,
                    admin_user=admin_2,
                    application_id=UUID(app_id),
                    payload=AdminHostApplicationDecisionRequest(
                        action="approve",
                        review_notes="Checked documents",
                        expected_updated_at=datetime.fromisoformat(resub_resp.json()["updated_at"]),
                    ),
                )

        async with asyncio.timeout(10), asyncio.TaskGroup() as tasks:

            async def expect_suspension() -> None:
                with pytest.raises(AppError) as blocked:
                    await competing_approval()
                assert blocked.value.code == "OWNER_NOT_ACTIVE"

            async with verified_transaction(
                factory, role="admin", user_id=admin_1.id
            ) as suspending:
                await host_application_service.update_owner_account_status(
                    suspending,
                    admin_user=admin_1,
                    owner_id=owner.id,
                    payload=AdminOwnerAccountStatusRequest(
                        action="suspend", reason="Concurrent review regression"
                    ),
                )
                tasks.create_task(expect_suspension())
                pid = await reviewer_pid
                while not await suspending.scalar(
                    text("select pg_backend_pid() = any(pg_blocking_pids(:pid))"), {"pid": pid}
                ):
                    await asyncio.sleep(0.01)
        async with verified_transaction(factory, role="admin", user_id=admin_1.id) as restore:
            assert (
                await host_application_repo.get_status_by_owner_id(restore, owner.id) == "submitted"
            )
            await host_application_service.update_owner_account_status(
                restore,
                admin_user=admin_1,
                owner_id=owner.id,
                payload=AdminOwnerAccountStatusRequest(
                    action="reactivate", reason="Regression fixture reactivated"
                ),
            )
        async with system_transaction(factory) as check:
            assert (
                await check.scalar(
                    select(func.count(UserSession.id)).where(
                        UserSession.user_id == owner.id, UserSession.revoked_at.is_(None)
                    )
                )
                == 0
            )
        owner_token = f"restored-owner-{uuid4().hex}"
        await _seed_web_session(factory, user_id=owner.id, raw_token=owner_token)

        # 5. Concurrent conflicting Admin decisions -> exactly 1 succeeds, 1 gets 409
        async with (
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://localhost:5173",
                cookies={settings.session_cookie_name: admin1_token},
            ) as c1,
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://localhost:5173",
                cookies={settings.session_cookie_name: admin2_token},
            ) as c2,
        ):
            h1, h2 = await asyncio.gather(_csrf_headers(c1), _csrf_headers(c2))
            r1, r2 = await asyncio.gather(
                c1.patch(
                    f"/api/v1/admin/hosts/{app_id}",
                    headers=h1,
                    json={
                        "action": "approve",
                        "review_notes": "Verified all documents.",
                        "expected_updated_at": resub_resp.json()["updated_at"],
                    },
                ),
                c2.patch(
                    f"/api/v1/admin/hosts/{app_id}",
                    headers=h2,
                    json={
                        "action": "reject",
                        "review_notes": "Conflicting rejection decision.",
                        "expected_updated_at": resub_resp.json()["updated_at"],
                    },
                ),
            )
            statuses = sorted([r1.status_code, r2.status_code])
            assert statuses == [200, 409]

        # Ensure application is approved (if reject won race, resubmit and approve)
        async with system_transaction(factory) as sys_sess:
            final_app = await sys_sess.scalar(
                select(HostApplication).where(HostApplication.id == app_id)
            )
            assert final_app is not None
            if final_app.status == "rejected":
                # Owner resubmits and admin1 approves so we verify is_owner_approved + suspension
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app),
                    base_url="http://localhost:5173",
                    cookies={settings.session_cookie_name: owner_token},
                ) as oc:
                    oh = await _csrf_headers(oc)
                    assert (
                        await oc.post(
                            "/api/v1/owner/application",
                            headers=oh,
                            json={
                                "action": "submit",
                                "legal_name": "Tenzing Sherpa",
                                "business_name": "Sherpa Residency",
                                "contact_phone": "+91 98765 43210",
                                "property_address": "MG Marg, Near Taxi Stand, Gangtok",
                                "city_location_id": None,
                                "notes": "Resubmitted after race",
                            },
                        )
                    ).status_code == 200
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app),
                    base_url="http://localhost:5173",
                    cookies={settings.session_cookie_name: admin1_token},
                ) as ac:
                    ah = await _csrf_headers(ac)
                    assert (
                        await ac.patch(
                            f"/api/v1/admin/hosts/{app_id}",
                            headers=ah,
                            json={
                                "action": "approve",
                                "review_notes": "Approved on resubmission.",
                                "expected_updated_at": (
                                    await ac.get(f"/api/v1/admin/hosts/{app_id}")
                                ).json()["updated_at"],
                            },
                        )
                    ).status_code == 200

            assert await is_owner_approved(sys_sess, owner.id)

        # 6. Admin suspends owner -> sessions revoked -> 401 -> admin reactivates
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: admin1_token},
        ) as admin1_client:
            ah = await _csrf_headers(admin1_client)
            susp_resp = await admin1_client.patch(
                f"/api/v1/admin/hosts/owners/{owner.id}/status",
                headers=ah,
                json={"action": "suspend", "reason": "Suspected duplicate property listing."},
            )
            assert susp_resp.status_code == 200
            assert susp_resp.json()["owner_account_status"] == "suspended"
            assert susp_resp.json()["sessions_revoked"] == 1
            async with system_transaction(factory) as check:
                assert not await is_owner_approved(check, owner.id)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: owner_token},
        ) as revoked_owner_client:
            assert (await revoked_owner_client.get("/api/v1/owner/application")).status_code == 401

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: admin1_token},
        ) as admin1_client:
            ah = await _csrf_headers(admin1_client)
            react_resp = await admin1_client.patch(
                f"/api/v1/admin/hosts/owners/{owner.id}/status",
                headers=ah,
                json={"action": "reactivate", "reason": "Owner identity re-verified."},
            )
            assert react_resp.status_code == 200
            assert react_resp.json()["owner_account_status"] == "active"
            assert (
                await admin1_client.get(f"/api/v1/admin/documents/{doc_id}/link")
            ).status_code == 404
            assert (
                await admin1_client.patch(
                    f"/api/v1/admin/hosts/owners/{owner.id}/status",
                    headers=ah,
                    json={"action": "reactivate", "reason": "Duplicate request"},
                )
            ).status_code == 409

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:5173",
            cookies={settings.session_cookie_name: owner_token},
        ) as client:
            assert (await client.get("/api/v1/owner/application")).status_code == 401

        # 7. Audit failure rolls back decision and outbox atomically
        async with system_transaction(factory) as sys_sess:
            before_outbox_count = int(
                await sys_sess.scalar(
                    select(func.count(EmailOutbox.id)).where(
                        EmailOutbox.recipient == owner.email,
                        EmailOutbox.tags.overlap(["owner_account", "host_application"]),
                    )
                )
                or 0
            )

        async def _boom(*_args: Any, **_kwargs: Any) -> None:
            raise RuntimeError("Simulated audit write failure")

        monkeypatch.setattr(host_application_repo, "insert_audit_as_system", _boom)
        async with factory() as sess:
            async with sess.begin():
                await set_session_identity(sess, role="admin", user_id=admin_1.id)
                with pytest.raises(RuntimeError, match="Simulated audit write failure"):
                    await host_application_service.update_owner_account_status(
                        sess,
                        admin_user=admin_1,
                        owner_id=owner.id,
                        payload=AdminOwnerAccountStatusRequest(
                            action="suspend", reason="Rollback atomicity check."
                        ),
                    )
                await sess.rollback()

        async with system_transaction(factory) as sys_sess:
            refreshed_owner = await sys_sess.scalar(select(User).where(User.id == owner.id))
            assert refreshed_owner is not None
            assert refreshed_owner.status == "active"
            after_outbox_count = int(
                await sys_sess.scalar(
                    select(func.count(EmailOutbox.id)).where(
                        EmailOutbox.recipient == owner.email,
                        EmailOutbox.tags.overlap(["owner_account", "host_application"]),
                    )
                )
                or 0
            )
            assert after_outbox_count == before_outbox_count

        async with verified_transaction(factory, role="admin", user_id=admin_1.id) as admin_sess:
            audits = list(
                (
                    await admin_sess.scalars(
                        select(AuditLog).where(AuditLog.actor_id.in_([admin_1.id, admin_2.id]))
                    )
                ).all()
            )
            decisions = [
                a
                for a in audits
                if a.action
                in {
                    "host_application.approve",
                    "host_application.reject",
                    "host_application.needs_info",
                    "owner.suspended",
                    "owner.reactivated",
                }
            ]
            assert all(a.reason and a.before and a.after for a in decisions)
            assert sum(a.action == "owner.suspended" for a in decisions) == 2
            assert sum(a.action == "owner.reactivated" for a in decisions) == 2
            assert sum(a.action == "host_application.approve" for a in decisions) == 1
            assert after_outbox_count == len(decisions)
            actions = {a.action for a in audits}
            assert "admin.verification_document.link_issued" in actions
            assert "owner.suspended" in actions
            assert "owner.reactivated" in actions
            assert all("X-Amz-Signature" not in str(a.after or {}) for a in audits)
    finally:
        await engine.dispose()
