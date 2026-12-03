"""Add admin MFA tables, session MFA verification timestamp, and system-only RLS."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0004_admin_mfa"
down_revision = "0003_row_level_security"
branch_labels = None
depends_on = None

_SYSTEM_ONLY = (
    "current_setting('app.role', true) = 'system' AND current_setting('app.user_id', true) = ''"
)
_MFA_TABLES = ("admin_mfa", "admin_recovery_codes", "admin_mfa_challenges")


def upgrade() -> None:
    op.add_column(
        "user_sessions",
        sa.Column("mfa_verified_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "admin_mfa",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("encrypted_totp_secret", sa.Text(), nullable=True),
        sa.Column("pending_token_hash", sa.Text(), nullable=True),
        sa.Column("pending_encrypted_totp_secret", sa.Text(), nullable=True),
        sa.Column("enabled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_step", sa.BigInteger(), nullable=True),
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
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_admin_mfa_user_id_users")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_admin_mfa")),
        sa.UniqueConstraint("user_id", name=op.f("uq_admin_mfa_user_id")),
    )

    op.create_table(
        "admin_recovery_codes",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("code_hash", sa.Text(), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint(
            "code_hash ~ '^[0-9a-f]{64}$'",
            name=op.f("ck_admin_recovery_codes_code_hash"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_admin_recovery_codes_user_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_admin_recovery_codes")),
        sa.UniqueConstraint("user_id", "code_hash", name="uq_admin_recovery_codes_user_hash"),
    )
    op.create_index(
        op.f("ix_admin_recovery_codes_user_id"),
        "admin_recovery_codes",
        ["user_id"],
        unique=False,
    )

    op.create_table(
        "admin_mfa_challenges",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint(
            "purpose IN ('login', 'enroll')",
            name=op.f("ck_admin_mfa_challenges_purpose"),
        ),
        sa.CheckConstraint(
            "token_hash ~ '^[0-9a-f]{64}$'",
            name=op.f("ck_admin_mfa_challenges_token_hash"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_admin_mfa_challenges_user_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_admin_mfa_challenges")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_admin_mfa_challenges_token_hash")),
    )
    op.create_index(
        op.f("ix_admin_mfa_challenges_expires_at"),
        "admin_mfa_challenges",
        ["expires_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_admin_mfa_challenges_user_id"),
        "admin_mfa_challenges",
        ["user_id"],
        unique=False,
    )

    for tbl in _MFA_TABLES:
        op.execute(f"ALTER TABLE public.{tbl} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE public.{tbl} FORCE ROW LEVEL SECURITY;")
        op.execute(f"CREATE POLICY {tbl}_select ON public.{tbl} FOR SELECT USING ({_SYSTEM_ONLY});")
        op.execute(
            f"CREATE POLICY {tbl}_insert ON public.{tbl} FOR INSERT WITH CHECK ({_SYSTEM_ONLY});"
        )
        op.execute(
            f"CREATE POLICY {tbl}_update ON public.{tbl} FOR UPDATE "
            f"USING ({_SYSTEM_ONLY}) WITH CHECK ({_SYSTEM_ONLY});"
        )


def downgrade() -> None:
    for tbl in _MFA_TABLES:
        for cmd in ("select", "insert", "update"):
            op.execute(f"DROP POLICY IF EXISTS {tbl}_{cmd} ON public.{tbl};")
        op.execute(f"ALTER TABLE public.{tbl} NO FORCE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE public.{tbl} DISABLE ROW LEVEL SECURITY;")

    op.drop_index(op.f("ix_admin_mfa_challenges_user_id"), table_name="admin_mfa_challenges")
    op.drop_index(op.f("ix_admin_mfa_challenges_expires_at"), table_name="admin_mfa_challenges")
    op.drop_table("admin_mfa_challenges")
    op.drop_index(op.f("ix_admin_recovery_codes_user_id"), table_name="admin_recovery_codes")
    op.drop_table("admin_recovery_codes")
    op.drop_table("admin_mfa")
    op.drop_column("user_sessions", "mfa_verified_at")
