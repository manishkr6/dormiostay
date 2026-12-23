"""Real PostgreSQL integration and RLS tests for T-14P Shared Own-Profile API."""

from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.db.models import User
from app.db.repositories import user_repo
from app.db.session import (
    create_engine,
    get_session_factory,
    system_transaction,
    verified_transaction,
    verify_runtime_role,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app
from app.schemas.auth import SignupRequest
from app.schemas.profile import UpdateProfileRequest
from app.services import auth_service, profile_service
from tests.support import ACCEPTED_POLICIES

# CI runs this suite before 0016_policy_acceptances.
pytestmark = [pytest.mark.anyio, pytest.mark.usefixtures("stub_policy_acceptance_write")]


def _postgres_env_or_skip() -> tuple[str, str]:
    enabled = os.environ.get("T06_POSTGRES_TEST") == "1"
    raw_url = os.environ.get("TEST_DATABASE_URL", "").strip()
    db_name = os.environ.get("TEST_DATABASE_NAME", "").strip()
    if not enabled:
        pytest.skip("Set T06_POSTGRES_TEST=1 with a disposable PostgreSQL database to run.")
    if not raw_url or not db_name:
        pytest.fail("T06_POSTGRES_TEST=1 requires TEST_DATABASE_URL and TEST_DATABASE_NAME.")
    validated = validate_test_url(raw_url, db_name)
    return str(validated.render_as_string(hide_password=False)), db_name


def _test_settings(db_url: str) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url=db_url,
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
        auth_endpoints_enabled=True,
        csrf_secret_key="t14p-pg-integration-csrf-secret-key-32chars",
        session_cookie_name="dormiostay_session",
        session_idle_timeout_minutes=30,
        session_absolute_timeout_days=14,
        admin_session_idle_timeout_minutes=15,
        admin_session_absolute_timeout_hours=8,
    )


async def _make_factory() -> tuple[AsyncEngine, async_sessionmaker[AsyncSession], Settings]:
    db_url, db_name = _postgres_env_or_skip()
    engine = create_engine(db_url)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.connect() as conn:
        await verify_test_connection(conn, db_name)
    async with factory() as session, session.begin():
        await verify_runtime_role(session)
    return engine, factory, _test_settings(db_url)


@asynccontextmanager
async def _app_and_client(
    factory: async_sessionmaker[AsyncSession],
    settings: Settings,
) -> AsyncIterator[tuple[FastAPI, httpx.AsyncClient]]:
    app = create_app(settings)
    app.state.database_engine = factory.kw["bind"]
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session_factory] = lambda: factory
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as client:
        yield app, client


async def _check_concurrent_patch(
    factory: async_sessionmaker[AsyncSession], user: User, second: UpdateProfileRequest
) -> None:
    # Hold the first edit until PostgreSQL reports the contender waiting on it.
    pid: asyncio.Future[int] = asyncio.get_running_loop().create_future()

    async def contender(payload: UpdateProfileRequest) -> None:
        async with verified_transaction(factory, user_id=user.id, role="tenant") as session:
            backend_pid = await session.scalar(text("SELECT pg_backend_pid()"))
            assert isinstance(backend_pid, int)
            pid.set_result(backend_pid)
            await profile_service.update_own_profile(session, user, payload)

    async def checked_contender() -> None:
        if second.preferred_budget_max is None:
            await contender(second)
        else:
            with pytest.raises(AppError) as rejected:
                await contender(second)
            assert rejected.value.status_code == 422
            assert rejected.value.code == "VALIDATION_ERROR"

    async with asyncio.timeout(15), asyncio.TaskGroup() as tasks:
        async with verified_transaction(factory, user_id=user.id, role="tenant") as first:
            # Start each interleaving from the same committed 5500..9500 range.
            await profile_service.update_own_profile(
                first, user, UpdateProfileRequest(preferred_budget_min=7000)
            )
            tasks.create_task(checked_contender())
            waiter = await pid
            while not await first.scalar(
                text("SELECT pg_backend_pid() = ANY(pg_blocking_pids(:pid))"), {"pid": waiter}
            ):
                await asyncio.sleep(0.02)

    async with verified_transaction(factory, user_id=user.id, role="tenant") as session:
        row = await user_repo.get_user_with_profile(session, user.id)
        assert row and row[1]
        assert (row[1].preferred_budget_min, row[1].preferred_budget_max, row[1].phone) == (
            7000,
            9500,
            None,
        )
        await profile_service.update_own_profile(
            session, user, UpdateProfileRequest(preferred_budget_min=5500)
        )


