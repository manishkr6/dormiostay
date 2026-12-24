"""The T-45 browser-test API: `python -m tests.e2e prepare|serve|worker` in `apps/api`.

`prepare` migrates and fills one empty disposable database, and requires an empty Redis. `serve`
runs the real application and `worker` the real email worker. All three refuse any target that is
not disposable and local.
"""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

from tests.e2e.environment import API_PORT, DATABASE_NAME, UnsafeEnvironment, enter


async def _require_empty_redis(url: str) -> None:
    """Refuse a Redis server that holds any key, in any database. Nothing is ever deleted."""
    from redis.asyncio import Redis

    from app.core.rate_limit import validate_disposable_redis_url

    redis = Redis.from_url(validate_disposable_redis_url(url))
    try:
        if await redis.info("keyspace"):
            raise UnsafeEnvironment("Redis is not empty; start a new disposable one")
    finally:
        await redis.aclose()


async def _create_runtime_role(owner_url: str) -> None:
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine

    from app.db.test_target import verify_test_connection

    engine = create_async_engine(owner_url)
    try:
        async with engine.begin() as conn:
            await verify_test_connection(conn, DATABASE_NAME)
            tables = await conn.scalar(
                text("SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
            )
            if tables:
                raise UnsafeEnvironment("The database is not empty; start a new disposable one")
            exists = await conn.scalar(
                text("SELECT count(*) FROM pg_roles WHERE rolname = 'dormiostay_app'")
            )
            if not exists:
                await conn.execute(
                    text(
                        "CREATE ROLE dormiostay_app LOGIN PASSWORD 'test_app_password' "
                        "NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION"
                    )
                )
            await conn.execute(text("GRANT USAGE ON SCHEMA public TO dormiostay_app"))
    finally:
        await engine.dispose()


async def _grant_and_seed(owner_url: str) -> None:
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from app.core.config import get_settings
    from app.db.grant_allowlist import GRANT_DELTAS, read_runtime_privileges, unexpected_privileges
    from app.db.migration_inventory import REVISION_CHAIN
    from app.db.session import create_engine, verify_runtime_role
    from tests.e2e.seed import seed

    settings = get_settings()
    owner = create_async_engine(owner_url)
    runtime = create_engine(settings.database_url)
    try:
        # Exactly the reviewed staging grants, so a missing or excessive privilege shows here too.
        async with owner.begin() as conn:
            for delta in GRANT_DELTAS:
                for grant in delta.grants:
                    await conn.execute(text(grant.statement()))
            held = await read_runtime_privileges(conn)
            if unexpected_privileges(held, REVISION_CHAIN[-1]):
                raise UnsafeEnvironment("The runtime role holds an unreviewed privilege")
        factory = async_sessionmaker(runtime, expire_on_commit=False)
        async with factory() as session:
            await verify_runtime_role(session)
        await seed(factory, settings)
    finally:
        await runtime.dispose()
        await owner.dispose()


def _prepare() -> None:
    from alembic.config import Config

    from alembic import command

    owner_url = os.environ["DATABASE_URL_DIRECT"]
    asyncio.run(_require_empty_redis(os.environ["REDIS_URL"]))
    asyncio.run(_create_runtime_role(owner_url))
    config = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    command.upgrade(config, "head")
    asyncio.run(_grant_and_seed(owner_url))
    print(f"{DATABASE_NAME} is migrated and seeded")


def _serve() -> None:
    import uvicorn

    from tests.e2e.providers import route_providers_to_stand_ins

    route_providers_to_stand_ins()
    from app.main import app

    uvicorn.run(app, host="127.0.0.1", port=API_PORT, proxy_headers=False, access_log=False)


def _worker() -> int:
    from app.core.config import get_settings
    from app.core.logging import configure_logging
    from scripts.worker import run_worker

    configure_logging()
    return asyncio.run(run_worker(get_settings(), poll_interval=0.5))


def main(arguments: list[str]) -> int:
    commands = {"prepare": _prepare, "serve": _serve, "worker": _worker}
    if len(arguments) != 1 or arguments[0] not in commands:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        enter(os.environ)
        return commands[arguments[0]]() or 0
    except UnsafeEnvironment as reason:
        print(f"E2E_TARGET_REJECTED: {reason}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
