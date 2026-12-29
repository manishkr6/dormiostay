"""Unit and ASGI boundary tests for T-22 listing submission and Admin moderation."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from pydantic import ValidationError

from app.api.v1 import admin_hosts, admin_properties
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.permissions import require_admin
from app.db.session import get_session, get_session_factory
from app.main import create_app
from app.schemas.host_application import AdminHostApplicationDecisionRequest
from app.schemas.property import (
    AdminPropertyModerationRequest,
    AdminPropertyVerificationRequest,
)
from app.services import email_service
from scripts.check_t06_pg_junit import validate_t22_pg_junit

pytestmark = pytest.mark.anyio


def _test_settings(*, auth_enabled: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t22-unit-test-csrf-secret-key-32bytes!",
        rate_limit_enabled=False,
    )


async def test_t22_routes_absent_when_auth_disabled() -> None:
    app = create_app(_test_settings(auth_enabled=False))
    prop_id = uuid4()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost",
    ) as client:
        for method, path in (
            ("POST", f"/api/v1/owner/properties/{prop_id}/submit"),
            ("GET", "/api/v1/admin/properties"),
            ("GET", f"/api/v1/admin/properties/{prop_id}"),
            ("PATCH", f"/api/v1/admin/properties/{prop_id}/moderation"),
            ("PATCH", f"/api/v1/admin/properties/{prop_id}/verification"),
            ("GET", "/api/v1/properties/some-slug"),
        ):
            res = await client.request(method, path)
            assert res.status_code == 404

        openapi = (await client.get("/openapi.json")).json()
        paths = openapi.get("paths", {})
        assert "/api/v1/owner/properties/{property_id}/submit" not in paths
        assert "/api/v1/admin/properties" not in paths
        assert "/api/v1/admin/properties/{property_id}/moderation" not in paths
        assert "/api/v1/admin/properties/{property_id}/verification" not in paths
        assert "/api/v1/properties/{slug}" not in paths


def test_admin_moderation_and_verification_schemas_enforce_constraints() -> None:
    # PRD §7.3 requires a recorded reason for approval.
    approved = AdminPropertyModerationRequest(
        action="approve", notes="Checklist reviewed", expected_review_version=1
    )
    assert approved.notes == "Checklist reviewed"

    # request_changes, reject, suspend require >=5 char notes
    for action in ("approve", "request_changes", "reject", "suspend"):
        with pytest.raises(ValidationError):
            AdminPropertyModerationRequest(
                action=action,
                notes="     ",
                expected_review_version=1,
            )

    # Extra/privileged fields are forbidden
    with pytest.raises(ValidationError):
        AdminPropertyModerationRequest(
            action="approve",
            expected_review_version=1,
            notes="Checklist reviewed",
            verification_status="verified",  # type: ignore[call-arg]
        )

    # Verification award allows optional reason; remove requires >=5 char reason
    award = AdminPropertyVerificationRequest(action="award", expected_review_version=2)
    assert award.reason is None
    with pytest.raises(ValidationError):
        AdminPropertyVerificationRequest(action="remove", reason="no", expected_review_version=2)


# Synthetic numbers only.
_FULL_IDS = ("123456789012", "1234 5678 9012", "1234-5678-9012")
_REASON_FIELDS = (
    ("moderation", {"action": "reject"}, "notes"),
    ("moderation", {"action": "suspend", "notes": "Photos are misleading"}, "internal_note"),
    ("verification", {"action": "remove"}, "reason"),
)


@pytest.mark.parametrize("number", _FULL_IDS)
@pytest.mark.parametrize(("route", "body", "field"), _REASON_FIELDS)
async def test_listing_decisions_refuse_a_full_aadhaar_number(
    monkeypatch: pytest.MonkeyPatch, route: str, body: dict[str, str], field: str, number: str
) -> None:
    """Refused before the service runs, with the same error as a host review and no digit in it."""
    services = [
        (admin_properties.property_service, "moderate_admin_property"),
        (admin_properties.property_service, "update_admin_property_verification"),
        (admin_hosts.host_application_service, "review_host_application"),
    ]
    calls = [AsyncMock(), AsyncMock(), AsyncMock()]
    for (service, name), call in zip(services, calls, strict=True):
        monkeypatch.setattr(service, name, call)
    app = create_app(_test_settings())
    for dependency in (require_admin, verify_csrf, get_session):
        app.dependency_overrides[dependency] = lambda: None
    text = f"The owner sent {number} by mistake"
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://localhost"
    ) as client:
        listing = await client.patch(
            f"/api/v1/admin/properties/{uuid4()}/{route}",
            json={**body, field: text, "expected_review_version": 1},
        )
        host = await client.patch(
            f"/api/v1/admin/hosts/{uuid4()}",
            json={
                "action": "reject",
                "review_notes": text,
                "expected_updated_at": datetime.now(UTC).isoformat(),
            },
        )
    for call in calls:
        call.assert_not_awaited()
    assert listing.status_code == host.status_code == 422
    error, expected = listing.json()["error"], host.json()["error"]
    assert (error["code"], error["message"]) == (expected["code"], expected["message"])
    assert list(error["fields"]) == [field]
    assert error["fields"][field] == expected["fields"]["review_notes"].replace(
        "review_notes", field
    )
    for part in (number, "1234", "5678", "9012"):
        assert part not in error["fields"][field]
        assert part not in error["message"]


@pytest.mark.parametrize(
    "text",
    [
        "Call +91 98320 12345 after 26 December 2026",
        "Submitted on 2026-12-26 at 14:30, rent 8500",
        "Reference 12345678901 has 11 digits",
        "Reference 1234567890123 has 13 digits",
        "Aadhaar ending XXXX XXXX 9012 is masked",
    ],
)
def test_listing_decisions_keep_other_numbers(text: str) -> None:
    """The same rule as a host review: only a full 12-digit number is refused."""
    assert AdminHostApplicationDecisionRequest(
        action="reject", review_notes=text, expected_updated_at=datetime.now(UTC)
    )
    moderation = AdminPropertyModerationRequest(
        action="suspend", notes=f"  {text} ", internal_note=f" {text}  ", expected_review_version=1
    )
    assert (moderation.notes, moderation.internal_note) == (text, text)
    badge = AdminPropertyVerificationRequest(
        action="remove", reason=f" {text} ", expected_review_version=1
    )
    assert badge.reason == text
    for blank in (None, "   "):
        assert (
            AdminPropertyVerificationRequest(
                action="award", reason=blank, expected_review_version=1
            ).reason
            is None
        )


async def test_t22_submit_and_admin_endpoints_reject_unauthenticated_and_missing_csrf() -> None:
    cfg = _test_settings(auth_enabled=True)
    app = create_app(cfg)

    async def _fake_get_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_session] = _fake_get_session
    app.dependency_overrides[get_session_factory] = lambda: object()
    prop_id = uuid4()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="https://localhost",
    ) as client:
        # Missing CSRF / Origin on Web write -> 403
        res_submit = await client.post(f"/api/v1/owner/properties/{prop_id}/submit")
        assert res_submit.status_code == 403

        res_mod = await client.patch(
            f"/api/v1/admin/properties/{prop_id}/moderation",
            json={"action": "approve", "expected_review_version": 1},
        )
        assert res_mod.status_code == 403

        # Unauthenticated GET on Admin queue -> 401
        res_queue = await client.get("/api/v1/admin/properties")
        assert res_queue.status_code == 401


def test_build_property_moderation_email_escapes_html_and_covers_all_decisions() -> None:
    for decision in (
        "approved",
        "changes_requested",
        "rejected",
        "suspended",
        "verification_award",
        "verification_remove",
    ):
        subject, html_body, text_body = email_service.build_property_moderation_email(
            recipient_name="Asha <Owner>",
            property_name="Green <Valley> PG",
            decision=decision,
            notes="Check <script>alert(1)</script> fire exit",
        )
        assert subject and "Green <Valley> PG" in text_body
        assert "<script>" not in html_body
        assert "&lt;script&gt;" in html_body
        assert "Asha &lt;Owner&gt;" in html_body
        assert "DormioStay Trust & Safety" in text_body


def test_t22_junit_checker_enforces_mandatory_identity(tmp_path: Path) -> None:
    xml = tmp_path / "t22.xml"
    xml.write_text(
        '<testsuites><testsuite tests="3" failures="0" errors="0" skipped="0">'
        '<testcase classname="tests.integration.test_t22_property_moderation_postgres" '
        'name="test_t22_property_moderation_rls_concurrency_and_public_visibility[asyncio]" '
        'time="0.5"/>'
        '<testcase classname="tests.integration.test_t22_property_moderation_postgres" '
        'name="test_t22_installed_moderation_triggers[asyncio]" time="0.2"/>'
        '<testcase classname="tests.integration.test_t22_property_moderation_postgres" '
        'name="test_t22_submission_requires_bound_owner_and_commits_once[asyncio]" time="0.3"/>'
        "</testsuite></testsuites>",
        encoding="utf-8",
    )
    env = {
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
        "TEST_DATABASE_URL": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_t03_test_ci",
    }
    total, verified = validate_t22_pg_junit(xml, env=env)
    assert total == 3
    assert len(verified) == 3

    # Rejects non-restricted role
    bad_env = {
        **env,
        "TEST_DATABASE_URL": "postgresql+asyncpg://neondb_owner:pw@localhost:5432/dormiostay_t03_test_ci",
    }
    with pytest.raises(ValueError, match="restricted runtime user"):
        validate_t22_pg_junit(xml, env=bad_env)

    valid = xml.read_text()
    for invalid in (
        valid.replace("<testsuites>", '<testsuites tests="99">'),
        valid.replace("</testsuite>", "<testsuite/></testsuite>"),
        valid.replace("</testsuite>", "<system-out><failure/></system-out></testsuite>"),
        valid.replace("test_t22_installed_moderation_triggers", "unknown"),
    ):
        xml.write_text(invalid)
        with pytest.raises(ValueError):
            validate_t22_pg_junit(xml, env=env)
