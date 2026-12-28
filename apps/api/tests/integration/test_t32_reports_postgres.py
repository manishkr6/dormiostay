"""Real restricted-role PostgreSQL integration tests for T-32 reports and moderation.

Covers the 0015 schema, forced RLS, column grants, the append-only trigger, reporter privacy,
duplicate and competing decisions, full rollback, sanctions on Tenant and Owner sessions, hidden
listing restore, separate notes, email savepoint isolation and audit IP persistence.

Writes go only to the validated disposable database through `dormiostay_app`. The table owner
connection is used once, to prove that the append-only trigger also binds the owner.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
from collections.abc import AsyncIterator, Awaitable, Callable, Coroutine
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any, cast
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.security import hash_password
from app.db.models import (
    HostApplication,
    Location,
    Property,
    PropertyCategory,
    PropertyImage,
    PropertyLocation,
    RoomConfiguration,
    User,
    UserProfile,
    UserSession,
)
from app.db.repositories import host_application_repo, report_repo
from app.db.session import (
    Role,
    create_engine,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.services import (
    email_service,
    host_application_service,
    notification_service,
)

pytestmark = pytest.mark.anyio

_T32_TARGETS = {"dormiostay_t03_test_t32": 5433, "dormiostay_t03_test_ci": 5432}
_ORIGIN = "http://localhost:5173"
_PASSWORD = "StrongPass#2026"
_DETAILS = "The photos do not match the rooms at all."
_NOTE = "INTERNAL-NOTE reporter called support"
_REASON = "Listing photos are misleading"
_OWN_KEYS = {
    "id",
    "target_type",
    "target_label",
    "property_name",
    "reason",
    "status",
    "created_at",
    "updated_at",
}


def _postgres_env_or_fail(variable: str = "TEST_DATABASE_URL") -> tuple[str, str]:
    if os.environ.get("T06_POSTGRES_TEST") != "1":
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    raw_url = os.environ.get(variable, "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not raw_url or not db_name:
        pytest.fail(f"T06_POSTGRES_TEST=1 requires {variable} and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    if (validated.port or 5432) != _T32_TARGETS.get(db_name):
        pytest.fail("Disallowed database target for T-32 PostgreSQL integration tests.")
    return raw_url, db_name


@dataclass
class Account:
    user: User
    token: str
    token_hash: str

    @property
    def id(self) -> UUID:
        return self.user.id

    @property
    def role(self) -> Role:
        return cast(Role, self.user.role)


@dataclass
class Harness:
    factory: async_sessionmaker[AsyncSession]
    client: httpx.AsyncClient
    settings: Settings

    async def account(self, role: str, *, verified: bool = True) -> Account:
        token = f"t32_{uuid4().hex}_{uuid4().hex}"
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        now = datetime.now(UTC)
        async with system_transaction(self.factory) as session:
            user = User(
                id=uuid4(),
                email=f"t32_{role}_{uuid4().hex[:8]}@example.com",
                password_hash=hash_password(_PASSWORD),
                role=role,
                status="active",
                email_verified_at=now if verified else None,
            )
            session.add(user)
            await session.flush()
            session.add(self._session_row(user.id, token_hash, mfa=role == "admin"))
        return Account(user, token, token_hash)

    @staticmethod
    def _session_row(user_id: UUID, token_hash: str, *, mfa: bool = False) -> UserSession:
        now = datetime.now(UTC)
        return UserSession(
            id=uuid4(),
            user_id=user_id,
            token_hash=token_hash,
            expires_at=now + timedelta(days=1),
            absolute_expires_at=now + timedelta(days=7),
            last_activity_at=now,
            mfa_verified_at=now if mfa else None,
        )

    async def second_session(self, account: Account) -> Account:
        token = f"t32_{uuid4().hex}_{uuid4().hex}"
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        async with system_transaction(self.factory) as session:
            session.add(self._session_row(account.id, token_hash))
        return Account(account.user, token, token_hash)

    async def web(
        self, account: Account, method: str, path: str, json: Any = None
    ) -> httpx.Response:
        headers = {"Origin": _ORIGIN}
        headers["X-CSRF-Token"] = generate_session_csrf_token(
            account.token_hash, get_csrf_signing_key(self.settings)
        )
        # An explicit header keeps concurrent requests off the client's shared cookie jar.
        headers["Cookie"] = f"{self.settings.session_cookie_name}={account.token}"
        return await self.client.request(method, f"/api/v1{path}", json=json, headers=headers)

    async def native(
        self, account: Account, method: str, path: str, json: Any = None
    ) -> httpx.Response:
        headers = {
            "X-Client-Type": "native",
            "Authorization": f"Bearer {account.token}",
            "Content-Type": "application/json",
        }
        return await self.client.request(method, f"/api/v1{path}", json=json, headers=headers)

    async def native_login(self, account: Account) -> httpx.Response:
        return await self.client.post(
            "/api/v1/auth/login",
            json={"email": account.user.email, "password": _PASSWORD, "client_type": "native"},
            headers={"X-Client-Type": "native", "Content-Type": "application/json"},
        )

    async def listing(self, owner: Account, *, status: str = "approved") -> Property:
        now = datetime.now(UTC)
        admin = await self.account("admin")
        category = PropertyCategory(id=uuid4(), name=f"PG {uuid4().hex[:6]}", is_active=True)
        area = Location(
            id=uuid4(), name=f"Area {uuid4().hex[:6]}", type="neighbourhood", is_active=True
        )
        async with verified_transaction(self.factory, admin.id, "admin") as session:
            session.add_all([category, area])
        async with system_transaction(self.factory) as session:
            approved = await session.scalar(
                text("SELECT count(*) FROM public.host_applications WHERE owner_id = :o"),
                {"o": owner.id},
            )
            if not approved:
                session.add(
                    HostApplication(
                        id=uuid4(),
                        owner_id=owner.id,
                        legal_name="T32 Host",
                        contact_phone="+919800000032",
                        property_address="MG Marg, Gangtok",
                        status="approved",
                        submitted_at=now,
                        reviewed_at=now,
                    )
                )
            prop = Property(
                id=uuid4(),
                owner_id=owner.id,
                category_id=category.id,
                name=f"Teesta House {uuid4().hex[:6]}",
                slug=f"teesta-house-{uuid4().hex[:8]}",
                description="Student accommodation",
                gender_policy="coed",
                food_policy="included",
                visitor_policy="allowed_daytime",
                smoking_policy="not_allowed",
                status=status,
            )
            session.add(prop)
            await session.flush()
            session.add(
                RoomConfiguration(
                    id=uuid4(),
                    property_id=prop.id,
                    sharing_type="single",
                    monthly_rent=7500,
                    total_beds=2,
                    available_beds=1,
                    is_active=True,
                )
            )
        return prop

    async def visit(self, tenant: Account, prop: Property) -> UUID:
        response = await self.native(
            tenant,
            "POST",
            "/visits",
            {
                "property_id": str(prop.id),
                "requested_datetime": (datetime.now(UTC) + timedelta(days=3)).isoformat(),
            },
        )
        assert response.status_code == 201, response.text
        return UUID(response.json()["id"])

    async def report_listing(self, reporter: Account, prop: Property) -> httpx.Response:
        return await self.native(reporter, "POST", "/reports", _listing_body(prop.id))

    async def rows(self, sql: str, **params: Any) -> list[dict[str, Any]]:
        """Read committed state from an independent Admin transaction."""
        admin = await self.account("admin")
        async with verified_transaction(self.factory, admin.id, "admin") as session:
            result = await session.execute(text(sql), params)
            return [dict(row) for row in result.mappings()]

    async def system_rows(self, sql: str, **params: Any) -> list[dict[str, Any]]:
        async with system_transaction(self.factory) as session:
            result = await session.execute(text(sql), params)
            return [dict(row) for row in result.mappings()]


def _listing_body(property_id: UUID | str, **changes: Any) -> dict[str, Any]:
    return {
        "target_type": "listing",
        "property_id": str(property_id),
        "reason": "inaccurate_details",
        "details": _DETAILS,
        **changes,
    }


def _user_body(visit_id: UUID | str, **changes: Any) -> dict[str, Any]:
    return {
        "target_type": "user",
        "visit_id": str(visit_id),
        "reason": "harassment",
        "details": _DETAILS,
        **changes,
    }


def _decision(action: str, version: int = 1, **changes: Any) -> dict[str, Any]:
    return {
        "action": action,
        "expected_version": version,
        "internal_note": _NOTE,
        **changes,
    }


@asynccontextmanager
async def _harness() -> AsyncIterator[Harness]:
    db_url, db_name = _postgres_env_or_fail()
    settings = Settings.model_validate(
        {
            "app_env": "development",
            "database_url": db_url,
            "frontend_origin": _ORIGIN,
            "auth_endpoints_enabled": True,
            "csrf_secret_key": "t32-pg-test-csrf-secret-at-least-32-chars",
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
            transport=httpx.ASGITransport(app=app, client=("203.0.113.32", 4000)),
            base_url="https://api.test",
        ) as client:
            yield Harness(factory, client, settings)
    finally:
        await engine.dispose()


async def _race(*requests: Coroutine[Any, Any, httpx.Response]) -> list[httpx.Response]:
    """Run a whole race within a time limit and leave no request running afterwards."""
    tasks = [asyncio.create_task(request) for request in requests]
    try:
        return await asyncio.wait_for(asyncio.gather(*tasks), 30)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.wait_for(asyncio.gather(*tasks, return_exceptions=True), 10)


def _code(response: httpx.Response) -> str:
    return str(response.json()["error"]["code"])


def _sqlstate(exc: DBAPIError) -> str | None:
    orig: Any = exc.orig
    return getattr(orig, "sqlstate", None) or getattr(orig.__cause__, "sqlstate", None)


async def _denied(
    h: Harness, account: Account, sql: str, params: dict[str, Any], state: str = "42501"
) -> None:
    with pytest.raises(DBAPIError) as caught:
        async with verified_transaction(h.factory, account.id, account.role) as session:
            await session.execute(text(sql), params)
    assert _sqlstate(caught.value) == state, caught.value


_INSERT_REPORT = (
    "INSERT INTO public.reports (id, reporter_id, target_type, target_id, visit_id, reason, "
    "details) VALUES (:id, :reporter, :type, :target, :visit, :reason, :details)"
)


def _report_params(
    reporter: UUID, target_type: str, target: UUID, **changes: Any
) -> dict[str, Any]:
    return {
        "id": uuid4(),
        "reporter": reporter,
        "type": target_type,
        "target": target,
        "visit": None,
        "reason": "other",
        "details": _DETAILS,
        **changes,
    }


async def test_t32_01_schema_grants_and_append_only_history() -> None:
    async with _harness() as h:
        catalog = await h.system_rows(
            "SELECT relname, relrowsecurity AND relforcerowsecurity AS forced FROM pg_class "
            "WHERE relname IN ('reports', 'moderation_actions') AND relkind = 'r'"
        )
        assert {row["relname"]: row["forced"] for row in catalog} == {
            "reports": True,
            "moderation_actions": True,
        }
        privileges = await h.system_rows(
            "SELECT t.name || ':' || p.name AS item, "
            "has_table_privilege('dormiostay_app', 'public.' || t.name, p.name) AS allowed "
            "FROM (VALUES ('reports'), ('moderation_actions')) t(name), "
            "(VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(name)"
        )
        assert {row["item"] for row in privileges if row["allowed"]} == {
            "reports:SELECT",
            "moderation_actions:SELECT",
        }
        columns = await h.system_rows(
            "SELECT p.name || ':' || c.relname || '.' || a.attname AS item "
            "FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid, "
            "(VALUES ('INSERT'), ('UPDATE')) p(name) "
            "WHERE c.oid IN ('public.reports'::regclass, 'public.moderation_actions'::regclass) "
            "AND a.attnum > 0 AND has_column_privilege('dormiostay_app', c.oid, a.attnum, p.name)"
        )
        assert {row["item"] for row in columns} == {
            *(
                f"INSERT:reports.{name}"
                for name in (
                    "id",
                    "reporter_id",
                    "target_type",
                    "target_id",
                    "visit_id",
                    "reason",
                    "details",
                )
            ),
            *(f"UPDATE:reports.{name}" for name in ("status", "review_version", "updated_at")),
            *(
                f"INSERT:moderation_actions.{name}"
                for name in (
                    "id",
                    "report_id",
                    "admin_id",
                    "action",
                    "target_type",
                    "target_id",
                    "internal_note",
                    "user_facing_reason",
                )
            ),
        }

        admin, owner, tenant = (
            await h.account("admin"),
            await h.account("owner"),
            await h.account("tenant"),
        )
        prop = await h.listing(owner)
        report_id = (await h.report_listing(tenant, prop)).json()["id"]
        decided = await h.web(
            admin, "PATCH", f"/admin/reports/{report_id}", _decision("investigate")
        )
        assert decided.status_code == 200, decided.text
        action_id = decided.json()["history"][0]["id"]

        # The runtime role has no UPDATE or DELETE privilege at all.
        for sql in (
            "UPDATE public.moderation_actions SET internal_note = 'x' WHERE id = :id",
            "DELETE FROM public.moderation_actions WHERE id = :id",
            "DELETE FROM public.reports WHERE id = :id",
        ):
            await _denied(h, admin, sql, {"id": UUID(action_id)})

        # The trigger stops the table owner too, which no grant or policy would.
        owner_url, db_name = _postgres_env_or_fail("DATABASE_URL_DIRECT")
        engine = create_async_engine(owner_url)
        try:
            for sql in (
                "UPDATE public.moderation_actions SET internal_note = 'x' WHERE id = :id",
                "DELETE FROM public.moderation_actions WHERE id = :id",
            ):
                async with engine.connect() as conn:
                    await verify_test_connection(conn, db_name)
                    await conn.execute(
                        text(
                            "SELECT set_config('app.role', 'admin', true), "
                            "set_config('app.user_id', :uid, true)"
                        ),
                        {"uid": str(admin.id)},
                    )
                    visible = await conn.scalar(
                        text("SELECT count(*) FROM public.moderation_actions WHERE id = :id"),
                        {"id": UUID(action_id)},
                    )
                    assert visible == 1  # the statement below reaches a real row
                    with pytest.raises(DBAPIError, match="append-only"):
                        await conn.execute(text(sql), {"id": UUID(action_id)})
        finally:
            await engine.dispose()
        kept = await h.rows(
            "SELECT internal_note FROM public.moderation_actions WHERE id = :id",
            id=UUID(action_id),
        )
        assert kept == [{"internal_note": _NOTE}]


async def test_t32_02_direct_rls_isolation_and_target_validation() -> None:
    async with _harness() as h:
        admin = await h.account("admin")
        owner, other_owner = await h.account("owner"), await h.account("owner")
        tenant, other = await h.account("tenant"), await h.account("tenant")
        prop = await h.listing(owner)
        hidden = await h.listing(owner, status="draft")
        visit_id = await h.visit(tenant, prop)
        report_id = UUID((await h.report_listing(tenant, prop)).json()["id"])

        select_one = "SELECT count(*) FROM public.reports WHERE id = :id"
        expected = ((tenant, 1), (other, 0), (owner, 0), (other_owner, 0), (admin, 1))
        for account, visible in expected:
            async with verified_transaction(h.factory, account.id, account.role) as session:
                assert await session.scalar(text(select_one), {"id": report_id}) == visible
        # Missing context fails closed, and so does the system context.
        async with system_transaction(h.factory) as session:
            assert await session.scalar(text(select_one), {"id": report_id}) == 0
            await session.execute(text("SELECT set_config('app.role', '', true)"))
            assert await session.scalar(text(select_one), {"id": report_id}) == 0

        # Reports can be inserted only for oneself and only against a permitted target.
        rejected: list[tuple[Account, dict[str, Any]]] = [
            (other, _report_params(tenant.id, "listing", prop.id)),  # someone else's name
            (admin, _report_params(admin.id, "listing", prop.id)),  # Admins never report
            (owner, _report_params(owner.id, "listing", prop.id)),  # own listing
            (other, _report_params(other.id, "listing", hidden.id)),  # not public
            (other, _report_params(other.id, "listing", uuid4())),  # does not exist
            (other, _report_params(other.id, "user", owner.id, visit=visit_id)),  # not a party
            (tenant, _report_params(tenant.id, "user", other.id, visit=visit_id)),  # wrong person
        ]
        for account, params in rejected:
            await _denied(h, account, _INSERT_REPORT, params)
        for params in (
            _report_params(other.id, "listing", prop.id, reason="harassment"),
            _report_params(other.id, "listing", prop.id, details="   too short   "),
            _report_params(other.id, "listing", prop.id, details="x" * 1001),
        ):
            await _denied(h, other, _INSERT_REPORT, params, "23514")
        async with verified_transaction(h.factory, tenant.id, "tenant") as session:
            await session.execute(
                text(_INSERT_REPORT), _report_params(tenant.id, "user", owner.id, visit=visit_id)
            )

        # Non-Admins cannot change a report, see moderation history, or write to it.
        async with verified_transaction(h.factory, tenant.id, "tenant") as session:
            changed: Any = await session.execute(
                text(
                    "UPDATE public.reports SET status = 'dismissed', review_version = 2 "
                    "WHERE id = :id"
                ),
                {"id": report_id},
            )
            assert changed.rowcount == 0
        insert_action = (
            "INSERT INTO public.moderation_actions (id, report_id, admin_id, action, target_type, "
            "target_id, internal_note) VALUES (:id, :report, :admin, 'dismiss', 'listing', "
            ":target, 'forged note')"
        )
        forged = {"id": uuid4(), "report": report_id, "target": prop.id}
        await _denied(h, tenant, insert_action, {**forged, "admin": tenant.id})
        await _denied(h, admin, insert_action, {**forged, "admin": tenant.id})
        await h.web(admin, "PATCH", f"/admin/reports/{report_id}", _decision("investigate"))
        for account in (tenant, owner):
            async with verified_transaction(h.factory, account.id, account.role) as session:
                count = await session.scalar(text("SELECT count(*) FROM moderation_actions"))
                assert count == 0

        # The status trigger rejects skipped versions, reopening and illegal steps.
        update = (
            "UPDATE public.reports SET status = :status, review_version = :version WHERE id = :id"
        )
        for status, version in (("resolved", 2), ("resolved", 4), ("pending", 3)):
            await _denied(h, admin, update, {"id": report_id, "status": status, "version": version})

        # The counterparty lookup answers participants only and restores the caller's context.
        lookup = text("SELECT public.dormiostay_visit_counterparty(:visit)")
        parties = ((tenant, owner.id), (owner, tenant.id), (other, None), (other_owner, None))
        for account, counterparty in (*parties, (admin, None)):
            async with verified_transaction(h.factory, account.id, account.role) as session:
                assert await session.scalar(lookup, {"visit": visit_id}) == counterparty
                context = await session.execute(
                    text("SELECT current_setting('app.role'), current_setting('app.user_id')")
                )
                assert tuple(context.one()) == (account.user.role, str(account.id))


async def test_t32_03_reporting_rules_and_reporter_privacy() -> None:
    async with _harness() as h:
        admin = await h.account("admin")
        owner = await h.account("owner")
        tenant = await h.account("tenant", verified=False)
        visitor, stranger = await h.account("tenant"), await h.account("owner", verified=False)
        prop = await h.listing(owner)
        visit_id = await h.visit(visitor, prop)
        second = await h.account("tenant")
        second_visit = await h.visit(second, prop)

        # D1: an unverified Tenant and Owner may report; an Admin may not; a guest is asked in.
        created = await h.web(tenant, "POST", "/reports", _listing_body(prop.id))
        assert created.status_code == 201, created.text
        assert created.headers["cache-control"] == "private, no-store"
        assert set(created.json()) == _OWN_KEYS
        assert created.json()["target_label"] == created.json()["property_name"] == prop.name
        assert (await h.report_listing(stranger, prop)).status_code == 201
        assert (await h.web(admin, "POST", "/reports", _listing_body(prop.id))).status_code == 403
        assert (await h.client.get("/api/v1/reports")).status_code == 401

        # D2: own listing, unknown target, hidden listing and other people's visits.
        own = await h.report_listing(owner, prop)
        assert (own.status_code, _code(own)) == (403, "SELF_REPORT_FORBIDDEN")
        hidden = await h.listing(owner, status="draft")
        for target in (uuid4(), hidden.id):
            missing = await h.native(visitor, "POST", "/reports", _listing_body(target))
            assert (missing.status_code, _code(missing)) == (404, "PROPERTY_NOT_FOUND")
        answers = [
            await h.native(stranger, "POST", "/reports", _user_body(target))
            for target in (uuid4(), visit_id)
        ]
        assert {(r.status_code, _code(r)) for r in answers} == {(404, "VISIT_NOT_FOUND")}
        for body in (
            _listing_body(prop.id, target_type="review"),
            _listing_body(prop.id, target_type="message"),
            _user_body(visit_id, target_user_id=str(owner.id)),
            _user_body(visit_id, reason="fake_or_scam"),
            _listing_body(prop.id, reason="harassment"),
            _listing_body(prop.id, details="          "),
        ):
            assert (await h.native(visitor, "POST", "/reports", body)).status_code == 422

        # Both participants can report each other; the server derives who that is.
        for account, other in ((visitor, owner), (owner, visitor)):
            response = await h.native(account, "POST", "/reports", _user_body(visit_id))
            assert response.status_code == 201, response.text
            assert response.json()["property_name"] is None
            assert other.user.email not in response.text and str(other.id) not in response.text
            stored = await h.rows(
                "SELECT target_id FROM public.reports WHERE id = :id",
                id=UUID(response.json()["id"]),
            )
            assert stored == [{"target_id": other.id}]

        # D4: one open report per target; a closed one can be followed by a new report.
        report_id = created.json()["id"]
        again = await h.web(tenant, "POST", "/reports", _listing_body(prop.id))
        assert (again.status_code, _code(again)) == (409, "REPORT_ALREADY_OPEN")
        closed = await h.web(admin, "PATCH", f"/admin/reports/{report_id}", _decision("dismiss"))
        assert closed.status_code == 200, closed.text
        assert (await h.web(tenant, "POST", "/reports", _listing_body(prop.id))).status_code == 201

        # D7: only own reports, without notes, Admin or details; generic copy once hidden.
        mine = await h.web(tenant, "GET", "/reports")
        assert mine.json()["total"] == 2
        assert [item["status"] for item in mine.json()["items"]] == ["pending", "dismissed"]
        async with system_transaction(h.factory) as session:
            await session.execute(
                text("UPDATE public.properties SET status = 'suspended' WHERE id = :id"),
                {"id": prop.id},
            )
        mine = await h.web(tenant, "GET", "/reports")
        for item in mine.json()["items"]:
            assert set(item) == _OWN_KEYS
            assert item["property_name"] is None
        for secret in (prop.name, prop.slug, _NOTE, _DETAILS, str(admin.id), str(owner.id)):
            assert secret not in mine.text

        # The visit counterparty is still derivable when the listing is hidden from the Tenant.
        response = await h.native(second, "POST", "/reports", _user_body(second_visit))
        assert response.status_code == 201, response.text


async def test_t32_04_concurrent_duplicates_create_one_open_report() -> None:
    async with _harness() as h:
        owner, tenant = await h.account("owner"), await h.account("tenant")
        prop = await h.listing(owner)
        # Every request passes the pre-check, so only the partial unique index decides.
        barrier = asyncio.Barrier(4)

        async def precheck(*_: Any, **__: Any) -> bool:
            await asyncio.wait_for(barrier.wait(), 10)
            return False

        with patch.object(report_repo, "has_open_report", precheck):
            responses = await _race(*(h.report_listing(tenant, prop) for _ in range(4)))
        assert sorted(r.status_code for r in responses) == [201, 409, 409, 409]
        assert {_code(r) for r in responses if r.status_code == 409} == {"REPORT_ALREADY_OPEN"}
        rows = await h.rows("SELECT status FROM public.reports WHERE reporter_id = :r", r=tenant.id)
        assert rows == [{"status": "pending"}]


async def test_t32_05_competing_admin_decisions_and_transitions() -> None:
    async with _harness() as h:
        first, second = await h.account("admin"), await h.account("admin")
        owner, tenant = await h.account("owner"), await h.account("tenant")
        prop = await h.listing(owner)
        report_id = (await h.report_listing(tenant, prop)).json()["id"]
        path = f"/admin/reports/{report_id}"

        # Hold both Admins at the lock, then let the row lock order them.
        barrier = asyncio.Barrier(2)
        real_lock = report_repo.lock_report

        async def lock(session: AsyncSession, target: UUID) -> Any:
            await asyncio.wait_for(barrier.wait(), 10)
            return await real_lock(session, target)

        with patch.object(report_repo, "lock_report", lock):
            responses = await _race(
                h.web(first, "PATCH", path, _decision("dismiss")),
                h.web(second, "PATCH", path, _decision("investigate")),
            )
        assert sorted(r.status_code for r in responses) == [200, 409]
        loser = next(r for r in responses if r.status_code == 409)
        assert _code(loser) == "STALE_REPORT_STATE"
        history = await h.rows(
            "SELECT action FROM public.moderation_actions WHERE report_id = :id",
            id=UUID(report_id),
        )
        audits = await h.rows(
            "SELECT action FROM public.audit_logs WHERE target_id = :id", id=UUID(report_id)
        )
        assert len(history) == len(audits) == 1

        # The whole lifecycle, its audit names and terminal states, on a second report.
        other = await h.account("tenant")
        report_id = (await h.report_listing(other, prop)).json()["id"]
        path = f"/admin/reports/{report_id}"
        for version, action in enumerate(("investigate", "require_action", "resolve"), start=1):
            done = await h.web(first, "PATCH", path, _decision(action, version))
            assert done.status_code == 200, done.text
            assert done.json()["review_version"] == version + 1
        for action in ("investigate", "dismiss"):
            late = await h.web(first, "PATCH", path, _decision(action, 4))
            assert (late.status_code, _code(late)) == (409, "INVALID_REPORT_TRANSITION")
        wrong = await h.report_listing(await h.account("tenant"), prop)
        mismatch = await h.web(
            first,
            "PATCH",
            f"/admin/reports/{wrong.json()['id']}",
            _decision("suspend_user", user_facing_reason=_REASON),
        )
        assert (mismatch.status_code, _code(mismatch)) == (422, "INVALID_REPORT_ACTION")
        audits = await h.rows(
            "SELECT action, host(ip) AS ip, reason, before::text || after::text AS state "
            "FROM public.audit_logs WHERE target_id = :id ORDER BY created_at",
            id=UUID(report_id),
        )
        assert [row["action"] for row in audits] == [
            "report.investigating",
            "report.action_required",
            "report.resolved",
        ]
        assert {row["ip"] for row in audits} == {"203.0.113.32"}
        assert all(_NOTE not in f"{row['reason']}{row['state']}" for row in audits)

        # Queue filters, and Admin-only access.
        queue = await h.web(first, "GET", "/admin/reports?status=resolved&target_type=listing")
        assert report_id in {item["id"] for item in queue.json()["items"]}
        assert {item["status"] for item in queue.json()["items"]} == {"resolved"}

        # Admins see the names from the profiles, and None for an account without one.
        async with system_transaction(h.factory) as session:
            session.add(UserProfile(user_id=owner.id, full_name="Dawa Owner"))
            session.add(UserProfile(user_id=other.id, full_name="Pema Reporter"))
        listed = await h.web(first, "GET", "/admin/reports?status=resolved&page_size=50")
        reporters = {item["id"]: item["reporter_name"] for item in listed.json()["items"]}
        assert reporters[report_id] == "Pema Reporter"
        unnamed = await h.web(first, "GET", f"/admin/reports/{wrong.json()['id']}")
        assert unnamed.json()["reporter_name"] is None
        detail = (await h.web(first, "GET", path)).json()
        assert detail["reporter_name"] == "Pema Reporter"
        assert detail["listing"]["owner_name"] == "Dawa Owner"
        assert "phone" not in str(detail)
        listings = (await h.web(first, "GET", "/admin/properties?page_size=50")).json()["items"]
        assert {i["owner_name"] for i in listings if i["owner_id"] == str(owner.id)} == {
            "Dawa Owner"
        }
        shown = await h.web(first, "GET", f"/admin/properties/{prop.id}")
        assert shown.json()["owner_name"] == "Dawa Owner"
        # A name that holds a phone number is not returned, as in the audit log.
        hidden = await h.account("owner")
        async with system_transaction(h.factory) as session:
            session.add(UserProfile(user_id=hidden.id, full_name="Call +91 98765 43210"))
        nameless = await h.listing(hidden)
        shown = await h.web(first, "GET", f"/admin/properties/{nameless.id}")
        assert shown.json()["owner_name"] is None

        for account in (tenant, owner):
            for method, target in (("GET", "/admin/reports"), ("GET", path)):
                assert (await h.web(account, method, target)).status_code == 403


async def test_t32_06_any_failed_step_rolls_back_the_whole_decision() -> None:
    async with _harness() as h:
        admin, owner = await h.account("admin"), await h.account("owner")
        tenant = await h.account("tenant")
        prop = await h.listing(owner)
        visit_id = await h.visit(tenant, prop)
        listing_report = (await h.report_listing(tenant, prop)).json()["id"]
        user_report = (await h.native(owner, "POST", "/reports", _user_body(visit_id))).json()["id"]
        hide = _decision("hide_listing", user_facing_reason=_REASON, expected_listing_version=1)
        suspend = _decision("suspend_user", user_facing_reason="Abusive messages")

        async def snapshot() -> list[Any]:
            ids = {"l": UUID(listing_report), "u": UUID(user_report)}
            return [
                await h.rows(
                    "SELECT status, review_version FROM public.reports "
                    "WHERE id IN (:l, :u) ORDER BY id",
                    **ids,
                ),
                await h.rows(
                    "SELECT count(*) FROM public.moderation_actions WHERE report_id IN (:l, :u)",
                    **ids,
                ),
                await h.rows(
                    "SELECT count(*) FROM public.audit_logs WHERE target_id IN (:l, :u, :p, :t)",
                    p=prop.id,
                    t=tenant.id,
                    **ids,
                ),
                await h.system_rows(
                    "SELECT p.status, p.review_version, u.status AS account, "
                    "(SELECT count(*) FROM public.user_sessions s "
                    " WHERE s.user_id = u.id AND s.revoked_at IS NULL) AS live, "
                    "(SELECT count(*) FROM public.notifications n "
                    " WHERE n.user_id IN (u.id, p.owner_id)) AS notices, "
                    "(SELECT count(*) FROM public.email_outbox e "
                    " WHERE e.recipient IN (u.email, :owner)) AS emails "
                    "FROM public.properties p, public.users u WHERE p.id = :p AND u.id = :t",
                    p=prop.id,
                    t=tenant.id,
                    owner=owner.user.email,
                ),
            ]

        before = await snapshot()
        steps: list[tuple[Any, str]] = [
            (report_repo, "insert_moderation_action"),
            (host_application_repo, "insert_audit_as_system"),
            (notification_service, "notify_report_outcome"),
        ]
        for report_id, body in ((listing_report, hide), (user_report, suspend)):
            for module, name in steps:
                failing = AsyncMock(side_effect=RuntimeError("step failed"))
                with patch.object(module, name, failing):
                    failed = await h.web(admin, "PATCH", f"/admin/reports/{report_id}", body)
                assert failed.status_code == 500
                failing.assert_awaited_once()
                assert await snapshot() == before, (body["action"], name)
        # Nothing was left behind that blocks the same decisions afterwards.
        for report_id, body in ((listing_report, hide), (user_report, suspend)):
            done = await h.web(admin, "PATCH", f"/admin/reports/{report_id}", body)
            assert done.status_code == 200, done.text
        assert await snapshot() != before


async def test_t32_07_sanctions_end_every_session_and_keep_notes_apart() -> None:
    async with _harness() as h:
        admin = await h.account("admin")
        owner, tenant = await h.account("owner"), await h.account("tenant")
        prop = await h.listing(owner)
        visit_id = await h.visit(tenant, prop)
        other_tenant = await h.account("tenant")
        other_visit = await h.visit(other_tenant, prop)

        # Tenant and Owner each report the other; a third user also reports the Owner.
        by_owner = (await h.native(owner, "POST", "/reports", _user_body(visit_id))).json()["id"]
        by_tenant = (await h.native(tenant, "POST", "/reports", _user_body(visit_id))).json()["id"]
        unrelated = (
            await h.native(other_tenant, "POST", "/reports", _user_body(other_visit))
        ).json()["id"]

        # The name of a reported user is shown, unless it holds contact details.
        async with system_transaction(h.factory) as session:
            session.add(UserProfile(user_id=tenant.id, full_name="Karma Tenant"))
            session.add(UserProfile(user_id=owner.id, full_name="Call +91 98765 43210"))
        listed = await h.web(admin, "GET", "/admin/reports?target_type=user&page_size=50")
        labels = {item["id"]: item["target_label"] for item in listed.json()["items"]}
        assert labels[by_owner] == "Karma Tenant"
        assert labels[by_tenant] == owner.user.email
        for report_id, name in ((by_owner, "Karma Tenant"), (by_tenant, None)):
            seen = (await h.web(admin, "GET", f"/admin/reports/{report_id}")).json()
            assert seen["user"]["full_name"] == name
            assert seen["target_label"] == labels[report_id]
            assert "98765" not in str(seen)

        cases: tuple[tuple[Account, str, str, Account], ...] = (
            (tenant, by_owner, "Abusive messages to a host", owner),
            (owner, by_tenant, "Repeated no-shows as a host", tenant),
        )
        for target, report_id, reason, reporter in cases:
            native = await h.second_session(target)
            role = target.user.role
            own_path = "/reports"
            assert (await h.web(target, "GET", own_path)).status_code == 200
            assert (await h.native(native, "GET", own_path)).status_code == 200

            done = await h.web(
                admin,
                "PATCH",
                f"/admin/reports/{report_id}",
                _decision("suspend_user", user_facing_reason=reason),
            )
            assert done.status_code == 200, done.text
            assert done.json()["status"] == "resolved"
            assert done.json()["user"]["account_status"] == "suspended"
            assert [
                (i["action"], i["internal_note"], i["user_facing_reason"])
                for i in done.json()["history"]
            ] == [("suspend_user", _NOTE, reason)]

            # Both transports are rejected on the next request, and no new login is possible.
            assert (await h.web(target, "GET", own_path)).status_code == 401
            assert (await h.native(native, "GET", own_path)).status_code == 401
            login = await h.native_login(target)
            assert login.status_code in (401, 403)
            assert "session_token" not in login.text
            live = await h.system_rows(
                "SELECT count(*) AS n FROM public.user_sessions "
                "WHERE user_id = :u AND revoked_at IS NULL",
                u=target.id,
            )
            assert live == [{"n": 0}]

            # The reported user gets the reason only: no note, report or reporter.
            sent = await h.system_rows(
                "SELECT n.type, n.link, n.title || n.body || e.subject || e.html_content "
                "|| e.text_content || e.metadata::text || e.tags::text AS content "
                "FROM public.notifications n JOIN public.email_outbox e "
                "ON e.id = n.email_outbox_id "
                "WHERE n.user_id = :u AND n.type = 'account_suspended'",
                u=target.id,
            )
            assert [(row["type"], row["link"]) for row in sent] == [("account_suspended", None)]
            content = sent[0]["content"]
            assert reason in content
            for secret in (_NOTE, report_id, reporter.user.email, str(reporter.id), "reported"):
                assert secret not in content
            audits = await h.rows(
                "SELECT action, reason, before::text || after::text AS state "
                "FROM public.audit_logs WHERE target_id IN (:u, :r) ORDER BY action",
                u=target.id,
                r=UUID(report_id),
            )
            assert [row["action"] for row in audits] == ["report.resolved", f"{role}.suspended"][
                :: 1 if role == "tenant" else -1
            ]
            assert all(_NOTE not in f"{row['reason']}{row['state']}" for row in audits)

            # The reporter is told in-app only, in words that give nothing away.
            outcome = await h.system_rows(
                "SELECT link, email_outbox_id, property_id, title || body AS content "
                "FROM public.notifications WHERE user_id = :u AND type = 'report_outcome'",
                u=reporter.id,
            )
            assert [row["link"] for row in outcome] == [f"/{reporter.user.role}/reports"]
            assert outcome[0]["email_outbox_id"] is None and outcome[0]["property_id"] is None
            for secret in (reason, _NOTE, "suspend", "hidden", target.user.email, str(admin.id)):
                assert secret not in outcome[0]["content"]

            # D6: reactivation allows a new login but revives no old session.
            restored = await h.web(
                admin,
                "PATCH",
                f"/admin/users/{target.id}/status",
                {
                    "action": "reactivate",
                    "internal_note": _NOTE,
                    "user_facing_reason": "Appeal accepted",
                },
            )
            assert restored.status_code == 200, restored.text
            assert restored.json()["account_status"] == "active"
            assert (await h.web(target, "GET", own_path)).status_code == 401
            login = await h.native_login(target)
            assert login.status_code == 200, login.text

        # D5: another open report on the same Owner is untouched.
        untouched = await h.web(admin, "GET", f"/admin/reports/{unrelated}")
        assert untouched.json()["status"] == "pending"
        assert [i["action"] for i in untouched.json()["history"]] == ["reactivate_user"]
        assert untouched.json()["other_open_reports"] == 0
        self_change = await h.web(
            admin,
            "PATCH",
            f"/admin/users/{admin.id}/status",
            {"action": "suspend", "internal_note": _NOTE, "user_facing_reason": "Own account"},
        )
        assert self_change.status_code == 403

        # Another Admin cannot be suspended either, and keeps the account and the session.
        peer = await h.account("admin")
        refused = await h.web(
            admin,
            "PATCH",
            f"/admin/users/{peer.id}/status",
            {"action": "suspend", "internal_note": _NOTE, "user_facing_reason": "Other Admin"},
        )
        assert (refused.status_code, _code(refused)) == (404, "USER_NOT_FOUND")
        assert (await h.web(peer, "GET", "/admin/reports")).status_code == 200
        assert await h.rows(
            "SELECT status, (SELECT count(*) FROM public.moderation_actions WHERE target_id = :u) "
            "+ (SELECT count(*) FROM public.audit_logs WHERE target_id = :u) AS records "
            "FROM public.users WHERE id = :u",
            u=peer.id,
        ) == [{"status": "active", "records": 0}]


async def test_t32_08_hidden_listing_restores_to_changes_requested() -> None:
    async with _harness() as h:
        admin, owner = await h.account("admin"), await h.account("owner")
        tenant, second = await h.account("tenant"), await h.account("tenant")
        prop = await h.listing(owner)
        report_id = (await h.report_listing(tenant, prop)).json()["id"]
        still_open = (await h.report_listing(second, prop)).json()["id"]
        hide = _decision("hide_listing", user_facing_reason=_REASON, expected_listing_version=2)
        path = f"/admin/reports/{report_id}"
        public = f"/api/v1/properties/{prop.slug}"

        stale = await h.web(admin, "PATCH", path, hide)
        assert (stale.status_code, _code(stale)) == (409, "STALE_PROPERTY_STATE")
        done = await h.web(admin, "PATCH", path, {**hide, "expected_listing_version": 1})
        assert done.status_code == 200, done.text
        assert (done.json()["status"], done.json()["listing"]["status"]) == (
            "resolved",
            "suspended",
        )
        assert done.json()["other_open_reports"] == 1
        assert (await h.client.get(public)).status_code == 404
        kept = await h.web(admin, "GET", f"/admin/reports/{still_open}")
        assert kept.json()["status"] == "pending"

        moderation = f"/admin/properties/{prop.id}/moderation"
        restore = {
            "action": "restore",
            "notes": "Replace the photos, then resubmit",
            "internal_note": _NOTE,
            "expected_review_version": 1,
        }
        stale = await h.web(admin, "PATCH", moderation, restore)
        assert (stale.status_code, _code(stale)) == (409, "STALE_PROPERTY_STATE")
        restored = await h.web(
            admin, "PATCH", moderation, {**restore, "expected_review_version": 2}
        )
        assert restored.status_code == 200, restored.text
        assert restored.json()["status"] == "changes_requested"
        assert restored.json()["suspension_reason"] is None
        assert (await h.client.get(public)).status_code == 404  # not published again
        twice = await h.web(admin, "PATCH", moderation, {**restore, "expected_review_version": 3})
        assert (twice.status_code, _code(twice)) == (409, "INVALID_PROPERTY_STATUS_TRANSITION")

        # Only a suspended listing can be restored.
        for listing_status in ("draft", "pending_review", "approved"):
            other = await h.listing(owner, status=listing_status)
            refused = await h.web(
                admin, "PATCH", f"/admin/properties/{other.id}/moderation", restore
            )
            assert (refused.status_code, _code(refused)) == (
                409,
                "INVALID_PROPERTY_STATUS_TRANSITION",
            ), listing_status
            assert await h.rows(
                "SELECT status, review_version, (SELECT count(*) FROM public.moderation_actions "
                "WHERE target_id = :p) + (SELECT count(*) FROM public.audit_logs "
                "WHERE target_id = :p) AS records FROM public.properties WHERE id = :p",
                p=other.id,
            ) == [{"status": listing_status, "review_version": 1, "records": 0}]

        audits = await h.rows(
            "SELECT action, host(ip) AS ip, reason FROM public.audit_logs "
            "WHERE target_id = :p ORDER BY created_at",
            p=prop.id,
        )
        assert [(row["action"], row["ip"]) for row in audits] == [
            ("property.suspend", "203.0.113.32"),
            ("property.restore", "203.0.113.32"),
        ]
        history = await h.rows(
            "SELECT report_id, action, internal_note FROM public.moderation_actions "
            "WHERE target_id = :p ORDER BY created_at",
            p=prop.id,
        )
        assert [(row["report_id"], row["action"]) for row in history] == [
            (UUID(report_id), "hide_listing"),
            (None, "restore_listing"),
        ]
        notices = await h.system_rows(
            "SELECT n.type, n.title || n.body || e.subject || e.html_content || e.text_content "
            "|| e.metadata::text AS content FROM public.notifications n "
            "JOIN public.email_outbox e ON e.id = n.email_outbox_id "
            "WHERE n.user_id = :u AND n.property_id = :p ORDER BY n.created_at",
            u=owner.id,
            p=prop.id,
        )
        assert [row["type"] for row in notices] == [
            "listing_suspended",
            "listing_changes_requested",
        ]
        for row in notices:
            for secret in (_NOTE, report_id, tenant.user.email, "reported"):
                assert secret not in row["content"]


async def test_t32_09_failed_sanction_email_keeps_the_decision_and_identity() -> None:
    async with _harness() as h:
        admin, owner = await h.account("admin"), await h.account("owner")
        tenant = await h.account("tenant")
        prop = await h.listing(owner)
        visit_id = await h.visit(tenant, prop)
        listing_report = (await h.report_listing(tenant, prop)).json()["id"]
        user_report = (await h.native(owner, "POST", "/reports", _user_body(visit_id))).json()["id"]

        identities: list[tuple[str, str]] = []
        real_notify: Callable[..., Awaitable[None]] = notification_service.notify_report_outcome

        async def notify(session: AsyncSession, **kwargs: Any) -> None:
            row = await session.execute(
                text("SELECT current_setting('app.role'), current_setting('app.user_id')")
            )
            identities.append(tuple(row.one()))
            await real_notify(session, **kwargs)

        failing = MagicMock(side_effect=RuntimeError("outbox unavailable"))
        with (
            patch.object(email_service, "queue_email", failing),
            patch.object(notification_service, "notify_report_outcome", notify),
        ):
            for report_id, body in (
                (
                    listing_report,
                    _decision(
                        "hide_listing", user_facing_reason=_REASON, expected_listing_version=1
                    ),
                ),
                (user_report, _decision("suspend_user", user_facing_reason="Abusive messages")),
            ):
                done = await h.web(admin, "PATCH", f"/admin/reports/{report_id}", body)
                assert done.status_code == 200, done.text
        assert failing.call_count == 2
        assert identities == [("admin", str(admin.id))] * 2

        state = await h.system_rows(
            "SELECT p.status AS listing, u.status AS account FROM public.properties p, "
            "public.users u WHERE p.id = :p AND u.id = :t",
            p=prop.id,
            t=tenant.id,
        )
        assert state == [{"listing": "suspended", "account": "suspended"}]
        notices = await h.system_rows(
            "SELECT type, email_outbox_id FROM public.notifications "
            "WHERE type IN ('listing_suspended', 'account_suspended') AND user_id IN (:o, :t) "
            "ORDER BY type",
            o=owner.id,
            t=tenant.id,
        )
        assert notices == [
            {"type": "account_suspended", "email_outbox_id": None},
            {"type": "listing_suspended", "email_outbox_id": None},
        ]


async def test_t32_10_refused_and_duplicate_reports_use_no_quota() -> None:
    """The harness has no Redis, so the fallback allowance of five reports applies."""
    async with _harness() as h:
        owner, tenant = await h.account("owner"), await h.account("tenant")
        hidden = await h.listing(owner)
        real_precheck = report_repo.has_open_report
        inserts = 0
        real_insert = report_repo.insert_report

        async def hide_then_precheck(session: AsyncSession, **kwargs: Any) -> bool:
            # The listing was visible to the check just before this one; hide it and commit.
            async with system_transaction(h.factory) as other:
                await other.execute(
                    text("UPDATE public.properties SET status = 'suspended' WHERE id = :id"),
                    {"id": hidden.id},
                )
            return await real_precheck(session, **kwargs)

        async def insert(session: AsyncSession, **kwargs: Any) -> Any:
            nonlocal inserts
            inserts += 1
            return await real_insert(session, **kwargs)

        with (
            patch.object(report_repo, "has_open_report", hide_then_precheck),
            patch.object(report_repo, "insert_report", insert),
        ):
            for attempt in range(1, 7):  # more often than the allowance
                async with system_transaction(h.factory) as session:
                    await session.execute(
                        text("UPDATE public.properties SET status = 'approved' WHERE id = :id"),
                        {"id": hidden.id},
                    )
                refused = await h.report_listing(tenant, hidden)
                assert (refused.status_code, _code(refused)) == (404, "PROPERTY_NOT_FOUND")
                assert inserts == attempt  # refused by the insert policy, not by the first check

        # Three simultaneous duplicates lose to the unique index; only the winner is counted.
        raced = await h.listing(owner)
        barrier = asyncio.Barrier(4)

        async def precheck(*_: Any, **__: Any) -> bool:
            await asyncio.wait_for(barrier.wait(), 10)
            return False

        with patch.object(report_repo, "has_open_report", precheck):
            responses = await _race(*(h.report_listing(tenant, raced) for _ in range(4)))
        assert sorted(r.status_code for r in responses) == [201, 409, 409, 409]
        winner = next(r for r in responses if r.status_code == 201)
        assert winner.headers["x-ratelimit-remaining"] == "4"

        # So four reports are left. The next one is limited and leaves no row behind.
        for expected in (201, 201, 201, 201, 429):
            response = await h.report_listing(tenant, await h.listing(owner))
            assert response.status_code == expected, response.text
        assert await h.rows(
            "SELECT count(*) AS n FROM public.reports WHERE reporter_id = :r", r=tenant.id
        ) == [{"n": 5}]


async def test_t32_11_audited_routes_persist_the_client_ip() -> None:
    """Every D8 route writes the caller's address to audit_logs.

    Only the document storage provider is stubbed; routes, services, triggers and SQL are real.
    """
    async with _harness() as h:
        admin, owner = await h.account("admin"), await h.account("owner")
        applicant = await h.account("owner")

        async def send(
            account: Account, method: str, path: str, json: Any = None, expected: int = 200
        ) -> dict[str, Any]:
            response = await h.web(account, method, path, json)
            assert response.status_code == expected, (path, response.text)
            return cast(dict[str, Any], response.json())

        name = uuid4().hex[:8]
        area = await send(
            admin, "POST", "/admin/locations", {"name": f"IP {name}", "type": "city"}, 201
        )
        created = {
            "locations": area,
            "institutions": await send(
                admin,
                "POST",
                "/admin/institutions",
                {"name": f"IP {name}", "location_id": area["id"]},
                201,
            ),
            "amenities": await send(admin, "POST", "/admin/amenities", {"name": f"IP {name}"}, 201),
            "property-categories": await send(
                admin, "POST", "/admin/property-categories", {"name": f"IP {name}"}, 201
            ),
        }
        for kind, item in created.items():
            await send(admin, "PATCH", f"/admin/{kind}/{item['id']}", {"name": f"IP2 {name}"})

        application = await send(
            applicant,
            "POST",
            "/owner/application",
            {
                "action": "draft",
                "legal_name": "T32 Applicant",
                "contact_phone": "+919800000033",
                "property_address": "MG Marg, Gangtok",
            },
        )
        key = f"host-applications/{applicant.id}/{uuid4()}.pdf"
        token = SimpleNamespace(
            storage_key=key,
            doc_type="property_proof",
            content_type="application/pdf",
            size_bytes=1024,
            expires_at=(datetime.now(UTC) + timedelta(minutes=5)).timestamp(),
        )
        with (
            patch.object(host_application_service, "verify_upload_token", return_value=token),
            patch.object(host_application_service, "verify_r2_object", AsyncMock()),
        ):
            document = await send(
                applicant,
                "POST",
                "/owner/documents",
                {"upload_token": "x" * 40, "storage_key": key, "doc_type": "property_proof"},
                201,
            )
        submitted = await h.system_rows(
            "UPDATE public.host_applications SET status = 'submitted', submitted_at = now() "
            "WHERE id = :id RETURNING updated_at",
            id=UUID(application["id"]),
        )
        signed = SimpleNamespace(url="https://storage.test/document", expires_in=60)
        with patch.object(host_application_service, "create_presigned_get", return_value=signed):
            await send(admin, "GET", f"/admin/documents/{document['id']}/link")
        await send(
            admin,
            "PATCH",
            f"/admin/hosts/{application['id']}",
            {
                "action": "approve",
                "review_notes": "Documents checked",
                "expected_updated_at": submitted[0]["updated_at"].isoformat(),
            },
        )
        await send(
            admin,
            "PATCH",
            f"/admin/hosts/owners/{applicant.id}/status",
            {"action": "suspend", "reason": "Repeated complaints"},
        )

        draft, live = await h.listing(owner, status="draft"), await h.listing(owner)
        async with verified_transaction(h.factory, owner.id, "owner") as session:
            session.add(
                PropertyLocation(
                    id=uuid4(),
                    property_id=draft.id,
                    location_id=UUID(area["id"]),
                    private_full_address="House 32, Tadong",
                    public_address_text="Tadong area, Gangtok",
                    latitude=27.3145,
                    longitude=88.6012,
                    public_latitude=27.31,
                    public_longitude=88.60,
                    show_exact_location=False,
                )
            )
        async with system_transaction(h.factory) as session:
            session.add(
                PropertyImage(
                    id=uuid4(),
                    property_id=draft.id,
                    cloudinary_public_id=f"t32/{draft.id}",
                    url="https://res.cloudinary.com/demo/image/upload/t32.jpg",
                    alt_text="Front of the house",
                    sort_order=0,
                    is_cover=True,
                    is_active=True,
                )
            )
        await send(owner, "POST", f"/owner/properties/{draft.id}/submit", {})
        rooms = await h.system_rows(
            "SELECT id, updated_at FROM public.room_configurations WHERE property_id = :p",
            p=live.id,
        )
        await send(
            owner,
            "PATCH",
            f"/owner/rooms/{rooms[0]['id']}/availability",
            {"available_beds": 2, "expected_updated_at": rooms[0]["updated_at"].isoformat()},
        )
        tenant = await h.account("tenant")
        report_id = (await h.report_listing(tenant, live)).json()["id"]
        await send(admin, "PATCH", f"/admin/reports/{report_id}", _decision("investigate"))
        await send(
            admin,
            "PATCH",
            f"/admin/users/{tenant.id}/status",
            {"action": "suspend", "internal_note": _NOTE, "user_facing_reason": "Abuse"},
        )
        await send(
            admin,
            "PATCH",
            f"/admin/properties/{live.id}/verification",
            {"action": "award", "reason": "Visited in person", "expected_review_version": 1},
        )
        version = await h.system_rows(
            "SELECT review_version FROM public.properties WHERE id = :p", p=live.id
        )
        await send(
            admin,
            "PATCH",
            f"/admin/properties/{live.id}/moderation",
            {
                "action": "suspend",
                "notes": _REASON,
                "expected_review_version": version[0]["review_version"],
            },
        )

        audits = await h.rows(
            "SELECT action, host(ip) AS ip FROM public.audit_logs "
            "WHERE actor_id IN (:admin, :owner, :applicant) ORDER BY action",
            admin=admin.id,
            owner=owner.id,
            applicant=applicant.id,
        )
        assert sorted(row["action"] for row in audits) == [
            "admin.verification_document.link_issued",
            "amenity.create",
            "amenity.update",
            "host_application.approve",
            "host_application.draft_saved",
            "institution.create",
            "institution.update",
            "location.create",
            "location.update",
            "owner.suspended",
            "property.submitted",
            "property.suspend",
            "property.verification_award",
            "property_category.create",
            "property_category.update",
            "report.investigating",
            "room.availability_updated",
            "tenant.suspended",
            "verification_document.confirmed",
        ]
        assert {row["ip"] for row in audits} == {"203.0.113.32"}
