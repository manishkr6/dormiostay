"""Real PostgreSQL integration, RLS, and concurrency tests for T-20 property images."""

from __future__ import annotations

import asyncio
import hashlib
import os
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import cloudinary
from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.errors import AppError
from app.core.security import hash_password
from app.db.models import (
    HostApplication,
    Property,
    PropertyCategory,
    PropertyImage,
    User,
    UserSession,
)
from app.db.repositories import report_repo
from app.db.session import create_engine, system_transaction, verified_transaction
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.host_application import AdminOwnerAccountStatusRequest
from app.schemas.property_image import (
    PropertyImageConfirmRequest,
    PropertyImageReorderRequest,
    PropertyImageUpdateRequest,
)
from app.services import host_application_service, notification_service, property_image_service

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
        csrf_secret_key="t20-pg-integration-csrf-secret-key-32chars",
        rate_limit_enabled=True,
        cloudinary_cloud_name="dormiostay-pg-test",
        cloudinary_api_key="pg-test-key",
        cloudinary_api_secret="pg-test-secret-never-leak-99999",
    )


async def _seed_user(
    factory: async_sessionmaker[AsyncSession], *, email: str, role: str, password: str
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
    factory: async_sessionmaker[AsyncSession], *, user_id: UUID, raw_token: str
) -> UserSession:
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    async with system_transaction(factory) as session:
        sess = UserSession(
            id=uuid4(),
            user_id=user_id,
            token_hash=token_hash,
            expires_at=datetime.now(UTC) + timedelta(hours=2),
            absolute_expires_at=datetime.now(UTC) + timedelta(days=7),
            last_activity_at=datetime.now(UTC),
        )
        session.add(sess)
        await session.flush()
        await session.refresh(sess)
        return sess


async def _seed_approved_app(
    factory: async_sessionmaker[AsyncSession], *, owner_id: UUID, admin_id: UUID
) -> None:
    async with system_transaction(factory) as session:
        session.add(
            HostApplication(
                id=uuid4(),
                owner_id=owner_id,
                status="approved",
                legal_name="T20 Owner",
                business_name="T20 PG",
                contact_phone="+919876543210",
                property_address="Tadong, Gangtok",
                submitted_at=datetime.now(UTC),
                reviewed_by=admin_id,
                reviewed_at=datetime.now(UTC),
            )
        )
        await session.flush()


