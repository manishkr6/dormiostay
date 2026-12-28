"""Async sessions with transaction-local, trusted server-side identity."""

import os
import ssl
import stat
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal, cast
from uuid import UUID

from fastapi import FastAPI, Request
from sqlalchemy import text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

Role = Literal["guest", "tenant", "owner", "account", "admin", "system", "worker"]
_PUBLIC_REQUEST_ROLES = frozenset({"guest", "tenant", "owner", "account"})
_ALL_ROLES = frozenset({"guest", "tenant", "owner", "account", "admin", "system", "worker"})
_NO_UID_ROLES = frozenset({"guest", "system", "worker"})


def authenticated_request_role(role: str) -> Literal["tenant", "owner", "account"]:
    """Public auth cannot establish an administrative database context."""
    if role == "admin":
        return "account"
    if role == "tenant":
        return "tenant"
    if role == "owner":
        return "owner"
    raise ValueError("Invalid authenticated account role")


def async_url(value: str) -> URL:
    url = make_url(value)
    if url.drivername not in {"postgres", "postgresql", "postgresql+asyncpg"}:
        raise ValueError("A PostgreSQL connection URL is required")
    query = dict(url.query)
    if set(query) - {"sslmode", "ssl"} or any(not isinstance(v, str) for v in query.values()):
        raise ValueError("Unsupported database connection options")
    if "sslmode" in query and "ssl" in query:
        raise ValueError("Conflicting TLS options")
    if not url.host or not url.database or not url.username:
        raise ValueError("Database host, name and user are required")
    if "sslmode" in query:
        query["ssl"] = query.pop("sslmode")
    return url.set(drivername="postgresql+asyncpg", query=query)


async def verify_runtime_role(session: AsyncSession) -> None:
    """Fail closed on elevated roles, role memberships, ownership or schema DDL access."""
    unsafe = await session.scalar(
        text("""
        SELECT current_user <> 'dormiostay_app' OR current_user <> session_user
            OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole
            OR r.rolreplication
            OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid)
            OR EXISTS (SELECT 1 FROM pg_database WHERE datname=current_database()
                       AND datdba=r.oid)
            OR EXISTS (SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace
                       AND relowner=r.oid)
            OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace
                       AND proowner=r.oid)
            OR has_schema_privilege(current_user, 'public', 'CREATE')
        FROM pg_roles r WHERE rolname=current_user
    """)
    )
    if unsafe is not False:
        raise RuntimeError("DATABASE_ROLE_UNSAFE")


_PG_UNSUPPORTED_TLS_ENV_VARS: tuple[str, ...] = (
    "PGSSLCRL",
    "PGSSLCERT",
    "PGSSLKEY",
    "PGSSLMINPROTOCOLVERSION",
    "PGSSLMAXPROTOCOLVERSION",
)

_PG_UNSUPPORTED_DEFAULT_FILES: tuple[str, ...] = (
    "root.crl",
    "postgresql.crt",
    "postgresql.key",
)


