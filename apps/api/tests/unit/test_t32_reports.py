"""Unit tests for T-32 reports, moderation decisions and audit IP persistence (D8)."""

from __future__ import annotations

import importlib
import os
import re
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy.exc import DBAPIError, IntegrityError

from app.api.deps import get_current_session_and_user
from app.core import rate_limit
from app.core.config import Settings
from app.core.errors import AppError
from app.core.permissions import require_admin
from app.core.rate_limit import (
    RULE_REPORTS,
    RULE_VISIT_REQUESTS,
    InMemoryRateLimiter,
    RateLimitRule,
    evaluate_rate_limit,
    get_audit_client_ip,
)
from app.db.models import Report
from app.db.repositories import host_application_repo, notification_repo, report_repo
from app.db.session import get_session, get_session_factory
from app.main import create_app
from app.schemas.property import AdminPropertyModerationRequest
from app.schemas.report import (
    REASONS_BY_TARGET,
    AdminReportDecisionRequest,
    AdminUserStatusRequest,
    ReportCreateRequest,
    ReportResponse,
)
from app.services import (
    email_service,
    host_application_service,
    master_data_service,
    notification_service,
    property_service,
    report_service,
)

_API_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _API_ROOT.parents[1]
_DETAILS = "The photos do not match the rooms."
_ROUTES = (
    ("POST", "/api/v1/reports"),
    ("GET", "/api/v1/reports"),
    ("GET", "/api/v1/admin/reports"),
    ("GET", "/api/v1/admin/reports/{report_id}"),
    ("PATCH", "/api/v1/admin/reports/{report_id}"),
    ("PATCH", "/api/v1/admin/users/{user_id}/status"),
)


def _settings(*, auth_enabled: bool = True, **extra: Any) -> Settings:
    return Settings.model_validate(
        {
            "app_env": "development",
            "database_url": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
            "frontend_origin": "http://localhost:5173",
            "auth_endpoints_enabled": auth_enabled,
            "csrf_secret_key": "k9vP2mX7qL4nR8wZ1cB5tY3hJ6fN0dG8",
            **extra,
        }
    )


def _user(role: str, **changes: Any) -> Any:
    return SimpleNamespace(
        id=uuid4(),
        role=role,
        status="active",
        email=f"{role}@example.com",
        email_verified_at=None,
        **changes,
    )


def _listing(**changes: Any) -> dict[str, Any]:
    return {
        "target_type": "listing",
        "property_id": str(uuid4()),
        "reason": "unsafe",
        "details": _DETAILS,
        **changes,
    }


def _about_user(**changes: Any) -> dict[str, Any]:
    return {
        "target_type": "user",
        "visit_id": str(uuid4()),
        "reason": "fraud",
        "details": _DETAILS,
        **changes,
    }


# ------------------------------------------------------------------------- request validation


def _about_review(**changes: Any) -> dict[str, Any]:
    return {
        "target_type": "review",
        "review_id": str(uuid4()),
        "reason": "inappropriate_content",
        "details": _DETAILS,
        **changes,
    }


@pytest.mark.parametrize(
    ("target_type", "reason"),
    [(kind, reason) for kind, reasons in REASONS_BY_TARGET.items() for reason in sorted(reasons)],
)
def test_each_reason_is_accepted_only_for_its_target(target_type: str, reason: str) -> None:
    build = {"listing": _listing, "user": _about_user, "review": _about_review}
    assert ReportCreateRequest.model_validate(build[target_type](reason=reason)).reason == reason
    for other, builder in build.items():
        if other != target_type and reason not in REASONS_BY_TARGET[other]:
            with pytest.raises(ValidationError, match="does not apply"):
                ReportCreateRequest.model_validate(builder(reason=reason))


