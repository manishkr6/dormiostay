"""T-03 foundation models; later-ticket tables are deliberately absent."""

from datetime import date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, INET, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base as Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('tenant', 'owner', 'admin')", name="role"),
        CheckConstraint("status IN ('active', 'suspended', 'banned')", name="status"),
        CheckConstraint("failed_login_count >= 0", name="failed_login_count"),
        Index("uq_users_email_ci", func.lower(text("email")), unique=True),
    )
    email: Mapped[str] = mapped_column(Text)
    password_hash: Mapped[str] = mapped_column(Text)
    role: Mapped[str] = mapped_column(Text, server_default="tenant")
    status: Mapped[str] = mapped_column(Text, server_default="active")
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    failed_login_count: Mapped[int] = mapped_column(Integer, server_default="0")
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    profile: Mapped["UserProfile | None"] = relationship(back_populates="user", lazy="raise")
    sessions: Mapped[list["UserSession"]] = relationship(back_populates="user", lazy="raise")
    verification_tokens: Mapped[list["EmailVerificationToken"]] = relationship(lazy="raise")
    reset_tokens: Mapped[list["PasswordResetToken"]] = relationship(lazy="raise")


class Location(Base):
    __tablename__ = "locations"
    __table_args__ = (
        CheckConstraint("latitude BETWEEN -90 AND 90", name="latitude"),
        CheckConstraint("longitude BETWEEN -180 AND 180", name="longitude"),
        CheckConstraint(
            "type IN ('country','state','district','city','neighbourhood')", name="type"
        ),
        CheckConstraint("parent_id IS NULL OR parent_id <> id", name="parent"),
        Index(
            "ix_locations_name_trgm",
            "name",
            postgresql_using="gin",
            postgresql_ops={"name": "gin_trgm_ops"},
        ),
    )
    name: Mapped[str] = mapped_column(Text)
    type: Mapped[str] = mapped_column(Text)
    parent_id: Mapped[UUID | None] = mapped_column(ForeignKey("locations.id"), index=True)
    latitude: Mapped[float | None]
    longitude: Mapped[float | None]
    aliases: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    display_order: Mapped[int] = mapped_column(Integer, server_default="0")
    parent: Mapped["Location | None"] = relationship(remote_side="Location.id", lazy="raise")
    institutions: Mapped[list["Institution"]] = relationship(
        back_populates="location", lazy="raise"
    )


class Institution(Base):
    __tablename__ = "institutions"
    __table_args__ = (
        CheckConstraint("latitude BETWEEN -90 AND 90", name="latitude"),
        CheckConstraint("longitude BETWEEN -180 AND 180", name="longitude"),
    )
    name: Mapped[str] = mapped_column(Text)
    aliases: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    location_id: Mapped[UUID] = mapped_column(ForeignKey("locations.id"), index=True)
    latitude: Mapped[float | None]
    longitude: Mapped[float | None]
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    location: Mapped[Location] = relationship(back_populates="institutions", lazy="raise")


Index(
    "ix_locations_aliases_trgm",
    func.dormiostay_alias_text(Location.aliases).label("aliases_text"),
    postgresql_using="gin",
    postgresql_ops={"aliases_text": "gin_trgm_ops"},
)


class UserProfile(Base):
    __tablename__ = "user_profiles"
    __table_args__ = (
        CheckConstraint("preferred_budget_min >= 0", name="budget_min"),
        CheckConstraint("preferred_budget_max >= preferred_budget_min", name="budget_range"),
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), unique=True)
    full_name: Mapped[str] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(Text)
    avatar_url: Mapped[str | None] = mapped_column(Text)
    gender: Mapped[str | None] = mapped_column(Text)
    preferred_budget_min: Mapped[int | None] = mapped_column(Integer)
    preferred_budget_max: Mapped[int | None] = mapped_column(Integer)
    preferred_areas: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    institution_id: Mapped[UUID | None] = mapped_column(ForeignKey("institutions.id"), index=True)
    user: Mapped[User] = relationship(back_populates="profile", lazy="raise")
    institution: Mapped[Institution | None] = relationship(lazy="raise")


