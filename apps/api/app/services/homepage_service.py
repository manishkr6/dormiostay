"""Public read-only homepage content service for T-25.

Provides typed, validated default published homepage configuration without
requiring T-34 administrative CMS tables or draft storage. T-34 will later
replace or extend this source with `homepage_sections` draft/publish/cache.
"""

from __future__ import annotations

from app.schemas.homepage import PublicHomepageResponse, PublicHomepageSection

DEFAULT_BUDGET_THRESHOLD = 8000


def get_public_homepage_content() -> PublicHomepageResponse:
    """Return the validated default published homepage configuration."""

    return PublicHomepageResponse(
        hero_title="Find a place that feels like home.",
        hero_subtitle=(
            "PGs, hostels, and co-living spaces for students across Sikkim. "
            "Discover verified stays near your campus, within your budget."
        ),
        budget_threshold=DEFAULT_BUDGET_THRESHOLD,
        sections=[
            PublicHomepageSection(
                key="hero",
                type="hero",
                title="Find a place that feels like home.",
                body=(
                    "PGs, hostels, and co-living spaces for students across Sikkim. "
                    "Discover verified stays near your campus, within your budget."
                ),
            ),
            PublicHomepageSection(
                key="browse_by_location",
                type="browse_by_location",
                title="Browse by Location",
            ),
            PublicHomepageSection(
                key="all_pgs",
                type="property_discovery",
                title="All PGs in Sikkim",
                body=(
                    "Browse verified PGs, hostels and co-living spaces across Gangtok "
                    "and nearby areas."
                ),
                data={"budget_threshold": DEFAULT_BUDGET_THRESHOLD},
            ),
            PublicHomepageSection(
                key="why_trust_dormiostay",
                type="trust_pillars",
                title="Why Trust DormioStay?",
                body=(
                    "Designed around student needs, transparent information and "
                    "smarter accommodation discovery."
                ),
            ),
            PublicHomepageSection(
                key="how_it_works",
                type="how_it_works",
                title="Find Your Next Home in Three Simple Steps",
            ),
            PublicHomepageSection(
                key="owner_cta",
                type="owner_cta",
                title="List Your Property on DormioStay",
            ),
        ],
    )
