"""Add T-24 security-barrier public_property_locations view for public search."""

from alembic import op

revision = "0008_public_property_locations"
down_revision = "0007_property_moderation"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_EMPTY = "current_setting('app.user_id', true) = ''"
_PUBLIC_READER = (
    f"(({_ROLE} = 'guest' AND {_EMPTY}) OR "
    f"({_ROLE} IN ('tenant', 'owner', 'account', 'admin') AND {_UID} IS NOT NULL))"
)


def upgrade() -> None:
    op.execute(f"""
        CREATE VIEW public.public_property_locations WITH (security_barrier=true) AS
        SELECT
            pl.property_id,
            pl.location_id,
            pl.public_address_text,
            pl.public_latitude,
            pl.public_longitude,
            pl.show_exact_location,
            pl.landmark
        FROM public.property_locations pl
        JOIN public.properties p ON p.id = pl.property_id
        WHERE p.status = 'approved'
          AND {_PUBLIC_READER}
          AND public.dormiostay_is_eligible_owner(p.owner_id)
    """)
    op.execute("REVOKE ALL ON TABLE public.public_property_locations FROM PUBLIC")


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS public.public_property_locations")