def _has_explicit_pg_tls_policy() -> bool:
    """Validate PostgreSQL TLS policy and return True if an explicit CA file applies.

    DormioStay's runtime verify-full path supports either:
    - No explicit PostgreSQL TLS policy (uses system CA trust store via SSLContext), or
    - Explicit CA trust via PGSSLROOTCERT or ~/.postgresql/root.crt (handled by asyncpg).

    Empty TLS env vars, unsupported/orphan client-cert/key/CRL/protocol policies,
    invalid HOME, non-directory/inaccessible ~/.postgresql, and dangling symlinks fail
    closed with ValueError before transport.
    """
    has_explicit_ca = False
    if "PGSSLROOTCERT" in os.environ:
        if not os.environ["PGSSLROOTCERT"].strip():
            raise ValueError("Invalid PostgreSQL TLS environment configuration: PGSSLROOTCERT")
        has_explicit_ca = True

    for env_name in _PG_UNSUPPORTED_TLS_ENV_VARS:
        if env_name in os.environ:
            raise ValueError(f"Unsupported PostgreSQL TLS environment configuration: {env_name}")

    try:
        home_dir = Path.home()
        home_stat = os.lstat(home_dir)
    except (OSError, RuntimeError) as exc:
        raise ValueError("Invalid HOME directory for PostgreSQL TLS policy") from exc
    if not home_dir.is_dir() or (stat.S_ISLNK(home_stat.st_mode) and not home_dir.exists()):
        raise ValueError("Invalid HOME directory for PostgreSQL TLS policy")

    pg_dir = home_dir / ".postgresql"
    try:
        os.lstat(pg_dir)
    except FileNotFoundError:
        return has_explicit_ca
    except OSError as exc:
        raise ValueError("Invalid PostgreSQL TLS configuration directory") from exc

    if not pg_dir.is_dir():
        raise ValueError("Invalid PostgreSQL TLS configuration directory")
    if not os.access(pg_dir, os.R_OK | os.X_OK):
        raise ValueError("Inaccessible PostgreSQL TLS configuration directory")

    for filename in _PG_UNSUPPORTED_DEFAULT_FILES:
        candidate = pg_dir / filename
        try:
            if candidate.is_symlink() or candidate.exists():
                raise ValueError(f"Unsupported PostgreSQL TLS policy file: {filename}")
        except OSError as exc:
            raise ValueError(f"Invalid PostgreSQL TLS policy path: {filename}") from exc

    root_crt = pg_dir / "root.crt"
    try:
        if root_crt.is_symlink() and not root_crt.exists():
            raise ValueError("Invalid PostgreSQL TLS policy path: root.crt")
        if root_crt.exists():
            has_explicit_ca = True
    except OSError as exc:
        raise ValueError("Invalid PostgreSQL TLS policy path: root.crt") from exc

    return has_explicit_ca


def _engine_url_and_connect_args(database_url: str) -> tuple[URL, dict[str, Any]]:
    """Build SQLAlchemy URL and driver connect_args with verified TLS for verify-full.

    Uses the OS default CA trust store (CERT_REQUIRED, check_hostname=True) only when
    no explicit PostgreSQL TLS environment policy or ~/.postgresql/root.crt applies.
    """
    url = async_url(database_url)
    connect_args: dict[str, Any] = {"server_settings": {"timezone": "UTC"}}
    if url.query.get("ssl") == "verify-full" and not _has_explicit_pg_tls_policy():
        tls_context = ssl.create_default_context()
        tls_context.verify_mode = ssl.CERT_REQUIRED
        tls_context.check_hostname = True
        query = dict(url.query)
        query.pop("ssl")
        url = url.set(query=query)
        connect_args["ssl"] = tls_context
    return url, connect_args


def create_engine(database_url: str) -> AsyncEngine:
    url, connect_args = _engine_url_and_connect_args(database_url)
    return create_async_engine(
        url,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args=connect_args,
    )


async def check_runtime_database(database_url: str) -> None:
    engine = create_engine(database_url)
    try:
        async with async_sessionmaker(engine)() as session:
            await verify_runtime_role(session)
            await session.execute(text("SELECT 1"))
    finally:
        await engine.dispose()


async def set_session_identity(
    session: AsyncSession,
    role: Role,
    user_id: UUID | None = None,
) -> None:
    """Set transaction-local PostgreSQL RLS identity GUCs using parameterized set_config."""
    if role not in _ALL_ROLES:
        raise ValueError(f"Invalid role: {role}")
    if role not in _NO_UID_ROLES and user_id is None:
        raise ValueError("Authenticated roles require a user ID")

    if (role in _NO_UID_ROLES and user_id is not None) or (
        user_id is not None and not isinstance(user_id, UUID)
    ):
        raise ValueError("Invalid identity for transaction role")
    await session.execute(
        text(
            "SELECT set_config('app.user_id', :user_id, true), set_config('app.role', :role, true)"
        ),
        {"user_id": str(user_id) if user_id else "", "role": role},
    )


