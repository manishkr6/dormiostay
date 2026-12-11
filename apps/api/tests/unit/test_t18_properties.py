"""Unit and ASGI security tests for T-18 Owner property APIs and public projections."""

from __future__ import annotations

import hashlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl, ValidationError

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.db.session import get_session, get_session_factory
from app.main import create_app
from app.schemas.property import (
    OwnerPropertyDetailResponse,
    PropertyCreateRequest,
    PropertyLocationRequest,
    PublicPropertyDetailResponse,
    PublicPropertyLocationResponse,
    RoomConfigurationCreateRequest,
)
from app.services import property_service
from scripts.check_t06_pg_junit import (
    EXPECTED_T18_POSTGRES_MODULE,
    EXPECTED_T18_POSTGRES_TESTS,
    validate_t18_pg_junit,
)


def _settings(*, auth_enabled: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t18-unit-test-csrf-secret-key-at-least-32-chars",
        rate_limit_enabled=False,
    )


def test_property_schemas_validate_bounds_and_forbid_privileged_fields() -> None:
    cat_id = uuid4()
    loc_id = uuid4()

    with pytest.raises(ValidationError):
        PropertyCreateRequest.model_validate(
            {
                "name": "Valid PG Name",
                "category_id": cat_id,
                "owner_id": uuid4(),
            }
        )

    with pytest.raises(ValidationError):
        PropertyCreateRequest.model_validate(
            {
                "name": "Valid PG Name",
                "category_id": cat_id,
                "status": "approved",
            }
        )

    invalid_rent_payload: dict[str, object] = {
        "sharing_type": "double",
        "monthly_rent": 0,
        "total_beds": 4,
        "available_beds": 2,
    }
    with pytest.raises(ValidationError):
        RoomConfigurationCreateRequest.model_validate(invalid_rent_payload)

    invalid_beds_payload: dict[str, object] = {
        "sharing_type": "double",
        "monthly_rent": 6000,
        "total_beds": 4,
        "available_beds": 5,
    }
    with pytest.raises(ValidationError):
        RoomConfigurationCreateRequest.model_validate(invalid_beds_payload)

    invalid_lat_payload: dict[str, object] = {
        "location_id": loc_id,
        "private_full_address": "House 12, Tadong",
        "public_address_text": "Tadong, Gangtok",
        "latitude": 95.0,
        "longitude": 88.6,
    }
    with pytest.raises(ValidationError):
        PropertyLocationRequest.model_validate(invalid_lat_payload)

    partial_pub_coords_payload: dict[str, object] = {
        "location_id": loc_id,
        "private_full_address": "House 12, Tadong",
        "public_address_text": "Tadong, Gangtok",
        "latitude": 27.33,
        "longitude": 88.61,
        "public_latitude": 27.34,
    }
    with pytest.raises(ValidationError):
        PropertyLocationRequest.model_validate(partial_pub_coords_payload)


def test_public_coordinate_resolution_and_projection_hide_private_fields() -> None:
    req_approx = PropertyLocationRequest(
        location_id=uuid4(),
        private_full_address="Secret Door 42, Near Hospital, Tadong",
        public_address_text="Tadong, Gangtok",
        latitude=27.318456,
        longitude=88.602345,
        show_exact_location=False,
    )
    pub_lat, pub_lon = property_service._resolve_public_coordinates(req_approx)
    assert (pub_lat, pub_lon) != (req_approx.latitude, req_approx.longitude)
    assert -90.0 <= pub_lat <= 90.0
    assert -180.0 <= pub_lon <= 180.0

    req_exact = PropertyLocationRequest(
        location_id=uuid4(),
        private_full_address="Secret Door 42, Near Hospital, Tadong",
        public_address_text="Tadong, Gangtok",
        latitude=27.318456,
        longitude=88.602345,
        show_exact_location=True,
    )
    assert property_service._resolve_public_coordinates(req_exact) == (27.318456, 88.602345)

    for lat, lon in ((90.0, 180.0), (-90.0, -180.0), (0.0, 0.0)):
        rounded = req_approx.model_copy(update={"latitude": lat, "longitude": lon})
        assert property_service._resolve_public_coordinates(rounded) != (lat, lon)
    assert property_service._resolve_public_coordinates(
        req_exact.model_copy(update={"public_latitude": 0.0, "public_longitude": 0.0})
    ) == (req_exact.latitude, req_exact.longitude)
    with pytest.raises(ValidationError):
        PropertyLocationRequest.model_validate(
            {
                **req_approx.model_dump(),
                "public_address_text": req_approx.private_full_address,
            }
        )

    assert "private_full_address" not in PublicPropertyLocationResponse.model_fields
    assert "latitude" not in PublicPropertyLocationResponse.model_fields
    assert "longitude" not in PublicPropertyLocationResponse.model_fields
    assert "owner_id" not in PublicPropertyDetailResponse.model_fields
    assert "status" not in PublicPropertyDetailResponse.model_fields


def test_owner_properties_routes_absent_when_auth_disabled() -> None:
    app = create_app(_settings(auth_enabled=False))
    with TestClient(app) as client:
        assert client.get("/api/v1/owner/properties").status_code == 404
        assert client.post("/api/v1/owner/properties", json={}).status_code == 404
        openapi = client.get("/openapi.json").json()
        assert "/api/v1/owner/properties" not in openapi.get("paths", {})


