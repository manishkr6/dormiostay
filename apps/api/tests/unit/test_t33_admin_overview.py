"""Unit tests for the T-33 Admin overview, audit redaction and `status=open` reports."""

from __future__ import annotations

import asyncio
import os
import re
import subprocess
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any, get_args
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql

from app.api.deps import get_current_session_and_user
from app.core.config import Settings
from app.core.permissions import require_admin
from app.db.repositories import admin_overview_repo, report_repo
from app.db.session import get_session
from app.main import create_app
from app.schemas.admin_overview import AuditAction, AuditTargetType
from app.schemas.host_application import AdminReviewAction
from app.schemas.property import AdminPropertyModerationAction, AdminPropertyVerificationAction
from app.services import admin_overview_service, report_service
from scripts import check_t06_pg_junit as checker

_API_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _API_ROOT.parents[1]
_ROUTES = ("/api/v1/admin/overview", "/api/v1/admin/audit", "/api/v1/admin/audit/summary")
_NO_STORE = "no-store, no-cache, must-revalidate"
_COUNTS = {
    "pending_hosts": 1,
    "pending_listings": 2,
    "open_reports": 3,
    "visits_this_week": 4,
    "live_listings": 5,
    "failed_emails": 6,
}
_ACTOR = UUID("11111111-1111-4111-8111-111111111111")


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


def _row(**changes: Any) -> dict[str, Any]:
    return {
        "id": uuid4(),
        "created_at": datetime(2026, 12, 22, 6, tzinfo=UTC),
        "actor_id": _ACTOR,
        "actor_role": "admin",
        "actor_name": "Pema Lhamo",
        "actor_email": "pema@example.com",
        "actor_phone": "+91 98000 03210",
        "actor_avatar_url": "https://res.cloudinary.com/demo/pema.jpg",
        "target_user_id": None,
        "target_user_role": None,
        "target_user_email": None,
        "target_user_name": None,
        "target_user_avatar_url": None,
        "action": "property.approve",
        "target_type": "property",
        "target_id": uuid4(),
        "reason": "Photos match the rooms",
        "before": {"status": "pending_review"},
        "after": {"status": "approved"},
        **changes,
    }


def _admin_app() -> Any:
    app = create_app(_settings())
    user = SimpleNamespace(id=uuid4(), role="admin", status="active")

    async def fake_session() -> Any:
        yield AsyncMock()

    app.dependency_overrides[get_session] = fake_session
    app.dependency_overrides[require_admin] = lambda: user
    return app


# ------------------------------------------------------------------------- routes


def test_routes_are_absent_when_auth_is_disabled() -> None:
    app = create_app(_settings(auth_enabled=False))
    paths = app.openapi()["paths"]
    with TestClient(app) as client:
        for path in _ROUTES:
            assert path not in paths
            assert client.get(path).status_code == 404


def test_routes_are_get_only() -> None:
    app = _admin_app()
    paths = app.openapi()["paths"]
    # No route reads or changes one entry: below the list there is only the count.
    below = [path for path in paths if path.startswith("/api/v1/admin/audit/")]
    assert below == ["/api/v1/admin/audit/summary"]
    with TestClient(app) as client:
        for path in _ROUTES:
            assert set(paths[path]) == {"get"}
            for method in ("POST", "PUT", "PATCH", "DELETE"):
                response = client.request(method, path, json={})
                assert response.status_code == 405, (method, path)


def test_only_a_web_admin_with_mfa_is_allowed() -> None:
    app = create_app(_settings())
    with TestClient(app) as client:
        for path in _ROUTES:
            assert client.get(path).status_code == 401
        for role, transport, code in (
            ("tenant", "web", "FORBIDDEN_ROLE"),
            ("owner", "web", "FORBIDDEN_ROLE"),
            ("admin", "web", "MFA_REQUIRED"),
            ("admin", "native", "ADMIN_NATIVE_ACCESS_DISALLOWED"),
        ):

            async def identity(
                request: Any, role: str = role, transport: str = transport
            ) -> tuple[Any, Any]:
                request.state.auth_transport = transport
                user = SimpleNamespace(id=uuid4(), role=role, status="active")
                return SimpleNamespace(mfa_verified_at=None), user

            from fastapi import Request

            identity.__annotations__["request"] = Request
            app.dependency_overrides[get_current_session_and_user] = identity
            for path in _ROUTES:
                response = client.get(path)
                assert (response.status_code, response.json()["error"]["code"]) == (403, code)


