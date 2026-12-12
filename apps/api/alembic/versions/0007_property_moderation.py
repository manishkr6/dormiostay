"""Add T-22 property moderation columns, optimistic review_version, and RLS/trigger updates."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0007_property_moderation"
down_revision = "0006_properties"
branch_labels = None
depends_on = None

_CHILD_TABLES = (
    "property_locations",
    "room_configurations",
    "property_images",
    "property_amenities",
)
_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_EMPTY = "current_setting('app.user_id', true) = ''"
_SYSTEM = f"({_ROLE} = 'system' AND {_EMPTY})"
_ADMIN = f"({_ROLE} = 'admin' AND {_UID} IS NOT NULL)"
_OWNER = f"({_ROLE} = 'owner' AND {_UID} IS NOT NULL)"
_ELIGIBLE = "public.dormiostay_is_eligible_owner(owner_id)"


def _owner_write_policies(*, allow_rejected: bool) -> None:
    statuses = (
        "'draft', 'changes_requested', 'rejected'"
        if allow_rejected
        else "'draft', 'changes_requested'"
    )
    owner = f"({_OWNER} AND owner_id = {_UID} AND {_ELIGIBLE})"
    check = f"({_OWNER} AND owner_id = {_UID} AND status IN ({statuses}) AND {_ELIGIBLE})"
    op.execute(
        "ALTER POLICY properties_update ON public.properties "
        f"USING ({_SYSTEM} OR {_ADMIN} OR {owner}) "
        f"WITH CHECK ({_SYSTEM} OR {_ADMIN} OR {check})"
    )
    child = (
        f"({_OWNER} AND EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id "
        f"AND p.owner_id = {_UID} AND p.status IN ({statuses}) "
        "AND public.dormiostay_is_eligible_owner(p.owner_id)))"
    )
    for table in _CHILD_TABLES:
        op.execute(
            f"ALTER POLICY {table}_insert ON public.{table} WITH CHECK ({_SYSTEM} OR {child})"
        )
        if table == "property_amenities":
            op.execute(
                f"ALTER POLICY {table}_delete ON public.{table} USING ({_SYSTEM} OR {child})"
            )
        else:
            predicate = f"({_SYSTEM} OR {_ADMIN} OR {child})"
            op.execute(
                f"ALTER POLICY {table}_update ON public.{table} "
                f"USING {predicate} WITH CHECK {predicate}"
            )


def upgrade() -> None:
    _owner_write_policies(allow_rejected=False)
    op.add_column(
        "properties",
        sa.Column("review_version", sa.Integer(), server_default=sa.text("1"), nullable=False),
    )
    op.add_column(
        "properties",
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "properties",
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "properties",
        sa.Column("reviewed_by", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "properties",
        sa.Column("review_notes", sa.Text(), nullable=True),
    )
    op.add_column(
        "properties",
        sa.Column("rejection_reason", sa.Text(), nullable=True),
    )
    op.add_column(
        "properties",
        sa.Column("suspension_reason", sa.Text(), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_properties_review_version"),
        "properties",
        "review_version >= 1",
    )
    op.create_foreign_key(
        op.f("fk_properties_reviewed_by_users"),
        "properties",
        "users",
        ["reviewed_by"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_properties_status_submitted_at",
        "properties",
        ["status", "submitted_at"],
        unique=False,
    )

    op.execute("""
        CREATE OR REPLACE FUNCTION public.dormiostay_protect_property_columns() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        BEGIN
          IF TG_OP = 'INSERT' THEN
            IF current_setting('app.role', true) NOT IN ('admin', 'system') THEN
              IF NEW.owner_id IS DISTINCT FROM public.dormiostay_current_user_id()
                OR NEW.status IS DISTINCT FROM 'draft'
                OR NEW.verification_status IS DISTINCT FROM 'unverified'
                OR NEW.verified_by IS NOT NULL
                OR NEW.verified_at IS NOT NULL
                OR NEW.published_at IS NOT NULL
                OR NEW.view_count IS DISTINCT FROM 0
                OR NEW.review_version IS DISTINCT FROM 1
                OR NEW.submitted_at IS NOT NULL
                OR NEW.reviewed_at IS NOT NULL
                OR NEW.reviewed_by IS NOT NULL
                OR NEW.review_notes IS NOT NULL
                OR NEW.rejection_reason IS NOT NULL
                OR NEW.suspension_reason IS NOT NULL
              THEN
                RAISE EXCEPTION 'Protected property columns' USING ERRCODE = '42501';
              END IF;
            END IF;
            RETURN NEW;
          END IF;

          IF NEW.id IS DISTINCT FROM OLD.id
            OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
            OR NEW.created_at IS DISTINCT FROM OLD.created_at
            OR (
              current_setting('app.role', true) NOT IN ('admin', 'system')
              AND (
                OLD.status NOT IN ('draft', 'changes_requested')
                OR NEW.verification_status IS DISTINCT FROM OLD.verification_status
                OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
                OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
                OR NEW.published_at IS DISTINCT FROM OLD.published_at
                OR NEW.view_count IS DISTINCT FROM OLD.view_count
                OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
                OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
                OR NEW.review_notes IS DISTINCT FROM OLD.review_notes
                OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
                OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason
                OR NEW.status IS DISTINCT FROM OLD.status
                OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
                OR NEW.review_version IS DISTINCT FROM OLD.review_version
              )
            ) THEN
            RAISE EXCEPTION 'Protected property columns' USING ERRCODE = '42501';
          END IF;
          RETURN NEW;
        END
        $$
    """)

    # T-12 permits only the trusted audit writer to insert this event. Its insert
    # and this narrowly defined transition succeed or roll back together.
    op.execute("""
        CREATE FUNCTION public.dormiostay_apply_listing_submission() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        DECLARE
          binding text := current_setting('app.listing_submission', true);
          owner_context text;
        BEGIN
          IF current_setting('app.role', true) IS DISTINCT FROM 'system'
             OR current_setting('app.user_id', true) IS DISTINCT FROM ''
             OR NEW.actor_id IS NULL OR NEW.target_id IS NULL
             OR binding IS DISTINCT FROM concat_ws('/', NEW.actor_id, NEW.target_id, NEW.id)
          THEN
            RAISE EXCEPTION 'Unbound listing submission' USING ERRCODE = '42501';
          END IF;

          owner_context := split_part(binding, '/', 1);
          PERFORM set_config('app.listing_submission', '', true);
          PERFORM set_config('app.user_id', owner_context, true);
          PERFORM set_config('app.role', 'owner', true);
          PERFORM 1 FROM public.properties p
          WHERE p.id = NEW.target_id AND p.owner_id = NEW.actor_id
            AND public.dormiostay_is_eligible_owner(p.owner_id)
            AND p.status IN ('draft', 'changes_requested')
            AND NEW.before = jsonb_build_object(
              'status', p.status, 'review_version', p.review_version)
            AND NEW.after = jsonb_build_object(
              'status', 'pending_review', 'review_version', p.review_version + 1)
            AND length(btrim(p.name)) >= 3
            AND p.gender_policy IS NOT NULL AND p.food_policy IS NOT NULL
            AND p.visitor_policy IS NOT NULL AND p.smoking_policy IS NOT NULL
            AND EXISTS (SELECT FROM public.property_categories c
              WHERE c.id=p.category_id AND c.is_active)
            AND EXISTS (SELECT FROM public.property_locations pl
              JOIN public.locations l ON l.id=pl.location_id
              WHERE pl.property_id=p.id AND l.is_active AND btrim(pl.private_full_address) <> ''
              AND btrim(pl.public_address_text) <> '')
            AND EXISTS (SELECT FROM public.room_configurations r
              WHERE r.property_id=p.id AND r.is_active)
            AND EXISTS (SELECT FROM public.property_images i
              WHERE i.property_id=p.id AND i.is_active AND i.is_cover)
            AND NOT EXISTS (SELECT FROM public.property_images i
              WHERE i.property_id=p.id AND i.is_active AND btrim(i.alt_text) = '');
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Listing submission prerequisites changed' USING ERRCODE = '23514';
          END IF;
          -- A failed statement rolls back all local setting changes. On success
          -- return to the audit writer before applying the protected transition.
          PERFORM set_config('app.role', 'system', true);
          PERFORM set_config('app.user_id', '', true);
          UPDATE public.properties p SET status = 'pending_review',
            submitted_at = statement_timestamp(), review_version = p.review_version + 1
          WHERE p.id = NEW.target_id AND p.owner_id = NEW.actor_id
            AND NEW.before = jsonb_build_object(
              'status', p.status, 'review_version', p.review_version);
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Listing version changed' USING ERRCODE = '23514';
          END IF;
          RETURN NULL;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER apply_listing_submission AFTER INSERT ON public.audit_logs
        FOR EACH ROW WHEN (NEW.action='property.submitted' AND NEW.target_type='property')
        EXECUTE FUNCTION public.dormiostay_apply_listing_submission()
    """)
    op.execute("REVOKE ALL ON FUNCTION public.dormiostay_apply_listing_submission() FROM PUBLIC")

    # Direct child writes must synchronize with the parent's lifecycle as well.
    # NOWAIT avoids a child-row -> parent-row wait against the API's reverse order.
    op.execute("""
        CREATE FUNCTION public.dormiostay_lock_editable_parent() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        DECLARE parent_id uuid;
        BEGIN
          IF TG_OP = 'UPDATE' AND NEW.property_id IS DISTINCT FROM OLD.property_id THEN
            RAISE EXCEPTION 'Listing association is immutable' USING ERRCODE = '42501';
          END IF;
          IF TG_OP = 'DELETE' THEN parent_id := OLD.property_id;
          ELSE parent_id := NEW.property_id; END IF;
          IF current_setting('app.role', true) = 'owner' THEN
            PERFORM 1 FROM public.properties p WHERE p.id = parent_id
              AND p.owner_id = public.dormiostay_current_user_id()
              AND p.status IN ('draft', 'changes_requested')
              AND public.dormiostay_is_eligible_owner(p.owner_id) FOR UPDATE NOWAIT;
            IF NOT FOUND THEN
              RAISE EXCEPTION 'Listing is locked for editing' USING ERRCODE = '42501';
            END IF;
          END IF;
          IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
          RETURN NEW;
        END
        $$
    """)
    for table in _CHILD_TABLES:
        op.execute(
            f"CREATE TRIGGER lock_editable_parent BEFORE INSERT OR UPDATE OR DELETE "
            f"ON public.{table} FOR EACH ROW "
            "EXECUTE FUNCTION public.dormiostay_lock_editable_parent()"
        )
    op.execute("REVOKE ALL ON FUNCTION public.dormiostay_lock_editable_parent() FROM PUBLIC")


def downgrade() -> None:
    for table in _CHILD_TABLES:
        op.execute(f"DROP TRIGGER IF EXISTS lock_editable_parent ON public.{table}")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_lock_editable_parent()")
    op.execute("DROP TRIGGER IF EXISTS apply_listing_submission ON public.audit_logs")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_apply_listing_submission()")
    _owner_write_policies(allow_rejected=True)
    op.execute("""
        CREATE OR REPLACE FUNCTION public.dormiostay_protect_property_columns() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        BEGIN
          IF TG_OP = 'INSERT' THEN
            IF current_setting('app.role', true) NOT IN ('admin', 'system') THEN
              IF NEW.owner_id IS DISTINCT FROM public.dormiostay_current_user_id()
                OR NEW.status IS DISTINCT FROM 'draft'
                OR NEW.verification_status IS DISTINCT FROM 'unverified'
                OR NEW.verified_by IS NOT NULL
                OR NEW.verified_at IS NOT NULL
                OR NEW.published_at IS NOT NULL
                OR NEW.view_count IS DISTINCT FROM 0
              THEN
                RAISE EXCEPTION 'Protected property columns' USING ERRCODE = '42501';
              END IF;
            END IF;
            RETURN NEW;
          END IF;

          IF NEW.id IS DISTINCT FROM OLD.id
            OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
            OR NEW.created_at IS DISTINCT FROM OLD.created_at
            OR (
              current_setting('app.role', true) NOT IN ('admin', 'system')
              AND (
                OLD.status NOT IN ('draft', 'changes_requested', 'rejected')
                OR NEW.status IS DISTINCT FROM OLD.status
                OR NEW.verification_status IS DISTINCT FROM OLD.verification_status
                OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
                OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
                OR NEW.published_at IS DISTINCT FROM OLD.published_at
                OR NEW.view_count IS DISTINCT FROM OLD.view_count
              )
            ) THEN
            RAISE EXCEPTION 'Protected property columns' USING ERRCODE = '42501';
          END IF;
          RETURN NEW;
        END
        $$
    """)

    op.drop_index("ix_properties_status_submitted_at", table_name="properties")
    op.drop_constraint(op.f("fk_properties_reviewed_by_users"), "properties", type_="foreignkey")
    op.drop_constraint(op.f("ck_properties_review_version"), "properties", type_="check")
    op.drop_column("properties", "suspension_reason")
    op.drop_column("properties", "rejection_reason")
    op.drop_column("properties", "review_notes")
    op.drop_column("properties", "reviewed_by")
    op.drop_column("properties", "reviewed_at")
    op.drop_column("properties", "submitted_at")
    op.drop_column("properties", "review_version")
