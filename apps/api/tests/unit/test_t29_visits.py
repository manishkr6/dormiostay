"""Unit tests for T-29 visit request schemas, state machine, and AUTH-02 gate."""

from __future__ import annotations

import ast
import asyncio
import importlib
import os
import subprocess
import sys
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.db.repositories import visit_repo
from app.main import create_app
from app.schemas.visit import VisitAction, VisitCreateRequest, VisitPatchRequest, VisitStatus
from app.services import visit_service

NOW = datetime(2026, 12, 18, 12, 0, tzinfo=UTC)
IST = timezone(timedelta(hours=5, minutes=30))

ALL_STATUSES: tuple[VisitStatus, ...] = (
    "pending",
    "accepted",
    "rejected",
    "reschedule_requested",
    "confirmed",
    "completed",
    "cancelled",
    "no_show",
)

ALL_ACTIONS: tuple[VisitAction, ...] = (
    "cancel",
    "accept",
    "reject",
    "propose-new-time",
    "confirm-new-time",
    "tenant-confirm-completed",
    "mark-no-show",
)

LEGAL_MATRIX: dict[tuple[str, VisitAction, VisitStatus], VisitStatus] = {
    ("tenant", "cancel", "pending"): "cancelled",
    ("tenant", "cancel", "reschedule_requested"): "cancelled",
    ("tenant", "cancel", "accepted"): "cancelled",
    ("tenant", "cancel", "confirmed"): "cancelled",
    ("tenant", "confirm-new-time", "reschedule_requested"): "confirmed",
    ("tenant", "tenant-confirm-completed", "accepted"): "completed",
    ("tenant", "tenant-confirm-completed", "confirmed"): "completed",
    ("owner", "accept", "pending"): "accepted",
    ("owner", "reject", "pending"): "rejected",
    ("owner", "propose-new-time", "pending"): "reschedule_requested",
    ("owner", "cancel", "accepted"): "cancelled",
    ("owner", "cancel", "confirmed"): "cancelled",
    ("owner", "mark-no-show", "accepted"): "no_show",
    ("owner", "mark-no-show", "confirmed"): "no_show",
}


def _make_visit(status_value: VisitStatus, *, due_in_past: bool = False) -> SimpleNamespace:
    dt = NOW - timedelta(hours=1) if due_in_past else NOW + timedelta(days=2)
    return SimpleNamespace(
        id=uuid4(),
        property_id=uuid4(),
        room_configuration_id=None,
        tenant_id=uuid4(),
        requested_datetime=dt,
        proposed_datetime=dt if status_value in {"reschedule_requested", "confirmed"} else None,
        message="Looking forward to visiting.",
        status=status_value,
        owner_response_note=None,
        tenant_confirmed_completed_at=None,
        created_at=NOW - timedelta(days=1),
        updated_at=NOW - timedelta(days=1),
    )


def _make_detail(visit: SimpleNamespace) -> dict[UUID, dict[str, object]]:
    return {
        visit.id: {
            "property_name": "Himalayan Nest PG",
            "property_slug": "himalayan-nest-pg",
            "room_sharing_type": None,
            "owner_phone": "+919876543210"
            if visit.status in {"accepted", "confirmed", "completed"}
            else None,
            "tenant_name": None,
            "events": [],
        }
    }


def test_create_schema_normalizes_ist_to_utc_and_rejects_naive() -> None:
    ist_dt = datetime(2026, 12, 20, 18, 0, tzinfo=IST)
    req = VisitCreateRequest(
        property_id=uuid4(),
        requested_datetime=ist_dt,
        message="  Hello owner  ",
    )
    assert req.requested_datetime.tzinfo == UTC
    assert req.requested_datetime == datetime(2026, 12, 20, 12, 30, tzinfo=UTC)
    assert req.message == "Hello owner"

    with pytest.raises(ValidationError):
        VisitCreateRequest(
            property_id=uuid4(),
            requested_datetime=datetime(2026, 12, 20, 18, 0),
        )

    with pytest.raises(ValidationError):
        VisitCreateRequest(
            property_id=uuid4(),
            requested_datetime=ist_dt,
            message="x" * 501,
        )