def test_overview_returns_the_counts_the_week_and_ten_recent_entries() -> None:
    listed = AsyncMock(return_value=[_row()])
    with (
        patch.object(admin_overview_repo, "get_overview_counts", AsyncMock(return_value=_COUNTS)),
        patch.object(admin_overview_repo, "list_audit_entries", listed),
        TestClient(_admin_app()) as client,
    ):
        response = client.get("/api/v1/admin/overview")
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == _NO_STORE
    body = response.json()
    assert body["counts"] == _COUNTS
    assert body["environment"] == "development"
    start, end = date.fromisoformat(body["week_start"]), date.fromisoformat(body["week_end"])
    assert (start.weekday(), (end - start).days) == (0, 6)
    assert len(body["recent_activity"]) == 1
    assert listed.await_args is not None and listed.await_args.kwargs == {"limit": 10}


# ------------------------------------------------------------------------- audit filters


def _get_audit(params: Any) -> tuple[Any, AsyncMock]:
    listed = AsyncMock(return_value=[])
    with (
        patch.object(admin_overview_repo, "list_audit_entries", listed),
        patch.object(admin_overview_repo, "count_audit_entries", AsyncMock(return_value=0)),
        TestClient(_admin_app()) as client,
    ):
        return client.get("/api/v1/admin/audit", params=params), listed


@pytest.mark.parametrize(("total", "capped"), [(10_050, False), (10_051, True)])
def test_audit_total_is_marked_when_counting_stopped(total: int, capped: bool) -> None:
    count = AsyncMock(return_value=total)
    with (
        patch.object(admin_overview_repo, "list_audit_entries", AsyncMock(return_value=[])),
        patch.object(admin_overview_repo, "count_audit_entries", count),
        TestClient(_admin_app()) as client,
    ):
        body = client.get("/api/v1/admin/audit").json()
    assert (body["total"], body["total_capped"]) == (total, capped)
    # The largest offset, the largest page, and one more entry.
    assert count.await_args is not None and count.await_args.kwargs["cap"] == 10_000 + 50 + 1


def test_audit_filters_reach_the_query_as_whole_ist_days() -> None:
    target = uuid4()
    response, listed = _get_audit(
        {
            "actor_role": "owner",
            "actor_id": str(_ACTOR),
            "action": "property.submitted",
            "target_type": "property",
            "target_id": str(target),
            "date_from": "2026-12-21",
            "date_to": "2026-12-21",
            "limit": 50,
            "offset": 10000,
        }
    )
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == _NO_STORE
    assert response.json() == {
        "items": [],
        "total": 0,
        "total_capped": False,
        "limit": 50,
        "offset": 10000,
    }
    assert listed.await_args is not None and listed.await_args.kwargs == {
        "limit": 50,
        "offset": 10000,
        "with_accounts": True,
        "actor_role": "owner",
        "actor_id": _ACTOR,
        "action": "property.submitted",
        "target_type": "property",
        "target_id": target,
        "created_from": datetime(2026, 12, 20, 18, 30, tzinfo=UTC),
        "created_before": datetime(2026, 12, 21, 18, 30, tzinfo=UTC),
    }


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"actor_role": "guest"}, "actor_role"),
        ({"actor_id": "admin@example.com"}, "actor_id"),
        ({"action": "property.delete"}, "action"),
        ({"target_type": "session"}, "target_type"),
        ({"target_id": "42"}, "target_id"),
        ({"date_from": "2026-12-22", "date_to": "2026-12-21"}, "date_to"),
        ({"date_from": "22/12/2026"}, "date_from"),
        ({"date_from": "1766361600"}, "date_from"),
        ({"date_from": "2026-02-30"}, "date_from"),
        ({"date_to": "9999-12-31"}, "date_to"),
        ({"date_from": "0001-01-01"}, "date_from"),
        ({"limit": 0}, "limit"),
        ({"limit": 51}, "limit"),
        ({"offset": -1}, "offset"),
        ({"offset": 10001}, "offset"),
        ({"email": "admin@example.com"}, "email"),
        ({"window": "90d"}, "window"),
        ({"window": "7d", "date_from": "2026-12-21"}, "window"),
        ({"window": "7d", "date_to": "2026-12-21"}, "window"),
    ],
)
def test_invalid_audit_filters_are_rejected(params: dict[str, Any], field: str) -> None:
    response, listed = _get_audit(params)
    assert response.status_code == 422
    assert list(response.json()["error"]["fields"]) == [f"query.{field}"]
    listed.assert_not_awaited()


