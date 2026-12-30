"""Business logic for T-23 Owner dashboard and room availability updates."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from typing import cast
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.permissions import is_owner_approved
from app.db.models import User
from app.db.repositories import (
    host_application_repo,
    owner_dashboard_repo,
    property_repo,
)
from app.schemas.owner_dashboard import (
    ChangesRequestedAttentionItem,
    OwnerAnalyticsBucket,
    OwnerAnalyticsProperty,
    OwnerAnalyticsRange,
    OwnerAnalyticsResponse,
    OwnerDashboardPropertyItem,
    OwnerDashboardResponse,
    OwnerDashboardRoomItem,
    OwnerEnquiriesStatus,
    OwnerListingCounts,
    OwnerNeedsAttention,
    PendingVisitsAttentionItem,
    RoomAvailabilityUpdateRequest,
    RoomAvailabilityUpdateResponse,
    StaleAvailabilityAttentionItem,
)
from app.schemas.property import PropertyStatus, PropertyVerificationStatus, SharingType
from app.services.property_service import _to_room_response

PRIVATE_NO_STORE = "private, no-store"
_IST = ZoneInfo("Asia/Kolkata")
_AVAILABILITY_EDITABLE_STATUSES = frozenset({"draft", "changes_requested", "approved"})


def is_property_availability_stale(
    *,
    prop_status: str,
    last_availability_update_at: datetime | None,
    cutoff: datetime,
) -> bool:
    """Return True iff an approved listing has null or >14-day-old availability."""
    if prop_status != "approved":
        return False
    if last_availability_update_at is None:
        return True
    return last_availability_update_at.astimezone(UTC) < cutoff


async def get_owner_dashboard(
    session: AsyncSession,
    owner: User,
    *,
    limit: int = 50,
    offset: int = 0,
    property_id: UUID | None = None,
    now: datetime | None = None,
) -> OwnerDashboardResponse:
    """Assemble Owner dashboard counts, attention items, and property summaries in one snapshot.

    `property_id` narrows `properties`/`total_properties` to that one listing so attention items
    can be opened wherever the listing is paginated. A foreign or unknown id yields none.
    """
    if not await is_owner_approved(session, owner.id):
        raise AppError(
            code="OWNER_NOT_APPROVED",
            message="Only active, approved owners may access the owner dashboard.",
            status_code=status.HTTP_403_FORBIDDEN,
            headers={"Cache-Control": PRIVATE_NO_STORE},
        )

    current_time = (now or datetime.now(UTC)).astimezone(UTC)
    cutoff = owner_dashboard_repo.stale_cutoff(current_time)
    if property_id is not None:
        offset = 0  # A single selected listing is never paginated.

    counts_dict = await owner_dashboard_repo.get_owner_listing_counts(session, owner.id)
    pending_visit_requests_count = await owner_dashboard_repo.get_owner_pending_visit_count(
        session, owner.id
    )

    stale_rows = await owner_dashboard_repo.list_stale_availability_attention(
        session, owner.id, cutoff
    )
    pending_visit_rows = await owner_dashboard_repo.list_pending_visits_attention(session, owner.id)
    changes_rows = await owner_dashboard_repo.list_changes_requested_attention(session, owner.id)

    prop_rows = await owner_dashboard_repo.list_owner_dashboard_properties(
        session, owner.id, limit=limit, offset=offset, property_id=property_id
    )
    property_ids = [prop.id for prop, _ in prop_rows]
    rooms_by_prop = await owner_dashboard_repo.list_active_rooms_for_properties(
        session, owner.id, property_ids
    )
    pending_by_prop = await owner_dashboard_repo.get_pending_visit_counts_for_properties(
        session, owner.id, property_ids
    )

    covers = await owner_dashboard_repo.get_cover_image_urls(session, owner.id, property_ids)

    properties: list[OwnerDashboardPropertyItem] = []
    for prop, public_address_text in prop_rows:
        rooms = rooms_by_prop.get(prop.id, [])
        total_beds = sum(r.total_beds for r in rooms)
        available_beds = sum(r.available_beds for r in rooms)
        properties.append(
            OwnerDashboardPropertyItem(
                id=prop.id,
                name=prop.name,
                slug=prop.slug,
                status=cast(PropertyStatus, prop.status),
                verification_status=cast(PropertyVerificationStatus, prop.verification_status),
                public_address_text=public_address_text,
                last_availability_update_at=prop.last_availability_update_at,
                is_availability_stale=is_property_availability_stale(
                    prop_status=prop.status,
                    last_availability_update_at=prop.last_availability_update_at,
                    cutoff=cutoff,
                ),
                updated_at=prop.updated_at,
                total_beds=total_beds,
                available_beds=available_beds,
                pending_visit_count=pending_by_prop.get(prop.id, 0),
                review_notes=prop.review_notes,
                rejection_reason=prop.rejection_reason,
                suspension_reason=prop.suspension_reason,
                cover_image_url=covers.get(prop.id),
                rooms=[
                    OwnerDashboardRoomItem(
                        id=r.id,
                        property_id=r.property_id,
                        sharing_type=cast(SharingType, r.sharing_type),
                        monthly_rent=r.monthly_rent,
                        total_beds=r.total_beds,
                        available_beds=r.available_beds,
                        is_active=r.is_active,
                        updated_at=r.updated_at,
                    )
                    for r in rooms
                ],
            )
        )

    return OwnerDashboardResponse(
        listing_counts=OwnerListingCounts(**counts_dict),
        pending_visit_requests_count=pending_visit_requests_count,
        enquiries=OwnerEnquiriesStatus(),
        stale_threshold_days=owner_dashboard_repo.STALE_AVAILABILITY_DAYS,
        needs_attention=OwnerNeedsAttention(
            stale_availability=[
                StaleAvailabilityAttentionItem(
                    property_id=pid,
                    property_name=pname,
                    last_availability_update_at=ts,
                )
                for pid, pname, ts in stale_rows
            ],
            pending_visits=[
                PendingVisitsAttentionItem(
                    property_id=pid,
                    property_name=pname,
                    pending_count=cnt,
                )
                for pid, pname, cnt in pending_visit_rows
            ],
            changes_requested=[
                ChangesRequestedAttentionItem(
                    property_id=pid,
                    property_name=pname,
                    review_notes=notes,
                )
                for pid, pname, notes in changes_rows
            ],
        ),
        properties=properties,
        total_properties=counts_dict["total"] if property_id is None else len(prop_rows),
        limit=limit,
        offset=offset,
    )


def analytics_bucket_starts(period: OwnerAnalyticsRange, today: date) -> list[date]:
    """First day of every bucket: 30 or 90 days, or this calendar month and the five before."""
    if period == "6m":
        this_month = today.year * 12 + today.month - 1
        return [date(n // 12, n % 12 + 1, 1) for n in range(this_month - 5, this_month + 1)]
    days = 30 if period == "30d" else 90
    return [today - timedelta(days=offset) for offset in range(days - 1, -1, -1)]


async def get_owner_analytics(
    session: AsyncSession,
    owner: User,
    period: OwnerAnalyticsRange,
    *,
    now: datetime | None = None,
) -> OwnerAnalyticsResponse:
    """Views and visit requests of every listing of the Owner, by IST day or month."""
    if not await is_owner_approved(session, owner.id):
        raise AppError(
            code="OWNER_NOT_APPROVED",
            message="Only active, approved owners may access owner analytics.",
            status_code=status.HTTP_403_FORBIDDEN,
            headers={"Cache-Control": PRIVATE_NO_STORE},
        )

    today = (now or datetime.now(UTC)).astimezone(_IST).date()
    starts = analytics_bucket_starts(period, today)
    first = starts[0]
    previous_first = first - (today - first + timedelta(days=1))

    views = await owner_dashboard_repo.get_daily_view_totals(
        session, owner.id, previous_first, today
    )
    visits = await owner_dashboard_repo.get_daily_visit_totals(
        session,
        owner.id,
        datetime.combine(first, time.min, tzinfo=_IST),
        datetime.combine(today + timedelta(days=1), time.min, tzinfo=_IST),
    )
    per_property = await owner_dashboard_repo.get_property_view_totals(
        session, owner.id, first, today
    )

    by_month = period == "6m"
    series = {day: OwnerAnalyticsBucket(period_start=day, views=0, visits=0) for day in starts}
    views_previous_period = 0
    for day, count in views.items():
        if day < first:
            views_previous_period += count
        else:
            series[day.replace(day=1) if by_month else day].views += count
    visits_by_property: dict[UUID, int] = {}
    for day, property_id, count in visits:
        series[day.replace(day=1) if by_month else day].visits += count
        visits_by_property[property_id] = visits_by_property.get(property_id, 0) + count
    views_by_property = dict(per_property)

    buckets = list(series.values())
    return OwnerAnalyticsResponse(
        range=period,
        bucket="month" if by_month else "day",
        period_start=first,
        period_end=today,
        views_total=sum(item.views for item in buckets),
        views_previous_period=views_previous_period,
        visits_total=sum(item.visits for item in buckets),
        views_series=buckets,
        properties=[
            OwnerAnalyticsProperty(
                property_id=pid,
                view_count=views_by_property.get(pid, 0),
                visit_count=visits_by_property.get(pid, 0),
            )
            for pid in dict.fromkeys([*views_by_property, *visits_by_property])
        ],
    )


def _room_not_found() -> AppError:
    return AppError(
        code="ROOM_NOT_FOUND",
        message="Room configuration not found.",
        status_code=status.HTTP_404_NOT_FOUND,
        headers={"Cache-Control": PRIVATE_NO_STORE},
    )


async def update_room_availability(
    session: AsyncSession,
    owner: User,
    room_id: UUID,
    payload: RoomAvailabilityUpdateRequest,
    *,
    client_ip: str | None = None,
) -> RoomAvailabilityUpdateResponse:
    """Atomically update available_beds, freshness timestamp, and audit log (T-23)."""
    property_id = await owner_dashboard_repo.get_owned_room_property_id(session, room_id, owner.id)
    if property_id is None:
        raise _room_not_found()

    # Follow the shared T-22 lock order:
    # property moderation advisory lock -> owner application lock -> property row -> room.
    await property_repo.acquire_property_moderation_lock(session, property_id)
    await host_application_repo.acquire_owner_application_lock(session, owner.id)
    if not await is_owner_approved(session, owner.id):
        raise AppError(
            code="OWNER_NOT_APPROVED",
            message="Only active, approved owners may update room availability.",
            status_code=status.HTTP_403_FORBIDDEN,
            headers={"Cache-Control": PRIVATE_NO_STORE},
        )

    prop = await property_repo.get_owner_property(session, property_id, owner.id, for_update=True)
    if prop is None:
        raise _room_not_found()
    # Activity is decided before listing status: an inactive room is uniformly not found.
    room = await owner_dashboard_repo.get_owned_active_room(session, prop.id, room_id, owner.id)
    if room is None:
        raise _room_not_found()

    if prop.status == "pending_review":
        raise AppError(
            code="PROPERTY_UNDER_REVIEW",
            message="Listings under review cannot update availability until review is complete.",
            status_code=status.HTTP_409_CONFLICT,
            headers={"Cache-Control": PRIVATE_NO_STORE},
        )
    if prop.status not in _AVAILABILITY_EDITABLE_STATUSES:
        raise AppError(
            code="PROPERTY_LOCKED",
            message="Availability cannot be updated in this listing status.",
            status_code=status.HTTP_409_CONFLICT,
            headers={"Cache-Control": PRIVATE_NO_STORE},
        )

    room_updated_utc = room.updated_at.astimezone(UTC)
    expected_utc = payload.expected_updated_at.astimezone(UTC)
    if expected_utc != room_updated_utc:
        raise AppError(
            code="STALE_AVAILABILITY_STATE",
            message="Room availability was updated elsewhere. Refresh and try again.",
            status_code=status.HTTP_409_CONFLICT,
            headers={"Cache-Control": PRIVATE_NO_STORE},
        )

    if payload.available_beds > room.total_beds:
        raise AppError(
            code="INVALID_BED_COUNT",
            message="available_beds cannot exceed total_beds.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"available_beds": "available_beds cannot exceed total_beds."},
            headers={"Cache-Control": PRIVATE_NO_STORE},
        )

    expected_iso = room_updated_utc.strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    updated_room, updated_prop = await owner_dashboard_repo.apply_room_availability_update(
        session,
        owner_id=owner.id,
        property_id=prop.id,
        room=room,
        available_beds=payload.available_beds,
        expected_updated_at_iso=expected_iso,
        client_ip=client_ip,
    )
    assert updated_prop.last_availability_update_at is not None
    return RoomAvailabilityUpdateResponse(
        room=_to_room_response(updated_room),
        property_id=updated_prop.id,
        last_availability_update_at=updated_prop.last_availability_update_at,
        is_availability_stale=False,
    )
