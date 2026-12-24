"""Idempotent T-15 master-data seed script for Sikkim locations, institutions, and amenities."""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

API_DIR = Path(__file__).resolve().parents[1]
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from app.db.models import Amenity, Institution, Location, PropertyCategory  # noqa: E402
from app.db.repositories import master_data_repo  # noqa: E402
from app.db.session import async_url, create_engine, verified_transaction  # noqa: E402

# Deterministic sentinel UUID used strictly for RLS admin context during offline CLI seeding
# (never written to audit_logs.actor_id, which has a FK to users.id).
SEED_RLS_ADMIN_UUID = UUID("00000000-0000-0000-0000-000000000015")

# Stable references for the six prototype listings on newly seeded databases.
FIXTURE_NEIGHBOURHOOD_IDS = {
    "Tadong": UUID("b138d8f0-e5bc-46a8-a46a-37529daba78d"),
    "Ranipool": UUID("cdd1be6b-9646-4e72-87a3-ae4ebea8aa10"),
    "Majitar": UUID("6b34e2c7-ea08-4b8b-9c09-8086cfea4edd"),
}
FIXTURE_CATEGORY_IDS = {
    "Boys PG": UUID("2cc82ad7-5c10-4703-8ede-3d2ac1ced42a"),
    "Girls PG": UUID("94a3a262-d7e5-4ffa-a248-8797b0261d62"),
    "Co-living": UUID("c3d35e1c-573e-4465-a400-923790294a17"),
    "Hostels": UUID("57a3b1ff-6c57-4bf4-b4e9-3a82996d5012"),
}

GANGTOK_NEIGHBOURHOODS: tuple[tuple[str, int, list[str]], ...] = (
    ("Tadong", 1, ["5th Mile", "Near ICFAI Sikkim"]),
    ("Sichey", 2, []),
    ("Deorali", 3, []),
    ("MG Marg", 4, ["M.G. Marg", "Gangtok Central"]),
    ("Ranipool", 5, []),
    ("Majitar", 6, ["Near SMIT"]),
    ("Rangpo", 7, []),
)

# (latitude, longitude) of the places above, from Geoapify/OpenStreetMap (checked 2026-12-24).
# Tadong, Deorali and Sichey have no single centre: these are Tadong Ward, Deorali Ward and Lower
# Sichey. Country, state and district rows stay empty, because no point stands for them.
LOCATION_COORDINATES: dict[tuple[str, str], tuple[float, float]] = {
    ("city", "Gangtok"): (27.32905, 88.61227),
    ("neighbourhood", "Tadong"): (27.31159, 88.5922),
    ("neighbourhood", "Sichey"): (27.33637, 88.60067),
    ("neighbourhood", "Deorali"): (27.31936, 88.6065),
    ("neighbourhood", "MG Marg"): (27.32845, 88.61239),
    ("neighbourhood", "Ranipool"): (27.29416, 88.58963),
    ("neighbourhood", "Majitar"): (27.1848, 88.50301),
    ("neighbourhood", "Rangpo"): (27.17444, 88.53034),
}

STARTER_AMENITIES: tuple[tuple[str, str], ...] = (
    ("Wi-Fi", "wifi"),
    ("Laundry", "shirt"),
    ("Geyser", "flame"),
    ("Meals", "utensils"),
    ("CCTV", "camera"),
    ("Power backup", "zap"),
    ("Study desk", "book-open"),
    ("Parking", "car"),
)