# ------------------------------------------------------------------------- audit summary

# 22 December 2026, 14:20 in IST.
_NOW = datetime(2026, 12, 22, 8, 50, tzinfo=UTC)


def _summary(
    params: Any, rows: list[dict[str, Any]] | None = None, previous: int = 0
) -> tuple[Any, AsyncMock, AsyncMock]:
    summarized = AsyncMock(return_value=rows or [])
    count = AsyncMock(return_value=previous)
    with (
        patch.object(admin_overview_repo, "summarize_audit_entries", summarized),
        patch.object(admin_overview_repo, "count_audit_entries", count),
        patch.object(admin_overview_service, "_now", return_value=_NOW),
        TestClient(_admin_app()) as client,
    ):
        response = client.get("/api/v1/admin/audit/summary", params=params)
    return response, summarized, count


def _counted(
    bucket: datetime, category: str, role: str, events: int, recovery: bool = False
) -> Any:
    return {
        "bucket": bucket,
        "category": category,
        "role": role,
        "recovery": recovery,
        "events": events,
    }


def test_summary_adds_up_and_returns_counts_only() -> None:
    response, _, _ = _summary(
        {},
        [
            _counted(datetime(2026, 12, 22), "security", "admin", 4),
            _counted(datetime(2026, 12, 22), "security", "admin", 1, recovery=True),
            _counted(datetime(2026, 12, 20), "moderation", "owner", 2),
            _counted(datetime(2026, 12, 20), "system", "system", 3),
        ],
        previous=7,
    )
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == _NO_STORE
    body = response.json()
    assert set(body) == {
        *("range_start", "range_end", "bucket", "total", "previous_total"),
        *("categories", "recovery_used", "actors", "buckets"),
    }
    assert (body["total"], body["previous_total"], body["recovery_used"]) == (10, 7, 1)
    assert body["categories"] == {"security": 5, "moderation": 2, "system": 3}
    assert body["actors"] == {"admin": 5, "system": 3, "owner": 2, "tenant": 0}
    # The default is 7 IST days with today, and a day without events is an honest zero.
    assert (body["bucket"], len(body["buckets"])) == ("day", 7)
    assert body["buckets"][-1] == {
        "start": "2026-12-21T18:30:00Z",
        "security": 5,
        "moderation": 0,
        "system": 0,
        "recovery_used": 1,
    }
    assert body["buckets"][0]["start"] == body["range_start"] == "2026-12-15T18:30:00Z"
    assert sum(b["security"] + b["moderation"] + b["system"] for b in body["buckets"]) == 10


