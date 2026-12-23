"""Real restricted-role PostgreSQL integration tests for T-44 policy acceptances.

Signup runs through the HTTP route as `dormiostay_app` under forced RLS. The runtime role may read
nothing from `policy_acceptances`, so stored rows are read back through the table owner, in a
separate transaction. The owner also proves that the append-only trigger binds every role.
"""

from __future__ import annotations

import os
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from app.core.config import Settings, get_settings
from app.core.policies import PRIVACY_VERSION, TERMS_VERSION
from app.core.rate_limit import rate_limit_csrf, rate_limit_signup
from app.db.grant_allowlist import allowed_privileges, read_runtime_privileges
from app.db.migration_inventory import REVISION_CHAIN
from app.db.repositories import policy_repo
from app.db.session import Role, create_engine, verified_transaction, verify_runtime_role
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from tests.support import ACCEPTED_POLICIES

pytestmark = pytest.mark.anyio

_T44_TARGETS = {"dormiostay_t03_test_t44": 5433, "dormiostay_t03_test_ci": 5432}
_ORIGIN = "http://localhost:5173"
_TABLE = "public.policy_acceptances"
_INSERT = f"INSERT INTO {_TABLE} (user_id, document, version) VALUES (:u, :d, :v)"


def _url(variable: str) -> tuple[str, str]:
    raw, name = os.environ.get(variable, "").strip(), os.environ.get("TEST_DATABASE_NAME", "")
    if os.environ.get("T06_POSTGRES_TEST") != "1":
        pytest.skip("Requires T06_POSTGRES_TEST=1 and a disposable PostgreSQL database.")
    if not raw or not name:
        pytest.fail(f"T06_POSTGRES_TEST=1 requires {variable} and TEST_DATABASE_NAME.")
    if (validate_test_url(raw, name).port or 5432) != _T44_TARGETS.get(name):
        pytest.fail("Disallowed database target for T-44 PostgreSQL integration tests.")
    return raw, name


@dataclass
class _Harness:
    client: httpx.AsyncClient
    factory: async_sessionmaker[Any]
    owner: AsyncEngine

    async def signup(self, *, native: bool = False, **changes: Any) -> httpx.Response:
        payload: dict[str, Any] = {
            "email": f"t44_{uuid4().hex[:12]}@example.com",
            "password": "StrongPassword123!",
            "role": "tenant",
            "full_name": "Pema Sherpa",
            **ACCEPTED_POLICIES,
            **changes,
        }
        payload = {key: value for key, value in payload.items() if value is not ...}
        if native:
            return await self.client.post(
                "/api/v1/auth/signup", json=payload, headers={"X-Client-Type": "native"}
            )
        token = (await self.client.get("/api/v1/auth/csrf")).json()["token"]
        headers = {"Origin": _ORIGIN, "X-CSRF-Token": token}
        return await self.client.post("/api/v1/auth/signup", json=payload, headers=headers)

    async def read(self, sql: str, **params: Any) -> list[Any]:
        """Read as the table owner. app.role satisfies the Admin policy if RLS binds the owner."""
        async with self.owner.connect() as conn:
            await conn.execute(
                text(
                    "SELECT set_config('app.role', 'admin', true), "
                    "set_config('app.user_id', :id, true)"
                ),
                {"id": str(uuid4())},
            )
            return list((await conn.execute(text(sql), params)).all())

    async def totals(self) -> tuple[int, ...]:
        rows = await self.read(
            "SELECT (SELECT count(*) FROM public.users), "
            f"(SELECT count(*) FROM public.user_profiles), (SELECT count(*) FROM {_TABLE})"
        )
        return tuple(rows[0])

    async def user(self) -> UUID:
        response = await self.signup()
        assert response.status_code == 201, response.text
        return UUID(response.json()["id"])


