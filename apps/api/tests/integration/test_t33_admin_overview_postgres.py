"""Real restricted-role PostgreSQL integration tests for the T-33 Admin overview and audit log.

Covers access, exact counts against each linked queue, the IST week, public visibility, audit
filters and pages, redaction, immutability, and the overview time with 50,000 audit rows.

Every write and every measurement goes through `dormiostay_app` under forced RLS. The table owner
connection is used once, to prove that the audit trigger also binds the owner. Counts are compared
as differences, because earlier suites leave rows in the shared CI database.
"""

from __future__ import annotations

import json
import os
import re
import statistics
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import Settings, get_settings
from app.db.models import HostApplication, Property, PropertyImage, RoomConfiguration, UserProfile
from app.db.session import (
    Role,
    create_engine,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.services import admin_overview_service
from tests.integration.test_t32_reports_postgres import Account, Harness, _decision, _sqlstate

pytestmark = pytest.mark.anyio

_T33_TARGETS = {"dormiostay_t03_test_t33": 5433, "dormiostay_t03_test_ci": 5432}
_ORIGIN = "http://localhost:5173"
_NO_STORE = "no-store, no-cache, must-revalidate"
_PATHS = ("/admin/overview", "/admin/audit", "/admin/audit/summary")
_BENCHMARK_ROWS = 50_000
_AUDIT_TOTAL_CAP = 10_051  # the largest offset, the largest page, and one more entry
_LIMIT_SECONDS = 2.0
_MAX_PAGE = 500  # GET /admin/properties accepts pages up to 500, of at most 50 listings.
# Monday 1 January 2001, 00:00 IST. No other suite creates visits near it.
_WEEK_START = datetime(2000, 12, 31, 18, 30, tzinfo=UTC)


def _postgres_env_or_fail(variable: str = "TEST_DATABASE_URL") -> tuple[str, str]:
    if os.environ.get("T06_POSTGRES_TEST") != "1":
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    raw_url = os.environ.get(variable, "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not raw_url or not db_name:
        pytest.fail(f"T06_POSTGRES_TEST=1 requires {variable} and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    if (validated.port or 5432) != _T33_TARGETS.get(db_name):
        pytest.fail("Disallowed database target for T-33 PostgreSQL integration tests.")
    return raw_url, db_name


@asynccontextmanager
async def _harness() -> AsyncIterator[Harness]:
    db_url, db_name = _postgres_env_or_fail()
    settings = Settings.model_validate(
        {
            "app_env": "development",
            "database_url": db_url,
            "frontend_origin": _ORIGIN,
            "auth_endpoints_enabled": True,
            "csrf_secret_key": "t33-pg-test-csrf-secret-at-least-32-chars",
            "redis_url": "",
        }
    )
    engine = create_engine(settings.database_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    app = create_app(settings)
    app.state.database_engine = engine
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
        async with factory() as session:
            await verify_runtime_role(session)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app, client=("203.0.113.33", 4000)),
            base_url="https://api.test",
        ) as client:
            # A fixed week, so no test changes its result when the real week rolls over in IST.
            with patch.object(admin_overview_service, "_now", return_value=_WEEK_START):
                yield Harness(factory, client, settings)
    finally:
        await engine.dispose()


async def _get(h: Harness, admin: Account, path: str) -> dict[str, Any]:
    response = await h.web(admin, "GET", path)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def _counts(h: Harness, admin: Account) -> dict[str, int]:
    counts: dict[str, int] = (await _get(h, admin, "/admin/overview"))["counts"]
    return counts


def _added(before: dict[str, int], after: dict[str, int]) -> dict[str, int]:
    return {name: after[name] - before[name] for name in after if after[name] != before[name]}


async def _system(h: Harness, sql: str, **params: Any) -> None:
    async with system_transaction(h.factory) as session:
        await session.execute(text(sql), params)


async def _audit(h: Harness, **changes: Any) -> UUID:
    """Write one audit row the way the services do: as the runtime role in system context."""
    row = {
        "id": uuid4(),
        "actor": None,
        "action": "property.approve",
        "type": "property",
        "target": uuid4(),
        "before": None,
        "after": None,
        "reason": None,
        "ip": "203.0.113.77",
        "at": datetime.now(UTC),
        **changes,
    }
    for name in ("before", "after"):
        row[name] = None if row[name] is None else json.dumps(row[name])
    await _system(
        h,
        "INSERT INTO public.audit_logs (id, actor_id, action, target_type, target_id, before, "
        "after, reason, ip, created_at) VALUES (:id, :actor, :action, :type, :target, "
        "CAST(:before AS jsonb), CAST(:after AS jsonb), :reason, CAST(CAST(:ip AS text) AS inet), "
        ":at)",
        **row,
    )
    return UUID(str(row["id"]))


# How a real visit reaches each status: the participant and the status of every step.
_VISIT_STEPS: dict[str, tuple[tuple[Role, str], ...]] = {
    "pending": (),
    "accepted": (("owner", "accepted"),),
    "completed": (("owner", "accepted"), ("tenant", "completed")),
    "no_show": (("owner", "accepted"), ("owner", "no_show")),
    "rejected": (("owner", "rejected"),),
    "cancelled": (("tenant", "cancelled"),),
    "reschedule_requested": (("owner", "reschedule_requested"),),
    "confirmed": (("owner", "reschedule_requested"), ("tenant", "confirmed")),
}


async def _visit(
    h: Harness, prop: Property, status: str, requested: datetime, proposed: datetime | None = None
) -> None:
    """Create a visit and move it to `status` as its participants, under RLS and the trigger."""
    tenant = await h.account("tenant")
    visit_id = uuid4()
    async with verified_transaction(h.factory, tenant.id, "tenant") as session:
        await session.execute(
            text(
                "INSERT INTO public.visits (id, property_id, tenant_id, requested_datetime) "
                "VALUES (:id, :prop, :tenant, :at)"
            ),
            {"id": visit_id, "prop": prop.id, "tenant": tenant.id, "at": requested},
        )
    for role, step in _VISIT_STEPS[status]:
        changes: dict[str, Any] = {"status": step}
        if step == "reschedule_requested":
            changes["proposed_datetime"] = proposed
        elif step == "completed":
            changes["tenant_confirmed_completed_at"] = datetime.now(UTC)
        assignments = ", ".join(f"{name} = :{name}" for name in changes)
        actor = tenant.id if role == "tenant" else prop.owner_id
        async with verified_transaction(h.factory, actor, role) as session:
            updated = await session.execute(
                text(f"UPDATE public.visits SET {assignments} WHERE id = :id RETURNING id"),
                {**changes, "id": visit_id},
            )
            assert updated.scalar_one() == visit_id


async def _rooms_and_images(
    h: Harness, prop: Property, rooms: tuple[int, int], images: tuple[int, int]
) -> None:
    """Give a new listing, which has one active room, these (active, inactive) rows."""
    await _system(
        h,
        "UPDATE public.room_configurations SET is_active = false WHERE property_id = :prop",
        prop=prop.id,
    )
    async with system_transaction(h.factory) as session:
        for active, count in ((True, rooms[0]), (False, rooms[1])):
            for _ in range(count):
                session.add(
                    RoomConfiguration(
                        id=uuid4(),
                        property_id=prop.id,
                        sharing_type="single",
                        monthly_rent=7500,
                        total_beds=2,
                        available_beds=1,
                        is_active=active,
                    )
                )
        for active, count in ((True, images[0]), (False, images[1])):
            for order in range(count):
                name = f"t33/{uuid4().hex}"
                session.add(
                    PropertyImage(
                        id=uuid4(),
                        property_id=prop.id,
                        cloudinary_public_id=name,
                        url=f"https://images.example.test/{name}.jpg",
                        alt_text="Room",
                        sort_order=order,
                        is_active=active,
                    )
                )


async def _check_approved_queue(h: Harness, admin: Account, owner: Account) -> None:
    """The Approved queue: exact counts, order and pages, and counting for one page only."""
    # Active rooms and active images; inactive ones exist too and must not be counted.
    wanted = [(0, 0), (1, 0), (0, 2), (3, 1), (2, 4)]
    created: dict[str, tuple[int, int]] = {}
    for rooms, images in wanted:
        prop = await h.listing(owner)
        await _rooms_and_images(h, prop, (rooms, 1), (images, 1))
        created[str(prop.id)] = (rooms, images)

    # An independent answer: the whole order, and each table counted once.
    async with verified_transaction(h.factory, admin.id, "admin") as session:
        ordered = [
            str(value)
            for value in await session.scalars(
                text(
                    "SELECT id FROM public.properties WHERE status = 'approved' "
                    "ORDER BY submitted_at DESC NULLS LAST, updated_at DESC, id DESC"
                )
            )
        ]
        counted = []
        for table in ("room_configurations", "property_images"):
            rows = await session.execute(
                text(
                    f"SELECT property_id, count(*) FROM public.{table} "
                    "WHERE is_active GROUP BY property_id"
                )
            )
            counted.append({str(key): int(value) for key, value in rows})
    expected = [(key, counted[0].get(key, 0), counted[1].get(key, 0)) for key in ordered]
    assert {key: (rooms, images) for key, rooms, images in expected if key in created} == created

    async def queue(page: int, size: int) -> list[tuple[str, int, int]]:
        path = f"/admin/properties?status=approved&page={page}&page_size={size}"
        body = await _get(h, admin, path)
        assert body["total"] == len(expected)
        return [(item["id"], item["room_count"], item["image_count"]) for item in body["items"]]

    def page_of(index: int, *sizes: int) -> tuple[int, int]:
        """The smallest page size that reaches this position within the API's page limit."""
        for size in sizes:
            if index // size < _MAX_PAGE:
                return index // size + 1, size
        raise AssertionError(f"Position {index} is beyond the last page the API serves")

    # Every page that holds a new listing, then larger pages, including a last or empty one.
    # Earlier suites may leave enough listings to push a new one past page 500 of size 2.
    pages = {page_of(ordered.index(key), 2, 20, 50) for key in created}
    for page, size in sorted(
        pages | {(1, 2), (2, 2), (1, 20), (3, 20), page_of(len(ordered), 20, 50)}
    ):
        assert await queue(page, size) == expected[(page - 1) * size : page * size], (page, size)

    engine = h.factory.kw["bind"].sync_engine
    sent: list[tuple[str, Any]] = []

    def record(_c: Any, _cur: Any, sql: str, params: Any, _ctx: Any, _many: bool) -> None:
        if "room_configurations" in sql:
            sent.append((sql, params))

    for page, size in ((1, 2), (2, 2), (1, 20), (3, 20)):
        shown = len(expected[(page - 1) * size : page * size])
        sent.clear()
        event.listen(engine, "before_cursor_execute", record)
        times = []
        try:
            for _ in range(5):
                begun = time.perf_counter()
                await queue(page, size)
                times.append(time.perf_counter() - begun)
        finally:
            event.remove(engine, "before_cursor_execute", record)
        assert len(sent) == 5

        # The plan of the statement that the route really sent.
        async with verified_transaction(h.factory, admin.id, "admin") as session:
            result = await (await session.connection()).exec_driver_sql(
                f"EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {sent[0][0]}", sent[0][1]
            )
            raw = result.scalar_one()
        explained = (json.loads(raw) if isinstance(raw, str) else raw)[0]
        # Every scan of each table: one that ran for the wrong listings cannot hide behind another.
        scans: dict[str, list[tuple[str, int]]] = {"room_configurations": [], "property_images": []}
        nodes = [explained["Plan"]]
        while nodes:
            node = nodes.pop()
            nodes += node.get("Plans", [])
            if node.get("Relation Name") in scans:
                how = node.get("Index Name", node["Node Type"])
                scans[node["Relation Name"]].append((how, node["Actual Loops"]))
        buffers = explained["Plan"]["Shared Hit Blocks"] + explained["Plan"]["Shared Read Blocks"]
        print(
            f"\nT33_QUEUE approved={len(expected)} page={page} size={size} rows={shown} "
            + " ".join(f"{t * 1000:.1f}ms" for t in times)
            + f" | explain={explained['Execution Time']:.1f}ms buffers={buffers} {scans}"
        )
        # Counted once for each listing on the page: never for a skipped or a later one. This
        # describes the correlated counts as PostgreSQL 16 (pinned in CI) plans them. Another
        # server version may count one page equally well with a different plan.
        for name, found in scans.items():
            assert [loops for _, loops in found] == [shown], (
                f"{name}: expected one scan with {shown} loops, got {found}. If PostgreSQL or the "
                "query changed, check that only this page is counted before updating this."
            )
        assert statistics.median(times) < _LIMIT_SECONDS


async def test_t33_01_routes_need_a_web_admin_with_mfa_and_are_read_only() -> None:
    async with _harness() as h:
        admin = await h.account("admin")
        without_mfa = await h.second_session(admin)
        tenant, owner = await h.account("tenant"), await h.account("owner")
        for path in _PATHS:
            assert (await h.client.get(f"/api/v1{path}")).status_code == 401
            for account in (tenant, owner, without_mfa):
                assert (await h.web(account, "GET", path)).status_code == 403, account.role
            for account in (tenant, owner, admin):
                assert (await h.native(account, "GET", path)).status_code == 403, account.role
            for method in ("POST", "PUT", "PATCH", "DELETE"):
                assert (await h.web(admin, method, path, {})).status_code == 405, (method, path)
            allowed = await h.web(admin, "GET", path)
            assert allowed.status_code == 200, allowed.text
            assert allowed.headers["cache-control"] == _NO_STORE


async def test_t33_02_counts_are_exact_and_match_their_queues() -> None:
    async with _harness() as h:
        admin = await h.account("admin")
        before = await _counts(h, admin)

        for status in ("submitted", "submitted", "needs_info", "draft"):
            applicant = await h.account("owner")
            async with system_transaction(h.factory) as session:
                session.add(
                    HostApplication(
                        id=uuid4(),
                        owner_id=applicant.id,
                        legal_name="T33 Host",
                        contact_phone="+919800000033",
                        property_address="MG Marg, Gangtok",
                        status=status,
                        submitted_at=None if status == "draft" else datetime.now(UTC),
                    )
                )
        owner = await h.account("owner")
        for status in ("pending_review", "pending_review", "pending_review", "changes_requested"):
            await h.listing(owner, status=status)
        reported = await h.listing(owner)
        # One report in every status: the first three are open.
        for actions in ((), ("investigate",), ("require_action",), ("resolve",), ("dismiss",)):
            response = await h.report_listing(await h.account("tenant"), reported)
            assert response.status_code == 201, response.text
            for action in actions:
                decided = await h.web(
                    admin, "PATCH", f"/admin/reports/{response.json()['id']}", _decision(action)
                )
                assert decided.status_code == 200, decided.text
        for status in ("failed", "failed", "queued", "delivered"):
            await _system(
                h,
                "INSERT INTO public.email_outbox (id, recipient, subject, html_content, "
                "text_content, status) "
                "VALUES (:id, 't33@example.com', 'T33', '<p>T33</p>', 'T33', :status)",
                id=uuid4(),
                status=status,
            )

        after = await _counts(h, admin)
        assert _added(before, after) == {
            "pending_hosts": 2,
            "pending_listings": 3,
            "open_reports": 3,
            "live_listings": 1,
            "failed_emails": 2,
        }
        for count, queue in (
            ("pending_hosts", "/admin/hosts?status=submitted"),
            ("pending_listings", "/admin/properties?status=pending_review"),
            ("open_reports", "/admin/reports?status=open"),
            ("failed_emails", "/admin/email-status?status=failed"),
        ):
            assert (await _get(h, admin, queue))["total"] == after[count], queue

        by_status = {
            status: (await _get(h, admin, f"/admin/reports?status={status}"))["total"]
            for status in (
                "pending",
                "under_investigation",
                "action_required",
                "resolved",
                "dismissed",
            )
        }
        still_open = {"pending", "under_investigation", "action_required"}
        assert sum(by_status[status] for status in still_open) == after["open_reports"]
        listed = await _get(h, admin, "/admin/reports?status=open&target_type=listing&page_size=50")
        assert {item["status"] for item in listed["items"]} <= still_open
        everything = await _get(h, admin, "/admin/reports")
        assert everything["total"] == sum(by_status.values())
        assert (await h.web(admin, "GET", "/admin/reports?status=closed")).status_code == 422


async def test_t33_03_visits_use_the_monday_to_sunday_week_in_ist() -> None:
    async with _harness() as h:
        admin, owner = await h.account("admin"), await h.account("owner")
        prop = await h.listing(owner)
        monday, next_monday = _WEEK_START, _WEEK_START + timedelta(days=7)
        second = timedelta(seconds=1)
        inside = monday + timedelta(days=3)
        # The weeks before, during and after, each at its first and its last second.
        weeks = [
            (monday - timedelta(days=7), monday - second, "2000-12-25", "2000-12-31"),
            (monday, next_monday - second, "2001-01-01", "2001-01-07"),
            (next_monday, next_monday + timedelta(days=7) - second, "2001-01-08", "2001-01-14"),
        ]

        async def by_week() -> list[int]:
            """Read each week through the route, with the service clock at both of its ends."""
            counts = []
            for first, last, week_start, week_end in weeks:
                at_ends = []
                for now in (first, last):
                    with patch.object(admin_overview_service, "_now", return_value=now):
                        body = await _get(h, admin, "/admin/overview")
                    assert (body["week_start"], body["week_end"]) == (week_start, week_end), now
                    at_ends.append(body["counts"]["visits_this_week"])
                assert at_ends[0] == at_ends[1], week_start
                counts.append(at_ends[0])
            return counts

        before = await by_week()
        await _visit(h, prop, "accepted", monday)  # the first instant of Monday
        await _visit(h, prop, "completed", next_monday - second)  # 23:59:59 on Sunday
        await _visit(h, prop, "accepted", monday - second)  # the Sunday before
        await _visit(h, prop, "accepted", next_monday)  # the Monday after
        # A confirmed new time replaces the requested one, in both directions.
        await _visit(h, prop, "confirmed", monday - timedelta(days=9), inside)
        await _visit(h, prop, "confirmed", inside, next_monday + timedelta(days=1))
        for status in ("pending", "reschedule_requested", "rejected", "cancelled", "no_show"):
            await _visit(h, prop, status, inside, inside)

        # Differences, so that a repeated run on the same database gives the same result.
        added = [now - then for then, now in zip(before, await by_week(), strict=True)]
        assert added == [1, 3, 2]


async def test_t33_04_live_listings_follow_public_visibility() -> None:
    async with _harness() as h:
        admin, owner = await h.account("admin"), await h.account("owner")

        async def seen() -> tuple[int, int]:
            async with verified_transaction(h.factory, role="guest") as session:
                public = await session.scalar(text("SELECT count(*) FROM public.properties"))
            live = (await _counts(h, admin))["live_listings"]
            assert live == public  # exactly the listings that a guest can read
            return live, (await _get(h, admin, "/admin/properties?status=approved"))["total"]

        live, approved = await seen()
        await h.listing(owner)
        await h.listing(owner, status="suspended")
        assert await seen() == (live + 1, approved + 1)

        async def set_account(action: str) -> None:
            response = await h.web(
                admin,
                "PATCH",
                f"/admin/users/{owner.id}/status",
                {
                    "action": action,
                    "internal_note": "T33 check",
                    "user_facing_reason": "Account review",
                },
            )
            assert response.status_code == 200, response.text

        # The listing stays approved, so it stays in the linked queue but is no longer live.
        await set_account("suspend")
        assert await seen() == (live, approved + 1)
        await set_account("reactivate")
        assert await seen() == (live + 1, approved + 1)
        await _system(
            h,
            "UPDATE public.host_applications SET status = 'needs_info' WHERE owner_id = :owner",
            owner=owner.id,
        )
        assert await seen() == (live, approved + 1)
        await _check_approved_queue(h, admin, owner)


async def test_t33_05_audit_filters_and_pages() -> None:
    async with _harness() as h:
        admin, owner = await h.account("admin"), await h.account("owner")
        target = uuid4()
        # 21 December 2026 in IST runs from 20 December 18:30 to 21 December 18:30 in UTC.
        start = datetime(2026, 12, 20, 18, 30, tzinfo=UTC)
        second = timedelta(seconds=1)
        last_at = start + timedelta(days=1) - second
        early = await _audit(h, target=target, actor=owner.id, at=start - second)
        first = await _audit(h, target=target, actor=admin.id, at=start)
        last = await _audit(
            h,
            target=target,
            actor=owner.id,
            action="property.restore",
            at=last_at,
        )
        late = await _audit(h, target=target, action="location.seed", type="location", at=start)
        after = await _audit(h, target=target, actor=admin.id, at=start + timedelta(days=1))

        async def ids(query: str = "") -> set[UUID]:
            body = await _get(h, admin, f"/admin/audit?target_id={target}{query}")
            assert (body["total"], body["total_capped"]) == (len(body["items"]), False)
            return {UUID(item["id"]) for item in body["items"]}

        assert await ids() == {early, first, last, late, after}
        assert await ids("&date_from=2026-12-21&date_to=2026-12-21") == {first, last, late}
        assert await ids("&date_from=2026-12-22") == {after}
        assert await ids("&date_to=2026-12-20") == {early}
        assert await ids(f"&actor_id={owner.id}") == {early, last}
        assert await ids("&actor_role=admin") == {first, after}
        assert await ids("&actor_role=system") == {late}
        assert await ids("&actor_role=tenant") == set()
        assert await ids("&action=property.restore") == {last}
        assert await ids("&target_type=location") == {late}
        assert await ids(f"&actor_role=owner&actor_id={admin.id}") == set()

        # Rows with the same time keep one order, so pages neither repeat nor skip an entry.
        pages: list[UUID] = []
        for offset in range(0, 6, 2):
            body = await _get(h, admin, f"/admin/audit?target_id={target}&limit=2&offset={offset}")
            assert (body["total"], body["limit"], body["offset"]) == (5, 2, offset)
            pages += [UUID(item["id"]) for item in body["items"]]
        assert pages[0] == after and pages[1] == last and pages[4] == early
        assert pages[2:4] == sorted([first, late], reverse=True)

        for query in (
            "date_from=2026-12-22&date_to=2026-12-21",
            "date_to=9999-12-31",
            "actor_id=not-a-uuid",
            "actor_role=guest",
            "action=unknown",
            "target_type=unknown",
            "limit=51",
            "offset=-1",
            "email=owner@example.com",
        ):
            assert (await h.web(admin, "GET", f"/admin/audit?{query}")).status_code == 422, query

        await _audit(
            h,
            target=target,
            actor=admin.id,
            action="admin_recovery_code_used",
            type="user",
            at=last_at,
        )
        await _audit(h, target=target, actor=owner.id, at=last_at)

        async def summary(query: str) -> dict[str, Any]:
            return await _get(h, admin, f"/admin/audit/summary?target_id={target}&{query}")

        # One IST day in hours, compared with the day before it. A seed is always `system`.
        day = "date_from=2026-12-21&date_to=2026-12-21"
        body = await summary(day)
        assert body["categories"] == {"security": 1, "moderation": 3, "system": 1}
        assert body["actors"] == {"admin": 2, "system": 1, "owner": 2, "tenant": 0}
        assert (body["bucket"], len(body["buckets"])) == ("hour", 24)
        assert (body["total"], body["previous_total"], body["recovery_used"]) == (5, 1, 1)
        assert (
            body["total"]
            == (await _get(h, admin, f"/admin/audit?target_id={target}&{day}"))["total"]
        )
        hours = [b["security"] + b["moderation"] + b["system"] for b in body["buckets"]]
        assert (hours[0], hours[-1], sum(hours)) == (2, 3, 5)
        # Days: an event one second before midnight in IST stays on its own day.
        body = await summary("date_from=2026-12-20&date_to=2026-12-22")
        assert body["bucket"] == "day"
        days = [b["security"] + b["moderation"] + b["system"] for b in body["buckets"]]
        assert days == [1, 5, 1]
        assert (await summary(f"{day}&actor_role=owner"))["total"] == 2


async def test_t33_06_audit_entries_are_redacted() -> None:
    async with _harness() as h:
        admin, owner = await h.account("admin"), await h.account("owner")
        target = uuid4()
        secret = {
            name: f"HIDDEN-{name}"
            for name in (
                "ip_address",
                "user_agent",
                "email",
                "phone",
                "password_hash",
                "token_hash",
                "totp_secret",
                "cookie",
                "review_notes",
                "added_later",
            )
        }
        await _audit(
            h,
            target=target,
            actor=owner.id,
            reason="Photos <b>match</b>",
            before={"status": "pending_review", **secret},
            after={"status": "approved", "verified_by": {"status": "kept", **secret}, **secret},
            ip="198.51.100.201",
        )
        for path in (f"/admin/audit?target_id={target}", "/admin/overview"):
            response = await h.web(admin, "GET", path)
            assert response.status_code == 200
            body = response.json()
            entry = next(
                item
                for item in body.get("items", body.get("recent_activity"))
                if item["target_id"] == str(target)
            )
            on_audit_page = path != "/admin/overview"
            fields = {"id", "created_at", "actor", "action", "target_type", "target_id"}
            fields |= {"reason", "before", "after"}
            assert set(entry) == (fields | {"target_user"} if on_audit_page else fields)
            account = {"id": str(owner.id), "role": "owner"}
            assert entry["actor"] == (
                {
                    **account,
                    "display_name": owner.user.email,
                    "email": owner.user.email,
                    "phone": None,
                    "avatar_url": None,
                }
                if on_audit_page
                else {**account, "display_name": "Owner"}
            )
            assert entry.get("target_user") is None
            assert entry["reason"] == "Photos <b>match</b>"
            assert entry["before"] == {"status": "pending_review"}
            assert entry["after"] == {"status": "approved", "verified_by": {"status": "kept"}}
            assert "HIDDEN" not in response.text and "198.51.100.201" not in response.text
            if not on_audit_page:
                assert owner.user.email not in response.text

        # The actor's name is read live, so one entry covers every profile name on both routes.
        async with system_transaction(h.factory) as session:
            session.add(
                UserProfile(
                    id=uuid4(),
                    user_id=owner.id,
                    full_name="Pema Lhamo",
                    phone="+91 98000 03210",
                    avatar_url="https://res.cloudinary.com/demo/pema.jpg",
                )
            )
        await _audit(
            h, actor=admin.id, action="owner.suspended", type="user", target=owner.id, reason="Test"
        )
        response = await h.web(admin, "GET", f"/admin/audit?target_id={owner.id}")
        assert response.headers["cache-control"] == _NO_STORE
        (suspended,) = response.json()["items"]
        assert suspended["actor"]["email"] == admin.user.email
        assert suspended["target_user"] == {
            "id": str(owner.id),
            "role": "owner",
            "display_name": "Pema Lhamo",
            "email": owner.user.email,
            "avatar_url": "https://res.cloudinary.com/demo/pema.jpg",
        }
        assert "03210" not in response.text  # only an actor's phone number is returned
        # Only this test's accounts: other suites leave placeholder hashes in the shared database.
        assert {suspended["actor"]["id"], suspended["target_user"]["id"]} == {
            str(admin.id),
            str(owner.id),
        }
        for account_id in (admin.id, owner.id):
            (stored,) = await h.system_rows(
                "SELECT password_hash FROM public.users WHERE id = :id", id=account_id
            )
            is_real_hash = stored["password_hash"].startswith("$argon2id$")
            assert is_real_hash, account_id
            leaked = stored["password_hash"] in response.text
            assert not leaked, account_id
        (acted,) = (await _get(h, admin, f"/admin/audit?target_id={target}"))["items"]
        assert acted["actor"]["phone"] == "+91 98000 03210"
        assert acted["actor"]["avatar_url"] == "https://res.cloudinary.com/demo/pema.jpg"
        for name, shown in (
            ("owner@example.test", "Owner"),
            ("+91 98000 00033", "Owner"),
            ("Pema 98000 00033 Lhamo", "Owner"),
            ("203.0.113.77", "Owner"),
            ("Pema 2001:db8::1", "Owner"),
            ("   ", "Owner"),
            ("Dr. A. K. Sharma", None),
            ("Jean-Luc O'Connor", None),
            ("\u092a\u094d\u0930\u093f\u092f\u093e \u0926\u0947\u0935\u0940", None),
        ):
            # Only the account itself may change its profile under RLS.
            async with verified_transaction(h.factory, owner.id, "owner") as session:
                renamed = await session.execute(
                    text(
                        "UPDATE public.user_profiles SET full_name = :name "
                        "WHERE user_id = :owner RETURNING full_name"
                    ),
                    {"name": name, "owner": owner.id},
                )
                assert renamed.scalar_one() == name
            for path in (f"/admin/audit?target_id={target}", "/admin/overview"):
                body = await _get(h, admin, path)
                entries = body["items"] if "items" in body else body["recent_activity"]
                actor = next(e["actor"] for e in entries if e["target_id"] == str(target))
                # The dashboard shows the role in place of a contact-like name.
                fallback = shown if path == "/admin/overview" else owner.user.email
                assert actor["display_name"] == (fallback if shown else name), (path, name)


async def test_t33_07_audit_log_cannot_be_changed() -> None:
    async with _harness() as h:
        admin = await h.account("admin")
        entry = await _audit(h, actor=admin.id, reason="Original")
        privileges = await h.system_rows(
            "SELECT p.name, has_table_privilege('dormiostay_app', 'public.audit_logs', p.name) "
            "AS allowed FROM (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), "
            "('TRUNCATE')) p(name)"
        )
        assert {row["name"] for row in privileges if row["allowed"]} == {"SELECT", "INSERT"}
        writes = (
            "UPDATE public.audit_logs SET reason = 'Changed'",
            "DELETE FROM public.audit_logs",
            "TRUNCATE public.audit_logs",
        )
        for sql in writes:
            for role in ("admin", "system"):
                with pytest.raises(DBAPIError) as caught:
                    if role == "admin":
                        async with verified_transaction(h.factory, admin.id, "admin") as session:
                            await session.execute(text(sql))
                    else:
                        await _system(h, sql)
                assert _sqlstate(caught.value) == "42501", (role, sql)

        # The trigger stops the table owner too, which no grant or policy would.
        owner_url, db_name = _postgres_env_or_fail("DATABASE_URL_DIRECT")
        engine = create_async_engine(owner_url)
        try:
            for sql in writes:
                async with engine.connect() as conn:
                    await verify_test_connection(conn, db_name)
                    with pytest.raises(DBAPIError, match="append-only|immutable"):
                        await conn.execute(text(sql))
        finally:
            await engine.dispose()
        kept = await h.rows("SELECT reason FROM public.audit_logs WHERE id = :id", id=entry)
        assert kept == [{"reason": "Original"}]


async def test_t33_08_overview_is_under_two_seconds_with_50000_audit_rows() -> None:
    async with _harness() as h:
        admin, tenant = await h.account("admin"), await h.account("tenant")
        started = time.perf_counter()
        await _system(
            h,
            "INSERT INTO public.audit_logs (id, actor_id, action, target_type, target_id, before, "
            "after, reason, ip, created_at) "
            "SELECT gen_random_uuid(), CASE WHEN n % 3 > 0 THEN CAST(:actor AS uuid) END, "
            "'property.approve', 'property', gen_random_uuid(), "
            """'{"status": "pending_review", "review_version": 1}'::jsonb, """
            """'{"status": "approved", "review_version": 2}'::jsonb, """
            "'Benchmark row', '203.0.113.7'::inet, now() - n * interval '1 minute' "
            "FROM generate_series(1, :rows) AS n",
            actor=admin.id,
            rows=_BENCHMARK_ROWS,
        )
        seeded = time.perf_counter() - started

        # The measured connection is the restricted role, bound by forced RLS.
        role = await h.rows(
            "SELECT current_user AS name, r.rolsuper, r.rolbypassrls, c.relforcerowsecurity, "
            "(SELECT count(*) FROM public.audit_logs) AS visible FROM pg_roles r, pg_class c "
            "WHERE r.rolname = current_user AND c.oid = 'public.audit_logs'::regclass"
        )
        visible = role[0].pop("visible")
        assert role == [
            {
                "name": "dormiostay_app",
                "rolsuper": False,
                "rolbypassrls": False,
                "relforcerowsecurity": True,
            }
        ]
        assert visible >= _BENCHMARK_ROWS
        async with verified_transaction(h.factory, tenant.id, "tenant") as session:
            hidden = await session.scalar(text("SELECT count(*) FROM public.audit_logs"))
        assert hidden == 0

        async def median(path: str) -> float:
            times = []
            for _ in range(5):
                begun = time.perf_counter()
                await _get(h, admin, path)
                times.append(time.perf_counter() - begun)
            print(f"T33_BENCHMARK {path} " + " ".join(f"{t * 1000:.1f}ms" for t in times))
            return statistics.median(times)

        print(
            f"\nT33_BENCHMARK rows={visible} seed={seeded:.2f}s role=dormiostay_app forced_rls=on"
        )
        assert len((await _get(h, admin, "/admin/overview"))["recent_activity"]) == 10
        # The target applies to the overview: the median of five calls, so that one pause on a
        # shared CI runner does not decide it. The audit list is measured for the report only.
        assert await median("/admin/overview") < _LIMIT_SECONDS
        await median("/admin/audit")
        await median("/admin/audit?actor_role=admin&offset=10000")
        today = datetime.now(UTC).date()
        await median(f"/admin/audit/summary?date_from={today - timedelta(days=29)}&date_to={today}")
        body = await _get(h, admin, "/admin/audit?actor_role=admin&offset=10000&limit=50")
        assert (len(body["items"]), body["total"]) == (50, _AUDIT_TOTAL_CAP)
        assert body["total_capped"] is True
        await _check_audit_plans(h, admin)


async def _check_audit_plans(h: Harness, admin: Account) -> None:
    """Print each plan of an unfiltered /admin/audit, and prove that counting stops at the cap.

    The exact count that T-46 replaced is planned as well, so one run shows both timings.
    """
    engine = h.factory.kw["bind"].sync_engine
    sent: list[tuple[str, Any]] = []

    def record(_c: Any, _cur: Any, sql: str, params: Any, _ctx: Any, _many: bool) -> None:
        if sql.lstrip().upper().startswith("SELECT") and "audit_logs" in sql:
            sent.append((sql, params))

    event.listen(engine, "before_cursor_execute", record)
    try:
        await _get(h, admin, "/admin/audit")
    finally:
        event.remove(engine, "before_cursor_execute", record)
    assert len(sent) == 2, "one page and one total"
    plans = [("total" if "count(" in sql.lower() else "page", sql, params) for sql, params in sent]
    plans.append(("exact_total_before_t46", "SELECT count(id) FROM public.audit_logs", ()))
    scanned: dict[str, int] = {}
    for name, sql, params in plans:
        async with verified_transaction(h.factory, admin.id, "admin") as session:
            plan = await (await session.connection()).exec_driver_sql(
                f"EXPLAIN (ANALYZE, BUFFERS) {sql}", params
            )
            lines = [str(row[0]) for row in plan]
        print(f"T33_AUDIT_PLAN {name}")
        print("\n".join(f"  {line}" for line in lines))
        # Parallel workers report rows per loop, so multiply before comparing.
        scans = [
            re.search(r"actual time=\S+ rows=([\d.]+) loops=(\d+)", line)
            for line in lines
            if re.search(r"Scan.* audit_logs", line)
        ]
        scanned[name] = sum(round(float(m[1]) * int(m[2])) for m in scans if m)
    assert scanned["total"] == _AUDIT_TOTAL_CAP
    assert scanned["exact_total_before_t46"] >= _BENCHMARK_ROWS