@pytest.mark.parametrize(
    ("params", "unit", "size", "start", "end", "days_back"),
    [
        ({"window": "24h"}, "hour", 25, datetime(2026, 12, 21, 8, 50, tzinfo=UTC), _NOW, 1),
        ({"window": "7d"}, "day", 7, datetime(2026, 12, 15, 18, 30, tzinfo=UTC), _NOW, 7),
        ({"window": "30d"}, "day", 30, datetime(2026, 11, 22, 18, 30, tzinfo=UTC), _NOW, 30),
        (
            {"date_from": "2026-12-10", "date_to": "2026-12-12"},
            "day",
            3,
            datetime(2026, 12, 9, 18, 30, tzinfo=UTC),
            datetime(2026, 12, 12, 18, 30, tzinfo=UTC),
            3,
        ),
        (
            {"date_from": "2026-12-22", "date_to": "2026-12-22"},
            "hour",
            15,
            datetime(2026, 12, 21, 18, 30, tzinfo=UTC),
            _NOW,
            1,
        ),
    ],
)
def test_summary_periods_are_compared_with_an_equal_earlier_one(
    params: dict[str, str], unit: str, size: int, start: datetime, end: datetime, days_back: int
) -> None:
    response, summarized, count = _summary({**params, "actor_role": "admin"})
    assert response.status_code == 200, response.text
    assert (response.json()["bucket"], len(response.json()["buckets"])) == (unit, size)
    entry = {
        "actor_role": "admin",
        "actor_id": None,
        "action": None,
        "target_type": None,
        "target_id": None,
    }
    back = timedelta(days=days_back)
    assert summarized.await_args is not None and count.await_args is not None
    assert summarized.await_args.kwargs == {
        **entry,
        "unit": unit,
        "created_from": start,
        "created_before": end,
    }
    assert count.await_args.kwargs == {
        **entry,
        "cap": None,
        "created_from": start - back,
        "created_before": end - back,
    }


def test_the_list_and_the_summary_start_a_window_at_the_same_moment() -> None:
    for window in ("24h", "7d", "30d"):
        _, summarized, _ = _summary({"window": window})
        with patch.object(admin_overview_service, "_now", return_value=_NOW):
            _, listed = _get_audit({"window": window})
        assert summarized.await_args is not None and listed.await_args is not None
        start = summarized.await_args.kwargs["created_from"]
        assert listed.await_args.kwargs["created_from"] == start
        assert listed.await_args.kwargs["created_before"] is None


@pytest.mark.parametrize(
    "params",
    [
        {"date_from": "2026-12-01"},
        {"date_to": "2026-12-01"},
        {"date_from": "2025-01-01", "date_to": "2026-12-01"},
        {"window": "7d", "date_from": "2026-12-01", "date_to": "2026-12-02"},
        {"window": "1y"},
        {"limit": "10"},
        {"email": "admin@example.com"},
    ],
)
def test_summary_rejects_open_long_and_unknown_ranges(params: dict[str, str]) -> None:
    response, summarized, _ = _summary(params)
    assert response.status_code == 422
    summarized.assert_not_awaited()


def test_the_summary_query_reads_no_personal_column() -> None:
    session = AsyncMock()
    session.execute.return_value = SimpleNamespace(mappings=lambda: SimpleNamespace(all=list))
    asyncio.run(
        admin_overview_repo.summarize_audit_entries(
            session,
            unit="day",
            **dict.fromkeys(("actor_role", "actor_id", "action", "target_type", "target_id")),
            created_from=_NOW,
            created_before=_NOW,
        )
    )
    sql = str(session.execute.await_args.args[0].compile(dialect=postgresql.dialect()))  # type: ignore[no-untyped-call]
    assert not re.search(r"email|phone|name|password|\bip\b|reason|before|after|token", sql)


def test_every_action_the_code_writes_can_be_filtered() -> None:
    known = set(get_args(AuditAction))
    written = {
        *(f"property.{name}" for name in get_args(AdminPropertyModerationAction)),
        *(f"property.verification_{name}" for name in get_args(AdminPropertyVerificationAction)),
        *(f"host_application.{name}" for name in get_args(AdminReviewAction)),
        *(f"review.{name}" for name in ("hide", "restore")),
        *report_service._AUDIT_ACTION.values(),
    }
    targets: set[str] = set()
    for folder in ("app/services", "app/db/repositories", "scripts"):
        for path in (_API_ROOT / folder).glob("*.py"):
            source = path.read_text(encoding="utf-8")
            targets |= set(re.findall(r'target_type="(\w+)"', source))
            # Dotted names and the T-13 names; moderation_actions uses plain verbs.
            written |= set(
                re.findall(r'"((?:[a-z_]+\.)+[a-z_]+|admin_\w+ed|admin_\w+_used)"', source)
            )
    catalog = ("location", "institution", "amenity", "property_category")
    changes = ("create", "update", "deactivate", "reactivate", "seed")
    written |= {f"{kind}.{change}" for kind in catalog for change in changes}
    written |= {f"{role}.{change}" for role in ("tenant", "owner") for change in _SANCTIONS}
    assert {name for name in written if name.split(".")[0] in _prefixes(known)} == known
    assert targets - {"listing"} == set(get_args(AuditTargetType))
    assert set(admin_overview_service.AUDIT_SNAPSHOT_FIELDS) == set(get_args(AuditTargetType))


