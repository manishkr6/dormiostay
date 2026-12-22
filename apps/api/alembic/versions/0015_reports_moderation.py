"""Add T-32 reports and append-only moderation_actions with forced RLS.

Security model (transaction-local identity, Security document section 4.3):
- `reports`: a Tenant or Owner inserts and reads only their own rows; Admin reads all rows and
  updates only the status. Admins never insert (owner decision D1). A listing report needs a
  publicly visible listing that the reporter does not own. A user report needs a visit the
  reporter takes part in, and its target must be the other participant (D2).
- `reports` holds no handler, note or sanction data, so a reporter's own row leaks none (D7).
- `uq_reports_open_reporter_target` allows one open report per reporter and target (D4).
- `protect_report_columns` keeps everything but the status immutable, allows only the reviewed
  status transitions, and advances `review_version` by exactly one per decision.
- `moderation_actions`: Admin-only and append-only. The trigger rejects UPDATE and DELETE for
  every role, including the table owner.
- `dormiostay_visit_counterparty(uuid)` returns the other participant only to a participant.
- Runtime grants are applied separately (CI and hosted, never by this migration).
"""

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0015_reports_moderation"
down_revision = "0014_notifications"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_ADMIN = f"({_ROLE} = 'admin' AND {_UID} IS NOT NULL)"
_REPORTER = f"({_ROLE} IN ('tenant', 'owner') AND {_UID} IS NOT NULL AND reporter_id = {_UID})"

_OPEN = "status IN ('pending', 'under_investigation', 'action_required')"
_LISTING_REASONS = (
    "'inaccurate_details', 'fake_or_scam', 'wrong_price_or_availability', 'unsafe', "
    "'inappropriate_content', 'other'"
)
_USER_REASONS = "'harassment', 'fraud', 'no_show_or_misconduct', 'other'"

# Outer columns are table-qualified: an unqualified name would bind to the inner table.
_LIVE_REPORTER = (
    "EXISTS (SELECT 1 FROM public.users u WHERE u.id = reports.reporter_id "
    f"AND u.role = {_ROLE} AND u.status = 'active')"
)
_REPORTABLE_LISTING = (
    "(reports.target_type = 'listing' AND EXISTS (SELECT 1 FROM public.properties p "
    "WHERE p.id = reports.target_id AND p.status = 'approved' "
    f"AND p.owner_id IS DISTINCT FROM {_UID} "
    "AND public.dormiostay_is_eligible_owner(p.owner_id) IS TRUE))"
)
_REPORTABLE_USER = (
    "(reports.target_type = 'user' "
    "AND reports.target_id = public.dormiostay_visit_counterparty(reports.visit_id))"
)


def _timestamp(name: str) -> sa.Column[datetime]:
    return sa.Column(
        name, sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
    )


def _identity() -> sa.Column[UUID]:
    return sa.Column(
        "id",
        postgresql.UUID(as_uuid=True),
        server_default=sa.text("gen_random_uuid()"),
        nullable=False,
    )


