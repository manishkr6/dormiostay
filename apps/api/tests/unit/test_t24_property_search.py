"""Unit and ASGI validation tests for T-24 public property search."""

from __future__ import annotations

import ast
import json
import os
import subprocess
import sys
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

import httpx
import pytest
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.db.models import Property
from app.db.repositories.property_repo import PublicSearchRoomStats, PublicSearchRow
from app.db.session import get_public_search_session, get_session_factory
from app.main import create_app
from app.schemas.property import PublicPropertySearchQuery, PublicPropertySearchResponse

pytestmark = pytest.mark.anyio


def _test_settings(*, auth_enabled: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t24-unit-test-csrf-secret-key-32bytes!",
        rate_limit_enabled=False,
    )


async def test_t24_search_route_absent_when_auth_disabled() -> None:
    app = create_app(_test_settings(auth_enabled=False))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost",
    ) as client:
        res = await client.get("/api/v1/properties")
        assert res.status_code == 404
        openapi = (await client.get("/openapi.json")).json()
        assert "/api/v1/properties" not in openapi.get("paths", {})


async def test_t24_query_parameter_validation_and_bounds() -> None:
    cfg = _test_settings(auth_enabled=True)
    app = create_app(cfg)

    async def _fake_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_public_search_session] = _fake_session
    app.dependency_overrides[get_session_factory] = lambda: object()

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost",
    ) as client:
        bad_queries = [
            "location_id=not-a-uuid",
            "institution_id=bad-uuid",
            "amenities=not-a-uuid",
            "sharing_type=five",
            "gender_policy=family",
            "sort=cheapest",
            "min_rent=-1",
            "max_rent=-10",
            "min_rent=8000&max_rent=4000",
            f"location_query={'a' * 121}",
            f"areas={'a' * 81}",
            "&".join(f"areas=Area{n}" for n in range(11)),
            "page=0",
            "page=501",
            "page_size=24",
            "page_size=6",
            "sort=distance",
            "&".join(f"amenities={uuid4()}" for _ in range(21)),
        ]
        for qs in bad_queries:
            res = await client.get(f"/api/v1/properties?{qs}")
            assert res.status_code == 422, f"Expected 422 for {qs}, got {res.status_code}"
            body = res.json()
            assert body["error"]["code"] == "VALIDATION_ERROR"
            assert "request_id" in body["error"]

    # Direct schema normalization & dedup checks
    a1, a2 = uuid4(), uuid4()
    q = PublicPropertySearchQuery(
        location_query="   Tadong   East  ",
        amenities=[a1, a2, a1],
    )
    assert q.location_query == "Tadong East"
    assert q.amenities == [a1, a2]
    assert PublicPropertySearchQuery(location_query="   ").location_query is None
    assert PublicPropertySearchQuery(areas=[" Tadong ", "TADONG", " ", "5th  Mile"]).areas == [
        "TADONG",
        "5th Mile",
    ]
    assert PublicPropertySearchQuery(areas=[" "]).areas is None

    with pytest.raises(ValidationError):
        PublicPropertySearchQuery(amenities=[uuid4() for _ in range(21)])


