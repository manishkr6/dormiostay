"""Real restricted-role PostgreSQL integration tests for T-29 visit requests.

Covers the 0011 schema, forced RLS, column/state-machine triggers, least-privilege grants,
participant contact privacy (D5), full lifecycle + reschedule + no-show (D1), duplicate active
visit uniqueness (D2), owner/tenant cancellation (D3), Admin read-only RLS (D4), Web CSRF /
native Bearer / mixed-credential guards, private caching, concurrent creation and transition
races, atomic transaction rollback, and visits whose listing tenants can no longer see.

Writes go only to the validated disposable database through `dormiostay_app`.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import sys
import warnings
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.errors import AppError
from app.core.security import hash_password
from app.db.models import (
    HostApplication,
    Location,
    Property,
    PropertyCategory,
    RoomConfiguration,
    User,
    UserProfile,
    UserSession,
)
from app.db.repositories import visit_repo
from app.db.session import (
    create_engine,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.host_application import AdminOwnerAccountStatusRequest
from app.schemas.property import AdminPropertyModerationRequest
from app.schemas.visit import VisitCreateRequest, VisitPatchRequest
from app.services import host_application_service, property_service, visit_service

pytestmark = pytest.mark.anyio

_T29_TARGETS = {
    "dormiostay_t03_test_t29": 5433,
    "dormiostay_t03_test_ci": 5432,
}
_ORIGIN = "http://localhost:5173"
_NO_STORE = "private, no-store"
_CONTENTION_TIMEOUT_S = 10.0


def _postgres_env_or_fail() -> tuple[str, str]:
    enabled = os.environ.get("T06_POSTGRES_TEST") == "1"
    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not enabled:
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    if not raw_url or not db_name:
        pytest.fail("T06_POSTGRES_TEST=1 requires TEST_DATABASE_URL and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    if db_name not in _T29_TARGETS or (
        validated.host,
        validated.port or 5432,
        validated.username,
    ) != ("127.0.0.1", _T29_TARGETS[db_name], "dormiostay_app"):
        pytest.fail("Unexpected T-29 runtime endpoint or login.")
    return str(validated.render_as_string(hide_password=False)), db_name


def _settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin=_ORIGIN,  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t29-pg-integration-csrf-secret-key-32chars",
        rate_limit_enabled=False,
    )


def _make_app(cfg: Settings) -> Any:
    app = create_app(cfg)
    app.dependency_overrides[get_settings] = lambda: cfg
    return app


@asynccontextmanager
async def _runtime_session_factory() -> AsyncIterator[
    tuple[async_sessionmaker[AsyncSession], Settings]
]:
    db_url, db_name = _postgres_env_or_fail()
    cfg = _settings(db_url)
    engine = create_engine(db_url)
    try:
        async with engine.connect() as conn:
            await verify_test_connection(conn, db_name)
            assert await conn.scalar(text("SELECT current_user")) == "dormiostay_app"
        factory = async_sessionmaker(engine, expire_on_commit=False)
        async with factory() as guard:
            await verify_runtime_role(guard)
            # The 0011 schema must be present (the runtime role cannot read alembic_version).
            assert await guard.scalar(text("SELECT to_regclass('public.visits') IS NOT NULL"))
        yield factory, cfg
    finally:
        await engine.dispose()


async def _create_user_with_session(
    factory: async_sessionmaker[AsyncSession],
    *,
    role: str,
    status: str = "active",
    verified: bool = True,
    phone: str | None = None,
    full_name: str = "Test User",
) -> tuple[UUID, str]:
    user_id = uuid4()
    raw_token = f"t29-tok-{uuid4().hex}"
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    now = datetime.now(UTC)

    async with system_transaction(factory) as session:
        session.add(
            User(
                id=user_id,
                email=f"t29-{user_id.hex[:10]}@example.com",
                password_hash=hash_password("StrongPass123!"),
                role=role,
                status=status,
                email_verified_at=now if verified else None,
            )
        )
        await session.flush()
        session.add(UserProfile(user_id=user_id, full_name=full_name, phone=phone))
        session.add(
            UserSession(
                user_id=user_id,
                token_hash=token_hash,
                expires_at=now + timedelta(hours=2),
                absolute_expires_at=now + timedelta(days=7),
                last_activity_at=now,
            )
        )
        if role == "owner":
            session.add(
                HostApplication(
                    owner_id=user_id,
                    status="approved",
                    legal_name="T29 Legal Name",
                    business_name="T29 Stays",
                    contact_phone="+919800000029",
                    property_address="Owner private host address",
                )
            )
    return user_id, raw_token


async def _create_approved_property(
    factory: async_sessionmaker[AsyncSession],
    *,
    owner_id: UUID,
    prop_status: str = "approved",
) -> tuple[UUID, UUID, UUID]:
    loc_id = uuid4()
    cat_id = uuid4()
    prop_id = uuid4()
    room_id = uuid4()
    # Catalog rows are Admin-writable only (0003 RLS), as in the T-28 fixtures.
    admin_id, _ = await _create_user_with_session(factory, role="admin")
    async with verified_transaction(factory, admin_id, "admin") as session:
        session.add(
            Location(
                id=loc_id, name=f"Tadong-{loc_id.hex[:6]}", type="neighbourhood", is_active=True
            )
        )
        session.add(PropertyCategory(id=cat_id, name=f"PG-{cat_id.hex[:6]}", is_active=True))
    async with system_transaction(factory) as session:
        session.add(
            Property(
                id=prop_id,
                owner_id=owner_id,
                name=f"T29 Listing {prop_id.hex[:6]}",
                slug=f"t29-listing-{prop_id.hex[:10]}",
                category_id=cat_id,
                description="Quiet PG near campus.",
                status=prop_status,
            )
        )
        await session.flush()
        session.add(
            RoomConfiguration(
                id=room_id,
                property_id=prop_id,
                sharing_type="double",
                monthly_rent=6500,
                security_deposit=6500,
                total_beds=10,
                available_beds=4,
                is_active=True,
            )
        )
    return prop_id, room_id, loc_id


def _web_headers(cfg: Settings, raw_token: str) -> tuple[dict[str, str], dict[str, str]]:
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    csrf = generate_session_csrf_token(token_hash, get_csrf_signing_key(cfg))
    return (
        {"Origin": _ORIGIN, "X-CSRF-Token": csrf},
        {cfg.session_cookie_name: raw_token},
    )


def _native_headers(raw_token: str) -> dict[str, str]:
    return {
        "X-Client-Type": "native",
        "Authorization": f"Bearer {raw_token}",
        "Content-Type": "application/json",
    }


async def _event_chain(
    factory: async_sessionmaker[AsyncSession], tenant_id: UUID, visit_id: UUID | str
) -> list[tuple[Any, ...]]:
    """Visit history as (action, from_status, to_status, actor_role, actor_id, note)."""
    async with verified_transaction(factory, tenant_id, "tenant") as session:
        rows = await session.execute(
            text("""
                SELECT action, from_status, to_status, actor_role, actor_id, note
                FROM public.visit_events WHERE visit_id = :vid ORDER BY created_at, id
            """),
            {"vid": visit_id},
        )
        return [tuple(row) for row in rows.all()]


async def _direct_visit(
    factory: async_sessionmaker[AsyncSession],
    tenant_id: UUID,
    property_id: UUID,
    requested: datetime,
    room_configuration_id: UUID | None = None,
    visit_id: UUID | None = None,
) -> UUID:
    """Direct runtime insert as the tenant; the 0011 trigger records the `create` event."""
    visit_id = visit_id or uuid4()
    async with verified_transaction(factory, tenant_id, "tenant") as session:
        await session.execute(
            text("""
                INSERT INTO public.visits
                    (id, property_id, room_configuration_id, tenant_id, requested_datetime)
                VALUES (:vid, :pid, :rid, :tid, :dt)
            """),
            {
                "vid": visit_id,
                "pid": property_id,
                "rid": room_configuration_id,
                "tid": tenant_id,
                "dt": requested,
            },
        )
    return visit_id


async def _load_user(factory: async_sessionmaker[AsyncSession], user_id: UUID) -> User:
    async with system_transaction(factory) as session:
        user = await session.get(User, user_id)
        assert user is not None
        return user


async def _backend_pid(session: AsyncSession) -> int:
    pid = await session.scalar(text("SELECT pg_backend_pid()"))
    assert isinstance(pid, int)
    return pid


async def _await_lock_wait_on(
    factory: async_sessionmaker[AsyncSession], holder_pid: int, competitor: asyncio.Task[Any]
) -> tuple[int, str, str]:
    """Wait (bounded) until PostgreSQL reports a backend blocked by `holder_pid`.

    The holder keeps its transaction open throughout, so the observed wait is real lock
    contention, not timing. Each probe uses a fresh transaction because pg_stat_activity is
    snapshotted per transaction.
    """
    loop = asyncio.get_running_loop()
    deadline = loop.time() + _CONTENTION_TIMEOUT_S
    while True:
        assert not competitor.done(), "competing operation finished while the lock was held"
        async with factory() as probe, probe.begin():
            row = (
                await probe.execute(
                    text("""
                        SELECT pid, wait_event_type, wait_event FROM pg_stat_activity
                        WHERE :holder = ANY(pg_blocking_pids(pid))
                    """),
                    {"holder": holder_pid},
                )
            ).first()
        if row is not None:
            assert row[1] == "Lock"
            return int(row[0]), str(row[1]), str(row[2])
        assert loop.time() < deadline, "no lock contention observed within the bound"
        await asyncio.sleep(0.02)


async def _cancel_and_drain(competitor: asyncio.Task[Any] | None) -> None:
    """Cancel a pending competitor task, await bounded completion, and retrieve exceptions.

    Runs in `finally` blocks after the holder transaction has exited so the task finishes
    before HTTP client or database engine disposal, without masking an in-flight test failure.
    """
    if competitor is None:
        return
    in_flight_exc = sys.exc_info()[0] is not None
    if not competitor.done():
        competitor.cancel()
    try:
        await asyncio.wait_for(competitor, _CONTENTION_TIMEOUT_S)
    except asyncio.CancelledError:
        pass
    except BaseException as cleanup_exc:
        if in_flight_exc:
            warnings.warn(
                f"Competitor cleanup raised {cleanup_exc!r} while unwinding test failure",
                RuntimeWarning,
                stacklevel=2,
            )
        else:
            raise


async def _settle(competitor: asyncio.Task[Any]) -> Any:
    """Bounded completion of a competing request once its lock holder has released."""
    try:
        return await asyncio.wait_for(asyncio.shield(competitor), _CONTENTION_TIMEOUT_S)
    finally:
        await _cancel_and_drain(competitor)


async def test_t29_01_schema_rls_triggers_and_least_privilege_grants() -> None:
    async with _runtime_session_factory() as (factory, _cfg):
        async with factory() as session:
            for tbl in ("visits", "visit_events"):
                row = (
                    await session.execute(
                        text("""
                            SELECT c.relrowsecurity, c.relforcerowsecurity
                            FROM pg_class c
                            JOIN pg_namespace n ON n.oid = c.relnamespace
                            WHERE n.nspname = 'public' AND c.relname = :tbl
                        """),
                        {"tbl": tbl},
                    )
                ).one()
                assert row[0] is True and row[1] is True

            assert not await session.scalar(
                text("SELECT has_table_privilege('dormiostay_app', 'public.visits', 'DELETE')")
            )
            assert not await session.scalar(
                text(
                    "SELECT has_table_privilege('dormiostay_app', 'public.visit_events', 'UPDATE')"
                )
            )
            assert not await session.scalar(
                text(
                    "SELECT has_table_privilege('dormiostay_app', 'public.visit_events', 'DELETE')"
                )
            )

        owner_id, _ = await _create_user_with_session(factory, role="owner", phone="+919800000001")
        tenant_id, _ = await _create_user_with_session(factory, role="tenant")
        prop_id, _, _ = await _create_approved_property(factory, owner_id=owner_id)

        # Direct runtime insert as tenant cannot forge status='accepted'.
        async with verified_transaction(factory, tenant_id, "tenant") as session:
            with pytest.raises(DBAPIError) as exc_info:
                await session.execute(
                    text("""
                        INSERT INTO public.visits
                            (property_id, tenant_id, requested_datetime, status)
                        VALUES (:pid, :tid, :dt, 'accepted')
                    """),
                    {"pid": prop_id, "tid": tenant_id, "dt": datetime.now(UTC) + timedelta(days=2)},
                )
            assert getattr(exc_info.value.orig, "sqlstate", None) == "42501"

        # D7: visit history is written only by the database. The runtime role holds no INSERT
        # privilege on visit_events (table or column), and creation records exactly one event.
        async with factory() as session:
            assert not await session.scalar(
                text(
                    "SELECT has_any_column_privilege("
                    "'dormiostay_app', 'public.visit_events', 'INSERT')"
                )
            )
        visit_id = await _direct_visit(
            factory, tenant_id, prop_id, datetime.now(UTC) + timedelta(days=2)
        )
        assert await _event_chain(factory, tenant_id, visit_id) == [
            ("create", None, "pending", "tenant", tenant_id, None)
        ]
        forged = """
            INSERT INTO public.visit_events (visit_id, actor_id, actor_role, action, to_status)
            VALUES (:vid, :tid, 'tenant', :action, 'pending')
        """
        for action in ("cancel", "accept", "create"):
            # Previously accepted whenever to_status matched the parent's current status.
            async with verified_transaction(factory, tenant_id, "tenant") as session:
                with pytest.raises(DBAPIError) as forged_exc:
                    await session.execute(
                        text(forged), {"vid": visit_id, "tid": tenant_id, "action": action}
                    )
                assert getattr(forged_exc.value.orig, "sqlstate", None) == "42501"
        async with system_transaction(factory) as session:
            with pytest.raises(DBAPIError) as system_exc:
                await session.execute(
                    text(forged), {"vid": visit_id, "tid": tenant_id, "action": "accept"}
                )
            assert getattr(system_exc.value.orig, "sqlstate", None) == "42501"
        # A status change without a participant actor would be unrecorded, so it is refused.
        async with system_transaction(factory) as session:
            with pytest.raises(DBAPIError) as actorless_exc:
                await session.execute(
                    text("UPDATE public.visits SET status = 'cancelled' WHERE id = :vid"),
                    {"vid": visit_id},
                )
            assert getattr(actorless_exc.value.orig, "sqlstate", None) == "42501"
        # The trusted writer is a trigger-only SECURITY DEFINER function the runtime role cannot
        # execute (PostgreSQL also refuses to call trigger functions outside a trigger).
        async with factory() as session:
            writer = (
                await session.execute(
                    text("""
                        SELECT p.prosecdef,
                               has_function_privilege('dormiostay_app', p.oid, 'EXECUTE')
                        FROM pg_proc p
                        WHERE p.oid = 'public.dormiostay_record_visit_event()'::regprocedure
                    """)
                )
            ).one()
            assert tuple(writer) == (True, False)
        # A direct, legal participant transition is recorded by the database exactly once,
        # attributed to the transaction's actor, with the bound note consumed and cleared.
        async with verified_transaction(factory, tenant_id, "tenant") as session:
            await session.execute(
                text("SELECT set_config('app.visit_event_note', 'Plans changed', true)")
            )
            await session.execute(
                text("UPDATE public.visits SET status = 'cancelled' WHERE id = :vid"),
                {"vid": visit_id},
            )
            assert (
                await session.scalar(text("SELECT current_setting('app.visit_event_note', true)"))
                == ""
            )
            assert await session.scalar(text("SELECT current_setting('app.role', true)")) == (
                "tenant"
            )
        assert await _event_chain(factory, tenant_id, visit_id) == [
            ("create", None, "pending", "tenant", tenant_id, None),
            ("cancel", "pending", "cancelled", "tenant", tenant_id, "Plans changed"),
        ]
        for stmt in (
            "UPDATE public.visit_events SET note = 'x' WHERE visit_id = :vid",
            "DELETE FROM public.visit_events WHERE visit_id = :vid",
        ):
            async with verified_transaction(factory, tenant_id, "tenant") as session:
                with pytest.raises(DBAPIError) as history_exc:
                    await session.execute(text(stmt), {"vid": visit_id})
                assert getattr(history_exc.value.orig, "sqlstate", None) == "42501"
        assert len(await _event_chain(factory, tenant_id, visit_id)) == 2


async def test_t29_02_direct_rls_cross_account_and_ineligible_isolation() -> None:
    async with _runtime_session_factory() as (factory, _cfg):
        owner_a, _ = await _create_user_with_session(factory, role="owner", phone="+919800000002")
        owner_b, _ = await _create_user_with_session(factory, role="owner", phone="+919800000003")
        tenant_a, _ = await _create_user_with_session(factory, role="tenant")
        tenant_b, _ = await _create_user_with_session(factory, role="tenant")
        admin_id, _ = await _create_user_with_session(factory, role="admin")
        prop_a, _, _ = await _create_approved_property(factory, owner_id=owner_a)

        visit_id = uuid4()
        async with verified_transaction(factory, tenant_a, "tenant") as session:
            await session.execute(
                text("""
                    INSERT INTO public.visits (id, property_id, tenant_id, requested_datetime)
                    VALUES (:vid, :pid, :tid, :dt)
                """),
                {
                    "vid": visit_id,
                    "pid": prop_a,
                    "tid": tenant_a,
                    "dt": datetime.now(UTC) + timedelta(days=2),
                },
            )

        # Tenant B and Owner B see 0 rows; Admin sees 1 row (read-only D4).
        async with verified_transaction(factory, tenant_b, "tenant") as session:
            assert (
                await session.scalar(
                    text("SELECT count(*) FROM public.visits WHERE id = :vid"), {"vid": visit_id}
                )
                == 0
            )
        async with verified_transaction(factory, owner_b, "owner") as session:
            assert (
                await session.scalar(
                    text("SELECT count(*) FROM public.visits WHERE id = :vid"), {"vid": visit_id}
                )
                == 0
            )
        async with verified_transaction(factory, admin_id, "admin") as session:
            assert (
                await session.scalar(
                    text("SELECT count(*) FROM public.visits WHERE id = :vid"), {"vid": visit_id}
                )
                == 1
            )
            # D4 read-only: forced RLS has no Admin UPDATE policy, so the row is not targetable.
            denied = await session.execute(
                text("UPDATE public.visits SET status = 'accepted' WHERE id = :vid"),
                {"vid": visit_id},
            )
            assert denied.rowcount == 0  # type: ignore[attr-defined]
        async with verified_transaction(factory, tenant_a, "tenant") as session:
            assert (
                await session.scalar(
                    text("SELECT status FROM public.visits WHERE id = :vid"), {"vid": visit_id}
                )
                == "pending"
            )


async def test_t29_03_lifecycle_reschedule_completion_and_contact_privacy() -> None:
    async with _runtime_session_factory() as (factory, cfg):
        owner_id, owner_tok = await _create_user_with_session(
            factory, role="owner", phone="+919811112222", full_name="Owner Name"
        )
        tenant_id, tenant_tok = await _create_user_with_session(
            factory, role="tenant", full_name="Tenant Student"
        )
        prop_id, room_id, _ = await _create_approved_property(factory, owner_id=owner_id)
        app = _make_app(cfg)
        req_dt = (datetime.now(UTC) + timedelta(days=3)).isoformat()
        prop_dt = (datetime.now(UTC) + timedelta(days=4)).isoformat()

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://api.test"
        ) as client:
            t_headers, t_cookies = _web_headers(cfg, tenant_tok)
            create_resp = await client.post(
                "/api/v1/visits",
                json={
                    "property_id": str(prop_id),
                    "room_configuration_id": str(room_id),
                    "requested_datetime": req_dt,
                    "message": "Can I visit at 5 PM?",
                },
                headers=t_headers,
                cookies=t_cookies,
            )
            assert create_resp.status_code == 201
            assert create_resp.headers["cache-control"] == _NO_STORE
            visit_data = create_resp.json()
            visit_id = visit_data["id"]
            assert visit_data["status"] == "pending"
            assert visit_data["owner_phone"] is None

            # Owner proposes new time via native Bearer transport.
            resched_resp = await client.patch(
                f"/api/v1/visits/{visit_id}",
                json={
                    "action": "propose-new-time",
                    "proposed_datetime": prop_dt,
                    "note": "Available next day.",
                },
                headers=_native_headers(owner_tok),
            )
            assert resched_resp.status_code == 200
            assert resched_resp.json()["status"] == "reschedule_requested"
            assert resched_resp.json()["tenant_name"] == "Tenant Student"

            # Tenant confirms new time -> confirmed, owner_phone revealed.
            confirm_resp = await client.patch(
                f"/api/v1/visits/{visit_id}",
                json={"action": "confirm-new-time"},
                headers=t_headers,
                cookies=t_cookies,
            )
            assert confirm_resp.status_code == 200
            assert confirm_resp.json()["status"] == "confirmed"
            assert confirm_resp.json()["owner_phone"] == "+919811112222"

            # D6: completion before the confirmed rescheduled time is a conflict, via the API
            # and directly at the database, and records nothing.
            early_done = await client.patch(
                f"/api/v1/visits/{visit_id}",
                json={"action": "tenant-confirm-completed"},
                headers=t_headers,
                cookies=t_cookies,
            )
            assert early_done.status_code == 409
            assert early_done.json()["error"]["code"] == "VISIT_NOT_YET_DUE"
            assert early_done.headers["cache-control"] == _NO_STORE
            async with verified_transaction(factory, tenant_id, "tenant") as session:
                with pytest.raises(DBAPIError) as early_db:
                    await session.execute(
                        text("""
                            UPDATE public.visits
                            SET status = 'completed', tenant_confirmed_completed_at = now()
                            WHERE id = :vid
                        """),
                        {"vid": visit_id},
                    )
                assert getattr(early_db.value.orig, "sqlstate", None) == "42501"
            assert [e[0] for e in await _event_chain(factory, tenant_id, visit_id)] == [
                "create",
                "propose_new_time",
                "confirm_new_time",
            ]

            # D6 with a rescheduled visit: the original time is still ahead but the confirmed
            # rescheduled time has passed, so the tenant may complete it.
            prop2, _, _ = await _create_approved_property(factory, owner_id=owner_id)
            later_id = await _direct_visit(
                factory, tenant_id, prop2, datetime.now(UTC) + timedelta(days=5)
            )
            async with verified_transaction(factory, owner_id, "owner") as session:
                await session.execute(
                    text("""
                        UPDATE public.visits SET status = 'reschedule_requested',
                            proposed_datetime = now() - interval '1 hour'
                        WHERE id = :vid
                    """),
                    {"vid": later_id},
                )
            confirm_later = await client.patch(
                f"/api/v1/visits/{later_id}",
                json={"action": "confirm-new-time"},
                headers=t_headers,
                cookies=t_cookies,
            )
            assert confirm_later.status_code == 200
            done_resp = await client.patch(
                f"/api/v1/visits/{later_id}",
                json={"action": "tenant-confirm-completed", "note": "Great visit"},
                headers=t_headers,
                cookies=t_cookies,
            )
            assert done_resp.status_code == 200
            assert done_resp.json()["status"] == "completed"
            assert done_resp.json()["tenant_confirmed_completed_at"] is not None
            assert done_resp.json()["owner_phone"] == "+919811112222"
            assert done_resp.json()["owner_response_note"] is None
            assert [
                (e["action"], e["from_status"], e["to_status"], e["actor_role"], e["note"])
                for e in done_resp.json()["events"]
            ] == [
                ("create", None, "pending", "tenant", None),
                ("propose_new_time", "pending", "reschedule_requested", "owner", None),
                ("confirm_new_time", "reschedule_requested", "confirmed", "tenant", None),
                ("tenant_confirm_completed", "confirmed", "completed", "tenant", "Great visit"),
            ]


async def test_t29_04_roles_verification_csrf_bearer_and_room_validation() -> None:
    async with _runtime_session_factory() as (factory, cfg):
        owner_id, owner_tok = await _create_user_with_session(factory, role="owner")
        _, unverified_tok = await _create_user_with_session(factory, role="tenant", verified=False)
        _, suspended_tok = await _create_user_with_session(
            factory, role="tenant", status="suspended"
        )
        tenant_id, tenant_tok = await _create_user_with_session(factory, role="tenant")
        prop_id, room_id, _ = await _create_approved_property(factory, owner_id=owner_id)
        draft_prop_id, _, _ = await _create_approved_property(
            factory, owner_id=owner_id, prop_status="draft"
        )
        app = _make_app(cfg)
        req_dt = (datetime.now(UTC) + timedelta(days=2)).isoformat()

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://api.test"
        ) as client:
            # Unverified tenant -> 403 EMAIL_NOT_VERIFIED
            r_unv = await client.post(
                "/api/v1/visits",
                json={"property_id": str(prop_id), "requested_datetime": req_dt},
                headers=_native_headers(unverified_tok),
            )
            assert r_unv.status_code == 403
            assert r_unv.json()["error"]["code"] == "EMAIL_NOT_VERIFIED"

            # Suspended tenant -> 403 ACCOUNT_DISABLED
            r_susp = await client.post(
                "/api/v1/visits",
                json={"property_id": str(prop_id), "requested_datetime": req_dt},
                headers=_native_headers(suspended_tok),
            )
            assert r_susp.status_code == 403
            assert r_susp.json()["error"]["code"] == "ACCOUNT_DISABLED"

            # Owner cannot create visit -> 403 FORBIDDEN_ROLE
            r_owner = await client.post(
                "/api/v1/visits",
                json={"property_id": str(prop_id), "requested_datetime": req_dt},
                headers=_native_headers(owner_tok),
            )
            assert r_owner.status_code == 403

            # Hidden listing -> uniform 404
            r_hidden = await client.post(
                "/api/v1/visits",
                json={"property_id": str(draft_prop_id), "requested_datetime": req_dt},
                headers=_native_headers(tenant_tok),
            )
            assert r_hidden.status_code == 404
            assert r_hidden.headers["cache-control"] == _NO_STORE

            # Mixed Web cookie + Bearer -> 401
            t_headers, t_cookies = _web_headers(cfg, tenant_tok)
            t_headers["Authorization"] = f"Bearer {tenant_tok}"
            r_mixed = await client.post(
                "/api/v1/visits",
                json={"property_id": str(prop_id), "requested_datetime": req_dt},
                headers=t_headers,
                cookies=t_cookies,
            )
            assert r_mixed.status_code == 400
            assert r_mixed.json()["error"]["code"] == "AMBIGUOUS_CREDENTIALS"
            assert r_mixed.headers["cache-control"] == _NO_STORE

        # Database room ownership (direct runtime-role INSERT, bypassing service validation):
        # the room must belong to the visit's own property and be active.
        prop_b, room_b, _ = await _create_approved_property(factory, owner_id=owner_id)
        inactive_room_id = uuid4()
        async with system_transaction(factory) as session:
            session.add(
                RoomConfiguration(
                    id=inactive_room_id,
                    property_id=prop_id,
                    sharing_type="single",
                    monthly_rent=9000,
                    security_deposit=9000,
                    total_beds=2,
                    available_beds=1,
                    is_active=False,
                )
            )
        async with verified_transaction(factory, tenant_id, "tenant") as session:
            # Both listings and the foreign room are visible to the tenant: only the
            # property/room correlation can refuse the mismatched insert.
            assert (
                await session.scalar(
                    text("SELECT count(*) FROM public.properties WHERE id IN (:a, :b)"),
                    {"a": prop_id, "b": prop_b},
                )
                == 2
            )
            assert (
                await session.scalar(
                    text("SELECT is_active FROM public.room_configurations WHERE id = :r"),
                    {"r": room_b},
                )
                is True
            )
        when = datetime.now(UTC) + timedelta(days=2)
        for label, bad_room in (
            ("foreign active room", room_b),
            ("inactive room", inactive_room_id),
        ):
            refused_id = uuid4()
            with pytest.raises(DBAPIError) as room_exc:
                await _direct_visit(
                    factory,
                    tenant_id,
                    prop_id,
                    when,
                    room_configuration_id=bad_room,
                    visit_id=refused_id,
                )
            assert getattr(room_exc.value.orig, "sqlstate", None) == "42501", label
            async with verified_transaction(factory, tenant_id, "tenant") as session:
                persisted = await session.scalar(
                    text("""
                        SELECT (SELECT count(*) FROM public.visits WHERE id = :v)
                             + (SELECT count(*) FROM public.visit_events WHERE visit_id = :v)
                    """),
                    {"v": refused_id},
                )
            assert persisted == 0, label

        matched = await _direct_visit(
            factory, tenant_id, prop_id, when, room_configuration_id=room_id
        )
        roomless = await _direct_visit(factory, tenant_id, prop_b, when)
        async with verified_transaction(factory, tenant_id, "tenant") as session:
            rows = (
                await session.execute(
                    text("""
                        SELECT property_id, room_configuration_id, status FROM public.visits
                        WHERE tenant_id = :t ORDER BY property_id = :a DESC
                    """),
                    {"t": tenant_id, "a": prop_id},
                )
            ).all()
        assert [tuple(r) for r in rows] == [
            (prop_id, room_id, "pending"),
            (prop_b, None, "pending"),
        ]
        for created in (matched, roomless):
            assert [e[:5] for e in await _event_chain(factory, tenant_id, created)] == [
                ("create", None, "pending", "tenant", tenant_id)
            ]


async def test_t29_05_concurrent_duplicate_creation_and_terminal_recreation() -> None:
    async with _runtime_session_factory() as (factory, cfg):
        owner_id, owner_tok = await _create_user_with_session(factory, role="owner")
        tenant_id, tenant_tok = await _create_user_with_session(factory, role="tenant")
        prop_id, _, _ = await _create_approved_property(factory, owner_id=owner_id)
        tenant = await _load_user(factory, tenant_id)
        app = _make_app(cfg)
        req = datetime.now(UTC) + timedelta(days=2)
        body = {"property_id": str(prop_id), "requested_datetime": req.isoformat()}

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://api.test"
        ) as client:
            # The first creation runs through the service and stays uncommitted, holding its
            # entry in `uq_visits_active_tenant_property`. The competing API request must
            # wait on that transaction before it can be resolved.
            competitor: asyncio.Task[httpx.Response] | None = None
            try:
                async with verified_transaction(factory, tenant_id, "tenant") as holder:
                    holder_pid = await _backend_pid(holder)
                    first = await visit_service.create_visit(
                        holder,
                        tenant=tenant,
                        payload=VisitCreateRequest.model_validate(body),
                        settings=cfg,
                    )
                    competitor = asyncio.create_task(
                        client.post(
                            "/api/v1/visits", json=body, headers=_native_headers(tenant_tok)
                        )
                    )
                    waiter_pid, wait_type, wait_event = await _await_lock_wait_on(
                        factory, holder_pid, competitor
                    )
                    print(
                        f"T29_05 contention: waiter={waiter_pid} blocked_by={holder_pid} "
                        f"wait={wait_type}/{wait_event}"
                    )
                    assert waiter_pid != holder_pid
                    assert not competitor.done()
                # Holder committed: the waiting insert now hits the unique index.
                loser = await _settle(competitor)
            finally:
                await _cancel_and_drain(competitor)
            assert loser.status_code == 409
            assert loser.json()["error"]["code"] == "VISIT_ALREADY_ACTIVE"
            assert loser.headers["cache-control"] == _NO_STORE

            # Independent verification: one visit, active, with exactly one creation event.
            async with verified_transaction(factory, tenant_id, "tenant") as session:
                rows = (
                    await session.execute(
                        text("""
                            SELECT id, status FROM public.visits
                            WHERE tenant_id = :t AND property_id = :p
                        """),
                        {"t": tenant_id, "p": prop_id},
                    )
                ).all()
                events = await session.scalar(
                    text("""
                        SELECT count(*) FROM public.visit_events e
                        JOIN public.visits v ON v.id = e.visit_id
                        WHERE v.tenant_id = :t AND v.property_id = :p
                    """),
                    {"t": tenant_id, "p": prop_id},
                )
            assert [tuple(r) for r in rows] == [(first.id, "pending")]
            assert events == 1
            assert [e[:5] for e in await _event_chain(factory, tenant_id, first.id)] == [
                ("create", None, "pending", "tenant", tenant_id)
            ]

            # Reject visit, then create a new one (terminal state allows recreation).
            rej = await client.patch(
                f"/api/v1/visits/{first.id}",
                json={"action": "reject", "note": "Full for this week."},
                headers=_native_headers(owner_tok),
            )
            assert rej.status_code == 200
            recreated = await client.post(
                "/api/v1/visits", json=body, headers=_native_headers(tenant_tok)
            )
            assert recreated.status_code == 201


async def _held_transition_race(
    factory: async_sessionmaker[AsyncSession],
    client: httpx.AsyncClient,
    *,
    holder: User,
    holder_action: str,
    visit_id: UUID,
    competing_action: str,
    competing_headers: dict[str, str],
) -> httpx.Response:
    """Run `holder_action` through the service with its row lock held open, start the
    competing API transition, prove it waits on that lock, then commit the holder first."""
    competitor: asyncio.Task[httpx.Response] | None = None
    try:
        async with verified_transaction(factory, holder.id, holder.role) as session:  # type: ignore[arg-type]
            holder_pid = await _backend_pid(session)
            held = await visit_service.transition_visit(
                session,
                actor=holder,
                visit_id=visit_id,
                payload=VisitPatchRequest(action=holder_action),  # type: ignore[arg-type]
            )
            assert held.status != "pending"
            competitor = asyncio.create_task(
                client.patch(
                    f"/api/v1/visits/{visit_id}",
                    json={"action": competing_action},
                    headers=competing_headers,
                )
            )
            waiter_pid, wait_type, wait_event = await _await_lock_wait_on(
                factory, holder_pid, competitor
            )
            print(
                f"T29_06 {holder_action}-then-{competing_action} contention: waiter={waiter_pid} "
                f"blocked_by={holder_pid} wait={wait_type}/{wait_event}"
            )
            assert not competitor.done()
        response: httpx.Response = await _settle(competitor)
        return response
    finally:
        await _cancel_and_drain(competitor)


async def _visit_status(
    factory: async_sessionmaker[AsyncSession], tenant_id: UUID, visit_id: UUID
) -> str | None:
    async with verified_transaction(factory, tenant_id, "tenant") as session:
        status: str | None = await session.scalar(
            text("SELECT status FROM public.visits WHERE id = :v"), {"v": visit_id}
        )
        return status


async def test_t29_06_concurrent_transitions_serialization_and_conflicts() -> None:
    async with _runtime_session_factory() as (factory, cfg):
        owner_id, owner_tok = await _create_user_with_session(factory, role="owner")
        tenant_id, tenant_tok = await _create_user_with_session(factory, role="tenant")
        owner = await _load_user(factory, owner_id)
        prop_id, _, _ = await _create_approved_property(factory, owner_id=owner_id)
        prop_id2, _, _ = await _create_approved_property(factory, owner_id=owner_id)
        app = _make_app(cfg)
        when = datetime.now(UTC) + timedelta(days=2)
        vid1 = await _direct_visit(factory, tenant_id, prop_id, when)
        vid2 = await _direct_visit(factory, tenant_id, prop_id2, when)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://api.test"
        ) as client:
            # Mutually exclusive: the owner's accept holds the row lock; the competing reject
            # waits, then re-reads `accepted` and is refused.
            r_reject = await _held_transition_race(
                factory,
                client,
                holder=owner,
                holder_action="accept",
                visit_id=vid1,
                competing_action="reject",
                competing_headers=_native_headers(owner_tok),
            )
            assert r_reject.status_code == 409
            assert r_reject.json()["error"]["code"] == "INVALID_VISIT_TRANSITION"
            assert r_reject.headers["cache-control"] == _NO_STORE
            assert await _visit_status(factory, tenant_id, vid1) == "accepted"
            assert [e[:5] for e in await _event_chain(factory, tenant_id, vid1)] == [
                ("create", None, "pending", "tenant", tenant_id),
                ("accept", "pending", "accepted", "owner", owner_id),
            ]

            # D3, sequentially legal: the owner's accept holds the lock; the tenant's cancel
            # waits and then succeeds from `accepted` (it must not be rejected).
            r_cancel = await _held_transition_race(
                factory,
                client,
                holder=owner,
                holder_action="accept",
                visit_id=vid2,
                competing_action="cancel",
                competing_headers=_native_headers(tenant_tok),
            )
            assert r_cancel.status_code == 200
            assert r_cancel.json()["status"] == "cancelled"
            assert await _visit_status(factory, tenant_id, vid2) == "cancelled"
            assert [e[:5] for e in await _event_chain(factory, tenant_id, vid2)] == [
                ("create", None, "pending", "tenant", tenant_id),
                ("accept", "pending", "accepted", "owner", owner_id),
                ("cancel", "accepted", "cancelled", "tenant", tenant_id),
            ]


async def test_t29_07_atomic_rollback_on_event_failure_and_no_show_timing() -> None:
    async with _runtime_session_factory() as (factory, cfg):
        owner_id, owner_tok = await _create_user_with_session(factory, role="owner")
        tenant_id, tenant_tok = await _create_user_with_session(factory, role="tenant")
        prop_id, _, _ = await _create_approved_property(factory, owner_id=owner_id)
        app = _make_app(cfg)
        req_dt = (datetime.now(UTC) + timedelta(days=2)).isoformat()

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="https://api.test"
        ) as client:
            c = await client.post(
                "/api/v1/visits",
                json={"property_id": str(prop_id), "requested_datetime": req_dt},
                headers=_native_headers(tenant_tok),
            )
            visit_id = UUID(c.json()["id"])

            # Fail after the transition and its trigger-written event have been flushed: both
            # roll back together, leaving the visit 'pending' with only its creation event.
            with patch.object(
                visit_repo,
                "fetch_visit_details_by_ids",
                side_effect=RuntimeError("simulated failure after flush"),
            ):
                with pytest.raises(RuntimeError):
                    async with verified_transaction(factory, owner_id, "owner") as session:
                        await visit_service.transition_visit(
                            session,
                            actor=User(id=owner_id, role="owner"),
                            visit_id=visit_id,
                            payload=VisitPatchRequest(action="accept"),
                        )

            async with verified_transaction(factory, tenant_id, "tenant") as session:
                status_after = await session.scalar(
                    text("SELECT status FROM public.visits WHERE id = :vid"), {"vid": visit_id}
                )
                assert status_after == "pending"
            assert [e[0] for e in await _event_chain(factory, tenant_id, visit_id)] == ["create"]

            # Accept, verify no-show before scheduled time returns 409, then mark no-show after.
            acc = await client.patch(
                f"/api/v1/visits/{visit_id}",
                json={"action": "accept"},
                headers=_native_headers(owner_tok),
            )
            assert acc.status_code == 200
            early_ns = await client.patch(
                f"/api/v1/visits/{visit_id}",
                json={"action": "mark-no-show"},
                headers=_native_headers(owner_tok),
            )
            assert early_ns.status_code == 409
            assert early_ns.json()["error"]["code"] == "VISIT_NOT_YET_DUE"

            # D1 is also enforced by the database: a direct owner-context UPDATE cannot mark an
            # accepted visit no-show before its effective scheduled time.
            async with verified_transaction(factory, owner_id, "owner") as session:
                with pytest.raises(DBAPIError) as early_db:
                    await session.execute(
                        text("UPDATE public.visits SET status = 'no_show' WHERE id = :vid"),
                        {"vid": visit_id},
                    )
                assert getattr(early_db.value.orig, "sqlstate", None) == "42501"

            # Application/database clock skew at the boundary maps to the same 409, not a 500.
            with pytest.raises(AppError) as skew_exc:
                async with verified_transaction(factory, owner_id, "owner") as session:
                    await visit_service.transition_visit(
                        session,
                        actor=User(id=owner_id, role="owner"),
                        visit_id=visit_id,
                        payload=VisitPatchRequest(action="mark-no-show"),
                        now=datetime.now(UTC) + timedelta(days=3),
                    )
            assert skew_exc.value.code == "VISIT_NOT_YET_DUE"

            async with verified_transaction(factory, tenant_id, "tenant") as session:
                assert (
                    await session.scalar(
                        text("SELECT status FROM public.visits WHERE id = :vid"),
                        {"vid": visit_id},
                    )
                    == "accepted"
                )

            # After the effective time has passed, the owner may mark no-show; the event chain
            # records exactly create -> accept -> mark_no_show.
            prop_due, _, _ = await _create_approved_property(factory, owner_id=owner_id)
            due_id = await _direct_visit(
                factory, tenant_id, prop_due, datetime.now(UTC) - timedelta(hours=1)
            )
            acc_due = await client.patch(
                f"/api/v1/visits/{due_id}",
                json={"action": "accept"},
                headers=_native_headers(owner_tok),
            )
            assert acc_due.status_code == 200
            ns = await client.patch(
                f"/api/v1/visits/{due_id}",
                json={"action": "mark-no-show"},
                headers=_native_headers(owner_tok),
            )
            assert ns.status_code == 200
            assert ns.json()["status"] == "no_show"
            assert ns.json()["owner_phone"] is None
            assert [
                (e[0], e[1], e[2], e[3], e[4])
                for e in await _event_chain(factory, tenant_id, due_id)
            ] == [
                ("create", None, "pending", "tenant", tenant_id),
                ("accept", "pending", "accepted", "owner", owner_id),
                ("mark_no_show", "accepted", "no_show", "owner", owner_id),
            ]


async def _owner_view(
    factory: async_sessionmaker[AsyncSession], owner_id: UUID, visit_id: UUID | str
) -> tuple[dict[str, Any], list[tuple[Any, ...]]]:
    """The stored visit and its history, read in a new transaction as the listing's Owner.

    The Owner keeps sight of a listing that tenants can no longer see.
    """
    async with verified_transaction(factory, owner_id, "owner") as session:
        row = (
            (
                await session.execute(
                    text("SELECT * FROM public.visits WHERE id = :vid"), {"vid": visit_id}
                )
            )
            .mappings()
            .one()
        )
        events = await session.execute(
            text("""
                SELECT action, from_status, to_status, actor_role, actor_id, note
                FROM public.visit_events WHERE visit_id = :vid ORDER BY created_at, id
            """),
            {"vid": visit_id},
        )
        return dict(row), [tuple(event) for event in events.all()]


async def _tenant_sees_property(
    factory: async_sessionmaker[AsyncSession], tenant_id: UUID, property_id: UUID
) -> bool:
    async with verified_transaction(factory, tenant_id, "tenant") as session:
        found = await session.scalar(
            text("SELECT count(*) FROM public.properties WHERE id = :pid"), {"pid": property_id}
        )
        return bool(found)


_HIDDEN_DETAILS = ("property_name", "property_slug", "room_sharing_type")


async def test_t29_08_suspended_listing_keeps_visits_consistent_and_cancellable() -> None:
    phone = "+919800000081"
    async with _runtime_session_factory() as (factory, cfg):
        owner_id, owner_tok = await _create_user_with_session(factory, role="owner", phone=phone)
        tenant_id, tenant_tok = await _create_user_with_session(factory, role="tenant")
        other_id, other_tok = await _create_user_with_session(factory, role="tenant")
        admin_id, _ = await _create_user_with_session(factory, role="admin")
        prop_id, room_id, _ = await _create_approved_property(factory, owner_id=owner_id)
        open_prop, open_room, _ = await _create_approved_property(factory, owner_id=owner_id)
        req_dt = (datetime.now(UTC) + timedelta(days=2)).isoformat()

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=_make_app(cfg)), base_url="https://api.test"
        ) as client:

            async def book(token: str, pid: UUID, rid: UUID) -> dict[str, Any]:
                created = await client.post(
                    "/api/v1/visits",
                    json={
                        "property_id": str(pid),
                        "room_configuration_id": str(rid),
                        "requested_datetime": req_dt,
                        "message": "Evening works best",
                    },
                    headers=_native_headers(token),
                )
                assert created.status_code == 201
                body: dict[str, Any] = created.json()
                return body

            async def listed(token: str, query: str = "") -> dict[str, Any]:
                res = await client.get(f"/api/v1/visits{query}", headers=_native_headers(token))
                assert res.status_code == 200
                assert res.headers["cache-control"] == _NO_STORE
                body: dict[str, Any] = res.json()
                return body

            async def act(token: str, visit_id: str, action: str, **extra: str) -> httpx.Response:
                return await client.patch(
                    f"/api/v1/visits/{visit_id}",
                    json={"action": action, **extra},
                    headers=_native_headers(token),
                )

            pending = await book(tenant_tok, prop_id, room_id)
            unrelated = await book(tenant_tok, open_prop, open_room)
            accepted = await book(other_tok, prop_id, room_id)
            assert (await act(owner_tok, accepted["id"], "accept")).status_code == 200
            assert pending["property_name"] and pending["property_slug"]
            owner_before = await listed(owner_tok)
            assert owner_before["total"] == 3

            # The real Admin moderation decision hides the listing from tenants.
            async with verified_transaction(factory, admin_id, "admin") as session:
                suspended = await property_service.moderate_admin_property(
                    session,
                    admin_user=await _load_user(factory, admin_id),
                    property_id=prop_id,
                    payload=AdminPropertyModerationRequest(
                        action="suspend",
                        notes="Private moderation reason",
                        expected_review_version=1,
                    ),
                )
            assert suspended.status == "suspended"
            assert not await _tenant_sees_property(factory, tenant_id, prop_id)
            slug = pending["property_slug"]
            assert (await client.get(f"/api/v1/properties/{slug}")).status_code == 404

            # Totals, items and every page agree; only the hidden listing's details are withheld.
            for query in ("", "?status=pending"):
                both = await listed(tenant_tok, query)
                assert both["total"] == 2
                assert [v["id"] for v in both["items"]] == [unrelated["id"], pending["id"]]
            for offset, expected in ((0, [unrelated["id"]]), (1, [pending["id"]]), (2, [])):
                page = await listed(tenant_tok, f"?limit=1&offset={offset}")
                assert (page["total"], [v["id"] for v in page["items"]]) == (2, expected)
            assert both["items"][0] == unrelated
            hidden = both["items"][1]
            assert [hidden[key] for key in _HIDDEN_DETAILS] == [None, None, None]
            assert hidden["owner_phone"] is None
            # `events` is left out: the 0011 policy hides a visit's history with its listing.
            unchanged = set(hidden) - {*_HIDDEN_DETAILS, "events"}
            assert {k: hidden[k] for k in unchanged} == {k: pending[k] for k in unchanged}
            raw = str(hidden)
            for private in (
                pending["property_name"],
                slug,
                "Quiet PG",
                "Private moderation reason",
                "suspended",
                phone,
                str(owner_id),
            ):
                assert private not in raw

            # An accepted visit loses the Owner's contact with the listing.
            theirs = await listed(other_tok)
            assert theirs["total"] == len(theirs["items"]) == 1
            assert [theirs["items"][0][key] for key in _HIDDEN_DETAILS] == [None, None, None]
            assert theirs["items"][0]["owner_phone"] is None
            assert phone not in str(theirs)

            # The Owner's view of the same visits is unchanged.
            assert await listed(owner_tok) == owner_before

            # Refused requests stay refused and write nothing.
            stored_before, history_before = await _owner_view(factory, owner_id, pending["id"])
            for token, action, status_code, code in (
                (other_tok, "cancel", 404, "VISIT_NOT_FOUND"),
                (tenant_tok, "accept", 403, "FORBIDDEN_ACTION"),
                (tenant_tok, "confirm-new-time", 409, "INVALID_VISIT_TRANSITION"),
                (tenant_tok, "tenant-confirm-completed", 409, "INVALID_VISIT_TRANSITION"),
                (owner_tok, "cancel", 409, "INVALID_VISIT_TRANSITION"),
            ):
                refused = await act(token, pending["id"], action)
                assert refused.status_code == status_code
                assert refused.json()["error"]["code"] == code
            again = await client.post(
                "/api/v1/visits",
                json={"property_id": str(prop_id), "requested_datetime": req_dt},
                headers=_native_headers(tenant_tok),
            )
            assert (again.status_code, again.json()["error"]["code"]) == (
                404,
                "PROPERTY_NOT_FOUND",
            )
            assert await _owner_view(factory, owner_id, pending["id"]) == (
                stored_before,
                history_before,
            )

            # The tenant can still cancel, exactly once.
            cancelled = await act(tenant_tok, pending["id"], "cancel", note="Plans changed")
            assert cancelled.status_code == 200
            assert cancelled.headers["cache-control"] == _NO_STORE
            assert cancelled.json()["status"] == "cancelled"
            assert [cancelled.json()[key] for key in _HIDDEN_DETAILS] == [None, None, None]
            repeat = await act(tenant_tok, pending["id"], "cancel")
            assert repeat.status_code == 409
            assert repeat.json()["error"]["code"] == "INVALID_VISIT_TRANSITION"

            stored, history = await _owner_view(factory, owner_id, pending["id"])
            assert stored["status"] == "cancelled"
            assert stored["updated_at"] > stored_before["updated_at"]
            assert stored["updated_at"] == datetime.fromisoformat(cancelled.json()["updated_at"])
            assert {k: v for k, v in stored.items() if k not in {"status", "updated_at"}} == {
                k: v for k, v in stored_before.items() if k not in {"status", "updated_at"}
            }
            assert history == [
                ("create", None, "pending", "tenant", tenant_id, "Evening works best"),
                ("cancel", "pending", "cancelled", "tenant", tenant_id, "Plans changed"),
            ]

            after = await listed(tenant_tok)
            assert after["total"] == len(after["items"]) == 2
            assert [v["status"] for v in after["items"]] == ["pending", "cancelled"]
            assert after["items"][0] == unrelated
            assert not await _tenant_sees_property(factory, tenant_id, prop_id)
            assert not await _tenant_sees_property(factory, other_id, prop_id)


async def test_t29_09_suspended_owner_listing_allows_every_tenant_transition_atomically() -> None:
    phone = "+919800000091"
    async with _runtime_session_factory() as (factory, cfg):
        owner_id, owner_tok = await _create_user_with_session(factory, role="owner", phone=phone)
        tenant_id, tenant_tok = await _create_user_with_session(factory, role="tenant")
        admin_id, _ = await _create_user_with_session(factory, role="admin")
        now = datetime.now(UTC)
        soon = now + timedelta(days=2)
        visits: dict[str, UUID] = {}
        for name, requested in (
            ("cancel-pending", soon),
            ("cancel-accepted", soon),
            ("confirm-new-time", soon),
            ("tenant-confirm-completed", now - timedelta(hours=1)),
        ):
            pid, _, _ = await _create_approved_property(factory, owner_id=owner_id)
            visits[name] = await _direct_visit(factory, tenant_id, pid, requested)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=_make_app(cfg)), base_url="https://api.test"
        ) as client:
            for name, body in (
                ("cancel-accepted", {"action": "accept"}),
                ("tenant-confirm-completed", {"action": "accept"}),
                (
                    "confirm-new-time",
                    {
                        "action": "propose-new-time",
                        "proposed_datetime": (now + timedelta(days=3)).isoformat(),
                    },
                ),
            ):
                res = await client.patch(
                    f"/api/v1/visits/{visits[name]}", json=body, headers=_native_headers(owner_tok)
                )
                assert res.status_code == 200

            # The listings stay `approved`; the Owner's account suspension alone hides them.
            async with verified_transaction(factory, admin_id, "admin") as session:
                await host_application_service.update_owner_account_status(
                    session,
                    admin_user=await _load_user(factory, admin_id),
                    owner_id=owner_id,
                    payload=AdminOwnerAccountStatusRequest(
                        action="suspend", reason="Fixture suspension"
                    ),
                )

            res = await client.get("/api/v1/visits", headers=_native_headers(tenant_tok))
            assert res.status_code == 200
            assert res.json()["total"] == len(res.json()["items"]) == 4
            for item in res.json()["items"]:
                assert [item[key] for key in _HIDDEN_DETAILS] == [None, None, None]
            assert phone not in res.text

            # A failure after the flush rolls back the status and its event together.
            target = visits["cancel-pending"]
            untouched = await _owner_view(factory, owner_id, target)
            with patch.object(
                visit_repo,
                "fetch_visit_details_by_ids",
                side_effect=RuntimeError("simulated failure after flush"),
            ):
                with pytest.raises(RuntimeError):
                    async with verified_transaction(factory, tenant_id, "tenant") as session:
                        await visit_service.transition_visit(
                            session,
                            actor=User(id=tenant_id, role="tenant"),
                            visit_id=target,
                            payload=VisitPatchRequest(action="cancel"),
                        )
            assert await _owner_view(factory, owner_id, target) == untouched

            for name, action, from_status, to_status, event in (
                ("cancel-pending", "cancel", "pending", "cancelled", "cancel"),
                ("cancel-accepted", "cancel", "accepted", "cancelled", "cancel"),
                (
                    "confirm-new-time",
                    "confirm-new-time",
                    "reschedule_requested",
                    "confirmed",
                    "confirm_new_time",
                ),
                (
                    "tenant-confirm-completed",
                    "tenant-confirm-completed",
                    "accepted",
                    "completed",
                    "tenant_confirm_completed",
                ),
            ):
                _, earlier = await _owner_view(factory, owner_id, visits[name])
                res = await client.patch(
                    f"/api/v1/visits/{visits[name]}",
                    json={"action": action},
                    headers=_native_headers(tenant_tok),
                )
                assert res.status_code == 200
                assert res.json()["status"] == to_status
                assert [res.json()[key] for key in _HIDDEN_DETAILS] == [None, None, None]
                assert res.json()["owner_phone"] is None
                assert phone not in res.text
                stored, history = await _owner_view(factory, owner_id, visits[name])
                assert stored["status"] == to_status
                assert (stored["tenant_confirmed_completed_at"] is not None) == (
                    to_status == "completed"
                )
                assert history == [
                    *earlier,
                    (event, from_status, to_status, "tenant", tenant_id, None),
                ]


async def test_t29_10_owner_phone_requires_both_a_revealing_status_and_a_visible_listing() -> None:
    async with _runtime_session_factory() as (factory, cfg):
        admin_id, _ = await _create_user_with_session(factory, role="admin")
        admin = await _load_user(factory, admin_id)

        async def moderate(prop_id: UUID, action: Literal["suspend", "request_changes"]) -> None:
            async with verified_transaction(factory, admin_id, "admin") as session:
                await property_service.moderate_admin_property(
                    session,
                    admin_user=admin,
                    property_id=prop_id,
                    payload=AdminPropertyModerationRequest(
                        action=action, notes="Private moderation reason", expected_review_version=1
                    ),
                )

        async def set_account(owner_id: UUID, action: Literal["suspend", "reactivate"]) -> None:
            async with verified_transaction(factory, admin_id, "admin") as session:
                await host_application_service.update_owner_account_status(
                    session,
                    admin_user=admin,
                    owner_id=owner_id,
                    payload=AdminOwnerAccountStatusRequest(
                        action=action, reason="Private moderation reason"
                    ),
                )

        async def set_application(owner_id: UUID, application_status: str) -> None:
            async with system_transaction(factory) as session:
                await session.execute(
                    text("UPDATE host_applications SET status = :s WHERE owner_id = :oid"),
                    {"s": application_status, "oid": owner_id},
                )

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=_make_app(cfg)), base_url="https://api.test"
        ) as client:

            async def scenario(index: int, cause: str) -> None:
                phone = f"+91980000010{index}"
                owner_id, owner_tok = await _create_user_with_session(
                    factory, role="owner", phone=phone
                )
                prop_id, _, _ = await _create_approved_property(factory, owner_id=owner_id)
                now = datetime.now(UTC)

                async def act(
                    token: str, visit_id: UUID, action: str, **extra: str
                ) -> dict[str, Any]:
                    res = await client.patch(
                        f"/api/v1/visits/{visit_id}",
                        json={"action": action, **extra},
                        headers=_native_headers(token),
                    )
                    assert res.status_code == 200, (cause, action, res.text)
                    body: dict[str, Any] = res.json()
                    return body

                # One tenant per status, because a tenant has one active visit per listing.
                visits: dict[str, tuple[UUID, str, UUID]] = {}
                for visit_status in ("pending", "accepted", "confirmed", "completed"):
                    tenant_id, token = await _create_user_with_session(factory, role="tenant")
                    due = now + timedelta(hours=-1 if visit_status == "completed" else 48)
                    visit_id = await _direct_visit(factory, tenant_id, prop_id, due)
                    visits[visit_status] = (tenant_id, token, visit_id)
                    if visit_status == "confirmed":
                        later = (now + timedelta(days=3)).isoformat()
                        await act(owner_tok, visit_id, "propose-new-time", proposed_datetime=later)
                        assert (await act(token, visit_id, "confirm-new-time"))[
                            "owner_phone"
                        ] == phone
                    elif visit_status != "pending":
                        await act(owner_tok, visit_id, "accept")
                    if visit_status == "completed":
                        assert (await act(token, visit_id, "tenant-confirm-completed"))[
                            "owner_phone"
                        ] == phone

                async def check(visible: bool) -> None:
                    for visit_status, (tenant_id, token, visit_id) in visits.items():
                        res = await client.get("/api/v1/visits", headers=_native_headers(token))
                        assert res.status_code == 200
                        assert res.json()["total"] == len(res.json()["items"]) == 1
                        item = res.json()["items"][0]
                        assert (item["id"], item["status"]) == (str(visit_id), visit_status)
                        assert await _tenant_sees_property(factory, tenant_id, prop_id) is visible
                        revealed = visible and visit_status != "pending"
                        assert item["owner_phone"] == (phone if revealed else None), (
                            cause,
                            visit_status,
                        )
                        assert (item["property_name"] is not None) is visible
                        if not visible:
                            assert [item[key] for key in _HIDDEN_DETAILS] == [None, None, None]
                            assert item["events"] == []
                            for private in (phone, str(owner_id), "Private moderation reason"):
                                assert private not in res.text

                await check(visible=True)
                if cause == "listing suspended":
                    await moderate(prop_id, "suspend")
                elif cause == "changes requested":
                    await moderate(prop_id, "request_changes")
                elif cause == "owner suspended":
                    await set_account(owner_id, "suspend")
                else:
                    await set_application(owner_id, "rejected")
                await check(visible=False)

                # The D5 rule applies again as soon as tenants can see the listing again.
                if cause == "owner suspended":
                    await set_account(owner_id, "reactivate")
                    await check(visible=True)
                elif cause == "host not approved":
                    await set_application(owner_id, "approved")
                    await check(visible=True)

            for index, cause in enumerate(
                ("listing suspended", "changes requested", "owner suspended", "host not approved")
            ):
                await scenario(index, cause)