_SANCTIONS = ("suspended", "reactivated")


def _prefixes(names: set[str]) -> set[str]:
    return {name.split(".")[0] for name in names}


def test_the_web_filter_lists_match_the_api() -> None:
    source = (_REPO_ROOT / "apps/web/src/lib/admin-overview-api.ts").read_text(encoding="utf-8")
    for constant, literal in (
        ("AUDIT_ACTIONS", AuditAction),
        ("AUDIT_TARGET_TYPES", AuditTargetType),
    ):
        block = re.search(rf"export const {constant} = \[(.*?)\] as const", source, re.S)
        assert block is not None
        assert re.findall(r"'([\w.]+)'", block.group(1)) == list(get_args(literal))


# ------------------------------------------------------------------------- redaction


def test_only_allowlisted_fields_survive_at_every_level() -> None:
    hidden = {
        "ip": "203.0.113.9",
        "ip_address": "203.0.113.9",
        "user_agent": "Mozilla",
        "email": "tenant@example.com",
        "phone": "+919800000000",
        "password_hash": "HIDDEN-hash",
        "token": "HIDDEN-token",
        "token_hash": "HIDDEN-digest",
        "totp_secret": "HIDDEN-totp",
        "otp": "HIDDEN-otp",
        "cookie": "HIDDEN-cookie",
        "review_notes": "HIDDEN-note",
        "something_new": "HIDDEN-new",
    }
    snapshot = {
        **hidden,
        "status": "approved",
        "review_version": 2,
        "verified_by": {"status": "kept", **hidden, "verified_by": [{**hidden, "status": 1}, "x"]},
    }
    kept = admin_overview_service.redact_snapshot("property", snapshot)
    assert kept == {
        "status": "approved",
        "review_version": 2,
        "verified_by": {"status": "kept", "verified_by": [{"status": 1}, "x"]},
    }
    assert admin_overview_service.redact_snapshot("payment", snapshot) == {}
    for empty in (None, [snapshot], "text"):
        assert admin_overview_service.redact_snapshot("property", empty) is None


def test_no_allowlisted_field_is_sensitive() -> None:
    sensitive = re.compile(
        r"(^|_)ip($|_)|agent|email|phone|pass|token|hash|secret|otp|mfa|cookie|key|note|address|url"
    )
    for fields in admin_overview_service.AUDIT_SNAPSHOT_FIELDS.values():
        assert not [name for name in fields if sensitive.search(name)]


def _statement(**options: Any) -> Any:
    session = AsyncMock()
    session.execute.return_value = SimpleNamespace(mappings=lambda: SimpleNamespace(all=list))
    asyncio.run(admin_overview_repo.list_audit_entries(session, limit=1, **options))
    session.execute.assert_awaited_once()  # the accounts need no further query
    return session.execute.await_args.args[0]


_ENTRY_COLUMNS = {
    *("id", "created_at", "action", "target_type", "target_id", "reason", "before", "after"),
    *("actor_id", "actor_role", "actor_name"),
}


def test_dashboard_entries_never_select_an_ip_or_contact_details() -> None:
    assert {item["name"] for item in _statement().column_descriptions} == _ENTRY_COLUMNS


