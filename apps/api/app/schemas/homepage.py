"""Public read-only homepage response schemas for T-25."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class PublicHomepageSection(BaseModel):
    """Published homepage section descriptor."""

    model_config = ConfigDict(extra="forbid")

    key: str = Field(min_length=1, max_length=64)
    type: str = Field(min_length=1, max_length=64)
    title: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, max_length=1000)
    data: dict[str, object] | None = None


class PublicHomepageResponse(BaseModel):
    """Read-only public homepage payload consumed by Web and Native discovery."""

    model_config = ConfigDict(extra="forbid")

    hero_title: str = Field(min_length=1, max_length=200)
    hero_subtitle: str = Field(min_length=1, max_length=500)
    budget_threshold: int = Field(ge=1000, le=100_000)
    sections: list[PublicHomepageSection] = Field(default_factory=list)
