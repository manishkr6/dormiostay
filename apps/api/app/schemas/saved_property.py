"""T-28 saved-properties API contract (shared by Web and the future native T-28M client)."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.property import PublicPropertySearchItem

SAVED_PROPERTY_LIMIT = 200


class SavedPropertyEntry(BaseModel):
    """One bookmark. Unavailable entries carry no listing detail: only the saved-record identity,
    its timestamp and `available = false`, so a hidden listing never leaks through a bookmark."""

    property_id: UUID = Field(description="Saved listing id; pass it to DELETE /saved/{id}.")
    saved_at: datetime
    available: bool = Field(
        description="True when the listing is publicly visible now (the T-27 detail rule)."
    )
    property: PublicPropertySearchItem | None = Field(
        default=None,
        description="The public card projection when available; null when unavailable.",
    )


class SavedPropertyListResponse(BaseModel):
    """Every bookmark of the signed-in tenant, newest first, read from one snapshot."""

    items: list[SavedPropertyEntry]
    total: int = Field(description="Number of bookmarks in `items` (available or not).")
    limit: int = Field(default=SAVED_PROPERTY_LIMIT, description="Per-tenant bookmark limit.")