class UserSession(Base):
    # Earlier schema revisions omit the Admin-only column. Fetch defaults on demand.
    __mapper_args__ = {"eager_defaults": False}
    __tablename__ = "user_sessions"
    __table_args__ = (CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="token_hash"),)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    last_activity_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    absolute_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revocation_reason: Mapped[str | None] = mapped_column(Text)
    mfa_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), deferred=True, server_default=text("NULL")
    )
    user: Mapped[User] = relationship(back_populates="sessions", lazy="raise")


class TokenColumns:
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class EmailVerificationToken(TokenColumns, Base):
    __tablename__ = "email_verification_tokens"
    __table_args__ = (CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="token_hash"),)


class PasswordResetToken(TokenColumns, Base):
    __tablename__ = "password_reset_tokens"
    __table_args__ = (CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="token_hash"),)


class Amenity(Base):
    __tablename__ = "amenities"
    name: Mapped[str] = mapped_column(Text, unique=True)
    icon: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))


class PropertyCategory(Base):
    __tablename__ = "property_categories"
    name: Mapped[str] = mapped_column(Text, unique=True)
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_logs_created_at_id", text("created_at DESC"), text("id DESC")),
    )
    actor_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"), index=True)
    action: Mapped[str] = mapped_column(Text)
    target_type: Mapped[str] = mapped_column(Text)
    target_id: Mapped[UUID | None]
    before: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    after: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    reason: Mapped[str | None] = mapped_column(Text)
    ip: Mapped[str | None] = mapped_column(INET)
    actor: Mapped[User | None] = relationship(lazy="raise")


class PolicyAcceptance(Base):
    """T-44 append-only record of the policy versions a person accepted at signup."""

    __tablename__ = "policy_acceptances"
    __table_args__ = (
        CheckConstraint("document IN ('terms', 'privacy')", name="document"),
        CheckConstraint("btrim(version) <> ''", name="version"),
        UniqueConstraint("user_id", "document", "version"),
    )
    # No Python default: the runtime role may not write `id`, so the database generates it.
    id: Mapped[UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    created_at = None  # type: ignore[assignment]
    updated_at = None  # type: ignore[assignment]
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    document: Mapped[str] = mapped_column(Text)
    version: Mapped[str] = mapped_column(Text)
    accepted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class PlatformSetting(Base):
    __tablename__ = "platform_settings"
    key: Mapped[str] = mapped_column(Text, unique=True)
    value: Mapped[dict[str, Any]] = mapped_column(JSONB)


class HostApplication(Base):
    __tablename__ = "host_applications"
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), unique=True)
    status: Mapped[str] = mapped_column(Text, server_default=text("'draft'"))
    legal_name: Mapped[str] = mapped_column(Text)
    business_name: Mapped[str | None] = mapped_column(Text)
    contact_phone: Mapped[str] = mapped_column(Text)
    property_address: Mapped[str] = mapped_column(Text)
    city_location_id: Mapped[UUID | None] = mapped_column(ForeignKey("locations.id"))
    notes: Mapped[str | None] = mapped_column(Text)
    review_notes: Mapped[str | None] = mapped_column(Text)
    reviewed_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    documents: Mapped[list["VerificationDocument"]] = relationship(
        back_populates="application", lazy="raise"
    )


class VerificationDocument(Base):
    __tablename__ = "verification_documents"
    application_id: Mapped[UUID] = mapped_column(ForeignKey("host_applications.id"), index=True)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    doc_type: Mapped[str] = mapped_column(Text)
    storage_key: Mapped[str] = mapped_column(Text, unique=True)
    content_type: Mapped[str] = mapped_column(Text)
    size_bytes: Mapped[int] = mapped_column()
    status: Mapped[str] = mapped_column(Text, server_default=text("'uploaded'"))
    application: Mapped[HostApplication] = relationship(back_populates="documents", lazy="raise")


