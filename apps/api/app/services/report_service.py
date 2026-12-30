"""Business logic for T-32 reports and the Web-only Admin moderation workflow."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID

from fastapi import Response, status
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import RULE_REPORTS, enforce_scoped_rate_limit
from app.db.models import Report, User
from app.db.repositories import host_application_repo, report_repo
from app.schemas.host_application import OwnerAccountStatus
from app.schemas.property import AdminPropertyModerationRequest
from app.schemas.report import (
    SANCTION_TARGET,
    AdminReportAction,
    AdminReportDecisionRequest,
    AdminReportDetail,
    AdminReportListingTarget,
    AdminReportQueueResponse,
    AdminReportReviewTarget,
    AdminReportSummary,
    AdminReportUserTarget,
    AdminUserStatusRequest,
    AdminUserStatusResponse,
    ModerationActionName,
    ModerationActionResponse,
    ReportCreateRequest,
    ReportListResponse,
    ReportReason,
    ReportResponse,
    ReportStatus,
    ReportStatusFilter,
    ReportTargetType,
)
from app.schemas.review import AdminReviewStatusRequest, ReviewStatus
from app.services import (
    host_application_service,
    notification_service,
    property_service,
    review_service,
)
from app.services.admin_overview_service import shown_name

# Mirrored by the 0015 `protect_report_columns` trigger. Closed reports never reopen.
ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    "pending": frozenset({"under_investigation", "action_required", "resolved", "dismissed"}),
    "under_investigation": frozenset({"action_required", "resolved", "dismissed"}),
    "action_required": frozenset({"resolved", "dismissed"}),
}
# A sanction resolves the report it was taken from (D5).
_RESULTING_STATUS: dict[AdminReportAction, ReportStatus] = {
    "investigate": "under_investigation",
    "require_action": "action_required",
    "resolve": "resolved",
    "dismiss": "dismissed",
    "hide_listing": "resolved",
    "suspend_user": "resolved",
    "hide_review": "resolved",
}
_AUDIT_ACTION: dict[ReportStatus, str] = {
    "under_investigation": "report.investigating",
    "action_required": "report.action_required",
    "resolved": "report.resolved",
    "dismissed": "report.dismissed",
}


def _constraint_or_state(exc: DBAPIError) -> tuple[str | None, str | None]:
    orig = getattr(exc, "orig", None)
    cause = getattr(orig, "__cause__", None)
    return (
        getattr(orig, "constraint_name", None) or getattr(cause, "constraint_name", None),
        getattr(orig, "sqlstate", None) or getattr(cause, "sqlstate", None),
    )


def _target_not_found(target_type: str) -> AppError:
    """The same answer for a missing target and for one the caller has no access to."""
    if target_type == "listing":
        return AppError("PROPERTY_NOT_FOUND", "Property not found.", status.HTTP_404_NOT_FOUND)
    if target_type == "review":
        return AppError("REVIEW_NOT_FOUND", "Review not found.", status.HTTP_404_NOT_FOUND)
    return AppError("VISIT_NOT_FOUND", "Visit request not found.", status.HTTP_404_NOT_FOUND)


def _already_open() -> AppError:
    return AppError(
        "REPORT_ALREADY_OPEN",
        "You already have an open report about this. You can follow its status in My reports.",
        status.HTTP_409_CONFLICT,
    )


def _report_not_found() -> AppError:
    return AppError("REPORT_NOT_FOUND", "Report not found.", status.HTTP_404_NOT_FOUND)


def _to_response(report: Report, property_name: str | None, reporter_role: str) -> ReportResponse:
    if report.target_type == "listing":
        label = property_name or "A listing that isn’t available right now"
    elif report.target_type == "review":
        property_name = None
        label = "A review on a stay"
    else:
        property_name = None
        label = "A host from one of your visits"
        if reporter_role == "owner":
            label = "A student from one of your visits"
    return ReportResponse(
        id=report.id,
        target_type=cast(ReportTargetType, report.target_type),
        target_label=label,
        property_name=property_name,
        reason=cast(ReportReason, report.reason),
        status=cast(ReportStatus, report.status),
        created_at=report.created_at,
        updated_at=report.updated_at,
    )


async def create_report(
    session: AsyncSession,
    *,
    reporter: User,
    payload: ReportCreateRequest,
    settings: Settings,
    response: Response | None = None,
) -> ReportResponse:
    """File a report. Only a valid, new report counts towards the daily limit (D4).

    The insert runs before the limit is charged, because the insert policy and the unique index
    make the final decision on the target and on duplicates. A 429 then rolls the insert back.
    """
    if payload.target_type == "listing":
        assert payload.property_id is not None
        target_id = payload.property_id
        owner_id = await report_repo.get_reportable_listing_owner(session, target_id)
        if owner_id is None:
            raise _target_not_found("listing")
        if owner_id == reporter.id:
            raise AppError(
                "SELF_REPORT_FORBIDDEN",
                "You can’t report your own listing.",
                status.HTTP_403_FORBIDDEN,
            )
    elif payload.target_type == "review":
        assert payload.review_id is not None
        target_id = payload.review_id
        author_id = await report_repo.get_reportable_review_author(session, target_id)
        if author_id is None:
            raise _target_not_found("review")
        if author_id == reporter.id:
            raise AppError(
                "SELF_REPORT_FORBIDDEN",
                "You can’t report your own review.",
                status.HTTP_403_FORBIDDEN,
            )
    else:
        assert payload.visit_id is not None
        counterparty = await report_repo.get_visit_counterparty(session, payload.visit_id)
        if counterparty is None:
            raise _target_not_found("user")
        target_id = counterparty

    if await report_repo.has_open_report(
        session, reporter_id=reporter.id, target_type=payload.target_type, target_id=target_id
    ):
        raise _already_open()

    try:
        report = await report_repo.insert_report(
            session,
            reporter_id=reporter.id,
            target_type=payload.target_type,
            target_id=target_id,
            visit_id=payload.visit_id,
            reason=payload.reason,
            details=payload.details,
        )
    except IntegrityError as exc:
        # A concurrent request from the same reporter won.
        if _constraint_or_state(exc)[0] == "uq_reports_open_reporter_target":
            raise _already_open() from None
        raise
    except DBAPIError as exc:
        # The listing was hidden after the check above.
        if _constraint_or_state(exc)[1] == "42501":
            raise _target_not_found(payload.target_type) from None
        raise

    await enforce_scoped_rate_limit(
        namespace="report",
        scope="user",
        raw_identifier=str(reporter.id),
        rule=RULE_REPORTS,
        settings=settings,
        response=response,
    )

    name = (
        await report_repo.get_visible_listing_name(session, target_id)
        if payload.target_type == "listing"
        else None
    )
    return _to_response(report, name, reporter.role)


async def list_own_reports(
    session: AsyncSession, *, reporter: User, limit: int, offset: int
) -> ReportListResponse:
    rows, total = await report_repo.list_own_reports(
        session, reporter_id=reporter.id, limit=limit, offset=offset
    )
    return ReportListResponse(
        items=[_to_response(report, name, reporter.role) for report, name in rows], total=total
    )


# ------------------------------------------------------------------------------- Admin


def _summary_fields(
    report: Report,
    *,
    label: str,
    reporter_email: str,
    reporter_name: str | None,
    reporter_role: str,
) -> dict[str, Any]:
    return {
        "id": report.id,
        "target_type": report.target_type,
        "target_id": report.target_id,
        "target_label": label,
        "reason": report.reason,
        "status": report.status,
        "review_version": report.review_version,
        "reporter_email": reporter_email,
        "reporter_name": shown_name(reporter_name),
        "reporter_role": reporter_role,
        "created_at": report.created_at,
        "updated_at": report.updated_at,
    }


async def list_admin_reports(
    session: AsyncSession,
    *,
    status_filter: ReportStatusFilter | None,
    target_type: ReportTargetType | None,
    page: int,
    page_size: int,
) -> AdminReportQueueResponse:
    rows, total = await report_repo.list_admin_reports(
        session,
        status_filter=status_filter,
        target_type=target_type,
        page=page,
        page_size=page_size,
    )
    items = [
        AdminReportSummary(
            **_summary_fields(
                row["Report"],
                label=(
                    row["listing_name"]
                    or (
                        f"Review on {row['review_property_name']}"
                        if row.get("review_property_name")
                        else None
                    )
                    or shown_name(row["target_name"])
                    or row["target_email"]
                    or "Unavailable"
                ),
                reporter_email=row["reporter_email"],
                reporter_name=row["reporter_name"],
                reporter_role=row["reporter_role"],
            )
        )
        for row in rows
    ]
    return AdminReportQueueResponse(items=items, total=total, page=page, page_size=page_size)


async def get_admin_report_detail(session: AsyncSession, *, report_id: UUID) -> AdminReportDetail:
    report = await report_repo.get_admin_report(session, report_id)
    if report is None:
        raise _report_not_found()
    reporter = await report_repo.get_user_with_name(session, report.reporter_id)
    assert reporter is not None

    listing: AdminReportListingTarget | None = None
    user: AdminReportUserTarget | None = None
    review: AdminReportReviewTarget | None = None
    label = "Unavailable"
    if report.target_type == "listing":
        found = await report_repo.get_listing_with_owner(session, report.target_id)
        if found is not None:
            prop, owner, owner_name = found
            label = prop.name
            listing = AdminReportListingTarget(
                property_id=prop.id,
                name=prop.name,
                slug=prop.slug,
                status=prop.status,
                review_version=prop.review_version,
                owner_id=owner.id,
                owner_email=owner.email,
                owner_name=shown_name(owner_name),
                owner_account_status=cast(OwnerAccountStatus, owner.status),
            )
    elif report.target_type == "review":
        found_review = await report_repo.get_review_with_property_and_author(
            session, report.target_id
        )
        if found_review is not None:
            rev, prop, author, author_name = found_review
            label = f"Review on {prop.name}"
            review = AdminReportReviewTarget(
                review_id=rev.id,
                property_id=prop.id,
                property_name=prop.name,
                property_slug=prop.slug,
                rating=rev.rating,
                comment=rev.comment,
                status=cast(ReviewStatus, rev.status),
                author_email=author.email,
                author_name=shown_name(author_name),
                deleted_at=rev.deleted_at,
            )
    else:
        target = await report_repo.get_user_with_name(session, report.target_id)
        if target is not None:
            account, name = target
            full_name = shown_name(name)
            label = full_name or account.email
            user = AdminReportUserTarget(
                user_id=account.id,
                email=account.email,
                full_name=full_name,
                role=account.role,
                account_status=cast(OwnerAccountStatus, account.status),
            )

    history = [
        ModerationActionResponse(
            id=item.id,
            report_id=item.report_id,
            admin_id=item.admin_id,
            admin_email=admin_email,
            action=cast(ModerationActionName, item.action),
            internal_note=item.internal_note,
            user_facing_reason=item.user_facing_reason,
            created_at=item.created_at,
        )
        for item, admin_email in await report_repo.list_history(session, report)
    ]
    return AdminReportDetail(
        **_summary_fields(
            report,
            label=label,
            reporter_email=reporter[0].email,
            reporter_name=reporter[1],
            reporter_role=reporter[0].role,
        ),
        details=report.details,
        visit_id=report.visit_id,
        reporter_id=report.reporter_id,
        listing=listing,
        user=user,
        review=review,
        other_open_reports=await report_repo.count_other_open_reports(session, report),
        history=history,
    )


async def decide_report(
    session: AsyncSession,
    *,
    admin_user: User,
    report_id: UUID,
    payload: AdminReportDecisionRequest,
    client_ip: str | None = None,
) -> AdminReportDetail:
    """Apply one Admin decision; the caller's transaction commits all of it or none of it.

    That covers the optional sanction, its audit row and notices, the moderation_actions row, the
    report status, the report audit row and the reporter's in-app notification.
    """
    report = await report_repo.lock_report(session, report_id)
    if report is None:
        raise _report_not_found()
    if report.review_version != payload.expected_version:
        raise AppError(
            "STALE_REPORT_STATE",
            "This report was updated since you opened it. Refresh and review the latest state.",
            status.HTTP_409_CONFLICT,
        )
    sanction_target = SANCTION_TARGET.get(payload.action)
    if sanction_target is not None and sanction_target != report.target_type:
        raise AppError(
            "INVALID_REPORT_ACTION",
            f"This action does not apply to a {report.target_type} report.",
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"action": f"Not available for a {report.target_type} report."},
        )
    previous = report.status
    new_status = _RESULTING_STATUS[payload.action]
    if new_status not in ALLOWED_TRANSITIONS.get(previous, frozenset()):
        raise AppError(
            "INVALID_REPORT_TRANSITION",
            f"A report that is '{previous}' cannot be moved to '{new_status}'.",
            status.HTTP_409_CONFLICT,
        )

    if payload.action == "hide_listing":
        assert payload.user_facing_reason is not None
        assert payload.expected_listing_version is not None
        await property_service.moderate_admin_property(
            session,
            admin_user=admin_user,
            property_id=report.target_id,
            payload=AdminPropertyModerationRequest(
                action="suspend",
                notes=payload.user_facing_reason,
                internal_note=payload.internal_note,
                expected_review_version=payload.expected_listing_version,
            ),
            client_ip=client_ip,
            report_id=report.id,
        )
    elif payload.action == "suspend_user":
        assert payload.user_facing_reason is not None
        await host_application_service.update_account_status(
            session,
            admin_user=admin_user,
            user_id=report.target_id,
            action="suspend",
            user_facing_reason=payload.user_facing_reason,
            internal_note=payload.internal_note,
            client_ip=client_ip,
            report_id=report.id,
        )
    elif payload.action == "hide_review":
        assert payload.user_facing_reason is not None
        await review_service.moderate_review_status(
            session,
            admin_user=admin_user,
            review_id=report.target_id,
            payload=AdminReviewStatusRequest(
                action="hide",
                internal_note=payload.internal_note,
                user_facing_reason=payload.user_facing_reason,
            ),
            client_ip=client_ip,
            report_id=report.id,
        )
    else:
        await report_repo.insert_moderation_action(
            session,
            admin_id=admin_user.id,
            report_id=report.id,
            action=payload.action,
            target_type=report.target_type,
            target_id=report.target_id,
            internal_note=payload.internal_note,
        )

    report.status = new_status
    report.review_version += 1
    report.updated_at = datetime.now(UTC)
    await session.flush()

    # The internal note is stored only in moderation_actions, so the audit row points to it.
    await host_application_repo.insert_audit_as_system(
        session,
        actor_id=admin_user.id,
        action=_AUDIT_ACTION[new_status],
        target_type="report",
        target_id=report.id,
        before={"status": previous, "review_version": payload.expected_version},
        after={
            "status": new_status,
            "review_version": report.review_version,
            "decision": payload.action,
        },
        reason=payload.user_facing_reason,
        ip=client_ip,
        restore_role="admin",
    )
    if new_status == "resolved" or new_status == "dismissed":
        reporter = await report_repo.get_user_with_name(session, report.reporter_id)
        assert reporter is not None
        await notification_service.notify_report_outcome(
            session,
            admin_id=admin_user.id,
            reporter_id=report.reporter_id,
            reporter_role=reporter[0].role,
            report_id=report.id,
            outcome=new_status,
        )
    return await get_admin_report_detail(session, report_id=report.id)


async def update_user_status(
    session: AsyncSession,
    *,
    admin_user: User,
    user_id: UUID,
    payload: AdminUserStatusRequest,
    client_ip: str | None = None,
) -> AdminUserStatusResponse:
    """Suspend or reactivate a Tenant or Owner outside a report decision (D6)."""
    user, sessions_revoked = await host_application_service.update_account_status(
        session,
        admin_user=admin_user,
        user_id=user_id,
        action=payload.action,
        user_facing_reason=payload.user_facing_reason,
        internal_note=payload.internal_note,
        client_ip=client_ip,
    )
    return AdminUserStatusResponse(
        user_id=user.id,
        role=user.role,
        account_status=cast(OwnerAccountStatus, user.status),
        sessions_revoked=sessions_revoked,
    )
