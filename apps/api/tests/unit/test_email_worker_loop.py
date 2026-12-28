"""Opt-in in-process email worker: settings, lifespan wiring, failures and shutdown."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import FastAPI
from pydantic import ValidationError

from app.core.config import Settings
from app.main import create_app, lifespan
from app.services import email_worker_loop

pytestmark = pytest.mark.anyio
EMPTY = {"processed": 0, "accepted": 0, "retried": 0, "failed": 0, "auth_error": 0}
SENT = {**EMPTY, "processed": 1, "accepted": 1}
REFUSED = {**EMPTY, "processed": 1, "auth_error": 1}


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


def _settings(**values: Any) -> Settings:
    return Settings.model_validate(
        {
            "app_env": "staging",
            "database_url": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/unused",
            "frontend_origin": "http://localhost:5173",
            **values,
        }
    )


class _Worker:
    """Replaces the batch function, the delays and the alerts."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.batch = AsyncMock(return_value=EMPTY)
        self.alerts: list[str] = []
        self.app = create_app(_settings(email_worker_in_process_enabled=True))
        # Only the test shortens the interval; the setting itself refuses less than 5 seconds.
        self.app.state.settings = self.app.state.settings.model_copy(
            update={"email_worker_poll_interval_seconds": 0.001}
        )
        monkeypatch.setattr(email_worker_loop, "process_outbox_batch", self.batch)
        monkeypatch.setattr(email_worker_loop, "INITIAL_DELAY_SECONDS", 0.001)
        monkeypatch.setattr(email_worker_loop, "send_alert", self.alerts.append)

    async def calls(self, count: int) -> None:
        async with asyncio.timeout(5):
            while self.batch.await_count < count:
                await asyncio.sleep(0.001)


@pytest.fixture
def worker(monkeypatch: pytest.MonkeyPatch) -> _Worker:
    return _Worker(monkeypatch)


def _tasks() -> list[asyncio.Task[Any]]:
    return [task for task in asyncio.all_tasks() if task.get_name() == "in-process-email-worker"]


def test_the_loop_is_off_by_default_and_never_polls_too_often() -> None:
    settings = _settings()
    assert settings.email_worker_in_process_enabled is False
    assert settings.email_worker_poll_interval_seconds == 30.0
    for bad in (4.9, 0, -1, 3601, float("nan"), float("inf")):
        with pytest.raises(ValidationError):
            _settings(email_worker_poll_interval_seconds=bad)


def test_settings_use_the_documented_variable_names(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EMAIL_WORKER_IN_PROCESS_ENABLED", "true")
    monkeypatch.setenv("EMAIL_WORKER_POLL_INTERVAL_SECONDS", "60")
    settings = _settings()
    assert settings.email_worker_in_process_enabled is True
    assert settings.email_worker_poll_interval_seconds == 60


def test_production_refuses_the_loop() -> None:
    with pytest.raises(ValidationError, match="cannot be True in production"):
        _settings(app_env="production", email_worker_in_process_enabled=True)
    assert _settings(app_env="production").email_worker_in_process_enabled is False


@pytest.mark.parametrize("dev_mode", [True, False])
def test_the_flag_leaves_email_development_mode_alone(dev_mode: bool) -> None:
    settings = _settings(email_worker_in_process_enabled=True, email_dev_mode=dev_mode)
    assert settings.email_dev_mode is dev_mode


async def test_the_default_starts_no_task_and_no_engine() -> None:
    app = create_app(_settings())
    with patch.object(email_worker_loop, "process_outbox_batch", AsyncMock()) as batch:
        async with lifespan(app):
            await asyncio.sleep(0.01)
            assert _tasks() == []
            assert not hasattr(app.state, "database_engine")
    batch.assert_not_awaited()


async def test_startup_does_not_wait_for_the_first_poll(
    worker: _Worker, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(email_worker_loop, "INITIAL_DELAY_SECONDS", 60)
    async with asyncio.timeout(2):
        async with lifespan(worker.app):
            await asyncio.sleep(0.01)
            assert len(_tasks()) == 1
    # The shutdown did not wait for the delay either.
    worker.batch.assert_not_awaited()
    assert _tasks() == []


async def test_the_loop_survives_failures_and_reports_only_the_class(
    worker: _Worker, caplog: pytest.LogCaptureFixture
) -> None:
    worker.batch.side_effect = [OSError("pema@example.com secret"), SENT, *[EMPTY] * 10_000]
    with caplog.at_level(logging.INFO):
        async with lifespan(worker.app):
            await worker.calls(4)
            assert len(_tasks()) == 1
    assert _tasks() == []
    assert worker.alerts == ["EMAIL_WORKER_BATCH_FAILED"]
    assert "In-process email batch failed (OSError)" in caplog.text
    assert "pema@example.com" not in caplog.text
    assert worker.batch.await_args_list[-1].kwargs["batch_size"] == 1


async def test_a_failing_alert_does_not_stop_the_loop(
    worker: _Worker, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(_code: str) -> None:
        raise RuntimeError

    monkeypatch.setattr(email_worker_loop, "send_alert", broken)
    worker.batch.side_effect = OSError
    async with lifespan(worker.app):
        await worker.calls(3)


async def test_refused_credentials_end_the_cycle_with_an_alert(worker: _Worker) -> None:
    stop = asyncio.Event()
    worker.batch.return_value = REFUSED
    await email_worker_loop._run_cycle(AsyncMock(), worker.app.state.settings, stop)
    assert worker.batch.await_count == 1
    assert worker.alerts == ["EMAIL_PROVIDER_AUTH_FAILED"]


async def test_a_cycle_sends_at_most_one_batch(worker: _Worker) -> None:
    worker.batch.return_value = SENT
    settings = worker.app.state.settings
    await email_worker_loop._run_cycle(AsyncMock(), settings, asyncio.Event())
    assert worker.batch.await_count == settings.email_worker_batch_size


def _slow_batch(
    started: asyncio.Event, ended: list[str], seconds: float
) -> Callable[..., Awaitable[dict[str, int]]]:
    async def batch(**_: Any) -> dict[str, int]:
        started.set()
        try:
            await asyncio.sleep(seconds)
        except asyncio.CancelledError:
            ended.append("cancelled")
            raise
        ended.append("finished")
        return SENT

    return batch


async def _stop_during_a_send(app: FastAPI, worker: _Worker, seconds: float) -> list[str]:
    started, ended = asyncio.Event(), list[str]()
    worker.batch.side_effect = _slow_batch(started, ended, seconds)
    async with asyncio.timeout(5):
        async with lifespan(app):
            await started.wait()
    assert _tasks() == []
    return ended


async def test_shutdown_lets_the_current_email_finish(worker: _Worker) -> None:
    # Exactly one: the rest of the batch is left for the next start.
    assert await _stop_during_a_send(worker.app, worker, 0.05) == ["finished"]


async def test_shutdown_cancels_a_send_that_takes_too_long(
    worker: _Worker, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(email_worker_loop, "SHUTDOWN_GRACE_SECONDS", 0.02)
    assert await _stop_during_a_send(worker.app, worker, 60) == ["cancelled"]
