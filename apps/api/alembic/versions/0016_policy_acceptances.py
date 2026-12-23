"""Add T-44 append-only policy_acceptances and the newest-first audit_logs index.

Security model:
- One row per user, document and version. `accepted_at` is always the database time.
- Only signup writes (transaction-local role `system`), exactly like `users` and `audit_logs`.
  Admin is the only role with a SELECT policy, as on `audit_logs`, but no runtime SELECT is granted.
- The trigger rejects UPDATE, DELETE and TRUNCATE for every role, including the table owner.
- The runtime grant is INSERT (user_id, document, version) only. It is applied separately (CI and
  hosted, never by this migration).

`ix_audit_logs_created_at_id` serves the "newest entries first" reads of T-33. CREATE INDEX blocks
writes to `audit_logs` while it runs.
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0016_policy_acceptances"
down_revision = "0015_reports_moderation"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
# The same rule that 0003 uses for signup's inserts into `users` and `audit_logs`.
_SYSTEM = f"({_ROLE} = 'system' AND current_setting('app.user_id', true) = '')"
_ADMIN = f"({_ROLE} = 'admin' AND public.dormiostay_current_user_id() IS NOT NULL)"


def upgrade() -> None:
    op.create_table(
        "policy_acceptances",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("document", sa.Text(), nullable=False),
        sa.Column("version", sa.Text(), nullable=False),
        sa.Column(
            "accepted_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "document IN ('terms', 'privacy')", name=op.f("ck_policy_acceptances_document")
        ),
        sa.CheckConstraint("btrim(version) <> ''", name=op.f("ck_policy_acceptances_version")),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_policy_acceptances_user_id_users")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_policy_acceptances")),
        sa.UniqueConstraint(
            "user_id", "document", "version", name=op.f("uq_policy_acceptances_user_id")
        ),
    )
    op.execute("""
        CREATE FUNCTION public.dormiostay_policy_acceptances_append_only() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        BEGIN
          RAISE EXCEPTION 'policy_acceptances is append-only' USING ERRCODE = '42501';
        END
        $$
    """)
    op.execute(
        "REVOKE ALL ON FUNCTION public.dormiostay_policy_acceptances_append_only() FROM PUBLIC"
    )
    op.execute("""
        CREATE TRIGGER policy_acceptances_append_only
        BEFORE UPDATE OR DELETE OR TRUNCATE ON public.policy_acceptances
        FOR EACH STATEMENT EXECUTE FUNCTION public.dormiostay_policy_acceptances_append_only()
    """)
    op.execute("REVOKE ALL ON TABLE public.policy_acceptances FROM PUBLIC")
    op.execute("ALTER TABLE public.policy_acceptances ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.policy_acceptances FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY policy_acceptances_select ON public.policy_acceptances "
        f"FOR SELECT USING ({_ADMIN})"
    )
    op.execute(
        "CREATE POLICY policy_acceptances_insert ON public.policy_acceptances "
        f"FOR INSERT WITH CHECK {_SYSTEM}"
    )
    op.create_index(
        "ix_audit_logs_created_at_id",
        "audit_logs",
        [sa.text("created_at DESC"), sa.text("id DESC")],
    )


def downgrade() -> None:
    op.drop_index("ix_audit_logs_created_at_id", table_name="audit_logs")
    op.drop_table("policy_acceptances")
    op.execute("DROP FUNCTION public.dormiostay_policy_acceptances_append_only()")