@pytest.mark.parametrize(
    "body",
    [
        _listing(target_type="message"),
        _listing(property_id=None),
        _listing(visit_id=str(uuid4())),
        _about_user(visit_id=None),
        _about_user(property_id=str(uuid4())),
        _about_user(target_user_id=str(uuid4())),
        _listing(reason="spam"),
        _listing(details=" " * 40),
        _listing(details="  too few  "),
        _listing(details="x" * 1001),
        _listing(details="nul \x00 characters"),
    ],
)
def test_invalid_reports_are_rejected(body: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        ReportCreateRequest.model_validate(body)


def test_details_are_trimmed_and_bounded() -> None:
    for length in (10, 1000):
        body = _listing(details=f"\n  {'x' * length}\t ")
        assert ReportCreateRequest.model_validate(body).details == "x" * length


def test_admin_decisions_need_a_reason_and_separate_the_two_audiences() -> None:
    base = {"expected_version": 1, "internal_note": "  Checked the photos  "}
    reason = "Photos are misleading"
    parse = AdminReportDecisionRequest.model_validate
    assert parse({**base, "action": "dismiss"}).internal_note == "Checked the photos"
    hide = {**base, "action": "hide_listing", "user_facing_reason": reason}
    assert parse({**hide, "expected_listing_version": 3}).user_facing_reason == reason
    for invalid in (
        {**base, "action": "dismiss", "internal_note": "    "},
        {"expected_version": 1, "action": "dismiss"},
        {**base, "action": "dismiss", "user_facing_reason": reason},
        {**base, "action": "suspend_user"},
        {**base, "action": "suspend_user", "user_facing_reason": "     "},
        {**base, "action": "suspend_user", "user_facing_reason": "Aadhaar 2345 6789 0123"},
        hide,
        {**base, "action": "resolve", "expected_listing_version": 1},
        {**base, "action": "ban_user"},
        {**base, "action": "dismiss", "expected_version": 0},
    ):
        with pytest.raises(ValidationError):
            parse(invalid)
    for missing in ("internal_note", "user_facing_reason"):
        body = {"action": "suspend", "internal_note": "Noted", "user_facing_reason": reason}
        del body[missing]
        with pytest.raises(ValidationError):
            AdminUserStatusRequest.model_validate(body)
    with pytest.raises(ValidationError, match="only when suspending or restoring"):
        AdminPropertyModerationRequest(
            action="approve", notes="Looks good", internal_note="Private", expected_review_version=1
        )


# ------------------------------------------------------------------------- service rules


async def _create(
    body: dict[str, Any], reporter: Any, *, owner_id: Any, is_open: bool = False, insert: Any = None
) -> tuple[Any, AsyncMock]:
    limiter = AsyncMock()
    parsed = ReportCreateRequest.model_validate(body)
    now = datetime.now(UTC)
    row = Report(
        id=uuid4(),
        target_type=parsed.target_type,
        reason=parsed.reason,
        status="pending",
        created_at=now,
        updated_at=now,
    )
    with (
        patch.object(report_repo, "get_reportable_listing_owner", AsyncMock(return_value=owner_id)),
        patch.object(report_repo, "get_visit_counterparty", AsyncMock(return_value=owner_id)),
        patch.object(report_repo, "has_open_report", AsyncMock(return_value=is_open)),
        patch.object(report_repo, "insert_report", insert or AsyncMock(return_value=row)),
        patch.object(report_repo, "get_visible_listing_name", AsyncMock(return_value=None)),
        patch.object(report_service, "enforce_scoped_rate_limit", limiter),
    ):
        try:
            result: Any = await report_service.create_report(
                AsyncMock(), reporter=reporter, payload=parsed, settings=_settings()
            )
        except AppError as exc:
            result = exc
    return result, limiter


@pytest.mark.anyio
async def test_only_a_valid_new_report_uses_the_daily_limit() -> None:
    owner, tenant = _user("owner"), _user("tenant")
    for body, reporter, options, expected in (
        (_listing(), owner, {"owner_id": owner.id}, (403, "SELF_REPORT_FORBIDDEN")),
        (_listing(), tenant, {"owner_id": None}, (404, "PROPERTY_NOT_FOUND")),
        (_about_user(), tenant, {"owner_id": None}, (404, "VISIT_NOT_FOUND")),
        (_listing(), tenant, {"owner_id": owner.id, "is_open": True}, (409, "REPORT_ALREADY_OPEN")),
    ):
        error, limiter = await _create(body, reporter, **options)
        assert (error.status_code, error.code) == expected
        limiter.assert_not_awaited()
    created, limiter = await _create(_listing(), tenant, owner_id=owner.id)
    assert isinstance(created, ReportResponse)
    limiter.assert_awaited_once()
    assert limiter.await_args is not None
    assert limiter.await_args.kwargs["rule"] is RULE_REPORTS
    assert limiter.await_args.kwargs["raw_identifier"] == str(tenant.id)
    assert (RULE_REPORTS.max_requests, RULE_REPORTS.fallback_max_requests) == (10, 5)
    assert RULE_REPORTS.window_seconds == RULE_REPORTS.fallback_window_seconds == 86_400


@pytest.mark.anyio
async def test_a_lost_race_is_a_conflict_and_other_integrity_errors_are_not_hidden() -> None:
    tenant = _user("tenant")

    def failing(constraint: str) -> AsyncMock:
        orig = SimpleNamespace(constraint_name=constraint, sqlstate="23505")
        return AsyncMock(side_effect=IntegrityError("insert", {}, orig))  # type: ignore[arg-type]

    lost, limiter = await _create(
        _listing(), tenant, owner_id=uuid4(), insert=failing("uq_reports_open_reporter_target")
    )
    assert (lost.status_code, lost.code) == (409, "REPORT_ALREADY_OPEN")
    limiter.assert_not_awaited()
    with pytest.raises(IntegrityError):
        await _create(_listing(), tenant, owner_id=uuid4(), insert=failing("pk_reports"))


@pytest.mark.anyio
async def test_a_target_hidden_before_the_insert_does_not_use_the_daily_limit() -> None:
    orig = SimpleNamespace(sqlstate="42501")
    refused = AsyncMock(side_effect=DBAPIError("insert", {}, orig))  # type: ignore[arg-type]
    for body, code in ((_listing(), "PROPERTY_NOT_FOUND"), (_about_user(), "VISIT_NOT_FOUND")):
        error, limiter = await _create(body, _user("tenant"), owner_id=uuid4(), insert=refused)
        assert (error.status_code, error.code) == (404, code)
        limiter.assert_not_awaited()


class _Clock:
    """Replaces the `time` module inside the limiter only."""

    def __init__(self) -> None:
        self.hours = 0.0

    def time(self) -> float:
        return 1_800_000_000 + self.hours * 3600

    def monotonic(self) -> float:
        return 5_000 + self.hours * 3600


@pytest.mark.anyio
async def test_the_outage_fallback_is_a_fixed_day_from_the_first_report() -> None:
    clock, settings = _Clock(), _settings(redis_url="")

    async def attempt(rule: RateLimitRule, hours: float) -> tuple[bool, int]:
        clock.hours = hours
        result = await evaluate_rate_limit(f"t32:{rule.name}", rule, settings)
        assert result.is_fallback
        return result.allowed, result.retry_after

    with (
        patch.object(rate_limit, "time", clock),
        patch.object(rate_limit, "_in_memory_limiter", InMemoryRateLimiter()),
    ):
        for hours in (0, 4, 8, 12, 16):
            assert await attempt(RULE_REPORTS, hours) == (True, (24 - hours) * 3600)
        assert await attempt(RULE_REPORTS, 16) == (False, 8 * 3600)
        assert await attempt(RULE_REPORTS, 24 - 1 / 3600) == (False, 1)
        # All five slots return together, and the new window opens at this report.
        for _ in range(5):
            assert await attempt(RULE_REPORTS, 24) == (True, 24 * 3600)
        assert await attempt(RULE_REPORTS, 24) == (False, 24 * 3600)

        # Other limiters keep the sliding fallback: only the first slot has returned.
        for hours in (100, 104, 108, 112, 116):
            assert (await attempt(RULE_VISIT_REQUESTS, hours))[0]
        assert (await attempt(RULE_VISIT_REQUESTS, 124))[0]
        assert not (await attempt(RULE_VISIT_REQUESTS, 124))[0]


@pytest.mark.anyio
async def test_the_fixed_fallback_rejects_new_reporters_when_storage_is_full() -> None:
    settings = _settings(redis_url="")
    with patch.object(rate_limit, "_in_memory_limiter", InMemoryRateLimiter(max_keys=1)):
        assert (await evaluate_rate_limit("t32:first", RULE_REPORTS, settings)).allowed
        assert not (await evaluate_rate_limit("t32:second", RULE_REPORTS, settings)).allowed
        assert (await evaluate_rate_limit("t32:first", RULE_REPORTS, settings)).allowed


@pytest.mark.parametrize("role", ["tenant", "owner"])
def test_reporter_view_uses_generic_labels(role: str) -> None:
    now = datetime.now(UTC)
    row = Report(
        id=uuid4(),
        target_type="listing",
        reason="unsafe",
        status="pending",
        created_at=now,
        updated_at=now,
    )
    hidden = report_service._to_response(row, None, role)
    assert hidden.property_name is None and hidden.target_label.startswith("A listing")
    assert report_service._to_response(row, "Teesta House", role).target_label == "Teesta House"
    row.target_type, row.reason = "user", "fraud"
    about = report_service._to_response(row, "ignored", role)
    assert about.property_name is None
    assert ("student" if role == "owner" else "host") in about.target_label
    assert set(ReportResponse.model_fields) == {
        "id",
        "target_type",
        "target_label",
        "property_name",
        "reason",
        "status",
        "created_at",
        "updated_at",
    }


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("name", "shown"),
    [
        ("  Karma Bhutia ", "Karma Bhutia"),
        (None, None),
        ("   ", None),
        ("Call +91 98765 43210", None),
        ("karma@example.net", None),
        ("www.karma.example", None),
        ("203.0.113.7", None),
    ],
)
async def test_admins_see_a_reported_users_name_only_without_contact_details(
    name: str | None, shown: str | None
) -> None:
    now, session = datetime.now(UTC), AsyncMock()
    reporter, target = _user("owner"), _user("tenant")
    target.email = "reported@example.com"
    row = Report(
        id=uuid4(),
        reporter_id=reporter.id,
        target_type="user",
        target_id=target.id,
        reason="fraud",
        details=_DETAILS,
        status="pending",
        review_version=1,
        created_at=now,
        updated_at=now,
    )
    listed = {
        "Report": row,
        "reporter_email": reporter.email,
        "reporter_role": "owner",
        "reporter_name": name,
        "listing_name": None,
        "target_name": name,
        "target_email": target.email,
    }
    people = {reporter.id: (reporter, name), target.id: (target, name)}
    with (
        patch.object(report_repo, "list_admin_reports", AsyncMock(return_value=([listed], 1))),
        patch.object(report_repo, "get_admin_report", AsyncMock(return_value=row)),
        patch.object(
            report_repo, "get_user_with_name", AsyncMock(side_effect=lambda _, key: people[key])
        ),
        patch.object(report_repo, "list_history", AsyncMock(return_value=[])),
        patch.object(report_repo, "count_other_open_reports", AsyncMock(return_value=0)),
    ):
        queue = await report_service.list_admin_reports(
            session, status_filter=None, target_type=None, page=1, page_size=20
        )
        detail = await report_service.get_admin_report_detail(session, report_id=row.id)
    assert detail.user is not None and detail.user.full_name == shown
    # Without a name that can be shown, the queue and the review name the account by its email.
    label = shown or "reported@example.com"
    assert (queue.items[0].target_label, detail.target_label) == (label, label)
    assert (queue.items[0].reporter_name, detail.reporter_name) == (shown, shown)