@asynccontextmanager
async def _harness() -> AsyncIterator[_Harness]:
    db_url, db_name = _url("TEST_DATABASE_URL")
    owner_url, _ = _url("DATABASE_URL_DIRECT")
    settings = Settings.model_validate(
        {
            "app_env": "development",
            "database_url": db_url,
            "frontend_origin": _ORIGIN,
            "auth_endpoints_enabled": True,
            "csrf_secret_key": "t44-pg-test-csrf-secret-at-least-32-chars",
            "redis_url": "",
        }
    )
    engine, owner = create_engine(settings.database_url), create_async_engine(owner_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    app = create_app(settings)
    app.state.database_engine = engine
    app.dependency_overrides[get_settings] = lambda: settings
    # Many signups from one address; T-08 covers the limits themselves.
    for limit in (rate_limit_signup, rate_limit_csrf):
        app.dependency_overrides[limit] = lambda: None
    try:
        for target in (engine, owner):
            async with target.connect() as conn:
                await verify_test_connection(conn, db_name)
        async with factory() as session:
            await verify_runtime_role(session)
        # Failures inside the app become a 500 response, as in production.
        transport = httpx.ASGITransport(
            app=app, client=("203.0.113.44", 4000), raise_app_exceptions=False
        )
        async with httpx.AsyncClient(transport=transport, base_url="https://api.test") as client:
            yield _Harness(client, factory, owner)
    finally:
        await engine.dispose()
        await owner.dispose()


def _sqlstate(error: DBAPIError) -> str | None:
    return getattr(error.orig, "sqlstate", None)


async def _denied(
    h: _Harness, role: Role, sql: str, params: dict[str, Any] | None = None, code: str = "42501"
) -> str:
    with pytest.raises(DBAPIError) as caught:
        async with verified_transaction(
            h.factory, None if role == "system" else uuid4(), role
        ) as session:
            await session.execute(text(sql), params or {})
    assert _sqlstate(caught.value) == code, (role, sql, str(caught.value.orig))
    return str(caught.value.orig)


async def test_t44_01_schema_policies_and_exact_grants() -> None:
    async with _harness() as h:
        columns = await h.read(
            "SELECT column_name, is_nullable, column_default FROM information_schema.columns "
            "WHERE table_name = 'policy_acceptances' ORDER BY ordinal_position"
        )
        assert [tuple(row) for row in columns] == [
            ("id", "NO", "gen_random_uuid()"),
            ("user_id", "NO", None),
            ("document", "NO", None),
            ("version", "NO", None),
            ("accepted_at", "NO", "now()"),
        ]
        flags = await h.read(
            "SELECT relrowsecurity, relforcerowsecurity FROM pg_class "
            f"WHERE oid = '{_TABLE}'::regclass"
        )
        assert tuple(flags[0]) == (True, True)
        policies = await h.read(
            "SELECT cmd, coalesce(qual, with_check) FROM pg_policies "
            "WHERE tablename = 'policy_acceptances' ORDER BY cmd"
        )
        assert [row[0] for row in policies] == ["INSERT", "SELECT"]
        # The same rule that lets signup insert into `users` and `audit_logs`.
        mirrored = await h.read(
            "SELECT DISTINCT with_check FROM pg_policies "
            "WHERE tablename IN ('users', 'audit_logs', 'policy_acceptances') AND cmd = 'INSERT'"
        )
        assert len(mirrored) == 1 and "'system'" in mirrored[0][0]
        async with h.owner.connect() as conn:
            held = {t for t in await read_runtime_privileges(conn) if "policy_acceptances" in t}
        assert held == {
            f"column:policy_acceptances:INSERT:{name}"
            for name in ("user_id", "document", "version")
        }
        assert held == {
            t for t in allowed_privileges(REVISION_CHAIN[-1]) if "policy_acceptances" in t
        }


async def test_t44_02_web_and_native_signup_store_both_acceptances() -> None:
    async with _harness() as h:
        for native, role in ((False, "tenant"), (True, "owner")):
            before = datetime.now(UTC)
            response = await h.signup(native=native, role=role)
            assert response.status_code == 201, response.text
            assert not {"terms_version", "privacy_version", "accepted_at"} & set(response.json())
            rows = await h.read(
                f"SELECT p.document, p.version, p.accepted_at, u.created_at FROM {_TABLE} p "
                "JOIN public.users u ON u.id = p.user_id WHERE p.user_id = :u ORDER BY p.document",
                u=response.json()["id"],
            )
            assert [(row[0], row[1]) for row in rows] == [
                ("privacy", PRIVACY_VERSION),
                ("terms", TERMS_VERSION),
            ]
            # now() is the transaction start, so equal times prove one server-side transaction.
            assert {row[2] for row in rows} == {rows[0][3]}
            assert abs(rows[0][2] - before) < timedelta(minutes=1)


async def test_t44_03_missing_malformed_and_outdated_versions_write_nothing() -> None:
    async with _harness() as h:
        before = await h.totals()
        for field in ("terms_version", "privacy_version"):
            bad = (..., None, "", "   ", "latest", 20261223, True, [TERMS_VERSION])
            for value in (
                *bad,
                f" {TERMS_VERSION}",
                f"{TERMS_VERSION}\n",
                "2026-12-23-" + "x" * 40,
            ):
                for native in (False, True):
                    changes: dict[str, Any] = {field: value}
                    response = await h.signup(native=native, **changes)
                    assert response.status_code == 422, (field, value, response.text)
            for value in ("2025-01-01", "2026-12-23", "2099-01-01-draft"):
                outdated: dict[str, Any] = {field: value}
                response = await h.signup(**outdated)
                assert response.status_code == 409, (field, value, response.text)
                assert response.json()["error"]["code"] == "POLICY_VERSION_OUTDATED"
        # The client can neither send a time nor add a field.
        for extra in ("accepted_at", "terms_accepted_at", "terms_accepted"):
            unknown: dict[str, Any] = {extra: "2020-01-01T00:00:00Z"}
            response = await h.signup(**unknown)
            assert response.status_code == 422, extra
        assert await h.totals() == before


async def test_t44_04_a_failed_acceptance_write_rolls_back_the_whole_signup() -> None:
    async with _harness() as h:
        before = await h.totals()
        real = policy_repo.record_policy_acceptances
        reached: list[UUID] = []

        async def fails(session: Any, *, user_id: UUID, **versions: str) -> None:
            # Both real rows are inserted; then PostgreSQL itself rejects a duplicate.
            reached.append(user_id)
            await real(session, user_id=user_id, **versions)
            await real(session, user_id=user_id, **versions)

        email = f"t44_rollback_{uuid4().hex[:8]}@example.com"
        with patch.object(policy_repo, "record_policy_acceptances", fails):
            response = await h.signup(email=email)
        assert response.status_code == 500, response.text
        assert "policy_acceptances" not in response.text
        assert len(reached) == 1
        for sql in (
            "SELECT 1 FROM public.users WHERE id = :u",
            "SELECT 1 FROM public.user_profiles WHERE user_id = :u",
            f"SELECT 1 FROM {_TABLE} WHERE user_id = :u",
        ):
            assert await h.read(sql, u=reached[0]) == [], sql
        assert await h.totals() == before
        # Nothing is left behind: the same address can sign up.
        assert (await h.signup(email=email)).status_code == 201


async def test_t44_05_runtime_role_can_only_insert_the_three_columns() -> None:
    async with _harness() as h:
        user = await h.user()
        readers: tuple[Role, ...] = ("system", "admin", "tenant")
        for role in readers:
            for sql in (
                f"SELECT id FROM {_TABLE}",
                f"SELECT count(*) FROM {_TABLE}",
                f"UPDATE {_TABLE} SET version = 'x'",
                f"DELETE FROM {_TABLE}",
                f"TRUNCATE {_TABLE}",
            ):
                assert "permission denied" in await _denied(h, role, sql)
        values = {"u": user, "d": "terms", "v": "2099-01-01"}
        backdated = _INSERT.replace("version)", "version, accepted_at)").replace(
            ":v)", ":v, now())"
        )
        chosen_id = _INSERT.replace("(user_id", "(id, user_id").replace("(:u", "(:u, :u")
        returning = f"{_INSERT} RETURNING id"
        for sql in (backdated, chosen_id, returning):
            assert "permission denied" in await _denied(h, "system", sql, values)
        # The grant allows the statement, but forced RLS allows it only for signup's role.
        outsiders: tuple[Role, ...] = ("admin", "tenant", "owner")
        for role in outsiders:
            assert "row-level security" in await _denied(h, role, _INSERT, values)
        rows = await h.read(f"SELECT count(*) FROM {_TABLE} WHERE user_id = :u", u=user)
        assert rows[0][0] == 2


async def test_t44_06_rows_are_append_only_even_for_the_table_owner() -> None:
    async with _harness() as h:
        user = await h.user()
        for sql in (
            f"UPDATE {_TABLE} SET version = 'x'",
            f"DELETE FROM {_TABLE}",
            f"TRUNCATE {_TABLE}",
        ):
            async with h.owner.connect() as conn:
                with pytest.raises(DBAPIError) as caught:
                    await conn.execute(text(sql))
                await conn.rollback()
            assert _sqlstate(caught.value) == "42501"
            assert "policy_acceptances is append-only" in str(caught.value.orig)
        rows = await h.read(f"SELECT count(*) FROM {_TABLE} WHERE user_id = :u", u=user)
        assert rows[0][0] == 2


async def test_t44_07_constraints_reject_duplicates_and_bad_values() -> None:
    async with _harness() as h:
        user = await h.user()
        cases = (
            ("23505", {"u": user, "d": "terms", "v": TERMS_VERSION}),
            ("23514", {"u": user, "d": "cookies", "v": "2099-01-01"}),
            ("23514", {"u": user, "d": "terms", "v": "  "}),
            ("23502", {"u": user, "d": "terms", "v": None}),
            ("23503", {"u": uuid4(), "d": "terms", "v": "2099-01-01"}),
        )
        for code, values in cases:
            await _denied(h, "system", _INSERT, values, code)
        # A later version is a new row beside the first one.
        async with verified_transaction(h.factory, None, "system") as session:
            await session.execute(text(_INSERT), {"u": user, "d": "terms", "v": "2099-01-01"})
        rows = await h.read(
            f"SELECT version FROM {_TABLE} WHERE user_id = :u AND document = 'terms' "
            "ORDER BY version",
            u=user,
        )
        assert [row[0] for row in rows] == sorted([TERMS_VERSION, "2099-01-01"])


async def test_t44_08_newest_audit_entries_use_the_new_index() -> None:
    async with _harness() as h:
        definition = await h.read(
            "SELECT indexdef FROM pg_indexes WHERE indexname = 'ix_audit_logs_created_at_id'"
        )
        assert re.search(r"audit_logs USING btree \(created_at DESC, id DESC\)$", definition[0][0])
        async with verified_transaction(h.factory, uuid4(), "admin") as session:
            # Few rows would make a sequential scan cheaper; this proves that the index can serve
            # the order under RLS. The T-33 benchmark covers a large table.
            await session.execute(text("SET LOCAL enable_seqscan = off"))
            plan = await session.scalars(
                text(
                    "EXPLAIN SELECT id FROM public.audit_logs "
                    "ORDER BY created_at DESC, id DESC LIMIT 10"
                )
            )
            lines = "\n".join(plan)
        assert "ix_audit_logs_created_at_id" in lines and "Sort" not in lines
