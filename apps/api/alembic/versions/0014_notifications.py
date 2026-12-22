"""Add notifications table, immutability trigger, RLS, and admin email view (T-31)."""

from alembic import op

revision = "0014_notifications"
down_revision = "0013_lookup_function_context"
branch_labels = None
depends_on = None

_UID = "public.dormiostay_current_user_id()"
_ROLE = "current_setting('app.role', true)"


def upgrade() -> None:
    op.execute("""
        CREATE TABLE public.notifications (
            id UUID DEFAULT gen_random_uuid() NOT NULL,
            user_id UUID NOT NULL,
            type TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            link TEXT,
            property_id UUID,
            email_outbox_id UUID,
            dedupe_key TEXT,
            read_at TIMESTAMP WITH TIME ZONE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
            CONSTRAINT pk_notifications PRIMARY KEY (id),
            CONSTRAINT fk_notifications_user_id_users
                FOREIGN KEY (user_id) REFERENCES public.users (id) ON DELETE CASCADE,
            CONSTRAINT fk_notifications_property_id_properties
                FOREIGN KEY (property_id) REFERENCES public.properties (id) ON DELETE SET NULL,
            CONSTRAINT fk_notifications_email_outbox_id_email_outbox
                FOREIGN KEY (email_outbox_id)
                REFERENCES public.email_outbox (id) ON DELETE SET NULL,
            CONSTRAINT ck_notifications_link_relative CHECK (
                link IS NULL OR (
                    left(link, 1) = '/'
                    AND left(link, 2) <> '//'
                    AND position('\\' in link) = 0
                )
            )
        )
    """)

    op.execute("""
        CREATE INDEX ix_notifications_user_created
        ON public.notifications (user_id, created_at DESC, id DESC)
    """)
    op.execute("""
        CREATE INDEX ix_notifications_user_unread
        ON public.notifications (user_id, created_at DESC)
        WHERE read_at IS NULL
    """)
    op.execute("""
        CREATE UNIQUE INDEX uq_notifications_dedupe_key
        ON public.notifications (dedupe_key)
        WHERE dedupe_key IS NOT NULL
    """)

    op.execute("""
        CREATE FUNCTION public.dormiostay_protect_notification_columns()
        RETURNS trigger
        LANGUAGE plpgsql
        SECURITY INVOKER
        SET search_path = pg_catalog
        AS $$
        BEGIN
          IF NEW.id IS DISTINCT FROM OLD.id
             OR NEW.user_id IS DISTINCT FROM OLD.user_id
             OR NEW.type IS DISTINCT FROM OLD.type
             OR NEW.title IS DISTINCT FROM OLD.title
             OR NEW.body IS DISTINCT FROM OLD.body
             OR NEW.link IS DISTINCT FROM OLD.link
             OR NEW.property_id IS DISTINCT FROM OLD.property_id
             OR NEW.email_outbox_id IS DISTINCT FROM OLD.email_outbox_id
             OR NEW.dedupe_key IS DISTINCT FROM OLD.dedupe_key
             OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'Protected notification columns cannot be modified'
              USING ERRCODE = '42501';
          END IF;

          IF OLD.read_at IS NOT NULL THEN
            RAISE EXCEPTION 'Notifications cannot be modified once read'
              USING ERRCODE = '42501';
          END IF;

          IF NEW.read_at IS NULL THEN
            RAISE EXCEPTION 'Notification update must set read_at'
              USING ERRCODE = '42501';
          END IF;

          RETURN NEW;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER protect_notification_columns
        BEFORE UPDATE ON public.notifications
        FOR EACH ROW
        EXECUTE FUNCTION public.dormiostay_protect_notification_columns()
    """)
    op.execute(
        "REVOKE ALL ON FUNCTION public.dormiostay_protect_notification_columns() FROM PUBLIC"
    )

    op.execute("ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY")
    op.execute(f"""
        CREATE POLICY notifications_select ON public.notifications
        FOR SELECT USING (
            {_ROLE} = 'system'
            OR ({_ROLE} IN ('tenant', 'owner') AND user_id = {_UID})
        )
    """)
    op.execute(f"""
        CREATE POLICY notifications_insert ON public.notifications
        FOR INSERT WITH CHECK ({_ROLE} = 'system')
    """)
    op.execute(f"""
        CREATE POLICY notifications_update ON public.notifications
        FOR UPDATE
        USING ({_ROLE} IN ('tenant', 'owner') AND user_id = {_UID})
        WITH CHECK ({_ROLE} IN ('tenant', 'owner') AND user_id = {_UID})
    """)

    op.execute(f"""
        CREATE VIEW public.admin_email_outbox_summary WITH (security_barrier=true) AS
        SELECT id, status, created_at, tags
        FROM public.email_outbox
        WHERE {_ROLE} = 'admin'
    """)


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS public.admin_email_outbox_summary")
    op.execute("DROP POLICY IF EXISTS notifications_update ON public.notifications")
    op.execute("DROP POLICY IF EXISTS notifications_insert ON public.notifications")
    op.execute("DROP POLICY IF EXISTS notifications_select ON public.notifications")
    op.execute("ALTER TABLE public.notifications NO FORCE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.notifications DISABLE ROW LEVEL SECURITY")
    op.execute("DROP TRIGGER IF EXISTS protect_notification_columns ON public.notifications")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_protect_notification_columns()")
    op.execute("DROP TABLE IF EXISTS public.notifications")