@pytest.mark.anyio
@pytest.mark.parametrize("role", ["tenant", "owner"])
@pytest.mark.parametrize("outcome", ["resolved", "dismissed"])
async def test_the_outcome_notice_is_in_app_only_and_generic(role: str, outcome: Any) -> None:
    insert, queue = AsyncMock(return_value=uuid4()), AsyncMock()
    report_id = uuid4()
    with (
        patch.object(notification_repo, "insert_notification_as_system", insert),
        patch.object(host_application_repo, "queue_email_as_system", queue),
    ):
        await notification_service.notify_report_outcome(
            AsyncMock(),
            admin_id=uuid4(),
            reporter_id=uuid4(),
            reporter_role=role,
            report_id=report_id,
            outcome=outcome,
        )
    queue.assert_not_awaited()
    assert insert.await_args is not None
    sent = insert.await_args.kwargs
    assert sent["link"] == f"/{role}/reports"
    assert sent["email_outbox_id"] is None and sent.get("property_id") is None
    assert sent["dedupe_key"] == f"report:{report_id}:{outcome}"
    copy = f"{sent['title']} {sent['body']}".lower()
    assert not re.search("suspend|hidden|removed|admin|listing|host|student", copy)


# ------------------------------------------------------------------------- sanctions


async def _suspend(role: str, queue: Any) -> dict[str, AsyncMock]:
    target = _user(role)
    mocks = {
        "audit": AsyncMock(),
        "revoke": AsyncMock(return_value=2),
        "action": AsyncMock(return_value=uuid4()),
        "notice": AsyncMock(return_value=uuid4()),
        "restore": AsyncMock(),
    }
    repo = "app.db.repositories.host_application_repo"
    session = AsyncMock()
    session.begin_nested = MagicMock(return_value=MagicMock())  # an async context manager
    with (
        patch(f"{repo}.acquire_owner_application_lock", AsyncMock()),
        patch(f"{repo}.get_account_for_update", AsyncMock(return_value=target)),
        patch(f"{repo}.revoke_sessions_as_system", mocks["revoke"]),
        patch(f"{repo}.insert_audit_as_system", mocks["audit"]),
        patch(f"{repo}.set_session_identity", AsyncMock()),
        patch.object(report_repo, "insert_moderation_action", mocks["action"]),
        patch.object(notification_repo, "insert_notification_as_system", mocks["notice"]),
        patch.object(notification_service, "set_session_identity", mocks["restore"]),
        patch.object(email_service, "queue_email", queue),
    ):
        user, revoked = await host_application_service.update_account_status(
            session,
            admin_user=_user("admin"),
            user_id=target.id,
            action="suspend",
            user_facing_reason="Abusive <b>messages</b>",
            internal_note="Private note",
        )
    assert (user.status, revoked) == ("suspended", 2)
    return mocks


