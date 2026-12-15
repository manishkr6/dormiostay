"""Unit and ASGI tests for the T-26 optional `bbox` viewport filter on GET /api/v1/properties."""

from __future__ import annotations

from collections.abc import AsyncIterator
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.db.session import get_public_search_session, get_session_factory
from app.main import create_app
from app.schemas.property import (
    MAX_SEARCH_BBOX_SPAN_DEGREES,
    PublicPropertySearchQuery,
    SearchBoundingBox,
)

pytestmark = pytest.mark.anyio

INVALID_BBOXES = [
    "",
    "88.55,27.28,88.68",
    "88.55,27.28,88.68,27.38,1",
    "88.55,27.28,88.68,x",
    "1e2,0,2,1",
    "nan,27.28,88.68,27.38",
    "inf,27.28,88.68,27.38",
    "88.55,,88.68,27.38",
    "88.55,27.38,88.68,27.28",  # south > north
    "88.55,27.28,88.55,27.38",  # zero width
    "88.55,27.28,88.68,27.28",  # zero height
    "88.55,-91,88.68,27.38",
    "88.55,27.28,88.68,91",
    "-181,27.28,88.68,27.38",
    "88.55,27.28,181,27.38",
    "179,0,-179,1",  # antimeridian crossing
    "80,20,85.1,21",  # too wide
    "80,20,81,25.5",  # too tall
    "0x10,0,1,1",
    "1.12345678901,0,2,1",
]


def _settings() -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t26-unit-test-csrf-secret-key-32bytes!",
        rate_limit_enabled=False,
    )


def test_t26_bbox_schema_accepts_valid_and_rejects_invalid_areas() -> None:
    parsed = PublicPropertySearchQuery(bbox="88.55,27.28,88.68,27.38")  # type: ignore[arg-type]
    assert parsed.bbox == SearchBoundingBox(west=88.55, south=27.28, east=88.68, north=27.38)
    edge = PublicPropertySearchQuery(bbox="-180,-90,-175,-85")  # type: ignore[arg-type]
    assert edge.bbox is not None and edge.bbox.west == -180.0
    full = f"80,20,{80 + MAX_SEARCH_BBOX_SPAN_DEGREES:g},{20 + MAX_SEARCH_BBOX_SPAN_DEGREES:g}"
    assert PublicPropertySearchQuery(bbox=full).bbox is not None  # type: ignore[arg-type]
    assert PublicPropertySearchQuery().bbox is None
    for raw in INVALID_BBOXES:
        with pytest.raises(ValidationError) as info:
            PublicPropertySearchQuery(bbox=raw)  # type: ignore[arg-type]
        assert info.value.errors()[0]["loc"] == ("bbox",), raw


async def test_t26_bbox_route_validation_forwarding_and_openapi() -> None:
    cfg = _settings()
    app = create_app(cfg)

    async def _fake_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_public_search_session] = _fake_session
    app.dependency_overrides[get_session_factory] = lambda: object()
    repo = AsyncMock(return_value=([], 0))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://localhost"
    ) as client:
        with patch("app.services.property_service.property_repo.search_public_properties", repo):
            for raw in INVALID_BBOXES:
                res = await client.get("/api/v1/properties", params={"bbox": raw})
                assert res.status_code == 422, raw
                body = res.json()["error"]
                assert body["code"] == "VALIDATION_ERROR"
                assert "bbox" in body["fields"], raw
            res = await client.get("/api/v1/properties", params={"bbox": "x" * 101})
            assert res.status_code == 422
            # Invalid input never reaches the search: no silent unrestricted fallback.
            repo.assert_not_awaited()

            res = await client.get(
                "/api/v1/properties",
                params={"bbox": "88.55,27.28,88.68,27.38", "verified_only": "true"},
            )
            assert res.status_code == 200
            assert res.json() == {
                "items": [],
                "total": 0,
                "page": 1,
                "page_size": 12,
                "applied_bbox": "88.55,27.28,88.68,27.38",
            }
            assert repo.await_args is not None
            kwargs = repo.await_args.kwargs
            assert kwargs["bbox"] == (88.55, 27.28, 88.68, 27.38)
            assert kwargs["verified_only"] is True

            repo.reset_mock()
            res = await client.get("/api/v1/properties")
            assert res.status_code == 200
            assert repo.await_args is not None
            assert repo.await_args.kwargs["bbox"] is None

        openapi = (await client.get("/openapi.json")).json()
        params = openapi["paths"]["/api/v1/properties"]["get"]["parameters"]
        bbox_param = next(p for p in params if p["name"] == "bbox")
        assert bbox_param["required"] is False
        assert "west,south,east,north" in bbox_param["description"]


# ---- T-26 acceptance corrections: decimal-safe spans and the applied_bbox confirmation ------

