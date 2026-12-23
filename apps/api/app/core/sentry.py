"""Optional Sentry initialisation and fixed-text operational alerts."""

from __future__ import annotations

import logging
import re
import threading
import time
from typing import TYPE_CHECKING

import sentry_sdk

if TYPE_CHECKING:
    from sentry_sdk._types import Event, Hint

from app.core.config import Settings

# The only alerts besides "Application error". The text is fixed, so no event can carry a value.
ALERT_MESSAGES = {
    "RATE_LIMIT_REDIS_FALLBACK": "Redis is unavailable; stricter in-memory rate limits are active",
    "EMAIL_WORKER_BATCH_FAILED": "The email worker could not process a batch",
    "EMAIL_PROVIDER_AUTH_FAILED": "The email provider rejected the worker's credentials",
}
# Each process repeats an alert at most once an hour. An outage writes a log line per request, and
# one alert per request would use up the monthly Sentry quota.
ALERT_INTERVAL_SECONDS = 60 * 60

_REDIS_DEGRADED_CODES = frozenset(
    {
        "RATE_LIMIT_REDIS_UNCONFIGURED",
        "RATE_LIMIT_REDIS_INIT_FAILED",
        "RATE_LIMIT_REDIS_FALLBACK",
    }
)
_alert_lock = threading.Lock()
_last_alert: dict[str, float] = {}


def sanitize_event(event: Event, hint: Hint) -> Event:
    """Allowlist only safe diagnostics; discard exceptions, requests and breadcrumbs."""
    safe: Event = {
        "level": "error",
        "message": "Application error",
        "tags": {"code": "INTERNAL_SERVER_ERROR"},
    }
    # The SDK's own random ID. Without it the SDK raises KeyError and sends nothing at all.
    event_id = event.get("event_id")
    if isinstance(event_id, str) and re.fullmatch(r"[0-9a-f]{32}", event_id):
        safe["event_id"] = event_id
    tags = event.get("tags", {})
    code = tags.get("code")
    if isinstance(code, str) and code in ALERT_MESSAGES:
        safe["message"] = ALERT_MESSAGES[code]
        safe["tags"] = {"code": code}
        return safe
    request_id = tags.get("request_id")
    if isinstance(request_id, str) and re.fullmatch(r"[0-9a-f-]{36}", request_id):
        safe["tags"] = {"code": "INTERNAL_SERVER_ERROR", "request_id": request_id}
    return safe


def send_alert(code: str) -> bool:
    """Send one fixed alert, at most once an hour. Does nothing when Sentry is not configured."""
    message = ALERT_MESSAGES[code]
    if not sentry_sdk.get_client().is_active():
        return False
    now = time.monotonic()
    with _alert_lock:
        last = _last_alert.get(code)
        if last is not None and now - last < ALERT_INTERVAL_SECONDS:
            return False
        _last_alert[code] = now
    with sentry_sdk.new_scope() as scope:
        scope.set_tag("code", code)
        sentry_sdk.capture_message(message, level="error")
    return True


class RedisFallbackAlertHandler(logging.Handler):
    """Turn the rate limiter's own "Redis is degraded" log events into one throttled alert."""

    def emit(self, record: logging.LogRecord) -> None:
        if getattr(record, "event_code", None) not in _REDIS_DEGRADED_CODES:
            return
        try:
            send_alert("RATE_LIMIT_REDIS_FALLBACK")
        except Exception:
            # Reporting must never break the request that is being rate limited, and the logging
            # module's own error output would print the record.
            pass


def initialise_sentry(settings: Settings) -> None:
    """Initialise Sentry only when a server-side DSN is configured."""

    if not settings.sentry_dsn:
        return
    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.app_env,
        send_default_pii=False,
        traces_sample_rate=0.0,
        default_integrations=False,
        auto_enabling_integrations=False,
        include_local_variables=False,
        max_request_body_size="never",
        before_send=sanitize_event,
    )
    limiter = logging.getLogger("app.core.rate_limit")
    if not any(isinstance(handler, RedisFallbackAlertHandler) for handler in limiter.handlers):
        limiter.addHandler(RedisFallbackAlertHandler(level=logging.WARNING))
