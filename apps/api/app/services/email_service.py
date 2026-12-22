"""Email service for outbox queueing, Brevo API integration, and dev mode simulation (T-09)."""

import html
import logging
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode, urlsplit, urlunsplit
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.db.models.email_outbox import EmailOutbox

logger = logging.getLogger(__name__)


class BrevoError(Exception):
    """Base exception for Brevo transactional email operations."""


class BrevoPermanentError(BrevoError):
    """Permanent error (e.g. HTTP 400 invalid payload, bad email address); do not retry."""


class BrevoAuthError(BrevoError):
    """Authentication error (e.g. HTTP 401 invalid API key); alert administrator."""


class BrevoTransientError(BrevoError):
    """Transient error (e.g. HTTP 429 rate limit, 5xx server error, network timeout); retry."""


def queue_email(
    session: AsyncSession,
    recipient: str,
    subject: str,
    html_content: str,
    text_content: str,
    recipient_name: str | None = None,
    tags: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
    send_after: datetime | None = None,
    max_attempts: int = 5,
) -> EmailOutbox:
    """Queue an email in the transactional outbox table.

    Does NOT commit the session so that email queueing is atomically bound to the
    enclosing business database transaction (e.g. signup, password reset).
    """
    clean_recipient = recipient.strip().lower()
    item = EmailOutbox(
        recipient=clean_recipient,
        recipient_name=recipient_name.strip() if recipient_name else None,
        subject=subject.strip(),
        html_content=html_content,
        text_content=text_content,
        tags=tags or [],
        status="queued",
        attempts=0,
        max_attempts=max_attempts,
        last_error=None,
        send_after=send_after or datetime.now(UTC),
        sent_at=None,
        delivered_at=None,
        failed_at=None,
        provider_message_id=None,
        metadata_payload=metadata,
    )
    session.add(item)
    return item


