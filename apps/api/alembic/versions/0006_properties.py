"""Add T-18 properties, locations, rooms, images, and amenities with RLS and column protection."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0006_properties"
down_revision = "0005_host_applications"
branch_labels = None
depends_on = None

_ROLE = "current_setting('app.role', true)"
_UID = "public.dormiostay_current_user_id()"
_EMPTY = "current_setting('app.user_id', true) = ''"
_SYSTEM = f"({_ROLE} = 'system' AND {_EMPTY})"
_ADMIN = f"({_ROLE} = 'admin' AND {_UID} IS NOT NULL)"
_OWNER = f"({_ROLE} = 'owner' AND {_UID} IS NOT NULL)"
_MEMBER = f"({_ROLE} IN ('tenant', 'owner', 'account', 'admin') AND {_UID} IS NOT NULL)"
_PUBLIC_READER = f"(({_ROLE} = 'guest' AND {_EMPTY}) OR {_MEMBER})"
_ELIGIBLE = "public.dormiostay_is_eligible_owner(owner_id)"

_PARENT_READABLE = (
    "EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id AND ("
    f"({_OWNER} AND p.owner_id = {_UID}) OR "
    f"(p.status = 'approved' AND {_PUBLIC_READER} AND "
    "public.dormiostay_is_eligible_owner(p.owner_id))"
    "))"
)
_PARENT_WRITABLE = (
    "EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id "
    f"AND p.owner_id = {_UID} "
    "AND p.status IN ('draft', 'changes_requested', 'rejected') "
    "AND public.dormiostay_is_eligible_owner(p.owner_id))"
)


def upgrade() -> None:
    op.create_table(
        "properties",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("owner_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("category_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("gender_policy", sa.Text(), nullable=True),
        sa.Column("food_policy", sa.Text(), nullable=True),
        sa.Column("visitor_policy", sa.Text(), nullable=True),
        sa.Column("curfew_time", sa.Text(), nullable=True),
        sa.Column("smoking_policy", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), server_default=sa.text("'draft'"), nullable=False),
        sa.Column(
            "verification_status",
            sa.Text(),
            server_default=sa.text("'unverified'"),
            nullable=False,
        ),
        sa.Column("verified_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_availability_update_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("view_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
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
            "char_length(btrim(name)) BETWEEN 3 AND 160",
            name=op.f("ck_properties_name_length"),
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'pending_review', 'changes_requested', 'approved', "
            "'rejected', 'suspended', 'archived')",
            name=op.f("ck_properties_status"),
        ),
        sa.CheckConstraint(
            "verification_status IN ('unverified', 'verified')",
            name=op.f("ck_properties_verification_status"),
        ),
        sa.CheckConstraint(
            "gender_policy IS NULL OR gender_policy IN ('boys', 'girls', 'coed')",
            name=op.f("ck_properties_gender_policy"),
        ),
        sa.CheckConstraint(
            "food_policy IS NULL OR food_policy IN ('included', 'optional', 'not_provided')",
            name=op.f("ck_properties_food_policy"),
        ),
        sa.CheckConstraint(
            "visitor_policy IS NULL OR visitor_policy IN "
            "('allowed_daytime', 'restricted', 'not_allowed')",
            name=op.f("ck_properties_visitor_policy"),
        ),
        sa.CheckConstraint(
            "smoking_policy IS NULL OR smoking_policy IN "
            "('allowed', 'designated_area', 'not_allowed')",
            name=op.f("ck_properties_smoking_policy"),
        ),
        sa.CheckConstraint("view_count >= 0", name=op.f("ck_properties_view_count")),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["users.id"],
            name=op.f("fk_properties_owner_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["category_id"],
            ["property_categories.id"],
            name=op.f("fk_properties_category_id_property_categories"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["verified_by"],
            ["users.id"],
            name=op.f("fk_properties_verified_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_properties")),
        sa.UniqueConstraint("slug", name=op.f("uq_properties_slug")),
    )
    op.create_index(op.f("ix_properties_owner_id"), "properties", ["owner_id"], unique=False)
    op.create_index(op.f("ix_properties_category_id"), "properties", ["category_id"], unique=False)
    op.create_index(
        "ix_properties_status_published_at",
        "properties",
        ["status", "published_at"],
        unique=False,
    )

    op.create_table(
        "property_locations",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("property_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("private_full_address", sa.Text(), nullable=False),
        sa.Column("public_address_text", sa.Text(), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("public_latitude", sa.Float(), nullable=False),
        sa.Column("public_longitude", sa.Float(), nullable=False),
        sa.Column(
            "show_exact_location",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column("landmark", sa.Text(), nullable=True),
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
            "strpos(lower(regexp_replace(public_address_text, '[[:space:]]+', ' ', 'g')), "
            "lower(btrim(regexp_replace(private_full_address, '[[:space:]]+', ' ', 'g')))) = "
            "0 AND strpos(lower(regexp_replace(coalesce(landmark, ''), '[[:space:]]+', ' ', "
            "'g')), lower(btrim(regexp_replace(private_full_address, '[[:space:]]+', ' ', "
            "'g')))) = 0 ",
            name=op.f("ck_property_locations_public_address"),
        ),
        sa.CheckConstraint(
            "(show_exact_location AND public_latitude = latitude AND public_longitude = "
            "longitude) OR (NOT show_exact_location AND (sin(radians(public_latitude - "
            "latitude) / 2)^2 + cos(radians(latitude)) * cos(radians(public_latitude)) * "
            "sin(radians(public_longitude - longitude) / 2)^2) >= sin(radians(0.000999) / "
            "2)^2) ",
            name=op.f("ck_property_locations_public_pin"),
        ),
        sa.CheckConstraint(
            "latitude BETWEEN -90 AND 90", name=op.f("ck_property_locations_latitude")
        ),
        sa.CheckConstraint(
            "longitude BETWEEN -180 AND 180", name=op.f("ck_property_locations_longitude")
        ),
        sa.CheckConstraint(
            "public_latitude BETWEEN -90 AND 90",
            name=op.f("ck_property_locations_public_latitude"),
        ),
        sa.CheckConstraint(
            "public_longitude BETWEEN -180 AND 180",
            name=op.f("ck_property_locations_public_longitude"),
        ),
        sa.ForeignKeyConstraint(
            ["property_id"],
            ["properties.id"],
            name=op.f("fk_property_locations_property_id_properties"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["location_id"],
            ["locations.id"],
            name=op.f("fk_property_locations_location_id_locations"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_property_locations")),
        sa.UniqueConstraint("property_id", name=op.f("uq_property_locations_property_id")),
    )
    op.create_index(
        op.f("ix_property_locations_location_id"),
        "property_locations",
        ["location_id"],
        unique=False,
    )
    op.create_index(
        "ix_property_locations_public_coords",
        "property_locations",
        ["public_latitude", "public_longitude"],
        unique=False,
    )

    op.create_table(
        "room_configurations",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("property_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("sharing_type", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("monthly_rent", sa.Integer(), nullable=False),
        sa.Column("security_deposit", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("additional_charges", sa.Text(), nullable=True),
        sa.Column("total_beds", sa.Integer(), nullable=False),
        sa.Column("available_beds", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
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
            "sharing_type IN ('single', 'double', 'triple', 'four')",
            name=op.f("ck_room_configurations_sharing_type"),
        ),
        sa.CheckConstraint("monthly_rent > 0", name=op.f("ck_room_configurations_monthly_rent")),
        sa.CheckConstraint(
            "security_deposit >= 0", name=op.f("ck_room_configurations_security_deposit")
        ),
        sa.CheckConstraint("total_beds > 0", name=op.f("ck_room_configurations_total_beds")),
        sa.CheckConstraint(
            "available_beds >= 0 AND available_beds <= total_beds",
            name=op.f("ck_room_configurations_available_beds"),
        ),
        sa.ForeignKeyConstraint(
            ["property_id"],
            ["properties.id"],
            name=op.f("fk_room_configurations_property_id_properties"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_room_configurations")),
    )
    op.create_index(
        op.f("ix_room_configurations_property_id"),
        "room_configurations",
        ["property_id"],
        unique=False,
    )
    op.create_index(
        "ix_room_configurations_search",
        "room_configurations",
        ["property_id", "monthly_rent", "sharing_type", "available_beds"],
        unique=False,
    )

    op.create_table(
        "property_images",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("property_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("cloudinary_public_id", sa.Text(), nullable=False),
        sa.Column("url", sa.Text(), nullable=False),
        sa.Column("alt_text", sa.Text(), nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("is_cover", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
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
        sa.CheckConstraint("sort_order >= 0", name=op.f("ck_property_images_sort_order")),
        sa.ForeignKeyConstraint(
            ["property_id"],
            ["properties.id"],
            name=op.f("fk_property_images_property_id_properties"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_property_images")),
    )
    op.create_index(
        op.f("ix_property_images_property_id"),
        "property_images",
        ["property_id"],
        unique=False,
    )
    op.create_index(
        "uq_property_images_cover",
        "property_images",
        ["property_id"],
        unique=True,
        postgresql_where=sa.text("is_cover AND is_active"),
    )

    op.create_table(
        "property_amenities",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("property_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("amenity_id", postgresql.UUID(as_uuid=True), nullable=False),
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
        sa.ForeignKeyConstraint(
            ["property_id"],
            ["properties.id"],
            name=op.f("fk_property_amenities_property_id_properties"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["amenity_id"],
            ["amenities.id"],
            name=op.f("fk_property_amenities_amenity_id_amenities"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_property_amenities")),
        sa.UniqueConstraint(
            "property_id",
            "amenity_id",
            name=op.f("uq_property_amenities_property_id_amenity_id"),
        ),
    )
    op.create_index(
        op.f("ix_property_amenities_property_id"),
        "property_amenities",
        ["property_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_property_amenities_amenity_id"),
        "property_amenities",
        ["amenity_id"],
        unique=False,
    )

    # Security-definer boolean predicate so guest/tenant RLS checks owner eligibility
    # without exposing users or host_applications rows.
    op.execute("""
        CREATE FUNCTION public.dormiostay_lookup_owner_eligibility(target_owner_id uuid)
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

    op.execute(
        "REVOKE ALL ON FUNCTION public.dormiostay_lookup_owner_eligibility(uuid) FROM PUBLIC"
    )
    op.execute(f"""
        CREATE FUNCTION public.dormiostay_is_eligible_owner(target_owner_id uuid) RETURNS boolean
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
          SELECT CASE WHEN {_PUBLIC_READER} OR {_SYSTEM}
                      THEN public.dormiostay_lookup_owner_eligibility(target_owner_id)
                      ELSE false END
        $$
    """)

    op.execute(f"""
        CREATE FUNCTION public.dormiostay_public_location(target_property_id uuid)
        RETURNS TABLE(location_id uuid, public_address_text text, public_latitude float8,
                      public_longitude float8, landmark text)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
          SELECT l.location_id, l.public_address_text, l.public_latitude, l.public_longitude,
                 l.landmark
          FROM public.property_locations l JOIN public.properties p ON p.id = l.property_id
          WHERE p.id = target_property_id AND p.status = 'approved'
            AND {_PUBLIC_READER} AND public.dormiostay_is_eligible_owner(p.owner_id)
        $$
    """)
    for routine in ("dormiostay_is_eligible_owner(uuid)", "dormiostay_public_location(uuid)"):
        op.execute(f"REVOKE ALL ON FUNCTION public.{routine} FROM PUBLIC")

    op.execute("""
        CREATE FUNCTION public.dormiostay_protect_property_columns() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        BEGIN
          IF TG_OP = 'INSERT' THEN
            IF current_setting('app.role', true) NOT IN ('admin', 'system') THEN
              IF NEW.owner_id IS DISTINCT FROM public.dormiostay_current_user_id()
                OR NEW.status IS DISTINCT FROM 'draft'
                OR NEW.verification_status IS DISTINCT FROM 'unverified'
                OR NEW.verified_by IS NOT NULL
                OR NEW.verified_at IS NOT NULL
                OR NEW.published_at IS NOT NULL
                OR NEW.view_count IS DISTINCT FROM 0
              THEN
                RAISE EXCEPTION 'Protected property columns' USING ERRCODE = '42501';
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
                OLD.status NOT IN ('draft', 'changes_requested', 'rejected')
                OR NEW.status IS DISTINCT FROM OLD.status
                OR NEW.verification_status IS DISTINCT FROM OLD.verification_status
                OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
                OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
                OR NEW.published_at IS DISTINCT FROM OLD.published_at
                OR NEW.view_count IS DISTINCT FROM OLD.view_count
              )
            ) THEN
            RAISE EXCEPTION 'Protected property columns' USING ERRCODE = '42501';
          END IF;
          RETURN NEW;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER protect_property_columns
        BEFORE INSERT OR UPDATE ON public.properties
        FOR EACH ROW
        EXECUTE FUNCTION public.dormiostay_protect_property_columns()
    """)

    op.execute("""
        CREATE FUNCTION public.dormiostay_protect_property_child_columns() RETURNS trigger
        LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
        BEGIN
          IF NEW.id IS DISTINCT FROM OLD.id
            OR NEW.property_id IS DISTINCT FROM OLD.property_id
            OR NEW.created_at IS DISTINCT FROM OLD.created_at
          THEN
            RAISE EXCEPTION 'Protected property child columns' USING ERRCODE = '42501';
          END IF;
          RETURN NEW;
        END
        $$
    """)
    for child_table in ("property_locations", "room_configurations", "property_images"):
        op.execute(f"""
            CREATE TRIGGER protect_{child_table}_columns
            BEFORE UPDATE ON public.{child_table}
            FOR EACH ROW
            EXECUTE FUNCTION public.dormiostay_protect_property_child_columns()
        """)

    for trigger_fn in (
        "dormiostay_protect_property_columns",
        "dormiostay_protect_property_child_columns",
    ):
        op.execute(f"REVOKE ALL ON FUNCTION public.{trigger_fn}() FROM PUBLIC")

    # RLS: properties
    op.execute("ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.properties FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY properties_select ON public.properties FOR SELECT USING ("
        f"{_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND owner_id = {_UID}) OR "
        f"(status = 'approved' AND {_PUBLIC_READER} AND {_ELIGIBLE}))"
    )
    op.execute(
        f"CREATE POLICY properties_insert ON public.properties FOR INSERT WITH CHECK ("
        f"{_SYSTEM} OR ({_OWNER} AND owner_id = {_UID} AND status = 'draft' "
        f"AND verification_status = 'unverified' AND verified_by IS NULL "
        f"AND verified_at IS NULL AND published_at IS NULL AND view_count = 0 "
        f"AND {_ELIGIBLE}))"
    )
    op.execute(
        f"CREATE POLICY properties_update ON public.properties FOR UPDATE "
        f"USING ({_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND owner_id = {_UID} AND {_ELIGIBLE})) "
        f"WITH CHECK ({_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND owner_id = {_UID} "
        f"AND status IN ('draft', 'changes_requested', 'rejected') AND {_ELIGIBLE}))"
    )

    # RLS: property_locations, room_configurations, property_images
    for child_table in ("property_locations", "room_configurations", "property_images"):
        op.execute(f"ALTER TABLE public.{child_table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE public.{child_table} FORCE ROW LEVEL SECURITY")
        owned = (
            f"({_OWNER} AND EXISTS (SELECT 1 FROM public.properties p "
            f"WHERE p.id = property_id AND p.owner_id = {_UID}))"
        )
        readable = (
            owned
            if child_table == "property_locations"
            else (f"({owned} OR (is_active AND {_PARENT_READABLE}))")
        )
        op.execute(
            f"CREATE POLICY {child_table}_select ON public.{child_table} FOR SELECT "
            f"USING ({_SYSTEM} OR {_ADMIN} OR {readable})"
        )
        op.execute(
            f"CREATE POLICY {child_table}_insert ON public.{child_table} FOR INSERT "
            f"WITH CHECK ({_SYSTEM} OR ({_OWNER} AND {_PARENT_WRITABLE}))"
        )
        op.execute(
            f"CREATE POLICY {child_table}_update ON public.{child_table} FOR UPDATE "
            f"USING ({_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND {_PARENT_WRITABLE})) "
            f"WITH CHECK ({_SYSTEM} OR {_ADMIN} OR ({_OWNER} AND {_PARENT_WRITABLE}))"
        )

    # The projection runs as the migration owner, including on FORCE RLS hosts.
    op.execute(
        "CREATE POLICY location_projection_reader ON public.property_locations "
        "FOR SELECT TO CURRENT_USER USING (true)"
    )

    # RLS: property_amenities (join table supports DELETE when replacing amenities)
    op.execute("ALTER TABLE public.property_amenities ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE public.property_amenities FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY property_amenities_select ON public.property_amenities FOR SELECT "
        f"USING ({_SYSTEM} OR {_ADMIN} OR {_PARENT_READABLE})"
    )
    op.execute(
        f"CREATE POLICY property_amenities_insert ON public.property_amenities FOR INSERT "
        f"WITH CHECK ({_SYSTEM} OR ({_OWNER} AND {_PARENT_WRITABLE}))"
    )
    op.execute(
        f"CREATE POLICY property_amenities_delete ON public.property_amenities FOR DELETE "
        f"USING ({_SYSTEM} OR ({_OWNER} AND {_PARENT_WRITABLE}))"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS property_amenities_delete ON public.property_amenities")
    op.execute("DROP POLICY IF EXISTS property_amenities_insert ON public.property_amenities")
    op.execute("DROP POLICY IF EXISTS property_amenities_select ON public.property_amenities")
    for child_table in ("property_images", "room_configurations", "property_locations"):
        op.execute(f"DROP POLICY IF EXISTS {child_table}_update ON public.{child_table}")
        op.execute(f"DROP POLICY IF EXISTS {child_table}_insert ON public.{child_table}")
        op.execute(f"DROP POLICY IF EXISTS {child_table}_select ON public.{child_table}")
        op.execute(f"DROP TRIGGER IF EXISTS protect_{child_table}_columns ON public.{child_table}")
    op.execute("DROP POLICY IF EXISTS properties_update ON public.properties")
    op.execute("DROP POLICY IF EXISTS properties_insert ON public.properties")
    op.execute("DROP POLICY IF EXISTS properties_select ON public.properties")
    op.execute("DROP TRIGGER IF EXISTS protect_property_columns ON public.properties")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_protect_property_child_columns()")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_protect_property_columns()")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_public_location(uuid)")
    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_is_eligible_owner(uuid)")

    op.execute("DROP FUNCTION IF EXISTS public.dormiostay_lookup_owner_eligibility(uuid)")

    op.drop_index(op.f("ix_property_amenities_amenity_id"), table_name="property_amenities")
    op.drop_index(op.f("ix_property_amenities_property_id"), table_name="property_amenities")
    op.drop_table("property_amenities")
    op.drop_index("uq_property_images_cover", table_name="property_images")
    op.drop_index(op.f("ix_property_images_property_id"), table_name="property_images")
    op.drop_table("property_images")
    op.drop_index("ix_room_configurations_search", table_name="room_configurations")
    op.drop_index(op.f("ix_room_configurations_property_id"), table_name="room_configurations")
    op.drop_table("room_configurations")
    op.drop_index("ix_property_locations_public_coords", table_name="property_locations")
    op.drop_index(op.f("ix_property_locations_location_id"), table_name="property_locations")
    op.drop_table("property_locations")
    op.drop_index("ix_properties_status_published_at", table_name="properties")
    op.drop_index(op.f("ix_properties_category_id"), table_name="properties")
    op.drop_index(op.f("ix_properties_owner_id"), table_name="properties")
    op.drop_table("properties")
