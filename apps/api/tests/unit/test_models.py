from sqlalchemy import DateTime
from sqlalchemy.orm import configure_mappers

from app.db.models import Base, admin_mfa


def test_all_foundation_models_have_identity_and_timestamps() -> None:
    configure_mappers()
    assert set(Base.metadata.tables) == {
        "users",
        "user_profiles",
        "user_sessions",
        "locations",
        "institutions",
        "amenities",
        "property_categories",
        "audit_logs",
        "policy_acceptances",
        "platform_settings",
        "email_verification_tokens",
        "password_reset_tokens",
        "host_applications",
        "verification_documents",
        "properties",
        "property_locations",
        "room_configurations",
        "property_images",
        "property_amenities",
        "listing_daily_views",
        "visits",
        "visit_events",
        "notifications",
        "property_reviews",
        "home_hero_themes",
        "reports",
        "moderation_actions",
        admin_mfa.AdminMfa.__tablename__,
        admin_mfa.AdminRecoveryCode.__tablename__,
        admin_mfa.AdminMfaChallenge.__tablename__,
    }
    # Append-only records are never updated, so they carry no updated_at.
    append_only = {"visit_events", "moderation_actions"}
    # A policy acceptance has one time, set by the database: accepted_at.
    acceptance = Base.metadata.tables["policy_acceptances"].c
    assert set(acceptance.keys()) == {"id", "user_id", "document", "version", "accepted_at"}
    assert (
        isinstance(acceptance.accepted_at.type, DateTime) and acceptance.accepted_at.type.timezone
    )
    # A daily counter is one number per listing and day; its day is its only time.
    daily = Base.metadata.tables["listing_daily_views"].c
    assert set(daily.keys()) == {"id", "property_id", "view_date", "view_count"}
    for name, table in Base.metadata.tables.items():
        if name in {"policy_acceptances", "listing_daily_views"}:
            continue
        expected_cols = (
            {"id", "created_at"} if name in append_only else {"id", "created_at", "updated_at"}
        )
        assert expected_cols <= set(table.c.keys())
        assert isinstance(table.c.created_at.type, DateTime) and table.c.created_at.type.timezone
        if name not in append_only:
            assert (
                isinstance(table.c.updated_at.type, DateTime) and table.c.updated_at.type.timezone
            )
