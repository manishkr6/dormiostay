"""Offline unit and ASGI tests for T-28 saved properties (contract, rules, caching, gates)."""

from __future__ import annotations

import ast
import importlib
import logging
import os
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

import httpx
import pytest
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import DBAPIError

from app.api.v1 import saved as saved_routes
from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.repositories import property_repo, saved_property_repo
from app.db.session import get_session_factory
from app.main import create_app
from app.schemas.saved_property import (
    SAVED_PROPERTY_LIMIT,
    SavedPropertyEntry,
    SavedPropertyListResponse,
)
from app.services import property_service, saved_property_service

pytestmark = pytest.mark.anyio

_API_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _API_ROOT.parents[1]
_NO_STORE = "private, no-store"


def _settings(*, auth_enabled: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t28-unit-test-csrf-secret-key-32bytes!!",
        rate_limit_enabled=False,
    )


def _tenant() -> Any:
    return SimpleNamespace(id=uuid4(), role="tenant", status="active", email_verified_at=None)


@asynccontextmanager
async def _fake_tx(*_: Any, **__: Any) -> AsyncIterator[AsyncMock]:
    yield AsyncMock()


def _app(tenant: Any | None, *, auth_enabled: bool = True, skip_csrf: bool = True) -> Any:
    from app.core.csrf import verify_csrf

    cfg = _settings(auth_enabled=auth_enabled)
    app = create_app(cfg)
    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_session_factory] = lambda: object()
    if tenant is not None:
        app.dependency_overrides[saved_routes.require_tenant] = lambda: tenant
    if skip_csrf:

        async def _no_csrf() -> None:
            return None

        app.dependency_overrides[verify_csrf] = _no_csrf
    return app


def _args(mock: AsyncMock) -> tuple[Any, ...]:
    """Positional arguments after the session of the mock's last await."""
    assert mock.await_args is not None
    return tuple(mock.await_args.args[1:])


def _client(app: Any) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost")


# --------------------------------------------------------------------------- routes and caching


async def test_routes_exist_only_behind_the_auth_gate() -> None:
    async with _client(_app(None, auth_enabled=False)) as client:
        spec = (await client.get("/openapi.json")).json()
        assert not any(p.startswith("/api/v1/saved") for p in spec["paths"])
        for method in ("GET", "POST", "DELETE"):
            target = "/api/v1/saved" if method == "GET" else f"/api/v1/saved/{uuid4()}"
            res = await client.request(method, target)
            assert res.status_code == 404
            assert res.headers["cache-control"] == _NO_STORE
    async with _client(_app(None)) as client:
        paths = (await client.get("/openapi.json")).json()["paths"]
        assert set(paths["/api/v1/saved"]) == {"get"}
        assert set(paths["/api/v1/saved/{property_id}"]) == {"post", "delete"}


async def test_every_saved_response_is_private_no_store_including_errors() -> None:
    async with _client(_app(None, skip_csrf=False)) as client:
        res = await client.get("/api/v1/saved")
        assert res.status_code == 401
        assert res.headers["cache-control"] == _NO_STORE
        assert res.headers["x-request-id"]
        res = await client.get("/api/v1/saved/")
        assert res.headers["cache-control"] == _NO_STORE
        # Web write without a CSRF token: rejected before authentication, still private.
        client.cookies.set("dormiostay_session", "t28-cookie")
        res = await client.post(
            f"/api/v1/saved/{uuid4()}", headers={"Origin": "http://localhost:5173"}
        )
        assert res.status_code == 403
        assert res.headers["cache-control"] == _NO_STORE
        # Mixed credentials are refused by the router guard.
        res = await client.get("/api/v1/saved", headers={"Authorization": "Bearer x"})
        assert res.json()["error"]["code"] == "AMBIGUOUS_CREDENTIALS"
        assert res.headers["cache-control"] == _NO_STORE
        client.cookies.clear()
        # The override is exact: other paths keep their own caching.
        res = await client.get("/api/v1/savedx")
        assert res.status_code == 404
        assert res.headers.get("cache-control") != _NO_STORE