async def seed_master_data(session: AsyncSession) -> dict[str, int]:
    """Seed initial Sikkim hierarchy, ICFAI University Sikkim, amenities, and categories.

    Idempotent: existing rows matched by natural key are preserved as-is without
    reactivating intentionally deactivated (`is_active=False`) records. The one exception is an
    active location without coordinates, which receives the known ones; saved coordinates are kept.
    """
    await master_data_repo.lock_catalog_writes(session)
    counts = {"locations": 0, "institutions": 0, "amenities": 0, "categories": 0}

    async def insert_seed(
        row: Location | Institution | Amenity | PropertyCategory, kind: str
    ) -> None:
        session.add(row)
        await session.flush()
        await master_data_repo.append_master_data_audit(
            session,
            actor_id=SEED_RLS_ADMIN_UUID,
            action=f"{kind}.seed",
            target_type=kind,
            target_id=row.id,
            before=None,
            after={"name": row.name},
            ip=None,
            seed=True,
        )

    async def fill_coordinates(loc: Location) -> Location:
        known = LOCATION_COORDINATES.get((loc.type, loc.name))
        if known and loc.is_active and loc.latitude is None and loc.longitude is None:
            loc.latitude, loc.longitude = known
            await session.flush()
            counts["locations"] += 1
            await master_data_repo.append_master_data_audit(
                session,
                actor_id=SEED_RLS_ADMIN_UUID,
                action="location.seed",
                target_type="location",
                target_id=loc.id,
                before={"latitude": None, "longitude": None},
                after={"latitude": known[0], "longitude": known[1]},
                ip=None,
                seed=True,
            )
        return loc

    async def ensure_loc(
        name: str,
        loc_type: str,
        parent_id: UUID | None,
        display_order: int = 0,
        aliases: list[str] | None = None,
    ) -> Location:
        seed_id = FIXTURE_NEIGHBOURHOOD_IDS.get(name) if loc_type == "neighbourhood" else None
        if seed_id is not None:
            seeded = await session.get(Location, seed_id)
            if seeded is not None:
                return await fill_coordinates(seeded)
        existing = await master_data_repo.find_duplicate_location(
            session, name=name, loc_type=loc_type, parent_id=parent_id
        )
        if existing is not None:
            return await fill_coordinates(existing)
        latitude, longitude = LOCATION_COORDINATES.get((loc_type, name), (None, None))
        counts["locations"] += 1
        loc = Location(
            id=seed_id,
            name=name,
            type=loc_type,
            parent_id=parent_id,
            display_order=display_order,
            aliases=aliases or [],
            latitude=latitude,
            longitude=longitude,
            is_active=True,
        )
        await insert_seed(loc, "location")
        return loc

    india = await ensure_loc("India", "country", None, 1)
    sikkim = await ensure_loc("Sikkim", "state", india.id, 1)
    east_sikkim = await ensure_loc("East Sikkim", "district", sikkim.id, 1)
    gangtok = await ensure_loc("Gangtok", "city", east_sikkim.id, 1, ["Gangtok Central"])

    neighbourhoods: dict[str, Location] = {}
    for name, order, aliases in GANGTOK_NEIGHBOURHOODS:
        neighbourhoods[name] = await ensure_loc(name, "neighbourhood", gangtok.id, order, aliases)

    tadong = neighbourhoods["Tadong"]
    inst_name = "ICFAI University Sikkim"
    existing_inst = await master_data_repo.find_duplicate_institution(
        session, name=inst_name, location_id=tadong.id
    )
    if existing_inst is None:
        await insert_seed(
            Institution(
                name=inst_name,
                aliases=["ICFAI Sikkim", "ICFAI University"],
                location_id=tadong.id,
                latitude=None,
                longitude=None,
                is_active=True,
            ),
            "institution",
        )
        counts["institutions"] += 1

    for amenity_name, icon in STARTER_AMENITIES:
        if await master_data_repo.find_duplicate_amenity(session, name=amenity_name) is None:
            await insert_seed(Amenity(name=amenity_name, icon=icon, is_active=True), "amenity")
            counts["amenities"] += 1

    for category_name, seed_id in FIXTURE_CATEGORY_IDS.items():
        if await session.get(PropertyCategory, seed_id) is not None:
            continue
        if (
            await master_data_repo.find_duplicate_property_category(session, name=category_name)
            is None
        ):
            await insert_seed(
                PropertyCategory(id=seed_id, name=category_name, is_active=True),
                "property_category",
            )
            counts["categories"] += 1

    await session.flush()
    return counts


async def run_seed(database_url: str) -> dict[str, int]:
    """Execute idempotent seed inside one verified transaction on a local database."""
    url = async_url(database_url)
    host = (url.host or "").lower()
    if host not in {"localhost", "127.0.0.1", "::1"}:
        raise RuntimeError("Refusing to run seed_locations against a non-local database target.")
    engine = create_engine(
        url.set(host="127.0.0.1" if host == "localhost" else host).render_as_string(
            hide_password=False
        )
    )
    try:
        factory = async_sessionmaker(engine, expire_on_commit=False)
        async with verified_transaction(
            factory, user_id=SEED_RLS_ADMIN_UUID, role="admin"
        ) as session:
            return await seed_master_data(session)
    finally:
        await engine.dispose()


def main() -> None:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise SystemExit("DATABASE_URL environment variable is required.")
    inserted = asyncio.run(run_seed(database_url))
    print(f"T-15 seed complete: {inserted}")


if __name__ == "__main__":
    main()
