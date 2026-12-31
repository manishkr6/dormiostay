"""PostgreSQL repository for T-32 reports and append-only moderation_actions."""

from __future__ import annotations

from typing import Any, cast
from uuid import UUID, uuid4

from sqlalchemy import ColumnElement, func, insert, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import ModerationAction, Property, PropertyReview, Report, User, UserProfile

OPEN_STATUSES = ("pending", "under_investigation", "action_required")


async def get_reportable_listing_owner(session: AsyncSession, property_id: UUID) -> UUID | None:
    """Return the owner of a listing the caller can see: a public one, or their own."""
    return cast(
        UUID | None,
        await session.scalar(select(Property.owner_id).where(Property.id == property_id)),
    )


async def get_reportable_review_author(session: AsyncSession, review_id: UUID) -> UUID | None:
    """Return the author tenant_id of a published, non-deleted review visible to the caller."""
    return cast(
        UUID | None,
        await session.scalar(
            select(PropertyReview.tenant_id).where(
                PropertyReview.id == review_id,
                PropertyReview.status == "published",
                PropertyReview.deleted_at.is_(None),
            )
        ),
    )


async def get_review_with_property_and_author(
    session: AsyncSession, review_id: UUID
) -> tuple[PropertyReview, Property, User, str | None] | None:
    stmt = (
        select(PropertyReview, Property, User, UserProfile.full_name)
        .join(Property, Property.id == PropertyReview.property_id)
        .join(User, User.id == PropertyReview.tenant_id)
        .outerjoin(UserProfile, UserProfile.user_id == User.id)
        .where(PropertyReview.id == review_id)
    )
    row = (await session.execute(stmt)).first()
    return None if row is None else (row[0], row[1], row[2], row[3])


async def get_visit_counterparty(session: AsyncSession, visit_id: UUID) -> UUID | None:
    """Return the other participant, or None if the visit is missing or not the caller's."""
    return cast(
        UUID | None,
        await session.scalar(
            text("SELECT public.dormiostay_visit_counterparty(:visit_id)"), {"visit_id": visit_id}
        ),
    )


async def has_open_report(
    session: AsyncSession, *, reporter_id: UUID, target_type: str, target_id: UUID
) -> bool:
    stmt = select(Report.id).where(
        Report.reporter_id == reporter_id,
        Report.target_type == target_type,
        Report.target_id == target_id,
        Report.status.in_(OPEN_STATUSES),
    )
    return (await session.scalar(stmt.limit(1))) is not None


async def insert_report(
    session: AsyncSession,
    *,
    reporter_id: UUID,
    target_type: str,
    target_id: UUID,
    visit_id: UUID | None,
    reason: str,
    details: str,
) -> Report:
    """Insert only the columns the runtime role may write; the server supplies the rest."""
    report: Report = (
        await session.scalars(
            insert(Report)
            .values(
                id=uuid4(),
                reporter_id=reporter_id,
                target_type=target_type,
                target_id=target_id,
                visit_id=visit_id,
                reason=reason,
                details=details,
            )
            .returning(Report)
        )
    ).one()
    return report


