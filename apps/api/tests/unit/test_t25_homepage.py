"""Unit and ASGI tests for T-25 public read-only homepage endpoint."""

from __future__ import annotations

import httpx
import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.main import create_app
from app.schemas.homepage import PublicHomepageResponse

pytestmark = pytest.mark.anyio


def _test_settings(*, auth_enabled: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t25-unit-test-csrf-secret-key-32bytes!",
        rate_limit_enabled=False,
    )


async def test_t25_homepage_route_absent_when_auth_disabled() -> None:
    app = create_app(_test_settings(auth_enabled=False))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost",
    ) as client:
        res = await client.get("/api/v1/homepage")
        assert res.status_code == 404
        openapi = await client.get("/openapi.json")
        assert "/api/v1/homepage" not in openapi.json().get("paths", {})


async def test_t25_homepage_returns_validated_published_content() -> None:
    app = create_app(_test_settings(auth_enabled=True))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost",
    ) as client:
        res = await client.get("/api/v1/homepage")
        assert res.status_code == 200
        payload = res.json()
        parsed = PublicHomepageResponse.model_validate(payload)
        assert parsed.hero_title
        assert parsed.hero_subtitle
        assert parsed.budget_threshold == 8000
        keys = [section.key for section in parsed.sections]
        assert "hero" in keys
        assert "browse_by_location" in keys
        assert "all_pgs" in keys
        assert "why_trust_dormiostay" in keys
        assert "how_it_works" in keys
        assert "owner_cta" in keys

        # Ensure no draft, private, or fabricated commercial/testimonial content leaks
        serialized = res.text.lower()
        for forbidden in ("draft_data", "coupon", "promo", "testimonial", "sponsored", "phone"):
            assert forbidden not in serialized


def test_t25_homepage_schema_rejects_extra_fields() -> None:
    with pytest.raises(ValidationError):
        PublicHomepageResponse.model_validate(
            {
                "hero_title": "Test",
                "hero_subtitle": "Test subtitle",
                "budget_threshold": 8000,
                "sections": [],
                "draft_data": {"secret": True},
            }
        )