def test_schedule_window_rejects_past_and_beyond_30_days() -> None:
    with pytest.raises(AppError) as past_exc:
        visit_service._validate_schedule_window(
            NOW, field_name="requested_datetime", current_now=NOW
        )
    assert past_exc.value.status_code == 422

    with pytest.raises(AppError) as far_exc:
        visit_service._validate_schedule_window(
            NOW + timedelta(days=30, seconds=1),
            field_name="requested_datetime",
            current_now=NOW,
        )
    assert far_exc.value.status_code == 422

    exact = visit_service._validate_schedule_window(
        NOW + timedelta(days=30), field_name="requested_datetime", current_now=NOW
    )
    assert exact == NOW + timedelta(days=30)


def test_complete_actor_action_status_transition_matrix() -> None:
    async def _run() -> None:
        for role in ("tenant", "owner", "admin"):
            for action in ALL_ACTIONS:
                for current_status in ALL_STATUSES:
                    visit = _make_visit(current_status, due_in_past=True)
                    actor: Any = SimpleNamespace(id=uuid4(), role=role)
                    proposed = NOW + timedelta(days=3) if action == "propose-new-time" else None
                    payload = VisitPatchRequest(
                        action=action, proposed_datetime=proposed, note="Note"
                    )

                    session = AsyncMock()
                    bind_note = AsyncMock()
                    expected_next = LEGAL_MATRIX.get((role, action, current_status))
                    actor_allowed = any(k[0] == role and k[1] == action for k in LEGAL_MATRIX)

                    with (
                        patch.object(
                            visit_repo,
                            "get_visit_for_update",
                            AsyncMock(return_value=visit),
                        ),
                        patch.object(visit_repo, "bind_visit_event_note", bind_note),
                        patch.object(
                            visit_repo,
                            "fetch_visit_details_by_ids",
                            AsyncMock(side_effect=lambda _s, _ids, v=visit: _make_detail(v)),
                        ),
                        patch(
                            "app.services.notification_service.notify_visit_transition",
                            AsyncMock(),
                        ),
                    ):
                        if not actor_allowed:
                            with pytest.raises(AppError) as exc_info:
                                await visit_service.transition_visit(
                                    session,
                                    actor=actor,
                                    visit_id=visit.id,
                                    payload=payload,
                                    now=NOW,
                                )
                            assert exc_info.value.status_code == 403
                            assert exc_info.value.code == "FORBIDDEN_ACTION"
                            bind_note.assert_not_awaited()
                        elif expected_next is None:
                            with pytest.raises(AppError) as exc_info:
                                await visit_service.transition_visit(
                                    session,
                                    actor=actor,
                                    visit_id=visit.id,
                                    payload=payload,
                                    now=NOW,
                                )
                            assert exc_info.value.status_code == 409
                            assert exc_info.value.code == "INVALID_VISIT_TRANSITION"
                            bind_note.assert_not_awaited()
                        else:
                            res = await visit_service.transition_visit(
                                session, actor=actor, visit_id=visit.id, payload=payload, now=NOW
                            )
                            assert res.status == expected_next
                            # D7: the service binds the note once; the database writes the event.
                            bind_note.assert_awaited_once_with(session, "Note")

    asyncio.run(_run())


def test_mark_no_show_requires_effective_scheduled_time_to_have_passed() -> None:
    async def _run() -> None:
        visit = _make_visit("confirmed", due_in_past=False)
        owner: Any = SimpleNamespace(id=uuid4(), role="owner")
        payload = VisitPatchRequest(action="mark-no-show", note="Tenant did not arrive")
        session = AsyncMock()

        with patch.object(visit_repo, "get_visit_for_update", AsyncMock(return_value=visit)):
            with pytest.raises(AppError) as exc_info:
                await visit_service.transition_visit(
                    session, actor=owner, visit_id=visit.id, payload=payload, now=NOW
                )
            assert exc_info.value.status_code == 409
            assert exc_info.value.code == "VISIT_NOT_YET_DUE"

    asyncio.run(_run())