class Property(Base):
    __tablename__ = "properties"
    __table_args__ = (
        CheckConstraint("char_length(btrim(name)) BETWEEN 3 AND 160", name="name_length"),
        CheckConstraint(
            "status IN ('draft', 'pending_review', 'changes_requested', 'approved', "
            "'rejected', 'suspended', 'archived')",
            name="status",
        ),
        CheckConstraint(
            "verification_status IN ('unverified', 'verified')",
            name="verification_status",
        ),
        CheckConstraint(
            "gender_policy IS NULL OR gender_policy IN ('boys', 'girls', 'coed')",
            name="gender_policy",
        ),
        CheckConstraint(
            "food_policy IS NULL OR food_policy IN ('included', 'optional', 'not_provided')",
            name="food_policy",
        ),
        CheckConstraint(
            "visitor_policy IS NULL OR visitor_policy IN "
            "('allowed_daytime', 'restricted', 'not_allowed')",
            name="visitor_policy",
        ),
        CheckConstraint(
            "smoking_policy IS NULL OR smoking_policy IN "
            "('allowed', 'designated_area', 'not_allowed')",
            name="smoking_policy",
        ),
        CheckConstraint("view_count >= 0", name="view_count"),
        CheckConstraint("review_version >= 1", name="review_version"),
        Index("ix_properties_status_published_at", "status", "published_at"),
        Index("ix_properties_status_submitted_at", "status", "submitted_at"),
    )
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), index=True)
    name: Mapped[str] = mapped_column(Text)
    slug: Mapped[str] = mapped_column(Text, unique=True)
    category_id: Mapped[UUID] = mapped_column(
        ForeignKey("property_categories.id", ondelete="RESTRICT"), index=True
    )
    description: Mapped[str | None] = mapped_column(Text)
    gender_policy: Mapped[str | None] = mapped_column(Text)
    food_policy: Mapped[str | None] = mapped_column(Text)
    visitor_policy: Mapped[str | None] = mapped_column(Text)
    curfew_time: Mapped[str | None] = mapped_column(Text)
    smoking_policy: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default=text("'draft'"))
    review_version: Mapped[int] = mapped_column(Integer, server_default=text("1"))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    review_notes: Mapped[str | None] = mapped_column(Text)
    rejection_reason: Mapped[str | None] = mapped_column(Text)
    suspension_reason: Mapped[str | None] = mapped_column(Text)
    verification_status: Mapped[str] = mapped_column(Text, server_default=text("'unverified'"))
    verified_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_availability_update_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    view_count: Mapped[int] = mapped_column(Integer, server_default="0")
    location: Mapped["PropertyLocation | None"] = relationship(
        back_populates="property", uselist=False, lazy="raise"
    )
    rooms: Mapped[list["RoomConfiguration"]] = relationship(back_populates="property", lazy="raise")
    images: Mapped[list["PropertyImage"]] = relationship(back_populates="property", lazy="raise")
    amenities: Mapped[list["PropertyAmenity"]] = relationship(
        back_populates="property", lazy="raise"
    )


class PropertyLocation(Base):
    __tablename__ = "property_locations"
    __table_args__ = (
        CheckConstraint(
            "strpos(lower(regexp_replace(public_address_text, '[[:space:]]+', ' ', 'g')), "
            "lower(btrim(regexp_replace(private_full_address, '[[:space:]]+', ' ', 'g')))) = "
            "0 AND strpos(lower(regexp_replace(coalesce(landmark, ''), '[[:space:]]+', ' ', "
            "'g')), lower(btrim(regexp_replace(private_full_address, '[[:space:]]+', ' ', "
            "'g')))) = 0 ",
            name="public_address",
        ),
        CheckConstraint(
            "(show_exact_location AND public_latitude = latitude AND public_longitude = "
            "longitude) OR (NOT show_exact_location AND (sin(radians(public_latitude - "
            "latitude) / 2)^2 + cos(radians(latitude)) * cos(radians(public_latitude)) * "
            "sin(radians(public_longitude - longitude) / 2)^2) >= sin(radians(0.000999) / "
            "2)^2) ",
            name="public_pin",
        ),
        CheckConstraint("latitude BETWEEN -90 AND 90", name="latitude"),
        CheckConstraint("longitude BETWEEN -180 AND 180", name="longitude"),
        CheckConstraint("public_latitude BETWEEN -90 AND 90", name="public_latitude"),
        CheckConstraint("public_longitude BETWEEN -180 AND 180", name="public_longitude"),
        Index(
            "ix_property_locations_public_coords",
            "public_latitude",
            "public_longitude",
        ),
    )
    property_id: Mapped[UUID] = mapped_column(
        ForeignKey("properties.id", ondelete="CASCADE"), unique=True
    )
    location_id: Mapped[UUID] = mapped_column(
        ForeignKey("locations.id", ondelete="RESTRICT"), index=True
    )
    private_full_address: Mapped[str] = mapped_column(Text)
    public_address_text: Mapped[str] = mapped_column(Text)
    latitude: Mapped[float] = mapped_column()
    longitude: Mapped[float] = mapped_column()
    public_latitude: Mapped[float] = mapped_column()
    public_longitude: Mapped[float] = mapped_column()
    show_exact_location: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    landmark: Mapped[str | None] = mapped_column(Text)
    property: Mapped[Property] = relationship(back_populates="location", lazy="raise")


