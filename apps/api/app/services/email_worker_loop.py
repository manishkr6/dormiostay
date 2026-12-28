"""Opt-in email worker inside the API process, for a single staging instance.

It polls the outbox with the same `process_outbox_batch` as `scripts/worker.py`. Production uses a
cron job or a dedicated worker instead: `Settings` refuses this loop there.
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.sentry import send_alert
from app.services.email_worker import process_outbox_batch

logger = logging.getLogger(__name__)

# Lets the server answer its first health checks before the first poll.
INITIAL_DELAY_SECONDS = 3.0
# Longer than the provider's 10-second timeout, and shorter than Render's 30-second shutdown limit.
SHUTDOWN_GRACE_SECONDS = 15.0


def _alert(code: str) -> None:
    try:
        send_alert(code)
    except Exception:
        # Reporting must never stop the loop.
        logger.error("Email worker alert failed", extra={"event_code": "EMAIL_WORKER_ALERT_FAILED"})


async def _stopped_within(stop: asyncio.Event, seconds: float) -> bool:
    try:
        await asyncio.wait_for(stop.wait(), timeout=seconds)
    except TimeoutError:
        return False
    return True


async def _run_cycle(
    session_factory: async_sessionmaker[AsyncSession], settings: Settings, stop: asyncio.Event
) -> None:
    """Send up to one batch, one email per call, so that a shutdown can stop between emails."""
    processed = 0
    async with httpx.AsyncClient(timeout=10.0) as client:
        while processed < settings.email_worker_batch_size and not stop.is_set():
            stats = await process_outbox_batch(
                session_factory=session_factory, settings=settings, batch_size=1, client=client
            )
            if stats["processed"] == 0:
                break
            processed += stats["processed"]
            if stats["auth_error"]:
                # The email stays queued. Every other one would be refused too.
                _alert("EMAIL_PROVIDER_AUTH_FAILED")
                break
    if processed:
        logger.info(
            "In-process email worker handled %d items",
            processed,
            extra={"event_code": "EMAIL_WORKER_BATCH_PROCESSED"},
        )


async def run_email_worker_loop(
    session_factory: async_sessionmaker[AsyncSession], settings: Settings, stop: asyncio.Event
) -> None:
    """Poll until `stop` is set. A failed cycle is reported and tried again after the interval."""
    if await _stopped_within(stop, INITIAL_DELAY_SECONDS):
        return
    while True:
        try:
            await _run_cycle(session_factory, settings, stop)
        except Exception as exc:
            # The class name only: a driver or provider message can hold private data.
            logger.error(
                "In-process email batch failed (%s)",
                type(exc).__name__,
                extra={"event_code": "EMAIL_WORKER_BATCH_FAILED"},
            )
            _alert("EMAIL_WORKER_BATCH_FAILED")
        if await _stopped_within(stop, settings.email_worker_poll_interval_seconds):
            return


@asynccontextmanager
async def in_process_email_worker(
    session_factory: async_sessionmaker[AsyncSession], settings: Settings
) -> AsyncIterator[None]:
    """Run the loop in the background while the context is open."""
    logger.info("In-process email worker started", extra={"event_code": "EMAIL_WORKER_STARTED"})
    if settings.is_email_dev_mode:
        logger.warning(
            "Email development mode: queued emails are marked as accepted but never sent",
            extra={"event_code": "EMAIL_WORKER_SIMULATED_SENDS"},
        )
    stop = asyncio.Event()
    task = asyncio.create_task(
        run_email_worker_loop(session_factory, settings, stop), name="in-process-email-worker"
    )
    try:
        yield
    finally:
        # Cancelling during a send would roll back an email that the provider may have accepted, and
        # it would be sent again. So the current email may finish first.
        stop.set()
        try:
            await asyncio.wait({task}, timeout=SHUTDOWN_GRACE_SECONDS)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        logger.info("In-process email worker stopped", extra={"event_code": "EMAIL_WORKER_STOPPED"})
