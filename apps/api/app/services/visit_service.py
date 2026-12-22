"""Business logic and transactional state machine for T-29 visit requests."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from fastapi import Response, status
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import RULE_VISIT_REQUESTS, enforce_scoped_rate_limit
from app.db.models import User, Visit
from app.db.repositories import visit_repo
from app.schemas.visit import (
    VisitAction,
    VisitCreateRequest,
    VisitEventResponse,
    VisitListResponse,
    VisitPatchRequest,
    VisitResponse,
    VisitStatus,
)
from app.services import notification_service

PRIVATE_NO_STORE = "private, no-store"
MAX_ADVANCE_DAYS = 30


@dataclass(frozen=True, slots=True)
class TransitionSpec:
    allowed_from: frozenset[VisitStatus]
    to_status: VisitStatus
    event_action: str


_TRANSITIONS: dict[tuple[str, VisitAction], TransitionSpec] = {
    ("tenant", "cancel"): TransitionSpec(
        allowed_from=frozenset({"pending", "reschedule_requested", "accepted", "confirmed"}),
        to_status="cancelled",
        event_action="cancel",
    ),
    ("tenant", "confirm-new-time"): TransitionSpec(
        allowed_from=frozenset({"reschedule_requested"}),
        to_status="confirmed",
        event_action="confirm_new_time",
    ),
    ("tenant", "tenant-confirm-completed"): TransitionSpec(
        allowed_from=frozenset({"accepted", "confirmed"}),
        to_status="completed",
        event_action="tenant_confirm_completed",
    ),
    ("owner", "accept"): TransitionSpec(
        allowed_from=frozenset({"pending"}),
        to_status="accepted",
        event_action="accept",
    ),
    ("owner", "reject"): TransitionSpec(
        allowed_from=frozenset({"pending"}),
        to_status="rejected",
        event_action="reject",
    ),
    ("owner", "propose-new-time"): TransitionSpec(
        allowed_from=frozenset({"pending"}),
        to_status="reschedule_requested",
        event_action="propose_new_time",
    ),
    ("owner", "cancel"): TransitionSpec(
        allowed_from=frozenset({"accepted", "confirmed"}),
        to_status="cancelled",
        event_action="cancel",
    ),
    ("owner", "mark-no-show"): TransitionSpec(
        allowed_from=frozenset({"accepted", "confirmed"}),
        to_status="no_show",
        event_action="mark_no_show",
    ),
}


def _private_error(
    *,
    code: str,
    message: str,
    status_code: int,
    fields: dict[str, str] | None = None,
) -> AppError:
    return AppError(
        code=code,
        message=message,
        status_code=status_code,
        fields=fields,
        headers={"Cache-Control": PRIVATE_NO_STORE},
    )


def visit_not_found() -> AppError:
    return _private_error(
        code="VISIT_NOT_FOUND",
        message="Visit request not found.",
        status_code=status.HTTP_404_NOT_FOUND,
    )


def _property_not_found() -> AppError:
    return _private_error(
        code="PROPERTY_NOT_FOUND",
        message="Property not found.",
        status_code=status.HTTP_404_NOT_FOUND,
    )


_NOT_YET_DUE_MESSAGES = {
    "mark-no-show": "Cannot mark no-show before the scheduled visit time has passed.",
    "tenant-confirm-completed": (
        "Cannot confirm the visit as completed before its scheduled time."
    ),
}


def _visit_not_yet_due(action: str) -> AppError:
    return _private_error(
        code="VISIT_NOT_YET_DUE",
        message=_NOT_YET_DUE_MESSAGES[action],
        status_code=status.HTTP_409_CONFLICT,
    )


def _is_rls_violation(exc: DBAPIError) -> bool:
    orig = getattr(exc, "orig", None)
    cause = getattr(orig, "__cause__", None)
    sqlstate = getattr(orig, "sqlstate", None) or getattr(cause, "sqlstate", None)
    return sqlstate == "42501"


def _is_active_visit_conflict(exc: IntegrityError) -> bool:
    orig = getattr(exc, "orig", None)
    constraint_name = getattr(orig, "constraint_name", None)
    if constraint_name == "uq_visits_active_tenant_property":
        return True
    return "uq_visits_active_tenant_property" in str(exc)


def _validate_schedule_window(dt: datetime, *, field_name: str, current_now: datetime) -> datetime:
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise _private_error(
            code="VALIDATION_ERROR",
            message="Datetime must include a timezone offset.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={field_name: "Datetime must include a timezone offset."},
        )
    utc_dt = dt.astimezone(UTC)
    if utc_dt <= current_now:
        raise _private_error(
            code="VALIDATION_ERROR",
            message="Visit time must be in the future.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={field_name: "Visit time must be in the future."},
        )
    if utc_dt > current_now + timedelta(days=MAX_ADVANCE_DAYS):
        raise _private_error(
            code="VALIDATION_ERROR",
            message=f"Visit time must be within {MAX_ADVANCE_DAYS} days.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={field_name: f"Visit time must be within {MAX_ADVANCE_DAYS} days."},
        )
    return utc_dt


def _build_visit_response(visit: Visit, detail: dict[str, Any]) -> VisitResponse:
    events = [
        VisitEventResponse(
            id=ev.id,
            actor_id=ev.actor_id,
            actor_role=ev.actor_role,
            action=ev.action,
            from_status=ev.from_status,
            to_status=ev.to_status,
            note=ev.note,
            scheduled_datetime=ev.scheduled_datetime,
            created_at=ev.created_at,
        )
        for ev in detail["events"]
    ]
    effective_dt = visit.proposed_datetime or visit.requested_datetime
    return VisitResponse(
        id=visit.id,
        property_id=visit.property_id,
        property_name=detail["property_name"],
        property_slug=detail["property_slug"],
        room_configuration_id=visit.room_configuration_id,
        room_sharing_type=detail["room_sharing_type"],
        tenant_id=visit.tenant_id,
        tenant_name=detail["tenant_name"],
        owner_phone=detail["owner_phone"],
        requested_datetime=visit.requested_datetime,
        proposed_datetime=visit.proposed_datetime,
        effective_scheduled_datetime=effective_dt,
        message=visit.message,
        status=visit.status,  # type: ignore[arg-type]
        owner_response_note=visit.owner_response_note,
        tenant_confirmed_completed_at=visit.tenant_confirmed_completed_at,
        created_at=visit.created_at,
        updated_at=visit.updated_at,
        events=events,
    )


async def create_visit(
    session: AsyncSession,
    *,
    tenant: User,
    payload: VisitCreateRequest,
    settings: Settings,
    response: Response | None = None,
    now: datetime | None = None,
) -> VisitResponse:
    """Create a pending visit request for an approved listing and log the initial event."""
    current_now = (now or datetime.now(UTC)).astimezone(UTC)
    requested_utc = _validate_schedule_window(
        payload.requested_datetime, field_name="requested_datetime", current_now=current_now
    )

    if not await visit_repo.is_publicly_visible_property(session, payload.property_id):
        raise _property_not_found()

    if payload.room_configuration_id is not None:
        if not await visit_repo.is_active_room_for_property(
            session, payload.property_id, payload.room_configuration_id
        ):
            raise _private_error(
                code="VALIDATION_ERROR",
                message="Selected room configuration is unavailable for this property.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                fields={
                    "room_configuration_id": (
                        "Selected room configuration is unavailable for this property."
                    )
                },
            )

    await enforce_scoped_rate_limit(
        namespace="visit",
        scope="user",
        raw_identifier=str(tenant.id),
        rule=RULE_VISIT_REQUESTS,
        settings=settings,
        response=response,
    )

    try:
        visit = await visit_repo.insert_visit(
            session,
            property_id=payload.property_id,
            room_configuration_id=payload.room_configuration_id,
            tenant_id=tenant.id,
            requested_datetime=requested_utc,
            message=payload.message,
        )
    except IntegrityError as exc:
        if _is_active_visit_conflict(exc):
            raise _private_error(
                code="VISIT_ALREADY_ACTIVE",
                message="You already have an active visit request for this property.",
                status_code=status.HTTP_409_CONFLICT,
            ) from None
        raise
    except DBAPIError as exc:
        if _is_rls_violation(exc):
            raise _property_not_found() from None
        raise

    await notification_service.notify_visit_requested(
        session,
        tenant_id=tenant.id,
        visit_id=visit.id,
        property_id=visit.property_id,
        scheduled_datetime=visit.requested_datetime,
        note=visit.message,
    )

    details = await visit_repo.fetch_visit_details_by_ids(session, [visit.id])
    return _build_visit_response(visit, details[visit.id])


async def list_visits(
    session: AsyncSession,
    *,
    status_filter: VisitStatus | None = None,
    limit: int = 50,
    offset: int = 0,
) -> VisitListResponse:
    """List visits visible to the caller from one consistent read snapshot."""
    visits, total = await visit_repo.list_visits(
        session, status_filter=status_filter, limit=limit, offset=offset
    )
    details = await visit_repo.fetch_visit_details_by_ids(session, [v.id for v in visits])
    items = [_build_visit_response(v, details[v.id]) for v in visits]
    return VisitListResponse(items=items, total=total)


async def transition_visit(
    session: AsyncSession,
    *,
    actor: User,
    visit_id: UUID,
    payload: VisitPatchRequest,
    now: datetime | None = None,
) -> VisitResponse:
    """Execute one serialized visit status transition.

    The 0011 `record_visit_event` trigger writes exactly one visit_events row for the change in
    the same transaction (D7); the service only binds the optional note.
    """
    current_now = (now or datetime.now(UTC)).astimezone(UTC)
    spec = _TRANSITIONS.get((actor.role, payload.action))
    if spec is None:
        raise _private_error(
            code="FORBIDDEN_ACTION",
            message="You are not permitted to perform this visit action.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    proposed_utc: datetime | None = None
    if payload.action == "propose-new-time":
        if payload.proposed_datetime is None:
            raise _private_error(
                code="VALIDATION_ERROR",
                message="A proposed datetime is required to suggest a new time.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                fields={"proposed_datetime": "Proposed datetime is required."},
            )
        proposed_utc = _validate_schedule_window(
            payload.proposed_datetime, field_name="proposed_datetime", current_now=current_now
        )
    elif payload.proposed_datetime is not None:
        raise _private_error(
            code="VALIDATION_ERROR",
            message="proposed_datetime is only allowed for propose-new-time.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"proposed_datetime": "Only allowed when proposing a new time."},
        )

    visit = await visit_repo.get_visit_for_update(session, visit_id)
    if visit is None:
        raise visit_not_found()

    if visit.status not in spec.allowed_from:
        raise _private_error(
            code="INVALID_VISIT_TRANSITION",
            message=f"Cannot {payload.action} a visit in '{visit.status}' status.",
            status_code=status.HTTP_409_CONFLICT,
        )

    if payload.action in _NOT_YET_DUE_MESSAGES:
        # D1/D6: the effective scheduled time is the confirmed rescheduled time when present,
        # otherwise the original requested time; both are timezone-aware UTC.
        effective_dt = visit.proposed_datetime or visit.requested_datetime
        if effective_dt > current_now:
            raise _visit_not_yet_due(payload.action)

    # Bind before mutating: `execute` autoflushes pending changes.
    await visit_repo.bind_visit_event_note(session, payload.note)
    visit.status = spec.to_status
    visit.updated_at = current_now

    if payload.action == "propose-new-time":
        visit.proposed_datetime = proposed_utc
    if actor.role == "owner" and payload.note is not None:
        visit.owner_response_note = payload.note
    if payload.action == "tenant-confirm-completed":
        visit.tenant_confirmed_completed_at = current_now

    try:
        await session.flush()
    except DBAPIError as exc:
        # The 0011 trigger re-checks D1/D6 against database time; map a boundary rejection
        # (application/database clock skew) to the same conflict rather than a 500.
        if payload.action in _NOT_YET_DUE_MESSAGES and _is_rls_violation(exc):
            raise _visit_not_yet_due(payload.action) from None
        raise

    effective_dt = visit.proposed_datetime or visit.requested_datetime
    await notification_service.notify_visit_transition(
        session,
        actor_id=actor.id,
        actor_role=actor.role,  # type: ignore[arg-type]
        event_action=spec.event_action,
        visit_id=visit.id,
        property_id=visit.property_id,
        tenant_id=visit.tenant_id,
        scheduled_datetime=effective_dt,
        updated_at=visit.updated_at,
        note=payload.note,
    )

    details = await visit_repo.fetch_visit_details_by_ids(session, [visit.id])
    return _build_visit_response(visit, details[visit.id])
