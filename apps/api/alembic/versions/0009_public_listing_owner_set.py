"""Use statement-local Owner sets for T-24 public read paths.

The public SELECT branches of properties, room_configurations, property_images and
property_amenities, and the public_property_locations view, previously called
dormiostay_is_eligible_owner(owner_id) once per row (twice per child row). This revision
replaces only those public-branch calls with membership in
dormiostay_public_listing_owner_ids(): the eligible Owners (same rule and context gate as
dormiostay_is_eligible_owner) who own at least one approved listing, computed as one
set-based join. The uncorrelated IN (SELECT ...) is planned as a hashed SubPlan, so the set is
built once per policy instance per statement rather than evaluated once per row.

Security model:
- The returned set is exactly the owner_id values a valid public context can already read
  from approved, eligible properties rows. Owners without an approved listing are excluded,
  and invalid, missing or malformed contexts receive no rows (the same explicit context gate
  as dormiostay_is_eligible_owner).
- Write policies, the owner and admin branches, triggers, the scalar functions and all
  grants are unchanged. EXECUTE is revoked from PUBLIC. The runtime EXECUTE grant is applied
  with the other runtime grants, as for dormiostay_is_eligible_owner.
- The function runs as the migration owner. Like location_projection_reader (0006),
  SELECT policies on properties, users and host_applications name the migration owner.
  Verify effective role memberships and nested policy execution with a non-bypass owner
  subject to FORCE RLS before relying on this path.
"""

from alembic import op

revision = "0009_public_listing_owner_set"
down_revision = "0008_public_property_locations"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_EMPTY = "current_setting('app.user_id', true) = ''"
_SYSTEM = f"({_ROLE} = 'system' AND {_EMPTY})"
_ADMIN = f"({_ROLE} = 'admin' AND {_UID} IS NOT NULL)"
_OWNER = f"({_ROLE} = 'owner' AND {_UID} IS NOT NULL)"
_MEMBER = f"({_ROLE} IN ('tenant', 'owner', 'account', 'admin') AND {_UID} IS NOT NULL)"
_PUBLIC_READER = f"(({_ROLE} = 'guest' AND {_EMPTY}) OR {_MEMBER})"

_OWNER_SET = "public.dormiostay_public_listing_owner_ids()"
_SCALAR = "public.dormiostay_is_eligible_owner({col})"
# IS TRUE keeps the membership test a hashed SubPlan: the planner does not flatten it into a
# per-row semi-join (which it otherwise did inside the view). owner_id is NOT NULL and the set
# contains only properties.owner_id values, so IN never yields NULL and IS TRUE is equivalent.
_SET = "(({col} IN (SELECT " + _OWNER_SET + ")) IS TRUE)"

_CHILD_TABLES = ("room_configurations", "property_images")
# Tables read by the owner-set function (as the migration owner).
_OWNER_SET_SOURCES = ("properties", "users", "host_applications")


def _parent_readable(eligible: str) -> str:
    return (
        "EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id AND ("
        f"({_OWNER} AND p.owner_id = {_UID}) OR "
        f"(p.status = 'approved' AND {_PUBLIC_READER} AND "
        f"{eligible.format(col='p.owner_id')})"
        "))"
    )


def _apply_read_paths(eligible: str) -> None:
    op.execute(
        f"ALTER POLICY properties_select ON public.properties USING ("
        f"{_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND owner_id = {_UID}) OR "
        f"(status = 'approved' AND {_PUBLIC_READER} AND {eligible.format(col='owner_id')}))"
    )
    for child_table in _CHILD_TABLES:
        owned = (
            f"({_OWNER} AND EXISTS (SELECT 1 FROM public.properties p "
            f"WHERE p.id = property_id AND p.owner_id = {_UID}))"
        )
        op.execute(
            f"ALTER POLICY {child_table}_select ON public.{child_table} "
            f"USING ({_SYSTEM} OR {_ADMIN} OR ({owned} OR (is_active AND "
            f"{_parent_readable(eligible)})))"
        )
    op.execute(
        f"ALTER POLICY property_amenities_select ON public.property_amenities "
        f"USING ({_SYSTEM} OR {_ADMIN} OR {_parent_readable(eligible)})"
    )
    op.execute(f"""
        CREATE OR REPLACE VIEW public.public_property_locations WITH (security_barrier=true) AS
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
          AND {eligible.format(col="p.owner_id")}
    """)


def upgrade() -> None:
    # Same rule as dormiostay_lookup_owner_eligibility (active 'owner' user with an approved host
    # application) and the same context gate as dormiostay_is_eligible_owner, evaluated as one
    # set-based join instead of one function call per row or per Owner.
    op.execute(f"""
        CREATE FUNCTION public.dormiostay_public_listing_owner_ids() RETURNS SETOF uuid
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
          SELECT u.id
          FROM public.users u
          JOIN public.host_applications ha ON ha.owner_id = u.id
          WHERE ({_PUBLIC_READER} OR {_SYSTEM})
            AND u.role = 'owner'
            AND u.status = 'active'
            AND ha.status = 'approved'
            AND EXISTS (
              SELECT 1 FROM public.properties p
              WHERE p.owner_id = u.id AND p.status = 'approved'
            )
        $$
    """)
    op.execute("REVOKE ALL ON FUNCTION public.dormiostay_public_listing_owner_ids() FROM PUBLIC")
    for table in _OWNER_SET_SOURCES:
        op.execute(
            f"CREATE POLICY listing_owner_set_reader ON public.{table} "
            "FOR SELECT TO CURRENT_USER USING (true)"
        )
    _apply_read_paths(_SET)


def downgrade() -> None:
    _apply_read_paths(_SCALAR)
    for table in reversed(_OWNER_SET_SOURCES):
        op.execute(f"DROP POLICY IF EXISTS listing_owner_set_reader ON public.{table}")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_public_listing_owner_ids()")
