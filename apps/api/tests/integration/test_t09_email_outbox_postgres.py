"""Mandatory real PostgreSQL integration tests for T-09 email outbox and worker."""

from __future__ import annotations

import asyncio
import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.db.models.email_outbox import EmailOutbox
from app.db.session import create_engine, verify_runtime_role
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.services.email_service import queue_email
from app.services.email_worker import process_outbox_batch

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


def _t09_settings(db_url: str, webhook_secret: str = "pg-t09-webhook-secret") -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=False,
        brevo_api_key="xkeysib-pg-test",
        email_from_address="noreply@dormiostay.com",
        email_dev_mode=False,
        brevo_webhook_secret=webhook_secret,
    )


async def _setup_pg(
    db_url: str, db_name: str
) -> tuple[AsyncEngine, async_sessionmaker[AsyncSession]]:
    engine = create_engine(db_url)
    async with engine.connect() as conn:
        await verify_test_connection(conn, db_name)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        assert await session.scalar(text("SELECT current_user")) == "dormiostay_app"
        await verify_runtime_role(session)
    return engine, factory


async def test_pg_t09_01_schema_and_least_privilege_grants() -> None:
    """Verify 0002_email_outbox schema, constraints, indexes, and dormiostay_app grants."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    try:
        async with factory() as s:
            cols = (
                (
                    await s.execute(
                        text(
                            "SELECT column_name FROM information_schema.columns "
                            "WHERE table_name = 'email_outbox'"
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert {
                "id",
                "recipient",
                "subject",
                "html_content",
                "text_content",
                "tags",
                "status",
                "attempts",
                "max_attempts",
                "last_error",
                "send_after",
                "sent_at",
                "delivered_at",
                "failed_at",
                "provider_message_id",
                "metadata",
                "created_at",
                "updated_at",
            } <= set(cols)

            indexes = (
                (
                    await s.execute(
                        text("SELECT indexname FROM pg_indexes WHERE tablename = 'email_outbox'")
                    )
                )
                .scalars()
                .all()
            )
            assert "ix_email_outbox_status_send_after" in indexes
            assert "ix_email_outbox_provider_message_id" in indexes

            can_select = await s.scalar(
                text("SELECT has_table_privilege('dormiostay_app', 'email_outbox', 'SELECT')")
            )
            can_insert = await s.scalar(
                text("SELECT has_table_privilege('dormiostay_app', 'email_outbox', 'INSERT')")
            )
            can_update = await s.scalar(
                text("SELECT has_table_privilege('dormiostay_app', 'email_outbox', 'UPDATE')")
            )
            can_delete = await s.scalar(
                text("SELECT has_table_privilege('dormiostay_app', 'email_outbox', 'DELETE')")
            )
            assert can_select is True
            assert can_insert is True
            # Only the delivery-state columns written by the worker and the provider webhook.
            assert can_update is False
            updatable = await s.scalars(
                text(
                    "SELECT attname::text FROM pg_attribute "
                    "WHERE attrelid = 'public.email_outbox'::regclass AND attnum > 0 "
                    "AND has_column_privilege('dormiostay_app', attrelid, attnum, 'UPDATE')"
                )
            )
            assert set(updatable) == {
                "status",
                "attempts",
                "last_error",
                "send_after",
                "sent_at",
                "delivered_at",
                "failed_at",
                "provider_message_id",
                "updated_at",
            }
            assert can_delete is False
    finally:
        await engine.dispose()


async def test_pg_t09_02_transactional_enqueue_and_rollback() -> None:
    """Queued email rolls back atomically on failure and persists on commit."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    rolled_back_email = f"rb-{uuid4().hex}@example.com"
    committed_email = f"ok-{uuid4().hex}@example.com"
    try:
        async with factory() as s:
            queue_email(
                session=s,
                recipient=rolled_back_email,
                subject="Rollback",
                html_content="<p>rb</p>",
                text_content="rb",
            )
            await s.flush()
            assert (
                await s.scalar(
                    text("SELECT count(*) FROM email_outbox WHERE recipient = :r"),
                    {"r": rolled_back_email},
                )
                == 1
            )
            await s.rollback()

        async with factory() as obs:
            rb_row = (
                await obs.execute(
                    text("SELECT id FROM email_outbox WHERE recipient = :r"),
                    {"r": rolled_back_email},
                )
            ).first()
            assert rb_row is None

        async with factory() as s:
            item = queue_email(
                session=s,
                recipient=f"  {committed_email.upper()} ",
                subject="Committed",
                send_after=datetime.now(UTC) + timedelta(days=30),
                html_content="<p>ok</p>",
                text_content="ok",
            )
            await s.commit()
            item_id = item.id

        async with factory() as obs:
            ok_row = (
                await obs.execute(
                    text("SELECT recipient, status, attempts FROM email_outbox WHERE id = :id"),
                    {"id": item_id},
                )
            ).one()
            assert ok_row[0] == committed_email
            assert ok_row[1] == "queued"
            assert ok_row[2] == 0
    finally:
        await engine.dispose()


