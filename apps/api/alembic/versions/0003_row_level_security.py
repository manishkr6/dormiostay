"""Apply section 4.3 policies to the existing foundation and outbox tables."""

from alembic import op

revision = "0003_row_level_security"
down_revision = "0002_email_outbox"
branch_labels = None
depends_on = None

ROLE = "current_setting('app.role', true)"
UID = "public.dormiostay_current_user_id()"
EMPTY = "current_setting('app.user_id', true) = ''"
SYSTEM = f"({ROLE} = 'system' AND {EMPTY})"
WORKER = f"({ROLE} = 'worker' AND {EMPTY})"
ADMIN = f"({ROLE} = 'admin' AND {UID} IS NOT NULL)"
MEMBER = f"({ROLE} IN ('tenant', 'owner', 'account', 'admin') AND {UID} IS NOT NULL)"
PUBLIC_READER = f"(({ROLE} = 'guest' AND {EMPTY}) OR {MEMBER})"
SELF = f"({MEMBER} AND id = {UID})"
PROFILE = f"({MEMBER} AND user_id = {UID})"
CATALOG = ("locations", "institutions", "amenities", "property_categories")
TOKENS = ("user_sessions", "email_verification_tokens", "password_reset_tokens")

# One permissive policy per command. UPDATE applies the same predicate to old and new rows.
POLICIES = {
    "users": {
        "select": f"{SYSTEM} OR {ADMIN} OR {SELF}",
        "insert": SYSTEM,
        "update": f"{SYSTEM} OR {ADMIN} OR ({SELF} AND {ROLE} <> 'account')",
    },
    "user_profiles": {
        "select": f"{SYSTEM} OR {ADMIN} OR {PROFILE}",
        "insert": f"{SYSTEM} OR ({PROFILE} AND {ROLE} <> 'account')",
        "update": f"{PROFILE} AND {ROLE} <> 'account'",
    },
    **{table: dict.fromkeys(("select", "insert", "update"), SYSTEM) for table in TOKENS},
    "email_outbox": {"select": WORKER, "insert": SYSTEM, "update": WORKER},
    **{
        table: {
            "select": f"{ADMIN} OR (is_active AND {PUBLIC_READER})",
            "insert": ADMIN,
            "update": ADMIN,
        }
        for table in CATALOG
    },
    "platform_settings": {"select": ADMIN, "insert": f"{SYSTEM} OR {ADMIN}", "update": ADMIN},
    "audit_logs": {"select": ADMIN, "insert": SYSTEM},
}


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION public.dormiostay_current_user_id() RETURNS uuid
        LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
          SELECT CASE WHEN current_setting('app.user_id', true)
            ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          THEN current_setting('app.user_id', true)::uuid END
        $$
    """)
    op.execute("""
        CREATE FUNCTION public.dormiostay_protect_users_sensitive_columns() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        BEGIN
          IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at
            OR (current_setting('app.role', true) IS DISTINCT FROM 'system' AND (
              (to_jsonb(NEW) - 'status' - 'updated_at') IS DISTINCT FROM
              (to_jsonb(OLD) - 'status' - 'updated_at') OR
              (NEW.status IS DISTINCT FROM OLD.status AND
                current_setting('app.role', true) IS DISTINCT FROM 'admin')
            )) THEN
            RAISE EXCEPTION 'Protected user columns' USING ERRCODE = '42501';
          END IF;
          RETURN NEW;
        END
        $$
    """)
    op.execute("""CREATE TRIGGER protect_users_sensitive_columns BEFORE UPDATE ON public.users
          FOR EACH ROW EXECUTE FUNCTION public.dormiostay_protect_users_sensitive_columns()""")
    op.execute("DROP POLICY audit_insert ON public.audit_logs")
    op.execute("DROP POLICY audit_admin_read ON public.audit_logs")
    for table, commands in POLICIES.items():
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY")
        for command, predicate in commands.items():
            using = f"USING ({predicate})" if command != "insert" else ""
            check = f"WITH CHECK ({predicate})" if command != "select" else ""
            op.execute(
                f"CREATE POLICY {table}_{command} ON public.{table} FOR {command} {using} {check}"
            )

    # ORM flush uses INSERT ... RETURNING id, timestamps on the outbox. PostgreSQL
    # requires a SELECT policy for RETURNING; signup does not need existing bodies.
    # The Python outbox uses client-side UUIDs and server-generated timestamps.
    op.execute(
        f"CREATE POLICY outbox_bootstrap_returning ON public.email_outbox "
        f"FOR SELECT USING ({SYSTEM})"
    )
    # View-owner policy supports FORCE RLS even for a non-bypassing migration owner.
    op.execute(
        f"CREATE POLICY outbox_status_projection ON public.email_outbox "
        f"FOR SELECT TO CURRENT_USER USING ({ADMIN})"
    )
    op.execute(f"""CREATE VIEW public.admin_email_outbox_status WITH (security_barrier=true) AS
                   SELECT id, status FROM public.email_outbox WHERE {ADMIN}""")


def downgrade() -> None:
    op.execute("DROP VIEW public.admin_email_outbox_status")
    op.execute("DROP POLICY outbox_status_projection ON public.email_outbox")
    op.execute("DROP POLICY outbox_bootstrap_returning ON public.email_outbox")
    for table, commands in POLICIES.items():
        for command in commands:
            op.execute(f"DROP POLICY {table}_{command} ON public.{table}")
        if table != "audit_logs":
            op.execute(f"ALTER TABLE public.{table} NO FORCE ROW LEVEL SECURITY")
            op.execute(f"ALTER TABLE public.{table} DISABLE ROW LEVEL SECURITY")
    op.execute("CREATE POLICY audit_insert ON public.audit_logs FOR INSERT WITH CHECK (true)")
    op.execute("""CREATE POLICY audit_admin_read ON public.audit_logs FOR SELECT
                  USING (current_setting('app.role', true) = 'admin')""")
    op.execute("DROP TRIGGER protect_users_sensitive_columns ON public.users")
    op.execute("DROP FUNCTION public.dormiostay_protect_users_sensitive_columns()")
    op.execute("DROP FUNCTION public.dormiostay_current_user_id()")
