"""Real PostgreSQL integration and RLS tests for T-16 host applications & verification docs."""

from __future__ import annotations

import asyncio
import os
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import event, func, select, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.permissions import is_owner_approved
from app.core.r2 import verify_r2_object
from app.core.security import hash_password
from app.db.models import AuditLog, HostApplication, User, VerificationDocument
from app.db.models.email_outbox import EmailOutbox
from app.db.repositories import host_application_repo
from app.db.session import create_engine, set_session_identity, system_transaction
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.host_application import HostApplicationRequest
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
        csrf_secret_key="t16-pg-integration-csrf-secret-key-32chars",
        r2_account_id="acct-t16-test",
        r2_access_key_id="key-t16-test",
        r2_secret_access_key="secret-t16-test",
        r2_bucket_private="dormiostay-private-test",
        r2_presign_expiry_seconds=300,
        rate_limit_enabled=False,
    )


async def _login_web(client: httpx.AsyncClient, email: str, password: str) -> dict[str, str]:
    csrf_res = await client.get("/api/v1/auth/csrf")
    assert csrf_res.status_code == 200
    anon_csrf = csrf_res.json()["token"]
    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_csrf},
    )
    assert login_res.status_code == 200
    sess_csrf_res = await client.get("/api/v1/auth/csrf")
    assert sess_csrf_res.status_code == 200
    return {
        "Origin": "http://localhost:5173",
        "X-CSRF-Token": sess_csrf_res.json()["token"],
    }


