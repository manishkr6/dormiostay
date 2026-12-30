"""Unit tests for the Owner analytics periods and the listing daily view write."""

from __future__ import annotations

import re
from datetime import UTC, date, datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest

from app.core.errors import AppError
from app.db.repositories import owner_dashboard_repo, property_repo
from app.services import owner_dashboard_service
from app.services.owner_dashboard_service import analytics_bucket_starts, get_owner_analytics
from scripts import check_t06_pg_junit as checker

_API_ROOT = Path(__file__).resolve().parents[2]


def test_bucket_starts_cover_exact_days_and_calendar_months() -> None:
    today = date(2026, 3, 31)
    days = analytics_bucket_starts("30d", today)
    assert (len(days), days[0], days[-1]) == (30, date(2026, 3, 2), today)
    assert len(analytics_bucket_starts("90d", today)) == 90
    # Six calendar months, across a year boundary.
    assert analytics_bucket_starts("6m", today) == [
        date(2025, 10, 1),
        date(2025, 11, 1),
        date(2025, 12, 1),
        date(2026, 1, 1),
        date(2026, 2, 1),
        date(2026, 3, 1),
    ]


@pytest.mark.anyio
async def test_periods_use_the_ist_day_and_an_equally_long_previous_period() -> None:
    views = AsyncMock(
        return_value={date(2026, 12, 31): 4, date(2027, 1, 1): 6, date(2026, 6, 30): 5}
    )
    listing = uuid4()
    visits = AsyncMock(return_value=[(date(2027, 1, 1), listing, 2)])
    with (
        patch.object(owner_dashboard_service, "is_owner_approved", AsyncMock(return_value=True)),
        patch.object(owner_dashboard_repo, "get_daily_view_totals", views),
        patch.object(owner_dashboard_repo, "get_daily_visit_totals", visits),
        patch.object(owner_dashboard_repo, "get_property_view_totals", AsyncMock(return_value=[])),
    ):
        # 20:00 UTC on 31 December is already 1 January in IST.
        result = await get_owner_analytics(
            AsyncMock(),
            SimpleNamespace(id=uuid4()),  # type: ignore[arg-type]
            "6m",
            now=datetime(2026, 12, 31, 20, tzinfo=UTC),
        )
    assert (result.period_start, result.period_end) == (date(2026, 8, 1), date(2027, 1, 1))
    assert [(b.period_start.month, b.views, b.visits) for b in result.views_series][-2:] == [
        (12, 4, 0),
        (1, 6, 2),
    ]
    assert (result.views_total, result.views_previous_period, result.visits_total) == (10, 5, 2)
    # A listing with visit requests but no counted view is still reported.
    assert [(p.property_id, p.view_count, p.visit_count) for p in result.properties] == [
        (listing, 0, 2)
    ]
    assert views.await_args is not None and visits.await_args is not None
    previous_first, last = views.await_args.args[2:]
    assert result.period_start - previous_first == last - result.period_start + (
        date(2026, 1, 2) - date(2026, 1, 1)
    )
    # [1 August 00:00 IST, 2 January 00:00 IST)
    assert [at.astimezone(UTC) for at in visits.await_args.args[2:]] == [
        datetime(2026, 7, 31, 18, 30, tzinfo=UTC),
        datetime(2027, 1, 1, 18, 30, tzinfo=UTC),
    ]


@pytest.mark.anyio
async def test_unapproved_owner_is_refused_before_any_read() -> None:
    read = AsyncMock()
    with (
        patch.object(owner_dashboard_service, "is_owner_approved", AsyncMock(return_value=False)),
        patch.object(owner_dashboard_repo, "get_daily_view_totals", read),
        pytest.raises(AppError) as caught,
    ):
        await get_owner_analytics(
            AsyncMock(),
            SimpleNamespace(id=uuid4()),  # type: ignore[arg-type]
            "30d",
        )
    assert caught.value.code == "OWNER_NOT_APPROVED"
    read.assert_not_awaited()


def test_daily_view_write_is_one_atomic_upsert_on_the_ist_day() -> None:
    sql = " ".join(str(property_repo._RECORD_DAILY_VIEW_SQL).split())
    assert "(now() AT TIME ZONE 'Asia/Kolkata')::date" in sql
    assert sql.endswith(
        "ON CONFLICT (property_id, view_date) DO UPDATE SET view_count = daily.view_count + 1"
    )


def test_mandatory_identities_match_the_integration_module() -> None:
    module = checker.EXPECTED_VIEWS_POSTGRES_MODULE
    source = (_API_ROOT / f"{module.replace('.', '/')}.py").read_text(encoding="utf-8")
    defined = re.findall(r"^async def (test_\w+)", source, re.M)
    assert tuple(f"{name}[asyncio]" for name in defined) == checker.EXPECTED_VIEWS_POSTGRES_TESTS


def test_only_the_t27_suite_that_ci_runs_before_0017_stubs_the_write() -> None:
    ci = (_API_ROOT.parents[1] / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    stubbed = [
        path.name
        for path in (_API_ROOT / "tests").glob("*/test_*.py")
        if "stub_daily_view_write" in path.read_text(encoding="utf-8")
        and path.name != Path(__file__).name
    ]
    assert stubbed == ["test_t27_property_details_postgres.py"]
    assert ci.index(stubbed[0]) < ci.index("alembic upgrade 0017_listing_daily_views")
