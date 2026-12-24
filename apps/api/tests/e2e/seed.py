"""Deterministic synthetic data for the browser tests: fixed names, addresses and IDs.

`apps/web/e2e/support/accounts.ts` holds the same names. Rows are written by the restricted
runtime role under row-level security, as the application would write them.
"""

from __future__ import annotations

import base64
import hashlib
from datetime import UTC, datetime
from typing import Final
from uuid import UUID, uuid5

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.security import hash_password
from app.core.totp import encrypt_totp_secret
from app.db.models import (
    HostApplication,
    Location,
    Property,
    PropertyCategory,
    PropertyImage,
    PropertyLocation,
    RoomConfiguration,
    User,
    UserProfile,
)
from app.db.models.admin_mfa import AdminMfa
from app.db.session import system_transaction, verified_transaction
from scripts.seed_locations import SEED_RLS_ADMIN_UUID, seed_master_data
from tests.e2e.environment import CLOUD_NAME

PASSWORD: Final = "SyntheticStay#2026"
_NAMESPACE: Final = UUID("00000000-0000-0000-0000-000000000045")

# Separate accounts per story, because sign-in attempts per address are limited, as in production.
_ENROLLED_ADMINS = ("owner-spec", "admin-spec")
_NEW_ADMIN = "new"
_TENANTS = ("reporter", "visitor", "phone", "desktop")
_APPROVED_OWNERS = ("host", "photos")
_APPLICANTS = ("documents",)

# name, owner, status, rent, latitude, longitude
_LISTINGS: Final = (
    ("Kanchenjunga Student House", "host", "approved", 8500, 27.3174, 88.5986),
    ("Teesta Study Residency", "host", "approved", 7200, 27.3262, 88.6051),
    ("Misleading Photo Lodge", "host", "approved", 6100, 27.3331, 88.6129),
    ("Awaiting Approval House", "host", "pending_review", 9300, 27.3209, 88.6022),
    ("Photo Draft House", "photos", "draft", 6800, 27.3188, 88.5999),
)


def _id(name: str) -> UUID:
    return uuid5(_NAMESPACE, name)


def email(role: str, name: str) -> str:
    return f"{role}.{name}@example.com"


def totp_secret(name: str) -> str:
    """The administrator's authenticator key, derived from the name in both languages."""
    return base64.b32encode(hashlib.sha1(f"dormiostay-e2e:{name}".encode()).digest()).decode()


async def seed(factory: async_sessionmaker[AsyncSession], settings: Settings) -> None:
    now = datetime.now(UTC)
    async with verified_transaction(factory, SEED_RLS_ADMIN_UUID, "admin") as session:
        await seed_master_data(session)
        area = (await session.scalars(select(Location.id).where(Location.name == "Tadong"))).one()
        category = (
            await session.scalars(
                select(PropertyCategory.id).where(PropertyCategory.name == "Co-living")
            )
        ).one()

    password_hash = hash_password(PASSWORD)
    people = [
        *(("admin", name) for name in (*_ENROLLED_ADMINS, _NEW_ADMIN)),
        *(("tenant", name) for name in _TENANTS),
        *(("owner", name) for name in (*_APPROVED_OWNERS, *_APPLICANTS)),
    ]
    async with system_transaction(factory) as session:
        session.add_all(
            User(
                id=_id(f"{role}.{name}"),
                email=email(role, name),
                password_hash=password_hash,
                role=role,
                status="active",
                email_verified_at=now,
            )
            for role, name in people
        )
        await session.flush()
        session.add_all(
            UserProfile(user_id=_id(f"{role}.{name}"), full_name=f"Synthetic {name.title()}")
            for role, name in people
        )
        session.add_all(
            HostApplication(
                owner_id=_id(f"owner.{name}"),
                legal_name=f"Synthetic {name.title()}",
                contact_phone="+91 98000 00045",
                property_address="5th Mile, Tadong, Gangtok",
                status="approved" if name in _APPROVED_OWNERS else "draft",
                submitted_at=now if name in _APPROVED_OWNERS else None,
                reviewed_at=now if name in _APPROVED_OWNERS else None,
            )
            for name in (*_APPROVED_OWNERS, *_APPLICANTS)
        )

    async with system_transaction(factory) as session:
        for name in _ENROLLED_ADMINS:
            admin_id = _id(f"admin.{name}")
            secret = encrypt_totp_secret(totp_secret(name), admin_id, settings)
            session.add(AdminMfa(user_id=admin_id, encrypted_totp_secret=secret, enabled_at=now))

    async with system_transaction(factory) as session:
        for name, owner, status, rent, latitude, longitude in _LISTINGS:
            slug = name.lower().replace(" ", "-")
            listing = _id(slug)
            session.add(
                Property(
                    id=listing,
                    owner_id=_id(f"owner.{owner}"),
                    category_id=category,
                    name=name,
                    slug=slug,
                    description="Synthetic student accommodation for browser tests.",
                    gender_policy="coed",
                    food_policy="included",
                    visitor_policy="allowed_daytime",
                    smoking_policy="not_allowed",
                    status=status,
                    submitted_at=None if status == "draft" else now,
                    published_at=now if status == "approved" else None,
                    last_availability_update_at=now,
                )
            )
            await session.flush()
            session.add_all(
                [
                    PropertyLocation(
                        property_id=listing,
                        location_id=area,
                        private_full_address=f"Private address of {name}",
                        public_address_text="Tadong, near the campus",
                        latitude=latitude,
                        longitude=longitude,
                        public_latitude=latitude + 0.002,
                        public_longitude=longitude + 0.002,
                        show_exact_location=False,
                    ),
                    RoomConfiguration(
                        property_id=listing,
                        sharing_type="double",
                        monthly_rent=rent,
                        total_beds=4,
                        available_beds=2,
                        is_active=True,
                    ),
                ]
            )
            if status == "draft":
                continue  # its photo is uploaded by a test
            public_id = f"dormiostay/properties/{listing}/cover"
            session.add(
                PropertyImage(
                    property_id=listing,
                    cloudinary_public_id=public_id,
                    url=f"https://res.cloudinary.com/{CLOUD_NAME}/image/upload/v1/{public_id}.png",
                    alt_text=f"Front view of {name}",
                    is_cover=True,
                )
            )
