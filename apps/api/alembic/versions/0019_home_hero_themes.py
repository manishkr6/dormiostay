"""Add home_hero_themes table for dynamic seasonal Home hero media with forced RLS.

Security model (transaction-local identity, Security document section 4.3):
- `home_hero_themes`:
  - SELECT: Admin and `system` read all rows (including scheduled, expired, inactive, and
    soft-deleted); public/any viewer reads only rows where `is_active IS TRUE`,
    `deleted_at IS NULL`, and the UTC schedule window covers `now()`.
  - INSERT / UPDATE: Admin and `system` only.
  - DELETE: nobody (soft-delete via `deleted_at`).
- Runtime grants are applied separately (CI and hosted, never by this migration).
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0019_home_hero_themes"
down_revision = "0018_property_reviews"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_ADMIN = f"({_ROLE} = 'admin' AND {_UID} IS NOT NULL)"
_SYSTEM = f"({_ROLE} = 'system' AND current_setting('app.user_id', true) = '')"


def upgrade() -> None:
    op.create_table(
        "home_hero_themes",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("media_type", sa.Text(), nullable=False),
        sa.Column("media_url", sa.Text(), nullable=False),
        sa.Column("poster_url", sa.Text(), nullable=True),
        sa.Column("mobile_media_url", sa.Text(), nullable=True),
        sa.Column("mobile_poster_url", sa.Text(), nullable=True),
        sa.Column("greeting_prefix", sa.Text(), nullable=True),
        sa.Column("badge_text", sa.Text(), nullable=True),
        sa.Column(
            "overlay_opacity",
            sa.Numeric(precision=4, scale=2),
            server_default=sa.text("0.42"),
            nullable=False,
        ),
        sa.Column(
            "target_platform",
            sa.Text(),
            server_default=sa.text("'all'"),
            nullable=False,
        ),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "priority",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("updated_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "char_length(btrim(title)) BETWEEN 1 AND 100",
            name=op.f("ck_home_hero_themes_title_length"),
        ),
        sa.CheckConstraint(
            "media_type IN ('image', 'video')",
            name=op.f("ck_home_hero_themes_media_type"),
        ),
        sa.CheckConstraint(
            "media_url LIKE 'https://%'",
            name=op.f("ck_home_hero_themes_media_url_https"),
        ),
        sa.CheckConstraint(
            "poster_url IS NULL OR poster_url LIKE 'https://%'",
            name=op.f("ck_home_hero_themes_poster_url_https"),
        ),
        sa.CheckConstraint(
            "media_type <> 'video' OR poster_url IS NOT NULL",
            name=op.f("ck_home_hero_themes_video_poster"),
        ),
        sa.CheckConstraint(
            "mobile_media_url IS NULL OR mobile_media_url LIKE 'https://%'",
            name=op.f("ck_home_hero_themes_mobile_media_url_https"),
        ),
        sa.CheckConstraint(
            "mobile_poster_url IS NULL OR mobile_poster_url LIKE 'https://%'",
            name=op.f("ck_home_hero_themes_mobile_poster_url_https"),
        ),
        sa.CheckConstraint(
            "greeting_prefix IS NULL OR char_length(greeting_prefix) <= 60",
            name=op.f("ck_home_hero_themes_greeting_prefix_length"),
        ),
        sa.CheckConstraint(
            "badge_text IS NULL OR char_length(badge_text) <= 24",
            name=op.f("ck_home_hero_themes_badge_text_length"),
        ),
        sa.CheckConstraint(
            "overlay_opacity >= 0.20 AND overlay_opacity <= 0.75",
            name=op.f("ck_home_hero_themes_overlay_opacity"),
        ),
        sa.CheckConstraint(
            "target_platform IN ('all', 'web', 'mobile')",
            name=op.f("ck_home_hero_themes_target_platform"),
        ),
        sa.CheckConstraint(
            "ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at",
            name=op.f("ck_home_hero_themes_window"),
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name=op.f("fk_home_hero_themes_created_by_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["updated_by"],
            ["users.id"],
            name=op.f("fk_home_hero_themes_updated_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_home_hero_themes")),
    )
    op.create_index(
        "ix_home_hero_themes_active_lookup",
        "home_hero_themes",
        ["is_active", "deleted_at", "target_platform", sa.text("priority DESC")],
    )

    op.execute("REVOKE ALL ON TABLE public.home_hero_themes FROM PUBLIC")
    op.execute("ALTER TABLE public.home_hero_themes ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.home_hero_themes FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY home_hero_themes_select ON public.home_hero_themes FOR SELECT USING ("
        f"{_SYSTEM} OR {_ADMIN} "
        "OR (is_active IS TRUE AND deleted_at IS NULL "
        "AND (starts_at IS NULL OR starts_at <= now()) "
        "AND (ends_at IS NULL OR ends_at >= now())))"
    )
    op.execute(
        "CREATE POLICY home_hero_themes_insert ON public.home_hero_themes FOR INSERT "
        f"WITH CHECK ({_SYSTEM} OR {_ADMIN})"
    )
    op.execute(
        "CREATE POLICY home_hero_themes_update ON public.home_hero_themes FOR UPDATE "
        f"USING ({_SYSTEM} OR {_ADMIN}) WITH CHECK ({_SYSTEM} OR {_ADMIN})"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.home_hero_themes")
