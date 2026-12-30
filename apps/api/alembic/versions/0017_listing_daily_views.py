"""Add listing_daily_views: one counter per listing and IST day, for the Owner's view history.

`properties.view_count` (T-27) stays the lifetime total. This table is written in the same
transaction, so both always count the same deduplicated views. Views counted before this migration
have no stored date and are not backfilled.

Security model:
- Only the `system` context writes, exactly like the T-27 counter.
- An Owner reads the rows of their own listings; Admin reads all; everybody else reads none.
- The runtime grants (SELECT, INSERT and UPDATE of `view_count` only) are applied separately (CI
  and hosted, never by this migration).

The unique index on (property_id, view_date) also serves every lookup by property_id, so there is
no separate index on the foreign key.
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0017_listing_daily_views"
down_revision = "0016_policy_acceptances"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_SYSTEM = f"({_ROLE} = 'system' AND current_setting('app.user_id', true) = '')"
_ADMIN = f"({_ROLE} = 'admin' AND {_UID} IS NOT NULL)"
_OWNED = (
    f"({_ROLE} = 'owner' AND EXISTS (SELECT 1 FROM public.properties p "
    f"WHERE p.id = property_id AND p.owner_id = {_UID}))"
)


def upgrade() -> None:
    op.create_table(
        "listing_daily_views",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("property_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("view_date", sa.Date(), nullable=False),
        sa.Column("view_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.CheckConstraint("view_count >= 0", name=op.f("ck_listing_daily_views_view_count")),
        sa.ForeignKeyConstraint(
            ["property_id"],
            ["properties.id"],
            name=op.f("fk_listing_daily_views_property_id_properties"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_listing_daily_views")),
        sa.UniqueConstraint(
            "property_id", "view_date", name=op.f("uq_listing_daily_views_property_id")
        ),
    )
    op.execute("REVOKE ALL ON TABLE public.listing_daily_views FROM PUBLIC")
    op.execute("ALTER TABLE public.listing_daily_views ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.listing_daily_views FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY listing_daily_views_select ON public.listing_daily_views "
        f"FOR SELECT USING ({_SYSTEM} OR {_ADMIN} OR {_OWNED})"
    )
    op.execute(
        "CREATE POLICY listing_daily_views_insert ON public.listing_daily_views "
        f"FOR INSERT WITH CHECK {_SYSTEM}"
    )
    op.execute(
        "CREATE POLICY listing_daily_views_update ON public.listing_daily_views "
        f"FOR UPDATE USING {_SYSTEM} WITH CHECK {_SYSTEM}"
    )


def downgrade() -> None:
    op.drop_table("listing_daily_views")
