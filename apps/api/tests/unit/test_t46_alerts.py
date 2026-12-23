"""T-46 operational alerts: fixed text, throttled, without personal data, and silent by default."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
import sentry_sdk
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl
from sentry_sdk.envelope import Envelope
from sentry_sdk.transport import Transport

from app.core import sentry
from app.core.config import Settings
from app.core.rate_limit import (
    RULE_LOGIN_EMAIL,
    clear_in_memory_rate_limits_sync,
    evaluate_rate_limit,
    make_rate_limit_key,
)
from app.core.sentry import (
    ALERT_INTERVAL_SECONDS,
    ALERT_MESSAGES,
    RedisFallbackAlertHandler,
    initialise_sentry,
    sanitize_event,
    send_alert,
)
from app.main import create_app
from scripts import worker

pytestmark = pytest.mark.anyio

_PRIVATE = ("student@example.test", "Pema-Lhamo", "redis-secret-46", "otp-482913", "reset-token-46")
_LIMITER = logging.getLogger("app.core.rate_limit")


def _settings(**changes: Any) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="staging",
        database_url="postgresql+asyncpg://u:p@localhost:5432/db",
        frontend_origin=AnyHttpUrl("https://web.example.test"),
        rate_limit_enabled=True,
        **changes,
    )


def _stop_sentry() -> None:
    sentry_sdk.get_global_scope().set_client(None)
    for handler in list(_LIMITER.handlers):
        if isinstance(handler, RedisFallbackAlertHandler):
            _LIMITER.removeHandler(handler)
    sentry._last_alert.clear()


@pytest.fixture
def sent() -> Iterator[list[Envelope]]:
    """Run the real Sentry client with the production options, and keep what it would transmit."""
    envelopes: list[Envelope] = []

    class Recorder(Transport):
        def capture_envelope(self, envelope: Envelope) -> None:
            envelopes.append(envelope)

    real_init = sentry_sdk.init
    _stop_sentry()
    with patch.object(
        sentry_sdk, "init", lambda **options: real_init(**options, transport=Recorder)
    ):
        initialise_sentry(_settings(sentry_dsn="https://public@example.invalid/1"))
    yield envelopes
    _stop_sentry()


def _events(envelopes: list[Envelope]) -> list[Any]:
    return [event for envelope in envelopes if (event := envelope.get_event()) is not None]


def _assert_no_private_data(envelopes: list[Envelope]) -> None:
    data = b"".join(envelope.serialize() for envelope in envelopes).decode()
    assert data and not [value for value in _PRIVATE if value in data]


async def test_redis_outage_sends_one_alert_an_hour_without_personal_data(
    sent: list[Envelope],
) -> None:
    settings = _settings(redis_url="redis://user:redis-secret-46@127.0.0.1:6399/15")
    clock = SimpleNamespace(now=1000.0)
    clock.monotonic = lambda: clock.now

    async def requests(count: int) -> None:
        for _ in range(count):
            key = make_rate_limit_key("login", "email", "student@example.test")
            assert (await evaluate_rate_limit(key, RULE_LOGIN_EMAIL, settings)).is_fallback

    clear_in_memory_rate_limits_sync()
    with patch.object(sentry, "time", clock):
        await requests(4)
        assert len(sent) == 1
        clock.now += ALERT_INTERVAL_SECONDS - 1
        await requests(1)
        assert len(sent) == 1
        clock.now += 1
        await requests(2)
        assert len(sent) == 2
    code = "RATE_LIMIT_REDIS_FALLBACK"
    for event in _events(sent):
        assert (event["message"], event["tags"]) == (ALERT_MESSAGES[code], {"code": code})
    _assert_no_private_data(sent)


def test_an_unexpected_api_error_is_delivered_without_its_details(sent: list[Envelope]) -> None:
    app = create_app(_settings())

    @app.get("/broken")
    async def broken() -> None:
        raise RuntimeError(" ".join(_PRIVATE))

    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/broken?email=student@example.test")
    assert response.json()["error"]["code"] == "INTERNAL_SERVER_ERROR"
    (event,) = _events(sent)
    assert event["message"] == "Application error"
    assert event["tags"] == {
        "code": "INTERNAL_SERVER_ERROR",
        "request_id": response.json()["error"]["request_id"],
    }
    _assert_no_private_data(sent)


def test_only_the_limiters_degraded_events_raise_the_alert(sent: list[Envelope]) -> None:
    _LIMITER.warning("student@example.test")
    _LIMITER.warning("close", extra={"event_code": "REDIS_CLOSE_FAILED"})
    logging.getLogger("app.other").warning("x", extra={"event_code": "RATE_LIMIT_REDIS_FALLBACK"})
    assert sent == []
    _LIMITER.warning(
        "otp-482913 %s", "reset-token-46", extra={"event_code": "RATE_LIMIT_REDIS_INIT_FAILED"}
    )
    assert len(sent) == 1
    _assert_no_private_data(sent)


def test_a_failing_alert_never_reaches_the_rate_limited_request(
    sent: list[Envelope], capsys: pytest.CaptureFixture[str]
) -> None:
    with patch.object(sentry, "send_alert", side_effect=RuntimeError("redis-secret-46")):
        _LIMITER.warning("x", extra={"event_code": "RATE_LIMIT_REDIS_FALLBACK"})
    assert "redis-secret-46" not in capsys.readouterr().err


def test_an_alert_code_cannot_carry_other_event_data() -> None:
    for code in ALERT_MESSAGES:
        event: Any = {
            "message": "student@example.test",
            "tags": {"code": code, "email": "student@example.test"},
            "extra": {"otp": "otp-482913"},
            "user": {"email": "student@example.test"},
        }
        assert sanitize_event(event, {}) == {
            "level": "error",
            "message": ALERT_MESSAGES[code],
            "tags": {"code": code},
        }
    unknown: Any = {"message": "x", "tags": {"code": "student@example.test"}}
    assert sanitize_event(unknown, {})["tags"] == {"code": "INTERNAL_SERVER_ERROR"}


def test_alerts_do_nothing_without_a_dsn() -> None:
    _stop_sentry()
    initialise_sentry(_settings())
    assert not sentry_sdk.get_client().is_active()
    assert not [h for h in _LIMITER.handlers if isinstance(h, RedisFallbackAlertHandler)]
    assert send_alert("RATE_LIMIT_REDIS_FALLBACK") is False
    assert sentry._last_alert == {}  # a later real alert is not suppressed


def test_repeated_initialisation_keeps_one_handler(sent: list[Envelope]) -> None:
    with patch.object(sentry_sdk, "init"):
        initialise_sentry(_settings(sentry_dsn="https://public@example.invalid/1"))
    handlers = [h for h in _LIMITER.handlers if isinstance(h, RedisFallbackAlertHandler)]
    assert len(handlers) == 1


_STATS = {"processed": 1, "accepted": 0, "retried": 0, "failed": 0, "auth_error": 0}


@pytest.mark.parametrize(
    ("batch", "code", "status"),
    [
        (
            {"side_effect": RuntimeError(" ".join(_PRIVATE))},
            "EMAIL_WORKER_BATCH_FAILED",
            1,
        ),
        ({"return_value": {**_STATS, "auth_error": 1}}, "EMAIL_PROVIDER_AUTH_FAILED", 0),
        ({"return_value": {**_STATS, "accepted": 1}}, None, 0),
    ],
)
async def test_worker_reports_failures_without_personal_data(
    sent: list[Envelope], batch: dict[str, Any], code: str | None, status: int
) -> None:
    with (
        patch.object(worker, "process_outbox_batch", AsyncMock(**batch)),
        patch.object(worker, "GracefulKiller", lambda: SimpleNamespace(kill_now=False)),
    ):
        assert await worker.run_worker(_settings(), once=True) == status
    events = _events(sent)
    assert [event["tags"] for event in events] == ([{"code": code}] if code else [])
    if code:
        assert events[0]["message"] == ALERT_MESSAGES[code]
        _assert_no_private_data(sent)


def test_worker_starts_sentry_before_work_and_flushes_before_exit() -> None:
    order: list[str] = []
    settings = _settings()

    async def run(**_: Any) -> int:
        order.append("run")
        return 0

    with (
        patch("sys.argv", ["worker.py", "--once"]),
        patch.object(worker, "configure_logging"),
        patch.object(worker, "get_settings", return_value=settings),
        patch.object(worker, "initialise_sentry", lambda value: order.append("sentry")),
        patch.object(worker, "run_worker", run),
        patch.object(sentry_sdk, "flush", lambda timeout: order.append("flush")),
        pytest.raises(SystemExit) as stopped,
    ):
        worker.main()
    assert (stopped.value.code, order) == (0, ["sentry", "run", "flush"])
