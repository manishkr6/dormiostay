"""Business logic for visit-gated property reviews, owner replies, and admin moderation."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import cast
from uuid import UUID

from fastapi import Response, status
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import RULE_REVIEW_WRITES, enforce_scoped_rate_limit
from app.db.models import PropertyReview, User
from app.db.repositories import host_application_repo, report_repo, review_repo
from app.schemas.review import (
    AdminReviewStatusRequest,
    EligibleVisit,
    IneligibleReason,
    OwnerReplyRequest,
    OwnReview,
    PropertyReviewsResponse,
    ReviewCreateRequest,
    ReviewItem,
    ReviewStatus,
    ReviewSubRatings,
    ReviewSummary,
    ReviewUpdateRequest,
    ReviewViewerState,
)
from app.services.admin_overview_service import shown_name


def format_reviewer_identity(full_name: str | None) -> tuple[str, str]:
    """Return privacy-safe (display_name, initials) — e.g. 'Aarav Sharma' -> ('Aarav S.', 'AS')."""
    full_name = shown_name(full_name)
    if not full_name:
        return "Student", "S"
    parts = [part for part in full_name.strip().split() if part]
    if not parts:
        return "Student", "S"
    if len(parts) == 1:
        first = parts[0]
        return first, first[0].upper()
    first, last = parts[0], parts[-1]
    return f"{first} {last[0].upper()}.", f"{first[0]}{last[0]}".upper()


def _to_item(
    review: PropertyReview, *, full_name: str | None, viewer_id: UUID | None
) -> ReviewItem:
    display_name, initials = format_reviewer_identity(full_name)
    return ReviewItem(
        id=review.id,
        property_id=review.property_id,
        reviewer_display_name=display_name,
        reviewer_initials=initials,
        verified_visit=True,
        rating=review.rating,
        cleanliness_rating=review.cleanliness_rating,
        food_rating=review.food_rating,
        wifi_power_rating=review.wifi_power_rating,
        safety_rating=review.safety_rating,
        comment=review.comment,
        owner_reply=review.owner_reply,
        owner_replied_at=review.owner_replied_at,
        status=cast(ReviewStatus, review.status),
        created_at=review.created_at,
        updated_at=review.updated_at,
        is_mine=viewer_id is not None and review.tenant_id == viewer_id,
    )


def _to_summary(row: dict[str, object]) -> ReviewSummary:
    count = int(cast(int, row.get("review_count") or 0))
    return ReviewSummary(
        review_count=count,
        rating_avg=float(cast(float, row["rating_avg"]))
        if count > 0 and row.get("rating_avg") is not None
        else None,
        distribution={
            "5": int(cast(int, row.get("stars_5") or 0)),
            "4": int(cast(int, row.get("stars_4") or 0)),
            "3": int(cast(int, row.get("stars_3") or 0)),
            "2": int(cast(int, row.get("stars_2") or 0)),
            "1": int(cast(int, row.get("stars_1") or 0)),
        },
        sub_rating_avgs=ReviewSubRatings(
            cleanliness=float(cast(float, row["cleanliness_avg"]))
            if row.get("cleanliness_avg") is not None
            else None,
            food=float(cast(float, row["food_avg"])) if row.get("food_avg") is not None else None,
            wifi_power=float(cast(float, row["wifi_power_avg"]))
            if row.get("wifi_power_avg") is not None
            else None,
            safety=float(cast(float, row["safety_avg"]))
            if row.get("safety_avg") is not None
            else None,
        ),
    )


def _not_found(kind: str = "property") -> AppError:
    if kind == "review":
        return AppError("REVIEW_NOT_FOUND", "Review not found.", status.HTTP_404_NOT_FOUND)
    return AppError("PROPERTY_NOT_FOUND", "Property not found.", status.HTTP_404_NOT_FOUND)


def _constraint_or_state(exc: DBAPIError) -> tuple[str | None, str | None]:
    orig = getattr(exc, "orig", None)
    cause = getattr(orig, "__cause__", None)
    return (
        getattr(orig, "constraint_name", None) or getattr(cause, "constraint_name", None),
        getattr(orig, "sqlstate", None) or getattr(cause, "sqlstate", None),
    )


async def list_property_reviews(
    session: AsyncSession,
    *,
    property_id_or_slug: str,
    viewer: User | None,
    limit: int,
    offset: int,
) -> PropertyReviewsResponse:
    resolved = await review_repo.resolve_public_property(session, property_id_or_slug)
    if resolved is None:
        raise _not_found("property")
    property_id, owner_id, _ = resolved

    summary_row = await review_repo.get_rating_summary_for_property(session, property_id)
    reviews = await review_repo.list_published_reviews(
        session, property_id=property_id, limit=limit, offset=offset
    )

    own = []
    eligible = []
    is_owner = viewer is not None and viewer.id == owner_id
    ineligible_reason: IneligibleReason | None = None
    if viewer is not None:
        if is_owner:
            ineligible_reason = "is_owner"
        elif viewer.role != "tenant":
            ineligible_reason = "role_not_allowed"
        else:
            own = await review_repo.tenant_reviews(session, property_id, viewer.id)
            if viewer.email_verified_at is None:
                ineligible_reason = "email_unverified"
            else:
                eligible = [
                    EligibleVisit(visit_request_id=vid, confirmed_at=confirmed)
                    for vid, confirmed in await review_repo.eligible_visits(
                        session, property_id, viewer.id
                    )
                ]
                if not eligible:
                    ineligible_reason = "already_reviewed" if own else "no_completed_visit"
    ids = list(dict.fromkeys(r.id for r in [*reviews, *own]))
    names = await review_repo.fetch_author_names(session, ids)
    viewer_id = viewer.id if viewer is not None else None
    items = [_to_item(r, full_name=names.get(r.id), viewer_id=viewer_id) for r in reviews]
    mine = [
        OwnReview(
            **_to_item(r, full_name=names.get(r.id), viewer_id=viewer_id).model_dump(),
            visit_request_id=r.visit_request_id,
            moderation_reason=r.moderation_reason,
        )
        for r in own
    ]
    summary = _to_summary(summary_row)
    return PropertyReviewsResponse(
        summary=summary,
        items=items,
        total=summary.review_count,
        limit=limit,
        offset=offset,
        viewer_state=ReviewViewerState(
            can_review=bool(eligible),
            ineligible_reason=ineligible_reason,
            my_reviews=mine,
            eligible_visits=eligible,
            is_owner=is_owner,
        ),
    )


async def create_review(
    session: AsyncSession,
    *,
    property_id_or_slug: str,
    tenant: User,
    payload: ReviewCreateRequest,
    settings: Settings,
    response: Response | None = None,
) -> ReviewItem:
    if tenant.role != "tenant":
        raise AppError(
            "FORBIDDEN_ROLE",
            "Only student accounts can write a review.",
            status.HTTP_403_FORBIDDEN,
        )
    if tenant.email_verified_at is None:
        raise AppError(
            "EMAIL_NOT_VERIFIED",
            "Please verify your email address before writing a review.",
            status.HTTP_403_FORBIDDEN,
        )

    resolved = await review_repo.resolve_public_property(session, property_id_or_slug)
    if resolved is None:
        raise _not_found("property")
    property_id, owner_id, _ = resolved
    if owner_id == tenant.id:
        raise AppError(
            "SELF_REVIEW_FORBIDDEN",
            "You can’t review your own property.",
            status.HTTP_403_FORBIDDEN,
        )

    visit_id = await review_repo.find_qualifying_visit_id(
        session,
        property_id=property_id,
        tenant_id=tenant.id,
        visit_request_id=payload.visit_request_id,
    )
    if visit_id is None:
        raise AppError(
            "VISIT_REQUIRED",
            "Confirm your completed visit before writing a review.",
            status.HTTP_403_FORBIDDEN,
        )

    existing = await review_repo.get_review_for_visit(session, visit_id)
    if existing is not None:
        if existing.status == "hidden":
            raise AppError("REVIEW_HIDDEN", "This visit’s review was hidden by moderation.", 403)
        raise AppError("REVIEW_ALREADY_EXISTS", "You already reviewed this visit.", 409)

    try:
        review = await review_repo.insert_review(
            session,
            property_id=property_id,
            tenant_id=tenant.id,
            visit_request_id=visit_id,
            rating=payload.rating,
            cleanliness_rating=payload.cleanliness_rating,
            food_rating=payload.food_rating,
            wifi_power_rating=payload.wifi_power_rating,
            safety_rating=payload.safety_rating,
            comment=payload.comment,
        )
    except IntegrityError as exc:
        if _constraint_or_state(exc)[0] == "uq_property_reviews_live_visit":
            raise AppError(
                "REVIEW_ALREADY_EXISTS",
                "You have already reviewed this visit.",
                status.HTTP_409_CONFLICT,
            ) from None
        raise
    except DBAPIError as exc:
        if _constraint_or_state(exc)[1] == "42501":
            raise AppError(
                "VISIT_REQUIRED",
                "Confirm your completed visit before writing a review.",
                status.HTTP_403_FORBIDDEN,
            ) from None
        raise

    await enforce_scoped_rate_limit(
        namespace="review_write",
        scope="user",
        raw_identifier=str(tenant.id),
        rule=RULE_REVIEW_WRITES,
        settings=settings,
        response=response,
    )
    names = await review_repo.fetch_author_names(session, [review.id])
    return _to_item(review, full_name=names.get(review.id), viewer_id=tenant.id)


async def update_review(
    session: AsyncSession,
    *,
    review_id: UUID,
    tenant: User,
    payload: ReviewUpdateRequest,
    settings: Settings,
    response: Response | None = None,
) -> ReviewItem:
    if tenant.email_verified_at is None:
        raise AppError("EMAIL_NOT_VERIFIED", "Verify your email before editing your review.", 403)
    review = await review_repo.get_review_for_update(session, review_id)
    if review is None or review.deleted_at is not None or review.tenant_id != tenant.id:
        raise _not_found("review")
    if review.status == "hidden":
        raise AppError(
            "REVIEW_HIDDEN",
            "This review was hidden by moderation and can’t be edited.",
            status.HTTP_403_FORBIDDEN,
        )

    fields_set = payload.model_fields_set
    if "rating" in fields_set and payload.rating is not None:
        review.rating = payload.rating
    if "cleanliness_rating" in fields_set:
        review.cleanliness_rating = payload.cleanliness_rating
    if "food_rating" in fields_set:
        review.food_rating = payload.food_rating
    if "wifi_power_rating" in fields_set:
        review.wifi_power_rating = payload.wifi_power_rating
    if "safety_rating" in fields_set:
        review.safety_rating = payload.safety_rating
    if "comment" in fields_set:
        review.comment = payload.comment
    review.updated_at = datetime.now(UTC)
    await session.flush()

    await enforce_scoped_rate_limit(
        namespace="review_write",
        scope="user",
        raw_identifier=str(tenant.id),
        rule=RULE_REVIEW_WRITES,
        settings=settings,
        response=response,
    )
    names = await review_repo.fetch_author_names(session, [review.id])
    return _to_item(review, full_name=names.get(review.id), viewer_id=tenant.id)


async def delete_review(session: AsyncSession, *, review_id: UUID, tenant: User) -> None:
    review = await review_repo.get_review_for_update(session, review_id)
    if review is None or review.deleted_at is not None or review.tenant_id != tenant.id:
        raise _not_found("review")
    if review.status == "hidden":
        raise AppError(
            "REVIEW_HIDDEN",
            "This review was hidden by moderation and can’t be deleted.",
            status.HTTP_403_FORBIDDEN,
        )
    review.deleted_at = datetime.now(UTC)
    review.updated_at = datetime.now(UTC)
    await session.flush()


async def upsert_owner_reply(
    session: AsyncSession,
    *,
    review_id: UUID,
    owner: User,
    payload: OwnerReplyRequest,
    settings: Settings,
    response: Response | None = None,
) -> ReviewItem:
    if owner.email_verified_at is None:
        raise AppError("EMAIL_NOT_VERIFIED", "Verify your email before replying.", 403)
    found = await review_repo.get_review_with_property(session, review_id)
    if found is None:
        raise _not_found("review")
    review, prop = found
    if prop.owner_id != owner.id or review.deleted_at is not None or review.status != "published":
        raise AppError(
            "FORBIDDEN_OWNER",
            "Only the property owner can reply to published reviews on their listing.",
            status.HTTP_403_FORBIDDEN,
        )

    now = datetime.now(UTC)
    review.owner_reply = payload.reply
    review.owner_replied_at = now
    review.updated_at = now
    await session.flush()

    await enforce_scoped_rate_limit(
        namespace="review_write",
        scope="user",
        raw_identifier=str(owner.id),
        rule=RULE_REVIEW_WRITES,
        settings=settings,
        response=response,
    )
    names = await review_repo.fetch_author_names(session, [review.id])
    return _to_item(review, full_name=names.get(review.id), viewer_id=owner.id)


async def delete_owner_reply(session: AsyncSession, *, review_id: UUID, owner: User) -> None:
    found = await review_repo.get_review_with_property(session, review_id)
    if found is None:
        raise _not_found("review")
    review, prop = found
    if prop.owner_id != owner.id or review.deleted_at is not None or review.status != "published":
        raise AppError(
            "FORBIDDEN_OWNER",
            "Only the property owner can remove their reply on their listing.",
            status.HTTP_403_FORBIDDEN,
        )
    review.owner_reply = None
    review.owner_replied_at = None
    review.updated_at = datetime.now(UTC)
    await session.flush()


async def moderate_review_status(
    session: AsyncSession,
    *,
    admin_user: User,
    review_id: UUID,
    payload: AdminReviewStatusRequest,
    client_ip: str | None = None,
    report_id: UUID | None = None,
) -> ReviewItem:
    """Hide or restore a review as Admin, recording append-only moderation_actions and audit."""
    review = await review_repo.get_review_for_update(session, review_id)
    if review is None:
        raise _not_found("review")
    if review.deleted_at is not None:
        raise AppError("REVIEW_DELETED", "The author deleted this review.", 409)
    previous = review.status
    target_status: ReviewStatus = "hidden" if payload.action == "hide" else "published"
    if previous == target_status:
        raise AppError(
            "INVALID_REVIEW_STATE",
            f"This review is already {target_status}.",
            status.HTTP_409_CONFLICT,
        )
    action_name = "hide_review" if payload.action == "hide" else "restore_review"

    review.moderation_reason = payload.user_facing_reason if target_status == "hidden" else None
    review.status = target_status
    review.updated_at = datetime.now(UTC)
    await session.flush()

    await report_repo.insert_moderation_action(
        session,
        admin_id=admin_user.id,
        report_id=report_id,
        action=action_name,
        target_type="review",
        target_id=review.id,
        internal_note=payload.internal_note,
        user_facing_reason=payload.user_facing_reason,
    )
    await host_application_repo.insert_audit_as_system(
        session,
        actor_id=admin_user.id,
        action=f"review.{payload.action}",
        target_type="review",
        target_id=review.id,
        before={"status": previous},
        after={"status": target_status},
        reason=payload.user_facing_reason,
        ip=client_ip,
        restore_role="admin",
    )
    names = await review_repo.fetch_author_names(session, [review.id])
    return _to_item(review, full_name=names.get(review.id), viewer_id=admin_user.id)