def _make_owner_detail(owner_id: object) -> OwnerPropertyDetailResponse:
    now = datetime.now(UTC)
    return OwnerPropertyDetailResponse(
        id=uuid4(),
        owner_id=owner_id,  # type: ignore[arg-type]
        name="Sunrise Student PG",
        slug="sunrise-student-pg",
        category_id=uuid4(),
        description="Quiet rooms",
        gender_policy="boys",
        food_policy="included",
        visitor_policy="allowed_daytime",
        curfew_time="22:00",
        smoking_policy="not_allowed",
        status="draft",
        verification_status="unverified",
        published_at=None,
        last_availability_update_at=None,
        view_count=0,
        created_at=now,
        updated_at=now,
        location=None,
        rooms=[],
        images=[],
        amenity_ids=[],
    )


def test_owner_properties_enforce_transport_csrf_and_role(monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = _settings(auth_enabled=True)
    app = create_app(cfg)
    owner_id = uuid4()
    tenant_id = uuid4()
    raw_token = "t18-valid-session-token-with-sufficient-entropy-0001"
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()

    active_owner = SimpleNamespace(
        id=owner_id,
        email="owner@dormiostay.test",
        role="owner",
        status="active",
        email_verified_at=datetime.now(UTC),
    )
    active_tenant = SimpleNamespace(
        id=tenant_id,
        email="tenant@dormiostay.test",
        role="tenant",
        status="active",
        email_verified_at=datetime.now(UTC),
    )
    valid_session = SimpleNamespace(
        id=uuid4(),
        user_id=owner_id,
        token_hash=token_hash,
        revoked_at=None,
        expires_at=datetime.now(UTC) + timedelta(hours=1),
        last_seen_at=datetime.now(UTC),
    )

    current_identity: dict[str, object] = {"user": active_owner}

    async def _fake_get_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    @asynccontextmanager
    async def _fake_verified_tx(*_args: object, **_kwargs: object) -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    async def _fake_validate_session(**_kwargs: object) -> tuple[object, object]:
        return valid_session, current_identity["user"]

    monkeypatch.setattr("app.api.deps.verified_transaction", _fake_verified_tx)
    monkeypatch.setattr("app.core.csrf.verified_transaction", _fake_verified_tx)
    monkeypatch.setattr("app.services.auth_service.validate_session", _fake_validate_session)
    monkeypatch.setattr("app.core.permissions.is_owner_approved", AsyncMock(return_value=True))
    monkeypatch.setattr(
        property_service,
        "create_property_draft",
        AsyncMock(return_value=_make_owner_detail(owner_id)),
    )

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_session] = _fake_get_session
    app.dependency_overrides[get_session_factory] = lambda: object()

    payload = {"name": "Sunrise Student PG", "category_id": str(uuid4())}
    with TestClient(app, base_url="https://testserver") as client:
        # Web cookie write without CSRF fails closed
        csrf_missing = client.post(
            "/api/v1/owner/properties",
            json=payload,
            cookies={cfg.session_cookie_name: raw_token},
            headers={"Origin": "http://localhost:5173"},
        )
        assert csrf_missing.status_code == 403

        # Web cookie write with valid CSRF + Origin succeeds
        csrf_token = generate_session_csrf_token(
            token_hash,
            get_csrf_signing_key(cfg),
        )
        web_ok = client.post(
            "/api/v1/owner/properties",
            json=payload,
            cookies={cfg.session_cookie_name: raw_token},
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_token},
        )
        assert web_ok.status_code == 201

        # Native Bearer write succeeds without CSRF
        native_ok = client.post(
            "/api/v1/owner/properties",
            json=payload,
            headers={"Authorization": f"Bearer {raw_token}"},
        )
        assert native_ok.status_code == 201

        # Mixed cookie + Bearer rejected
        mixed = client.post(
            "/api/v1/owner/properties",
            json=payload,
            cookies={cfg.session_cookie_name: raw_token},
            headers={"Authorization": f"Bearer {raw_token}"},
        )
        assert mixed.status_code == 400

        # Tenant role denied
        current_identity["user"] = active_tenant
        tenant_denied = client.post(
            "/api/v1/owner/properties",
            json=payload,
            headers={"Authorization": f"Bearer {raw_token}"},
        )
        assert tenant_denied.status_code == 403


def test_t18_junit_checker_enforces_mandatory_identities(tmp_path: Path) -> None:
    xml_path = tmp_path / "t18.xml"
    cases = "\n".join(
        f'    <testcase classname="{EXPECTED_T18_POSTGRES_MODULE}" name="{name}" time="0.1"/>'
        for name in EXPECTED_T18_POSTGRES_TESTS
    )
    xml_path.write_text(
        f'<?xml version="1.0" encoding="utf-8"?>\n'
        f'<testsuites><testsuite name="pytest" tests="{len(EXPECTED_T18_POSTGRES_TESTS)}" '
        f'errors="0" failures="0" skipped="0">\n{cases}\n</testsuite></testsuites>\n',
        encoding="utf-8",
    )
    env = {
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
        "TEST_DATABASE_URL": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_t03_test_ci",
    }
    total, verified = validate_t18_pg_junit(xml_path, env=env)
    assert total == len(EXPECTED_T18_POSTGRES_TESTS)
    assert verified == list(EXPECTED_T18_POSTGRES_TESTS)

    bad_env = {
        **env,
        "TEST_DATABASE_URL": "postgresql+asyncpg://neondb_owner:pw@localhost:5432/dormiostay_t03_test_ci",
    }
    with pytest.raises(ValueError, match="restricted runtime user"):
        validate_t18_pg_junit(xml_path, env=bad_env)

    valid = xml_path.read_text()
    for malformed in (
        valid.replace("</testsuites>", "<testsuite><testsuite/></testsuite></testsuites>"),
        valid.replace("<testsuites>", '<testsuites failures="1">'),
        valid.replace("</testsuite>", "<extra><testcase/></extra></testsuite>"),
    ):
        xml_path.write_text(malformed)
        with pytest.raises(ValueError):
            validate_t18_pg_junit(xml_path, env=env)
