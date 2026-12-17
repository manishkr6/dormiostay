"""Add T-28 saved_properties: a tenant's private bookmarks of public listings.

Schema:
- One row per (user_id, property_id) pair: the composite primary key makes duplicate saves
  impossible. `saved_at` is server-assigned; the runtime INSERT grant names only the key
  columns, so a client can never choose it.
- Both foreign keys cascade. Accounts and listings use status-based soft deletion, so the
  cascade only matters for a future hard deletion (DPDP erasure, T-44), when a bookmark must not
  outlive either side. RLS does not apply to referential actions.
- `ix_saved_properties_property_id` supports the property-side cascade and lookups.

Security model (Security document section 4.3, transaction-local identity):
- RLS is enabled and forced. Only the `tenant` request context with a well-formed
  `app.user_id` may read, insert or delete, and only its own rows. Missing, malformed or
  non-tenant contexts (guest, owner, account, admin, system, worker) match no policy and fail
  closed. There is no UPDATE policy and no administrative or system bypass.
- INSERT additionally re-checks, at write time and under the caller's own RLS, that the
  caller is a live (`active`) tenant and that the listing is publicly visible (approved with an
  eligible Owner), so even a direct statement cannot bookmark a hidden listing.
- Runtime grants are applied separately (CI and hosted, never by this migration):
  `GRANT SELECT, DELETE ON public.saved_properties` and
  `GRANT INSERT (user_id, property_id) ON public.saved_properties` to `dormiostay_app`.
  No UPDATE is granted. The 200-bookmark limit uses `pg_advisory_xact_lock`, which needs no
  new privilege.

Downgrade drops the table and permanently deletes every tenant's saved properties.
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0010_saved_properties"
down_revision = "0009_public_listing_owner_set"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_OWN_TENANT_ROW = f"({_ROLE} = 'tenant' AND {_UID} IS NOT NULL AND user_id = {_UID})"
_LIVE_TENANT = (
    "EXISTS (SELECT 1 FROM public.users u WHERE u.id = user_id "
    "AND u.role = 'tenant' AND u.status = 'active')"
)
_PUBLIC_LISTING = (
    "EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id "
    "AND p.status = 'approved' AND public.dormiostay_is_eligible_owner(p.owner_id) IS TRUE)"
)


def upgrade() -> None:
    op.create_table(
        "saved_properties",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("property_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "saved_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_saved_properties_user_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["property_id"],
            ["properties.id"],
            name="fk_saved_properties_property_id_properties",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "property_id", name="pk_saved_properties"),
    )
    op.create_index("ix_saved_properties_property_id", "saved_properties", ["property_id"])
    op.execute("REVOKE ALL ON TABLE public.saved_properties FROM PUBLIC")
    op.execute("ALTER TABLE public.saved_properties ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.saved_properties FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY saved_properties_select ON public.saved_properties "
        f"FOR SELECT USING ({_OWN_TENANT_ROW})"
    )
    op.execute(
        "CREATE POLICY saved_properties_insert ON public.saved_properties FOR INSERT "
        f"WITH CHECK ({_OWN_TENANT_ROW} AND {_LIVE_TENANT} AND {_PUBLIC_LISTING})"
    )
    op.execute(
        "CREATE POLICY saved_properties_delete ON public.saved_properties "
        f"FOR DELETE USING ({_OWN_TENANT_ROW})"
    )


def downgrade() -> None:
    # Destructive: every tenant's saved properties are permanently deleted.
    op.execute("DROP TABLE IF EXISTS public.saved_properties")