class RoomConfiguration(Base):
    __tablename__ = "room_configurations"
    __table_args__ = (
        CheckConstraint(
            "sharing_type IN ('single', 'double', 'triple', 'four')",
            name="sharing_type",
        ),
        CheckConstraint("monthly_rent > 0", name="monthly_rent"),
        CheckConstraint("security_deposit >= 0", name="security_deposit"),
        CheckConstraint("total_beds > 0", name="total_beds"),
        CheckConstraint(
            "available_beds >= 0 AND available_beds <= total_beds",
            name="available_beds",
        ),
        Index(
            "ix_room_configurations_search",
            "property_id",
            "monthly_rent",
            "sharing_type",
            "available_beds",
        ),
    )
    property_id: Mapped[UUID] = mapped_column(
        ForeignKey("properties.id", ondelete="CASCADE"), index=True
    )
    sharing_type: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    monthly_rent: Mapped[int] = mapped_column(Integer)
    security_deposit: Mapped[int] = mapped_column(Integer, server_default="0")
    additional_charges: Mapped[str | None] = mapped_column(Text)
    total_beds: Mapped[int] = mapped_column(Integer)
    available_beds: Mapped[int] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    # Clients use this as the room version, so it must never move back. now() is when the
    # transaction began, which may be before another writer committed while this one waited for
    # the lock. Same rule as the availability trigger in migration 0012.
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.greatest(
            func.clock_timestamp(),
            text("room_configurations.updated_at + interval '1 microsecond'"),
        ),
    )
    property: Mapped[Property] = relationship(back_populates="rooms", lazy="raise")


class PropertyImage(Base):
    __tablename__ = "property_images"
    __table_args__ = (
        CheckConstraint("sort_order >= 0", name="sort_order"),
        Index(
            "uq_property_images_cover",
            "property_id",
            unique=True,
            postgresql_where=text("is_cover AND is_active"),
        ),
    )
    property_id: Mapped[UUID] = mapped_column(
        ForeignKey("properties.id", ondelete="CASCADE"), index=True
    )
    cloudinary_public_id: Mapped[str] = mapped_column(Text)
    url: Mapped[str] = mapped_column(Text)
    alt_text: Mapped[str] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(Integer, server_default="0")
    is_cover: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    property: Mapped[Property] = relationship(back_populates="images", lazy="raise")


class ListingDailyView(Base):
    """Deduplicated public views of one listing on one IST day (written with the T-27 counter)."""

    __tablename__ = "listing_daily_views"
    __table_args__ = (
        CheckConstraint("view_count >= 0", name="view_count"),
        UniqueConstraint("property_id", "view_date"),
    )
    # No Python default: the runtime role may not write `id`, so the database generates it.
    id: Mapped[UUID] = mapped_column(primary_key=True, server_default=func.gen_random_uuid())
    created_at = None  # type: ignore[assignment]
    updated_at = None  # type: ignore[assignment]
    property_id: Mapped[UUID] = mapped_column(ForeignKey("properties.id", ondelete="CASCADE"))
    view_date: Mapped[date] = mapped_column(Date)
    view_count: Mapped[int] = mapped_column(Integer, server_default="0")


class PropertyAmenity(Base):
    __tablename__ = "property_amenities"
    __table_args__ = (
        UniqueConstraint(
            "property_id",
            "amenity_id",
            name="uq_property_amenities_property_id_amenity_id",
        ),
    )
    property_id: Mapped[UUID] = mapped_column(
        ForeignKey("properties.id", ondelete="CASCADE"), index=True
    )
    amenity_id: Mapped[UUID] = mapped_column(
        ForeignKey("amenities.id", ondelete="RESTRICT"), index=True
    )
    property: Mapped[Property] = relationship(back_populates="amenities", lazy="raise")