async def test_t20_property_images_rls_concurrency_and_lifecycle() -> None:
    db_url, db_name = _postgres_env_or_skip()
    engine = create_engine(db_url)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            assert await conn.scalar(text("SELECT current_user")) == "dormiostay_app"
            assert await conn.scalar(
                text(
                    "SELECT NOT rolsuper AND NOT rolbypassrls "
                    "FROM pg_roles WHERE rolname=current_user"
                )
            )
            for privilege in ("INSERT", "UPDATE"):
                assert await conn.scalar(
                    text(
                        "SELECT has_any_column_privilege(current_user,'property_images',:privilege)"
                    ),
                    {"privilege": privilege},
                )
            assert not await conn.scalar(
                text("SELECT has_table_privilege(current_user,'property_images','DELETE')")
            )

        settings = _test_settings(db_url)
        app = create_app(settings)
        app.dependency_overrides[get_settings] = lambda: settings
        app.state.database_engine = engine
        app.state.session_factory = session_factory

        suffix = uuid4().hex[:8]
        admin = await _seed_user(
            session_factory,
            email=f"t20-admin-{suffix}@dormiostay.test",
            role="admin",
            password="PassWord123!",
        )
        owner_a = await _seed_user(
            session_factory,
            email=f"t20-ownera-{suffix}@dormiostay.test",
            role="owner",
            password="PassWord123!",
        )
        owner_b = await _seed_user(
            session_factory,
            email=f"t20-ownerb-{suffix}@dormiostay.test",
            role="owner",
            password="PassWord123!",
        )
        await _seed_approved_app(session_factory, owner_id=owner_a.id, admin_id=admin.id)
        await _seed_approved_app(session_factory, owner_id=owner_b.id, admin_id=admin.id)

        tok_a_web = f"t20-a-web-{uuid4().hex}-{uuid4().hex}"
        tok_b = f"t20-b-nat-{uuid4().hex}-{uuid4().hex}"
        await _seed_session(session_factory, user_id=owner_a.id, raw_token=tok_a_web)
        await _seed_session(session_factory, user_id=owner_b.id, raw_token=tok_b)

        async with verified_transaction(session_factory, role="admin", user_id=admin.id) as s:
            cat = PropertyCategory(id=uuid4(), name=f"T20 PG {suffix}", is_active=True)
            s.add(cat)
            await s.flush()

        async with verified_transaction(session_factory, role="owner", user_id=owner_a.id) as s:
            prop = Property(
                id=uuid4(),
                owner_id=owner_a.id,
                name=f"T20 Photo PG {suffix}",
                slug=f"t20-photo-pg-{suffix}",
                category_id=cat.id,
                status="draft",
                verification_status="unverified",
                view_count=0,
            )
            s.add(prop)
            await s.flush()

        tok_a_hash = hashlib.sha256(tok_a_web.encode()).hexdigest()
        csrf_a = generate_session_csrf_token(tok_a_hash, get_csrf_signing_key(settings))

        def _mock_cloudinary(request: httpx.Request) -> httpx.Response:
            if request.method == "GET" and "/resources/image/upload/" in request.url.path:
                pid = request.url.path.split("/resources/image/upload/", 1)[1]
                return httpx.Response(
                    200,
                    json={
                        "public_id": pid,
                        "resource_type": "image",
                        "type": "upload",
                        "format": "jpg",
                        "bytes": 450_000,
                        "width": 1200,
                        "height": 900,
                        "secure_url": f"https://res.cloudinary.com/dormiostay-pg-test/image/upload/v1/{pid}.jpg",
                    },
                )
            if request.method == "POST" and request.url.path.endswith("/image/destroy"):
                return httpx.Response(200, json={"result": "ok"})
            return httpx.Response(404)

        mock_http = httpx.AsyncClient(transport=httpx.MockTransport(_mock_cloudinary))
        try:
            # 1. Sign & confirm 2 images, verify auto-cover, cover switch, reorder, and delete
            auths = []
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="https://testserver"
            ) as client:
                client.cookies.set(settings.session_cookie_name, tok_a_web)
                for _ in range(2):
                    sign_res = await client.post(
                        f"/api/v1/owner/properties/{prop.id}/images/sign",
                        json={"content_type": "image/jpeg", "size_bytes": 450_000},
                        headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_a},
                    )
                    assert sign_res.status_code == 200
                    auths.append(sign_res.json())

            confirmed_ids: list[UUID] = []
            for idx, auth in enumerate(auths):
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_a.id
                ) as s:
                    saved = await property_image_service.confirm_property_image(
                        s,
                        owner_a,
                        prop.id,
                        PropertyImageConfirmRequest(
                            upload_token=auth["upload_token"],
                            alt_text=f"Front facade view {idx + 1}",
                        ),
                        settings,
                        http_client=mock_http,
                    )
                    confirmed_ids.append(saved.id)
                    assert saved.is_cover is (idx == 0)

            # Race two confirmations of the same new asset. Both callers receive one row.
            duplicate_barrier = asyncio.Barrier(2)
            duplicate_reads = 0

            async def duplicate_lookup(request: httpx.Request) -> httpx.Response:
                nonlocal duplicate_reads
                duplicate_reads += 1
                await duplicate_barrier.wait()
                return _mock_cloudinary(request)

            duplicate_auth = cloudinary.create_upload_authorization(
                property_id=prop.id, owner_id=owner_a.id, settings=settings
            )

            async def attach_duplicate() -> UUID:
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_a.id
                ) as tx:
                    image = await property_image_service.confirm_property_image(
                        tx,
                        owner_a,
                        prop.id,
                        PropertyImageConfirmRequest(
                            upload_token=duplicate_auth.upload_token,
                            alt_text="Concurrent duplicate",
                        ),
                        settings,
                        http_client=duplicate_client,
                    )
                    return image.id

            async with (
                asyncio.timeout(8),
                httpx.AsyncClient(
                    transport=httpx.MockTransport(duplicate_lookup)
                ) as duplicate_client,
                asyncio.TaskGroup() as group,
            ):
                first_duplicate = group.create_task(attach_duplicate())
                second_duplicate = group.create_task(attach_duplicate())
            assert duplicate_reads == 2 and first_duplicate.result() == second_duplicate.result()
            async with verified_transaction(
                session_factory, role="owner", user_id=owner_a.id
            ) as tx:
                assert (
                    await tx.scalar(
                        text(
                            "SELECT count(*) FROM property_images WHERE cloudinary_public_id=:pid"
                        ),
                        {"pid": duplicate_auth.expected_public_id},
                    )
                    == 1
                )
                await property_image_service.delete_property_image(
                    tx, owner_a, prop.id, first_duplicate.result(), settings, http_client=mock_http
                )

            # Reorder & switch cover via HTTP API
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="https://testserver"
            ) as client:
                client.cookies.set(settings.session_cookie_name, tok_a_web)
                reordered = await client.put(
                    f"/api/v1/owner/properties/{prop.id}/images/order",
                    json={"image_ids": [str(confirmed_ids[1]), str(confirmed_ids[0])]},
                    headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_a},
                )
                assert reordered.status_code == 200
                assert [item["id"] for item in reordered.json()] == [
                    str(confirmed_ids[1]),
                    str(confirmed_ids[0]),
                ]

                cover_patch = await client.patch(
                    f"/api/v1/owner/properties/{prop.id}/images/{confirmed_ids[1]}",
                    json={"is_cover": True, "alt_text": "Updated cover facade"},
                    headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_a},
                )
                assert cover_patch.status_code == 200
                assert cover_patch.json()["is_cover"] is True

                client.cookies.clear()
                # Cross-owner isolation
                assert (
                    await client.post(
                        f"/api/v1/owner/properties/{prop.id}/images/sign",
                        json={"content_type": "image/jpeg", "size_bytes": 100_000},
                        headers={"Authorization": f"Bearer {tok_b}"},
                    )
                ).status_code == 404

            # Two cover writers serialize on the shared Owner lock. Observe the actual wait.
            async def wait_on_transaction(tx: AsyncSession, pid: int) -> None:
                while not await tx.scalar(
                    text("SELECT pg_backend_pid() = ANY(pg_blocking_pids(:pid))"), {"pid": pid}
                ):
                    await asyncio.sleep(0.01)

            cover_pid: asyncio.Future[int] = asyncio.get_running_loop().create_future()

            async def second_cover() -> None:
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_a.id
                ) as tx:
                    cover_pid.set_result(await tx.scalar(text("SELECT pg_backend_pid()")))
                    await property_image_service.update_property_image(
                        tx,
                        owner_a,
                        prop.id,
                        confirmed_ids[1],
                        PropertyImageUpdateRequest(is_cover=True),
                    )

            async with asyncio.timeout(8), asyncio.TaskGroup() as tasks:
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_a.id
                ) as s:
                    await property_image_service.update_property_image(
                        s,
                        owner_a,
                        prop.id,
                        confirmed_ids[0],
                        PropertyImageUpdateRequest(is_cover=True),
                    )
                    tasks.create_task(second_cover())
                    await wait_on_transaction(s, await cover_pid)

            destroyed: list[str] = []

            def destroy_response(req: httpx.Request) -> httpx.Response:
                from urllib.parse import parse_qs

                target = parse_qs(req.content.decode())["public_id"][0]
                assert target == f"{auths[1]['folder']}/{auths[1]['public_id']}"
                destroyed.append(target)
                return httpx.Response(
                    200, json={"result": "ok" if len(destroyed) == 1 else "not found"}
                )

            async with httpx.AsyncClient(
                transport=httpx.MockTransport(destroy_response)
            ) as destroy_client:

                def fail_commit(*_: object) -> None:
                    raise RuntimeError("simulated commit failure")

                with pytest.raises(RuntimeError, match="simulated commit failure"):
                    async with verified_transaction(
                        session_factory, role="owner", user_id=owner_a.id
                    ) as s:
                        await property_image_service.delete_property_image(
                            s,
                            owner_a,
                            prop.id,
                            confirmed_ids[1],
                            settings,
                            http_client=destroy_client,
                        )
                        event.listen(s.sync_session, "before_commit", fail_commit, once=True)
                async with verified_transaction(
                    session_factory, role="owner", user_id=owner_a.id
                ) as s:
                    assert (
                        await s.scalars(
                            text(
                                "SELECT id FROM property_images "
                                "WHERE property_id=:pid AND is_active AND is_cover"
                            ),
                            {"pid": prop.id},
                        )
                    ).all() == [confirmed_ids[1]]

                reorder_pid: asyncio.Future[int] = asyncio.get_running_loop().create_future()

                async def stale_reorder() -> None:
                    async with verified_transaction(
                        session_factory, role="owner", user_id=owner_a.id
                    ) as tx:
                        reorder_pid.set_result(await tx.scalar(text("SELECT pg_backend_pid()")))
                        with pytest.raises(AppError) as invalid_order:
                            await property_image_service.reorder_property_images(
                                tx,
                                owner_a,
                                prop.id,
                                PropertyImageReorderRequest(image_ids=confirmed_ids),
                            )
                        assert invalid_order.value.code == "INVALID_IMAGE_ORDER"

                async with asyncio.timeout(8), asyncio.TaskGroup() as tasks:
                    async with verified_transaction(
                        session_factory, role="owner", user_id=owner_a.id
                    ) as s:
                        remaining = await property_image_service.delete_property_image(
                            s,
                            owner_a,
                            prop.id,
                            confirmed_ids[1],
                            settings,
                            http_client=destroy_client,
                        )
                        assert (
                            len(remaining) == 1
                            and remaining[0].id == confirmed_ids[0]
                            and remaining[0].is_cover
                        )
                        tasks.create_task(stale_reorder())
                        await wait_on_transaction(s, await reorder_pid)
                assert len(destroyed) == 2 and destroyed[0] == destroyed[1]

            # The UUID-scoped tombstone also covers a provider-side recreation.
            async with verified_transaction(session_factory, role="owner", user_id=owner_a.id) as s:
                with pytest.raises(AppError) as removed:
                    await property_image_service.confirm_property_image(
                        s,
                        owner_a,
                        prop.id,
                        PropertyImageConfirmRequest(
                            upload_token=auths[1]["upload_token"], alt_text="Removed facade"
                        ),
                        settings,
                        http_client=mock_http,
                    )
                assert removed.value.code == "IMAGE_REMOVED"

            # 2. Seed to 11 active images and race 2 concurrent confirmations at 12-image boundary
            async with verified_transaction(session_factory, role="owner", user_id=owner_a.id) as s:
                for i in range(1, 11):
                    s.add(
                        PropertyImage(
                            property_id=prop.id,
                            cloudinary_public_id=f"dormiostay/properties/{prop.id}/seed-{i}",
                            url=f"https://res.cloudinary.com/dormiostay-pg-test/image/upload/v1/seed-{i}.jpg",
                            alt_text=f"Seed photo {i}",
                            sort_order=i + 5,
                            is_cover=False,
                            is_active=True,
                        )
                    )
                await s.flush()

            race_auths = [
                cloudinary.create_upload_authorization(
                    property_id=prop.id, owner_id=owner_a.id, settings=settings
                )
                for _ in range(2)
            ]

            rendezvous = asyncio.Barrier(2)
            provider_reads = 0

            async def concurrent_lookup(request: httpx.Request) -> httpx.Response:
                nonlocal provider_reads
                provider_reads += 1
                await rendezvous.wait()
                return _mock_cloudinary(request)

            async def _race_confirm(token: str) -> str:
                try:
                    async with verified_transaction(
                        session_factory, role="owner", user_id=owner_a.id
                    ) as s:
                        await property_image_service.confirm_property_image(
                            s,
                            owner_a,
                            prop.id,
                            PropertyImageConfirmRequest(
                                upload_token=token, alt_text="Concurrent boundary photo"
                            ),
                            settings,
                            http_client=race_http,
                        )
                    return "ok"
                except AppError as exc:
                    return exc.code

            async with (
                asyncio.timeout(12),
                httpx.AsyncClient(transport=httpx.MockTransport(concurrent_lookup)) as race_http,
            ):
                results = await asyncio.gather(
                    _race_confirm(race_auths[0].upload_token),
                    _race_confirm(race_auths[1].upload_token),
                )
            assert sorted(results) == ["PROPERTY_IMAGE_LIMIT_REACHED", "ok"]

            assert provider_reads == 2
            async with verified_transaction(session_factory, role="owner", user_id=owner_a.id) as s:
                counts = (
                    await s.execute(
                        text(
                            "SELECT count(*) FILTER (WHERE is_active), "
                            "count(*) FILTER (WHERE is_active AND is_cover), "
                            "count(*) FILTER (WHERE NOT is_active) "
                            "FROM property_images WHERE property_id=:pid"
                        ),
                        {"pid": prop.id},
                    )
                ).one()
                assert tuple(counts) == (12, 1, 2)

            # 3. Missing RLS context & DELETE privilege denial
            async with session_factory() as bare:
                async with bare.begin():
                    assert await bare.scalar(text("SELECT count(*) FROM property_images")) == 0
                    with pytest.raises(DBAPIError):
                        await bare.execute(
                            text("DELETE FROM property_images WHERE property_id = :pid"),
                            {"pid": prop.id},
                        )

            # Commit moderation or suspension from an independent transaction during lookup.
            pending_auth = cloudinary.create_upload_authorization(
                property_id=prop.id, owner_id=owner_a.id, settings=settings
            )
            for change, expected in (
                ("moderate", "PROPERTY_UNDER_REVIEW"),
                ("suspend", "OWNER_NOT_APPROVED"),
            ):
                lookups = 0

                async def change_during_lookup(
                    request: httpx.Request, operation: str = change
                ) -> httpx.Response:
                    nonlocal lookups
                    lookups += 1
                    async with verified_transaction(
                        session_factory, role="admin", user_id=admin.id
                    ) as admin_tx:
                        if operation == "moderate":
                            await admin_tx.execute(
                                text("UPDATE properties SET status='pending_review' WHERE id=:pid"),
                                {"pid": prop.id},
                            )
                        else:
                            await host_application_service.update_owner_account_status(
                                admin_tx,
                                admin_user=admin,
                                owner_id=owner_a.id,
                                payload=AdminOwnerAccountStatusRequest(
                                    action="suspend", reason="Audit hold"
                                ),
                            )
                    return _mock_cloudinary(request)

                async with (
                    asyncio.timeout(8),
                    httpx.AsyncClient(
                        transport=httpx.MockTransport(change_during_lookup)
                    ) as race_client,
                ):
                    async with verified_transaction(
                        session_factory, role="owner", user_id=owner_a.id
                    ) as s:
                        with pytest.raises(AppError) as denied:
                            await property_image_service.confirm_property_image(
                                s,
                                owner_a,
                                prop.id,
                                PropertyImageConfirmRequest(
                                    upload_token=pending_auth.upload_token,
                                    alt_text="Moderated photo",
                                ),
                                settings,
                                http_client=race_client,
                            )
                        assert denied.value.code == expected
                assert lookups == 1
                async with verified_transaction(
                    session_factory, role="admin", user_id=admin.id
                ) as check:
                    assert (
                        await check.scalar(
                            text(
                                "SELECT count(*) FROM property_images "
                                "WHERE cloudinary_public_id=:pid"
                            ),
                            {"pid": pending_auth.expected_public_id},
                        )
                        == 0
                    )
                    if change == "moderate":
                        await check.execute(
                            text("UPDATE properties SET status='draft' WHERE id=:pid"),
                            {"pid": prop.id},
                        )
            async with verified_transaction(session_factory, role="owner", user_id=owner_a.id) as s:
                with pytest.raises(AppError) as susp_exc:
                    await property_image_service.reorder_property_images(
                        s,
                        owner_a,
                        prop.id,
                        PropertyImageReorderRequest(image_ids=[confirmed_ids[0]]),
                    )
                assert susp_exc.value.code == "OWNER_NOT_APPROVED"
        finally:
            await mock_http.aclose()
    finally:
        await engine.dispose()
