"""Safe test defaults; production settings remain fail-fast."""

import os
from collections.abc import Generator

import pytest

from app.core.config import Settings
from app.core.rate_limit import clear_in_memory_rate_limits_sync, set_redis_client_override

# Tests never read a developer's local env files (apps/api/.env or the root .env), so local
# provider credentials cannot reach the suite. Opt-in integration tests use exported variables.
Settings.model_config["env_file"] = None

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