EXACT_FIVE_DEGREE_BBOXES = [
    "3.05,20,8.05,21",
    "-8.05,-21,-3.05,-20",
    "0.1,0.2,5.1,5.2",
    "88.15,27.15,93.15,32.15",
    "-180,-90,-175,-85",
    "175,85,180,90",
]

JUST_TOO_LARGE_BBOXES = [
    "3.05,20,8.0500000001,21",
    "1,20.05,2,25.0500000001",
]


def test_t26_bbox_span_validation_is_decimal_safe() -> None:
    for raw in EXACT_FIVE_DEGREE_BBOXES:
        assert PublicPropertySearchQuery(bbox=raw).bbox is not None, raw  # type: ignore[arg-type]
    for raw in JUST_TOO_LARGE_BBOXES:
        with pytest.raises(ValidationError):
            PublicPropertySearchQuery(bbox=raw)  # type: ignore[arg-type]


def test_t26_bbox_canonical_representation() -> None:
    cases = {
        "88.600001,27,88.600002,28": "88.600001,27,88.600002,28",
        "88.60,27.30,88.70,27.40": "88.6,27.3,88.7,27.4",
        "-0,0,1,1": "0,0,1,1",
        "-0.5000,-1.250,0.0001,1": "-0.5,-1.25,0.0001,1",
        "88.1234567891,-27.0000000001,88.1234567892,-26.9999999999": (
            "88.1234567891,-27.0000000001,88.1234567892,-26.9999999999"
        ),
        " 88.55 , 27.28 ,88.68,27.38": "88.55,27.28,88.68,27.38",
    }
    for raw, canonical in cases.items():
        parsed = SearchBoundingBox.parse(raw)
        assert parsed.canonical == canonical, raw
        # Canonical output is itself valid input and is a fixed point.
        assert SearchBoundingBox.parse(parsed.canonical).canonical == canonical


async def test_t26_applied_bbox_confirms_only_applied_area_constraints() -> None:
    cfg = _settings()
    app = create_app(cfg)

    async def _fake_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_public_search_session] = _fake_session
    app.dependency_overrides[get_session_factory] = lambda: object()
    repo = AsyncMock(return_value=([], 0))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://localhost"
    ) as client:
        with patch("app.services.property_service.property_repo.search_public_properties", repo):
            res = await client.get("/api/v1/properties", params={"bbox": "88.60,27.30,88.70,27.40"})
            assert res.status_code == 200
            assert res.json() == {
                "items": [],
                "total": 0,
                "page": 1,
                "page_size": 12,
                "applied_bbox": "88.6,27.3,88.7,27.4",
            }

            res = await client.get(
                "/api/v1/properties", params={"bbox": "88.600001,27,88.600002,28"}
            )
            assert res.json()["applied_bbox"] == "88.600001,27,88.600002,28"
            assert repo.await_args is not None
            assert repo.await_args.kwargs["bbox"] == (88.600001, 27.0, 88.600002, 28.0)

            for raw in EXACT_FIVE_DEGREE_BBOXES:
                res = await client.get("/api/v1/properties", params={"bbox": raw})
                assert res.status_code == 200, raw
                assert res.json()["applied_bbox"] == SearchBoundingBox.parse(raw).canonical
            for raw in JUST_TOO_LARGE_BBOXES:
                res = await client.get("/api/v1/properties", params={"bbox": raw})
                assert res.status_code == 422, raw

            # Ordinary searches are byte-for-byte the pre-T-26 shape: no applied_bbox key.
            res = await client.get("/api/v1/properties", params={"verified_only": "true"})
            assert res.status_code == 200
            assert res.json() == {"items": [], "total": 0, "page": 1, "page_size": 12}

        # Early-return paths (no matching location text) still apply the constraint.
        with (
            patch(
                "app.services.property_service.property_repo.resolve_location_query_subtree_scores",
                AsyncMock(return_value={}),
            ),
            patch("app.services.property_service.property_repo.search_public_properties", repo),
        ):
            repo.reset_mock()
            res = await client.get(
                "/api/v1/properties",
                params={"bbox": "88.55,27.28,88.68,27.38", "location_query": "nowhere"},
            )
            assert res.status_code == 200
            assert res.json() == {
                "items": [],
                "total": 0,
                "page": 1,
                "page_size": 12,
                "applied_bbox": "88.55,27.28,88.68,27.38",
            }
            repo.assert_not_awaited()

        openapi = (await client.get("/openapi.json")).json()
        schemas = openapi["components"]["schemas"]
        response_schema = next(
            v for k, v in schemas.items() if k.startswith("PublicPropertySearchResponse")
        )
        assert "applied_bbox" in response_schema["properties"]
        assert "applied_bbox" not in response_schema.get("required", [])