class Visit(Base):
    __tablename__ = "visits"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'accepted', 'rejected', 'reschedule_requested', "
            "'confirmed', 'completed', 'cancelled', 'no_show')",
            name="status",
        ),
        CheckConstraint("message IS NULL OR char_length(message) <= 500", name="message_length"),
        CheckConstraint(
            "owner_response_note IS NULL OR char_length(owner_response_note) <= 500",
            name="owner_response_note_length",
        ),
        Index("ix_visits_tenant_id_created_at", "tenant_id", "created_at"),
        Index("ix_visits_property_id_status", "property_id", "status"),
        Index(
            "uq_visits_active_tenant_property",
            "tenant_id",
            "property_id",
            unique=True,
            postgresql_where=text(
                "status IN ('pending', 'accepted', 'reschedule_requested', 'confirmed')"
            ),
        ),
    )
    property_id: Mapped[UUID] = mapped_column(ForeignKey("properties.id", ondelete="CASCADE"))
    room_configuration_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("room_configurations.id", ondelete="SET NULL")
    )
    tenant_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    requested_datetime: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    proposed_datetime: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    message: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="pending")
    owner_response_note: Mapped[str | None] = mapped_column(Text)
    tenant_confirmed_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    property: Mapped[Property] = relationship(lazy="raise")
    room_configuration: Mapped[RoomConfiguration | None] = relationship(lazy="raise")
    tenant: Mapped[User] = relationship(lazy="raise")
    events: Mapped[list["VisitEvent"]] = relationship(back_populates="visit", lazy="raise")


