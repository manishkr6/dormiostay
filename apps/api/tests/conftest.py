"""Safe test defaults; production settings remain fail-fast."""

import os
from collections.abc import Generator
from unittest.mock import AsyncMock, create_autospec

import pytest

from app.core.config import Settings
from app.core.rate_limit import clear_in_memory_rate_limits_sync, set_redis_client_override
from app.db.repositories import policy_repo, property_repo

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


@pytest.fixture
def stub_policy_acceptance_write(monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
    """Replace only the `policy_acceptances` INSERT, for suites that CI runs before 0016.

    Payload validation, the version check and every other signup write stay real. The T-44
    PostgreSQL suite covers the real INSERT and its rollback. The signature is still checked.
    """
    stub: AsyncMock = create_autospec(policy_repo.record_policy_acceptances)
    monkeypatch.setattr(policy_repo, "record_policy_acceptances", stub)
    return stub


@pytest.fixture
def stub_daily_view_write(monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
    """Replace only the `listing_daily_views` upsert, for the T-27 suite that CI runs before 0017.

    Deduplication and the lifetime counter stay real. The listing daily views PostgreSQL suite
    covers the real upsert and its rollback. The signature is still checked.
    """
    stub: AsyncMock = create_autospec(property_repo.record_daily_view)
    monkeypatch.setattr(property_repo, "record_daily_view", stub)
    return stub
