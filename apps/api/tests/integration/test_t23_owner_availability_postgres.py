"""Real restricted-role PostgreSQL integration tests for T-23 Owner dashboard & availability.

Covers the 0012 audit-bound trigger (binding, strict metadata, replay, locking, live
eligibility, context consumption), precise direct-SQL denials, dashboard counts with full page
traversal and nested cross-owner isolation, editable/locked/inactive rooms, endpoint
authorization denials without side effects, deterministic lock contention between availability
updates, T-22 moderation and Owner suspension, unchanged-value confirmations, failure-injection
rollback, the separate wizard edit path, monotonic room versions across both writers, and
T-24/T-27 public projections.

Writes go only to the validated disposable database through `dormiostay_app`.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import sys
import warnings
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Any, cast
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import CursorResult, text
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
    PropertyLocation,
    RoomConfiguration,
    User,
    UserProfile,
    UserSession,
)
from app.db.repositories import owner_dashboard_repo, property_repo, visit_repo
from app.db.session import (
    create_engine,
    set_session_identity,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.host_application import AdminOwnerAccountStatusRequest
from app.schemas.owner_dashboard import (
    RoomAvailabilityUpdateRequest,
    RoomAvailabilityUpdateResponse,
)
from app.schemas.property import (
    AdminPropertyModerationRequest,
    RoomConfigurationResponse,
    RoomConfigurationUpdateRequest,
)
from app.services import host_application_service, owner_dashboard_service, property_service

pytestmark = pytest.mark.anyio

_T23_TARGETS = {
    "dormiostay_t03_test_t23": 5433,
    "dormiostay_t03_test_ci": 5432,
}
_ORIGIN = "http://localhost:5173"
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
    if (
        db_name not in _T23_TARGETS
        or validated.host not in ("127.0.0.1", "localhost")
        or (validated.port or 5432) != _T23_TARGETS[db_name]
        or validated.username != "dormiostay_app"
    ):
        pytest.fail("Unexpected T-23 runtime endpoint or login.")
    return str(validated.render_as_string(hide_password=False)), db_name


def _settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin=_ORIGIN,  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t23-pg-integration-csrf-secret-key-32chars",
        rate_limit_enabled=False,
    )


def _make_app(cfg: Settings) -> Any:
    app = create_app(cfg)
    app.dependency_overrides[get_settings] = lambda: cfg
    return app


@asynccontextmanager
async def _factory_ctx(
    db_url: str, db_name: str
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with factory() as session, session.begin():
            await verify_test_connection(await session.connection(), db_name)
            await verify_runtime_role(session)
        yield factory
    finally:
        await engine.dispose()


async def _seed_user_and_session(
    session: AsyncSession,
    *,
    role: str,
    email: str,
    approved_owner: bool = False,
    verified: bool = True,
) -> tuple[User, str, str]:
    now = datetime.now(UTC)
    uid = uuid4()
    user = User(
        id=uid,
        email=email,
        password_hash=hash_password("ValidPass#2026"),
        role=role,
        status="active",
        email_verified_at=now if verified else None,
    )
    session.add(user)
    await session.flush()
    session.add(UserProfile(user_id=uid, full_name=f"{role.title()} {uid.hex[:6]}"))
    if role == "owner":
        session.add(
            HostApplication(
                owner_id=uid,
                legal_name="Host Legal Name",
                contact_phone="9876543210",
                property_address="Tadong, Gangtok",
                status="approved" if approved_owner else "submitted",
                reviewed_at=now if approved_owner else None,
            )
        )
    raw_token = f"t23-tok-{uid.hex}"
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    session.add(
        UserSession(
            user_id=uid,
            token_hash=token_hash,
            expires_at=now + timedelta(hours=12),
            absolute_expires_at=now + timedelta(days=7),
            last_activity_at=now,
        )
    )
    await session.flush()
    return user, raw_token, token_hash


async def _seed_catalog(session: AsyncSession) -> tuple[Location, PropertyCategory]:
    admin, _, _ = await _seed_user_and_session(
        session, role="admin", email=f"adm-{uuid4().hex[:6]}@ex.com"
    )
    await set_session_identity(session, role="admin", user_id=admin.id)
    loc = Location(
        id=uuid4(),
        name=f"Gangtok-{uuid4().hex[:6]}",
        type="city",
        is_active=True,
    )
    cat = PropertyCategory(
        id=uuid4(),
        name=f"PG-{uuid4().hex[:6]}",
        is_active=True,
    )
    session.add_all([loc, cat])
    await session.flush()
    await set_session_identity(session, role="system", user_id=None)
    return loc, cat


async def _seed_property_with_room(
    session: AsyncSession,
    *,
    owner_id: UUID,
    loc_id: UUID,
    cat_id: UUID,
    status_val: str = "approved",
    last_availability_update_at: datetime | None = None,
    total_beds: int = 4,
    available_beds: int = 2,
    is_active: bool = True,
    review_notes: str | None = None,
) -> tuple[Property, RoomConfiguration]:
    now = datetime.now(UTC)
    prop = Property(
        id=uuid4(),
        owner_id=owner_id,
        name=f"Stay {uuid4().hex[:6]}",
        slug=f"stay-{uuid4().hex[:8]}",
        category_id=cat_id,
        description="Quiet student residence near campus with study desks.",
        gender_policy="coed",
        food_policy="included",
        visitor_policy="allowed_daytime",
        smoking_policy="not_allowed",
        status=status_val,
        published_at=now if status_val == "approved" else None,
        last_availability_update_at=last_availability_update_at,
        review_notes=review_notes,
    )
    session.add(prop)
    await session.flush()
    session.add(
        PropertyLocation(
            property_id=prop.id,
            location_id=loc_id,
            private_full_address="123 Private Lane, Tadong, Gangtok",
            public_address_text="Tadong, Gangtok",
            latitude=27.31,
            longitude=88.60,
            public_latitude=27.31,
            public_longitude=88.60,
            show_exact_location=True,
        )
    )
    room = RoomConfiguration(
        id=uuid4(),
        property_id=prop.id,
        sharing_type="double",
        monthly_rent=6500,
        security_deposit=6500,
        total_beds=total_beds,
        available_beds=available_beds,
        is_active=is_active,
    )
    session.add(room)
    await session.flush()
    return prop, room


Factory = async_sessionmaker[AsyncSession]
Audit = dict[str, Any]


def _native(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "X-Client-Type": "native"}


def _body(beds: int, updated_at: datetime | str) -> dict[str, Any]:
    stamp = updated_at if isinstance(updated_at, str) else updated_at.isoformat()
    return {"available_beds": beds, "expected_updated_at": stamp}


def _url(room_id: UUID) -> str:
    return f"/api/v1/owner/rooms/{room_id}/availability"


@asynccontextmanager
async def _client(app: Any) -> AsyncIterator[httpx.AsyncClient]:
    """ASGI client that also disposes the application's own engine when it closes."""
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="https://test") as client:
            yield client
    finally:
        engine = getattr(app.state, "database_engine", None)
        if engine is not None:
            await engine.dispose()


async def _state(factory: Factory, room_id: UUID) -> dict[str, Any]:
    """Complete persisted room and property rows, read in an independent transaction."""
    async with system_transaction(factory) as s:
        row = (
            await s.execute(
                text("""
                    SELECT to_jsonb(r) AS room, to_jsonb(p) AS property,
                           r.updated_at AS token, p.last_availability_update_at AS freshness
                    FROM public.room_configurations r
                    JOIN public.properties p ON p.id = r.property_id
                    WHERE r.id = :id
                """),
                {"id": room_id},
            )
        ).one()
        return dict(row._mapping)


async def _audits(factory: Factory, admin_id: UUID, room_id: UUID) -> list[Audit]:
    """Every audit row for a room, oldest first, read independently as an Admin."""
    async with verified_transaction(factory, admin_id, "admin") as s:
        rows = await s.execute(
            text("""
                SELECT id, actor_id, action, target_type, target_id, before, after, reason
                FROM public.audit_logs WHERE target_id = :id ORDER BY created_at, id
            """),
            {"id": room_id},
        )
        return [dict(r._mapping) for r in rows]


