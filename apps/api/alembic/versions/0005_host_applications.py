"""Add host_applications and verification_documents tables with RLS and column protection."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0005_host_applications"
down_revision = "0004_admin_mfa"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_EMPTY = "current_setting('app.user_id', true) = ''"
_SYSTEM = f"({_ROLE} = 'system' AND {_EMPTY})"
_ADMIN = f"({_ROLE} = 'admin' AND {_UID} IS NOT NULL)"
_OWNER = f"({_ROLE} = 'owner' AND {_UID} IS NOT NULL)"


def upgrade() -> None:
    op.create_table(
        "host_applications",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("owner_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("status", sa.String(length=32), server_default="draft", nullable=False),
        sa.Column("legal_name", sa.String(length=120), nullable=False),
        sa.Column("business_name", sa.String(length=160), nullable=True),
        sa.Column("contact_phone", sa.String(length=32), nullable=False),
        sa.Column("property_address", sa.Text(), nullable=False),
        sa.Column("city_location_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("review_notes", sa.Text(), nullable=True),
        sa.Column("reviewed_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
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
            "status IN ('draft', 'submitted', 'needs_info', 'approved', 'rejected')",
            name=op.f("ck_host_applications_status"),
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["users.id"],
            name=op.f("fk_host_applications_owner_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["city_location_id"],
            ["locations.id"],
            name=op.f("fk_host_applications_city_location_id_locations"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by"],
            ["users.id"],
            name=op.f("fk_host_applications_reviewed_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_host_applications")),
        sa.UniqueConstraint("owner_id", name=op.f("uq_host_applications_owner_id")),
    )
    op.create_index(
        op.f("ix_host_applications_status"),
        "host_applications",
        ["status"],
        unique=False,
    )

    op.create_table(
        "verification_documents",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("application_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("owner_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("doc_type", sa.String(length=64), nullable=False),
        sa.Column("storage_key", sa.String(length=255), nullable=False),
        sa.Column("content_type", sa.String(length=64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=32), server_default="uploaded", nullable=False),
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
            "doc_type IN ('government_id', 'property_proof', 'business_license', 'other')",
            name=op.f("ck_verification_documents_doc_type"),
        ),
        sa.CheckConstraint(
            "content_type IN ('application/pdf', 'image/jpeg', 'image/png')",
            name=op.f("ck_verification_documents_content_type"),
        ),
        sa.CheckConstraint(
            "size_bytes > 0 AND size_bytes <= 5242880",
            name=op.f("ck_verification_documents_size_bytes"),
        ),
        sa.CheckConstraint(
            "status IN ('uploaded', 'verified', 'rejected')",
            name=op.f("ck_verification_documents_status"),
        ),
        sa.ForeignKeyConstraint(
            ["application_id"],
            ["host_applications.id"],
            name=op.f("fk_verification_documents_application_id_host_applications"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["users.id"],
            name=op.f("fk_verification_documents_owner_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_verification_documents")),
        sa.UniqueConstraint("storage_key", name=op.f("uq_verification_documents_storage_key")),
    )
    op.create_index(
        op.f("ix_verification_documents_application_id"),
        "verification_documents",
        ["application_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_verification_documents_owner_id"),
        "verification_documents",
        ["owner_id"],
        unique=False,
    )

    op.execute("""
        CREATE FUNCTION public.dormiostay_protect_host_application_review_columns() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        BEGIN
          IF TG_OP = 'INSERT' THEN
            IF current_setting('app.role', true) NOT IN ('admin', 'system') THEN
              IF NEW.owner_id IS DISTINCT FROM public.dormiostay_current_user_id()
                OR NEW.status IS DISTINCT FROM 'draft'
                OR NEW.submitted_at IS NOT NULL
                OR NEW.review_notes IS NOT NULL
                OR NEW.reviewed_by IS NOT NULL
                OR NEW.reviewed_at IS NOT NULL
              THEN
                RAISE EXCEPTION 'Protected host application columns' USING ERRCODE = '42501';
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
                NEW.review_notes IS DISTINCT FROM OLD.review_notes
                OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
                OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
                OR NEW.status = 'approved'
                OR (NEW.status = 'needs_info' AND OLD.status <> 'needs_info')
                OR NEW.status = 'rejected'
                OR (NEW.status <> 'submitted'
                    AND NEW.submitted_at IS DISTINCT FROM OLD.submitted_at)
                OR (NEW.status = 'submitted' AND (NEW.submitted_at IS NULL OR NOT EXISTS (
                  SELECT 1 FROM public.verification_documents d
                  WHERE d.application_id = NEW.id AND d.status <> 'rejected'
                )))
              )
            ) THEN
            RAISE EXCEPTION 'Protected host application columns' USING ERRCODE = '42501';
          END IF;
          RETURN NEW;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER protect_host_application_review_columns
        BEFORE INSERT OR UPDATE ON public.host_applications
        FOR EACH ROW
        EXECUTE FUNCTION public.dormiostay_protect_host_application_review_columns()
    """)

    op.execute("ALTER TABLE public.host_applications ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.host_applications FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY host_applications_select ON public.host_applications "
        f"FOR SELECT USING ({_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND owner_id = {_UID}))"
    )
    op.execute(
        f"CREATE POLICY host_applications_insert ON public.host_applications "
        f"FOR INSERT WITH CHECK ({_SYSTEM} OR ({_OWNER} AND owner_id = {_UID} "
        f"AND status = 'draft' AND submitted_at IS NULL "
        f"AND review_notes IS NULL AND reviewed_by IS NULL AND reviewed_at IS NULL))"
    )
    op.execute(
        f"CREATE POLICY host_applications_update ON public.host_applications FOR UPDATE "
        f"USING ({_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND owner_id = {_UID} "
        f"AND status IN ('draft', 'needs_info', 'rejected'))) "
        f"WITH CHECK ({_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND owner_id = {_UID} "
        f"AND status IN ('draft', 'needs_info', 'submitted')))"
    )

    op.execute("ALTER TABLE public.verification_documents ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.verification_documents FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY verification_documents_select ON public.verification_documents "
        f"FOR SELECT USING ({_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND owner_id = {_UID}))"
    )
    op.execute(
        f"CREATE POLICY verification_documents_insert ON public.verification_documents "
        f"FOR INSERT WITH CHECK ({_SYSTEM} OR ({_OWNER} AND owner_id = {_UID} "
        f"AND storage_key ~ ('^host-applications/' || owner_id::text "
        f"|| '/[0-9a-f]{{8}}(-[0-9a-f]{{4}}){{3}}-[0-9a-f]{{12}}[.](pdf|jpg|png)$') "
        f"AND status = 'uploaded' AND EXISTS ("
        f"SELECT 1 FROM public.host_applications ha "
        f"WHERE ha.id = application_id AND ha.owner_id = {_UID} "
        f"AND ha.status IN ('draft', 'needs_info', 'rejected') FOR SHARE)))"
    )


def downgrade() -> None:
    op.execute(
        "DROP POLICY IF EXISTS verification_documents_insert ON public.verification_documents"
    )
    op.execute(
        "DROP POLICY IF EXISTS verification_documents_select ON public.verification_documents"
    )
    op.execute("DROP POLICY IF EXISTS host_applications_update ON public.host_applications")
    op.execute("DROP POLICY IF EXISTS host_applications_insert ON public.host_applications")
    op.execute("DROP POLICY IF EXISTS host_applications_select ON public.host_applications")
    op.execute(
        "DROP TRIGGER IF EXISTS protect_host_application_review_columns ON public.host_applications"
    )
    op.execute(
        "DROP FUNCTION IF EXISTS public.dormiostay_protect_host_application_review_columns()"
    )
    op.drop_index(op.f("ix_verification_documents_owner_id"), table_name="verification_documents")
    op.drop_index(
        op.f("ix_verification_documents_application_id"), table_name="verification_documents"
    )
    op.drop_table("verification_documents")
    op.drop_index(op.f("ix_host_applications_status"), table_name="host_applications")
    op.drop_table("host_applications")