async def test_t16_host_application_rls_concurrency_and_audit(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db_url, db_name = _postgres_env_or_skip()
    settings = _test_settings(db_url)
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    app.state.database_engine = engine
    app.state.session_factory = factory

    objects: dict[str, bytes] = {}
    original_bytes = b"%PDF-" + bytes(10235)
    replacement = b"%PDF-" + b"X" * 10235

    def local_storage(request: httpx.Request) -> httpx.Response:
        key = request.url.path
        if request.method == "PUT":
            assert "if-none-match" in request.url.params["X-Amz-SignedHeaders"].split(";")
            assert request.headers["if-none-match"] == "*"
            if key in objects:
                return httpx.Response(412)
            objects[key] = request.content
            return httpx.Response(200)
        assert request.method == "GET" and request.headers["range"] == "bytes=0-15"
        if key not in objects:
            return httpx.Response(404)
        data = objects[key]
        return httpx.Response(
            206,
            headers={"content-range": f"bytes 0-15/{len(data)}", "content-type": "application/pdf"},
            content=data[:16],
        )

    def put(link: dict[str, Any], data: bytes) -> int:
        req = httpx.Request(
            "PUT",
            link["upload_url"],
            headers={"If-None-Match": "*", "Content-Type": "application/pdf"},
            content=data,
        )
        return local_storage(req).status_code

    async def verify_local(settings: Settings, **kwargs: Any) -> None:
        await verify_r2_object(settings, **kwargs, transport=httpx.MockTransport(local_storage))

    monkeypatch.setattr(host_application_service, "verify_r2_object", verify_local)

    suffix = uuid4().hex[:10]
    owner_a_email = f"t16-owner-a-{suffix}@dormiostay.local"
    owner_b_email = f"t16-owner-b-{suffix}@dormiostay.local"
    tenant_email = f"t16-tenant-{suffix}@dormiostay.local"
    pw = "DormioStay!T16Test"

    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)

        async with system_transaction(factory) as session:
            pw_hash = hash_password(pw)
            owner_a = User(
                id=uuid4(),
                email=owner_a_email,
                password_hash=pw_hash,
                role="owner",
                email_verified_at=datetime.now(UTC),
                status="active",
            )
            owner_b = User(
                id=uuid4(),
                email=owner_b_email,
                password_hash=pw_hash,
                role="owner",
                status="active",
            )
            tenant = User(
                id=uuid4(),
                email=tenant_email,
                password_hash=pw_hash,
                role="tenant",
                status="active",
            )
            session.add_all([owner_a, owner_b, tenant])
            await session.flush()
            owner_a_id, owner_b_id = owner_a.id, owner_b.id

        transport = httpx.ASGITransport(app=app)
        async with (
            httpx.AsyncClient(transport=transport, base_url="http://localhost:5173") as c_a,
            httpx.AsyncClient(transport=transport, base_url="http://localhost:5173") as c_b,
            httpx.AsyncClient(transport=transport, base_url="http://localhost:5173") as c_t,
        ):
            hdr_a = await _login_web(c_a, owner_a_email, pw)
            hdr_b = await _login_web(c_b, owner_b_email, pw)
            hdr_t = await _login_web(c_t, tenant_email, pw)

            # Tenant cannot access owner application endpoints
            assert (await c_t.get("/api/v1/owner/application")).status_code == 403
            assert (
                await c_t.post(
                    "/api/v1/owner/application",
                    json={
                        "action": "draft",
                        "legal_name": "Tenant Attempt",
                        "contact_phone": "+91 98765 00000",
                        "property_address": "Tadong",
                    },
                    headers=hdr_t,
                )
            ).status_code == 403

            # Owner A initial state: null application & not approved
            init_a = await c_a.get("/api/v1/owner/application")
            assert init_a.status_code == 200
            assert init_a.json()["application"] is None

            async with factory() as s:
                async with s.begin():
                    await set_session_identity(s, role="owner", user_id=owner_a_id)
                    assert await is_owner_approved(s, owner_a_id) is False

            # The unverified owner can read status, but cannot apply or request storage.
            blocked = await c_b.post(
                "/api/v1/owner/documents/presign",
                json={"doc_type": "property_proof", "size": 24, "content_type": "application/pdf"},
                headers=hdr_b,
            )
            assert blocked.json()["error"]["code"] == "EMAIL_NOT_VERIFIED"
            async with system_transaction(factory) as s:
                await s.execute(
                    text("UPDATE users SET email_verified_at=now() WHERE id=:id"),
                    {"id": owner_b_id},
                )
            no_csrf = await c_a.post(
                "/api/v1/owner/documents/presign",
                json={"doc_type": "property_proof", "size": 24, "content_type": "application/pdf"},
            )
            assert no_csrf.status_code == 403

            # Concurrent draft creation for Owner A settles to one row cleanly
            draft_payload = {
                "action": "draft",
                "legal_name": "Karma Bhutia",
                "business_name": "Sikkim Stay",
                "contact_phone": "+91 98765 11111",
                "property_address": "Tadong 5th Mile, Gangtok",
                "notes": "24-bed student PG",
            }
            r1, r2 = await asyncio.gather(
                c_a.post("/api/v1/owner/application", json=draft_payload, headers=hdr_a),
                c_a.post("/api/v1/owner/application", json=draft_payload, headers=hdr_a),
            )
            assert r1.status_code == r2.status_code == 200
            assert r1.json()["id"] == r2.json()["id"]

            # Profile reflects draft status
            prof_draft = await c_a.get("/api/v1/users/me/profile")
            assert prof_draft.status_code == 200
            assert prof_draft.json()["account"]["owner_application_status"] == "draft"

            # Initial INSERT RLS/trigger protections for ordinary owners
            async with factory() as s:
                async with s.begin():
                    await set_session_identity(s, role="owner", user_id=owner_b_id)
                    with pytest.raises(DBAPIError) as denied:
                        async with s.begin_nested():
                            await s.execute(
                                text(
                                    "INSERT INTO host_applications "
                                    "(owner_id, status, legal_name, contact_phone, "
                                    "property_address) "
                                    "VALUES (:oid, 'approved', 'Bad', '+91 98765 00000', 'Tadong')"
                                ),
                                {"oid": owner_b_id},
                            )
                    assert getattr(denied.value.orig, "sqlstate", None) == "42501"
                    with pytest.raises(DBAPIError) as denied:
                        async with s.begin_nested():
                            await s.execute(
                                text(
                                    "INSERT INTO host_applications "
                                    "(owner_id, status, legal_name, contact_phone, "
                                    "property_address, review_notes) "
                                    "VALUES (:oid, 'draft', 'Bad', '+91 98765 00000', "
                                    "'Tadong', 'auto')"
                                ),
                                {"oid": owner_b_id},
                            )

                    assert getattr(denied.value.orig, "sqlstate", None) == "42501"
                    with pytest.raises(DBAPIError) as cross_insert:
                        async with s.begin_nested():
                            await s.execute(
                                text(
                                    "INSERT INTO verification_documents(application_id, "
                                    "owner_id, doc_type, storage_key, content_type, "
                                    "size_bytes) VALUES (:app, :owner, 'other', :key, "
                                    "'application/pdf', 12)"
                                ),
                                {
                                    "app": r1.json()["id"],
                                    "owner": owner_b_id,
                                    "key": f"host-applications/{owner_b_id}/{uuid4()}.pdf",
                                },
                            )
                    assert getattr(cross_insert.value.orig, "sqlstate", None) == "42501"
                    assert await s.scalar(
                        text("SELECT current_user = 'dormiostay_app' AND current_user=session_user")
                    )
                    assert await s.scalar(
                        text(
                            "SELECT NOT "
                            "has_table_privilege(current_user,'verification_documents','UPDATE')"
                        )
                    )
                    assert (
                        await s.scalar(
                            text(
                                "SELECT count(*) FROM pg_policies WHERE "
                                "tablename='verification_documents' AND cmd='UPDATE'"
                            )
                        )
                        == 0
                    )
                    assert (
                        await s.scalar(
                            text(
                                "SELECT count(*) FROM pg_class WHERE oid IN "
                                "('verification_documents'::regclass, "
                                "'host_applications'::regclass) "
                                "AND relrowsecurity AND relforcerowsecurity"
                            )
                        )
                        == 2
                    )

            # Even inside its own editable application, an owner may only reference its own keys.
            async with factory() as s, s.begin():
                await set_session_identity(s, role="owner", user_id=owner_a_id)
                with pytest.raises(DBAPIError) as foreign_key:
                    async with s.begin_nested():
                        await s.execute(
                            text(
                                "INSERT INTO verification_documents(application_id,owner_id,"
                                "doc_type,storage_key,content_type,size_bytes) VALUES "
                                "(:app,:owner,'other',:key,'application/pdf',12)"
                            ),
                            {
                                "app": r1.json()["id"],
                                "owner": owner_a_id,
                                "key": f"host-applications/{owner_b_id}/{uuid4()}.pdf",
                            },
                        )
                assert getattr(foreign_key.value.orig, "sqlstate", None) == "42501"
                with pytest.raises(DBAPIError) as incomplete:
                    async with s.begin_nested():
                        await s.execute(
                            text(
                                "UPDATE host_applications SET status='submitted', "
                                "submitted_at=now() WHERE id=:app"
                            ),
                            {"app": r1.json()["id"]},
                        )
                assert getattr(incomplete.value.orig, "sqlstate", None) == "42501"

            # Presign & confirm verification document (must fail before R2 upload!)
            presign = await c_a.post(
                "/api/v1/owner/documents/presign",
                json={
                    "doc_type": "property_proof",
                    "content_type": "application/pdf",
                    "size": 10240,
                },
                headers=hdr_a,
            )
            assert presign.status_code == 200
            pdata = presign.json()
            assert pdata["storage_key"].startswith(f"host-applications/{owner_a_id}/")
            assert pdata["expires_in"] == 300

            missing_confirm = await c_a.post(
                "/api/v1/owner/documents",
                json={
                    "storage_key": pdata["storage_key"],
                    "doc_type": "property_proof",
                    "upload_token": pdata["upload_token"],
                },
                headers=hdr_a,
            )
            assert missing_confirm.status_code == 400
            assert missing_confirm.json()["error"]["code"] == "DOCUMENT_NOT_UPLOADED"

            assert put(pdata, original_bytes) == 200
            confirm = await c_a.post(
                "/api/v1/owner/documents",
                json={
                    "storage_key": pdata["storage_key"],
                    "doc_type": "property_proof",
                    "upload_token": pdata["upload_token"],
                },
                headers=hdr_a,
            )
            assert confirm.status_code == 201
            assert confirm.json()["status"] == "uploaded"

            assert put(pdata, replacement) == 412

            # Owner B cannot confirm Owner A's upload token (403)
            cross_confirm = await c_b.post(
                "/api/v1/owner/documents",
                json={
                    "storage_key": pdata["storage_key"],
                    "doc_type": "property_proof",
                    "upload_token": pdata["upload_token"],
                },
                headers=hdr_b,
            )
            assert cross_confirm.status_code == 403
            assert cross_confirm.json()["error"]["code"] == "INVALID_UPLOAD_TOKEN"

            submit_payload = {**draft_payload, "action": "submit"}
            for table in ("audit_logs", "email_outbox"):
                reached: list[str] = []

                def fail_write(
                    conn: Connection,
                    cursor: Any,
                    statement: str,
                    parameters: Any,
                    context: Any,
                    executemany: bool,
                    target: str = table,
                    writes: list[str] = reached,
                ) -> tuple[str, Any]:
                    if statement.lower().startswith(f"insert into {target} "):
                        writes.append(target)
                        return "SELECT 1/0", ()
                    return statement, parameters

                event.listen(engine.sync_engine, "before_cursor_execute", fail_write, retval=True)
                try:
                    async with engine.connect() as pinned:
                        async with AsyncSession(pinned) as mutation:
                            with pytest.raises(DBAPIError) as failed:
                                async with mutation.begin():
                                    await set_session_identity(
                                        mutation, role="owner", user_id=owner_a_id
                                    )
                                    await host_application_service.upsert_own_application(
                                        mutation,
                                        owner_a,
                                        HostApplicationRequest.model_validate(submit_payload),
                                        settings,
                                        client_ip=None,
                                    )
                        assert not await pinned.scalar(
                            text("SELECT current_setting('app.role',true)")
                        )
                        assert not await pinned.scalar(
                            text("SELECT current_setting('app.user_id',true)")
                        )
                    assert getattr(failed.value.orig, "sqlstate", None) == "22012"
                    assert reached == [table]
                finally:
                    event.remove(engine.sync_engine, "before_cursor_execute", fail_write)
                async with system_transaction(factory) as s:
                    assert (
                        await s.scalar(
                            select(HostApplication.status).where(
                                HostApplication.owner_id == owner_a_id
                            )
                        )
                        == "draft"
                    )
                    assert (
                        await s.scalar(
                            select(func.count())
                            .select_from(EmailOutbox)
                            .where(EmailOutbox.recipient == owner_a_email)
                        )
                        == 0
                    )
                    assert (
                        await s.scalar(
                            select(func.count())
                            .select_from(AuditLog)
                            .where(
                                AuditLog.actor_id == owner_a_id,
                                AuditLog.action == "host_application.submitted",
                            )
                        )
                        == 0
                    )

            new_link = (
                await c_a.post(
                    "/api/v1/owner/documents/presign",
                    json={
                        "doc_type": "property_proof",
                        "size": 10240,
                        "content_type": "application/pdf",
                    },
                    headers=hdr_a,
                )
            ).json()
            second_key = new_link["storage_key"]
            assert put(new_link, original_bytes) == 200
            second_payload = {
                "doc_type": "property_proof",
                "storage_key": second_key,
                "upload_token": new_link["upload_token"],
            }
            verify_started, release_verify, waiting = (
                asyncio.Event(),
                asyncio.Event(),
                asyncio.Event(),
            )
            verify_calls = []
            lock_calls = []
            original_lock = host_application_repo.acquire_owner_application_lock

            async def gate_verification(*args: Any, **kwargs: Any) -> None:
                verify_calls.append(kwargs["storage_key"])
                verify_started.set()
                await asyncio.wait_for(release_verify.wait(), 8)
                await verify_local(*args, **kwargs)

            async def observe_lock(session: AsyncSession, owner_id: UUID) -> None:
                lock_calls.append(owner_id)
                if len(lock_calls) == 3:
                    waiting.set()
                await original_lock(session, owner_id)

            with monkeypatch.context() as patch:
                patch.setattr(host_application_service, "verify_r2_object", gate_verification)
                patch.setattr(host_application_repo, "acquire_owner_application_lock", observe_lock)
                async with asyncio.timeout(12), asyncio.TaskGroup() as group:
                    first = group.create_task(
                        c_a.post("/api/v1/owner/documents", json=second_payload, headers=hdr_a)
                    )
                    await verify_started.wait()
                    duplicate = group.create_task(
                        c_a.post("/api/v1/owner/documents", json=second_payload, headers=hdr_a)
                    )
                    submitting = group.create_task(
                        c_a.post("/api/v1/owner/application", json=submit_payload, headers=hdr_a)
                    )
                    await waiting.wait()
                    release_verify.set()
                assert first.result().status_code == 201
                assert duplicate.result().status_code == 409
                assert duplicate.result().json()["error"]["code"] in {
                    "DUPLICATE_DOCUMENT",
                    "APPLICATION_LOCKED",
                }
                assert verify_calls == [second_key]
                assert lock_calls == [owner_a_id] * 3
                submit = submitting.result()
            assert submit.status_code == 200
            app_id = submit.json()["id"]
            assert submit.json()["status"] == "submitted"
            assert len(submit.json()["documents"]) == 2

            assert put(pdata, replacement) == 412
            assert objects[httpx.URL(pdata["upload_url"]).path] == original_bytes

            # Locked once submitted
            locked = await c_a.post(
                "/api/v1/owner/application",
                json=draft_payload,
                headers=hdr_a,
            )
            assert locked.status_code == 409

            # Owner B sees null via API and 0 rows via direct RLS SQL
            assert (await c_b.get("/api/v1/owner/application")).json()["application"] is None
            async with factory() as s:
                async with s.begin():
                    await set_session_identity(s, role="owner", user_id=owner_b_id)
                    assert (
                        await s.scalar(
                            select(func.count())
                            .select_from(HostApplication)
                            .where(HostApplication.owner_id == owner_a_id)
                        )
                    ) == 0
                    assert (
                        await s.scalar(
                            select(func.count())
                            .select_from(VerificationDocument)
                            .where(VerificationDocument.owner_id == owner_a_id)
                        )
                    ) == 0

                    # Owner A cannot self-approve or insert docs into submitted app via SQL
                    await set_session_identity(s, role="owner", user_id=owner_a_id)
                    upd_res = await s.execute(
                        text(
                            "UPDATE host_applications SET status = 'approved' WHERE owner_id = :oid"
                        ),
                        {"oid": owner_a_id},
                    )
                    assert getattr(upd_res, "rowcount", None) == 0
                    with pytest.raises(DBAPIError) as denied:
                        async with s.begin_nested():
                            await s.execute(
                                text(
                                    "INSERT INTO verification_documents "
                                    "(application_id, owner_id, doc_type, storage_key, "
                                    "content_type, size_bytes, status) "
                                    "VALUES (:aid, :oid, 'other', :sk, 'application/pdf', "
                                    "100, 'uploaded')"
                                ),
                                {
                                    "aid": app_id,
                                    "oid": owner_a_id,
                                    "sk": f"host-applications/{owner_a_id}/{uuid4()}.pdf",
                                },
                            )

                    assert getattr(denied.value.orig, "sqlstate", None) == "42501"
                    with pytest.raises(DBAPIError) as denied_update:
                        async with s.begin_nested():
                            await s.execute(
                                text(
                                    "UPDATE verification_documents SET application_id=:app, "
                                    "size_bytes=1 WHERE owner_id=:owner"
                                ),
                                {"app": app_id, "owner": owner_a_id},
                            )
                    assert getattr(denied_update.value.orig, "sqlstate", None) == "42501"

            # Verify outbox + audit rows under appropriate RLS contexts and test approved state
            async with system_transaction(factory) as s:
                outbox_count = await s.scalar(
                    select(func.count())
                    .select_from(EmailOutbox)
                    .where(EmailOutbox.recipient == owner_a_email)
                )
                assert outbox_count == 1
                assert (
                    await s.scalar(
                        select(func.count())
                        .select_from(VerificationDocument)
                        .where(VerificationDocument.owner_id == owner_a_id)
                    )
                    == 2
                )

                await s.execute(
                    text("UPDATE host_applications SET status = 'approved' WHERE id = :aid"),
                    {"aid": app_id},
                )

            async with factory() as s:
                async with s.begin():
                    await set_session_identity(s, role="admin", user_id=owner_a_id)
                    audit_count = await s.scalar(
                        select(func.count())
                        .select_from(AuditLog)
                        .where(
                            AuditLog.actor_id == owner_a_id,
                            AuditLog.action == "host_application.submitted",
                        )
                    )
                    assert audit_count == 1

            async with factory() as s:
                async with s.begin():
                    await set_session_identity(s, role="owner", user_id=owner_a_id)
                    assert await is_owner_approved(s, owner_a_id) is True
            assert (await c_a.get("/api/v1/users/me/profile")).json()["account"][
                "owner_application_status"
            ] == "approved"

            # A reviewer can request corrections. Saving a correction retains that state.
            async with system_transaction(factory) as s:
                await s.execute(
                    text("UPDATE host_applications SET status='needs_info' WHERE id=:app"),
                    {"app": app_id},
                )
            async with engine.connect() as pinned:
                async with AsyncSession(pinned) as s, s.begin():
                    await set_session_identity(s, role="owner", user_id=owner_a_id)
                    saved = await host_application_service.upsert_own_application(
                        s,
                        owner_a,
                        HostApplicationRequest.model_validate(draft_payload),
                        settings,
                        client_ip=None,
                    )
                    assert saved.status == "needs_info"
                    assert await s.scalar(text("SELECT current_setting('app.role')")) == "owner"
                    assert await s.scalar(text("SELECT current_setting('app.user_id')")) == str(
                        owner_a_id
                    )
                assert not await pinned.scalar(text("SELECT current_setting('app.role',true)"))
            resubmitted = await c_a.post(
                "/api/v1/owner/application", json=submit_payload, headers=hdr_a
            )
            assert resubmitted.status_code == 200 and resubmitted.json()["status"] == "submitted"
    finally:
        await engine.dispose()
