"""Real restricted-role PostgreSQL tests for listing daily views and the Owner analytics read.

Runs at 0017 as `dormiostay_app` under forced RLS. The Redis deduplication before the counting
transaction is covered by the T-27 suites, so its claim is replaced here.
"""

from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.db.grant_allowlist import allowed_privileges, read_runtime_privileges
from app.db.migration_inventory import REVISION_CHAIN
from app.db.models import Property, User
from app.db.repositories import property_repo
from app.db.session import (
    Role,
    create_engine,
    system_transaction,
    verified_read_snapshot,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.owner_dashboard import OwnerAnalyticsRange, OwnerAnalyticsResponse
from app.services import owner_dashboard_service, property_view_service
from tests.integration.test_t23_owner_availability_postgres import (
    _seed_catalog,
    _seed_property_with_room,
    _seed_user_and_session,
)

pytestmark = pytest.mark.anyio

_TARGETS = {"dormiostay_t03_test_views": 5433, "dormiostay_t03_test_ci": 5432}
_IST = ZoneInfo("Asia/Kolkata")
_COUNTS = (
    "SELECT p.view_count AS total, coalesce(sum(d.view_count), 0)::int AS daily, "
    "count(d.id)::int AS days, min(d.view_date) AS day FROM public.properties p "
    "LEFT JOIN public.listing_daily_views d ON d.property_id = p.id WHERE p.id = :p "
    "GROUP BY p.view_count"
)
_INSERT = (
    "INSERT INTO public.listing_daily_views (property_id, view_date, view_count) "
    "VALUES (:p, :d, :n)"
)


def _target() -> tuple[str, str]:
    raw, name = (
        os.environ.get(key, "").strip() for key in ("TEST_DATABASE_URL", "TEST_DATABASE_NAME")
    )
    if os.environ.get("T06_POSTGRES_TEST") != "1":
        pytest.skip("Requires T06_POSTGRES_TEST=1 and a disposable PostgreSQL database.")
    if not raw or not name:
        pytest.fail("T06_POSTGRES_TEST=1 requires TEST_DATABASE_URL and TEST_DATABASE_NAME.")
    url = validate_test_url(raw, name)
    if (url.port or 5432) != _TARGETS.get(name) or url.username != "dormiostay_app":
        pytest.fail("Disallowed database target for listing daily view tests.")
    return raw, name


@dataclass
class _World:
    settings: Settings
    factory: async_sessionmaker[AsyncSession]
    owner: User
    token: str
    other: User
    tenant: User
    live: Property
    second: Property
    draft: Property
    foreign: Property
    room: UUID

    async def view(self, prop: Property, viewer: User | None = None) -> str:
        result = await property_view_service.record_public_view(
            session_factory=self.factory,
            settings=self.settings,
            slug=prop.slug,
            visitor_token="unused",
            viewer=viewer,
        )
        return result.outcome

    async def counts(self, prop: Property) -> dict[str, Any]:
        async with system_transaction(self.factory) as session:
            return dict((await session.execute(text(_COUNTS), {"p": prop.id})).mappings().one())

    async def history(self, prop: Property, day: date, views: int) -> None:
        async with system_transaction(self.factory) as session:
            await session.execute(text(_INSERT), {"p": prop.id, "d": day, "n": views})

    async def analytics(self, owner: User, period: OwnerAnalyticsRange) -> OwnerAnalyticsResponse:
        async with verified_read_snapshot(self.factory, owner.id, "owner") as session:
            return await owner_dashboard_service.get_owner_analytics(session, owner, period)


@asynccontextmanager
async def _world() -> AsyncIterator[_World]:
    db_url, db_name = _target()
    settings = Settings.model_validate(
        {
            "app_env": "development",
            "database_url": db_url,
            "frontend_origin": "http://localhost:5173",
            "auth_endpoints_enabled": True,
            "csrf_secret_key": "views-pg-test-csrf-secret-at-least-32-chars",
            "redis_url": "",
        }
    )
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with factory() as session, session.begin():
            await verify_test_connection(await session.connection(), db_name)
            await verify_runtime_role(session)
        async with system_transaction(factory) as session:
            area, category = await _seed_catalog(session)
            people = []
            for role in ("owner", "owner", "tenant"):
                people.append(
                    await _seed_user_and_session(
                        session,
                        role=role,
                        email=f"views-{uuid4().hex[:10]}@ex.com",
                        approved_owner=role == "owner",
                    )
                )
            (owner, token, _), (other, _, _), (tenant, _, _) = people
            listings, rooms = [], []
            for owner_id, state in (
                (owner.id, "approved"),
                (owner.id, "approved"),
                (owner.id, "draft"),
                (other.id, "approved"),
            ):
                prop, room = await _seed_property_with_room(
                    session,
                    owner_id=owner_id,
                    loc_id=area.id,
                    cat_id=category.id,
                    status_val=state,
                )
                listings.append(prop)
                rooms.append(room.id)
        live, second, draft, foreign = listings
        # Patched once here, not per view, because concurrent views would undo each other's patch.
        with patch.object(
            property_view_service, "claim_view", AsyncMock(return_value=(True, "claim"))
        ):
            yield _World(
                settings,
                factory,
                owner,
                token,
                other,
                tenant,
                live,
                second,
                draft,
                foreign,
                rooms[0],
            )
    finally:
        await engine.dispose()


async def _refused(
    w: _World, role: Role, user_id: UUID | None, sql: str, **params: Any
) -> str | None:
    with pytest.raises(DBAPIError) as caught:
        async with verified_transaction(w.factory, user_id, role) as session:
            await session.execute(text(sql), params)
    return getattr(caught.value.orig, "sqlstate", None)


async def test_views_01_schema_and_exact_grants() -> None:
    async with _world() as w:
        async with system_transaction(w.factory) as session:
            held = await read_runtime_privileges(await session.connection())
            forced = await session.scalar(
                text(
                    "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class "
                    "WHERE oid = 'public.listing_daily_views'::regclass"
                )
            )
        assert forced is True
        mine = {token for token in held if ":listing_daily_views:" in token}
        final = allowed_privileges(REVISION_CHAIN[-1])
        assert mine == {token for token in final if ":listing_daily_views:" in token}
        assert len(mine) == 5


async def test_views_02_counting_writes_total_and_day_together() -> None:
    async with _world() as w:
        before = datetime.now(_IST).date()
        assert [await w.view(w.live), await w.view(w.live, w.tenant)] == ["counted"] * 2
        # Concurrent first views of the day meet on the unique key, and none is lost.
        outcomes = await asyncio.wait_for(
            asyncio.gather(*(w.view(w.second) for _ in range(4))), timeout=20
        )
        assert outcomes == ["counted"] * 4
        counts = await w.counts(w.live)
        assert (counts["total"], counts["daily"], counts["days"]) == (2, 2, 1)
        assert before <= counts["day"] <= datetime.now(_IST).date()
        counts = await w.counts(w.second)
        assert (counts["total"], counts["daily"]) == (4, 4)

        # The Owner's own view and views of a hidden listing leave no trace in either place.
        assert await w.view(w.live, w.owner) == "excluded_viewer"
        assert await w.view(w.draft) == "not_public"
        assert (await w.counts(w.live))["daily"] == 2
        assert (await w.counts(w.draft))["days"] == 0


async def test_views_03_a_failed_daily_write_rolls_back_the_total() -> None:
    async with _world() as w:
        assert await w.view(w.live) == "counted"
        real, reached = property_repo.record_daily_view, []

        async def fail_after_write(session: AsyncSession, property_id: UUID) -> None:
            await real(session, property_id)
            reached.append(property_id)
            raise RuntimeError("synthetic failure")

        with patch.object(property_repo, "record_daily_view", fail_after_write):
            assert await w.view(w.live) == "write_failed"
        assert reached == [w.live.id]
        counts = await w.counts(w.live)
        assert (counts["total"], counts["daily"]) == (1, 1)


async def test_views_04_only_the_owner_reads_and_nobody_but_system_writes() -> None:
    async with _world() as w:
        assert await w.view(w.live) == "counted"
        read = "SELECT count(*) FROM public.listing_daily_views WHERE property_id = :p"
        callers: tuple[tuple[Role, UUID | None, int], ...] = (
            ("owner", w.owner.id, 1),
            ("owner", w.other.id, 0),
            ("tenant", w.tenant.id, 0),
            ("guest", None, 0),
        )
        change = (
            "UPDATE public.listing_daily_views SET view_count = 999 "
            "WHERE property_id = :p RETURNING 1"
        )
        for role, user_id, visible in callers:
            async with verified_transaction(w.factory, user_id, role) as session:
                assert await session.scalar(text(read), {"p": w.live.id}) == visible, role
                changed = await session.execute(text(change), {"p": w.live.id})
                assert changed.all() == [], role
            day = date(2026, 1, 1)
            assert await _refused(w, role, user_id, _INSERT, p=w.live.id, d=day, n=9) == "42501"
        gone = "DELETE FROM public.listing_daily_views WHERE property_id = :p"
        assert await _refused(w, "system", None, gone, p=w.live.id) == "42501"
        move = "UPDATE public.listing_daily_views SET view_date = '2026-01-01'"
        assert await _refused(w, "system", None, move) == "42501"
        assert (await w.counts(w.live))["daily"] == 1


async def test_views_05_analytics_buckets_previous_period_and_isolation() -> None:
    async with _world() as w:
        today = datetime.now(_IST).date()
        for prop, days_ago, views in (
            (w.live, 0, 3),
            (w.live, 29, 5),
            (w.live, 30, 7),
            (w.live, 59, 11),
            (w.live, 60, 13),
            (w.second, 1, 2),
            (w.foreign, 0, 1000),
        ):
            await w.history(prop, today - timedelta(days=days_ago), views)
        async with verified_transaction(w.factory, w.tenant.id, "tenant") as session:
            await session.execute(
                text(
                    "INSERT INTO public.visits (id, property_id, room_configuration_id, tenant_id, "
                    "requested_datetime) VALUES (:id, :p, :r, :t, :at)"
                ),
                {
                    "id": uuid4(),
                    "p": w.live.id,
                    "r": w.room,
                    "t": w.tenant.id,
                    "at": datetime.now(UTC) + timedelta(days=2),
                },
            )

        month = await w.analytics(w.owner, "30d")
        assert (month.views_total, month.views_previous_period, month.visits_total) == (10, 18, 1)
        assert len(month.views_series) == 30 and month.bucket == "day"
        assert (month.views_series[0].views, month.views_series[-1].views) == (5, 3)
        assert month.views_series[-1].visits == 1
        assert [(p.property_id, p.view_count, p.visit_count) for p in month.properties] == [
            (w.live.id, 8, 1),
            (w.second.id, 2, 0),
        ]
        quarter = await w.analytics(w.owner, "90d")
        assert (quarter.views_total, quarter.views_previous_period) == (41, 0)
        half = await w.analytics(w.owner, "6m")
        assert (half.views_total, len(half.views_series), half.bucket) == (41, 6, "month")
        assert half.period_start.day == 1

        other = await w.analytics(w.other, "30d")
        assert (other.views_total, other.visits_total) == (1000, 0)


async def test_views_06_analytics_route_authorization_and_cover_photo() -> None:
    async with _world() as w:
        await w.history(w.live, datetime.now(_IST).date(), 4)
        async with system_transaction(w.factory) as session:
            for cover, active, name in ((True, True, "cover"), (False, True, "side")):
                await session.execute(
                    text(
                        "INSERT INTO public.property_images (id, property_id, "
                        "cloudinary_public_id, url, alt_text, sort_order, is_cover, is_active) "
                        "VALUES (:id, :p, :n, :url, 'Room', 0, :cover, :active)"
                    ),
                    {
                        "id": uuid4(),
                        "p": w.live.id,
                        "n": f"views/{uuid4().hex}",
                        "url": f"https://img.test/{name}.jpg",
                        "cover": cover,
                        "active": active,
                    },
                )
        app = create_app(w.settings)
        app.dependency_overrides[get_settings] = lambda: w.settings
        headers = {"Authorization": f"Bearer {w.token}", "X-Client-Type": "native"}
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        try:
            async with httpx.AsyncClient(transport=transport, base_url="https://test") as client:
                url = "/api/v1/owner/analytics"
                assert (await client.get(url)).status_code == 401
                bad = await client.get(url, params={"range": "1y"}, headers=headers)
                assert bad.status_code == 422
                good = await client.get(url, params={"range": "6m"}, headers=headers)
                assert good.status_code == 200, good.text
                assert good.headers["cache-control"] == "private, no-store"
                assert good.json()["views_total"] == 4
                board = await client.get("/api/v1/owner/dashboard", headers=headers)
                covers = {p["id"]: p["cover_image_url"] for p in board.json()["properties"]}
                assert covers == {
                    str(w.live.id): "https://img.test/cover.jpg",
                    str(w.second.id): None,
                    str(w.draft.id): None,
                }
        finally:
            await app.state.database_engine.dispose()