def _utc_token(value: datetime) -> str:
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def _expected_audit(
    owner_id: UUID, state: dict[str, Any], beds: int, *, audit_id: Any
) -> dict[str, Any]:
    """The exact audit row a successful operation on `state` must leave."""
    room = state["room"]
    return {
        "id": audit_id,
        "actor_id": owner_id,
        "action": "room.availability_updated",
        "target_type": "room_configuration",
        "target_id": UUID(room["id"]),
        "before": {
            "property_id": room["property_id"],
            "available_beds": room["available_beds"],
            "total_beds": room["total_beds"],
            "expected_updated_at": _utc_token(state["token"]),
        },
        "after": {"property_id": room["property_id"], "available_beds": beds},
        "reason": None,
    }


def _assert_only_availability_changed(
    before: dict[str, Any], after: dict[str, Any], beds: int
) -> None:
    """One availability operation: bed count, strictly newer token, equal freshness, no more."""
    assert after["token"] > before["token"]
    assert after["freshness"] == after["token"]
    assert after["room"] == {
        **before["room"],
        "available_beds": beds,
        "updated_at": after["room"]["updated_at"],
    }
    assert after["property"] == {
        **before["property"],
        "last_availability_update_at": after["property"]["last_availability_update_at"],
    }


async def _backend_pid(session: AsyncSession) -> int:
    pid = await session.scalar(text("SELECT pg_backend_pid()"))
    assert isinstance(pid, int)
    return pid


async def _await_waiters(
    factory: Factory, holder_pid: int, *competitors: asyncio.Task[Any]
) -> list[tuple[int, str]]:
    """Wait (bounded) until PostgreSQL reports every competitor blocked by `holder_pid`.

    As in T-29: the holder's transaction stays open, so this observes real lock contention.
    Each probe uses a fresh transaction because pg_stat_activity is snapshotted per transaction.
    """
    loop = asyncio.get_running_loop()
    deadline = loop.time() + _CONTENTION_TIMEOUT_S
    while True:
        for task in competitors:
            assert not task.done(), "competing operation finished while the lock was held"
        async with factory() as probe, probe.begin():
            rows = (
                await probe.execute(
                    text("""
                        SELECT pid, wait_event_type, wait_event FROM pg_stat_activity
                        WHERE :holder = ANY(pg_blocking_pids(pid))
                    """),
                    {"holder": holder_pid},
                )
            ).all()
        if len(rows) >= len(competitors):
            assert len(rows) == len(competitors)
            assert all(r[1] == "Lock" and r[0] != holder_pid for r in rows)
            return [(int(r[0]), str(r[2])) for r in rows]
        assert loop.time() < deadline, "no lock contention observed within the bound"
        await asyncio.sleep(0.02)


async def _cancel_and_drain(*competitors: asyncio.Task[Any] | None) -> None:
    """Cancel pending competitors and await them (bounded) before any client/engine disposal."""
    in_flight_exc = sys.exc_info()[0] is not None
    for competitor in competitors:
        if competitor is None:
            continue
        if not competitor.done():
            competitor.cancel()
        try:
            await asyncio.wait_for(competitor, _CONTENTION_TIMEOUT_S)
        except asyncio.CancelledError:
            pass
        except BaseException as cleanup_exc:
            if in_flight_exc or isinstance(cleanup_exc, AppError | DBAPIError):
                warnings.warn(
                    f"Competitor cleanup retrieved {cleanup_exc!r}", RuntimeWarning, stacklevel=2
                )
            else:
                raise


async def _outcome(competitor: asyncio.Task[Any]) -> Any:
    """Bounded result of a competitor, returning (not raising) an expected domain/DB denial."""
    try:
        return await asyncio.wait_for(asyncio.shield(competitor), _CONTENTION_TIMEOUT_S)
    except (AppError, DBAPIError) as exc:
        return exc


async def _race(
    factory: Factory,
    label: str,
    hold: Callable[[AsyncSession], Awaitable[Any]],
    *competitors: Callable[[], Awaitable[Any]],
    user_id: UUID | None = None,
    role: Any = "system",
) -> list[Any]:
    """Hold `hold`'s locks in an open transaction, prove every competitor waits on that
    backend, commit the holder deliberately, then return the bounded competitor outcomes."""
    tasks: list[asyncio.Task[Any]] = []
    try:
        async with verified_transaction(factory, user_id, role) as holder:
            holder_pid = await _backend_pid(holder)
            await hold(holder)
            for competitor in competitors:
                tasks.append(asyncio.ensure_future(competitor()))
            waiters = await _await_waiters(factory, holder_pid, *tasks)
            print(f"{label} contention: holder={holder_pid} waiters={waiters}")
            assert not any(task.done() for task in tasks)
        return [await _outcome(task) for task in tasks]
    finally:
        await _cancel_and_drain(*(t for t in tasks if not t.done()))


async def _service_update(
    factory: Factory, owner: User, room_id: UUID, beds: int, token: datetime
) -> RoomAvailabilityUpdateResponse:
    async with verified_transaction(factory, owner.id, "owner") as s:
        return await owner_dashboard_service.update_room_availability(
            s,
            owner,
            room_id,
            RoomAvailabilityUpdateRequest(available_beds=beds, expected_updated_at=token),
        )