async def test_save_remove_and_list_contract() -> None:
    tenant = _tenant()
    pid = uuid4()
    listing = SavedPropertyListResponse(
        items=[
            SavedPropertyEntry(
                property_id=pid, saved_at=datetime(2026, 12, 1, tzinfo=UTC), available=False
            )
        ],
        total=1,
    )
    with (
        patch.object(saved_routes, "verified_transaction", _fake_tx),
        patch.object(saved_routes, "verified_read_snapshot", _fake_tx),
        patch.object(saved_property_service, "save_property", AsyncMock()) as save,
        patch.object(saved_property_service, "remove_saved_property", AsyncMock()) as remove,
        patch.object(
            saved_property_service, "list_saved_properties", AsyncMock(return_value=listing)
        ),
    ):
        async with _client(_app(tenant)) as client:
            res = await client.post(f"/api/v1/saved/{pid}")
            assert res.status_code == 204 and res.content == b""
            assert res.headers["cache-control"] == _NO_STORE
            assert _args(save) == (tenant, pid)
            res = await client.delete(f"/api/v1/saved/{pid}")
            assert res.status_code == 204 and res.headers["cache-control"] == _NO_STORE
            assert _args(remove) == (tenant, pid)
            res = await client.get("/api/v1/saved")
            assert res.status_code == 200 and res.headers["cache-control"] == _NO_STORE
            assert res.json() == {
                "items": [
                    {
                        "property_id": str(pid),
                        "saved_at": "2026-12-01T00:00:00Z",
                        "available": False,
                        "property": None,
                    }
                ],
                "total": 1,
                "limit": SAVED_PROPERTY_LIMIT,
            }
            # Malformed ids get the uniform not-found body without touching the service.
            save.reset_mock()
            remove.reset_mock()
            for method in ("POST", "DELETE"):
                res = await client.request(method, "/api/v1/saved/not-a-uuid")
                assert res.status_code == 404
                assert res.json()["error"]["code"] == "PROPERTY_NOT_FOUND"
                assert res.json()["error"]["message"] == "Property not found."
                assert res.headers["cache-control"] == _NO_STORE
            assert save.await_count == 0 and remove.await_count == 0


async def test_limit_and_not_found_errors_reach_the_client() -> None:
    tenant = _tenant()
    with (
        patch.object(saved_routes, "verified_transaction", _fake_tx),
        patch.object(
            saved_property_service,
            "save_property",
            AsyncMock(side_effect=saved_property_service.saved_limit_reached()),
        ),
    ):
        async with _client(_app(tenant)) as client:
            res = await client.post(f"/api/v1/saved/{uuid4()}")
            assert res.status_code == 409
            body = res.json()["error"]
            assert body["code"] == "SAVED_LIMIT_REACHED"
            assert body["message"] == (
                "You can save up to 200 properties. Remove a saved property to save another."
            )
            assert res.headers["cache-control"] == _NO_STORE


def test_tenant_dependency_rejects_other_roles() -> None:
    import asyncio

    for role in ("owner", "admin"):
        user = SimpleNamespace(role=role, status="active")
        with pytest.raises(AppError) as exc:
            asyncio.run(saved_routes.require_tenant(user=user))
        assert exc.value.code == "FORBIDDEN_ROLE"


# --------------------------------------------------------------------------- service rules


def _repo_mocks(**overrides: Any) -> dict[str, AsyncMock]:
    mocks = {
        "is_publicly_visible": AsyncMock(return_value=True),
        "acquire_tenant_saved_lock": AsyncMock(),
        "is_saved": AsyncMock(return_value=False),
        "count_saved": AsyncMock(return_value=0),
        "insert_saved": AsyncMock(return_value=True),
    }
    for key, value in overrides.items():
        mocks[key] = value
    return mocks


@asynccontextmanager
async def _patched_repo(mocks: dict[str, AsyncMock]) -> AsyncIterator[None]:
    with patch.multiple(saved_property_repo, **mocks):
        yield


async def test_save_checks_visibility_before_existing_bookmark_and_lock() -> None:
    mocks = _repo_mocks(is_publicly_visible=AsyncMock(return_value=False))
    async with _patched_repo(mocks):
        with pytest.raises(AppError) as exc:
            await saved_property_service.save_property(AsyncMock(), _tenant(), uuid4())
    assert (exc.value.status_code, exc.value.code) == (404, "PROPERTY_NOT_FOUND")
    assert exc.value.headers == {"Cache-Control": _NO_STORE}
    for name in ("acquire_tenant_saved_lock", "is_saved", "count_saved", "insert_saved"):
        assert mocks[name].await_count == 0, name