@asynccontextmanager
async def transaction(
    factory: async_sessionmaker[AsyncSession],
    user_id: UUID | None = None,
    role: Role = "guest",
) -> AsyncIterator[AsyncSession]:
    """Identity must come from backend authentication, never request input.

    set_config(..., true) is PostgreSQL's parameterized SET LOCAL equivalent.
    Commit and rollback both clear the identity before the connection is reused.
    Callers must not commit early or start another transaction within this scope.
    """
    if role not in _ALL_ROLES or (role not in _NO_UID_ROLES and user_id is None):
        raise ValueError("Authenticated roles require a user ID")
    async with factory() as session, session.begin():
        await set_session_identity(session, role=role, user_id=user_id)
        yield session


@asynccontextmanager
async def system_transaction(
    factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    """Execute a verified transaction under the internal 'system' RLS context."""
    async with verified_transaction(factory, role="system") as session:
        yield session


@asynccontextmanager
async def worker_transaction(
    factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    """Execute a verified transaction under the internal 'worker' RLS context."""
    async with verified_transaction(factory, role="worker") as session:
        yield session


def application_session_factory(application: FastAPI) -> async_sessionmaker[AsyncSession]:
    """Return the shared session factory; the lifespan disposes its engine."""
    state = application.state
    if not hasattr(state, "database_engine"):
        state.database_engine = create_engine(state.settings.database_url)
    return async_sessionmaker(state.database_engine, expire_on_commit=False)


def get_session_factory(request: Request) -> async_sessionmaker[AsyncSession]:
    """Return the application's shared async session factory."""
    return application_session_factory(request.app)


@asynccontextmanager
async def verified_transaction(
    factory: async_sessionmaker[AsyncSession],
    user_id: UUID | None = None,
    role: Role = "guest",
) -> AsyncIterator[AsyncSession]:
    """Execute a transaction with runtime-role verification and explicit commit before exit."""
    async with transaction(factory, user_id=user_id, role=role) as session:
        await verify_runtime_role(session)
        yield session


@asynccontextmanager
async def verified_read_snapshot(
    factory: async_sessionmaker[AsyncSession],
    user_id: UUID,
    role: Literal["tenant", "owner", "account"],
) -> AsyncIterator[AsyncSession]:
    """One REPEATABLE READ, READ ONLY transaction under a trusted authenticated identity.

    Every statement inside sees the same snapshot (e.g. T-28 bookmarks, listing visibility,
    card fields and totals). The identity must come from backend authentication.
    """
    if role not in {"tenant", "owner", "account"}:
        raise ValueError("Invalid role for an authenticated read snapshot")
    async with factory() as session, session.begin():
        await session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        await set_session_identity(session, role=role, user_id=user_id)
        await verify_runtime_role(session)
        yield session


async def get_public_search_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Count, paginate and enrich public cards against one guest visibility snapshot."""
    factory = get_session_factory(request)
    async with factory() as session, session.begin():
        await session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        await set_session_identity(session, role="guest", user_id=None)
        await verify_runtime_role(session)
        yield session


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Guest by default; authenticated requests supply trusted request.state identity."""
    factory = get_session_factory(request)
    role = getattr(request.state, "role", "guest")
    if role == "admin":
        from app.core.security import hash_session_token
        from app.db.repositories.admin_mfa_repo import lock_admin_web_session

        token = request.cookies.get(request.app.state.settings.session_cookie_name)
        if (
            not isinstance(token, str)
            or not token
            or "authorization" in request.headers
            or request.headers.get("x-client-type", "").lower() == "native"
        ):
            raise ValueError("Invalid or privileged role on request state")
        async with verified_transaction(factory, role="system") as session:
            user = await lock_admin_web_session(session, hash_session_token(token))
            if user is None:
                raise ValueError("Invalid or privileged role on request state")
            await set_session_identity(session, "admin", user.id)
            yield session
        return
    elif role not in _PUBLIC_REQUEST_ROLES:
        raise ValueError("Invalid or privileged role on request state")
    user_id = getattr(request.state, "user_id", None)
    async with verified_transaction(factory, user_id, cast(Role, role)) as session:
        yield session