class VisitEvent(Base):
    __tablename__ = "visit_events"
    __table_args__ = (
        CheckConstraint(
            "actor_role IN ('tenant', 'owner', 'admin', 'system')",
            name="actor_role",
        ),
        CheckConstraint(
            "action IN ('create', 'cancel', 'accept', 'reject', 'propose_new_time', "
            "'confirm_new_time', 'tenant_confirm_completed', 'mark_no_show')",
            name="action",
        ),
        CheckConstraint(
            "from_status IS NULL OR from_status IN ('pending', 'accepted', 'rejected', "
            "'reschedule_requested', 'confirmed', 'completed', 'cancelled', 'no_show')",
            name="from_status",
        ),
        CheckConstraint(
            "to_status IN ('pending', 'accepted', 'rejected', 'reschedule_requested', "
            "'confirmed', 'completed', 'cancelled', 'no_show')",
            name="to_status",
        ),
        CheckConstraint("note IS NULL OR char_length(note) <= 500", name="note_length"),
        Index("ix_visit_events_visit_id_created_at", "visit_id", "created_at"),
    )
    updated_at = None  # type: ignore[assignment]
    visit_id: Mapped[UUID] = mapped_column(ForeignKey("visits.id", ondelete="CASCADE"))
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    actor_role: Mapped[str] = mapped_column(Text)
    action: Mapped[str] = mapped_column(Text)
    from_status: Mapped[str | None] = mapped_column(Text)
    to_status: Mapped[str] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    scheduled_datetime: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    visit: Mapped[Visit] = relationship(back_populates="events", lazy="raise")


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            "link IS NULL OR ("
            "left(link, 1) = '/' AND left(link, 2) <> '//' AND position('\\\\' in link) = 0"
            ")",
            name="link_relative",
        ),
        Index("ix_notifications_user_created", "user_id", "created_at", "id"),
    )

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    type: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(Text)
    property_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("properties.id", ondelete="SET NULL")
    )
    email_outbox_id: Mapped[UUID | None]
    dedupe_key: Mapped[str | None] = mapped_column(Text)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PropertyReview(Base):
    """Visit-gated tenant review for a stay, with optional sub-ratings and single owner reply."""

    __tablename__ = "property_reviews"
    __table_args__ = (
        CheckConstraint("rating BETWEEN 1 AND 5", name="rating"),
        CheckConstraint(
            "cleanliness_rating IS NULL OR cleanliness_rating BETWEEN 1 AND 5",
            name="cleanliness_rating",
        ),
        CheckConstraint(
            "food_rating IS NULL OR food_rating BETWEEN 1 AND 5",
            name="food_rating",
        ),
        CheckConstraint(
            "wifi_power_rating IS NULL OR wifi_power_rating BETWEEN 1 AND 5",
            name="wifi_power_rating",
        ),
        CheckConstraint(
            "safety_rating IS NULL OR safety_rating BETWEEN 1 AND 5",
            name="safety_rating",
        ),
        CheckConstraint(
            "comment IS NULL OR char_length(comment) <= 500",
            name="comment_length",
        ),
        CheckConstraint(
            "owner_reply IS NULL OR char_length(owner_reply) <= 500",
            name="owner_reply_length",
        ),
        CheckConstraint(
            "(owner_reply IS NULL) = (owner_replied_at IS NULL)",
            name="owner_reply_pair",
        ),
        CheckConstraint("status IN ('published', 'hidden')", name="status"),
        Index(
            "uq_property_reviews_live_visit",
            "visit_request_id",
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
        Index(
            "ix_property_reviews_property_status_created_at",
            "property_id",
            "status",
            text("created_at DESC"),
        ),
    )
    property_id: Mapped[UUID] = mapped_column(ForeignKey("properties.id", ondelete="CASCADE"))
    tenant_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    visit_request_id: Mapped[UUID] = mapped_column(ForeignKey("visits.id", ondelete="CASCADE"))
    rating: Mapped[int] = mapped_column(SmallInteger)
    cleanliness_rating: Mapped[int | None] = mapped_column(SmallInteger)
    food_rating: Mapped[int | None] = mapped_column(SmallInteger)
    wifi_power_rating: Mapped[int | None] = mapped_column(SmallInteger)
    safety_rating: Mapped[int | None] = mapped_column(SmallInteger)
    comment: Mapped[str | None] = mapped_column(Text)
    owner_reply: Mapped[str | None] = mapped_column(Text)
    owner_replied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(Text, server_default="published")
    moderation_reason: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Report(Base):
    """T-32 complaint. Handler, notes and sanctions live only in `moderation_actions`."""

    __tablename__ = "reports"
    __table_args__ = (
        CheckConstraint("target_type IN ('listing', 'user', 'review')", name="target"),
        CheckConstraint("(target_type = 'user') = (visit_id IS NOT NULL)", name="visit"),
        CheckConstraint(
            "(target_type = 'listing' AND reason IN ('inaccurate_details', 'fake_or_scam', "
            "'wrong_price_or_availability', 'unsafe', 'inappropriate_content', 'other')) "
            "OR (target_type = 'user' AND reason IN ('harassment', 'fraud', "
            "'no_show_or_misconduct', 'other')) "
            "OR (target_type = 'review' AND reason IN ('inappropriate_content', 'fake_or_scam', "
            "'harassment', 'unsafe', 'other'))",
            name="reason",
        ),
        CheckConstraint(
            "char_length(details) <= 1000 AND char_length(btrim(details)) >= 10", name="details"
        ),
        CheckConstraint(
            "status IN ('pending', 'under_investigation', 'action_required', 'resolved', "
            "'dismissed')",
            name="status",
        ),
        CheckConstraint("reporter_id <> target_id", name="not_self"),
        CheckConstraint("review_version >= 1", name="review_version"),
        Index("ix_reports_status_created_at", "status", "created_at"),
        Index("ix_reports_reporter_id_created_at", "reporter_id", "created_at"),
        Index("ix_reports_target", "target_type", "target_id"),
        Index(
            "uq_reports_open_reporter_target",
            "reporter_id",
            "target_type",
            "target_id",
            unique=True,
            postgresql_where=text(
                "status IN ('pending', 'under_investigation', 'action_required')"
            ),
        ),
    )
    reporter_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    target_type: Mapped[str] = mapped_column(Text)
    target_id: Mapped[UUID]
    visit_id: Mapped[UUID | None] = mapped_column(ForeignKey("visits.id"))
    reason: Mapped[str] = mapped_column(Text)
    details: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="pending")
    review_version: Mapped[int] = mapped_column(Integer, server_default=text("1"))


