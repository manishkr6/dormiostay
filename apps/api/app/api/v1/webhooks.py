"""Brevo transactional email webhook endpoint for delivery and failure events (T-09)."""

import hmac
import logging
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
from app.db.models.email_outbox import EmailOutbox
from app.db.session import get_session_factory, worker_transaction
from app.schemas.email import BrevoWebhookResponse

logger = logging.getLogger(__name__)

router = APIRouter()

BREVO_FAILURE_EVENTS = frozenset(
    {
        "bounce",
        "hard_bounce",
        "soft_bounce",
        "blocked",
        "spam",
        "invalid_email",
        "error",
    }
)


def _event_time(event: dict[str, Any], *, received_at: datetime) -> datetime:
    """When the event happened, in UTC, and never later than `received_at`.

    Brevo's `date` usually has no offset and is in the time zone of the Brevo account, so the Unix
    seconds in `ts_event` and `ts` come first. `ts_epoch` is the time of sending, not of the event.
    An unusable value is skipped, never refused: Brevo does not repeat an event refused with a 4xx.
    """
    for field in ("ts_event", "ts"):
        seconds = event.get(field)
        if type(seconds) is int and seconds > 0:
            try:
                return min(datetime.fromtimestamp(seconds, UTC), received_at)
            except (OverflowError, OSError, ValueError):
                continue
    date = event.get("date")
    if isinstance(date, str):
        try:
            parsed = datetime.fromisoformat(date)
            if parsed.utcoffset() is not None:
                return min(parsed.astimezone(UTC), received_at)
        except (OverflowError, ValueError):
            pass
    return received_at


def verify_webhook_secret(
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    token: str | None = Query(default=None),
    secret: str | None = Query(default=None),
    x_webhook_secret: str | None = Header(default=None, alias="X-Webhook-Secret"),
    x_brevo_webhook_secret: str | None = Header(default=None, alias="X-Brevo-Webhook-Secret"),
    authorization: str | None = Header(default=None),
) -> None:
    """Verify incoming webhook authenticity using constant-time secret comparison."""
    active_settings = getattr(request.app.state, "settings", None) or settings
    configured_secret = active_settings.brevo_webhook_secret

    candidate_token: str | None = None
    if x_webhook_secret and x_webhook_secret.strip():
        candidate_token = x_webhook_secret.strip()
    elif x_brevo_webhook_secret and x_brevo_webhook_secret.strip():
        candidate_token = x_brevo_webhook_secret.strip()
    elif authorization:
        parts = authorization.split(" ", 1)
        if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
            candidate_token = parts[1].strip()
    elif token and token.strip():
        candidate_token = token.strip()
    elif secret and secret.strip():
        candidate_token = secret.strip()

    if configured_secret and configured_secret.strip():
        expected = configured_secret.strip()
        if not candidate_token or not hmac.compare_digest(
            candidate_token.encode(), expected.encode()
        ):
            logger.warning("Rejected Brevo webhook request with invalid or missing secret")
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="INVALID_WEBHOOK_SECRET",
            )
    else:
        logger.error(
            "Brevo webhook received but BREVO_WEBHOOK_SECRET is not configured in %s",
            active_settings.app_env,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="WEBHOOK_SECRET_NOT_CONFIGURED",
        )


async def webhook_session(
    factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> AsyncIterator[AsyncSession]:
    async with worker_transaction(factory) as session:
        yield session


@router.post(
    "/brevo",
    response_model=BrevoWebhookResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(verify_webhook_secret)],
    summary="Brevo transactional email delivery event webhook",
)
async def brevo_webhook_handler(
    request: Request,
    db: Annotated[AsyncSession, Depends(webhook_session)],
) -> BrevoWebhookResponse:
    """Receive Brevo delivery and failure events idempotently without terminal-state regression."""
    try:
        raw_body = await request.json()
    except Exception as exc:
        logger.warning("Invalid JSON body received in Brevo webhook: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="INVALID_JSON_BODY",
        ) from exc

    events: list[dict[str, Any]]
    if isinstance(raw_body, list):
        events = [e for e in raw_body if isinstance(e, dict)]
    elif isinstance(raw_body, dict):
        events = [raw_body]
    else:
        return BrevoWebhookResponse(status="ok", processed=0)

    processed_count = 0
    now = datetime.now(UTC)

    for ev in events:
        event_name = str(ev.get("event") or "").strip().lower()
        raw_msg_id = ev.get("message-id") or ev.get("message_id") or ev.get("messageId")

        if not raw_msg_id or not event_name:
            continue

        raw_msg_id_str = str(raw_msg_id).strip()
        clean_msg_id = raw_msg_id_str.strip("<>")
        bracketed_msg_id = f"<{clean_msg_id}>"

        event_dt = _event_time(ev, received_at=now)

        stmt = select(EmailOutbox).where(
            or_(
                EmailOutbox.provider_message_id == raw_msg_id_str,
                EmailOutbox.provider_message_id == clean_msg_id,
                EmailOutbox.provider_message_id == bracketed_msg_id,
            )
        )
        result = await db.execute(stmt.with_for_update())
        outbox_item = result.scalars().first()

        if not outbox_item:
            logger.info("Brevo webhook received for unknown messageId (event=%s)", event_name)
            continue

        # Idempotent / out-of-order protection: terminal states cannot regress or replay
        if outbox_item.status not in {"accepted_by_provider", "sending"}:
            logger.info(
                "Ignoring duplicate/out-of-order Brevo webhook event=%s for terminal item %s (%s)",
                event_name,
                outbox_item.id,
                outbox_item.status,
            )
            continue

        if event_name == "delivered":
            outbox_item.status = "delivered"
            outbox_item.delivered_at = event_dt
            outbox_item.last_error = None
            processed_count += 1
            logger.info("Outbox item %s marked 'delivered' by Brevo webhook", outbox_item.id)

        elif event_name in BREVO_FAILURE_EVENTS:
            reason = ev.get("reason") or ev.get("description") or f"Event: {event_name}"
            outbox_item.status = "failed"
            outbox_item.failed_at = event_dt
            outbox_item.last_error = f"Brevo delivery failure: {event_name} ({reason})"
            processed_count += 1
            logger.warning(
                "Outbox item %s marked 'failed' by Brevo webhook (%s)",
                outbox_item.id,
                event_name,
            )

    return BrevoWebhookResponse(status="ok", processed=processed_count)