@pytest.mark.anyio
@pytest.mark.parametrize("role", ["tenant", "owner"])
async def test_a_failed_email_never_undoes_a_suspension(role: str) -> None:
    mocks = await _suspend(role, MagicMock(side_effect=RuntimeError("outbox failure")))
    assert mocks["audit"].await_args is not None and mocks["notice"].await_args is not None
    assert mocks["audit"].await_args.kwargs["action"] == f"{role}.suspended"
    assert mocks["notice"].await_args.kwargs["email_outbox_id"] is None
    # The Admin identity is restored after the failed savepoint.
    assert mocks["restore"].await_args is not None
    assert mocks["restore"].await_args.kwargs["role"] == "admin"


@pytest.mark.anyio
@pytest.mark.parametrize("role", ["tenant", "owner"])
async def test_the_internal_note_goes_only_to_moderation_actions(role: str) -> None:
    queue = MagicMock(return_value=SimpleNamespace(id=uuid4()))
    mocks = await _suspend(role, queue)
    assert mocks["action"].await_args is not None
    assert mocks["action"].await_args.kwargs["internal_note"] == "Private note"
    queue.assert_called_once()
    for call in (queue.call_args, mocks["audit"].await_args, mocks["notice"].await_args):
        assert "Private note" not in repr(call)
        assert "messages" in repr(call)
    assert "&lt;b&gt;messages&lt;/b&gt;" in repr(queue.call_args)


