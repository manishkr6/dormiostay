"""Unit tests for T-31 in-app notifications, event emails, and Admin status-only email view."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.errors import AppError
from app.db.repositories import host_application_repo, notification_repo
from app.db.session import get_session, get_session_factory
from app.main import create_app
from app.schemas.notification import AdminEmailStatusItem, validate_relative_link
from app.services import email_service, notification_service


def _settings(*, auth_enabled: bool = True) -> Settings:
    return Settings.model_validate(
        {
            "app_env": "development",
            "database_url": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
            "frontend_origin": "http://localhost:5173",
            "auth_endpoints_enabled": auth_enabled,
            "csrf_secret_key": "k9vP2mX7qL4nR8wZ1cB5tY3hJ6fN0dG8",
        }
    )


def test_validate_relative_link_allows_safe_paths_and_rejects_unsafe_urls() -> None:
    assert validate_relative_link(None) is None
    assert validate_relative_link("   ") is None
    assert validate_relative_link("/owner/visits") == "/owner/visits"
    assert validate_relative_link("/tenant/visits?tab=upcoming") == "/tenant/visits?tab=upcoming"
    assert validate_relative_link("/") == "/"

    for bad in (
        "//evil.example/path",
        "https://evil.example/path",
        "http://localhost:5173/owner/visits",
        "javascript:alert(1)",
        "/owner\\visits",
        "/owner visits",
        "/owner\nvisits",
        "owner/visits",
    ):
        with pytest.raises(ValueError):
            validate_relative_link(bad)


def test_visit_email_templates_pr55_tenant_visibility_guard() -> None:
    dt = datetime(2026, 12, 25, 9, 30, tzinfo=UTC)  # 3:00 PM IST
    secret_name = "Secret Hidden PG Gangtok"

    for event in ("visit_accepted", "visit_rejected", "visit_rescheduled", "visit_cancelled"):
        subj_hidden, html_hidden, text_hidden = email_service.build_visit_notification_email(
            recipient_name="Asha",
            recipient_role="tenant",
            event=event,
            property_name=secret_name,
            is_tenant_visible=False,
            scheduled_datetime=dt,
            note="Please check details",
        )
        assert secret_name not in subj_hidden
        assert secret_name not in html_hidden
        assert secret_name not in text_hidden
        assert "a property you requested to visit" in text_hidden
        assert "03:00 PM IST" in text_hidden

        subj_vis, html_vis, text_vis = email_service.build_visit_notification_email(
            recipient_name="Asha",
            recipient_role="tenant",
            event=event,
            property_name=secret_name,
            is_tenant_visible=True,
            scheduled_datetime=dt,
        )
        assert secret_name in subj_vis
        assert secret_name in html_vis
        assert secret_name in text_vis

    subj_req, html_req, text_req = email_service.build_visit_notification_email(
        recipient_name="Rohan",
        recipient_role="owner",
        event="visit_requested",
        property_name=secret_name,
        is_tenant_visible=False,
        scheduled_datetime=dt,
    )
    assert secret_name in subj_req
    assert secret_name in html_req
    assert secret_name in text_req


def test_mark_notification_read_idempotent_and_uniform_404() -> None:
    async def _run() -> None:
        session = AsyncMock()
        notif_id = uuid4()

        with patch.object(
            notification_repo, "get_notification_read_state", AsyncMock(return_value=(False, False))
        ):
            with pytest.raises(AppError) as exc_info:
                await notification_service.mark_notification_read(session, notif_id)
            assert exc_info.value.status_code == 404
            assert exc_info.value.code == "NOTIFICATION_NOT_FOUND"

        mark_mock = AsyncMock()
        with (
            patch.object(
                notification_repo,
                "get_notification_read_state",
                AsyncMock(return_value=(True, True)),
            ),
            patch.object(notification_repo, "mark_notification_read", mark_mock),
        ):
            await notification_service.mark_notification_read(session, notif_id)
            mark_mock.assert_not_awaited()

        with (
            patch.object(
                notification_repo,
                "get_notification_read_state",
                AsyncMock(return_value=(True, False)),
            ),
            patch.object(notification_repo, "mark_notification_read", mark_mock),
        ):
            await notification_service.mark_notification_read(session, notif_id)
            mark_mock.assert_awaited_once_with(session, notif_id)

    asyncio.run(_run())


def test_extra_visit_events_are_in_app_only_and_dedupe_key_is_deterministic() -> None:
    async def _run() -> None:
        session = AsyncMock()
        visit_id = uuid4()
        prop_id = uuid4()
        tenant_id = uuid4()
        owner_id = uuid4()
        updated_at = datetime(2026, 12, 22, 10, 0, tzinfo=UTC)
        sched = datetime(2026, 12, 25, 10, 0, tzinfo=UTC)

        ctx = {
            "owner_id": owner_id,
            "property_name": "Kanchenjunga Nest",
            "owner_email": "owner@example.com",
            "owner_name": "Rohan",
            "tenant_email": "tenant@example.com",
            "tenant_name": "Asha",
            "is_tenant_visible": True,
            "visit_id": visit_id,
        }
        queue_mock = AsyncMock()
        insert_mock = AsyncMock(return_value=uuid4())

        with (
            patch.object(
                notification_service,
                "_fetch_visit_notification_context",
                AsyncMock(return_value=ctx),
            ),
            patch.object(host_application_repo, "queue_email_as_system", queue_mock),
            patch.object(notification_repo, "insert_notification_as_system", insert_mock),
        ):
            for action, expected_recipient in (
                ("confirm_new_time", owner_id),
                ("tenant_confirm_completed", owner_id),
                ("mark_no_show", tenant_id),
            ):
                actor_role = "owner" if action == "mark_no_show" else "tenant"
                actor_id = owner_id if actor_role == "owner" else tenant_id
                await notification_service.notify_visit_transition(
                    session,
                    actor_id=actor_id,
                    actor_role=actor_role,  # type: ignore[arg-type]
                    event_action=action,
                    visit_id=visit_id,
                    property_id=prop_id,
                    tenant_id=tenant_id,
                    scheduled_datetime=sched,
                    updated_at=updated_at,
                )
                assert insert_mock.call_args.kwargs["user_id"] == expected_recipient
                assert (
                    insert_mock.call_args.kwargs["dedupe_key"]
                    == f"visit:{visit_id}:{action}:{updated_at.isoformat()}"
                )
                assert insert_mock.call_args.kwargs["email_outbox_id"] is None

        queue_mock.assert_not_awaited()

    asyncio.run(_run())


def test_failed_email_never_blocks_notification_creation() -> None:
    async def _run() -> None:
        session = AsyncMock()
        actor_id = uuid4()
        ctx = {
            "owner_id": uuid4(),
            "property_name": "Alpine Stay",
            "owner_email": "owner@example.com",
            "owner_name": "Rohan",
            "tenant_email": "tenant@example.com",
            "tenant_name": "Asha",
            "is_tenant_visible": True,
            "visit_id": uuid4(),
        }
        insert_mock = AsyncMock(return_value=uuid4())

        with (
            patch.object(
                notification_service,
                "_fetch_visit_notification_context",
                AsyncMock(return_value=ctx),
            ),
            patch.object(
                email_service,
                "queue_email",
                side_effect=RuntimeError("outbox failure"),
            ),
            patch("app.db.repositories.host_application_repo.set_session_identity", AsyncMock()),
            patch.object(notification_service, "set_session_identity", AsyncMock()) as restore_id,
            patch.object(notification_repo, "insert_notification_as_system", insert_mock),
        ):
            await notification_service.notify_visit_requested(
                session,
                tenant_id=actor_id,
                visit_id=uuid4(),
                property_id=uuid4(),
                scheduled_datetime=datetime(2026, 12, 25, 10, 0, tzinfo=UTC),
            )
            session.begin_nested.assert_called_once()
            session.rollback.assert_not_called()
            restore_id.assert_awaited_once_with(session, role="tenant", user_id=actor_id)
            insert_mock.assert_awaited_once()
            assert insert_mock.call_args.kwargs["email_outbox_id"] is None

    asyncio.run(_run())


def test_admin_email_status_projection_omits_sensitive_fields() -> None:
    async def _run() -> None:
        now = datetime.now(UTC)
        row_id = uuid4()
        with patch.object(
            notification_repo,
            "list_admin_email_outbox_summary",
            AsyncMock(
                return_value=(
                    [{"id": row_id, "status": "delivered", "created_at": now, "tags": ["visit"]}],
                    1,
                )
            ),
        ):
            res = await notification_service.list_admin_email_status(AsyncMock())
        assert res.total == 1
        assert len(res.items) == 1
        item = res.items[0]
        assert isinstance(item, AdminEmailStatusItem)
        assert set(item.model_dump().keys()) == {"id", "status", "created_at", "event_category"}
        assert item.event_category == "visit"

    asyncio.run(_run())


def test_t31_routes_absent_when_auth_disabled() -> None:
    app = create_app(_settings(auth_enabled=False))
    openapi_paths = set(app.openapi()["paths"].keys())
    assert "/api/v1/notifications" not in openapi_paths
    assert "/api/v1/notifications/unread-count" not in openapi_paths
    assert "/api/v1/notifications/read-all" not in openapi_paths
    assert "/api/v1/admin/email-status" not in openapi_paths
    with TestClient(app) as client:
        assert client.get("/api/v1/notifications").status_code == 404
        assert client.get("/api/v1/notifications/unread-count").status_code == 404
        assert client.post("/api/v1/notifications/read-all").status_code == 404
        assert client.get("/api/v1/admin/email-status").status_code == 404


def test_t31_route_role_boundaries() -> None:
    app = create_app(_settings(auth_enabled=True))

    async def _fake_session() -> object:
        yield AsyncMock()

    app.dependency_overrides[get_session] = _fake_session
    app.dependency_overrides[get_session_factory] = lambda: lambda: AsyncMock()

    tenant_user = SimpleNamespace(
        id=uuid4(), role="tenant", status="active", email_verified_at=datetime.now(UTC)
    )
    admin_user = SimpleNamespace(
        id=uuid4(), role="admin", status="active", email_verified_at=datetime.now(UTC)
    )
    active_session = SimpleNamespace(
        id=uuid4(), user_id=tenant_user.id, mfa_verified_at=datetime.now(UTC)
    )

    from app.api.deps import get_current_session_and_user

    app.dependency_overrides[get_current_session_and_user] = lambda: (active_session, admin_user)
    with TestClient(app) as client:
        res = client.get(
            "/api/v1/notifications",
            headers={"Authorization": "Bearer fake-token"},
        )
        assert res.status_code == 403

    app.dependency_overrides[get_current_session_and_user] = lambda: (active_session, tenant_user)
    with (
        TestClient(app) as client,
        patch.object(
            notification_repo,
            "list_notifications_for_caller",
            AsyncMock(return_value=([], 0, 0)),
        ),
    ):
        res_ok = client.get(
            "/api/v1/notifications",
            headers={"Authorization": "Bearer fake-token"},
        )
        assert res_ok.status_code == 200
        assert res_ok.json() == {"items": [], "total": 0, "unread_count": 0}

        res_admin_denied = client.get(
            "/api/v1/admin/email-status",
            headers={"Authorization": "Bearer fake-token"},
        )
        assert res_admin_denied.status_code == 403