def test_auth_endpoints_disabled_hides_visits_routes() -> None:
    settings = Settings(  # type: ignore[call-arg]
        DATABASE_URL="postgresql+asyncpg://u:p@localhost:5432/db",
        DATABASE_URL_DIRECT="postgresql+asyncpg://u:p@localhost:5432/db",
        AUTH_ENDPOINTS_ENABLED=False,
    )
    app = create_app(settings)
    with TestClient(app) as client:
        assert client.get("/api/v1/visits").status_code == 404
        assert client.post("/api/v1/visits", json={}).status_code == 404
        schema = client.get("/openapi.json").json()
        assert not any(path.startswith("/api/v1/visits") for path in schema.get("paths", {}))


def test_every_visit_response_is_private_no_store_including_shared_errors() -> None:
    """Regression: auth, CSRF, mixed-credential and validation errors raised by shared
    dependencies (outside the visit service) must also be `private, no-store`."""
    settings = Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t29-unit-test-csrf-secret-key-32bytes!!",
        rate_limit_enabled=False,
    )
    from app.core.config import get_settings
    from app.db.session import get_session_factory

    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session_factory] = lambda: object()
    with TestClient(app, base_url="http://localhost") as client:
        res = client.get("/api/v1/visits")
        assert res.status_code == 401
        assert res.headers["cache-control"] == "private, no-store"
        assert res.headers["x-request-id"]
        client.cookies.set("dormiostay_session", "t29-cookie")
        res = client.post("/api/v1/visits", json={}, headers={"Origin": "http://localhost:5173"})
        assert res.status_code == 403
        assert res.headers["cache-control"] == "private, no-store"
        res = client.get("/api/v1/visits", headers={"Authorization": "Bearer x"})
        assert res.status_code == 400
        assert res.json()["error"]["code"] == "AMBIGUOUS_CREDENTIALS"
        assert res.headers["cache-control"] == "private, no-store"
        client.cookies.clear()
        # The override is exact: unrelated paths keep their own caching.
        res = client.get("/api/v1/visitsx")
        assert res.status_code == 404
        assert res.headers.get("cache-control") != "private, no-store"


def test_create_insert_names_only_the_granted_visit_columns() -> None:
    """Regression: the runtime role may INSERT only the 0011-granted visit columns. An ORM
    `add()` also sent `status` and NULLs for unset nullable columns, which PostgreSQL refused
    (42501) and the service surfaced as a misleading 404 for every request."""
    from sqlalchemy.dialects import postgresql

    from app.db.repositories import visit_repo

    statements: list[object] = []

    async def _scalars(stmt: object) -> object:
        statements.append(stmt)
        return SimpleNamespace(one=lambda: SimpleNamespace(id=uuid4()))

    session = AsyncMock()
    session.scalars = _scalars
    session.add = lambda _obj: pytest.fail("D7: the application must not write visit events")
    asyncio.run(
        visit_repo.insert_visit(
            session,
            property_id=uuid4(),
            room_configuration_id=None,
            tenant_id=uuid4(),
            requested_datetime=NOW + timedelta(days=1),
            message=None,
        )
    )
    assert len(statements) == 1
    compiled = statements[0].compile(dialect=postgresql.dialect())  # type: ignore[attr-defined,no-untyped-call]
    inserted = set(compiled.params)
    granted = {"id", "property_id", "room_configuration_id", "tenant_id", "requested_datetime"}
    granted |= {"message"}
    assert inserted == granted
    ci = (Path(__file__).resolve().parents[4] / ".github/workflows/ci.yml").read_text()
    assert (
        "GRANT INSERT (id, property_id, room_configuration_id, tenant_id, requested_datetime, "
        "message) ON TABLE public.visits TO dormiostay_app"
    ) in ci


# --------------------------------------------------------------------------- D6 completion timing


def _completion_visit(
    status_value: VisitStatus, *, requested: datetime, proposed: datetime | None
) -> SimpleNamespace:
    visit = _make_visit(status_value)
    visit.requested_datetime = requested
    visit.proposed_datetime = proposed
    return visit