async def test_t14p_profile_roundtrip_and_rls_isolation() -> None:
    engine, factory, settings = await _make_factory()
    try:
        async with _app_and_client(factory, settings) as (_app, client):
            tenant_a_email = f"t14p-ta-{uuid4().hex[:8]}@dormiostay.test"
            tenant_b_email = f"t14p-tb-{uuid4().hex[:8]}@dormiostay.test"
            owner_email = f"t14p-own-{uuid4().hex[:8]}@dormiostay.test"

            async with system_transaction(factory) as s:
                tenant_a = await auth_service.signup(
                    session=s,
                    payload=SignupRequest(
                        email=tenant_a_email,
                        password="StrongPassword123!",
                        full_name="Tenant Alpha",
                        role="tenant",
                        **ACCEPTED_POLICIES,
                    ),
                    settings=settings,
                )
                tenant_b = await auth_service.signup(
                    session=s,
                    payload=SignupRequest(
                        email=tenant_b_email,
                        password="StrongPassword123!",
                        full_name="Tenant Beta",
                        role="tenant",
                        **ACCEPTED_POLICIES,
                    ),
                    settings=settings,
                )
                owner_user = await auth_service.signup(
                    session=s,
                    payload=SignupRequest(
                        email=owner_email,
                        password="StrongPassword123!",
                        full_name="Owner Gamma",
                        role="owner",
                        **ACCEPTED_POLICIES,
                    ),
                    settings=settings,
                )

            login_a = await client.post(
                "/api/v1/auth/login",
                json={
                    "email": tenant_a_email,
                    "password": "StrongPassword123!",
                    "client_type": "native",
                },
                headers={"X-Client-Type": "native"},
            )
            assert login_a.status_code == 200
            token_a = login_a.json()["token"]

            login_owner = await client.post(
                "/api/v1/auth/login",
                json={
                    "email": owner_email,
                    "password": "StrongPassword123!",
                    "client_type": "native",
                },
                headers={"X-Client-Type": "native"},
            )
            assert login_owner.status_code == 200
            token_owner = login_owner.json()["token"]

            # Tenant A updates own profile
            patch_a = await client.patch(
                "/api/v1/users/me/profile",
                json={
                    "full_name": "Tenant Alpha Updated",
                    "phone": "+91 98765 11111",
                    "gender": "non_binary",
                    "preferred_budget_min": 5500,
                    "preferred_budget_max": 9500,
                    "preferred_areas": ["Tadong", "5th Mile"],
                },
                headers={"Authorization": f"Bearer {token_a}"},
            )
            assert patch_a.status_code == 200
            assert patch_a.json()["profile"]["full_name"] == "Tenant Alpha Updated"
            assert patch_a.json()["profile"]["preferred_areas"] == ["Tadong", "5th Mile"]

            # Independent transaction verifies persisted state under Tenant A RLS
            async with verified_transaction(factory, user_id=tenant_a.id, role="tenant") as s:
                row = await user_repo.get_user_with_profile(s, tenant_a.id)
                assert row is not None
                _, prof = row
                assert prof is not None
                assert prof.full_name == "Tenant Alpha Updated"
                assert prof.preferred_budget_min == 5500
                assert prof.preferred_budget_max == 9500

                # Cross-user read & update under Tenant A RLS must see/affect zero rows for Tenant B
                cross_row = await user_repo.get_user_with_profile(s, tenant_b.id)
                assert cross_row is None
                cross_update = await user_repo.update_user_profile_fields(
                    s, user_id=tenant_b.id, values={"full_name": "Hijacked"}
                )
                assert cross_update is None

            await _check_concurrent_patch(factory, tenant_a, UpdateProfileRequest(phone=None))
            await _check_concurrent_patch(
                factory, tenant_a, UpdateProfileRequest(preferred_budget_max=6500)
            )

            # Tenant B remains untouched
            async with verified_transaction(factory, user_id=tenant_b.id, role="tenant") as s:
                row_b = await user_repo.get_user_with_profile(s, tenant_b.id)
                assert row_b is not None
                assert row_b[1] is not None
                assert row_b[1].full_name == "Tenant Beta"

            # Tenant B via Web cookie + CSRF transport
            csrf_resp = await client.get("/api/v1/auth/csrf")
            assert csrf_resp.status_code == 200
            anon_csrf = csrf_resp.json()["token"]
            login_b = await client.post(
                "/api/v1/auth/login",
                json={
                    "email": tenant_b_email,
                    "password": "StrongPassword123!",
                    "client_type": "web",
                },
                headers={"Origin": "http://localhost:5173", "X-CSRF-Token": anon_csrf},
            )
            assert login_b.status_code == 200
            csrf_b_resp = await client.get("/api/v1/auth/csrf")
            assert csrf_b_resp.status_code == 200
            sess_csrf_b = csrf_b_resp.json()["token"]

            patch_b = await client.patch(
                "/api/v1/users/me/profile",
                json={"full_name": "Tenant Beta Web"},
                headers={"Origin": "http://localhost:5173", "X-CSRF-Token": sess_csrf_b},
            )
            assert patch_b.status_code == 200
            assert patch_b.json()["profile"]["full_name"] == "Tenant Beta Web"

            assert patch_b.json()["account"]["id"] == str(tenant_b.id)
            async with verified_transaction(factory, user_id=tenant_b.id, role="tenant") as s:
                persisted = await user_repo.get_user_with_profile(s, tenant_b.id)
                assert persisted and persisted[1] and persisted[1].full_name == "Tenant Beta Web"

            client.cookies.clear()
            # Owner GET & PATCH via Native Bearer transport
            get_owner = await client.get(
                "/api/v1/users/me/profile",
                headers={"Authorization": f"Bearer {token_owner}"},
            )
            assert get_owner.status_code == 200
            assert get_owner.json()["account"]["owner_application_status"] == "not_available"

            patch_owner = await client.patch(
                "/api/v1/users/me/profile",
                json={"full_name": "Owner Gamma Updated", "phone": None},
                headers={"Authorization": f"Bearer {token_owner}"},
            )
            assert patch_owner.status_code == 200
            assert patch_owner.json()["profile"]["full_name"] == "Owner Gamma Updated"
            assert patch_owner.json()["profile"]["phone"] is None

            # Least-privilege: dormiostay_app cannot mutate user_profiles.user_id
            async with verified_transaction(factory, user_id=owner_user.id, role="owner") as s:
                with pytest.raises(DBAPIError) as denied:
                    async with s.begin_nested():
                        await s.execute(
                            text("UPDATE user_profiles SET user_id = :new_id WHERE user_id = :uid"),
                            {"new_id": uuid4(), "uid": owner_user.id},
                        )
                assert getattr(denied.value.orig, "sqlstate", None) == "42501"

            logout = await client.post(
                "/api/v1/auth/logout", headers={"Authorization": f"Bearer {token_owner}"}
            )
            assert logout.status_code == 200
            revoked = await client.patch(
                "/api/v1/users/me/profile",
                json={"full_name": "Should never persist"},
                headers={"Authorization": f"Bearer {token_owner}"},
            )
            assert revoked.status_code == 401
            async with verified_transaction(factory, user_id=owner_user.id, role="owner") as s:
                persisted = await user_repo.get_user_with_profile(s, owner_user.id)
                assert persisted and persisted[1]
                assert persisted[1].full_name == "Owner Gamma Updated"
    finally:
        await engine.dispose()