async def test_existing_save_is_idempotent_even_at_the_limit() -> None:
    mocks = _repo_mocks(
        is_saved=AsyncMock(return_value=True),
        count_saved=AsyncMock(return_value=SAVED_PROPERTY_LIMIT),
    )
    async with _patched_repo(mocks):
        await saved_property_service.save_property(AsyncMock(), _tenant(), uuid4())
    assert mocks["acquire_tenant_saved_lock"].await_count == 1
    assert mocks["count_saved"].await_count == 0
    assert mocks["insert_saved"].await_count == 0


@pytest.mark.parametrize("count", [SAVED_PROPERTY_LIMIT, SAVED_PROPERTY_LIMIT + 3])
async def test_new_save_at_or_over_the_limit_is_refused(count: int) -> None:
    mocks = _repo_mocks(count_saved=AsyncMock(return_value=count))
    async with _patched_repo(mocks):
        with pytest.raises(AppError) as exc:
            await saved_property_service.save_property(AsyncMock(), _tenant(), uuid4())
    assert (exc.value.status_code, exc.value.code) == (409, "SAVED_LIMIT_REACHED")
    assert mocks["insert_saved"].await_count == 0


async def test_new_save_below_the_limit_locks_then_inserts() -> None:
    order: list[str] = []
    mocks = _repo_mocks(count_saved=AsyncMock(return_value=SAVED_PROPERTY_LIMIT - 1))

    def recorder(name: str, value: Any) -> Any:
        def _record(*_: Any, **__: Any) -> Any:
            order.append(name)
            return value

        return _record

    for name in ("is_publicly_visible", "acquire_tenant_saved_lock", "is_saved", "count_saved"):
        mocks[name].side_effect = recorder(name, mocks[name].return_value)
    mocks["insert_saved"].side_effect = recorder("insert_saved", True)
    tenant, pid = _tenant(), uuid4()
    async with _patched_repo(mocks):
        await saved_property_service.save_property(AsyncMock(), tenant, pid)
    assert order == [
        "is_publicly_visible",
        "acquire_tenant_saved_lock",
        "is_saved",
        "count_saved",
        "insert_saved",
    ]
    assert _args(mocks["insert_saved"]) == (tenant.id, pid)


def _db_error(sqlstate: str) -> DBAPIError:
    orig = Exception("db")
    orig.sqlstate = sqlstate  # type: ignore[attr-defined]
    return DBAPIError("INSERT", {}, orig)


async def test_rls_rejection_at_insert_is_the_uniform_not_found() -> None:
    mocks = _repo_mocks(insert_saved=AsyncMock(side_effect=_db_error("42501")))
    async with _patched_repo(mocks):
        with pytest.raises(AppError) as exc:
            await saved_property_service.save_property(AsyncMock(), _tenant(), uuid4())
    assert exc.value.code == "PROPERTY_NOT_FOUND"
    mocks = _repo_mocks(insert_saved=AsyncMock(side_effect=_db_error("40001")))
    async with _patched_repo(mocks):
        with pytest.raises(DBAPIError):
            await saved_property_service.save_property(AsyncMock(), _tenant(), uuid4())


async def test_list_keeps_order_and_strips_unavailable_entries(
    caplog: pytest.LogCaptureFixture,
) -> None:
    from app.schemas.property import PublicPropertySearchItem

    ids = [uuid4() for _ in range(4)]
    stamps = [datetime(2026, 12, 10 - i, tzinfo=UTC) for i in range(4)]
    card = PublicPropertySearchItem.model_construct(id=ids[0], name="Card", slug="card")
    visible = {ids[0], ids[2]}  # ids[2] is visible but (unexpectedly) has no card
    project = AsyncMock(return_value={ids[0]: card})
    with (
        patch.object(
            saved_property_repo,
            "list_saved",
            AsyncMock(return_value=list(zip(ids, stamps, strict=True))),
        ),
        patch.object(
            saved_property_repo,
            "list_publicly_visible_ids",
            AsyncMock(return_value=visible),
        ),
        patch.object(property_service, "project_public_cards_by_id", project),
        caplog.at_level(logging.WARNING),
    ):
        result = await saved_property_service.list_saved_properties(AsyncMock(), _tenant())
    assert [i.property_id for i in result.items] == ids
    assert [i.saved_at for i in result.items] == stamps
    assert [i.available for i in result.items] == [True, False, False, False]
    assert result.items[0].property is card
    assert all(i.property is None for i in result.items[1:])
    assert result.total == 4 and result.limit == SAVED_PROPERTY_LIMIT
    # Only visible ids are projected; the anomaly is logged without identifiers.
    assert _args(project)[0] == [ids[0], ids[2]]
    assert "saved_property_projection_missing" in caplog.text
    assert str(ids[2]) not in caplog.text


