"""Admin email delivery status: access, the response fields and the event mapping."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from fastapi import HTTPException, Request
from fastapi.testclient import TestClient

from app.api.deps import get_current_session_and_user
from app.core.config import Settings
from app.core.permissions import require_admin
from app.db.repositories import admin_email_status_repo
from app.db.session import get_session, get_session_factory
from app.main import create_app
from app.schemas.admin_email_status import AdminEmailStatusItem, EmailRecipient
from app.services.admin_email_status_service import CATEGORY_BY_TAG, EVENT_BY_TAG

PATH = "/api/v1/admin/email-status"
NOW = datetime(2026, 12, 27, 15, 0, tzinfo=UTC)
SUMMARY = {
    "generated_at": NOW,
    "queued": 4,
    "sending": 0,
    "accepted_by_provider": 1,
    "delivered": 7,
    "failed": 2,
    "delivered_24h": 3,
    "failed_24h": 1,
    "oldest_queued_at": NOW,
    "stale_queued": 4,
}


def _row(**values: Any) -> dict[str, Any]:
    return {
        "id": uuid4(),
        "status": "queued",
        "tags": ["auth", "verification"],
        "attempts": 0,
        "max_attempts": 5,
        "created_at": NOW,
        "send_after": NOW,
        "sent_at": None,
        "delivered_at": None,
        "failed_at": None,
        "email": "pema@example.com",
        "full_name": "Pema Lhamo",
        "role": "tenant",
        "avatar_url": "https://res.cloudinary.com/demo/a.jpg",
        "error_code": None,
        **values,
    }


def _client(*, role: str | None = "admin", mfa: bool = True) -> TestClient:
    settings = Settings.model_validate(
        {
            "app_env": "development",
            "database_url": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
            "frontend_origin": "http://localhost:5173",
            "auth_endpoints_enabled": True,
            "csrf_secret_key": "k9vP2mX7qL4nR8wZ1cB5tY3hJ6fN0dG8",
        }
    )
    app = create_app(settings)

    async def fake_session() -> Any:
        yield AsyncMock()

    def identity(request: Request) -> Any:
        if role is None:
            raise HTTPException(401)
        request.state.auth_transport = "web"
        user = SimpleNamespace(id=uuid4(), role=role, status="active", email_verified_at=NOW)
        return SimpleNamespace(id=uuid4(), mfa_verified_at=NOW if mfa else None), user

    app.dependency_overrides[get_session] = fake_session
    app.dependency_overrides[get_session_factory] = lambda: lambda: AsyncMock()
    app.dependency_overrides[get_current_session_and_user] = identity
    if role == "admin" and mfa:
        # The accepted case also locks a stored session, which only the PostgreSQL test has.
        app.dependency_overrides[require_admin] = lambda: SimpleNamespace(id=uuid4())
    return TestClient(app)


def _repo(*rows: dict[str, Any]) -> Any:
    result = (list(rows), len(rows), SUMMARY, [0] * 24)
    return patch.object(
        admin_email_status_repo, "read_email_status", AsyncMock(return_value=result)
    )


@pytest.mark.parametrize(
    ("role", "mfa", "status"),
    [(None, True, 401), ("tenant", True, 403), ("owner", True, 403), ("admin", False, 403)],
)
def test_only_an_admin_with_mfa_reaches_the_outbox(
    role: str | None, mfa: bool, status: int
) -> None:
    with _repo(_row()) as read, _client(role=role, mfa=mfa) as client:
        assert client.get(PATH).status_code == status
    read.assert_not_awaited()


def test_response_is_uncached_and_has_only_the_safe_fields() -> None:
    # Even a query that returned more would not leak it: each field is copied by name.
    extra = {"subject": "LEAK", "html_content": "LEAK", "last_error": "LEAK", "metadata": "LEAK"}
    with _repo(_row(**extra, password_hash="LEAK")), _client() as client:
        response = client.get(PATH)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store, no-cache, must-revalidate"
    assert "LEAK" not in response.text
    body = response.json()
    assert set(body) == {"items", "total", "limit", "offset", "summary", "generated_at"}
    assert set(body["items"][0]) == {
        "id",
        "recipient",
        "event_type",
        "event_label",
        "category",
        "status",
        "attempts",
        "max_attempts",
        "error_code",
        "created_at",
        "send_after",
        "sent_at",
        "delivered_at",
        "failed_at",
    }
    assert set(body["items"][0]["recipient"]) == {"email", "full_name", "role", "avatar_url"}
    assert body["summary"]["counts"]["queued"] == 4


def test_no_response_field_is_sensitive() -> None:
    names = {*AdminEmailStatusItem.model_fields, *EmailRecipient.model_fields}
    banned = re.compile(r"body|subject|html|text|token|link|password|totp|metadata|header|last_err")
    assert not [name for name in names if banned.search(name)]


def test_the_query_never_selects_message_content() -> None:
    source = Path(admin_email_status_repo.__file__).read_text(encoding="utf-8")
    for column in (
        "html_content",
        "text_content",
        "o.subject",
        "o.metadata",
        "password_hash",
        "o.*",
    ):
        assert column not in source
    # The raw error is only ever compared, never returned.
    assert "o.last_error," not in source
    assert "o.last_error AS" not in source


@pytest.mark.parametrize(
    ("tags", "event_type", "category"),
    [
        (["auth", "password_reset"], "password_reset", "auth"),
        (["owner_account", "owner_reactivate"], "account_reactivated", "account"),
        (["host-application", "submitted"], "host_application_submitted", "host_application"),
        (["visit"], "other", "visit"),
        (["https://x.test/?token=abc", "abc"], "other", "other"),
        ([], "other", "other"),
        (None, "other", "other"),
    ],
)
def test_events_come_from_a_fixed_list(tags: Any, event_type: str, category: str) -> None:
    with _repo(_row(tags=tags)), _client() as client:
        item = client.get(PATH).json()["items"][0]
    assert (item["event_type"], item["category"]) == (event_type, category)
    assert "abc" not in str(item["event_label"])


@pytest.mark.parametrize("url", ["http://plain.test/a.jpg", "javascript:alert(1)", "", None])
def test_only_https_avatars_are_returned(url: str | None) -> None:
    with _repo(_row(avatar_url=url)), _client() as client:
        assert client.get(PATH).json()["items"][0]["recipient"]["avatar_url"] is None


def test_filters_reach_the_query() -> None:
    with _repo() as read, _client() as client:
        params = {"status": "failed", "category": "auth", "q": " Password ", "offset": "20"}
        assert client.get(PATH, params=params).status_code == 200
        sent = read.await_args.kwargs
        assert (sent["status"], sent["search"], sent["offset"]) == ("failed", "Password", 20)
        assert (sent["category_tags"], sent["exclude_category"]) == (["auth"], False)
        assert sent["search_event_tags"] == ["password_reset"]
        client.get(PATH, params={"category": "other", "q": "  "})
        sent = read.await_args.kwargs
        assert (sent["category_tags"], sent["exclude_category"]) == (list(CATEGORY_BY_TAG), True)
        assert (sent["search"], sent["search_event_tags"]) == (None, [])


@pytest.mark.parametrize("query", ["status=lost", "category=visits", "q=" + "x" * 101, "limit=51"])
def test_invalid_filters_are_rejected(query: str) -> None:
    with _repo() as read, _client() as client:
        assert client.get(f"{PATH}?{query}").status_code == 422
    read.assert_not_awaited()


def test_every_literal_tag_the_code_queues_is_known() -> None:
    known = {*CATEGORY_BY_TAG, *EVENT_BY_TAG}
    services = Path(__file__).parents[2] / "app/services"
    found: set[str] = set()
    for path in services.glob("*.py"):
        for tags in re.findall(r"\btags=\[([^\]]+)\]", path.read_text(encoding="utf-8")):
            found |= set(re.findall(r'(?<!f)"([a-z_-]+)"', tags))
    assert {"auth", "verification", "visit", "property_moderation"} <= found
    assert found <= known