def test_restore_copy_does_not_mention_a_report() -> None:
    subject, html_body, text_body = email_service.build_property_moderation_email(
        recipient_name="Asha <i>",
        property_name="Teesta <b>House</b>",
        decision="restored",
        notes="Replace the <script> photos",
    )
    assert "<script>" not in html_body and "<b>House" not in html_body
    assert "can be edited again" in subject and "Replace the" in text_body
    assert "report" not in f"{subject}{html_body}{text_body}".lower()


# ------------------------------------------------------------------------- D8: audit IP


def _record_ip(app_settings: Settings, *, peer: str, path: str, method: str, headers: Any) -> Any:
    """Send one Admin or Owner write and return the IP its service was given."""
    recorded: list[Any] = []

    async def capture(*_: Any, **kwargs: Any) -> None:
        recorded.append(kwargs["ip"] if "ip" in kwargs else kwargs["client_ip"])
        raise AppError("CAPTURED", "Captured", 418)

    app = create_app(app_settings)

    async def fake_session() -> Any:
        yield AsyncMock()

    owner_path = "/owner/" in path
    user = _user("owner" if owner_path else "admin")
    user.email_verified_at = datetime.now(UTC)
    app.dependency_overrides[get_session] = fake_session
    app.dependency_overrides[get_session_factory] = lambda: AsyncMock()
    active = SimpleNamespace(id=uuid4(), user_id=user.id, mfa_verified_at=datetime.now(UTC))
    app.dependency_overrides[get_current_session_and_user] = lambda: (active, user)
    app.dependency_overrides[require_admin] = lambda: user
    from app.core.csrf import verify_csrf
    from app.core.permissions import require_approved_owner

    app.dependency_overrides[verify_csrf] = lambda: None
    app.dependency_overrides[require_approved_owner] = lambda: user
    bodies: dict[str, Any] = {
        "moderation": {"action": "suspend", "notes": "Reason", "expected_review_version": 1},
        "status": {"action": "suspend", "internal_note": "Noted", "user_facing_reason": "Reason"},
        "locations": {"name": "Tadong", "type": "neighbourhood"},
    }
    with (
        patch.object(property_service, "moderate_admin_property", capture),
        patch.object(property_service, "submit_owner_property", capture),
        patch.object(report_service, "update_user_status", capture),
        patch.object(master_data_service, "create_location", capture),
        TestClient(app, client=(peer, 5000)) as client,
    ):
        response = client.request(
            method, path, json=bodies.get(path.rsplit("/", 1)[1]), headers=headers
        )
    assert response.status_code == 418, response.text
    return recorded[0]


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("PATCH", f"/api/v1/admin/properties/{uuid4()}/moderation"),
        ("PATCH", f"/api/v1/admin/users/{uuid4()}/status"),
        ("POST", "/api/v1/admin/locations"),
        ("POST", f"/api/v1/owner/properties/{uuid4()}/submit"),
    ],
)
def test_audited_routes_record_the_resolved_client_ip(method: str, path: str) -> None:
    trusted = _settings(trusted_proxies="10.0.0.1")
    forwarded = {"X-Forwarded-For": "198.51.100.77"}
    call = {"path": path, "method": method}
    assert _record_ip(trusted, peer="10.0.0.1", headers=forwarded, **call) == "198.51.100.77"
    # An untrusted peer cannot choose the recorded address.
    assert _record_ip(trusted, peer="203.0.113.9", headers=forwarded, **call) == "203.0.113.9"
    # audit_logs.ip is INET: a peer without an IP address is stored as NULL.
    assert _record_ip(trusted, peer="testclient", headers={}, **call) is None