def _complete(visit: SimpleNamespace, now: datetime) -> object:
    async def _run() -> object:
        tenant: Any = SimpleNamespace(id=visit.tenant_id, role="tenant")
        with (
            patch.object(visit_repo, "get_visit_for_update", AsyncMock(return_value=visit)),
            patch.object(visit_repo, "bind_visit_event_note", AsyncMock()),
            patch.object(
                visit_repo,
                "fetch_visit_details_by_ids",
                AsyncMock(side_effect=lambda _s, _ids: _make_detail(visit)),
            ),
            patch(
                "app.services.notification_service.notify_visit_transition",
                AsyncMock(),
            ),
        ):
            return await visit_service.transition_visit(
                AsyncMock(),
                actor=tenant,
                visit_id=visit.id,
                payload=VisitPatchRequest(action="tenant-confirm-completed"),
                now=now,
            )

    return asyncio.run(_run())


def test_d6_premature_completion_is_a_conflict_and_changes_nothing() -> None:
    visit = _completion_visit("accepted", requested=NOW + timedelta(hours=1), proposed=None)
    with pytest.raises(AppError) as exc_info:
        _complete(visit, NOW)
    assert exc_info.value.status_code == 409
    assert exc_info.value.code == "VISIT_NOT_YET_DUE"
    assert "completed" in exc_info.value.message
    assert exc_info.value.headers == {"Cache-Control": "private, no-store"}
    assert visit.status == "accepted" and visit.tenant_confirmed_completed_at is None


def test_d6_completion_is_allowed_exactly_at_the_effective_time() -> None:
    just_before = NOW - timedelta(microseconds=1)
    early = _completion_visit("accepted", requested=NOW, proposed=None)
    with pytest.raises(AppError):
        _complete(early, just_before)
    on_time = _completion_visit("accepted", requested=NOW, proposed=None)
    res = _complete(on_time, NOW.astimezone(IST))  # same instant, non-UTC offset
    assert res.status == "completed"  # type: ignore[attr-defined]
    assert on_time.tenant_confirmed_completed_at == NOW
    assert on_time.tenant_confirmed_completed_at.tzinfo == UTC


def test_d6_confirmed_visits_use_the_rescheduled_time() -> None:
    # Original time passed, rescheduled time still ahead: not yet completable.
    pending_new_time = _completion_visit(
        "confirmed", requested=NOW - timedelta(days=1), proposed=NOW + timedelta(hours=2)
    )
    with pytest.raises(AppError) as exc_info:
        _complete(pending_new_time, NOW)
    assert exc_info.value.code == "VISIT_NOT_YET_DUE"
    # Rescheduled time passed even though the original time is still ahead: completable.
    rescheduled_passed = _completion_visit(
        "confirmed", requested=NOW + timedelta(days=1), proposed=NOW - timedelta(minutes=5)
    )
    assert _complete(rescheduled_passed, NOW).status == "completed"  # type: ignore[attr-defined]


def test_d6_database_rejection_at_the_boundary_maps_to_conflict() -> None:
    """Application/database clock skew: the trigger's 42501 becomes the same 409, not a 500."""
    from sqlalchemy.exc import DBAPIError

    class _Orig(Exception):
        sqlstate = "42501"

    visit = _completion_visit("accepted", requested=NOW, proposed=None)
    session = AsyncMock()
    session.flush.side_effect = DBAPIError("UPDATE visits", {}, _Orig())

    async def _run() -> None:
        with (
            patch.object(visit_repo, "get_visit_for_update", AsyncMock(return_value=visit)),
            patch.object(visit_repo, "bind_visit_event_note", AsyncMock()),
        ):
            await visit_service.transition_visit(
                session,
                actor=SimpleNamespace(id=visit.tenant_id, role="tenant"),  # type: ignore[arg-type]
                visit_id=visit.id,
                payload=VisitPatchRequest(action="tenant-confirm-completed"),
                now=NOW,
            )

    with pytest.raises(AppError) as exc_info:
        asyncio.run(_run())
    assert exc_info.value.code == "VISIT_NOT_YET_DUE"


# --------------------------------------------------------------------------- D7 grants and CI

_API_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _API_ROOT.parents[1]