async def test_pg_t09_03_concurrent_skip_locked_dispatch_and_webhook_update() -> None:
    """Concurrent PostgreSQL workers claim row once via SKIP LOCKED; webhook delivers safely."""
    db_url, db_name = _postgres_env_or_skip()
    engine, factory = await _setup_pg(db_url, db_name)
    settings = _t09_settings(db_url)
    msg_id = f"<pg-t09-{uuid4().hex}@brevo.com>"
    call_count = {"count": 0}

    entered = asyncio.Event()
    release = asyncio.Event()

    async def handler(request: httpx.Request) -> httpx.Response:
        call_count["count"] += 1
        entered.set()
        await asyncio.wait_for(release.wait(), timeout=10)
        return httpx.Response(201, json={"messageId": msg_id})

    transport = httpx.MockTransport(handler)
    try:
        async with factory() as s:
            item = EmailOutbox(
                id=uuid4(),
                recipient=f"conc-{uuid4().hex}@example.com",
                subject="Concurrent",
                html_content="<p>conc</p>",
                text_content="conc",
                status="queued",
                attempts=0,
                max_attempts=5,
                send_after=datetime.now(UTC),
            )
            s.add(item)
            await s.commit()
            target_id = item.id

        async with httpx.AsyncClient(transport=transport, timeout=5.0) as client:
            first = asyncio.create_task(
                process_outbox_batch(factory, settings, batch_size=1, client=client)
            )
            try:
                await asyncio.wait_for(entered.wait(), timeout=5)
                w2 = await asyncio.wait_for(
                    process_outbox_batch(factory, settings, batch_size=1, client=client), timeout=5
                )
                assert w2["processed"] == 0
            finally:
                release.set()
                w1 = await asyncio.wait_for(first, timeout=5)

        assert w1["accepted"] + w2["accepted"] == 1
        assert call_count["count"] == 1

        async with factory() as obs:
            row = (
                await obs.execute(
                    text(
                        "SELECT status, attempts, provider_message_id "
                        "FROM email_outbox WHERE id = :id"
                    ),
                    {"id": target_id},
                )
            ).one()
            assert row[0] == "accepted_by_provider"
            assert row[1] == 1
            assert row[2] == msg_id

        app = create_app(settings)
        app.dependency_overrides[get_settings] = lambda: settings
        app.state.database_engine = engine

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as web_client:
            r_del = await web_client.post(
                "/api/v1/webhooks/brevo",
                headers={"X-Brevo-Webhook-Secret": "pg-t09-webhook-secret"},
                json={"event": "delivered", "message-id": msg_id},
            )
            assert r_del.status_code == 200
            assert r_del.json()["processed"] == 1

            r_stale = await web_client.post(
                "/api/v1/webhooks/brevo",
                headers={"X-Brevo-Webhook-Secret": "pg-t09-webhook-secret"},
                json={"event": "soft_bounce", "message-id": msg_id},
            )
            assert r_stale.status_code == 200
            assert r_stale.json()["processed"] == 0

        async with factory() as obs:
            final_row = (
                await obs.execute(
                    text("SELECT status, delivered_at FROM email_outbox WHERE id = :id"),
                    {"id": target_id},
                )
            ).one()
            assert final_row[0] == "delivered"
            assert final_row[1] is not None
    finally:
        await engine.dispose()
