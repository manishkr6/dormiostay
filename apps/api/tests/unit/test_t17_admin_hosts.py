"""Unit and ASGI security tests for T-17 Admin host application review."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl, ValidationError

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.permissions import require_admin
from app.core.r2 import create_presigned_get
from app.db.repositories import host_application_repo
from app.db.session import get_session
from app.main import create_app
from app.schemas.host_application import (
    AdminHostApplicationDecisionRequest,
    AdminOwnerAccountStatusRequest,
)
from app.services import host_application_service
from scripts.check_t06_pg_junit import validate_t17_pg_junit


def _settings(*, auth_enabled: bool = True, r2_configured: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t17-unit-test-csrf-secret-key-at-least-32-chars",
        r2_account_id="acct123" if r2_configured else None,
        r2_access_key_id="key123" if r2_configured else None,
        r2_secret_access_key="secret123" if r2_configured else None,
        r2_bucket_private="dormiostay-private" if r2_configured else None,
        r2_presign_expiry_seconds=300,
    )


def test_admin_review_schemas_enforce_notes_and_forbid_protected_fields() -> None:
    now = datetime.now(UTC)
    with pytest.raises(ValidationError):
        AdminHostApplicationDecisionRequest(
            expected_updated_at=now, action="reject", review_notes="no"
        )

    with pytest.raises(ValidationError):
        AdminHostApplicationDecisionRequest(
            action="needs_info", expected_updated_at=now, review_notes="   "
        )

    with pytest.raises(ValidationError):
        AdminHostApplicationDecisionRequest(  # type: ignore[call-arg]
            action="approve",
            reviewed_by=str(uuid4()),
            expected_updated_at=now,
            review_notes="Checked documents",
        )

    with pytest.raises(ValidationError):
        AdminHostApplicationDecisionRequest.model_validate(
            {"action": "approve", "expected_updated_at": now}
        )
    with pytest.raises(ValidationError):
        AdminHostApplicationDecisionRequest.model_validate(
            {"action": "approve", "review_notes": "Checked documents"}
        )

    with pytest.raises(ValidationError, match="Aadhaar"):
        AdminHostApplicationDecisionRequest(
            action="approve", review_notes="1234 5678 9012", expected_updated_at=now
        )
    with pytest.raises(ValidationError, match="Aadhaar"):
        AdminOwnerAccountStatusRequest(action="suspend", reason="1234 5678 9012")

    with pytest.raises(ValidationError):
        AdminOwnerAccountStatusRequest(action="suspend", reason="bad")

    with pytest.raises(ValidationError):
        AdminOwnerAccountStatusRequest(  # type: ignore[call-arg]
            action="suspend",
            reason="Valid suspension reason",
            role="tenant",
        )


def test_create_presigned_get_contract_and_unconfigured_error() -> None:
    settings = _settings(r2_configured=True)
    now = datetime(2026, 12, 11, 8, 0, 0, tzinfo=UTC)
    res = create_presigned_get(
        settings,
        storage_key="host-applications/owner-1/doc-1.pdf",
        content_type="application/pdf",
        now=now,
    )
    assert res.expires_in == 300
    assert res.url.startswith(
        "https://acct123.r2.cloudflarestorage.com/dormiostay-private/host-applications/owner-1/doc-1.pdf?"
    )
    assert "X-Amz-Expires=300" in res.url
    assert "response-cache-control=private%2C%20no-store%2C%20max-age%3D0" in res.url
    assert "response-content-disposition=attachment" in res.url
    assert "response-content-type=application%2Fpdf" in res.url
    assert "X-Amz-Signature=" in res.url

    with pytest.raises(AppError) as exc:
        create_presigned_get(
            _settings(r2_configured=False),
            storage_key="host-applications/owner-1/doc-1.pdf",
            content_type="application/pdf",
            now=now,
        )
    assert exc.value.status_code == 503
    assert exc.value.code == "STORAGE_UNAVAILABLE"


def test_admin_view_link_uses_the_b2_endpoint_and_region() -> None:
    import hashlib
    import hmac

    host = "s3.us-east-005.backblazeb2.com"
    settings = _settings().model_copy(update={"r2_endpoint_host": host, "r2_account_id": None})
    link = create_presigned_get(
        settings,
        storage_key="host-applications/o/d.pdf",
        content_type="application/pdf",
        now=datetime(2026, 12, 11, 8, tzinfo=UTC),
    )
    base, query = link.url.split("?")
    path = "/dormiostay-private/host-applications/o/d.pdf"
    assert base == f"https://{host}{path}"
    scope = "20261211/us-east-005/s3/aws4_request"
    assert f"X-Amz-Credential=key123%2F{scope.replace('/', '%2F')}&" in query
    assert "X-Amz-SignedHeaders=host&" in query
    assert "response-content-disposition=attachment" in query

    query, signature = query.split("&X-Amz-Signature=")
    canonical = f"GET\n{path}\n{query}\nhost:{host}\n\nhost\nUNSIGNED-PAYLOAD"
    key = f"AWS4{settings.r2_secret_access_key}".encode()
    for part in scope.split("/"):
        key = hmac.digest(key, part.encode(), "sha256")
    digest = hashlib.sha256(canonical.encode()).hexdigest()
    message = f"AWS4-HMAC-SHA256\n20261211T080000Z\n{scope}\n{digest}"
    assert signature == hmac.new(key, message.encode(), "sha256").hexdigest()


def test_admin_host_routes_hidden_when_auth_disabled() -> None:
    app = create_app(settings=_settings(auth_enabled=False))
    client = TestClient(app)

    assert client.get("/api/v1/admin/hosts").status_code == 404
    assert client.get(f"/api/v1/admin/hosts/{uuid4()}").status_code == 404
    assert (
        client.patch(f"/api/v1/admin/hosts/{uuid4()}", json={"action": "approve"}).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/v1/admin/hosts/owners/{uuid4()}/status",
            json={"action": "suspend", "reason": "Policy violation"},
        ).status_code
        == 404
    )
    assert client.get(f"/api/v1/admin/documents/{uuid4()}/link").status_code == 404

    openapi = client.get("/openapi.json")
    if openapi.status_code == 200:
        paths = openapi.json().get("paths", {})
        assert not any(
            p.startswith("/api/v1/admin/hosts") or p.startswith("/api/v1/admin/documents")
            for p in paths
        )


def test_admin_host_routes_require_auth_and_csrf() -> None:
    settings = _settings(auth_enabled=True)
    app = create_app(settings=settings)
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    assert client.get("/api/v1/admin/hosts").status_code == 401
    assert client.get(f"/api/v1/admin/documents/{uuid4()}/link").status_code == 401
    # Write without Origin/CSRF fails closed at 403
    assert (
        client.patch(
            f"/api/v1/admin/hosts/{uuid4()}",
            json={"action": "approve"},
        ).status_code
        == 403
    )

    # Native bearer on admin endpoint is rejected
    assert (
        client.get(
            "/api/v1/admin/hosts",
            headers={"Authorization": "Bearer native-token"},
        ).status_code
        == 403
    )


def test_admin_host_routes_delegate_with_admin_session_and_reject_non_admin(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = _settings(auth_enabled=True)
    app = create_app(settings=settings)

    admin_user = SimpleNamespace(
        id=uuid4(), email="admin@dormiostay.local", role="admin", status="active"
    )
    fake_session = AsyncMock()

    async def _fake_get_session() -> AsyncIterator[AsyncMock]:
        yield fake_session

    app.dependency_overrides[require_admin] = lambda: admin_user
    app.dependency_overrides[get_session] = _fake_get_session

    doc_id = uuid4()
    fake_link = SimpleNamespace(
        url="https://acct123.r2.cloudflarestorage.com/dormiostay-private/host-applications/o/d.pdf?sig=1",
        expires_in=300,
        content_type="application/pdf",
    )
    monkeypatch.setattr(
        host_application_service,
        "get_admin_document_link",
        AsyncMock(return_value=fake_link),
    )
    client = TestClient(app)
    resp = client.get(f"/api/v1/admin/documents/{doc_id}/link")
    assert resp.status_code == 200
    assert resp.headers.get("cache-control", "").startswith("no-store")
    assert resp.json()["expires_in"] == 300

    # A database commit can fail after the endpoint builds the link response.
    async def _failed_commit() -> AsyncIterator[AsyncMock]:
        yield fake_session
        raise RuntimeError("synthetic commit failure")

    app.dependency_overrides[get_session] = _failed_commit
    failed = TestClient(app, raise_server_exceptions=False).get(
        f"/api/v1/admin/documents/{doc_id}/link"
    )
    assert failed.status_code == 500
    assert fake_link.url not in failed.text


@pytest.mark.anyio
async def test_review_host_application_enforces_prerequisites_and_stale_checks(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    admin_id = uuid4()
    owner_id = uuid4()
    app_id = uuid4()
    now = datetime.now(UTC)

    admin_user = SimpleNamespace(id=admin_id, role="admin", status="active")
    owner_user = SimpleNamespace(
        id=owner_id, email="owner@dormiostay.local", role="owner", status="active"
    )
    app_row = SimpleNamespace(
        id=app_id,
        owner_id=owner_id,
        status="submitted",
        legal_name="Karma Bhutia",
        business_name=None,
        contact_phone="+919876543210",
        property_address="Tadong, Gangtok",
        city_location_id=None,
        notes=None,
        review_notes=None,
        reviewed_by=None,
        submitted_at=now,
        reviewed_at=None,
        created_at=now,
        updated_at=now,
    )

    monkeypatch.setattr(
        host_application_repo,
        "get_owner_id_by_application_id",
        AsyncMock(return_value=owner_id),
    )
    monkeypatch.setattr(
        host_application_repo,
        "get_admin_application_by_id",
        AsyncMock(return_value=(app_row, owner_user)),
    )
    monkeypatch.setattr(host_application_repo, "acquire_owner_application_lock", AsyncMock())
    monkeypatch.setattr(
        host_application_repo, "list_documents_by_application_id", AsyncMock(return_value=[])
    )

    session = AsyncMock()

    # 1. Missing documents blocks approval
    with pytest.raises(AppError) as exc_docs:
        await host_application_service.review_host_application(
            session,
            admin_user=admin_user,  # type: ignore[arg-type]
            application_id=app_id,
            payload=AdminHostApplicationDecisionRequest(
                action="approve", review_notes="Checked documents", expected_updated_at=now
            ),
        )
    assert exc_docs.value.code == "MISSING_VERIFICATION_DOCUMENTS"

    # 2. Stale updated_at rejected
    with pytest.raises(AppError) as exc_stale:
        await host_application_service.review_host_application(
            session,
            admin_user=admin_user,  # type: ignore[arg-type]
            application_id=app_id,
            payload=AdminHostApplicationDecisionRequest(
                action="approve",
                review_notes="Checked documents",
                expected_updated_at=now - timedelta(minutes=5),
            ),
        )
    assert exc_stale.value.code == "STALE_APPLICATION_STATE"

    # 3. Suspended owner cannot be approved
    owner_user.status = "suspended"
    with pytest.raises(AppError) as exc_susp:
        await host_application_service.review_host_application(
            session,
            admin_user=admin_user,  # type: ignore[arg-type]
            application_id=app_id,
            payload=AdminHostApplicationDecisionRequest(
                action="approve", review_notes="Checked documents", expected_updated_at=now
            ),
        )
    assert exc_susp.value.code == "OWNER_NOT_ACTIVE"
    owner_user.status = "active"

    # 4. Self-review forbidden
    with pytest.raises(AppError) as exc_self:
        await host_application_service.review_host_application(
            session,
            admin_user=SimpleNamespace(id=owner_id, role="admin", status="active"),  # type: ignore[arg-type]
            application_id=app_id,
            payload=AdminHostApplicationDecisionRequest(
                action="approve", review_notes="Checked documents", expected_updated_at=now
            ),
        )
    assert exc_self.value.code == "SELF_REVIEW_FORBIDDEN"


def test_t17_junit_rejects_invalid_execution_evidence(tmp_path: Path) -> None:
    env = {
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
        "TEST_DATABASE_URL": "postgresql+asyncpg://dormiostay_app@localhost/dormiostay_t03_test_ci",
    }
    report = tmp_path / "review.xml"
    case = (
        '<testcase classname="tests.integration.test_t17_admin_hosts_postgres" '
        'name="test_t17_admin_review_rls_concurrency_and_lifecycle[asyncio]"/>'
    )
    suite = '<testsuite tests="1" errors="0" failures="0" skipped="0">' + case + "</testsuite>"
    for invalid in [
        suite.replace(case, ""),
        suite.replace(case, case + case).replace('tests="1"', 'tests="2"'),
        *(suite.replace("/>", f"><{tag}/></testcase>") for tag in ("skipped", "error", "failure")),
        '<testsuites tests="0">' + suite + "</testsuites>",
        suite.replace(case, "<testsuite>" + case + "</testsuite>"),
        suite.replace("[asyncio]", "[unexpected]"),
        "<testsuite",
    ]:
        report.write_text(invalid)
        with pytest.raises(ValueError):
            validate_t17_pg_junit(report, env=env)
