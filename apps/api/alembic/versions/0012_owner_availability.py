"""Add T-23 atomic room availability update trigger bound to audit_logs.

`room.availability_updated` is the only way to change beds on an approved listing. The audit
insert and the change it describes succeed or roll back together. The trigger does not rely on
the caller having locked anything: it takes the T-22/T-17 locks itself, in the shared order
(property moderation -> owner application -> property -> account/application -> room), and only
then validates live state. The API already holds the first three, so they are re-entrant there.

Lock requests are non-blocking except on the account and application rows, as in
`dormiostay_lock_editable_parent` (0007): the new audit row already holds a foreign-key lock on
the actor, so waiting for a lifecycle lock here could deadlock with an Owner suspension.

The binding correlates one operation with one audit row inside FastAPI's trusted transaction
identity. It is not a separate authentication of the database user. Draft and
changes_requested listings also keep their ordinary T-18 wizard edits, which are not
availability confirmations and write no such event.
"""

from alembic import op

revision = "0012_owner_availability"
down_revision = "0011_visits"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION public.dormiostay_apply_room_availability() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        DECLARE
          binding text := current_setting('app.availability_update', true);
          v_property_id uuid;
          v_room_updated_at timestamptz;
          v_current jsonb;
          v_new_beds int;
          v_server_now timestamptz;
        BEGIN
          IF current_setting('app.role', true) IS DISTINCT FROM 'system'
             OR current_setting('app.user_id', true) IS DISTINCT FROM ''
             OR NEW.actor_id IS NULL OR NEW.target_id IS NULL
             OR binding IS DISTINCT FROM concat_ws('/', NEW.actor_id, NEW.target_id, NEW.id)
          THEN
            RAISE EXCEPTION 'Unbound room availability update' USING ERRCODE = '42501';
          END IF;
          -- One binding authorizes one event. A later failure rolls this back with the event.
          PERFORM set_config('app.availability_update', '', true);

          -- Exactly {property_id: string, available_beds: non-negative integer}, nothing else.
          IF NEW.reason IS NOT NULL
             OR NEW.after IS DISTINCT FROM jsonb_build_object(
               'property_id', NEW.after->'property_id',
               'available_beds', NEW.after->'available_beds')
             OR jsonb_typeof(NEW.after->'property_id') IS DISTINCT FROM 'string'
             OR jsonb_typeof(NEW.after->'available_beds') IS DISTINCT FROM 'number'
             OR (NEW.after->>'available_beds') !~ '^(0|[1-9][0-9]{0,8})$'
          THEN
            RAISE EXCEPTION 'Invalid room availability payload' USING ERRCODE = '23514';
          END IF;
          v_new_beds := (NEW.after->>'available_beds')::int;

          SELECT p.id INTO v_property_id
          FROM public.room_configurations r JOIN public.properties p ON p.id = r.property_id
          WHERE r.id = NEW.target_id AND p.owner_id = NEW.actor_id
            AND p.id::text = NEW.after->>'property_id';
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Room availability prerequisites changed' USING ERRCODE = '23514';
          END IF;

          -- Same keys as acquire_property_moderation_lock / acquire_owner_application_lock.
          IF NOT pg_try_advisory_xact_lock(hashtext('property-mod:' || v_property_id)) THEN
            RAISE EXCEPTION 'Room availability lock is held: listing moderation'
              USING ERRCODE = '55P03';
          END IF;
          IF NOT pg_try_advisory_xact_lock(hashtext('host_application:' || NEW.actor_id)) THEN
            RAISE EXCEPTION 'Room availability lock is held: owner lifecycle'
              USING ERRCODE = '55P03';
          END IF;

          -- Each statement below sees and then holds the latest committed state.
          PERFORM 1 FROM public.properties p
          WHERE p.id = v_property_id AND p.owner_id = NEW.actor_id
            AND p.status IN ('draft', 'changes_requested', 'approved')
          FOR NO KEY UPDATE NOWAIT;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Room availability prerequisites changed' USING ERRCODE = '23514';
          END IF;
          PERFORM 1 FROM public.users u
          WHERE u.id = NEW.actor_id AND u.role = 'owner' AND u.status = 'active'
            AND u.email_verified_at IS NOT NULL
          FOR SHARE;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Room availability prerequisites changed' USING ERRCODE = '23514';
          END IF;
          PERFORM 1 FROM public.host_applications ha
          WHERE ha.owner_id = NEW.actor_id AND ha.status = 'approved'
          FOR SHARE;
          IF NOT FOUND
             OR public.dormiostay_is_eligible_owner(NEW.actor_id) IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Room availability prerequisites changed' USING ERRCODE = '23514';
          END IF;
          SELECT r.updated_at, jsonb_build_object(
              'property_id', r.property_id,
              'available_beds', r.available_beds,
              'total_beds', r.total_beds,
              'expected_updated_at',
              to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
          INTO v_room_updated_at, v_current
          FROM public.room_configurations r
          WHERE r.id = NEW.target_id AND r.property_id = v_property_id
            AND r.is_active IS TRUE AND v_new_beds <= r.total_beds
          FOR NO KEY UPDATE NOWAIT;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Room availability prerequisites changed' USING ERRCODE = '23514';
          END IF;
          IF NEW.before IS DISTINCT FROM v_current THEN
            RAISE EXCEPTION 'Room availability snapshot is stale' USING ERRCODE = '23514';
          END IF;

          v_server_now := GREATEST(
            clock_timestamp(), v_room_updated_at + interval '1 microsecond');
          UPDATE public.room_configurations
          SET available_beds = v_new_beds, updated_at = v_server_now
          WHERE id = NEW.target_id AND updated_at = v_room_updated_at;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Room availability version changed' USING ERRCODE = '23514';
          END IF;
          UPDATE public.properties SET last_availability_update_at = v_server_now
          WHERE id = v_property_id;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Parent property missing during availability update'
              USING ERRCODE = '23514';
          END IF;
          RETURN NULL;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER apply_room_availability AFTER INSERT ON public.audit_logs
        FOR EACH ROW WHEN (
          NEW.action = 'room.availability_updated'
          AND NEW.target_type = 'room_configuration'
        )
        EXECUTE FUNCTION public.dormiostay_apply_room_availability()
    """)
    op.execute("REVOKE ALL ON FUNCTION public.dormiostay_apply_room_availability() FROM PUBLIC")


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS apply_room_availability ON public.audit_logs")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_apply_room_availability()")