def test_audit_entries_select_only_the_approved_account_columns_in_one_query() -> None:
    statement = _statement(with_accounts=True)
    assert {item["name"] for item in statement.column_descriptions} == _ENTRY_COLUMNS | {
        *("actor_email", "actor_phone", "actor_avatar_url"),
        *("target_user_id", "target_user_role", "target_user_email"),
        *("target_user_name", "target_user_avatar_url"),
    }
    sql = str(statement.compile(dialect=postgresql.dialect()))  # type: ignore[no-untyped-call]
    assert sql.count("LEFT OUTER JOIN") == 4
    assert not re.search(r"password|totp|secret|recovery|token|\bip\b|verification_document", sql)


_UNSAFE_NAMES = [
    None,
    "  ",
    "\u200b",
    "-",
    "owner@example.test",
    "Pema \uff20pema",
    "+91 98000 00033",
    "9800000033",
    "Pema (98000) 00033 Lhamo",
    "Pema 98-000-00033",
    "\uff19\uff18\uff10\uff10\uff10\uff10\uff10\uff10\uff13\uff13",
    "\u096f\u096e\u0966\u0966\u0966\u0966\u0966\u0966\u0969\u0969",
    "Pema 98000\u200b00033",
    "tel: Pema",
    "TEL:12345",
    "203.0.113.77",
    "Pema 203.0.113.77 Lhamo",
    "1.1.1.1",
    "Pema 1.1.1.1",
    "2001:db8::1",
    "Pema 2001:db8::1",
    "::1",
    "fe80:0:0:0:a:b:c:d",
    "::ffff:1.2.3.4",
    "https://example.test/pema",
    "http://pema",
    "www.pema.example",
    "pema.com",
    "Pema at pema-stays.in",
    "t.me/pema",
]
_HUMAN_NAMES = [
    "Manish Kumar",
    "Dr. Rohit Rathi",
    "Dr.Rohit Rathi",
    "A. K. Sharma",
    "A.K.Sharma",
    "M.K. Indira",
    "O'Connor",
    "O\u2019Connor",
    "Jean-Luc Picard",
    "Priya Devi",
    "Jos\u00e9 \u00c1lvarez",
    "John Smith 3rd",
    "Fatima D/o Md.Ali",
    "\u092a\u094d\u0930\u093f\u092f\u093e \u0926\u0947\u0935\u0940",
    "\u0915\u094d\u200d\u0937\u092e\u093e",
    "\u0f54\u0f51\u0f0b\u0f58\u0f0b",
    "\u674e\u5c0f\u9f99",
]


def _names_from_both_routes(
    names: list[str | None], role: str, email: str | None = "pema@example.com"
) -> list[list[str]]:
    rows = [_row(actor_name=name, actor_role=role, actor_email=email) for name in names]
    with (
        patch.object(admin_overview_repo, "get_overview_counts", AsyncMock(return_value=_COUNTS)),
        patch.object(admin_overview_repo, "list_audit_entries", AsyncMock(return_value=rows)),
        patch.object(admin_overview_repo, "count_audit_entries", AsyncMock(return_value=len(rows))),
        TestClient(_admin_app()) as client,
    ):
        recent = client.get("/api/v1/admin/overview").json()["recent_activity"]
        listed = client.get("/api/v1/admin/audit").json()["items"]
    return [[item["actor"]["display_name"] for item in items] for items in (recent, listed)]


@pytest.mark.parametrize(
    ("role", "label"),
    [("tenant", "Tenant"), ("owner", "Owner"), ("admin", "Admin"), ("other", "Account")],
)
def test_contact_like_names_become_the_role_or_on_the_audit_page_the_email(
    role: str, label: str
) -> None:
    recent, listed = _names_from_both_routes(list(_UNSAFE_NAMES), role)
    assert dict(zip(_UNSAFE_NAMES, recent, strict=True)) == dict.fromkeys(_UNSAFE_NAMES, label)
    assert set(listed) == {"pema@example.com"}
    assert _names_from_both_routes([None], role, email=None) == [[label], [label]]


def test_human_actor_names_are_kept_unchanged_on_both_routes() -> None:
    for shown in _names_from_both_routes(list(_HUMAN_NAMES), "owner"):
        assert shown == _HUMAN_NAMES