async def test_t24_service_catalog_validation_and_missing_institution_coords() -> None:
    cfg = _test_settings(auth_enabled=True)
    app = create_app(cfg)

    async def _fake_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_public_search_session] = _fake_session
    app.dependency_overrides[get_session_factory] = lambda: object()

    loc_id = uuid4()
    inst_id = uuid4()
    amen_id = uuid4()

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost",
    ) as client:
        with patch(
            "app.db.repositories.property_repo.resolve_active_location_subtree_ids",
            AsyncMock(return_value=None),
        ):
            res = await client.get(f"/api/v1/properties?location_id={loc_id}")
            assert res.status_code == 422
            assert res.json()["error"]["code"] == "INVALID_LOCATION"

        with patch(
            "app.db.repositories.property_repo.get_active_institution",
            AsyncMock(return_value=None),
        ):
            res = await client.get(f"/api/v1/properties?institution_id={inst_id}")
            assert res.status_code == 422
            assert res.json()["error"]["code"] == "INVALID_INSTITUTION"

        no_coord_inst = SimpleNamespace(
            id=inst_id, name="No Coords Inst", latitude=None, longitude=None
        )
        with patch(
            "app.db.repositories.property_repo.get_active_institution",
            AsyncMock(return_value=no_coord_inst),
        ):
            res_dist = await client.get(
                f"/api/v1/properties?institution_id={inst_id}&sort=distance"
            )
            assert res_dist.status_code == 422
            assert res_dist.json()["error"]["code"] == "INSTITUTION_COORDINATES_MISSING"

            with patch(
                "app.db.repositories.property_repo.search_public_properties",
                AsyncMock(return_value=([], 0)),
            ) as mock_search:
                res_rel = await client.get(f"/api/v1/properties?institution_id={inst_id}")
                assert res_rel.status_code == 200
                assert res_rel.json() == {"items": [], "total": 0, "page": 1, "page_size": 12}
                assert mock_search.call_args.kwargs["institution_coords"] is None

        with patch(
            "app.db.repositories.property_repo.count_active_amenities_by_ids",
            AsyncMock(return_value=0),
        ):
            res_amen = await client.get(f"/api/v1/properties?amenities={amen_id}")
            assert res_amen.status_code == 422
            assert res_amen.json()["error"]["code"] == "INVALID_AMENITY"

        # Disjoint location_id subtree and location_query matches short-circuit cleanly
        with (
            patch(
                "app.db.repositories.property_repo.resolve_active_location_subtree_ids",
                AsyncMock(return_value={loc_id}),
            ),
            patch(
                "app.db.repositories.property_repo.resolve_location_query_subtree_scores",
                AsyncMock(return_value={uuid4(): 2.0}),
            ),
            patch(
                "app.db.repositories.property_repo.search_public_properties",
                AsyncMock(return_value=([], 0)),
            ) as mock_search,
        ):
            res_disjoint = await client.get(
                f"/api/v1/properties?location_id={loc_id}&location_query=Ranipool"
            )
            assert res_disjoint.status_code == 200
            assert res_disjoint.json()["total"] == 0
            mock_search.assert_not_called()


async def test_t24_areas_match_any_name_and_narrow_other_location_filters() -> None:
    cfg = _test_settings(auth_enabled=True)
    app = create_app(cfg)

    async def _fake_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_public_search_session] = _fake_session
    app.dependency_overrides[get_session_factory] = lambda: object()

    tadong, deorali, shared = uuid4(), uuid4(), uuid4()
    matches = {
        "Tadong": {tadong: 2.0, shared: 0.5},
        "Deorali": {deorali: 2.0, shared: 1.5},
    }

    async def _resolve(_session: object, name: str) -> dict[UUID, float]:
        return dict(matches.get(name, {}))

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost",
    ) as client:
        with (
            patch(
                "app.db.repositories.property_repo.resolve_location_query_subtree_scores",
                side_effect=_resolve,
            ),
            patch(
                "app.db.repositories.property_repo.resolve_active_location_subtree_ids",
                AsyncMock(return_value={deorali}),
            ),
            patch(
                "app.db.repositories.property_repo.search_public_properties",
                AsyncMock(return_value=([], 0)),
            ) as mock_search,
        ):
            # An unknown name adds nothing and does not empty the result of the others.
            url = "/api/v1/properties?areas=Tadong&areas=Deorali&areas=Nowhere"
            assert (await client.get(url)).status_code == 200
            kwargs = mock_search.call_args.kwargs
            assert set(kwargs["target_location_ids"]) == {tadong, deorali, shared}
            assert kwargs["location_scores"] == {tadong: 2.0, deorali: 2.0, shared: 1.5}

            await client.get(f"{url}&location_query=Tadong")
            assert mock_search.call_args.kwargs["location_scores"] == {tadong: 2.0, shared: 0.5}

            await client.get(f"{url}&location_id={uuid4()}")
            assert mock_search.call_args.kwargs["target_location_ids"] == [deorali]

            # Only unknown names: no stays, instead of an unfiltered list.
            mock_search.reset_mock()
            res = await client.get("/api/v1/properties?areas=Nowhere")
            assert res.json()["total"] == 0
            mock_search.assert_not_called()