def upgrade() -> None:
    op.create_table(
        "reports",
        _identity(),
        sa.Column("reporter_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("target_type", sa.Text(), nullable=False),
        sa.Column("target_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("visit_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("details", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="pending", nullable=False),
        sa.Column("review_version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        _timestamp("created_at"),
        _timestamp("updated_at"),
        sa.CheckConstraint("target_type IN ('listing', 'user')", name=op.f("ck_reports_target")),
        sa.CheckConstraint(
            "(target_type = 'user') = (visit_id IS NOT NULL)", name=op.f("ck_reports_visit")
        ),
        sa.CheckConstraint(
            f"(target_type = 'listing' AND reason IN ({_LISTING_REASONS})) "
            f"OR (target_type = 'user' AND reason IN ({_USER_REASONS}))",
            name=op.f("ck_reports_reason"),
        ),
        sa.CheckConstraint(
            "char_length(details) <= 1000 AND char_length(btrim(details)) >= 10",
            name=op.f("ck_reports_details"),
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'under_investigation', 'action_required', 'resolved', "
            "'dismissed')",
            name=op.f("ck_reports_status"),
        ),
        sa.CheckConstraint("reporter_id <> target_id", name=op.f("ck_reports_not_self")),
        sa.CheckConstraint("review_version >= 1", name=op.f("ck_reports_review_version")),
        sa.ForeignKeyConstraint(
            ["reporter_id"], ["users.id"], name=op.f("fk_reports_reporter_id_users")
        ),
        sa.ForeignKeyConstraint(
            ["visit_id"], ["visits.id"], name=op.f("fk_reports_visit_id_visits")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_reports")),
    )
    op.create_index("ix_reports_status_created_at", "reports", ["status", "created_at"])
    op.create_index("ix_reports_reporter_id_created_at", "reports", ["reporter_id", "created_at"])
    op.create_index("ix_reports_target", "reports", ["target_type", "target_id"])
    op.create_index(
        "uq_reports_open_reporter_target",
        "reports",
        ["reporter_id", "target_type", "target_id"],
        unique=True,
        postgresql_where=sa.text(_OPEN),
    )

    op.create_table(
        "moderation_actions",
        _identity(),
        sa.Column("report_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("admin_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("target_type", sa.Text(), nullable=False),
        sa.Column("target_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("internal_note", sa.Text(), nullable=True),
        sa.Column("user_facing_reason", sa.Text(), nullable=True),
        _timestamp("created_at"),
        sa.CheckConstraint(
            "action IN ('investigate', 'require_action', 'resolve', 'dismiss', 'hide_listing', "
            "'suspend_user', 'restore_listing', 'reactivate_user')",
            name=op.f("ck_moderation_actions_action"),
        ),
        sa.CheckConstraint(
            "target_type IN ('listing', 'user')", name=op.f("ck_moderation_actions_target")
        ),
        # Every action records a reason; a report decision always has an internal one.
        sa.CheckConstraint(
            "(report_id IS NULL OR internal_note IS NOT NULL) "
            "AND coalesce(btrim(internal_note), btrim(user_facing_reason), '') <> '' "
            "AND (action NOT IN ('hide_listing', 'suspend_user', 'restore_listing', "
            "'reactivate_user') OR user_facing_reason IS NOT NULL)",
            name=op.f("ck_moderation_actions_recorded_reason"),
        ),
        sa.CheckConstraint(
            "coalesce(char_length(internal_note), 0) <= 2000 "
            "AND coalesce(char_length(user_facing_reason), 0) <= 2000",
            name=op.f("ck_moderation_actions_length"),
        ),
        sa.ForeignKeyConstraint(
            ["report_id"], ["reports.id"], name=op.f("fk_moderation_actions_report_id_reports")
        ),
        sa.ForeignKeyConstraint(
            ["admin_id"], ["users.id"], name=op.f("fk_moderation_actions_admin_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_moderation_actions")),
    )
    op.create_index(
        "ix_moderation_actions_report_id_created_at",
        "moderation_actions",
        ["report_id", "created_at"],
    )
    op.create_index(
        "ix_moderation_actions_target", "moderation_actions", ["target_type", "target_id"]
    )

    # A Tenant cannot read a hidden listing, so the Owner of a past visit has to be derived in the
    # system context. The caller's context is restored before returning, as in 0013.
    op.execute("""
        CREATE FUNCTION public.dormiostay_visit_counterparty(target_visit_id uuid)
        RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
        AS $$
        DECLARE
          caller_role text := current_setting('app.role', true);
          caller_user text := current_setting('app.user_id', true);
          caller_id uuid := public.dormiostay_current_user_id();
          counterparty uuid;
        BEGIN
          IF caller_id IS NULL OR caller_role IS NULL OR caller_role NOT IN ('tenant', 'owner') THEN
            RETURN NULL;
          END IF;
          PERFORM set_config('app.role', 'system', true), set_config('app.user_id', '', true);
          SELECT CASE WHEN caller_role = 'tenant' THEN p.owner_id ELSE v.tenant_id END
          INTO counterparty
          FROM public.visits v
          JOIN public.properties p ON p.id = v.property_id
          WHERE v.id = target_visit_id
            AND ((caller_role = 'tenant' AND v.tenant_id = caller_id)
              OR (caller_role = 'owner' AND p.owner_id = caller_id));
          PERFORM set_config('app.role', caller_role, true),
                  set_config('app.user_id', caller_user, true);
          RETURN counterparty;
        END
        $$
    """)
    op.execute("REVOKE ALL ON FUNCTION public.dormiostay_visit_counterparty(uuid) FROM PUBLIC")

    op.execute("""
        CREATE FUNCTION public.dormiostay_protect_report_columns() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        BEGIN
          IF current_setting('app.role', true) IS DISTINCT FROM 'admin'
            OR (to_jsonb(NEW) - 'status' - 'review_version' - 'updated_at')
              IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'review_version' - 'updated_at')
            OR NEW.review_version IS DISTINCT FROM OLD.review_version + 1
          THEN
            RAISE EXCEPTION 'Protected report columns' USING ERRCODE = '42501';
          END IF;
          IF NOT (
            (OLD.status = 'pending' AND NEW.status IN
              ('under_investigation', 'action_required', 'resolved', 'dismissed'))
            OR (OLD.status = 'under_investigation' AND NEW.status IN
              ('action_required', 'resolved', 'dismissed'))
            OR (OLD.status = 'action_required' AND NEW.status IN ('resolved', 'dismissed'))
          ) THEN
            RAISE EXCEPTION 'Illegal report status transition' USING ERRCODE = '42501';
          END IF;
          RETURN NEW;
        END
        $$
    """)
    op.execute("REVOKE ALL ON FUNCTION public.dormiostay_protect_report_columns() FROM PUBLIC")
    op.execute("""
        CREATE TRIGGER protect_report_columns BEFORE UPDATE ON public.reports
        FOR EACH ROW EXECUTE FUNCTION public.dormiostay_protect_report_columns()
    """)

    op.execute("""
        CREATE FUNCTION public.dormiostay_moderation_actions_append_only() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        BEGIN
          RAISE EXCEPTION 'moderation_actions is append-only' USING ERRCODE = '42501';
        END
        $$
    """)
    op.execute(
        "REVOKE ALL ON FUNCTION public.dormiostay_moderation_actions_append_only() FROM PUBLIC"
    )
    op.execute("""
        CREATE TRIGGER moderation_actions_append_only
        BEFORE UPDATE OR DELETE ON public.moderation_actions
        FOR EACH ROW EXECUTE FUNCTION public.dormiostay_moderation_actions_append_only()
    """)

    for table in ("reports", "moderation_actions"):
        op.execute(f"REVOKE ALL ON TABLE public.{table} FROM PUBLIC")
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY reports_select ON public.reports FOR SELECT USING ({_ADMIN} OR {_REPORTER})"
    )
    op.execute(
        "CREATE POLICY reports_insert ON public.reports FOR INSERT WITH CHECK ("
        f"{_REPORTER} AND status = 'pending' AND review_version = 1 AND {_LIVE_REPORTER} "
        f"AND ({_REPORTABLE_LISTING} OR {_REPORTABLE_USER}))"
    )
    op.execute(
        "CREATE POLICY reports_update ON public.reports FOR UPDATE "
        f"USING ({_ADMIN}) WITH CHECK ({_ADMIN})"
    )
    op.execute(
        "CREATE POLICY moderation_actions_select ON public.moderation_actions "
        f"FOR SELECT USING ({_ADMIN})"
    )
    op.execute(
        "CREATE POLICY moderation_actions_insert ON public.moderation_actions "
        f"FOR INSERT WITH CHECK ({_ADMIN} AND admin_id = {_UID})"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS public.moderation_actions")
    op.execute("DROP TABLE IF EXISTS public.reports")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_moderation_actions_append_only()")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_protect_report_columns()")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_visit_counterparty(uuid)")