class ModerationAction(Base):
    """T-32 append-only, Admin-only record of each moderation action and its reasons."""

    __tablename__ = "moderation_actions"
    __table_args__ = (
        CheckConstraint(
            "action IN ('investigate', 'require_action', 'resolve', 'dismiss', 'hide_listing', "
            "'suspend_user', 'restore_listing', 'reactivate_user', 'hide_review', "
            "'restore_review')",
            name="action",
        ),
        CheckConstraint("target_type IN ('listing', 'user', 'review')", name="target"),
        CheckConstraint(
            "(report_id IS NULL OR internal_note IS NOT NULL) "
            "AND coalesce(btrim(internal_note), btrim(user_facing_reason), '') <> '' "
            "AND (action NOT IN ('hide_listing', 'suspend_user', 'restore_listing', "
            "'reactivate_user', 'hide_review', 'restore_review') "
            "OR user_facing_reason IS NOT NULL)",
            name="recorded_reason",
        ),
        CheckConstraint(
            "coalesce(char_length(internal_note), 0) <= 2000 "
            "AND coalesce(char_length(user_facing_reason), 0) <= 2000",
            name="length",
        ),
        Index("ix_moderation_actions_report_id_created_at", "report_id", "created_at"),
        Index("ix_moderation_actions_target", "target_type", "target_id"),
    )
    updated_at = None  # type: ignore[assignment]
    report_id: Mapped[UUID | None] = mapped_column(ForeignKey("reports.id"))
    admin_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(Text)
    target_type: Mapped[str] = mapped_column(Text)
    target_id: Mapped[UUID]
    internal_note: Mapped[str | None] = mapped_column(Text)
    user_facing_reason: Mapped[str | None] = mapped_column(Text)


class HomeHeroTheme(Base):
    """Dynamic seasonal Home hero media managed by Admins."""

    __tablename__ = "home_hero_themes"
    __table_args__ = (
        CheckConstraint("char_length(btrim(title)) BETWEEN 1 AND 100", name="title_length"),
        CheckConstraint("media_type IN ('image', 'video')", name="media_type"),
        CheckConstraint("media_url LIKE 'https://%'", name="media_url_https"),
        CheckConstraint(
            "poster_url IS NULL OR poster_url LIKE 'https://%'", name="poster_url_https"
        ),
        CheckConstraint("media_type <> 'video' OR poster_url IS NOT NULL", name="video_poster"),
        CheckConstraint(
            "mobile_media_url IS NULL OR mobile_media_url LIKE 'https://%'",
            name="mobile_media_url_https",
        ),
        CheckConstraint(
            "mobile_poster_url IS NULL OR mobile_poster_url LIKE 'https://%'",
            name="mobile_poster_url_https",
        ),
        CheckConstraint(
            "greeting_prefix IS NULL OR char_length(greeting_prefix) <= 60",
            name="greeting_prefix_length",
        ),
        CheckConstraint(
            "badge_text IS NULL OR char_length(badge_text) <= 24", name="badge_text_length"
        ),
        CheckConstraint(
            "overlay_opacity >= 0.20 AND overlay_opacity <= 0.75", name="overlay_opacity"
        ),
        CheckConstraint("target_platform IN ('all', 'web', 'mobile')", name="target_platform"),
        CheckConstraint(
            "ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at", name="window"
        ),
        Index(
            "ix_home_hero_themes_active_lookup",
            "is_active",
            "deleted_at",
            "target_platform",
            text("priority DESC"),
        ),
    )
    title: Mapped[str] = mapped_column(Text)
    media_type: Mapped[str] = mapped_column(Text)
    media_url: Mapped[str] = mapped_column(Text)
    poster_url: Mapped[str | None] = mapped_column(Text)
    mobile_media_url: Mapped[str | None] = mapped_column(Text)
    mobile_poster_url: Mapped[str | None] = mapped_column(Text)
    greeting_prefix: Mapped[str | None] = mapped_column(Text)
    badge_text: Mapped[str | None] = mapped_column(Text)
    overlay_opacity: Mapped[Any] = mapped_column(
        Numeric(precision=4, scale=2), server_default=text("0.42")
    )
    target_platform: Mapped[str] = mapped_column(Text, server_default=text("'all'"))
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    priority: Mapped[int] = mapped_column(Integer, server_default=text("0"))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    created_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
