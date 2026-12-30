"""Add visit-gated property_reviews table with RLS, owner replies, and review reporting.

Security model (transaction-local identity, Security document section 4.3):
- `property_reviews`:
  - SELECT: Admin and `system` read all rows; any role (including `guest`) reads `published`,
    non-deleted reviews on publicly visible approved listings with an eligible owner; a Tenant
    also reads their own review (even if hidden or soft-deleted); an Owner also reads `published`,
    non-deleted reviews on their own listings.
  - INSERT: only a live, active, email-verified Tenant for self, on a publicly visible listing
    they do not own, referencing a visit they confirmed as completed for that property.
    A partial unique index enforces one live review per visit, including hidden reviews.
  - UPDATE: guarded by `dormiostay_protect_property_review_columns` trigger:
    - Tenant updates only rating, sub-ratings, comment, deleted_at, updated_at on their own
      non-hidden review.
    - Owner updates only owner_reply, owner_replied_at, updated_at on a published, non-deleted
      review belonging to their own listing.
    - Admin updates only status, the author-facing moderation reason and updated_at.
  - DELETE: nobody (soft-delete via `deleted_at`).
- `dormiostay_review_author_names(uuid[])`: SECURITY DEFINER helper returning only `full_name`
  for reviews the caller may see, so the API can render privacy-safe display names (`First L.`)
  and initials without granting direct read access to `user_profiles`.
- `reports` and `moderation_actions`: extended with `target_type = 'review'` and actions
  `hide_review` / `restore_review`.
- Runtime grants are applied separately (CI and hosted, never by this migration).
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0018_property_reviews"
down_revision = "0017_listing_daily_views"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_ADMIN = f"({_ROLE} = 'admin' AND {_UID} IS NOT NULL)"
_TENANT = f"({_ROLE} = 'tenant' AND {_UID} IS NOT NULL)"
_OWNER = f"({_ROLE} = 'owner' AND {_UID} IS NOT NULL)"
_SYSTEM = f"({_ROLE} = 'system' AND current_setting('app.user_id', true) = '')"

_LIVE_VERIFIED_TENANT = (
    "EXISTS (SELECT 1 FROM public.users u WHERE u.id = property_reviews.tenant_id "
    "AND u.role = 'tenant' AND u.status = 'active' AND u.email_verified_at IS NOT NULL)"
)
_PUBLIC_LISTING = (
    "EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_reviews.property_id "
    "AND p.status = 'approved' AND p.owner_id IS DISTINCT FROM property_reviews.tenant_id "
    "AND public.dormiostay_is_eligible_owner(p.owner_id) IS TRUE)"
)
_PUBLIC_LISTING_ANY_VIEWER = (
    "EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_reviews.property_id "
    "AND p.status = 'approved' AND public.dormiostay_is_eligible_owner(p.owner_id) IS TRUE)"
)
_QUALIFYING_VISIT = (
    "EXISTS (SELECT 1 FROM public.visits v WHERE v.id = property_reviews.visit_request_id "
    "AND v.property_id = property_reviews.property_id "
    "AND v.tenant_id = property_reviews.tenant_id "
    "AND v.status = 'completed' AND v.tenant_confirmed_completed_at IS NOT NULL)"
)
_IS_REVIEW_OWNER = (
    f"({_OWNER} AND EXISTS (SELECT 1 FROM public.properties p "
    f"WHERE p.id = property_reviews.property_id AND p.owner_id = {_UID}))"
)
_IS_REVIEW_TENANT = f"({_TENANT} AND property_reviews.tenant_id = {_UID})"

_LISTING_REASONS = (
    "'inaccurate_details', 'fake_or_scam', 'wrong_price_or_availability', 'unsafe', "
    "'inappropriate_content', 'other'"
)
_USER_REASONS = "'harassment', 'fraud', 'no_show_or_misconduct', 'other'"
_REVIEW_REASONS = "'inappropriate_content', 'fake_or_scam', 'harassment', 'unsafe', 'other'"

_REPORTER = f"({_ROLE} IN ('tenant', 'owner') AND {_UID} IS NOT NULL AND reporter_id = {_UID})"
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
_REPORTABLE_REVIEW = (
    "(reports.target_type = 'review' AND EXISTS (SELECT 1 FROM public.property_reviews pr "
    "JOIN public.properties p ON p.id = pr.property_id "
    "WHERE pr.id = reports.target_id AND pr.status = 'published' AND pr.deleted_at IS NULL "
    f"AND pr.tenant_id IS DISTINCT FROM {_UID} "
    "AND p.status = 'approved' AND public.dormiostay_is_eligible_owner(p.owner_id) IS TRUE))"
)


def upgrade() -> None:
    op.create_table(
        "property_reviews",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("property_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("visit_request_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("rating", sa.SmallInteger(), nullable=False),
        sa.Column("cleanliness_rating", sa.SmallInteger(), nullable=True),
        sa.Column("food_rating", sa.SmallInteger(), nullable=True),
        sa.Column("wifi_power_rating", sa.SmallInteger(), nullable=True),
        sa.Column("safety_rating", sa.SmallInteger(), nullable=True),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column("owner_reply", sa.Text(), nullable=True),
        sa.Column("owner_replied_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.Text(), server_default="published", nullable=False),
        sa.Column("moderation_reason", sa.Text(), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint("rating BETWEEN 1 AND 5", name=op.f("ck_property_reviews_rating")),
        sa.CheckConstraint(
            "cleanliness_rating IS NULL OR cleanliness_rating BETWEEN 1 AND 5",
            name=op.f("ck_property_reviews_cleanliness_rating"),
        ),
        sa.CheckConstraint(
            "food_rating IS NULL OR food_rating BETWEEN 1 AND 5",
            name=op.f("ck_property_reviews_food_rating"),
        ),
        sa.CheckConstraint(
            "wifi_power_rating IS NULL OR wifi_power_rating BETWEEN 1 AND 5",
            name=op.f("ck_property_reviews_wifi_power_rating"),
        ),
        sa.CheckConstraint(
            "safety_rating IS NULL OR safety_rating BETWEEN 1 AND 5",
            name=op.f("ck_property_reviews_safety_rating"),
        ),
        sa.CheckConstraint(
            "comment IS NULL OR char_length(comment) <= 500",
            name=op.f("ck_property_reviews_comment_length"),
        ),
        sa.CheckConstraint(
            "owner_reply IS NULL OR char_length(owner_reply) <= 500",
            name=op.f("ck_property_reviews_owner_reply_length"),
        ),
        sa.CheckConstraint(
            "(owner_reply IS NULL) = (owner_replied_at IS NULL)",
            name=op.f("ck_property_reviews_owner_reply_pair"),
        ),
        sa.CheckConstraint(
            "status IN ('published', 'hidden')",
            name=op.f("ck_property_reviews_status"),
        ),
        sa.ForeignKeyConstraint(
            ["property_id"],
            ["properties.id"],
            name=op.f("fk_property_reviews_property_id_properties"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"],
            ["users.id"],
            name=op.f("fk_property_reviews_tenant_id_users"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["visit_request_id"],
            ["visits.id"],
            name=op.f("fk_property_reviews_visit_request_id_visits"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_property_reviews")),
    )
    op.create_index(
        "uq_property_reviews_live_visit",
        "property_reviews",
        ["visit_request_id"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_property_reviews_property_status_created_at",
        "property_reviews",
        ["property_id", "status", sa.text("created_at DESC")],
    )

    op.execute("""
        CREATE FUNCTION public.dormiostay_protect_property_review_columns() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        DECLARE
          v_role text := current_setting('app.role', true);
          v_uid uuid := public.dormiostay_current_user_id();
        BEGIN
          IF v_role = 'system' THEN
            RETURN NEW;
          END IF;

          IF TG_OP = 'INSERT' THEN
            IF v_role IS DISTINCT FROM 'tenant'
              OR NEW.tenant_id IS DISTINCT FROM v_uid
              OR NEW.status IS DISTINCT FROM 'published'
              OR NEW.owner_reply IS NOT NULL
              OR NEW.owner_replied_at IS NOT NULL
              OR NEW.moderation_reason IS NOT NULL
              OR NEW.deleted_at IS NOT NULL
            THEN
              RAISE EXCEPTION 'Protected property review insert columns' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
          END IF;

          IF NEW.id IS DISTINCT FROM OLD.id
            OR NEW.property_id IS DISTINCT FROM OLD.property_id
            OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
            OR NEW.visit_request_id IS DISTINCT FROM OLD.visit_request_id
            OR NEW.created_at IS DISTINCT FROM OLD.created_at
          THEN
            RAISE EXCEPTION 'Immutable property review columns' USING ERRCODE = '42501';
          END IF;

          IF OLD.deleted_at IS NOT NULL OR
             (v_role <> 'admin' AND NEW.moderation_reason IS DISTINCT FROM OLD.moderation_reason)
          THEN
            RAISE EXCEPTION 'Protected review history' USING ERRCODE = '42501';
          END IF;
          IF v_role = 'tenant' THEN
            IF OLD.tenant_id IS DISTINCT FROM v_uid
              OR OLD.status = 'hidden'
              OR (NEW.deleted_at IS NULL AND NOT EXISTS (
                SELECT 1 FROM public.users u WHERE u.id = v_uid AND u.role = 'tenant'
                  AND u.status = 'active' AND u.email_verified_at IS NOT NULL
              ))
              OR NEW.status IS DISTINCT FROM OLD.status
              OR NEW.owner_reply IS DISTINCT FROM OLD.owner_reply
              OR NEW.owner_replied_at IS DISTINCT FROM OLD.owner_replied_at
            THEN
              RAISE EXCEPTION 'Protected property review tenant update' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
          END IF;

          IF v_role = 'owner' THEN
            IF OLD.status IS DISTINCT FROM 'published'
              OR OLD.deleted_at IS NOT NULL
              OR (NEW.owner_reply IS NOT NULL AND (
                public.dormiostay_is_eligible_owner(v_uid) IS NOT TRUE OR NOT EXISTS (
                  SELECT 1 FROM public.users u WHERE u.id = v_uid AND u.role = 'owner'
                    AND u.status = 'active' AND u.email_verified_at IS NOT NULL
                )))
              OR NEW.rating IS DISTINCT FROM OLD.rating
              OR NEW.cleanliness_rating IS DISTINCT FROM OLD.cleanliness_rating
              OR NEW.food_rating IS DISTINCT FROM OLD.food_rating
              OR NEW.wifi_power_rating IS DISTINCT FROM OLD.wifi_power_rating
              OR NEW.safety_rating IS DISTINCT FROM OLD.safety_rating
              OR NEW.comment IS DISTINCT FROM OLD.comment
              OR NEW.status IS DISTINCT FROM OLD.status
              OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
            THEN
              RAISE EXCEPTION 'Protected property review owner update' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
          END IF;

          IF v_role = 'admin' THEN
            IF (to_jsonb(NEW) - 'status' - 'moderation_reason' - 'updated_at')
              IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'moderation_reason' - 'updated_at')
            THEN
              RAISE EXCEPTION 'Protected property review admin update' USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
          END IF;

          RAISE EXCEPTION 'Protected property review update' USING ERRCODE = '42501';
        END
        $$
    """)
    op.execute(
        "REVOKE ALL ON FUNCTION public.dormiostay_protect_property_review_columns() FROM PUBLIC"
    )
    op.execute("""
        CREATE TRIGGER protect_property_review_columns
        BEFORE INSERT OR UPDATE ON public.property_reviews
        FOR EACH ROW
        EXECUTE FUNCTION public.dormiostay_protect_property_review_columns()
    """)

    # Privacy-safe author lookup: returns only full_name for reviews the caller may see.
    op.execute(
        """
        CREATE FUNCTION public.dormiostay_review_author_names(target_review_ids uuid[])
        RETURNS TABLE(review_id uuid, full_name text)
        LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
        AS $$
        DECLARE
          caller_role text := current_setting('app.role', true);
          caller_user text := coalesce(current_setting('app.user_id', true), '');
          caller_id uuid := public.dormiostay_current_user_id();
        BEGIN
          IF target_review_ids IS NULL OR array_length(target_review_ids, 1) IS NULL THEN
            RETURN;
          END IF;
          PERFORM set_config('app.role', 'system', true), set_config('app.user_id', '', true);
          RETURN QUERY
          SELECT pr.id AS review_id, up.full_name
          FROM public.property_reviews pr
          JOIN public.properties p ON p.id = pr.property_id
          LEFT JOIN public.user_profiles up ON up.user_id = pr.tenant_id
          WHERE pr.id = ANY(target_review_ids)
            AND (
              (caller_role = 'admin' AND caller_id IS NOT NULL)
              OR (caller_role = 'tenant' AND caller_id IS NOT NULL AND pr.tenant_id = caller_id)
              OR (
                pr.status = 'published'
                AND pr.deleted_at IS NULL
                AND (
                  (p.status = 'approved' AND """
        """public.dormiostay_is_eligible_owner(p.owner_id) IS TRUE)
                  OR (caller_role = 'owner' AND caller_id IS NOT NULL AND p.owner_id = caller_id)
                )
              )
            );
          PERFORM set_config('app.role', coalesce(caller_role, ''), true),
                  set_config('app.user_id', caller_user, true);
        END
        $$
    """
    )
    op.execute("REVOKE ALL ON FUNCTION public.dormiostay_review_author_names(uuid[]) FROM PUBLIC")

    op.execute("REVOKE ALL ON TABLE public.property_reviews FROM PUBLIC")
    op.execute("ALTER TABLE public.property_reviews ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.property_reviews FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY property_reviews_select ON public.property_reviews FOR SELECT USING ("
        f"{_SYSTEM} OR {_ADMIN} OR {_IS_REVIEW_TENANT} "
        f"OR (property_reviews.status = 'published' AND property_reviews.deleted_at IS NULL "
        f"AND ({_PUBLIC_LISTING_ANY_VIEWER} OR {_IS_REVIEW_OWNER})))"
    )
    op.execute(
        "CREATE POLICY property_reviews_insert ON public.property_reviews FOR INSERT WITH CHECK ("
        f"{_IS_REVIEW_TENANT} AND {_LIVE_VERIFIED_TENANT} AND {_PUBLIC_LISTING} "
        f"AND {_QUALIFYING_VISIT} AND property_reviews.status = 'published' "
        "AND property_reviews.deleted_at IS NULL "
        "AND property_reviews.owner_reply IS NULL "
        "AND property_reviews.owner_replied_at IS NULL)"
    )
    op.execute(
        "CREATE POLICY property_reviews_update ON public.property_reviews FOR UPDATE "
        f"USING ({_SYSTEM} OR {_ADMIN} OR {_IS_REVIEW_TENANT} OR {_IS_REVIEW_OWNER}) "
        f"WITH CHECK ({_SYSTEM} OR {_ADMIN} OR {_IS_REVIEW_TENANT} OR {_IS_REVIEW_OWNER})"
    )

    # Extend existing reports and moderation_actions for review reporting and hide/restore.
    op.drop_constraint(op.f("ck_reports_target"), "reports", type_="check")
    op.create_check_constraint(
        op.f("ck_reports_target"), "reports", "target_type IN ('listing', 'user', 'review')"
    )
    op.drop_constraint(op.f("ck_reports_reason"), "reports", type_="check")
    op.create_check_constraint(
        op.f("ck_reports_reason"),
        "reports",
        f"(target_type = 'listing' AND reason IN ({_LISTING_REASONS})) "
        f"OR (target_type = 'user' AND reason IN ({_USER_REASONS})) "
        f"OR (target_type = 'review' AND reason IN ({_REVIEW_REASONS}))",
    )
    op.execute("DROP POLICY reports_insert ON public.reports")
    op.execute(
        "CREATE POLICY reports_insert ON public.reports FOR INSERT WITH CHECK ("
        f"{_REPORTER} AND status = 'pending' AND review_version = 1 AND {_LIVE_REPORTER} "
        f"AND ({_REPORTABLE_LISTING} OR {_REPORTABLE_USER} OR {_REPORTABLE_REVIEW}))"
    )

    op.drop_constraint(op.f("ck_moderation_actions_target"), "moderation_actions", type_="check")
    op.create_check_constraint(
        op.f("ck_moderation_actions_target"),
        "moderation_actions",
        "target_type IN ('listing', 'user', 'review')",
    )
    op.drop_constraint(op.f("ck_moderation_actions_action"), "moderation_actions", type_="check")
    op.create_check_constraint(
        op.f("ck_moderation_actions_action"),
        "moderation_actions",
        "action IN ('investigate', 'require_action', 'resolve', 'dismiss', 'hide_listing', "
        "'suspend_user', 'restore_listing', 'reactivate_user', 'hide_review', 'restore_review')",
    )
    op.drop_constraint(
        op.f("ck_moderation_actions_recorded_reason"), "moderation_actions", type_="check"
    )
    op.create_check_constraint(
        op.f("ck_moderation_actions_recorded_reason"),
        "moderation_actions",
        "(report_id IS NULL OR internal_note IS NOT NULL) "
        "AND coalesce(btrim(internal_note), btrim(user_facing_reason), '') <> '' "
        "AND (action NOT IN ('hide_listing', 'suspend_user', 'restore_listing', "
        "'reactivate_user', 'hide_review', 'restore_review') "
        "OR user_facing_reason IS NOT NULL)",
    )


def downgrade() -> None:
    op.execute("""
        LOCK TABLE public.reports, public.moderation_actions IN SHARE ROW EXCLUSIVE MODE
    """)
    try:
        op.execute("""
            DO $$
            DECLARE
              prior_role text := current_setting('app.role', true);
              prior_id text := current_setting('app.user_id', true);
            BEGIN
              -- Forced RLS requires admin context to see all history, even for the migration owner.
              PERFORM set_config('app.role','admin',true),
                      set_config('app.user_id',gen_random_uuid()::text,true);
              IF EXISTS (SELECT FROM public.reports WHERE target_type = 'review')
                OR EXISTS (SELECT FROM public.moderation_actions WHERE target_type = 'review'
                           OR action IN ('hide_review', 'restore_review'))
              THEN
                RAISE EXCEPTION 'Cannot downgrade 0018 with review report or moderation history'
                  USING ERRCODE = 'DS018';
              END IF;
              PERFORM set_config('app.role',coalesce(prior_role,''),true),
                      set_config('app.user_id',coalesce(prior_id,''),true);
            END $$
        """)
    except sa.exc.DBAPIError as error:
        if getattr(error.orig, "sqlstate", None) == "DS018":
            # The migration runner suppresses raw provider errors. Surface only this fixed text.
            raise SystemExit(
                "Cannot downgrade 0018 with review report or moderation history."
            ) from None
        raise
    op.drop_constraint(
        op.f("ck_moderation_actions_recorded_reason"), "moderation_actions", type_="check"
    )
    op.create_check_constraint(
        op.f("ck_moderation_actions_recorded_reason"),
        "moderation_actions",
        "(report_id IS NULL OR internal_note IS NOT NULL) "
        "AND coalesce(btrim(internal_note), btrim(user_facing_reason), '') <> '' "
        "AND (action NOT IN ('hide_listing', 'suspend_user', 'restore_listing', "
        "'reactivate_user') OR user_facing_reason IS NOT NULL)",
    )
    op.drop_constraint(op.f("ck_moderation_actions_action"), "moderation_actions", type_="check")
    op.create_check_constraint(
        op.f("ck_moderation_actions_action"),
        "moderation_actions",
        "action IN ('investigate', 'require_action', 'resolve', 'dismiss', 'hide_listing', "
        "'suspend_user', 'restore_listing', 'reactivate_user')",
    )
    op.drop_constraint(op.f("ck_moderation_actions_target"), "moderation_actions", type_="check")
    op.create_check_constraint(
        op.f("ck_moderation_actions_target"),
        "moderation_actions",
        "target_type IN ('listing', 'user')",
    )
    op.execute("DROP POLICY reports_insert ON public.reports")
    op.execute(
        "CREATE POLICY reports_insert ON public.reports FOR INSERT WITH CHECK ("
        f"{_REPORTER} AND status = 'pending' AND review_version = 1 AND {_LIVE_REPORTER} "
        f"AND ({_REPORTABLE_LISTING} OR {_REPORTABLE_USER}))"
    )
    op.drop_constraint(op.f("ck_reports_reason"), "reports", type_="check")
    op.create_check_constraint(
        op.f("ck_reports_reason"),
        "reports",
        f"(target_type = 'listing' AND reason IN ({_LISTING_REASONS})) "
        f"OR (target_type = 'user' AND reason IN ({_USER_REASONS}))",
    )
    op.drop_constraint(op.f("ck_reports_target"), "reports", type_="check")
    op.create_check_constraint(
        op.f("ck_reports_target"), "reports", "target_type IN ('listing', 'user')"
    )
    op.execute("DROP TABLE IF EXISTS public.property_reviews")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_review_author_names(uuid[])")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_protect_property_review_columns()")