async def list_own_reports(
    session: AsyncSession, *, reporter_id: UUID, limit: int, offset: int
) -> tuple[list[tuple[Report, str | None]], int]:
    """Newest first. The listing name is read under the caller's RLS, so a hidden one is None."""
    total = await session.scalar(
        select(func.count(Report.id)).where(Report.reporter_id == reporter_id)
    )
    stmt = (
        select(Report, Property.name)
        .outerjoin(Property, (Report.target_type == "listing") & (Property.id == Report.target_id))
        .where(Report.reporter_id == reporter_id)
        .order_by(Report.created_at.desc(), Report.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return [(row[0], row[1]) for row in (await session.execute(stmt)).all()], int(total or 0)


async def get_visible_listing_name(session: AsyncSession, property_id: UUID) -> str | None:
    return cast(
        str | None,
        await session.scalar(select(Property.name).where(Property.id == property_id)),
    )


# ------------------------------------------------------------------------------- Admin


async def lock_report(session: AsyncSession, report_id: UUID) -> Report | None:
    """Serialize decisions on one report. NO KEY UPDATE lets moderation_actions reference it."""
    stmt = (
        select(Report)
        .where(Report.id == report_id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )
    return cast(Report | None, await session.scalar(stmt))


async def list_admin_reports(
    session: AsyncSession,
    *,
    status_filter: str | None,
    target_type: str | None,
    page: int,
    page_size: int,
) -> tuple[list[dict[str, Any]], int]:
    """Admin queue, oldest first so that waiting reports are handled in order."""
    where: list[ColumnElement[bool]] = []
    if status_filter == "open":
        where.append(Report.status.in_(OPEN_STATUSES))
    elif status_filter is not None:
        where.append(Report.status == status_filter)
    if target_type is not None:
        where.append(Report.target_type == target_type)
    total = int(await session.scalar(select(func.count(Report.id)).where(*where)) or 0)

    reporter, target = User.__table__.alias("reporter"), User.__table__.alias("target")
    reporter_profile = UserProfile.__table__.alias("reporter_profile")
    review_prop = Property.__table__.alias("review_prop")
    stmt = (
        select(
            Report,
            reporter.c.email.label("reporter_email"),
            reporter.c.role.label("reporter_role"),
            reporter_profile.c.full_name.label("reporter_name"),
            Property.name.label("listing_name"),
            review_prop.c.name.label("review_property_name"),
            UserProfile.full_name.label("target_name"),
            target.c.email.label("target_email"),
        )
        .join(reporter, reporter.c.id == Report.reporter_id)
        .outerjoin(reporter_profile, reporter_profile.c.user_id == reporter.c.id)
        .outerjoin(Property, (Report.target_type == "listing") & (Property.id == Report.target_id))
        .outerjoin(
            PropertyReview,
            (Report.target_type == "review") & (PropertyReview.id == Report.target_id),
        )
        .outerjoin(review_prop, review_prop.c.id == PropertyReview.property_id)
        .outerjoin(target, (Report.target_type == "user") & (target.c.id == Report.target_id))
        .outerjoin(UserProfile, UserProfile.user_id == target.c.id)
        .where(*where)
        .order_by(Report.created_at.asc(), Report.id.asc())
        .limit(page_size)
        .offset((page - 1) * page_size)
    )
    return [dict(row) for row in (await session.execute(stmt)).mappings()], total


async def get_admin_report(session: AsyncSession, report_id: UUID) -> Report | None:
    stmt = select(Report).where(Report.id == report_id).execution_options(populate_existing=True)
    return cast(Report | None, await session.scalar(stmt))


async def get_user_with_name(
    session: AsyncSession, user_id: UUID
) -> tuple[User, str | None] | None:
    stmt = (
        select(User, UserProfile.full_name)
        .outerjoin(UserProfile, UserProfile.user_id == User.id)
        .where(User.id == user_id)
    )
    row = (await session.execute(stmt)).first()
    return None if row is None else (row[0], row[1])


async def get_listing_with_owner(
    session: AsyncSession, property_id: UUID
) -> tuple[Property, User, str | None] | None:
    stmt = (
        select(Property, User, UserProfile.full_name)
        .join(User, User.id == Property.owner_id)
        .outerjoin(UserProfile, UserProfile.user_id == User.id)
        .where(Property.id == property_id)
    )
    row = (await session.execute(stmt)).first()
    return None if row is None else (row[0], row[1], row[2])


async def count_other_open_reports(session: AsyncSession, report: Report) -> int:
    stmt = select(func.count(Report.id)).where(
        Report.target_type == report.target_type,
        Report.target_id == report.target_id,
        Report.id != report.id,
        Report.status.in_(OPEN_STATUSES),
    )
    return int(await session.scalar(stmt) or 0)


async def list_history(session: AsyncSession, report: Report) -> list[tuple[ModerationAction, str]]:
    """This report's decisions, plus actions taken on the same target outside any report."""
    stmt = (
        select(ModerationAction, User.email)
        .join(User, User.id == ModerationAction.admin_id)
        .where(
            or_(
                ModerationAction.report_id == report.id,
                ModerationAction.report_id.is_(None)
                & (ModerationAction.target_type == report.target_type)
                & (ModerationAction.target_id == report.target_id),
            )
        )
        .order_by(ModerationAction.created_at.asc(), ModerationAction.id.asc())
    )
    return [(row[0], row[1]) for row in (await session.execute(stmt)).all()]


async def insert_moderation_action(
    session: AsyncSession,
    *,
    admin_id: UUID,
    action: str,
    target_type: str,
    target_id: UUID,
    report_id: UUID | None = None,
    internal_note: str | None = None,
    user_facing_reason: str | None = None,
) -> UUID:
    """Append one Admin action. The internal note is stored here and nowhere else (D7)."""
    action_id = uuid4()
    await session.execute(
        insert(ModerationAction)
        .values(
            id=action_id,
            report_id=report_id,
            admin_id=admin_id,
            action=action,
            target_type=target_type,
            target_id=target_id,
            internal_note=internal_note,
            user_facing_reason=user_facing_reason,
        )
        .inline()
    )
    return action_id