async def test_t24_response_serialization_and_privacy_projection() -> None:
    cfg = _test_settings(auth_enabled=True)
    app = create_app(cfg)

    async def _fake_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_public_search_session] = _fake_session
    app.dependency_overrides[get_session_factory] = lambda: object()

    now = datetime.now(UTC)
    prop_id = uuid4()
    cat_id = uuid4()
    loc_id = uuid4()
    inst_id = uuid4()
    amen_id = uuid4()

    prop = Property(
        id=prop_id,
        owner_id=uuid4(),
        name="Pineview Residence",
        slug="pineview-residence",
        category_id=cat_id,
        gender_policy="girls",
        status="approved",
        verification_status="verified",
        review_notes="Secret internal review note",
        published_at=now,
        last_availability_update_at=now,
    )
    prop.updated_at = now

    fake_row = PublicSearchRow(
        prop=prop,
        category_name="PG",
        location_id=loc_id,
        location_name="Tadong",
        public_address_text="Near Tadong Main Road",
        public_latitude=27.32,
        public_longitude=88.61,
        show_exact_location=False,
        landmark="Above Highway",
        starting_monthly_rent=6500,
        distance_km=1.46,
        room_stats=PublicSearchRoomStats(
            total_available_beds=5,
            matching_available_beds=2,
            sharing_types=["double", "triple"],
        ),
        cover_image=("https://res.cloudinary.com/demo/image/upload/p.jpg", "Front view"),
        amenities=[(amen_id, "Wi-Fi", "wifi")],
    )
    inst = SimpleNamespace(
        id=inst_id, name="ICFAI University Sikkim", latitude=27.31, longitude=88.60
    )

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost",
    ) as client:
        with (
            patch(
                "app.db.repositories.property_repo.get_active_institution",
                AsyncMock(return_value=inst),
            ),
            patch(
                "app.db.repositories.property_repo.search_public_properties",
                AsyncMock(return_value=([fake_row], 1)),
            ),
        ):
            res = await client.get(f"/api/v1/properties?institution_id={inst_id}")
            assert res.status_code == 200
            parsed = PublicPropertySearchResponse.model_validate(res.json())
            assert parsed.total == 1
            assert parsed.page_size == 12
            item = parsed.items[0]
            assert item.starting_monthly_rent == 6500
            assert item.matching_available_beds == 2
            assert item.total_available_beds == 5
            assert item.distance_is_approximate is True
            assert (
                item.distance_label
                == "1.5 km from ICFAI University Sikkim (straight-line, approximate)"
            )
            assert item.location is not None and item.location.is_exact_location is False
            raw_json = json.dumps(res.json())
            for forbidden in (
                "owner_id",
                "private_full_address",
                "review_notes",
                "Secret internal review note",
                "phone",
                "owner_email",
                "rejection_reason",
                "suspension_reason",
                "verified_by",
                "reviewed_by",
                "rating",
                "sponsored",
            ):
                assert forbidden not in raw_json


def test_t24_pg_junit_enforcement_checker(tmp_path: Path) -> None:
    from scripts import check_t06_pg_junit as checker

    module = checker.EXPECTED_T24_POSTGRES_MODULE
    names = checker.EXPECTED_T24_POSTGRES_TESTS
    env = dict(os.environ)
    env.pop("PYTHONPATH", None)
    env.update(
        T06_POSTGRES_TEST="1",
        TEST_DATABASE_NAME="dormiostay_t03_test_ci",
        TEST_DATABASE_URL="postgresql://dormiostay_app@localhost/dormiostay_t03_test_ci",
    )
    cases = [f'<testcase classname="{module}" name="{n}"/>' for n in names]

    def suite(records: list[str]) -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}</testsuite>"

    valid = suite(cases)
    xml = tmp_path / "t24.xml"

    def check(data: str, config: dict[str, str], expected: int) -> str:
        xml.write_text(data)
        result = subprocess.run(
            [sys.executable, "scripts/check_t06_pg_junit.py", "--suite", "t24", str(xml)],
            cwd=Path(__file__).resolve().parents[2],
            env=config,
            capture_output=True,
            text=True,
            timeout=10,
        )
        assert result.returncode == expected, result.stderr
        return result.stdout

    assert f"T24_PG_CI_ENFORCEMENT_PASSED: total={len(names)}, mandatory={len(names)}" in check(
        valid, env, 0
    )
    for key, value in (
        ("T06_POSTGRES_TEST", ""),
        ("T06_POSTGRES_TEST", "0"),
        ("TEST_DATABASE_NAME", ""),
        ("TEST_DATABASE_URL", ""),
        ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("localhost", "remote.invalid")),
        ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("dormiostay_app", "neondb_owner")),
    ):
        check(valid, {**env, key: value}, 1)

    for invalid in (
        suite(cases[:-1]),
        suite(cases + [cases[0]]),
        valid.replace(module, "wrong.Class", 1),
        *(
            valid.replace("/>", f"><{tag}/></testcase>", 1)
            for tag in ("skipped", "error", "failure")
        ),
        "<bad",
        valid.replace(f'tests="{len(names)}"', 'tests="0"'),
        f'<testsuites tests="0">{valid}</testsuites>',
    ):
        check(invalid, env, 1)

    integ_path = (
        Path(__file__).resolve().parents[1] / "integration" / "test_t24_property_search_postgres.py"
    )
    tree = ast.parse(integ_path.read_text())
    discovered = tuple(
        f"{n.name}[asyncio]"
        for n in tree.body
        if isinstance(n, ast.AsyncFunctionDef) and n.name.startswith("test_t24_")
    )
    assert discovered == names