def _items(route: str, **changes: Any) -> tuple[Any, str]:
    with (
        patch.object(admin_overview_repo, "get_overview_counts", AsyncMock(return_value=_COUNTS)),
        patch.object(
            admin_overview_repo, "list_audit_entries", AsyncMock(return_value=[_row(**changes)])
        ),
        patch.object(admin_overview_repo, "count_audit_entries", AsyncMock(return_value=1)),
        TestClient(_admin_app()) as client,
    ):
        response = client.get(f"/api/v1/admin/{route}")
    assert response.status_code == 200 and response.headers["cache-control"] == _NO_STORE
    body = response.json()
    return (body["items"] if route == "audit" else body["recent_activity"])[0], response.text


def test_the_audit_page_shows_the_actor_and_the_targeted_account() -> None:
    target = uuid4()
    entry, _ = _items(
        "audit",
        action="owner.suspended",
        target_type="user",
        target_id=target,
        target_user_id=target,
        target_user_role="owner",
        target_user_email="tashi@example.com",
        target_user_name="Tashi",
    )
    assert entry["actor"] == {
        "id": str(_ACTOR),
        "role": "admin",
        "display_name": "Pema Lhamo",
        "email": "pema@example.com",
        "phone": "+91 98000 03210",
        "avatar_url": "https://res.cloudinary.com/demo/pema.jpg",
    }
    assert entry["target_user"] == {
        "id": str(target),
        "role": "owner",
        "display_name": "Tashi",
        "email": "tashi@example.com",
        "avatar_url": None,
    }


@pytest.mark.parametrize(
    "avatar", [None, " ", "http://example.com/a.png", "javascript:alert(1)", "data:image/png,x"]
)
def test_a_missing_phone_and_an_unusable_avatar_are_null(avatar: str | None) -> None:
    entry, _ = _items("audit", actor_phone=" ", actor_avatar_url=avatar)
    assert (entry["actor"]["phone"], entry["actor"]["avatar_url"]) == (None, None)


def test_the_dashboard_gets_no_contact_details() -> None:
    entry, text = _items("overview")
    assert entry["actor"] == {"id": str(_ACTOR), "role": "admin", "display_name": "Pema Lhamo"}
    assert "target_user" not in entry
    assert not [value for value in ("pema@example.com", "03210", "cloudinary") if value in text]


def test_secrets_never_reach_the_audit_response() -> None:
    secrets = {
        name: f"HIDDEN-{name}"
        for name in (
            "password_hash",
            "encrypted_totp_secret",
            "pending_encrypted_totp_secret",
            "secret",
            "recovery_codes",
            "code_hash",
            "storage_key",
            "url",
            "ip",
        )
    }
    for target_type in get_args(AuditTargetType):
        _, text = _items(
            "audit", target_type=target_type, before=secrets, after={"status": secrets}, **secrets
        )
        assert "HIDDEN" not in text, target_type


def test_an_entry_without_an_actor_stays_without_one() -> None:
    for route in ("overview", "audit"):
        entry, _ = _items(route, actor_id=None, actor_role=None, actor_name=None)
        assert entry["actor"] is None


# ------------------------------------------------------------------------- week and reports


@pytest.mark.parametrize(
    ("now", "monday"),
    [
        (datetime(2026, 12, 20, 18, 29, 59, tzinfo=UTC), date(2026, 12, 14)),
        (datetime(2026, 12, 20, 18, 30, tzinfo=UTC), date(2026, 12, 21)),
        (datetime(2026, 12, 27, 18, 29, 59, tzinfo=UTC), date(2026, 12, 21)),
        (datetime(2027, 1, 1, 0, tzinfo=UTC), date(2026, 12, 28)),
    ],
)
def test_the_week_rolls_over_at_midnight_on_monday_in_ist(now: datetime, monday: date) -> None:
    start, end, first_day = admin_overview_service.ist_week(now)
    assert first_day == monday
    assert (start.hour, start.minute, start.weekday()) == (18, 30, 6)
    assert (end - start).days == 7 and start <= now < end


