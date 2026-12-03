"""Safe test defaults; production settings remain fail-fast."""

import os
from collections.abc import Generator

import pytest

from app.core.rate_limit import clear_in_memory_rate_limits_sync, set_redis_client_override

os.environ.setdefault("APP_ENV", "development")
os.environ["DATABASE_URL"] = "not-used-by-unit-tests"
os.environ.setdefault("FRONTEND_ORIGIN", "http://localhost:5173")


@pytest.fixture(autouse=True)
def isolate_startup(monkeypatch: pytest.MonkeyPatch) -> Generator[None, None, None]:
    async def no_database(_: str) -> None:
        pass

    monkeypatch.setattr("app.main.check_runtime_database", no_database)
    clear_in_memory_rate_limits_sync()
    set_redis_client_override(None)
    yield
    clear_in_memory_rate_limits_sync()
    set_redis_client_override(None)