def test_unavailable_entry_serializes_without_any_listing_detail() -> None:
    entry = SavedPropertyEntry(
        property_id=uuid4(), saved_at=datetime(2026, 12, 1, tzinfo=UTC), available=False
    )
    assert set(entry.model_dump()) == {"property_id", "saved_at", "available", "property"}
    assert entry.property is None


# --------------------------------------------------------------------------- repository SQL


async def _first_search_sql(**kwargs: Any) -> str:
    session = AsyncMock()
    session.execute.return_value = SimpleNamespace(all=lambda: [])
    await property_repo.search_public_properties(
        session,
        target_location_ids=None,
        location_scores=None,
        institution_coords=None,
        min_rent=None,
        max_rent=None,
        sharing_type=None,
        gender_policy=None,
        amenity_ids=None,
        available_only=False,
        verified_only=False,
        sort="recent",
        page=1,
        page_size=12,
        **kwargs,
    )
    stmt: Any = session.execute.await_args_list[0].args[0]
    pg_dialect = postgresql.dialect()  # type: ignore[no-untyped-call]
    return str(stmt.compile(dialect=pg_dialect)).replace("\n", " ")


async def test_search_projection_extension_leaves_public_search_unchanged() -> None:
    public_sql = await _first_search_sql()
    assert "JOIN property_categories ON" in public_sql
    assert "LEFT OUTER JOIN property_categories" not in public_sql
    assert "properties.id = any(" not in public_sql
    assert "coalesce(property_categories.name" not in public_sql

    saved_sql = await _first_search_sql(property_ids=[uuid4(), uuid4()])
    assert "LEFT OUTER JOIN property_categories ON" in saved_sql
    assert "properties.id = any(" in saved_sql
    assert "coalesce(property_categories.name" in saved_sql
    # The public visibility rule is identical in both modes.
    for sql in (public_sql, saved_sql):
        assert "properties.status = " in sql and "dormiostay_is_eligible_owner" in sql


def test_saved_repository_scopes_every_statement_to_the_tenant() -> None:
    source = (_API_ROOT / "app/db/repositories/saved_property_repo.py").read_text()
    assert "saved_properties:{user_id}" in source
    assert "ON CONFLICT (user_id, property_id) DO NOTHING" in source
    assert "saved_at" not in source.split("_INSERT_SAVED_SQL", 1)[1].split('"""', 2)[1]
    assert "public_visibility_clause()" in source


# --------------------------------------------------------------------------- migration and CI


def test_single_alembic_head_and_destructive_downgrade_documented() -> None:
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    script = ScriptDirectory.from_config(Config(str(_API_ROOT / "alembic.ini")))
    heads = script.get_heads()
    assert len(heads) == 1
    assert any(
        r.revision == "0010_saved_properties" for r in script.walk_revisions("base", heads[0])
    )
    rev = script.get_revision("0010_saved_properties")
    assert rev is not None and rev.down_revision == "0009_public_listing_owner_set"
    source = (_API_ROOT / "alembic/versions/0010_saved_properties.py").read_text()
    for needle in (
        "FORCE ROW LEVEL SECURITY",
        "saved_properties_select",
        "saved_properties_insert",
        "saved_properties_delete",
        "REVOKE ALL ON TABLE public.saved_properties FROM PUBLIC",
        "DROP TABLE IF EXISTS public.saved_properties",
        "permanently deletes",
    ):
        assert needle in source, needle
    assert "FOR UPDATE" not in source and "GRANT " not in source.split('"""', 2)[2]


