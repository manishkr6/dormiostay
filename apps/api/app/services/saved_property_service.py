"""Business rules for T-28 saved properties (tenant bookmarks of public listings)."""

from __future__ import annotations

import logging
from uuid import UUID

from fastapi import status
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.models import User
from app.db.repositories import saved_property_repo
from app.schemas.saved_property import (
    SAVED_PROPERTY_LIMIT,
    SavedPropertyEntry,
    SavedPropertyListResponse,
)
from app.services import property_service

logger = logging.getLogger(__name__)

PRIVATE_NO_STORE = "private, no-store"


def property_not_found() -> AppError:
    """The single response for unknown, hidden and malformed listing ids (T-27 semantics)."""
    return AppError(
        code="PROPERTY_NOT_FOUND",
        message="Property not found.",
        status_code=status.HTTP_404_NOT_FOUND,
        headers={"Cache-Control": PRIVATE_NO_STORE},
    )


def saved_limit_reached() -> AppError:
    return AppError(
        code="SAVED_LIMIT_REACHED",
        message=(
            f"You can save up to {SAVED_PROPERTY_LIMIT} properties. "
            "Remove a saved property to save another."
        ),
        status_code=status.HTTP_409_CONFLICT,
        headers={"Cache-Control": PRIVATE_NO_STORE},
    )


def _is_rls_violation(exc: DBAPIError) -> bool:
    orig = getattr(exc, "orig", None)
    cause = getattr(orig, "__cause__", None)
    sqlstate = getattr(orig, "sqlstate", None) or getattr(cause, "sqlstate", None)
    return sqlstate == "42501"


async def save_property(session: AsyncSession, tenant: User, property_id: UUID) -> None:
    """Idempotently bookmark a publicly visible listing for the tenant.

    Order matters: visibility is checked first, so an existing bookmark of a listing that has
    since become hidden cannot be used to probe it (uniform 404). The per-tenant advisory lock
    then serializes this tenant's saves until commit, so the existing-bookmark check, the
    200-limit count and the insert see every earlier committed save (READ COMMITTED takes a new
    snapshot per statement). An existing bookmark succeeds even at the limit.
    """
    if not await saved_property_repo.is_publicly_visible(session, property_id):
        raise property_not_found()
    await saved_property_repo.acquire_tenant_saved_lock(session, tenant.id)
    if await saved_property_repo.is_saved(session, tenant.id, property_id):
        return
    if await saved_property_repo.count_saved(session, tenant.id) >= SAVED_PROPERTY_LIMIT:
        raise saved_limit_reached()
    try:
        await saved_property_repo.insert_saved(session, tenant.id, property_id)
    except DBAPIError as exc:
        # The INSERT policy re-checks live tenancy and public visibility at write time; a
        # listing hidden between the check above and the insert gets the same uniform 404.
        if _is_rls_violation(exc):
            raise property_not_found() from None
        raise


async def remove_saved_property(session: AsyncSession, tenant: User, property_id: UUID) -> None:
    """Idempotently delete a bookmark, whether or not the listing is still available."""
    await saved_property_repo.delete_saved(session, tenant.id, property_id)


async def list_saved_properties(session: AsyncSession, tenant: User) -> SavedPropertyListResponse:
    """All bookmarks with public cards for available listings, from the caller's one snapshot.

    The session must be a REPEATABLE READ transaction so that bookmarks, availability, card
    fields and the total come from a single consistent snapshot.
    """
    saved = await saved_property_repo.list_saved(session, tenant.id)
    ids = [pid for pid, _ in saved]
    visible = await saved_property_repo.list_publicly_visible_ids(session, ids)
    cards = await property_service.project_public_cards_by_id(
        session, [pid for pid in ids if pid in visible]
    )
    items: list[SavedPropertyEntry] = []
    for pid, saved_at in saved:
        card = cards.get(pid)
        if pid in visible and card is None:
            # Not expected: the projection applies the same visibility rule in the same snapshot.
            logger.warning("saved_property_projection_missing")
        items.append(
            SavedPropertyEntry(
                property_id=pid,
                saved_at=saved_at,
                available=card is not None,
                property=card,
            )
        )
    return SavedPropertyListResponse(items=items, total=len(items), limit=SAVED_PROPERTY_LIMIT)