@pytest.mark.parametrize(
    ("status_filter", "expected"),
    [
        ("open", ["pending", "under_investigation", "action_required"]),
        ("resolved", ["resolved"]),
        (None, []),
    ],
)
@pytest.mark.anyio
async def test_open_reports_filter(status_filter: str | None, expected: list[str]) -> None:
    session = AsyncMock()
    session.scalar.return_value = 0
    session.execute.return_value = SimpleNamespace(mappings=lambda: [])
    await report_repo.list_admin_reports(
        session, status_filter=status_filter, target_type=None, page=1, page_size=20
    )
    counted: Any = session.scalar.await_args.args[0].compile(dialect=postgresql.dialect())  # type: ignore[no-untyped-call]
    values = [
        item
        for value in counted.params.values()
        for item in (value if isinstance(value, list | tuple) else [value])
    ]
    assert values == expected


def test_reports_route_accepts_open_and_still_rejects_unknown_statuses() -> None:
    listed = AsyncMock(return_value=([], 0))
    with (
        patch.object(report_repo, "list_admin_reports", listed),
        TestClient(_admin_app()) as client,
    ):
        for value in ("open", "pending", "under_investigation", "action_required", "resolved"):
            assert client.get(f"/api/v1/admin/reports?status={value}").status_code == 200
            assert listed.await_args is not None
            assert listed.await_args.kwargs["status_filter"] == value
        for value in ("closed", "OPEN", ""):
            assert client.get(f"/api/v1/admin/reports?status={value}").status_code == 422


# ------------------------------------------------------------------------- CI


def test_ci_runs_t33_right_after_t32_without_a_grant_or_migration_step() -> None:
    ci = (_REPO_ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    steps = re.split(r"^      - name: ", ci, flags=re.M)
    index = next(i for i, step in enumerate(steps) if "--suite t33" in step)
    assert "--suite t32 /tmp/t32-pg-junit.xml" in steps[index - 1]
    assert "--suite t44 /tmp/t44-pg-junit.xml" in steps[index + 1]
    assert "GRANT" not in steps[index] and "alembic" not in steps[index]


def test_t33_junit_enforcement(tmp_path: Path) -> None:
    module, names = checker.EXPECTED_T33_POSTGRES_MODULE, checker.EXPECTED_T33_POSTGRES_TESTS
    source = (_API_ROOT / f"{module.replace('.', '/')}.py").read_text(encoding="utf-8")
    defined = re.findall(r"^async def (test_\w+)", source, re.M)
    assert [f"{name}[asyncio]" for name in defined] == list(names) and len(names) == 8
    env = {
        **os.environ,
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
        "TEST_DATABASE_URL": "postgresql://dormiostay_app@localhost/dormiostay_t03_test_ci",
    }
    cases = [f'<testcase classname="{module}" name="{name}"/>' for name in names]

    def suite(records: list[str]) -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}</testsuite>"

    def run(data: str, config: dict[str, str]) -> int:
        xml = tmp_path / "t33.xml"
        xml.write_text(data)
        command = [sys.executable, "scripts/check_t06_pg_junit.py", "--suite", "t33", str(xml)]
        return subprocess.run(
            command, cwd=_API_ROOT, env=config, capture_output=True, timeout=20
        ).returncode

    valid = suite(cases)
    assert run(valid, env) == 0
    skipped = valid.replace("/>", "><skipped/></testcase>", 1)
    for invalid in (suite(cases[:-1]), suite([*cases, cases[0]]), skipped, "<bad"):
        assert run(invalid, env) == 1
    assert run(valid, {**env, "T06_POSTGRES_TEST": ""}) == 1


@pytest.mark.parametrize(
    ("action", "before", "after"),
    [("review.hide", "published", "hidden"), ("review.restore", "hidden", "published")],
)
def test_review_audit_redaction(action: str, before: str, after: str) -> None:
    assert action in get_args(AuditAction)
    for value in (before, after):
        assert admin_overview_service.redact_snapshot(
            "review", {"status": value, "comment": "private", "internal_note": "private"}
        ) == {"status": value}
