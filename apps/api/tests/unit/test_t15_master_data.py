"""Unit tests for T-15 master data schemas, hierarchy validation, auth/CSRF, and OpenAPI."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.errors import AppError
from app.db.models import Amenity, Institution, Location, PropertyCategory
from app.db.repositories import master_data_repo
from app.main import create_app
from app.schemas.master_data import (
    AmenityCreateRequest,
    InstitutionCreateRequest,
    LocationCreateRequest,
    LocationUpdateRequest,
    PropertyCategoryCreateRequest,
    PropertyCategoryUpdateRequest,
)
from app.services import master_data_service


def _settings(*, auth_enabled: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t15-unit-csrf-secret-key-at-least-32-chars",
        rate_limit_enabled=False,
    )


def test_location_schema_rejects_half_coordinates_and_country_parent() -> None:
    with pytest.raises(ValueError, match="both be provided"):
        LocationCreateRequest(name="Gangtok", type="city", latitude=27.33)
    with pytest.raises(ValueError, match="cannot have a parent_id"):
        LocationCreateRequest(name="India", type="country", parent_id=uuid4())
    with pytest.raises(ValueError, match="cannot be blank"):
        LocationCreateRequest(name="   ", type="city")
    with pytest.raises(ValueError, match="Extra inputs are not permitted"):
        LocationCreateRequest(name="Gangtok", type="city", extra_field="nope")  # type: ignore[call-arg]


def test_location_update_rejects_empty_and_cleans_aliases() -> None:
    with pytest.raises(ValueError, match="At least one field"):
        LocationUpdateRequest()
    req = LocationCreateRequest(
        name="  MG   Marg ",
        type="neighbourhood",
        aliases=["M.G. Marg", "  m.g. marg ", ""],
    )
    assert req.name == "MG Marg"
    assert req.aliases == ["M.G. Marg"]


def test_institution_amenity_category_schema_validation() -> None:
    with pytest.raises(ValueError, match="both be provided"):
        InstitutionCreateRequest(name="ICFAI", location_id=uuid4(), longitude=88.61)
    am = AmenityCreateRequest(name="  Wi-Fi ", icon="  wifi ")
    assert am.name == "Wi-Fi"
    assert am.icon == "wifi"
    cat = PropertyCategoryCreateRequest(name=" Boys   PG ")
    assert cat.name == "Boys PG"


def test_disabled_auth_hides_admin_master_data_routes_but_keeps_public_reads() -> None:
    app = create_app(_settings(auth_enabled=False))
    with TestClient(app) as client:
        paths = client.get("/openapi.json").json()["paths"]
        assert "/api/v1/locations" in paths
        assert "/api/v1/institutions" in paths
        assert "/api/v1/amenities" in paths
        assert "/api/v1/property-categories" in paths
        assert not any("admin" in p for p in paths)


@pytest.mark.anyio
async def test_service_rejects_self_parent_invalid_level_and_cycles(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    loc_a = uuid4()
    loc_b = uuid4()
    fake_session = SimpleNamespace(
        execute=AsyncMock(),
        add=lambda _obj: None,
        flush=AsyncMock(),
        refresh=AsyncMock(),
    )

    nodes = {
        loc_a: SimpleNamespace(
            id=loc_a,
            name="Gangtok",
            type="city",
            parent_id=loc_b,
            latitude=None,
            longitude=None,
            aliases=[],
            display_order=1,
            is_active=True,
        ),
        loc_b: SimpleNamespace(
            id=loc_b,
            name="Tadong",
            type="neighbourhood",
            parent_id=loc_a,
            latitude=None,
            longitude=None,
            aliases=[],
            display_order=1,
            is_active=True,
        ),
    }

    async def fake_get_loc(_s: object, lid: object, *, for_update: bool = False) -> object:
        _ = for_update
        return nodes.get(lid)  # type: ignore[arg-type]

    monkeypatch.setattr(master_data_repo, "get_location_by_id", fake_get_loc)

    # Self-parenting
    with pytest.raises(AppError) as self_err:
        await master_data_service.update_location(
            fake_session,  # type: ignore[arg-type]
            actor_id=uuid4(),
            location_id=loc_a,
            payload=LocationUpdateRequest(parent_id=loc_a),
            ip="127.0.0.1",
        )
    assert self_err.value.code == "INVALID_LOCATION_HIERARCHY"

    # Parent type lower than child type (neighbourhood -> city)
    with pytest.raises(AppError) as level_err:
        await master_data_service.update_location(
            fake_session,  # type: ignore[arg-type]
            actor_id=uuid4(),
            location_id=loc_a,
            payload=LocationUpdateRequest(parent_id=loc_b),
            ip="127.0.0.1",
        )
    assert level_err.value.code == "INVALID_LOCATION_HIERARCHY"

    # Circular hierarchy when types are equal/valid in a malformed chain
    nodes[loc_b].type = "district"
    with pytest.raises(AppError) as cycle_err:
        await master_data_service.update_location(
            fake_session,  # type: ignore[arg-type]
            actor_id=uuid4(),
            location_id=loc_a,
            payload=LocationUpdateRequest(parent_id=loc_b),
            ip="127.0.0.1",
        )
    assert cycle_err.value.code == "CIRCULAR_LOCATION_HIERARCHY"


@pytest.mark.anyio
async def test_service_soft_deactivate_emits_audit_action(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    cat_id = uuid4()
    actor_id = uuid4()
    now = datetime.now(UTC)
    row = PropertyCategory(
        id=cat_id, name="Girls PG", is_active=True, created_at=now, updated_at=now
    )
    audits: list[dict[str, object]] = []

    fake_session = SimpleNamespace(execute=AsyncMock(), flush=AsyncMock(), refresh=AsyncMock())
    monkeypatch.setattr(
        master_data_repo,
        "get_property_category_by_id",
        AsyncMock(return_value=row),
    )
    monkeypatch.setattr(
        master_data_repo,
        "find_duplicate_property_category",
        AsyncMock(return_value=None),
    )

    async def capture_audit(_s: object, **kwargs: object) -> None:
        audits.append(kwargs)

    monkeypatch.setattr(master_data_repo, "append_master_data_audit", capture_audit)

    updated = await master_data_service.update_property_category(
        fake_session,  # type: ignore[arg-type]
        actor_id=actor_id,
        category_id=cat_id,
        payload=PropertyCategoryUpdateRequest(is_active=False),
        ip="127.0.0.1",
    )
    assert updated.is_active is False
    assert len(audits) == 1
    assert audits[0]["action"] == "property_category.deactivate"
    assert audits[0]["before"] == {"id": str(cat_id), "name": "Girls PG", "is_active": True}
    assert audits[0]["after"] == {"id": str(cat_id), "name": "Girls PG", "is_active": False}


def test_public_models_map_correctly() -> None:
    now = datetime.now(UTC)
    loc = Location(
        id=uuid4(),
        name="Tadong",
        type="neighbourhood",
        parent_id=None,
        latitude=None,
        longitude=None,
        aliases=["5th Mile"],
        is_active=True,
        display_order=1,
        created_at=now,
        updated_at=now,
    )
    inst = Institution(
        id=uuid4(),
        name="ICFAI University Sikkim",
        aliases=["ICFAI Sikkim"],
        location_id=loc.id,
        latitude=None,
        longitude=None,
        is_active=True,
        created_at=now,
        updated_at=now,
    )
    am = Amenity(
        id=uuid4(), name="Wi-Fi", icon="wifi", is_active=True, created_at=now, updated_at=now
    )
    assert loc.display_order == 1
    assert inst.location_id == loc.id
    assert am.icon == "wifi"