def test_ci_applies_0010_after_the_t27_gate_and_enforces_t28() -> None:
    ci = (_REPO_ROOT / ".github/workflows/ci.yml").read_text()
    markers = [
        "alembic upgrade 0009_public_listing_owner_set",
        "--suite t27 /tmp/t27-pg-junit.xml",
        "alembic upgrade 0010_saved_properties",
        "GRANT SELECT, DELETE ON TABLE public.saved_properties TO dormiostay_app",
        "GRANT INSERT (user_id, property_id) ON TABLE public.saved_properties TO dormiostay_app",
        "tests/integration/test_t28_saved_properties_postgres.py",
        "--suite t28 /tmp/t28-pg-junit.xml",
        "test_t08_rate_limit_redis.py",
    ]
    positions = [ci.index(m) for m in markers]
    assert positions == sorted(positions)
    assert ci.count("alembic upgrade 0010_saved_properties") == 1
    assert "UPDATE ON TABLE public.saved_properties" not in ci


def test_t28_junit_enforcement_checker(tmp_path: Path) -> None:
    checker = importlib.import_module("scripts.check_t06_pg_junit")
    module = checker.EXPECTED_T28_POSTGRES_MODULE
    names = checker.EXPECTED_T28_POSTGRES_TESTS
    env = dict(os.environ)
    env.pop("PYTHONPATH", None)
    env.update(
        T06_POSTGRES_TEST="1",
        TEST_DATABASE_NAME="dormiostay_t03_test_ci",
        TEST_DATABASE_URL="postgresql://dormiostay_app@localhost/dormiostay_t03_test_ci",
    )
    cases = [f'<testcase classname="{module}" name="{n}"/>' for n in names]

    def suite(records: list[str]) -> str:
        attrs = f'tests="{len(records)}" skipped="0" failures="0" errors="0"'
        return f"<testsuite {attrs}>{''.join(records)}</testsuite>"

    valid = suite(cases)
    xml = tmp_path / "t28.xml"

    def check(data: str, config: dict[str, str], expected: int) -> str:
        xml.write_text(data)
        result = subprocess.run(
            [sys.executable, "scripts/check_t06_pg_junit.py", "--suite", "t28", str(xml)],
            cwd=_API_ROOT,
            env=config,
            capture_output=True,
            text=True,
            timeout=10,
        )
        assert result.returncode == expected, result.stderr
        return result.stdout

    total = len(names)
    assert total == 9
    assert f"T28_PG_CI_ENFORCEMENT_PASSED: total={total}, mandatory={total}" in check(valid, env, 0)
    for key, value in (
        ("T06_POSTGRES_TEST", ""),
        ("TEST_DATABASE_URL", ""),
        ("TEST_DATABASE_NAME", ""),
        ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("dormiostay_app", "owner")),
        ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("localhost", "remote.invalid")),
    ):
        check(valid, {**env, key: value}, 1)
    for invalid in (
        suite(cases[:-1]),
        suite(cases + [cases[0]]),
        valid.replace(module, "wrong.Class", 1),
        *(
            valid.replace("/>", f"><{tag}/></testcase>", 1)
            for tag in ("skipped", "error", "failure")
        ),
        "<bad",
        valid.replace(f'tests="{total}"', 'tests="0"'),
        f"<testsuites>{valid}<testsuite/></testsuites>",
    ):
        check(invalid, env, 1)

    integ = _API_ROOT / "tests/integration/test_t28_saved_properties_postgres.py"
    tree = ast.parse(integ.read_text())
    discovered = tuple(
        f"{n.name}[asyncio]"
        for n in tree.body
        if isinstance(n, ast.AsyncFunctionDef) and n.name.startswith("test_t28_")
    )
    assert discovered == names
    assert len(set(discovered)) == len(discovered)


def test_uuid_parsing_is_uniform() -> None:
    assert saved_routes._parse_property_id("6f1c9a1e-2b9a-4a76-9a35-6d6a0c6b6f1a") == UUID(
        "6f1c9a1e-2b9a-4a76-9a35-6d6a0c6b6f1a"
    )
    for bad in ("", "x", "1234", "6f1c9a1e-2b9a-4a76-9a35-6d6a0c6b6f1"):
        with pytest.raises(AppError) as exc:
            saved_routes._parse_property_id(bad)
        assert exc.value.code == "PROPERTY_NOT_FOUND"
