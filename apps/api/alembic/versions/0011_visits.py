"""Add T-29 visits and visit_events tables with RLS, state-machine trigger, and contact helper.

Schema:
- `visits`: tenant visit requests for approved listings with optional active room configuration.
  Partial unique index `uq_visits_active_tenant_property` enforces at most one active visit
  (`pending`, `accepted`, `reschedule_requested`, `confirmed`) per (tenant_id, property_id) pair
  (owner decision D2), while permitting new requests after terminal states.
- `visit_events`: append-only audit trail of visit creation and status transitions.

Security model (Security document section 4.3, transaction-local identity):
- RLS is enabled and forced on both tables; missing or malformed `app.user_id` fails closed.
- `visits`:
  - SELECT: requesting tenant, property owner, or admin.
  - INSERT: live active verified tenant for self on an approved listing with an eligible owner
    (and active room configuration belonging to that property when specified).
  - UPDATE: requesting tenant or property owner, guarded by `dormiostay_protect_visit_columns`
    trigger which enforces immutable columns, the T-29 state-machine transitions, and the
    effective-scheduled-time rules for owner no-show (D1) and tenant completion (D6).
  - DELETE: nobody (no policy, no grant).
- `visit_events` (D7):
  - Written ONLY by the `record_visit_event` AFTER INSERT/UPDATE trigger on `visits`: exactly one
    row per visit creation or status change, in the same statement and transaction. Actor, role,
    action, from/to status and scheduled time are derived from the row change and the caller's
    transaction-local identity; only the optional note is caller-supplied, through the
    transaction-local `app.visit_event_note` binding, which the trigger consumes and clears.
  - SELECT: requesting tenant, property owner, or admin (via parent visit).
  - INSERT: only the trigger's internal `system` context; the runtime role holds no INSERT grant.
  - UPDATE/DELETE: nobody (no policy, no grant).
- Contact privacy (owner decision D5):
  - `dormiostay_visit_participants(uuid)` is a SECURITY DEFINER helper (backed by a
    `system`-scoped SECURITY INVOKER lookup) that verifies caller identity and returns
    `owner_phone` ONLY to the requesting tenant when `status IN ('accepted', 'confirmed',
    'completed')`, and `tenant_name` ONLY to the property owner.
- Runtime grants are applied separately (CI and hosted, never by this migration).
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0011_visits"
down_revision = "0010_saved_properties"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_ADMIN = f"({_ROLE} = 'admin' AND {_UID} IS NOT NULL)"
_TENANT = f"({_ROLE} = 'tenant' AND {_UID} IS NOT NULL)"
_OWNER = f"({_ROLE} = 'owner' AND {_UID} IS NOT NULL)"
_SYSTEM = f"({_ROLE} = 'system' AND current_setting('app.user_id', true) = '')"

_STATUS_VALUES = (
    "'pending', 'accepted', 'rejected', 'reschedule_requested', "
    "'confirmed', 'completed', 'cancelled', 'no_show'"
)
_ACTION_VALUES = (
    "'create', 'cancel', 'accept', 'reject', 'propose_new_time', "
    "'confirm_new_time', 'tenant_confirm_completed', 'mark_no_show'"
)

# Outer `visits` / `visit_events` columns are always table-qualified inside subqueries: an
# unqualified name binds to the innermost table that has such a column, which made
# `rc.property_id = property_id` a tautology (any visible active room was accepted).
_LIVE_VERIFIED_TENANT = (
    "EXISTS (SELECT 1 FROM public.users u WHERE u.id = visits.tenant_id "
    "AND u.role = 'tenant' AND u.status = 'active' AND u.email_verified_at IS NOT NULL)"
)
_PUBLIC_LISTING = (
    "EXISTS (SELECT 1 FROM public.properties p WHERE p.id = visits.property_id "
    "AND p.status = 'approved' AND public.dormiostay_is_eligible_owner(p.owner_id) IS TRUE)"
)
_VALID_ROOM = (
    "(visits.room_configuration_id IS NULL OR EXISTS ("
    "SELECT 1 FROM public.room_configurations rc "
    "WHERE rc.id = visits.room_configuration_id AND rc.property_id = visits.property_id "
    "AND rc.is_active IS TRUE"
    "))"
)
_IS_VISIT_OWNER = (
    f"({_OWNER} AND EXISTS (SELECT 1 FROM public.properties p "
    f"WHERE p.id = visits.property_id AND p.owner_id = {_UID}))"
)
_IS_VISIT_TENANT = f"({_TENANT} AND visits.tenant_id = {_UID})"


def upgrade() -> None:
    op.create_table(
        "visits",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("property_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("room_configuration_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("requested_datetime", sa.DateTime(timezone=True), nullable=False),
        sa.Column("proposed_datetime", sa.DateTime(timezone=True), nullable=True),
        sa.Column("message", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), server_default="pending", nullable=False),
        sa.Column("owner_response_note", sa.Text(), nullable=True),
        sa.Column("tenant_confirmed_completed_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint(f"status IN ({_STATUS_VALUES})", name=op.f("ck_visits_status")),
        sa.CheckConstraint(
            "message IS NULL OR char_length(message) <= 500",
            name=op.f("ck_visits_message_length"),
        ),
        sa.CheckConstraint(
            "owner_response_note IS NULL OR char_length(owner_response_note) <= 500",
            name=op.f("ck_visits_owner_response_note_length"),
        ),
        sa.ForeignKeyConstraint(
            ["property_id"],
            ["properties.id"],
            name=op.f("fk_visits_property_id_properties"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["room_configuration_id"],
            ["room_configurations.id"],
            name=op.f("fk_visits_room_configuration_id_room_configurations"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["users.id"],
            name=op.f("fk_visits_tenant_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_visits")),
    )
    op.create_index("ix_visits_tenant_id_created_at", "visits", ["tenant_id", "created_at"])
    op.create_index("ix_visits_property_id_status", "visits", ["property_id", "status"])
    op.create_index(
        "uq_visits_active_tenant_property",
        "visits",
        ["tenant_id", "property_id"],
        unique=True,
        postgresql_where=sa.text(
            "status IN ('pending', 'accepted', 'reschedule_requested', 'confirmed')"
        ),
    )

    op.create_table(
        "visit_events",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("visit_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("actor_role", sa.Text(), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("from_status", sa.Text(), nullable=True),
        sa.Column("to_status", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("scheduled_datetime", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "actor_role IN ('tenant', 'owner', 'admin', 'system')",
            name=op.f("ck_visit_events_actor_role"),
        ),
        sa.CheckConstraint(f"action IN ({_ACTION_VALUES})", name=op.f("ck_visit_events_action")),
        sa.CheckConstraint(
            f"from_status IS NULL OR from_status IN ({_STATUS_VALUES})",
            name=op.f("ck_visit_events_from_status"),
        ),
        sa.CheckConstraint(
            f"to_status IN ({_STATUS_VALUES})",
            name=op.f("ck_visit_events_to_status"),
        ),
        sa.CheckConstraint(
            "note IS NULL OR char_length(note) <= 500",
            name=op.f("ck_visit_events_note_length"),
        ),
        sa.ForeignKeyConstraint(
            ["visit_id"],
            ["visits.id"],
            name=op.f("fk_visit_events_visit_id_visits"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["actor_id"],
            ["users.id"],
            name=op.f("fk_visit_events_actor_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_visit_events")),
    )
    op.create_index(
        "ix_visit_events_visit_id_created_at", "visit_events", ["visit_id", "created_at"]
    )

    # Database-level state-machine and column-protection trigger on visits.
    op.execute("""
        CREATE FUNCTION public.dormiostay_protect_visit_columns() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        DECLARE
          v_role text := current_setting('app.role', true);
        BEGIN
          IF TG_OP = 'INSERT' THEN
            IF v_role IS DISTINCT FROM 'system' THEN
              IF NEW.tenant_id IS DISTINCT FROM public.dormiostay_current_user_id()
                OR NEW.status IS DISTINCT FROM 'pending'
                OR NEW.proposed_datetime IS NOT NULL
                OR NEW.owner_response_note IS NOT NULL
                OR NEW.tenant_confirmed_completed_at IS NOT NULL
              THEN
                RAISE EXCEPTION 'Protected visit insert columns' USING ERRCODE = '42501';
              END IF;
            END IF;
            RETURN NEW;
          END IF;

          IF NEW.id IS DISTINCT FROM OLD.id
            OR NEW.property_id IS DISTINCT FROM OLD.property_id
            OR NEW.room_configuration_id IS DISTINCT FROM OLD.room_configuration_id
            OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
            OR NEW.requested_datetime IS DISTINCT FROM OLD.requested_datetime
            OR NEW.message IS DISTINCT FROM OLD.message
            OR NEW.created_at IS DISTINCT FROM OLD.created_at
          THEN
            RAISE EXCEPTION 'Immutable visit columns' USING ERRCODE = '42501';
          END IF;

          IF v_role = 'system' THEN
            RETURN NEW;
          END IF;

          IF v_role = 'tenant' THEN
            IF NEW.proposed_datetime IS DISTINCT FROM OLD.proposed_datetime
              OR NEW.owner_response_note IS DISTINCT FROM OLD.owner_response_note
            THEN
              RAISE EXCEPTION 'Tenant cannot modify owner visit fields' USING ERRCODE = '42501';
            END IF;
            IF NOT (
              (
                OLD.status = 'pending'
                AND NEW.status = 'cancelled'
                AND NEW.tenant_confirmed_completed_at IS NULL
              )
              OR (
                OLD.status = 'reschedule_requested'
                AND NEW.status IN ('confirmed', 'cancelled')
                AND NEW.tenant_confirmed_completed_at IS NULL
              )
              OR (
                OLD.status IN ('accepted', 'confirmed')
                AND NEW.status = 'cancelled'
                AND NEW.tenant_confirmed_completed_at IS NULL
              )
              OR (
                OLD.status IN ('accepted', 'confirmed')
                AND NEW.status = 'completed'
                AND NEW.tenant_confirmed_completed_at IS NOT NULL
                AND OLD.tenant_confirmed_completed_at IS NULL
              )
            ) THEN
              RAISE EXCEPTION 'Illegal tenant visit status transition' USING ERRCODE = '42501';
            END IF;
            -- D6: completion only at or after the effective scheduled time (the original time
            -- for accepted visits, the confirmed rescheduled time for confirmed visits), and the
            -- recorded completion time cannot precede it.
            IF NEW.status = 'completed' AND (
              COALESCE(OLD.proposed_datetime, OLD.requested_datetime) > clock_timestamp()
              OR NEW.tenant_confirmed_completed_at
                < COALESCE(OLD.proposed_datetime, OLD.requested_datetime)
            ) THEN
              RAISE EXCEPTION 'Visit not yet due for completion' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
          END IF;

          IF v_role = 'owner' THEN
            IF NEW.tenant_confirmed_completed_at
              IS DISTINCT FROM OLD.tenant_confirmed_completed_at
            THEN
              RAISE EXCEPTION 'Owner cannot set tenant completion' USING ERRCODE = '42501';
            END IF;
            IF NOT (
              (
                OLD.status = 'pending'
                AND NEW.status IN ('accepted', 'rejected')
                AND NEW.proposed_datetime IS NULL
              )
              OR (
                OLD.status = 'pending'
                AND NEW.status = 'reschedule_requested'
                AND NEW.proposed_datetime IS NOT NULL
              )
              OR (
                OLD.status IN ('accepted', 'confirmed')
                AND NEW.status IN ('cancelled', 'no_show')
                AND NEW.proposed_datetime IS NOT DISTINCT FROM OLD.proposed_datetime
              )
            ) THEN
              RAISE EXCEPTION 'Illegal owner visit status transition' USING ERRCODE = '42501';
            END IF;
            -- D1: no-show only after the effective scheduled time has passed.
            IF NEW.status = 'no_show'
              AND COALESCE(OLD.proposed_datetime, OLD.requested_datetime) > clock_timestamp()
            THEN
              RAISE EXCEPTION 'Visit not yet due for no-show' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
          END IF;

          RAISE EXCEPTION 'Protected visit update' USING ERRCODE = '42501';
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER protect_visit_columns
        BEFORE INSERT OR UPDATE ON public.visits
        FOR EACH ROW
        EXECUTE FUNCTION public.dormiostay_protect_visit_columns()
    """)

    # Controlled participant contact helper (D5: owner phone revealed ONLY to requesting tenant
    # in accepted, confirmed or completed status; tenant name revealed ONLY to property owner).
    op.execute("""
        CREATE FUNCTION public.dormiostay_lookup_visit_participants(
            target_visit_id uuid,
            caller_role text,
            caller_id uuid
        )
        RETURNS TABLE(owner_phone text, tenant_name text)
        LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog
        AS $$
        DECLARE
          previous_role text := current_setting('app.role', true);
          previous_user text := current_setting('app.user_id', true);
        BEGIN
          PERFORM set_config('app.role', 'system', true), set_config('app.user_id', '', true);
          RETURN QUERY
          SELECT
            CASE
              WHEN caller_role = 'tenant'
                AND v.tenant_id = caller_id
                AND v.status IN ('accepted', 'confirmed', 'completed')
              THEN op.phone
              ELSE NULL
            END AS owner_phone,
            CASE
              WHEN caller_role = 'owner'
                AND p.owner_id = caller_id
              THEN tp.full_name
              ELSE NULL
            END AS tenant_name
          FROM public.visits v
          JOIN public.properties p ON p.id = v.property_id
          LEFT JOIN public.user_profiles op ON op.user_id = p.owner_id
          LEFT JOIN public.user_profiles tp ON tp.user_id = v.tenant_id
          WHERE v.id = target_visit_id
            AND (
              (caller_role = 'tenant' AND v.tenant_id = caller_id)
              OR (caller_role = 'owner' AND p.owner_id = caller_id)
            );
          PERFORM set_config('app.role', coalesce(previous_role, ''), true),
                  set_config('app.user_id', coalesce(previous_user, ''), true);
        END
        $$
    """)
    op.execute(
        "REVOKE ALL ON FUNCTION "
        "public.dormiostay_lookup_visit_participants(uuid, text, uuid) FROM PUBLIC"
    )
    op.execute(f"""
        CREATE FUNCTION public.dormiostay_visit_participants(target_visit_id uuid)
        RETURNS TABLE(owner_phone text, tenant_name text)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
          SELECT lp.owner_phone, lp.tenant_name
          FROM public.dormiostay_lookup_visit_participants(
            target_visit_id,
            {_ROLE},
            {_UID}
          ) lp
          WHERE {_UID} IS NOT NULL AND {_ROLE} IN ('tenant', 'owner')
        $$
    """)
    op.execute("REVOKE ALL ON FUNCTION public.dormiostay_visit_participants(uuid) FROM PUBLIC")

    # RLS: visits
    op.execute("REVOKE ALL ON TABLE public.visits FROM PUBLIC")
    op.execute("ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.visits FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY visits_select ON public.visits FOR SELECT "
        f"USING ({_ADMIN} OR {_IS_VISIT_TENANT} OR {_IS_VISIT_OWNER} OR {_SYSTEM})"
    )
    op.execute(
        "CREATE POLICY visits_insert ON public.visits FOR INSERT "
        f"WITH CHECK ({_IS_VISIT_TENANT} AND {_LIVE_VERIFIED_TENANT} "
        f"AND {_PUBLIC_LISTING} AND {_VALID_ROOM})"
    )
    op.execute(
        "CREATE POLICY visits_update ON public.visits FOR UPDATE "
        f"USING ({_IS_VISIT_TENANT} OR {_IS_VISIT_OWNER} OR {_SYSTEM}) "
        f"WITH CHECK ({_IS_VISIT_TENANT} OR {_IS_VISIT_OWNER} OR {_SYSTEM})"
    )

    # RLS: visit_events
    op.execute("REVOKE ALL ON TABLE public.visit_events FROM PUBLIC")
    op.execute("ALTER TABLE public.visit_events ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.visit_events FORCE ROW LEVEL SECURITY")
    _PARENT_READABLE = (
        "EXISTS (SELECT 1 FROM public.visits v "
        "JOIN public.properties p ON p.id = v.property_id "
        "WHERE v.id = visit_events.visit_id AND ("
        f"{_ADMIN} OR {_SYSTEM} "
        f"OR ({_TENANT} AND v.tenant_id = {_UID}) "
        f"OR ({_OWNER} AND p.owner_id = {_UID})"
        "))"
    )
    op.execute(
        f"CREATE POLICY visit_events_select ON public.visit_events "
        f"FOR SELECT USING ({_PARENT_READABLE})"
    )
    # D7: only the trusted trigger writer (internal `system` context, as table owner) inserts.
    # The runtime role holds no INSERT privilege, so it cannot use this policy itself.
    op.execute(
        f"CREATE POLICY visit_events_insert ON public.visit_events "
        f"FOR INSERT WITH CHECK ({_SYSTEM})"
    )

    # D7: database-generated history, transactionally coupled to each visit creation and
    # status change (pattern of 0007 `dormiostay_apply_listing_submission`). SECURITY DEFINER
    # so that the runtime role needs no INSERT privilege; trigger functions cannot be called
    # directly. The caller's identity is read before switching to the `system` writer context
    # and restored afterwards; a failed statement rolls back the event with the change.
    op.execute("""
        CREATE FUNCTION public.dormiostay_record_visit_event() RETURNS trigger
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
        DECLARE
          caller_role text := current_setting('app.role', true);
          caller_uid_text text := COALESCE(current_setting('app.user_id', true), '');
          caller_uid uuid := public.dormiostay_current_user_id();
          event_note text := NULLIF(current_setting('app.visit_event_note', true), '');
          event_action text;
          event_actor uuid;
          event_from text;
        BEGIN
          PERFORM set_config('app.visit_event_note', '', true);
          IF TG_OP = 'INSERT' THEN
            IF caller_role IS DISTINCT FROM 'tenant' OR caller_uid IS DISTINCT FROM NEW.tenant_id
              OR NEW.status IS DISTINCT FROM 'pending'
            THEN
              RAISE EXCEPTION 'Visit creation requires the requesting tenant'
                USING ERRCODE = '42501';
            END IF;
            event_action := 'create';
            event_actor := NEW.tenant_id;
            event_from := NULL;
            event_note := NEW.message;
          ELSE
            IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
              RETURN NULL;
            END IF;
            IF caller_role NOT IN ('tenant', 'owner') OR caller_uid IS NULL THEN
              RAISE EXCEPTION 'Visit transitions require a participant actor'
                USING ERRCODE = '42501';
            END IF;
            event_action := CASE NEW.status
              WHEN 'accepted' THEN 'accept'
              WHEN 'rejected' THEN 'reject'
              WHEN 'reschedule_requested' THEN 'propose_new_time'
              WHEN 'confirmed' THEN 'confirm_new_time'
              WHEN 'completed' THEN 'tenant_confirm_completed'
              WHEN 'cancelled' THEN 'cancel'
              WHEN 'no_show' THEN 'mark_no_show'
            END;
            event_actor := caller_uid;
            event_from := OLD.status;
          END IF;
          IF event_action IS NULL THEN
            RAISE EXCEPTION 'Unrecorded visit transition' USING ERRCODE = '42501';
          END IF;

          PERFORM set_config('app.role', 'system', true);
          PERFORM set_config('app.user_id', '', true);
          INSERT INTO public.visit_events
            (visit_id, actor_id, actor_role, action, from_status, to_status, note,
             scheduled_datetime)
          VALUES
            (NEW.id, event_actor, caller_role, event_action, event_from, NEW.status, event_note,
             COALESCE(NEW.proposed_datetime, NEW.requested_datetime));
          PERFORM set_config('app.role', caller_role, true);
          PERFORM set_config('app.user_id', caller_uid_text, true);
          RETURN NULL;
        END
        $$
    """)
    op.execute("REVOKE ALL ON FUNCTION public.dormiostay_record_visit_event() FROM PUBLIC")
    op.execute("""
        CREATE TRIGGER record_visit_event
        AFTER INSERT OR UPDATE ON public.visits
        FOR EACH ROW
        EXECUTE FUNCTION public.dormiostay_record_visit_event()
    """)


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS record_visit_event ON public.visits")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_record_visit_event()")
    op.execute("DROP POLICY IF EXISTS visit_events_insert ON public.visit_events")
    op.execute("DROP POLICY IF EXISTS visit_events_select ON public.visit_events")
    op.execute("DROP POLICY IF EXISTS visits_update ON public.visits")
    op.execute("DROP POLICY IF EXISTS visits_insert ON public.visits")
    op.execute("DROP POLICY IF EXISTS visits_select ON public.visits")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_visit_participants(uuid)")
    op.execute(
        "DROP FUNCTION IF EXISTS public.dormiostay_lookup_visit_participants(uuid, text, uuid)"
    )
    op.execute("DROP TRIGGER IF EXISTS protect_visit_columns ON public.visits")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_protect_visit_columns()")
    op.execute("DROP TABLE IF EXISTS public.visit_events")
    op.execute("DROP TABLE IF EXISTS public.visits")