def test_no_route_reads_an_unset_request_state_ip() -> None:
    for path in (_API_ROOT / "app").rglob("*.py"):
        source = path.read_text(encoding="utf-8")
        assert not re.search(r"state\.client_ip|state, \"client_ip\"", source), path
    request: Any = SimpleNamespace(state=SimpleNamespace(client_ip="198.51.100.1"))
    assert get_audit_client_ip(request) is None


# ------------------------------------------------------------------------- gating and CI


def test_routes_are_absent_when_auth_is_disabled() -> None:
    app = create_app(_settings(auth_enabled=False))
    paths = set(app.openapi()["paths"])
    with TestClient(app) as client:
        for method, path in _ROUTES:
            assert path not in paths
            concrete = re.sub(r"\{\w+\}", str(uuid4()), path)
            assert client.request(method, concrete, json={}).status_code == 404


def test_routes_and_roles_when_auth_is_enabled() -> None:
    app = create_app(_settings())
    operations = {
        (method.upper(), path) for path, item in app.openapi()["paths"].items() for method in item
    }
    assert set(_ROUTES) <= operations

    async def fake_session() -> Any:
        yield AsyncMock()

    app.dependency_overrides[get_session] = fake_session
    listed = AsyncMock(return_value=([], 0))
    with TestClient(app) as client, patch.object(report_repo, "list_own_reports", listed):
        for role, expected in (("tenant", 200), ("owner", 200), ("admin", 403)):
            # An unverified account is enough to report (D1).
            app.dependency_overrides[get_current_session_and_user] = lambda role=role: (
                SimpleNamespace(id=uuid4(), mfa_verified_at=None),
                _user(role),
            )
            response = client.get("/api/v1/reports", headers={"Authorization": "Bearer t"})
            assert response.status_code == expected, role