def test_ci_applies_0011_after_the_t28_gate_without_event_insert_grant() -> None:
    ci = (_REPO_ROOT / ".github/workflows/ci.yml").read_text()
    markers = [
        "--suite t28 /tmp/t28-pg-junit.xml",
        "alembic upgrade 0011_visits",
        "GRANT SELECT ON TABLE public.visit_events TO dormiostay_app",
        "tests/integration/test_t29_visits_postgres.py",
        "--suite t29 /tmp/t29-pg-junit.xml",
        "--suite t29 /tmp/t29-redis-junit.xml",
    ]
    positions = [ci.index(m) for m in markers]
    assert positions == sorted(positions)
    assert ci.count("alembic upgrade 0011_visits") == 1
    # D7: visit history is written only by the database trigger.
    assert "ON TABLE public.visit_events TO dormiostay_app" in ci
    for forbidden in ("INSERT (id, visit_id", "UPDATE ON TABLE public.visit", "DELETE ON TABLE"):
        assert forbidden not in ci.split("alembic upgrade 0011_visits", 1)[1]


# --------------------------------------------------------------------------- enforcement checkers


@pytest.mark.parametrize(
    ("script", "module_attr", "tests_attr", "integ_file", "prefix", "needs_pg"),
    [
        (
            "check_t06_pg_junit",
            "EXPECTED_T29_POSTGRES_MODULE",
            "EXPECTED_T29_POSTGRES_TESTS",
            "test_t29_visits_postgres.py",
            "T29_PG",
            True,
        ),
        (
            "check_t08_redis_junit",
            "EXPECTED_T29_REDIS_MODULE",
            "EXPECTED_T29_REDIS_TESTS",
            "test_t29_visits_redis.py",
            "T29_REDIS",
            False,
        ),
    ],
)
def test_t29_junit_enforcement_checkers(
    tmp_path: Path,
    script: str,
    module_attr: str,
    tests_attr: str,
    integ_file: str,
    prefix: str,
    needs_pg: bool,
) -> None:
    checker = importlib.import_module(f"scripts.{script}")
    module = getattr(checker, module_attr)
    names = getattr(checker, tests_attr)
    env = dict(os.environ)
    env.pop("PYTHONPATH", None)
    env.update(T08_REDIS_TEST="1", REDIS_URL="redis://localhost:6379/15")
    if needs_pg:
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
    xml = tmp_path / "t29.xml"

    def check(data: str, config: dict[str, str], expected: int) -> str:
        xml.write_text(data)
        result = subprocess.run(
            [sys.executable, f"scripts/{script}.py", "--suite", "t29", str(xml)],
            cwd=_API_ROOT,
            env=config,
            capture_output=True,
            text=True,
            timeout=10,
        )
        assert result.returncode == expected, result.stderr
        return result.stdout

    total = len(names)
    assert total == (10 if needs_pg else 1)
    assert f"{prefix}_CI_ENFORCEMENT_PASSED: total={total}, mandatory={total}" in check(
        valid, env, 0
    )
    bad_env: list[tuple[str, str]] = [
        ("T08_REDIS_TEST", ""),
        ("REDIS_URL", ""),
        ("REDIS_URL", "redis://remote.invalid:6379/15"),
        ("REDIS_URL", "redis://localhost:6379/0"),
    ]
    if needs_pg:
        bad_env = [
            ("T06_POSTGRES_TEST", ""),
            ("TEST_DATABASE_URL", ""),
            ("TEST_DATABASE_NAME", ""),
            ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("dormiostay_app", "owner")),
            ("TEST_DATABASE_URL", env["TEST_DATABASE_URL"].replace("localhost", "remote.invalid")),
        ]
    for key, value in bad_env:
        check(valid, {**env, key: value}, 1)
    for invalid in (
        suite(cases[:-1]),  # missing identity
        suite(cases + [cases[0]]),  # duplicate identity
        valid.replace(module, "wrong.Class", 1),
        *(
            valid.replace("/>", f"><{tag}/></testcase>", 1)
            for tag in ("skipped", "error", "failure")
        ),
        "<bad",  # malformed evidence
        valid.replace(f'tests="{total}"', 'tests="0"'),
        f"<testsuites>{valid}<testsuite/></testsuites>",
    ):
        check(invalid, env, 1)

    tree = ast.parse((_API_ROOT / "tests/integration" / integ_file).read_text())
    discovered = tuple(
        f"{n.name}[asyncio]"
        for n in tree.body
        if isinstance(n, ast.AsyncFunctionDef) and n.name.startswith("test_t29_")
    )
    assert discovered == names
    assert len(set(discovered)) == len(discovered)
