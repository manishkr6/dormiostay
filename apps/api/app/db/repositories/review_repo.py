"""PostgreSQL repository for visit-gated property reviews and owner replies."""

from __future__ import annotations

from datetime import datetime
from typing import Any, cast
from uuid import UUID, uuid4

from sqlalchemy import ColumnElement, insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Property, PropertyReview, Visit


def _try_uuid(value: str) -> UUID | None:
    try:
        return UUID(value)
    except ValueError:
        return None


async def resolve_public_property(
    session: AsyncSession, property_id_or_slug: str
) -> tuple[UUID, UUID, str] | None:
    """Return (property_id, owner_id, slug) for a publicly visible listing matching id or slug."""
    uid = _try_uuid(property_id_or_slug)
    cond = (Property.id == uid) if uid is not None else (Property.slug == property_id_or_slug)
    stmt = (
        select(Property.id, Property.owner_id, Property.slug)
        .where(
            cond,
            Property.status == "approved",
            text("public.dormiostay_is_eligible_owner(properties.owner_id) IS TRUE"),
        )
        .limit(1)
    )
    row = (await session.execute(stmt)).first()
    return None if row is None else (row[0], row[1], row[2])


async def get_rating_summary_for_property(
    session: AsyncSession, property_id: UUID
) -> dict[str, Any]:
    """Compute exact aggregates over published, non-deleted reviews for one property."""
    row = (
        (
            await session.execute(
                text("""
                SELECT
                    COUNT(*)::int AS review_count,
                    ROUND(AVG(rating)::numeric, 1)::float AS rating_avg,
                    COUNT(*) FILTER (WHERE rating = 5)::int AS stars_5,
                    COUNT(*) FILTER (WHERE rating = 4)::int AS stars_4,
                    COUNT(*) FILTER (WHERE rating = 3)::int AS stars_3,
                    COUNT(*) FILTER (WHERE rating = 2)::int AS stars_2,
                    COUNT(*) FILTER (WHERE rating = 1)::int AS stars_1,
                    ROUND(AVG(cleanliness_rating)::numeric, 1)::float AS cleanliness_avg,
                    ROUND(AVG(food_rating)::numeric, 1)::float AS food_avg,
                    ROUND(AVG(wifi_power_rating)::numeric, 1)::float AS wifi_power_avg,
                    ROUND(AVG(safety_rating)::numeric, 1)::float AS safety_avg
                FROM public.property_reviews
                WHERE property_id = :property_id
                  AND status = 'published'
                  AND deleted_at IS NULL
            """),
                {"property_id": property_id},
            )
        )
        .mappings()
        .one()
    )
    return dict(row)


async def list_published_reviews(
    session: AsyncSession, *, property_id: UUID, limit: int, offset: int
) -> list[PropertyReview]:
    """List published, non-deleted reviews for a property, newest first."""
    base = (
        PropertyReview.property_id == property_id,
        PropertyReview.status == "published",
        PropertyReview.deleted_at.is_(None),
    )

    stmt = (
        select(PropertyReview)
        .where(*base)
        .order_by(PropertyReview.created_at.desc(), PropertyReview.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return list((await session.scalars(stmt)).all())


async def fetch_author_names(
    session: AsyncSession, review_ids: list[UUID]
) -> dict[UUID, str | None]:
    """Fetch author full_name values via the privacy-safe SECURITY DEFINER helper."""
    if not review_ids:
        return {}
    rows = (
        await session.execute(
            text("SELECT review_id, full_name FROM public.dormiostay_review_author_names(:ids)"),
            {"ids": review_ids},
        )
    ).mappings()
    return {row["review_id"]: row["full_name"] for row in rows}


def _completed(property_id: UUID, tenant_id: UUID) -> tuple[ColumnElement[bool], ...]:
    return (
        Visit.property_id == property_id,
        Visit.tenant_id == tenant_id,
        Visit.status == "completed",
        Visit.tenant_confirmed_completed_at.is_not(None),
    )


async def eligible_visits(
    session: AsyncSession, property_id: UUID, tenant_id: UUID
) -> list[tuple[UUID, datetime]]:
    used = (
        select(PropertyReview.id)
        .where(PropertyReview.visit_request_id == Visit.id, PropertyReview.deleted_at.is_(None))
        .exists()
    )
    stmt = (
        select(Visit.id, Visit.tenant_confirmed_completed_at)
        .where(*_completed(property_id, tenant_id), ~used)
        .order_by(Visit.tenant_confirmed_completed_at.desc(), Visit.id)
    )
    return [(row[0], row[1]) for row in await session.execute(stmt)]


async def find_qualifying_visit_id(
    session: AsyncSession, *, property_id: UUID, tenant_id: UUID, visit_request_id: UUID
) -> UUID | None:
    return cast(
        UUID | None,
        await session.scalar(
            select(Visit.id).where(
                *_completed(property_id, tenant_id), Visit.id == visit_request_id
            )
        ),
    )


async def tenant_reviews(
    session: AsyncSession, property_id: UUID, tenant_id: UUID
) -> list[PropertyReview]:
    stmt = (
        select(PropertyReview)
        .where(
            PropertyReview.property_id == property_id,
            PropertyReview.tenant_id == tenant_id,
            PropertyReview.deleted_at.is_(None),
        )
        .order_by(PropertyReview.created_at.desc(), PropertyReview.id)
    )
    return list(await session.scalars(stmt))


async def get_review_for_visit(
    session: AsyncSession, visit_request_id: UUID
) -> PropertyReview | None:
    return cast(
        PropertyReview | None,
        await session.scalar(
            select(PropertyReview).where(
                PropertyReview.visit_request_id == visit_request_id,
                PropertyReview.deleted_at.is_(None),
            )
        ),
    )


async def get_review_for_update(session: AsyncSession, review_id: UUID) -> PropertyReview | None:
    """Lock and return a visible review row."""
    stmt = (
        select(PropertyReview)
        .where(PropertyReview.id == review_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return cast(PropertyReview | None, await session.scalar(stmt))


async def get_review_with_property(
    session: AsyncSession, review_id: UUID
) -> tuple[PropertyReview, Property] | None:
    stmt = (
        select(PropertyReview, Property)
        .join(Property, Property.id == PropertyReview.property_id)
        .with_for_update(of=PropertyReview)
        .where(PropertyReview.id == review_id)
        .execution_options(populate_existing=True)
    )
    row = (await session.execute(stmt)).first()
    return None if row is None else (row[0], row[1])


async def insert_review(
    session: AsyncSession,
    *,
    property_id: UUID,
    tenant_id: UUID,
    visit_request_id: UUID,
    rating: int,
    cleanliness_rating: int | None,
    food_rating: int | None,
    wifi_power_rating: int | None,
    safety_rating: int | None,
    comment: str | None,
) -> PropertyReview:
    """Insert only the columns granted to the runtime role."""
    review: PropertyReview = (
        await session.scalars(
            insert(PropertyReview)
            .values(
                id=uuid4(),
                property_id=property_id,
                tenant_id=tenant_id,
                visit_request_id=visit_request_id,
                rating=rating,
                cleanliness_rating=cleanliness_rating,
                food_rating=food_rating,
                wifi_power_rating=wifi_power_rating,
                safety_rating=safety_rating,
                comment=comment,
            )
            .returning(PropertyReview)
        )
    ).one()
    return review
