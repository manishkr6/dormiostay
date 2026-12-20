"""Replace two lookup functions so that an ordinary migration owner can create them.

0006 and 0011 first attached `SET app.role` and `SET app.user_id` to these functions. PostgreSQL
lets only a superuser, or a role granted SET on those parameters, store them on a function, so
neither migration could run as the hosted owner. Both files were corrected before any hosted
database had applied them. This migration brings databases that ran the first version, which are
all local, to the same definitions. On any other database it changes nothing.

The functions switch to the system context with set_config and restore the caller's context before
returning. After an error, PostgreSQL restores it with the transaction or savepoint. CREATE OR
REPLACE keeps the owner and the privileges, so PUBLIC still has no EXECUTE.
"""

from alembic import op

revision = "0013_lookup_function_context"
down_revision = "0012_owner_availability"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE OR REPLACE FUNCTION public.dormiostay_lookup_owner_eligibility(target_owner_id uuid)
        RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog
        AS $$
        DECLARE
          previous_role text := current_setting('app.role', true);
          previous_user text := current_setting('app.user_id', true);
          eligible boolean;
        BEGIN
          PERFORM set_config('app.role', 'system', true), set_config('app.user_id', '', true);
          eligible := EXISTS (
            SELECT 1
            FROM public.users u
            JOIN public.host_applications ha ON ha.owner_id = u.id
            WHERE u.id = target_owner_id
              AND u.role = 'owner'
              AND u.status = 'active'
              AND ha.status = 'approved'
          );
          PERFORM set_config('app.role', coalesce(previous_role, ''), true),
                  set_config('app.user_id', coalesce(previous_user, ''), true);
          RETURN eligible;
        END
        $$
    """)
    op.execute("""
        CREATE OR REPLACE FUNCTION public.dormiostay_lookup_visit_participants(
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


def downgrade() -> None:
    """Keep the functions: 0006 and 0011 now create the same definitions."""
