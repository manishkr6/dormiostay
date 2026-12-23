"""Repository for the append-only record of accepted policy versions (T-44)."""

from uuid import UUID

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import PolicyAcceptance


async def record_policy_acceptances(
    session: AsyncSession, *, user_id: UUID, terms_version: str, privacy_version: str
) -> None:
    """Insert both acceptances in one statement, in the caller's transaction.

    The runtime role may insert these three columns and read nothing, so the statement has no
    RETURNING. The database sets `id` and `accepted_at`.
    """
    await session.execute(
        insert(PolicyAcceptance.__table__)  # type: ignore[arg-type]
        .values(
            [
                {"user_id": user_id, "document": "terms", "version": terms_version},
                {"user_id": user_id, "document": "privacy", "version": privacy_version},
            ]
        )
        .inline()
    )