def build_verification_email(
    recipient_name: str | None,
    action_link: str,
) -> tuple[str, str, str]:
    """Generate subject, HTML content, and plaintext content for email verification.

    Contract:
    - Subject: Verify your DormioStay email address
    - Action link uses verified HTTPS app-link routes with Web fallback.
    - Single-use action link, 24-hour expiration notice.
    - No session token or sensitive credential ever placed in email.
    """
    display_name = recipient_name.strip() if recipient_name and recipient_name.strip() else "there"
    escaped_name = html.escape(display_name)
    escaped_link = html.escape(action_link, quote=True)
    subject = "Verify your DormioStay email address"

    text_content = f"""Hello {display_name},

Thank you for registering with DormioStay!

Please verify your email address by following this link:
{action_link}

This verification link is single-use and will expire in 24 hours.

If you did not create a DormioStay account, please ignore this email.

Best regards,
The DormioStay Team
"""

    html_content = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Verify your DormioStay email address</title>
  <style>
    body {{
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background-color: #f8fafc;
      margin: 0;
      padding: 24px;
      color: #1e293b;
    }}
    .container {{
      max-width: 560px;
      margin: 0 auto;
      background: #ffffff;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      padding: 32px;
    }}
    .logo {{ font-size: 24px; font-weight: bold; color: #0284c7; margin-bottom: 24px; }}
    .button {{
      display: inline-block;
      background-color: #0284c7;
      color: #ffffff !important;
      padding: 12px 24px;
      text-decoration: none;
      border-radius: 6px;
      font-weight: 600;
      margin: 20px 0;
    }}
    .footer {{
      margin-top: 32px;
      font-size: 13px;
      color: #64748b;
      border-top: 1px solid #e2e8f0;
      padding-top: 16px;
    }}
    .break-url {{ word-break: break-all; color: #0284c7; font-size: 13px; }}
  </style>
</head>
<body>
  <div class="container">
    <div class="logo">DormioStay</div>
    <h2>Verify your email address</h2>
    <p>Hello {escaped_name},</p>
    <p>Thank you for signing up with DormioStay!</p>
    <p>Please confirm your email address by clicking the button below:</p>
    <p style="text-align: center;">
      <a href="{escaped_link}" class="button" target="_blank" rel="noopener noreferrer">
        Verify Email Address
      </a>
    </p>
    <p>Or copy and paste this link into your browser or mobile app:</p>
    <p class="break-url"><a href="{escaped_link}">{escaped_link}</a></p>
    <p style="font-size: 13px; color: #64748b;">
      This link is single-use and will expire in 24 hours.
    </p>
    <div class="footer">
      <p>If you did not create a DormioStay account, you can safely ignore this email.</p>
      <p>&copy; 2026 DormioStay. All rights reserved.</p>
    </div>
  </div>
</body>
</html>"""

    return subject, html_content, text_content


def _build_action_link(settings: Settings, path: str, raw_token: str) -> str:
    """Construct a fixed-route HTTPS action link with the token in the URL fragment."""
    origin = urlsplit(str(settings.frontend_origin))
    if (
        origin.username is not None
        or origin.password is not None
        or origin.path not in ("", "/")
        or origin.query
        or origin.fragment
    ):
        raise ValueError("Action links require a bare frontend origin")
    return urlunsplit(("https", origin.netloc, path, "", urlencode({"token": raw_token})))


def queue_verification_email(
    session: AsyncSession,
    recipient: str,
    recipient_name: str | None,
    raw_token: str,
    settings: Settings,
    user_id: UUID | None = None,
) -> EmailOutbox:
    """Format and queue a verification email in the transactional outbox."""
    action_link = _build_action_link(settings, "/verify-email", raw_token)
    subject, html_content, text_content = build_verification_email(
        recipient_name=recipient_name,
        action_link=action_link,
    )
    metadata: dict[str, Any] = {
        "action": "email_verification",
    }
    if user_id is not None:
        metadata["user_id"] = str(user_id)

    return queue_email(
        session=session,
        recipient=recipient,
        subject=subject,
        html_content=html_content,
        text_content=text_content,
        recipient_name=recipient_name,
        tags=["auth", "verification"],
        metadata=metadata,
    )


def build_password_reset_email(
    recipient_name: str | None,
    action_link: str,
) -> tuple[str, str, str]:
    """Build subject, HTML, and text content for password reset email (T-11)."""
    display_name = recipient_name.strip() if recipient_name and recipient_name.strip() else "there"
    escaped_name = html.escape(display_name)
    escaped_link = html.escape(action_link, quote=True)
    subject = "Reset your DormioStay password"

    text_content = f"""Hello {display_name},

We received a request to reset your password for your DormioStay account.

To reset your password, please open the following link in your browser or mobile app:
{action_link}

This link is single-use and will expire in 30 minutes.

If you did not request a password reset, you can safely ignore this email.
Your password will not change until you access the link above and create a new one.

Best regards,
The DormioStay Team
"""

    html_content = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Reset your DormioStay password</title>
  <style>
    body {{
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background-color: #f8fafc;
      margin: 0;
      padding: 24px;
      color: #1e293b;
    }}
    .container {{
      max-width: 560px;
      margin: 0 auto;
      background: #ffffff;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      padding: 32px;
    }}
    .logo {{ font-size: 24px; font-weight: bold; color: #0284c7; margin-bottom: 24px; }}
    .button {{
      display: inline-block;
      background-color: #0284c7;
      color: #ffffff !important;
      padding: 12px 24px;
      text-decoration: none;
      border-radius: 6px;
      font-weight: 600;
      margin: 20px 0;
    }}
    .footer {{
      margin-top: 32px;
      font-size: 13px;
      color: #64748b;
      border-top: 1px solid #e2e8f0;
      padding-top: 16px;
    }}
    .break-url {{ word-break: break-all; color: #0284c7; font-size: 13px; }}
  </style>
</head>
<body>
  <div class="container">
    <div class="logo">DormioStay</div>
    <h2>Reset your password</h2>
    <p>Hello {escaped_name},</p>
    <p>We received a request to reset your password for your DormioStay account.</p>
    <p>Please click the button below to choose a new password:</p>
    <p style="text-align: center;">
      <a href="{escaped_link}" class="button" target="_blank" rel="noopener noreferrer">
        Reset Password
      </a>
    </p>
    <p>Or copy and paste this link into your browser or mobile app:</p>
    <p class="break-url"><a href="{escaped_link}">{escaped_link}</a></p>
    <p style="font-size: 13px; color: #64748b;">
      This link is single-use and will expire in 30 minutes.
    </p>
    <div class="footer">
      <p>If you did not request a password reset, you can safely ignore this email.</p>
      <p>Your password will not change until you access the link above and create a new one.</p>
      <p>&copy; 2026 DormioStay. All rights reserved.</p>
    </div>
  </div>
</body>
</html>"""

    return subject, html_content, text_content


def queue_password_reset_email(
    session: AsyncSession,
    recipient: str,
    recipient_name: str | None,
    raw_token: str,
    settings: Settings,
    user_id: UUID | None = None,
) -> EmailOutbox:
    """Format and queue a password reset email in the transactional outbox (T-11)."""
    action_link = _build_action_link(settings, "/reset-password", raw_token)
    subject, html_content, text_content = build_password_reset_email(
        recipient_name=recipient_name,
        action_link=action_link,
    )
    metadata: dict[str, Any] = {
        "action": "password_reset",
    }
    if user_id is not None:
        metadata["user_id"] = str(user_id)

    return queue_email(
        session=session,
        recipient=recipient,
        subject=subject,
        html_content=html_content,
        text_content=text_content,
        recipient_name=recipient_name,
        tags=["auth", "password_reset"],
        metadata=metadata,
    )


async def send_outbox_email(
    item: EmailOutbox,
    settings: Settings,
    client: httpx.AsyncClient | None = None,
) -> str:
    """Send an outbox email record via Brevo or simulated development dispatch.

    Returns the provider message ID.
    Updates outbox record fields in-place: status, provider_message_id, sent_at, last_error.

    Rules:
    - If in development mode (or no verified sender / api key is configured):
      Simulates dispatch, records admin-visible status, transitions to 'accepted_by_provider'.
      NEVER transitions to 'delivered' in dev mode without provider webhook confirmation.
    - If in live mode:
      Calls Brevo API POST /v3/smtp/email.
      201 Created -> transitions to 'accepted_by_provider' with messageId.
      400 Bad Request -> raises BrevoPermanentError.
      401 Unauthorized -> raises BrevoAuthError.
      429 / 5xx / Network -> raises BrevoTransientError.
    """
    now = datetime.now(UTC)

    # 1. Development Mode Simulation Fallback
    if settings.is_email_dev_mode:
        simulated_message_id = f"dev-{uuid4()}"
        dev_note = "[DEV MODE] Simulated dispatch - no verified sender or API key configured"
        logger.info("Simulated email dispatch for outbox item %s", item.id)
        item.status = "accepted_by_provider"
        item.provider_message_id = simulated_message_id
        item.sent_at = now
        item.last_error = dev_note
        return simulated_message_id

    # 2. Production / Live Brevo API Dispatch
    if not settings.brevo_api_key or not settings.brevo_api_key.strip():
        raise BrevoAuthError("BREVO_API_KEY is not configured for live email dispatch")

    if not settings.email_from_address or not settings.email_from_address.strip():
        raise BrevoPermanentError("EMAIL_FROM_ADDRESS is not configured for live email dispatch")

    headers = {
        "api-key": settings.brevo_api_key.strip(),
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    payload = {
        "sender": {
            "name": settings.email_from_name,
            "email": settings.email_from_address.strip(),
        },
        "to": [
            {
                "email": item.recipient,
                "name": item.recipient_name or item.recipient,
            }
        ],
        "subject": item.subject,
        "htmlContent": item.html_content,
        "textContent": item.text_content,
        "tags": item.tags or [],
    }

    own_client = False
    if client is None:
        client = httpx.AsyncClient(timeout=10.0)
        own_client = True

    try:
        response = await client.post(
            settings.brevo_api_url,
            headers=headers,
            json=payload,
        )
    except httpx.RequestError as exc:
        raise BrevoTransientError(f"Brevo network connection error: {type(exc).__name__}") from exc
    finally:
        if own_client:
            await client.aclose()

    if response.status_code == 201:
        try:
            body = response.json()
        except ValueError:
            body = None
        message_id = body.get("messageId") if isinstance(body, dict) else None
        if not isinstance(message_id, str) or not message_id.strip():
            raise BrevoPermanentError("Provider accepted request without a traceable message ID")

        item.status = "accepted_by_provider"
        item.provider_message_id = str(message_id)
        item.sent_at = now
        item.last_error = None
        return str(message_id)

    if response.status_code == 400:
        error_msg = "HTTP 400 Bad Request"
        logger.warning("Brevo permanent rejection for outbox item %s: %s", item.id, error_msg)
        raise BrevoPermanentError(error_msg)

    if response.status_code == 401:
        error_msg = "HTTP 401 Unauthorized"
        logger.error("Brevo API key unauthorized for outbox item %s: %s", item.id, error_msg)
        raise BrevoAuthError(error_msg)

    if response.status_code == 429 or response.status_code >= 500:
        error_msg = f"HTTP {response.status_code}"
        logger.warning("Brevo transient failure for outbox item %s: %s", item.id, error_msg)
        raise BrevoTransientError(error_msg)

    # Any other 4xx client errors are treated as permanent
    error_msg = f"HTTP {response.status_code} Client Error"
    logger.warning("Brevo client error for outbox item %s: %s", item.id, error_msg)
    raise BrevoPermanentError(error_msg)


def build_host_application_decision_email(
    *,
    recipient_name: str | None,
    decision: str,
    review_notes: str | None,
) -> tuple[str, str, str]:
    """Build subject, HTML, and plaintext bodies for host application review outcomes (T-17)."""
    display_name = recipient_name.strip() if recipient_name and recipient_name.strip() else "Owner"
    escaped_name = html.escape(display_name)
    notes_clean = review_notes.strip() if review_notes and review_notes.strip() else ""
    escaped_notes = html.escape(notes_clean)

    if decision == "approved":
        subject = "Your DormioStay host application is approved"
        headline = "Host application approved"
        summary = (
            "Your DormioStay host verification has been approved. "
            "You can now prepare and submit property listings."
        )
    elif decision == "needs_info":
        subject = "Action needed on your DormioStay host application"
        headline = "Additional information requested"
        summary = (
            "An administrator requested updates or additional verification details "
            "before approving your host application."
        )
    else:
        subject = "Update on your DormioStay host application"
        headline = "Host application rejected"
        summary = (
            "Your host application was not approved at this time. "
            "You may update your details or documents and resubmit."
        )

    notes_text = f"\nReviewer notes: {notes_clean}\n" if notes_clean else ""
    notes_html = f"<p><strong>Reviewer notes:</strong> {escaped_notes}</p>" if notes_clean else ""

    text_content = (
        f"Hello {display_name},\n\n{summary}\n{notes_text}\n"
        "Sign in to DormioStay to view your application status.\n\n"
        "DormioStay Trust & Safety"
    )
    html_content = (
        f"<p>Hello {escaped_name},</p>"
        f"<h2>{html.escape(headline)}</h2>"
        f"<p>{html.escape(summary)}</p>"
        f"{notes_html}"
        "<p>Sign in to DormioStay to view your application status.</p>"
        "<p>DormioStay Trust &amp; Safety</p>"
    )
    return subject, html_content, text_content


def build_account_status_email(*, role: str, action: str, reason: str) -> tuple[str, str, str]:
    """Build bodies for a Tenant or Owner suspension/reactivation (T-17, T-32).

    `reason` is the user-facing reason; callers never pass an internal note or a report.
    """
    greeting = "Hello Owner," if role == "owner" else "Hello,"
    account = f"DormioStay {'owner' if role == 'owner' else 'student'} account"
    clean_reason = reason.strip()

    if action == "suspend":
        subject = f"Your {account} has been suspended"
        summary = f"Your {account} has been suspended and active sessions have been revoked."
    else:
        subject = f"Your {account} has been reactivated"
        summary = f"Your {account} has been reactivated. You may sign in again."

    text_content = f"{greeting}\n\n{summary}\n\nReason: {clean_reason}\n\nDormioStay Trust & Safety"
    html_content = (
        f"<p>{greeting}</p>"
        f"<h2>{html.escape(subject)}</h2>"
        f"<p>{html.escape(summary)}</p>"
        f"<p><strong>Reason:</strong> {html.escape(clean_reason)}</p>"
        "<p>DormioStay Trust &amp; Safety</p>"
    )
    return subject, html_content, text_content


def build_property_moderation_email(
    *,
    recipient_name: str | None,
    property_name: str,
    decision: str,
    notes: str | None,
) -> tuple[str, str, str]:
    """Build subject, HTML, and plaintext bodies for property moderation outcomes (T-22)."""
    display_name = recipient_name.strip() if recipient_name and recipient_name.strip() else "Owner"
    escaped_name = html.escape(display_name)
    clean_prop = property_name.strip() or "your property"
    escaped_prop = html.escape(clean_prop)
    clean_notes = notes.strip() if notes and notes.strip() else ""
    escaped_notes = html.escape(clean_notes)

    if decision == "approved":
        subject = f"Your DormioStay listing '{clean_prop}' is approved"
        headline = "Listing approved and published"
        summary = (
            f"Your property listing '{clean_prop}' has been approved by our moderation team "
            "and is now visible to students on DormioStay."
        )
    elif decision == "changes_requested":
        subject = f"Changes requested for your DormioStay listing '{clean_prop}'"
        headline = "Listing changes requested"
        summary = (
            f"Our moderation team requested updates to '{clean_prop}' before it can be approved."
        )
    elif decision == "rejected":
        subject = f"Update on your DormioStay listing '{clean_prop}'"
        headline = "Listing not approved"
        summary = (
            f"Your property listing '{clean_prop}' was not approved. "
            "This decision closes the listing to further edits and submission."
        )
    elif decision in {"verification_award", "verification_remove"}:
        change = "awarded" if decision == "verification_award" else "removed"
        headline = f"Verified badge {change}"
        subject = f"{headline} for your DormioStay listing"
        summary = f"The Verified badge for '{clean_prop}' has been {change}."
    elif decision == "restored":
        subject = f"Your DormioStay listing '{clean_prop}' can be edited again"
        headline = "Listing suspension lifted"
        summary = (
            f"The suspension of '{clean_prop}' has been lifted. It is not public yet: "
            "make the changes below and submit it for review."
        )
    else:
        subject = f"Your DormioStay listing '{clean_prop}' has been suspended"
        headline = "Listing suspended"
        summary = (
            f"Your property listing '{clean_prop}' has been suspended "
            "and removed from public search."
        )

    notes_text = f"\nModerator feedback: {clean_notes}\n" if clean_notes else ""
    notes_html = (
        f"<p><strong>Moderator feedback:</strong> {escaped_notes}</p>" if clean_notes else ""
    )

    text_content = (
        f"Hello {display_name},\n\n{summary}\n{notes_text}\n"
        "Sign in to DormioStay Owner Studio to view your listing.\n\n"
        "DormioStay Trust & Safety"
    )
    html_content = (
        f"<p>Hello {escaped_name},</p>"
        f"<h2>{html.escape(headline)}</h2>"
        f"<p>{html.escape(summary)}</p>"
        f"{notes_html}"
        f"<p>Listing: <strong>{escaped_prop}</strong></p>"
        "<p>Sign in to DormioStay Owner Studio to view your listing.</p>"
        "<p>DormioStay Trust &amp; Safety</p>"
    )
    return subject, html_content, text_content


_IST = ZoneInfo("Asia/Kolkata")


def _format_ist_datetime(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.astimezone(_IST).strftime("%d %b %Y, %I:%M %p IST")


def build_visit_notification_email(
    *,
    recipient_name: str | None,
    recipient_role: str,
    event: str,
    property_name: str | None,
    is_tenant_visible: bool,
    scheduled_datetime: datetime | None = None,
    note: str | None = None,
) -> tuple[str, str, str]:
    """Build subject, HTML, and plaintext bodies for T-31 visit event emails.

    PR #55 guardrail: for tenant-facing emails, include the listing name only when
    `is_tenant_visible` is True (listing approved and owner eligible/not suspended).
    Otherwise use generic wording with no listing name or slug.
    """
    fallback_name = "Owner" if recipient_role == "owner" else "there"
    display_name = (
        recipient_name.strip() if recipient_name and recipient_name.strip() else fallback_name
    )
    escaped_name = html.escape(display_name)

    can_show_property = recipient_role == "owner" or is_tenant_visible
    clean_prop = (
        property_name.strip()
        if can_show_property and property_name and property_name.strip()
        else None
    )
    prop_phrase = f"'{clean_prop}'" if clean_prop else "a property you requested to visit"
    escaped_prop_phrase = html.escape(prop_phrase)

    ist_str = _format_ist_datetime(scheduled_datetime)
    clean_note = note.strip() if note and note.strip() else ""
    escaped_note = html.escape(clean_note)

    if event == "visit_requested":
        subject = f"New visit request for {clean_prop or 'your DormioStay listing'}"
        headline = "New visit request received"
        summary = f"A student has requested a visit to {prop_phrase}."
        cta_target = "Owner Studio"
    elif event == "visit_accepted":
        subject = (
            f"Visit accepted for {clean_prop}"
            if clean_prop
            else "Your DormioStay visit request was accepted"
        )
        headline = "Visit request accepted"
        summary = f"Your visit request for {prop_phrase} has been accepted."
        cta_target = "DormioStay Visits"
    elif event == "visit_rejected":
        subject = (
            f"Visit update for {clean_prop}"
            if clean_prop
            else "Update on your DormioStay visit request"
        )
        headline = "Visit request declined"
        summary = f"Your visit request for {prop_phrase} could not be accommodated."
        cta_target = "DormioStay Visits"
    elif event == "visit_rescheduled":
        subject = (
            f"New visit time proposed for {clean_prop}"
            if clean_prop
            else "New visit time proposed on DormioStay"
        )
        headline = "New visit time proposed"
        summary = (
            f"The host proposed a new visit time for {prop_phrase}. "
            "Please confirm or cancel the proposed time in DormioStay."
        )
        cta_target = "DormioStay Visits"
    else:
        subject = (
            f"Visit cancelled for {clean_prop}"
            if clean_prop
            else "A DormioStay visit was cancelled"
        )
        headline = "Visit cancelled"
        if recipient_role == "owner":
            summary = (
                f"A scheduled visit for {clean_prop or 'your listing'} "
                "was cancelled by the student."
            )
            cta_target = "Owner Studio"
        else:
            summary = f"Your visit for {prop_phrase} was cancelled by the host."
            cta_target = "DormioStay Visits"

    time_text = f"\nScheduled time: {ist_str}\n" if ist_str else ""
    time_html = f"<p><strong>Scheduled time:</strong> {html.escape(ist_str)}</p>" if ist_str else ""
    note_text = f"\nNote: {clean_note}\n" if clean_note else ""
    note_html = f"<p><strong>Note:</strong> {escaped_note}</p>" if clean_note else ""

    text_content = (
        f"Hello {display_name},\n\n{summary}\n{time_text}{note_text}\n"
        f"Sign in to {cta_target} to view details.\n\n"
        "DormioStay"
    )
    html_content = (
        f"<p>Hello {escaped_name},</p>"
        f"<h2>{html.escape(headline)}</h2>"
        f"<p>{html.escape(summary)}</p>"
        f"{time_html}"
        f"{note_html}"
        f"<p>Listing: <strong>{escaped_prop_phrase}</strong></p>"
        f"<p>Sign in to {html.escape(cta_target)} to view details.</p>"
        "<p>DormioStay</p>"
    )
    return subject, html_content, text_content