def test_ci_applies_0015_after_0014_and_runs_t32_last() -> None:
    ci = (_REPO_ROOT / ".github/workflows/ci.yml").read_text()
    markers = [
        "alembic upgrade 0014_notifications",
        "GRANT SELECT ON TABLE public.admin_email_outbox_summary",
        "- name: Upgrade to T-32 schema and apply grants",
        "alembic upgrade 0015_reports_moderation",
        *(f"--suite {name} /tmp/{name}-pg" for name in ("t23", "t17", "t22", "t29", "t31", "t32")),
        "--suite t29 /tmp/t29-redis-junit.xml",
        "--suite t32 /tmp/t32-redis-junit.xml",
    ]
    positions = [ci.index(marker) for marker in markers]
    assert positions == sorted(positions)
    grants = [line for line in ci.splitlines() if re.search(r"reports|moderation_actions", line)]
    assert not [line for line in grants if "GRANT" in line and "DELETE" in line]


@pytest.mark.parametrize(
    ("script", "kind", "total"),
    [("check_t06_pg_junit", "POSTGRES", 11), ("check_t08_redis_junit", "REDIS", 3)],
)
def test_t32_junit_enforcement(tmp_path: Path, script: str, kind: str, total: int) -> None:
    checker = importlib.import_module(f"scripts.{script}")
    module = getattr(checker, f"EXPECTED_T32_{kind}_MODULE")
    names = getattr(checker, f"EXPECTED_T32_{kind}_TESTS")
    source = (_API_ROOT / f"{module.replace('.', '/')}.py").read_text()
    defined = re.findall(r"^async def (test_\w+)", source, re.M)
    assert [f"{name}[asyncio]" for name in defined] == list(names) and len(names) == total
    env = {
        **os.environ,
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
        "TEST_DATABASE_URL": "postgresql://dormiostay_app@localhost/dormiostay_t03_test_ci",
        "T08_REDIS_TEST": "1",
        "REDIS_URL": "redis://localhost:6379/15",
    }
    cases = [f'<testcase classname="{module}" name="{name}"/>' for name in names]

    def suite(records: list[str]) -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}</testsuite>"

    def run(data: str, config: dict[str, str]) -> int:
        xml = tmp_path / "t32.xml"
        xml.write_text(data)
        command = [sys.executable, f"scripts/{script}.py", "--suite", "t32", str(xml)]
        return subprocess.run(
            command, cwd=_API_ROOT, env=config, capture_output=True, timeout=20
        ).returncode

    valid = suite(cases)
    assert run(valid, env) == 0
    for invalid in (
        suite(cases[:-1]),
        suite([*cases, cases[0]]),
        valid.replace("/>", "><skipped/></testcase>", 1),
        "<bad",
    ):
        assert run(invalid, env) == 1
    opt_in = "T06_POSTGRES_TEST" if kind == "POSTGRES" else "T08_REDIS_TEST"
    assert run(valid, {**env, opt_in: ""}) == 1