def _metadata(
    state: dict[str, Any], beds: Any = 1
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    room = state["room"]
    return (
        {
            "property_id": room["property_id"],
            "available_beds": room["available_beds"],
            "total_beds": room["total_beds"],
            "expected_updated_at": _utc_token(state["token"]),
        },
        {"property_id": room["property_id"], "available_beds": beds},
    )


async def _bound_insert(
    session: AsyncSession,
    *,
    actor_id: UUID | None,
    room_id: UUID | None,
    before: Any,
    after: Any,
    binding: str | None = "",
    event_id: UUID | None = None,
    reason: str | None = None,
) -> UUID:
    """Direct runtime audit insert. `binding=""` arms the correct binding; None leaves it unset."""
    event_id = event_id or uuid4()
    if binding is not None:
        await session.execute(
            text("SELECT set_config('app.availability_update', :b, true)"),
            {"b": binding or f"{actor_id}/{room_id}/{event_id}"},
        )
    await session.execute(
        text("""
            INSERT INTO public.audit_logs
                (id, actor_id, action, target_type, target_id, before, after, reason)
            VALUES (:id, :actor, 'room.availability_updated', 'room_configuration', :target,
                    CAST(:before AS jsonb), CAST(:after AS jsonb), :reason)
        """),
        {
            "id": event_id,
            "actor": actor_id,
            "target": room_id,
            "before": None if before is None else json.dumps(before),
            "after": None if after is None else json.dumps(after),
            "reason": reason,
        },
    )
    return event_id


def _assert_denied(exc: BaseException, sqlstate: str, message: str) -> None:
    assert isinstance(exc, DBAPIError), repr(exc)
    assert getattr(exc.orig, "sqlstate", None) == sqlstate, str(exc.orig)
    assert message in str(exc.orig)


async def _expect_denied(
    factory: Factory,
    sqlstate: str,
    message: str,
    operation: Callable[[AsyncSession], Awaitable[Any]],
    *,
    user_id: UUID | None = None,
    role: Any = "system",
) -> None:
    """The operation itself (not setup, commit or an unrelated error) is refused as stated."""
    async with verified_transaction(factory, user_id, role) as s:
        with pytest.raises(DBAPIError) as denied:
            await operation(s)
        _assert_denied(denied.value, sqlstate, message)
        await s.rollback()


@asynccontextmanager
async def _scenario(
    **property_kwargs: Any,
) -> AsyncIterator[tuple[Factory, Any, Settings, User, User, str, RoomConfiguration]]:
    """One Admin, one approved verified Owner and one listing with a single active room."""
    db_url, db_name = _postgres_env_or_fail()
    cfg = _settings(db_url)
    async with _factory_ctx(db_url, db_name) as factory:
        async with system_transaction(factory) as s:
            admin, _, _ = await _seed_user_and_session(
                s, role="admin", email=f"adm-{uuid4().hex[:10]}@ex.com"
            )
            owner, token, _ = await _seed_user_and_session(
                s, role="owner", email=f"own-{uuid4().hex[:10]}@ex.com", approved_owner=True
            )
            loc, cat = await _seed_catalog(s)
            _, room = await _seed_property_with_room(
                s, owner_id=owner.id, loc_id=loc.id, cat_id=cat.id, **property_kwargs
            )
        yield factory, _make_app(cfg), cfg, admin, owner, token, room


async def test_t23_01_trigger_rls_and_direct_sql_bypass_blocked() -> None:
    async with _scenario() as (factory, _app, _cfg, admin, owner, _tok, room):
        async with system_transaction(factory) as s:
            trigger = (
                await s.execute(
                    text("""
                        SELECT t.tgenabled::text, f.prosecdef, f.proconfig,
                               pg_get_userbyid(f.proowner) = current_user AS app_owns,
                               has_function_privilege(current_user, f.oid, 'EXECUTE') AS app_exec,
                               EXISTS (SELECT 1 FROM aclexplode(f.proacl) a
                                       WHERE a.grantee = 0) AS public_exec
                        FROM pg_trigger t JOIN pg_proc f ON f.oid = t.tgfoid
                        WHERE t.tgrelid = 'public.audit_logs'::regclass
                          AND t.tgname = 'apply_room_availability'
                    """)
                )
            ).one()
            assert tuple(trigger) == ("O", False, ["search_path=pg_catalog"], False, False, False)
        before = await _state(factory, room.id)

        # RLS: direct Owner SQL cannot reach an approved listing's room at all.
        for assignment in ("available_beds = 0", "monthly_rent = 1", "is_active = false"):
            async with verified_transaction(factory, owner.id, "owner") as s:
                result = cast(
                    CursorResult[Any],
                    await s.execute(
                        text(f"UPDATE public.room_configurations SET {assignment} WHERE id = :id"),
                        {"id": room.id},
                    ),
                )
                assert result.rowcount == 0

        # T-22 column protection: an Owner cannot stamp freshness or moderate an approved listing.
        for assignment in (
            "last_availability_update_at = now()",
            "status = 'draft'",
            "verification_status = 'verified'",
        ):
            await _expect_denied(
                factory,
                "42501",
                "Protected property columns",
                lambda s, a=assignment: s.execute(  # type: ignore[misc]
                    text(f"UPDATE public.properties SET {a} WHERE id = :id"),
                    {"id": room.property_id},
                ),
                user_id=owner.id,
                role="owner",
            )

        # An Owner context cannot write the audit event, even with a correct binding and payload.
        b, a = _metadata(before)
        await _expect_denied(
            factory,
            "42501",
            "row-level security policy",
            lambda s: _bound_insert(s, actor_id=owner.id, room_id=room.id, before=b, after=a),
            user_id=owner.id,
            role="owner",
        )
        # A completely valid event is refused solely because it is not bound.
        await _expect_denied(
            factory,
            "42501",
            "Unbound room availability update",
            lambda s: _bound_insert(
                s, actor_id=owner.id, room_id=room.id, before=b, after=a, binding=None
            ),
        )
        assert await _state(factory, room.id) == before
        assert await _audits(factory, admin.id, room.id) == []


async def test_t23_02_dashboard_counts_pagination_and_cross_owner_isolation() -> None:
    db_url, db_name = _postgres_env_or_fail()
    app = _make_app(_settings(db_url))
    now = datetime.now(UTC)

    async with _factory_ctx(db_url, db_name) as factory:
        async with system_transaction(factory) as s:
            owners: dict[str, tuple[UUID, str]] = {}
            for name in ("one", "two", "empty"):
                account, tok, _ = await _seed_user_and_session(
                    s, role="owner", email=f"{name}-{uuid4().hex[:8]}@ex.com", approved_owner=True
                )
                owners[name] = (account.id, tok)
            tenant, _, _ = await _seed_user_and_session(
                s, role="tenant", email=f"t-{uuid4().hex[:8]}@ex.com"
            )
            loc, cat = await _seed_catalog(s)
            # Owner one: every listing status, a stale listing and one just inside 14 days.
            fresh = now - timedelta(days=14) + timedelta(minutes=1)
            specs: list[tuple[str, datetime | None]] = [
                ("approved", now - timedelta(days=15)),
                ("approved", fresh),
                ("approved", None),
                ("draft", None),
                ("pending_review", None),
                ("changes_requested", None),
                ("rejected", None),
                ("suspended", None),
                ("archived", None),
            ]
            rooms: dict[str, dict[UUID, set[UUID]]] = {"one": {}, "two": {}}
            stale: list[UUID] = []
            for name, listing_specs in (("one", specs), ("two", specs[:3])):
                for status_val, stamp in listing_specs:
                    prop, room = await _seed_property_with_room(
                        s,
                        owner_id=owners[name][0],
                        loc_id=loc.id,
                        cat_id=cat.id,
                        status_val=status_val,
                        last_availability_update_at=stamp,
                        review_notes="Clearer photo."
                        if status_val == "changes_requested"
                        else None,
                    )
                    extra = [
                        RoomConfiguration(
                            id=uuid4(),
                            property_id=prop.id,
                            sharing_type="single",
                            monthly_rent=9000,
                            security_deposit=0,
                            total_beds=3,
                            available_beds=1,
                            is_active=active,
                        )
                        for active in (True, False)
                    ]
                    s.add_all(extra)
                    await s.flush()
                    rooms[name][prop.id] = {room.id, extra[0].id}
                    if name == "one" and status_val == "approved" and stamp != fresh:
                        stale.append(prop.id)

        approved = {n: list(rooms[n])[:3] for n in ("one", "two")}
        async with verified_transaction(factory, tenant.id, "tenant") as s:
            for prop_id in (*approved["one"][:2], *approved["two"]):
                await visit_repo.insert_visit(
                    s,
                    property_id=prop_id,
                    room_configuration_id=None,
                    tenant_id=tenant.id,
                    requested_datetime=now + timedelta(days=2),
                    message=None,
                )

        # The nested queries are Owner-correlated themselves: foreign approved (publicly
        # readable) listings yield nothing even if their ids are passed in.
        mixed = [*approved["one"], *approved["two"]]
        async with verified_transaction(factory, owners["one"][0], "owner") as s:
            own_rooms = await owner_dashboard_repo.list_active_rooms_for_properties(
                s, owners["one"][0], mixed
            )
            own_visits = await owner_dashboard_repo.get_pending_visit_counts_for_properties(
                s, owners["one"][0], mixed
            )
        assert {p: {r.id for r in rs} for p, rs in own_rooms.items() if rs} == {
            p: rooms["one"][p] for p in approved["one"]
        }
        assert own_visits == dict.fromkeys(approved["one"][:2], 1)

        async with _client(app) as client:

            async def page(name: str, query: str) -> dict[str, Any]:
                res = await client.get(
                    f"/api/v1/owner/dashboard?{query}", headers=_native(owners[name][1])
                )
                assert res.status_code == 200
                assert res.headers["cache-control"] == "private, no-store"
                return cast(dict[str, Any], res.json())

            for name, visits in (("one", 2), ("two", 3)):
                expected = rooms[name]
                seen: list[UUID] = []
                pending = 0
                offset = 0
                while True:
                    data = await page(name, f"limit=2&offset={offset}")
                    assert data["listing_counts"]["total"] == len(expected)
                    assert data["total_properties"] == len(expected)
                    assert data["pending_visit_requests_count"] == visits
                    assert len(data["properties"]) == min(2, max(0, len(expected) - offset))
                    if not data["properties"]:
                        break
                    for item in data["properties"]:
                        prop_id = UUID(item["id"])
                        seen.append(prop_id)
                        pending += item["pending_visit_count"]
                        assert {UUID(r["id"]) for r in item["rooms"]} == expected[prop_id]
                        assert {UUID(r["property_id"]) for r in item["rooms"]} == {prop_id}
                        assert (item["total_beds"], item["available_beds"]) == (7, 3)
                    offset += 2
                # Every page was visited: complete, without duplicates or foreign listings.
                assert len(seen) == len(set(seen)) == len(expected)
                assert set(seen) == set(expected)
                assert pending == visits

            d1 = await page("one", "limit=1&offset=0")
            assert d1["listing_counts"] == {
                "total": 9,
                "approved": 3,
                "draft": 1,
                "pending_review": 1,
                "changes_requested": 1,
                "rejected": 1,
                "suspended": 1,
                "archived": 1,
            }
            assert d1["enquiries"] == {
                "supported": False,
                "count": None,
                "label": "Enquiries (coming in T-40)",
            }
            attention = d1["needs_attention"]
            assert {UUID(x["property_id"]) for x in attention["stale_availability"]} == set(stale)
            assert {UUID(x["property_id"]) for x in attention["pending_visits"]} == set(
                approved["one"][:2]
            )
            assert len(attention["changes_requested"]) == 1

            # `property_id` selects one own listing wherever it is paginated; a foreign or
            # unknown id is indistinguishable and empty. Overall counts are unaffected.
            target = list(rooms["one"])[-1]
            focused = await page("one", f"property_id={target}")
            assert [x["id"] for x in focused["properties"]] == [str(target)]
            assert focused["total_properties"] == 1
            assert focused["listing_counts"]["total"] == 9
            for other in (approved["two"][0], uuid4()):
                none = await page("one", f"property_id={other}")
                assert (none["properties"], none["total_properties"]) == ([], 0)
                assert none["listing_counts"]["total"] == 9

            empty = await page("empty", "limit=50")
            assert empty["listing_counts"]["total"] == 0
            assert empty["pending_visit_requests_count"] == 0
            assert empty["properties"] == []


async def test_t23_03_availability_statuses_validation_and_unchanged_confirm() -> None:
    db_url, db_name = _postgres_env_or_fail()
    cfg = _settings(db_url)
    app = _make_app(cfg)

    async with _factory_ctx(db_url, db_name) as factory:
        seeded: dict[str, RoomConfiguration] = {}
        inactive: dict[str, RoomConfiguration] = {}
        statuses = (
            "approved",
            "draft",
            "changes_requested",
            "pending_review",
            "rejected",
            "suspended",
            "archived",
        )
        async with system_transaction(factory) as s:
            admin, _, _ = await _seed_user_and_session(
                s, role="admin", email=f"adm-{uuid4().hex[:8]}@ex.com"
            )
            o1, o1_tok, o1_hash = await _seed_user_and_session(
                s, role="owner", email=f"o1-{uuid4().hex[:8]}@ex.com", approved_owner=True
            )
            _, o2_tok, _ = await _seed_user_and_session(
                s, role="owner", email=f"o2-{uuid4().hex[:8]}@ex.com", approved_owner=True
            )
            loc, cat = await _seed_catalog(s)
            for status_val in statuses:
                for active, bucket in ((True, seeded), (False, inactive)):
                    _, bucket[status_val] = await _seed_property_with_room(
                        s,
                        owner_id=o1.id,
                        loc_id=loc.id,
                        cat_id=cat.id,
                        status_val=status_val,
                        is_active=active,
                    )

        async with _client(app) as client:
            # Web cookie + CSRF, then native Bearer, on every editable status.
            csrf_tok = generate_session_csrf_token(o1_hash, get_csrf_signing_key(cfg))
            web = {
                "Origin": _ORIGIN,
                "X-CSRF-Token": csrf_tok,
                "Cookie": f"{cfg.session_cookie_name}={o1_tok}",
            }
            for status_val, headers in (
                ("approved", web),
                ("draft", _native(o1_tok)),
                ("changes_requested", _native(o1_tok)),
            ):
                room = seeded[status_val]
                before = await _state(factory, room.id)
                res = await client.patch(
                    _url(room.id), headers=headers, json=_body(0, room.updated_at)
                )
                assert res.status_code == 200, res.text
                after = await _state(factory, room.id)
                _assert_only_availability_changed(before, after, 0)
                body = res.json()
                assert datetime.fromisoformat(body["room"]["updated_at"]) == after["token"]
                assert (
                    datetime.fromisoformat(body["last_availability_update_at"])
                    == after["freshness"]
                )
                assert body["is_availability_stale"] is False
                audits = await _audits(factory, admin.id, room.id)
                assert len(audits) == 1
                assert audits[0] == _expected_audit(o1.id, before, 0, audit_id=audits[0]["id"])

            # Locked statuses, capacity, cross-owner and unknown rooms.
            approved = await _state(factory, seeded["approved"].id)
            unknown = uuid4()
            denials: list[tuple[UUID, str, int, datetime, int, str]] = [
                (seeded["pending_review"].id, o1_tok, 1, seeded["pending_review"].updated_at,
                 409, "PROPERTY_UNDER_REVIEW"),
                *(
                    (seeded[x].id, o1_tok, 1, seeded[x].updated_at, 409, "PROPERTY_LOCKED")
                    for x in ("rejected", "suspended", "archived")
                ),
                (seeded["approved"].id, o1_tok, 5, approved["token"], 422, "INVALID_BED_COUNT"),
                (seeded["approved"].id, o2_tok, 1, approved["token"], 404, "ROOM_NOT_FOUND"),
                (unknown, o1_tok, 1, approved["token"], 404, "ROOM_NOT_FOUND"),
                # API-2: an inactive room is uniformly not found, whatever its listing status.
                *(
                    (inactive[x].id, o1_tok, 1, inactive[x].updated_at, 404, "ROOM_NOT_FOUND")
                    for x in statuses
                ),
            ]  # fmt: skip
            not_found: set[str] = set()
            for room_id, tok, beds, stamp, code, error in denials:
                persisted = room_id != unknown
                snapshot = await _state(factory, room_id) if persisted else None
                count = len(await _audits(factory, admin.id, room_id))
                res = await client.patch(
                    _url(room_id), headers=_native(tok), json=_body(beds, stamp)
                )
                got = res.json()["error"]
                assert (res.status_code, got["code"]) == (code, error), (room_id, res.text)
                assert res.headers["cache-control"] == "private, no-store"
                if code == 404:
                    not_found.add(json.dumps({k: got[k] for k in ("code", "message", "fields")}))
                if persisted:
                    assert await _state(factory, room_id) == snapshot
                assert len(await _audits(factory, admin.id, room_id)) == count
            assert len(not_found) == 1


async def test_t23_04_concurrent_availability_updates_and_stale_token() -> None:
    async with _scenario() as (factory, app, _cfg, admin, owner, tok, room):
        async with _client(app) as client:

            def patch_to(beds: int, stamp: datetime) -> Callable[[], Awaitable[httpx.Response]]:
                return lambda: client.patch(
                    _url(room.id), headers=_native(tok), json=_body(beds, stamp)
                )

            # 1. An uncommitted availability update holds the locks; the competing request waits
            # on that backend and then finds its token superseded.
            before = await _state(factory, room.id)
            token = before["token"]
            (loser,) = await _race(
                factory,
                "T23_04 update-vs-update",
                lambda s: owner_dashboard_service.update_room_availability(
                    s,
                    owner,
                    room.id,
                    RoomAvailabilityUpdateRequest(available_beds=1, expected_updated_at=token),
                ),
                patch_to(3, token),
                user_id=owner.id,
                role="owner",
            )
            assert loser.status_code == 409
            assert loser.json()["error"]["code"] == "STALE_AVAILABILITY_STATE"
            first = await _state(factory, room.id)
            _assert_only_availability_changed(before, first, 1)
            audits = await _audits(factory, admin.id, room.id)
            assert len(audits) == 1
            assert audits[0] == _expected_audit(owner.id, before, 1, audit_id=audits[0]["id"])

            # 2. Two requests with the same token queue together behind a held moderation lock.
            # Whichever runs first wins; exactly one value, token and audit event persists.
            results = await _race(
                factory,
                "T23_04 two-queued-updates",
                lambda s: property_repo.acquire_property_moderation_lock(s, room.property_id),
                patch_to(0, first["token"]),
                patch_to(4, first["token"]),
            )
            assert sorted(r.status_code for r in results) == [200, 409]
            winner_beds = 0 if results[0].status_code == 200 else 4
            rejected = results[1] if winner_beds == 0 else results[0]
            winner = results[0] if winner_beds == 0 else results[1]
            assert rejected.json()["error"]["code"] == "STALE_AVAILABILITY_STATE"
            final = await _state(factory, room.id)
            _assert_only_availability_changed(first, final, winner_beds)
            assert datetime.fromisoformat(winner.json()["room"]["updated_at"]) == final["token"]
            audits = await _audits(factory, admin.id, room.id)
            assert len(audits) == 2
            assert audits[1] == _expected_audit(
                owner.id, first, winner_beds, audit_id=audits[1]["id"]
            )


async def test_t23_05_moderation_and_owner_suspension_races() -> None:
    suspend_listing = AdminPropertyModerationRequest(
        action="suspend", notes="Listing paused for review.", expected_review_version=1
    )
    suspend_owner = AdminOwnerAccountStatusRequest(
        action="suspend", reason="Account paused for review."
    )

    # 1. A listing suspension is in progress: the availability request waits, then is refused.
    async with _scenario() as (factory, app, _cfg, admin, owner, tok, room):
        before = await _state(factory, room.id)
        async with _client(app) as client:
            (res,) = await _race(
                factory,
                "T23_05 listing-suspend-then-update",
                lambda s: property_service.moderate_admin_property(
                    s, admin_user=admin, property_id=room.property_id, payload=suspend_listing
                ),
                lambda: client.patch(
                    _url(room.id), headers=_native(tok), json=_body(0, before["token"])
                ),
                user_id=admin.id,
                role="admin",
            )
        assert (res.status_code, res.json()["error"]["code"]) == (409, "PROPERTY_LOCKED")
        after = await _state(factory, room.id)
        assert after["room"] == before["room"]
        assert after["freshness"] == before["freshness"]
        assert after["property"]["status"] == "suspended"
        assert await _audits(factory, admin.id, room.id) == []

    # 2. The reverse order: the suspension waits for the update, then both are persisted.
    async with _scenario() as (factory, app, _cfg, admin, owner, tok, room):
        before = await _state(factory, room.id)

        async def moderate() -> Any:
            async with verified_transaction(factory, admin.id, "admin") as s:
                return await property_service.moderate_admin_property(
                    s, admin_user=admin, property_id=room.property_id, payload=suspend_listing
                )

        (moderated,) = await _race(
            factory,
            "T23_05 update-then-listing-suspend",
            lambda s: owner_dashboard_service.update_room_availability(
                s,
                owner,
                room.id,
                RoomAvailabilityUpdateRequest(
                    available_beds=0, expected_updated_at=before["token"]
                ),
            ),
            moderate,
            user_id=owner.id,
            role="owner",
        )
        assert moderated.status == "suspended"
        after = await _state(factory, room.id)
        assert after["room"]["available_beds"] == 0
        assert after["freshness"] == after["token"] > before["token"]
        assert after["property"]["status"] == "suspended"
        assert len(await _audits(factory, admin.id, room.id)) == 1

    # 3. An Owner suspension is in progress: an update already past authentication waits on the
    # Owner lifecycle lock and is refused; the revoked session then cannot start another.
    async with _scenario() as (factory, app, _cfg, admin, owner, tok, room):
        before = await _state(factory, room.id)
        (refused,) = await _race(
            factory,
            "T23_05 owner-suspend-then-update",
            lambda s: host_application_service.update_owner_account_status(
                s, admin_user=admin, owner_id=owner.id, payload=suspend_owner
            ),
            lambda: _service_update(factory, owner, room.id, 0, before["token"]),
            user_id=admin.id,
            role="admin",
        )
        assert isinstance(refused, AppError), repr(refused)
        assert (refused.status_code, refused.code) == (403, "OWNER_NOT_APPROVED")
        async with _client(app) as client:
            res = await client.patch(
                _url(room.id), headers=_native(tok), json=_body(0, before["token"])
            )
        assert res.status_code == 401
        assert await _state(factory, room.id) == before
        assert await _audits(factory, admin.id, room.id) == []

    # 4. The reverse order: suspension waits for the update to commit, then applies.
    async with _scenario() as (factory, app, _cfg, admin, owner, tok, room):
        before = await _state(factory, room.id)

        async def suspend() -> Any:
            async with verified_transaction(factory, admin.id, "admin") as s:
                return await host_application_service.update_owner_account_status(
                    s, admin_user=admin, owner_id=owner.id, payload=suspend_owner
                )

        (suspended,) = await _race(
            factory,
            "T23_05 update-then-owner-suspend",
            lambda s: owner_dashboard_service.update_room_availability(
                s,
                owner,
                room.id,
                RoomAvailabilityUpdateRequest(
                    available_beds=0, expected_updated_at=before["token"]
                ),
            ),
            suspend,
            user_id=owner.id,
            role="owner",
        )
        assert suspended.owner_account_status == "suspended"
        assert suspended.sessions_revoked == 1
        _assert_only_availability_changed(before, await _state(factory, room.id), 0)
        assert len(await _audits(factory, admin.id, room.id)) == 1


async def test_t23_06_public_search_and_detail_projections_updated() -> None:
    async with _scenario() as (factory, app, _cfg, _admin, _owner, tok, room):
        async with system_transaction(factory) as s:
            slug, loc_id = (
                await s.execute(
                    text("""
                        SELECT p.slug, l.location_id FROM public.properties p
                        JOIN public.property_locations l ON l.property_id = p.id WHERE p.id = :id
                    """),
                    {"id": room.property_id},
                )
            ).one()
        async with _client(app) as client:

            async def search(available_only: bool) -> tuple[int, list[str]]:
                # This location is unique to the test, so `total` covers every match and the
                # result cannot depend on ordering or on which page is returned.
                res = await client.get(
                    "/api/v1/properties",
                    params={
                        "location_id": str(loc_id),
                        "available_only": str(available_only).lower(),
                    },
                )
                assert res.status_code == 200
                data = res.json()
                return data["total"], [item["id"] for item in data["items"]]

            present = (1, [str(room.property_id)])
            assert await search(True) == present
            assert await search(False) == present

            full = await client.patch(
                _url(room.id), headers=_native(tok), json=_body(0, room.updated_at)
            )
            assert full.status_code == 200
            assert await search(True) == (0, [])
            assert await search(False) == present

            detail = (await client.get(f"/api/v1/properties/{slug}")).json()
            assert detail["rooms"][0]["available_beds"] == 0
            assert (
                detail["last_availability_update_at"] == full.json()["last_availability_update_at"]
            )

            reopened = await client.patch(
                _url(room.id),
                headers=_native(tok),
                json=_body(2, full.json()["room"]["updated_at"]),
            )
            assert reopened.status_code == 200
            assert await search(True) == present


async def test_t23_07_bound_metadata_correlation_replay_and_context() -> None:
    async with _scenario() as (factory, _app, _cfg, admin, owner, _tok, room):
        async with system_transaction(factory) as s:
            other, _, _ = await _seed_user_and_session(
                s, role="owner", email=f"oth-{uuid4().hex[:8]}@ex.com", approved_owner=True
            )
            loc, cat = await _seed_catalog(s)
            other_prop, other_room = await _seed_property_with_room(
                s, owner_id=other.id, loc_id=loc.id, cat_id=cat.id
            )
        before = await _state(factory, room.id)
        other_before = await _state(factory, other_room.id)
        b, a = _metadata(before)
        assert b is not None and a is not None
        ids: dict[str, Any] = {"actor_id": owner.id, "room_id": room.id}

        unbound = ("42501", "Unbound room availability update")
        invalid = ("23514", "Invalid room availability payload")
        changed = ("23514", "Room availability prerequisites changed")
        stale = ("23514", "Room availability snapshot is stale")
        eid = uuid4()
        cases: list[tuple[str, tuple[str, str], dict[str, Any]]] = [
            # Binding: missing, malformed, or correlated to another actor, room or event.
            ("missing", unbound, {"binding": None}),
            ("garbage", unbound, {"binding": "not-a-binding"}),
            ("wrong actor", unbound, {"binding": f"{other.id}/{room.id}/{eid}", "event_id": eid}),
            (
                "wrong room",
                unbound,
                {"binding": f"{owner.id}/{other_room.id}/{eid}", "event_id": eid},
            ),
            ("wrong event", unbound, {"binding": f"{owner.id}/{room.id}/{uuid4()}"}),
            ("null actor", unbound, {"actor_id": None, "binding": f"{room.id}/{eid}"}),
            # Result metadata must have exactly the expected shape.
            ("no after", invalid, {"after": None}),
            ("after not object", invalid, {"after": [1]}),
            ("extra key", invalid, {"after": {**a, "monthly_rent": 1}}),
            ("missing property", invalid, {"after": {"available_beds": 1}}),
            ("missing beds", invalid, {"after": {"property_id": a["property_id"]}}),
            ("numeric property", invalid, {"after": {**a, "property_id": 1}}),
            *(
                (f"beds {bad!r}", invalid, {"after": {**a, "available_beds": bad}})
                for bad in (-1, 1.5, "1", True, None, 99999999999)
            ),
            ("unexpected reason", invalid, {"reason": "free text"}),
            # Correlated to state the actor does not own, or beyond capacity.
            ("malformed property", changed, {"after": {**a, "property_id": "nope"}}),
            ("foreign property", changed, {"after": {**a, "property_id": str(other_prop.id)}}),
            ("foreign room", changed, {"room_id": other_room.id}),
            ("over capacity", changed, {"after": {**a, "available_beds": 5}}),
            # The previous state must be exactly the current row.
            ("no before", stale, {"before": None}),
            ("extra before key", stale, {"before": {**b, "monthly_rent": 6500}}),
            ("wrong before beds", stale, {"before": {**b, "available_beds": 3}}),
            ("wrong before total", stale, {"before": {**b, "total_beds": 9}}),
            (
                "old token",
                stale,
                {"before": {**b, "expected_updated_at": "2026-01-01T00:00:00.000000Z"}},
            ),
        ]
        for label, (sqlstate, message), override in cases:
            kwargs = {**ids, "before": b, "after": a, **override}
            try:
                await _expect_denied(
                    factory,
                    sqlstate,
                    message,
                    lambda s, k=kwargs: _bound_insert(s, **k),  # type: ignore[misc]
                )
            except BaseException as exc:
                raise AssertionError(f"case {label!r}: {exc!r}") from exc
        # An identity other than the trusted system writer cannot use a correct binding.
        await _expect_denied(
            factory,
            "42501",
            "row-level security policy",
            lambda s: _bound_insert(s, **ids, before=b, after=a),
            user_id=admin.id,
            role="admin",
        )
        assert await _state(factory, room.id) == before
        assert await _state(factory, other_room.id) == other_before
        assert await _audits(factory, admin.id, room.id) == []
        assert await _audits(factory, admin.id, other_room.id) == []

        # Success consumes the binding and leaves the system identity exactly as it was.
        async with system_transaction(factory) as s:
            event_id = await _bound_insert(s, **ids, before=b, after=a)
            context = await s.execute(
                text("""
                    SELECT current_setting('app.availability_update', true),
                           current_setting('app.role', true), current_setting('app.user_id', true)
                """)
            )
            assert tuple(context.one()) == ("", "system", "")
            # A consumed binding authorizes nothing further in the same transaction.
            with pytest.raises(DBAPIError) as replay:
                async with s.begin_nested():
                    await _bound_insert(s, **ids, before=b, after=a, binding=None)
            _assert_denied(replay.value, *unbound)
        applied = await _state(factory, room.id)
        _assert_only_availability_changed(before, applied, 1)

        # Replays: the same event id, and the same content re-bound to a new event id.
        await _expect_denied(
            factory,
            "23505",
            "pk_audit_logs",
            lambda s: _bound_insert(s, **ids, before=b, after=a, event_id=event_id),
        )
        await _expect_denied(factory, *stale, lambda s: _bound_insert(s, **ids, before=b, after=a))
        # The repository restores the authenticated Owner identity after the audited write.
        async with verified_transaction(factory, owner.id, "owner") as s:
            await owner_dashboard_service.update_room_availability(
                s,
                owner,
                room.id,
                RoomAvailabilityUpdateRequest(
                    available_beds=2, expected_updated_at=applied["token"]
                ),
            )
            context = await s.execute(
                text("""
                    SELECT current_setting('app.availability_update', true),
                           current_setting('app.role', true), current_setting('app.user_id', true)
                """)
            )
            assert tuple(context.one()) == ("", "owner", str(owner.id))
        audits = await _audits(factory, admin.id, room.id)
        assert audits[0] == _expected_audit(owner.id, before, 1, audit_id=event_id)
        assert audits[1:] == [_expected_audit(owner.id, applied, 2, audit_id=audits[1]["id"])]


async def test_t23_08_bound_operation_locks_and_live_eligibility() -> None:
    """The database path itself, without the service's locks, is serialized and fail-closed."""
    async with _scenario() as (factory, _app, _cfg, admin, owner, _tok, room):
        before = await _state(factory, room.id)
        b, a = _metadata(before)
        busy = ("55P03", "lock")

        async def bound(s: AsyncSession) -> Any:
            return await _bound_insert(s, actor_id=owner.id, room_id=room.id, before=b, after=a)

        # 1. Any protected transition in progress refuses the bound operation immediately. It
        # never waits while holding the audit row, so it cannot deadlock against T-22 or T-17.
        holders: list[tuple[str, str, dict[str, Any]]] = [
            (
                "moderation lock",
                "SELECT pg_advisory_xact_lock(hashtext('property-mod:' || :k))",
                {"k": str(room.property_id)},
            ),
            (
                "owner lifecycle lock",
                "SELECT pg_advisory_xact_lock(hashtext('host_application:' || :k))",
                {"k": str(owner.id)},
            ),
            (
                "listing row",
                "UPDATE public.properties SET status = 'suspended' WHERE id = :k",
                {"k": room.property_id},
            ),
            (
                "room row",
                "UPDATE public.room_configurations SET is_active = false WHERE id = :k",
                {"k": room.id},
            ),
        ]
        for label, statement, params in holders:
            async with factory() as holder:
                await holder.begin()
                await set_session_identity(holder, role="system", user_id=None)
                await holder.execute(text(statement), params)
                try:
                    await _expect_denied(factory, *busy, bound)
                except BaseException as exc:
                    raise AssertionError(f"holder {label!r}: {exc!r}") from exc
                finally:
                    await holder.rollback()
        assert await _state(factory, room.id) == before

        # 2. An account or application change that bypassed the lifecycle lock is waited for,
        # and the bound operation then sees the committed ineligible state.
        async def attempt() -> Any:
            async with system_transaction(factory) as s:
                return await bound(s)

        for table, column, bad, good in (
            ("users", "status", "'suspended'", "'active'"),
            ("host_applications", "status", "'rejected'", "'approved'"),
        ):
            key = "id" if table == "users" else "owner_id"
            change = f"UPDATE public.{table} SET {column} = %s WHERE {key} = :k"
            (outcome,) = await _race(
                factory,
                f"T23_08 bound-vs-{table}",
                lambda s, q=change % bad: s.execute(text(q), {"k": owner.id}),  # type: ignore[misc]
                attempt,
            )
            _assert_denied(outcome, "23514", "Room availability prerequisites changed")
            async with system_transaction(factory) as s:
                await s.execute(text(change % good), {"k": owner.id})

        # 3. Every eligibility, ownership, status and activity rule is checked at mutation.
        ineligible = [
            ("users", "email_verified_at = NULL", "email_verified_at = now()", "id", owner.id),
            ("users", "status = 'suspended'", "status = 'active'", "id", owner.id),
            *(
                (
                    "host_applications",
                    f"status = '{x}'",
                    "status = 'approved'",
                    "owner_id",
                    owner.id,
                )
                for x in ("submitted", "needs_info", "rejected")
            ),
            *(
                (
                    "properties",
                    f"status = '{x}'",
                    "status = 'approved'",
                    "id",
                    room.property_id,
                )
                for x in ("pending_review", "rejected", "suspended", "archived")
            ),
            ("room_configurations", "is_active = false", "is_active = true", "id", room.id),
        ]
        for table, bad_state, good_state, key, value in ineligible:
            async with system_transaction(factory) as s:
                await s.execute(
                    text(f"UPDATE public.{table} SET {bad_state} WHERE {key} = :k"), {"k": value}
                )
            try:
                await _expect_denied(
                    factory, "23514", "Room availability prerequisites changed", bound
                )
            except BaseException as exc:
                raise AssertionError(f"{table}.{bad_state}: {exc!r}") from exc
            async with system_transaction(factory) as s:
                await s.execute(
                    text(f"UPDATE public.{table} SET {good_state} WHERE {key} = :k"), {"k": value}
                )
        assert await _state(factory, room.id) == before
        assert await _audits(factory, admin.id, room.id) == []

        # 4. A successful bound operation holds the lifecycle and moderation locks to commit.
        for key in (f"property-mod:{room.property_id}", f"host_application:{owner.id}"):
            current = await _state(factory, room.id)
            cb, ca = _metadata(current)

            async def wait_for_lock(k: str = key) -> None:
                async with system_transaction(factory) as s:
                    await s.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": k})

            outcomes = await _race(
                factory,
                f"T23_08 bound-holds-{key.split(':')[0]}",
                lambda s, x=cb, y=ca: _bound_insert(  # type: ignore[misc]
                    s, actor_id=owner.id, room_id=room.id, before=x, after=y
                ),
                wait_for_lock,
            )
            assert outcomes == [None]
            _assert_only_availability_changed(current, await _state(factory, room.id), 1)


async def test_t23_09_unchanged_confirmation_advances_token_and_audits_once() -> None:
    async with _scenario(last_availability_update_at=datetime(2026, 1, 1, tzinfo=UTC)) as (
        factory,
        app,
        _cfg,
        admin,
        owner,
        tok,
        room,
    ):
        # A token ahead of the database clock must still advance strictly.
        ahead = datetime.now(UTC) + timedelta(hours=1)
        async with system_transaction(factory) as s:
            await s.execute(
                text("UPDATE public.room_configurations SET updated_at = :t WHERE id = :id"),
                {"t": ahead, "id": room.id},
            )
        states = [await _state(factory, room.id)]
        async with _client(app) as client:
            for _ in range(3):
                current = states[-1]
                res = await client.patch(
                    _url(room.id), headers=_native(tok), json=_body(2, current["token"])
                )
                assert res.status_code == 200
                states.append(await _state(factory, room.id))
                _assert_only_availability_changed(current, states[-1], 2)
                assert (
                    datetime.fromisoformat(res.json()["room"]["updated_at"])
                    == (states[-1]["token"])
                )
                # The superseded token is refused and changes nothing.
                stale = await client.patch(
                    _url(room.id), headers=_native(tok), json=_body(2, current["token"])
                )
                assert stale.status_code == 409
                assert stale.json()["error"]["code"] == "STALE_AVAILABILITY_STATE"
                assert await _state(factory, room.id) == states[-1]
        assert states[1]["token"] == ahead + timedelta(microseconds=1)
        audits = await _audits(factory, admin.id, room.id)
        assert audits == [
            _expected_audit(owner.id, state, 2, audit_id=audit["id"])
            for state, audit in zip(states[:3], audits, strict=True)
        ]


async def test_t23_10_failure_injection_rolls_back_every_change() -> None:
    async with _scenario() as (factory, app, _cfg, admin, owner, tok, room):
        before = await _state(factory, room.id)
        reached: list[tuple[int, bool, int]] = []
        real_apply = owner_dashboard_repo.apply_room_availability_update

        def failing(kind: str) -> Any:
            async def apply_then_fail(session: AsyncSession, **kwargs: Any) -> Any:
                await real_apply(session, **kwargs)
                # The audit insert and both updates really happened inside this transaction.
                await set_session_identity(session, role="admin", user_id=admin.id)
                row = (
                    await session.execute(
                        text("""
                            SELECT r.available_beds, p.last_availability_update_at = r.updated_at,
                                   (SELECT count(*) FROM public.audit_logs a
                                    WHERE a.target_id = r.id)
                            FROM public.room_configurations r
                            JOIN public.properties p ON p.id = r.property_id WHERE r.id = :id
                        """),
                        {"id": room.id},
                    )
                ).one()
                reached.append((row[0], row[1], row[2]))
                if kind == "database":
                    await session.execute(text("SELECT 1 / 0"))
                raise RuntimeError("injected failure after the availability write")

            return apply_then_fail

        async with _client(app) as client:
            for kind in ("application", "database"):
                with patch.object(
                    owner_dashboard_repo, "apply_room_availability_update", failing(kind)
                ):
                    res = await client.patch(
                        _url(room.id), headers=_native(tok), json=_body(0, before["token"])
                    )
                assert res.status_code == 500
                assert res.headers["cache-control"] == "private, no-store"
                assert "injected" not in res.text
                assert await _state(factory, room.id) == before
                assert await _audits(factory, admin.id, room.id) == []
            assert reached == [(0, True, 1), (0, True, 1)]

            # The same token is still valid: nothing about the failed attempts persisted.
            ok = await client.patch(
                _url(room.id), headers=_native(tok), json=_body(0, before["token"])
            )
            assert ok.status_code == 200
        _assert_only_availability_changed(before, await _state(factory, room.id), 0)
        assert len(await _audits(factory, admin.id, room.id)) == 1


async def test_t23_11_endpoint_authorization_denials_leave_no_side_effects() -> None:
    async with _scenario() as (factory, app, cfg, admin, owner, tok, room):
        async with system_transaction(factory) as s:
            _, tenant_tok, _ = await _seed_user_and_session(
                s, role="tenant", email=f"ten-{uuid4().hex[:8]}@ex.com"
            )
            unapproved, unapproved_tok, _ = await _seed_user_and_session(
                s, role="owner", email=f"una-{uuid4().hex[:8]}@ex.com"
            )
            unverified, unverified_tok, _ = await _seed_user_and_session(
                s,
                role="owner",
                email=f"unv-{uuid4().hex[:8]}@ex.com",
                approved_owner=True,
                verified=False,
            )
            loc, cat = await _seed_catalog(s)
            own_rooms: dict[UUID, UUID] = {}
            for account in (unapproved, unverified):
                _, own = await _seed_property_with_room(
                    s, owner_id=account.id, loc_id=loc.id, cat_id=cat.id
                )
                own_rooms[account.id] = own.id

        token_hash = hashlib.sha256(tok.encode()).hexdigest()
        csrf = generate_session_csrf_token(token_hash, get_csrf_signing_key(cfg))
        cookie = {"Cookie": f"{cfg.session_cookie_name}={tok}"}
        web = {**cookie, "Origin": _ORIGIN, "X-CSRF-Token": csrf}
        foreign_csrf = generate_session_csrf_token(
            hashlib.sha256(tenant_tok.encode()).hexdigest(), get_csrf_signing_key(cfg)
        )
        writes: list[tuple[str, UUID, dict[str, str], int, str | None]] = [
            # A credential-free write is first refused by the Web Origin/CSRF contract.
            ("no origin or credentials", room.id, {}, 403, "FORBIDDEN_ORIGIN"),
            ("native without bearer", room.id, {"X-Client-Type": "native"}, 401, None),
            ("invalid bearer", room.id, _native("not-a-session"), 401, None),
            ("tenant", room.id, _native(tenant_tok), 403, "FORBIDDEN_ROLE"),
            (
                "unapproved owner",
                own_rooms[unapproved.id],
                _native(unapproved_tok),
                403,
                "OWNER_NOT_APPROVED",
            ),
            ("unverified owner", own_rooms[unverified.id], _native(unverified_tok), 403, None),
            (
                "missing csrf",
                room.id,
                {k: v for k, v in web.items() if k != "X-CSRF-Token"},
                403,
                None,
            ),
            ("malformed csrf", room.id, {**web, "X-CSRF-Token": "sess.1.x.y"}, 403, None),
            ("foreign csrf", room.id, {**web, "X-CSRF-Token": foreign_csrf}, 403, None),
            ("wrong origin", room.id, {**web, "Origin": "https://evil.example"}, 403, None),
            (
                "mixed credentials",
                room.id,
                {**cookie, **_native(tok)},
                400,
                "AMBIGUOUS_CREDENTIALS",
            ),
        ]
        observed: list[str] = []
        async with _client(app) as client:
            for label, room_id, headers, code, error in writes:
                before = await _state(factory, room_id)
                res = await client.patch(
                    _url(room_id), headers=headers, json=_body(0, before["token"])
                )
                got = res.json()["error"]["code"]
                observed.append(f"{label}={res.status_code}/{got}")
                assert res.status_code == code, (label, res.text)
                assert error is None or got == error, (label, got)
                if "csrf" in label:
                    assert got.startswith("CSRF_"), (label, got)
                assert res.headers["cache-control"] == "private, no-store", label
                assert await _state(factory, room_id) == before, label
                assert await _audits(factory, admin.id, room_id) == [], label
            # A guest with a valid anonymous CSRF token and Origin is still unauthenticated.
            anon = await client.get("/api/v1/auth/csrf")
            before = await _state(factory, room.id)
            guest = await client.patch(
                _url(room.id),
                headers={"Origin": _ORIGIN, "X-CSRF-Token": anon.json()["token"]},
                json=_body(0, before["token"]),
            )
            assert guest.status_code == 401, guest.text
            observed.append(f"guest with csrf=401/{guest.json()['error']['code']}")
            assert await _state(factory, room.id) == before
            client.cookies.clear()
            for label, headers, code in (
                ("no credentials", {}, 401),
                ("invalid bearer", _native("not-a-session"), 401),
                ("tenant", _native(tenant_tok), 403),
                ("unapproved owner", _native(unapproved_tok), 403),
                ("unverified owner", _native(unverified_tok), 403),
            ):
                read = await client.get("/api/v1/owner/dashboard", headers=headers)
                assert read.status_code == code, (label, read.text)
                assert read.headers["cache-control"] == "private, no-store"
                assert "properties" not in read.json()
            # The refused requests were otherwise valid: the same web request succeeds.
            ok = await client.patch(_url(room.id), headers=web, json=_body(0, room.updated_at))
            assert ok.status_code == 200
        print("T23_11 denials:", "; ".join(observed))


async def test_t23_12_wizard_edit_path_and_unrelated_audits_are_unaffected() -> None:
    async with _scenario(status_val="draft") as (factory, app, _cfg, admin, owner, tok, room):
        wizard = f"/api/v1/owner/properties/{room.property_id}/rooms/{room.id}"
        before = await _state(factory, room.id)
        async with _client(app) as client:
            # The T-18 wizard may still edit a draft's beds directly. It is an ordinary listing
            # edit: it writes no availability audit event and is not a T-23 confirmation.
            edited = await client.patch(
                wizard, headers=_native(tok), json={"available_beds": 3, "monthly_rent": 7000}
            )
            assert edited.status_code == 200
            wizard_state = await _state(factory, room.id)
            assert wizard_state["room"]["available_beds"] == 3
            assert wizard_state["room"]["monthly_rent"] == 7000
            assert wizard_state["token"] > before["token"]
            assert await _audits(factory, admin.id, room.id) == []
            # It also supersedes an availability token read before it.
            stale = await client.patch(
                _url(room.id), headers=_native(tok), json=_body(1, before["token"])
            )
            assert stale.json()["error"]["code"] == "STALE_AVAILABILITY_STATE"

            async with system_transaction(factory) as s:
                await s.execute(
                    text("UPDATE public.properties SET status = 'approved' WHERE id = :id"),
                    {"id": room.property_id},
                )
            # Once approved the wizard is closed; only the audited T-23 operation remains.
            locked = await client.patch(
                wizard, headers=_native(tok), json={"available_beds": 1, "monthly_rent": 1}
            )
            assert locked.status_code == 409
            assert (await _state(factory, room.id))["room"] == wizard_state["room"]

        # Audit events with another action or target type never reach the 0012 trigger: they
        # need no binding, and an armed binding is left untouched by them.
        async with system_transaction(factory) as s:
            await s.execute(text("SELECT set_config('app.availability_update', 'armed', true)"))
            for action, target_type in (
                ("owner.reviewed", "user"),
                ("room.availability_updated", "property"),
                ("room.note_added", "room_configuration"),
            ):
                await s.execute(
                    text("""
                        INSERT INTO public.audit_logs (id, actor_id, action, target_type, target_id)
                        VALUES (:id, :actor, :action, :type, :target)
                    """),
                    {
                        "id": uuid4(),
                        "actor": admin.id,
                        "action": action,
                        "type": target_type,
                        "target": room.id,
                    },
                )
            assert (
                await s.scalar(text("SELECT current_setting('app.availability_update', true)"))
                == "armed"
            )
        assert len(await _audits(factory, admin.id, room.id)) == 3
        assert (await _state(factory, room.id))["room"] == wizard_state["room"]


async def test_t23_13_wizard_edit_waiting_on_availability_keeps_versions_monotonic() -> None:
    """A wizard transaction that began first but commits last must not move the version back."""
    async with _scenario(status_val="draft") as (factory, app, _cfg, _admin, owner, tok, room):
        detail = f"/api/v1/owner/properties/{room.property_id}"

        async def edit(wizard: AsyncSession) -> RoomConfigurationResponse:
            return await property_service.update_room_configuration(
                wizard,
                owner,
                room.property_id,
                room.id,
                RoomConfigurationUpdateRequest(monthly_rent=7100),
            )

        async def remove(wizard: AsyncSession) -> RoomConfigurationResponse:
            return await property_service.remove_room_configuration(
                wizard, owner, room.property_id, room.id
            )

        async with _client(app) as client:

            async def refreshed() -> tuple[Any, list[Any]]:
                """The room as the wizard and the availability client read it."""
                listing = await client.get(detail, headers=_native(tok))
                board = await client.get("/api/v1/owner/dashboard", headers=_native(tok))
                assert (listing.status_code, board.status_code) == (200, 200)
                return listing.json()["rooms"][0], board.json()["properties"][0]["rooms"]

            for beds, change in ((1, edit), (2, remove)):
                before = await _state(factory, room.id)
                async with verified_transaction(factory, owner.id, "owner") as wizard:
                    # 2. The wizard transaction begins, and its now() is fixed, ...
                    began = await wizard.scalar(text("SELECT now()"))
                    committed: list[RoomAvailabilityUpdateResponse] = []

                    async def save(
                        s: AsyncSession,
                        beds: int = beds,
                        token: datetime = before["token"],
                        committed: list[RoomAvailabilityUpdateResponse] = committed,
                    ) -> None:
                        committed.append(
                            await owner_dashboard_service.update_room_availability(
                                s,
                                owner,
                                room.id,
                                RoomAvailabilityUpdateRequest(
                                    available_beds=beds, expected_updated_at=token
                                ),
                            )
                        )

                    # 1. ... then an availability update writes a newer version and commits while
                    # the wizard waits for its lock. 3. The wizard completes afterwards.
                    (answer,) = await _race(
                        factory,
                        f"T23_13 {change.__name__}",
                        save,
                        partial(change, wizard),
                        user_id=owner.id,
                        role="owner",
                    )
                saved = committed[0].room.updated_at
                assert isinstance(answer, RoomConfigurationResponse), answer
                assert began is not None and before["token"] < saved
                assert began < saved, "the wizard transaction did not begin first"

                # 4. The persisted version moved forward, and so did the answer to the wizard.
                after = await _state(factory, room.id)
                assert after["token"] > saved
                assert answer.updated_at == after["token"]

                # Both clients then read that same version.
                listed, active = await refreshed()
                assert datetime.fromisoformat(listed["updated_at"]) == after["token"]
                if change is edit:
                    # The committed bed count survives an edit that did not send one.
                    assert (listed["available_beds"], listed["monthly_rent"]) == (beds, 7100)
                    assert [r["updated_at"] for r in active] == [listed["updated_at"]]
                    # The refreshed version is accepted by the next availability update.
                    confirmed = await client.patch(
                        _url(room.id),
                        headers=_native(tok),
                        json=_body(beds, active[0]["updated_at"]),
                    )
                    assert confirmed.status_code == 200
                else:
                    assert (listed["is_active"], listed["available_beds"]) == (False, 0)
                    assert active == []
