"""Disposable PostgreSQL integration test for visit-gated reviews (0018_property_reviews)."""

from __future__ import annotations

import asyncio
import os
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.db.grant_allowlist import (
    PUBLIC_FUNCTIONS,
    allowed_privileges,
    read_runtime_privileges,
)
from app.db.migration_inventory import expected_inventory, read_inventory
from app.db.models import User
from app.db.repositories import property_repo, report_repo, review_repo
from app.db.session import (
    create_engine,
    set_session_identity,
    verified_read_snapshot,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.services import review_service

pytestmark = pytest.mark.anyio


def _target(key: str, name: str, role: str) -> str:
    raw = os.environ.get(key)
    if not raw:
        pytest.fail(f"Missing {key} for opted-in review tests")
    url = validate_test_url(raw, name)
    ports = {"dormiostay_t03_test_ci": 5432, "dormiostay_t03_test_reviews": 55439}
    if (
        name not in ports
        or (url.host, url.port or 5432, url.username) != ("127.0.0.1", ports[name], role)
        or url.query
    ):
        pytest.fail("Unsafe review test target")
    return url.render_as_string(hide_password=False)


async def _verify(engine: AsyncEngine, name: str, role: str) -> None:
    async with engine.connect() as conn:
        await verify_test_connection(conn, name)
        if not await conn.scalar(
            text("SELECT current_user = session_user AND current_user = :role"), {"role": role}
        ):
            raise RuntimeError("Unexpected review test login")
        if role == "dormiostay_app":
            async with AsyncSession(bind=conn) as session:
                await verify_runtime_role(session)


async def test_property_reviews_rls_grants_and_lifecycle() -> None:
    if os.environ.get("T06_POSTGRES_TEST") != "1":
        pytest.skip("Disposable PostgreSQL opt-in required")
    name = os.environ.get("TEST_DATABASE_NAME", "")
    owner_url = _target("DATABASE_URL_DIRECT", name, "neondb_owner")
    app_url = _target("TEST_DATABASE_URL", name, "dormiostay_app")
    owner_engine = create_engine(owner_url)
    app_engine = create_engine(app_url)
    try:
        await _verify(owner_engine, name, "neondb_owner")
        await _verify(app_engine, name, "dormiostay_app")
        async with owner_engine.connect() as conn:
            assert await read_inventory(conn) == expected_inventory("0019_home_hero_themes")
            assert await read_runtime_privileges(conn) == allowed_privileges(
                "0019_home_hero_themes"
            ) | {f"PUBLIC:function:{fn}" for fn in PUBLIC_FUNCTIONS}
        await _exercise(owner_engine, app_engine)
    finally:
        await owner_engine.dispose()
        await app_engine.dispose()


async def _exercise(owner_engine: AsyncEngine, app_engine: AsyncEngine) -> None:
    owner_factory = async_sessionmaker(owner_engine, expire_on_commit=False)
    app_factory = async_sessionmaker(app_engine, expire_on_commit=False)
    tenant_a = uuid4()
    tenant_b = uuid4()
    owner_id = uuid4()
    other_owner_id = uuid4()
    admin_id = uuid4()
    cat_id = uuid4()
    prop_id = uuid4()
    visit_pending_id = uuid4()
    visit_accepted_id = uuid4()

    try:
        # 2. Seed isolated fixtures under owner/system context.
        async with owner_factory() as s, s.begin():
            await set_session_identity(s, role="system")
            await s.execute(
                text("INSERT INTO public.property_categories (id,name) VALUES (:id,:name)"),
                {"id": cat_id, "name": f"Review test {cat_id}"},
            )
            await s.execute(
                text("""
                    INSERT INTO public.users (
                        id, email, password_hash, role, status, email_verified_at
                    )
                    VALUES
                        (:ta, :ta_e, 'x', 'tenant', 'active', now()),
                        (:tb, :tb_e, 'x', 'tenant', 'active', now()),
                        (:ow, :ow_e, 'x', 'owner', 'active', now()),
                        (:oo, :oo_e, 'x', 'owner', 'active', now()),
                        (:ad, :ad_e, 'x', 'admin', 'active', now())
                """),
                {
                    "ta": tenant_a,
                    "ta_e": f"ta-{tenant_a.hex[:8]}@example.test",
                    "tb": tenant_b,
                    "tb_e": f"tb-{tenant_b.hex[:8]}@example.test",
                    "ow": owner_id,
                    "ow_e": f"ow-{owner_id.hex[:8]}@example.test",
                    "oo": other_owner_id,
                    "oo_e": f"oo-{other_owner_id.hex[:8]}@example.test",
                    "ad": admin_id,
                    "ad_e": f"ad-{admin_id.hex[:8]}@example.test",
                },
            )
            await s.execute(
                text("""
                    INSERT INTO public.user_profiles (user_id, full_name)
                    VALUES (:ta, 'Aarav Sharma'), (:tb, 'Maya Rai')
                """),
                {"ta": tenant_a, "tb": tenant_b},
            )
            await s.execute(
                text("""
                    INSERT INTO public.host_applications (
                        id, owner_id, status, legal_name, contact_phone, property_address
                    )
                    VALUES (:id, :ow, 'approved', 'Host Owner', '9800000000', 'Tadong, Gangtok')
                """),
                {"id": uuid4(), "ow": owner_id},
            )
            await s.execute(
                text("""
                    INSERT INTO public.properties (id, owner_id, category_id, name, slug, status)
                    VALUES (:pid, :ow, :cid, 'Test Stay PG', :slug, 'approved')
                """),
                {
                    "pid": prop_id,
                    "ow": owner_id,
                    "cid": cat_id,
                    "slug": f"test-stay-{prop_id.hex[:8]}",
                },
            )
        # Seed visits via the real tenant/owner lifecycle enforced by the 0011 trigger.
        when = datetime.now(UTC) - timedelta(days=2)
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="tenant", user_id=tenant_b)
            await s.execute(
                text("""
                    INSERT INTO public.visits (id, property_id, tenant_id, requested_datetime)
                    VALUES (:vp, :pid, :tb, :when)
                """),
                {"vp": visit_pending_id, "pid": prop_id, "tb": tenant_b, "when": when},
            )
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="tenant", user_id=tenant_a)
            await s.execute(
                text("""
                    INSERT INTO public.visits (id, property_id, tenant_id, requested_datetime)
                    VALUES (:va, :pid, :ta, :when)
                """),
                {"va": visit_accepted_id, "pid": prop_id, "ta": tenant_a, "when": when},
            )
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="owner", user_id=owner_id)
            await s.execute(
                text("UPDATE public.visits SET status = 'accepted' WHERE id = :va"),
                {"va": visit_accepted_id},
            )

        # 3. Runtime role: pending visit CANNOT insert a review (RLS denies).
        with pytest.raises(DBAPIError) as denial:
            async with app_factory() as s, s.begin():
                await set_session_identity(s, role="tenant", user_id=tenant_b)
                await review_repo.insert_review(
                    s,
                    property_id=prop_id,
                    tenant_id=tenant_b,
                    visit_request_id=visit_pending_id,
                    rating=5,
                    cleanliness_rating=5,
                    food_rating=None,
                    wifi_power_rating=4,
                    safety_rating=5,
                    comment="Should fail RLS",
                )

        assert getattr(denial.value.orig, "sqlstate", None) == "42501"
        with pytest.raises(DBAPIError) as accepted:
            async with app_factory() as s, s.begin():
                await set_session_identity(s, role="tenant", user_id=tenant_a)
                await s.execute(
                    text(
                        "INSERT INTO public.property_reviews "
                        "(property_id,tenant_id,visit_request_id,rating) VALUES (:p,:t,:v,5)"
                    ),
                    {"p": prop_id, "t": tenant_a, "v": visit_accepted_id},
                )
        assert getattr(accepted.value.orig, "sqlstate", None) == "42501"
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="tenant", user_id=tenant_a)
            result = await s.execute(
                text(
                    "UPDATE public.visits SET status='completed', "
                    "tenant_confirmed_completed_at=now() WHERE id=:v RETURNING id"
                ),
                {"v": visit_accepted_id},
            )
            assert result.scalar_one() == visit_accepted_id
        # 4. Tenant-confirmed completion unlocks the visit.
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="tenant", user_id=tenant_a)
            created = await review_repo.insert_review(
                s,
                property_id=prop_id,
                tenant_id=tenant_a,
                visit_request_id=visit_accepted_id,
                rating=5,
                cleanliness_rating=4,
                food_rating=None,
                wifi_power_rating=5,
                safety_rating=5,
                comment="Great quiet PG near campus.",
            )
            rev_id = created.id

        # 5. Duplicate review violates the live visit index.
        with pytest.raises(IntegrityError) as duplicate:
            async with app_factory() as s, s.begin():
                await set_session_identity(s, role="tenant", user_id=tenant_a)
                await review_repo.insert_review(
                    s,
                    property_id=prop_id,
                    tenant_id=tenant_a,
                    visit_request_id=visit_accepted_id,
                    rating=4,
                    cleanliness_rating=None,
                    food_rating=None,
                    wifi_power_rating=None,
                    safety_rating=None,
                    comment="Duplicate",
                )

        assert getattr(duplicate.value.orig, "sqlstate", None) == "23505"
        with pytest.raises(DBAPIError) as protected:
            async with app_factory() as s, s.begin():
                await set_session_identity(s, role="tenant", user_id=tenant_a)
                await s.execute(
                    text("UPDATE public.property_reviews SET status='hidden' WHERE id=:id"),
                    {"id": rev_id},
                )
        assert getattr(protected.value.orig, "sqlstate", None) == "42501"
        # 6. Guest can read published review summary & privacy-safe author name.
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="guest")
            summary = await review_repo.get_rating_summary_for_property(s, prop_id)
            assert await property_repo.get_detail_rating(s, prop_id) == (5.0, 1)
            assert summary["review_count"] == 1
            assert summary["rating_avg"] == 5.0
            assert summary["cleanliness_avg"] == 4.0
            assert summary["food_avg"] is None
            names = await review_repo.fetch_author_names(s, [rev_id])
            assert names[rev_id] == "Aarav Sharma"

        # 7. Wrong owner CANNOT reply; real owner CAN reply.
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="owner", user_id=other_owner_id)
            res = await s.execute(
                text(
                    "UPDATE public.property_reviews "
                    "SET owner_reply = 'Hack', owner_replied_at = now() WHERE id = :id RETURNING id"
                ),
                {"id": rev_id},
            )
            assert res.scalar_one_or_none() is None

        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="owner", user_id=owner_id)
            locked = await review_repo.get_review_with_property(s, rev_id)
            assert locked is not None and locked[1].owner_id == owner_id
            res = await s.execute(
                text(
                    "UPDATE public.property_reviews "
                    "SET owner_reply = 'Thank you for visiting!', owner_replied_at = now() "
                    "WHERE id = :id RETURNING id"
                ),
                {"id": rev_id},
            )
            assert res.scalar_one() == rev_id

        # 8. Owner CAN report the review into the existing reports table.
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="owner", user_id=owner_id)
            rep = await report_repo.insert_report(
                s,
                reporter_id=owner_id,
                target_type="review",
                target_id=rev_id,
                visit_id=None,
                reason="inappropriate_content",
                details="Checking real review report persistence.",
            )
            assert rep.target_type == "review"

        # 9. Admin hides the review; guest summary immediately drops to 0.
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="admin", user_id=admin_id)
            await s.execute(
                text(
                    "UPDATE public.property_reviews SET status = 'hidden', "
                    "moderation_reason='Author only' WHERE id = :id"
                ),
                {"id": rev_id},
            )

        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="guest")
            summary_after = await review_repo.get_rating_summary_for_property(s, prop_id)
            assert await property_repo.get_detail_rating(s, prop_id) == (None, 0)
            assert summary_after["review_count"] == 0
            assert summary_after["rating_avg"] is None

            public = await review_service.list_property_reviews(
                s, property_id_or_slug=str(prop_id), viewer=None, limit=5, offset=0
            )
            assert public.items == [] and public.total == 0
            assert "Author only" not in public.model_dump_json()
            assert await review_repo.fetch_author_names(s, [rev_id, tenant_b]) == {}

        async with verified_read_snapshot(app_factory, tenant_a, "tenant") as s:
            tenant = await s.get(User, tenant_a)
            assert tenant is not None
            private = await review_service.list_property_reviews(
                s, property_id_or_slug=str(prop_id), viewer=tenant, limit=5, offset=0
            )
            assert private.items == [] and private.total == 0
            assert not private.viewer_state.can_review
            assert private.viewer_state.my_reviews[0].moderation_reason == "Author only"

        # Hidden rows occupy their visit, and a tenant cannot delete them to bypass moderation.
        with pytest.raises(DBAPIError) as hidden:
            async with app_factory() as s, s.begin():
                await set_session_identity(s, role="tenant", user_id=tenant_a)
                await s.execute(
                    text("UPDATE public.property_reviews SET deleted_at=now() WHERE id=:id"),
                    {"id": rev_id},
                )
        assert getattr(hidden.value.orig, "sqlstate", None) == "42501"
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="admin", user_id=admin_id)
            await s.execute(
                text(
                    "UPDATE public.property_reviews SET status='published', "
                    "moderation_reason=NULL WHERE id=:id"
                ),
                {"id": rev_id},
            )
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="tenant", user_id=tenant_a)
            assert (
                await s.scalar(
                    text(
                        "UPDATE public.property_reviews SET deleted_at=now() "
                        "WHERE id=:id RETURNING id"
                    ),
                    {"id": rev_id},
                )
                == rev_id
            )

        async def submit(session: AsyncSession) -> UUID:
            await set_session_identity(session, role="tenant", user_id=tenant_a)
            row = await review_repo.insert_review(
                session,
                property_id=prop_id,
                tenant_id=tenant_a,
                visit_request_id=visit_accepted_id,
                rating=4,
                cleanliness_rating=None,
                food_rating=None,
                wifi_power_rating=None,
                safety_rating=None,
                comment="New submission",
            )
            assert row.owner_reply is None and row.owner_replied_at is None
            return row.id

        waiter: asyncio.Future[int] = asyncio.get_running_loop().create_future()

        async def contender() -> str:
            try:
                async with app_factory() as second, second.begin():
                    waiter.set_result(
                        int((await second.execute(text("SELECT pg_backend_pid()"))).scalar_one())
                    )
                    await submit(second)
            except IntegrityError as exc:
                return str(getattr(exc.orig, "sqlstate", None))
            return "unexpected success"

        async with asyncio.timeout(12), asyncio.TaskGroup() as tasks:
            async with app_factory() as first, first.begin():
                fresh_id = await submit(first)
                assert fresh_id != rev_id
                losing = tasks.create_task(contender())
                pid = await waiter
                while not await first.scalar(
                    text("SELECT pg_backend_pid() = ANY(pg_blocking_pids(:pid))"), {"pid": pid}
                ):
                    assert not losing.done()
                    await asyncio.sleep(0.02)
            assert await losing == "23505"
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="tenant", user_id=tenant_a)
            mine = await review_repo.tenant_reviews(s, prop_id, tenant_a)
            assert [row.id for row in mine] == [fresh_id]
            assert await property_repo.get_detail_rating(s, prop_id) == (4.0, 1)
            assert (
                await s.scalar(
                    text(
                        "SELECT owner_reply FROM public.property_reviews "
                        "WHERE id=:id AND deleted_at IS NOT NULL"
                    ),
                    {"id": rev_id},
                )
                == "Thank you for visiting!"
            )
        # A second completed visit on the same listing has independent eligibility.
        second_id = uuid4()
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="tenant", user_id=tenant_a)
            await s.execute(
                text(
                    "INSERT INTO public.visits "
                    "(id,property_id,tenant_id,requested_datetime) VALUES (:v,:p,:t,:dt)"
                ),
                {"v": second_id, "p": prop_id, "t": tenant_a, "dt": when + timedelta(days=1)},
            )
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="owner", user_id=owner_id)
            await s.execute(
                text("UPDATE public.visits SET status='accepted' WHERE id=:v"), {"v": second_id}
            )
        async with app_factory() as s, s.begin():
            await set_session_identity(s, role="tenant", user_id=tenant_a)
            await s.execute(
                text(
                    "UPDATE public.visits SET status='completed', "
                    "tenant_confirmed_completed_at=now() WHERE id=:v"
                ),
                {"v": second_id},
            )
        async with verified_read_snapshot(app_factory, tenant_a, "tenant") as s:
            tenant = await s.get(User, tenant_a)
            assert tenant is not None
            state = await review_service.list_property_reviews(
                s, property_id_or_slug=str(prop_id), viewer=tenant, limit=1, offset=0
            )
            assert [v.visit_request_id for v in state.viewer_state.eligible_visits] == [second_id]
            assert state.viewer_state.can_review
            assert state.total == state.summary.review_count == len(state.items) == 1
            assert "visit_request_id" not in state.items[0].model_dump()
            assert "moderation_reason" not in state.items[0].model_dump()
            async with app_factory() as writer, writer.begin():
                await set_session_identity(writer, role="tenant", user_id=tenant_a)
                await review_repo.insert_review(
                    writer,
                    property_id=prop_id,
                    tenant_id=tenant_a,
                    visit_request_id=second_id,
                    rating=5,
                    cleanliness_rating=None,
                    food_rating=None,
                    wifi_power_rating=None,
                    safety_rating=None,
                    comment="Another completed visit",
                )
            assert await property_repo.get_detail_rating(s, prop_id) == (4.0, 1)
        async with verified_read_snapshot(app_factory, tenant_a, "tenant") as s:
            assert await property_repo.get_detail_rating(s, prop_id) == (4.5, 2)
            assert len(await review_repo.tenant_reviews(s, prop_id, tenant_a)) == 2
            assert not await review_repo.eligible_visits(s, prop_id, tenant_a)
    finally:
        # Clean up isolated synthetic records.
        async with owner_factory() as s, s.begin():
            await set_session_identity(s, role="system")
            await s.execute(
                text("DELETE FROM public.reports WHERE target_type = 'review' AND target_id = :id"),
                {"id": locals().get("rev_id", uuid4())},
            )
            await s.execute(
                text("DELETE FROM public.properties WHERE id = :pid"),
                {"pid": prop_id},
            )
            await s.execute(
                text("DELETE FROM public.property_categories WHERE id=:id"), {"id": cat_id}
            )
            await s.execute(
                text("DELETE FROM public.host_applications WHERE owner_id = :ow"),
                {"ow": owner_id},
            )
            await s.execute(
                text("DELETE FROM public.user_profiles WHERE user_id IN (:ta, :tb)"),
                {"ta": tenant_a, "tb": tenant_b},
            )
            await s.execute(
                text("DELETE FROM public.users WHERE id IN (:ta, :tb, :ow, :oo, :ad)"),
                {
                    "ta": tenant_a,
                    "tb": tenant_b,
                    "ow": owner_id,
                    "oo": other_owner_id,
                    "ad": admin_id,
                },
            )
