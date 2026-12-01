"""Historical Gate 4 read-only foundation checks and retired mutation interface."""

from __future__ import annotations

from typing import Any
from urllib.parse import parse_qs, urlparse

from sqlalchemy import text
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncConnection

from app.db.migration_guard import (
    APPROVED_STAGING_BRANCH_ID,
    APPROVED_STAGING_HOST,
    PROTECTED_PRODUCTION_BRANCH_ID,
    ApprovedTargetIdentity,
    _verify_client_tls,
    verify_neon_control_plane,
)
from app.db.session import async_url

APPROVED_APPLICATION_ROLE: str = "dormiostay_app"

# 11 migrated application tables from 0001_foundation
APPLICATION_TABLES: tuple[str, ...] = (
    "amenities",
    "locations",
    "platform_settings",
    "property_categories",
    "institutions",
    "users",
    "user_profiles",
    "user_sessions",
    "email_verification_tokens",
    "password_reset_tokens",
    "audit_logs",
)

# PostgreSQL 17 version number cutoff for feature detection
PG17_VERSION_NUM: int = 170000

# All tables in public schema under Gate 4 governance (11 application tables + alembic_version)
ALL_GOVERNED_TABLES: tuple[str, ...] = APPLICATION_TABLES + ("alembic_version",)

# Base PostgreSQL table privilege types (applicable to all versions <= 16)
BASE_TABLE_PRIVILEGES: tuple[str, ...] = (
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "TRUNCATE",
    "REFERENCES",
    "TRIGGER",
)

# PostgreSQL 17+ table privileges (includes MAINTAIN, introduced in PG 17)
ALL_TABLE_PRIVILEGES_PG17: tuple[str, ...] = BASE_TABLE_PRIVILEGES + ("MAINTAIN",)

# All standard PostgreSQL table privilege types (PG17+ comprehensive set)
ALL_TABLE_PRIVILEGES: tuple[str, ...] = ALL_TABLE_PRIVILEGES_PG17

# Standard PostgreSQL column privilege types
COLUMN_PRIVILEGES: tuple[str, ...] = (
    "SELECT",
    "INSERT",
    "UPDATE",
    "REFERENCES",
)

# Standard PostgreSQL sequence privilege types
SEQUENCE_PRIVILEGES: tuple[str, ...] = (
    "USAGE",
    "SELECT",
    "UPDATE",
)

# Monitored relation kinds in pg_class: ordinary table ('r'), view ('v'),
# materialized view ('m'), foreign table ('f'), partitioned table ('p'), sequence ('S')
MONITORED_RELATION_KINDS: tuple[str, ...] = ("r", "v", "m", "f", "p", "S")

# Allowed SECURITY DEFINER functions in non-system schemas (empty set for foundation schema)
ALLOWED_SECURITY_DEFINER_ROUTINES: frozenset[tuple[str, str]] = frozenset()


def resolve_grant_target(
    direct_url: str | None,
    migration_env: str | None = None,
    migration_confirmation: str | None = None,
    target_role: str | None = None,
    neon_api_key: str | None = None,
    control_plane_transport: Any = None,
    control_plane_opener: Any = None,
) -> tuple[URL, ApprovedTargetIdentity]:
    """Validate and resolve target database for Gate 4 application role grants.

    Enforces strict staging invariants, authenticated control-plane verification,
    authentic TLS, and ensures the target role equals dormiostay_app exactly.
    """
    if not direct_url:
        raise ValueError("DATABASE_URL_DIRECT is required for Gate 4 grants")

    try:
        parsed = urlparse(direct_url)
    except Exception as exc:
        raise ValueError(f"Invalid DATABASE_URL_DIRECT: {exc}") from None

    if parsed.scheme not in {"postgresql", "postgresql+asyncpg"}:
        raise ValueError("DATABASE_URL_DIRECT must be a PostgreSQL connection URL")

    # Reject any reference to protected production branch across all modes
    if PROTECTED_PRODUCTION_BRANCH_ID in direct_url:
        raise ValueError("Targeting protected production branch is strictly forbidden")

    host = (parsed.hostname or "").strip("[]").lower()

    if migration_env != "staging":
        raise ValueError("Gate 4 grants are authorized only for staging environment")

    valid_confirmations = {"staging", APPROVED_STAGING_BRANCH_ID}
    if not migration_confirmation or migration_confirmation not in valid_confirmations:
        raise ValueError("Explicit confirmation matching staging is required for Gate 4")

    # Require target role to be dormiostay_app
    if target_role != APPROVED_APPLICATION_ROLE:
        raise ValueError(f"Target role must be '{APPROVED_APPLICATION_ROLE}', got '{target_role}'")

    if not parsed.password:
        raise ValueError("Migration credentials (password) are required in DATABASE_URL_DIRECT")

    if host != APPROVED_STAGING_HOST.lower():
        raise ValueError(
            f"Target host '{host}' does not match authorized staging host '{APPROVED_STAGING_HOST}'"
        )

    # Cryptographic Neon Control-Plane Verification over HTTPS
    auth = verify_neon_control_plane(
        api_key=neon_api_key,
        transport=control_plane_transport,
        opener=control_plane_opener,
    )

    username = parsed.username or ""
    if username != auth.migration_role:
        raise ValueError(f"Grant administrator must be '{auth.migration_role}', got '{username}'")

    dbname = (parsed.path or "").lstrip("/")
    if dbname != auth.database:
        raise ValueError(f"Target database must be '{auth.database}', got '{dbname}'")

    # Enforce authentic TLS
    query_params = parse_qs(parsed.query)
    sslmode_vals = query_params.get("sslmode", [])
    ssl_vals = query_params.get("ssl", [])
    all_ssl = [v.lower() for v in (sslmode_vals + ssl_vals)]

    insecure_ssl_values = {"disable", "allow", "prefer", "require", "verify-ca", "verify_ca"}
    if not all_ssl or any(v in insecure_ssl_values for v in all_ssl):
        raise ValueError(
            "Gate 4 grants require authentic TLS (sslmode=verify-full). "
            "Insecure or hostname-bypassing options are strictly rejected."
        )

    valid_ssl_values = {"verify-full", "verify_full"}
    if not any(v in valid_ssl_values for v in all_ssl):
        raise ValueError("Gate 4 grants require authentic TLS (sslmode=verify-full)")

    url = async_url(direct_url)
    return url, auth


async def verify_grant_connection(
    connection: AsyncConnection,
    expected_target: ApprovedTargetIdentity,
    target_role: str = APPROVED_APPLICATION_ROLE,
) -> None:
    """Verify runtime database connection and role safety before executing grants.

    Asserts:
    1. TLS verification on raw driver transport (CERT_REQUIRED, check_hostname).
    2. current_database() == neondb.
    3. current_user and session_user == neondb_owner.
    4. Authoritative pg_settings contains neon.branch_id matching staging and != production.
    5. target_role == dormiostay_app, exists, and possesses zero elevated attributes.
    6. target_role has no direct or indirect role memberships in pg_auth_members.
    7. target_role owns 0 relations (tables, views, sequences), schemas, functions, or types.
    8. target_role has no CREATE privilege on database or public schema.
    """
    if not expected_target.control_plane_verified:
        raise RuntimeError("Approved target identity lacks verified control-plane metadata")

    if target_role != APPROVED_APPLICATION_ROLE:
        raise RuntimeError(f"Target role must be '{APPROVED_APPLICATION_ROLE}'")

    # 1. TLS verification on raw driver connection
    await _verify_client_tls(connection, expected_target.host)

    # 2. Database name verification
    actual_db = await connection.scalar(text("SELECT current_database()"))
    if actual_db != expected_target.database:
        raise RuntimeError(
            f"Effective database '{actual_db}' differs from approved '{expected_target.database}'"
        )

    # 3. Administrator role verification
    user_res = await connection.execute(text("SELECT current_user, session_user"))
    users = user_res.first()
    if not users:
        raise RuntimeError("Failed to verify database administrator identity")
    curr_u, sess_u = users[0], users[1]

    if curr_u != expected_target.migration_role or sess_u != expected_target.migration_role:
        raise RuntimeError(
            f"Connected user '{curr_u}' (session: '{sess_u}') differs from "
            f"approved administrator '{expected_target.migration_role}'"
        )

    # 4. Check authoritative Neon engine settings (fail closed on missing metadata or production)
    neon_settings: dict[str, str] = {}
    try:
        settings_rows = await connection.execute(
            text(
                "SELECT name, setting FROM pg_settings WHERE name IN ("
                "'neon.project_id', 'neon.branch_id', 'neon.endpoint_id'"
                ")"
            )
        )
        neon_settings = {str(row[0]): str(row[1]) for row in settings_rows.fetchall()}
    except Exception as exc:
        raise RuntimeError(f"Failed to query authoritative Neon settings: {exc}") from exc

    actual_branch = neon_settings.get("neon.branch_id")
    if not actual_branch:
        raise RuntimeError(
            "Missing authoritative Neon metadata in pg_settings ('neon.branch_id'). "
            "Failing closed by security policy."
        )

    if actual_branch == PROTECTED_PRODUCTION_BRANCH_ID:
        raise RuntimeError("CRITICAL: Connected to protected production branch! Aborting.")

    if actual_branch != expected_target.branch_id:
        raise RuntimeError(
            f"Authoritative Neon branch '{actual_branch}' does not match "
            f"approved staging branch '{expected_target.branch_id}'"
        )

    actual_proj = neon_settings.get("neon.project_id")
    if actual_proj and actual_proj != expected_target.project_id:
        raise RuntimeError(
            f"Authoritative Neon project '{actual_proj}' differs from approved "
            f"'{expected_target.project_id}'"
        )

    actual_ep = neon_settings.get("neon.endpoint_id")
    if actual_ep and actual_ep != expected_target.endpoint_id:
        raise RuntimeError(
            f"Authoritative Neon endpoint '{actual_ep}' differs from approved "
            f"'{expected_target.endpoint_id}'"
        )

    # 5. Verify target role attributes
    app_role_res = await connection.execute(
        text(
            "SELECT rolcanlogin, rolsuper, rolcreaterole, rolcreatedb, rolreplication, "
            "rolbypassrls FROM pg_roles WHERE rolname = :app_role"
        ),
        {"app_role": target_role},
    )
    app_data = app_role_res.first()
    if app_data is None:
        raise RuntimeError(f"Target application role '{target_role}' does not exist")

    if any(flag is None or not isinstance(flag, bool) for flag in app_data):
        raise RuntimeError(f"Role '{target_role}' has null or non-boolean attributes")

    elevated_flags = app_data[1:]
    if any(flag is not False for flag in elevated_flags):
        raise RuntimeError(
            f"Security violation: role '{target_role}' possesses elevated attributes"
        )

    # 6. Verify target role memberships (no inherited privileges)
    app_memberships = await connection.scalar(
        text(
            "SELECT EXISTS (SELECT 1 FROM pg_auth_members am "
            "JOIN pg_roles r ON am.member = r.oid WHERE r.rolname = :app_role)"
        ),
        {"app_role": target_role},
    )
    if app_memberships is not False:
        raise RuntimeError(
            f"Security violation: role '{target_role}' has role memberships in pg_auth_members"
        )

    # 7. Verify no CREATE privileges
    db_create = await connection.scalar(
        text("SELECT has_database_privilege(:app_role, current_database(), 'CREATE')"),
        {"app_role": target_role},
    )
    if db_create is not False:
        raise RuntimeError(f"Security violation: role '{target_role}' has CREATE on database")

    sch_create = await connection.scalar(
        text("SELECT has_schema_privilege(:app_role, 'public', 'CREATE')"),
        {"app_role": target_role},
    )
    if sch_create is not False:
        raise RuntimeError(f"Security violation: role '{target_role}' has CREATE on schema public")

    # 8. Verify comprehensive object ownership across relations, schemas, functions, types
    owned_rels = await connection.scalar(
        text(
            "SELECT count(*) FROM pg_class c "
            "JOIN pg_roles r ON c.relowner = r.oid "
            "WHERE r.rolname = :app_role"
        ),
        {"app_role": target_role},
    )
    if owned_rels is None or owned_rels != 0:
        raise RuntimeError(
            f"Security violation: role '{target_role}' owns {owned_rels} relation(s)"
        )

    owned_schemas = await connection.scalar(
        text(
            "SELECT count(*) FROM pg_namespace n "
            "JOIN pg_roles r ON n.nspowner = r.oid "
            "WHERE r.rolname = :app_role"
        ),
        {"app_role": target_role},
    )
    if owned_schemas is None or owned_schemas != 0:
        raise RuntimeError(
            f"Security violation: role '{target_role}' owns {owned_schemas} schema(s)"
        )

    owned_procs = await connection.scalar(
        text(
            "SELECT count(*) FROM pg_proc p "
            "JOIN pg_roles r ON p.proowner = r.oid "
            "WHERE r.rolname = :app_role"
        ),
        {"app_role": target_role},
    )
    if owned_procs is None or owned_procs != 0:
        raise RuntimeError(
            f"Security violation: role '{target_role}' owns {owned_procs} routine(s)"
        )

    owned_types = await connection.scalar(
        text(
            "SELECT count(*) FROM pg_type t "
            "JOIN pg_roles r ON t.typowner = r.oid "
            "WHERE r.rolname = :app_role"
        ),
        {"app_role": target_role},
    )
    if owned_types is None or owned_types != 0:
        raise RuntimeError(f"Security violation: role '{target_role}' owns {owned_types} type(s)")


async def verify_catalog_privileges(
    connection: AsyncConnection,
    target_role: str = APPROVED_APPLICATION_ROLE,
) -> dict[str, Any]:
    """Perform comprehensive in-transaction security verification of catalog state.

    Enforces the T-05 zero-table-grant policy across all 11 application tables
    and alembic_version.

    Requires an active read-only PostgreSQL transaction.

    Rejects:
    - Any direct or effective table privilege for target_role
      (all base privileges + MAINTAIN on PG17+).
    - Any effective column-level privilege for target_role or PUBLIC (has_any_column_privilege).
    - Any column privilege on audit_logs, including SELECT(action).
    - Any raw column ACL entries in pg_attribute.attacl.
    - Any raw table ACL entries in pg_class.relacl granting privileges to target_role or PUBLIC.
    - Any table or column GRANT OPTION for target_role or PUBLIC.
    - Any default ACL granting privileges to target_role or PUBLIC.
    - Any unexpected relation (table, view, matview, etc.) accessible to target_role or PUBLIC.
    - Any sequence (relkind 'S') with effective USAGE, SELECT, or UPDATE for target_role or PUBLIC.
    - Missing governed tables or unexpected relation kinds in schema public.
    - Any unexpected callable SECURITY DEFINER routines in non-system schemas.
    - Any callable routines in unexpected non-system schemas (e.g. pgextra).
    - Any role membership in pg_auth_members.
    - Any object ownership (relations, schemas, functions, types).
    - Any CREATE privilege on database or schemas.
    - Missing CONNECT on database or USAGE on schema public.
    """
    # Blocker 3: Verify execution occurs within an active READ ONLY transaction
    if not connection.in_transaction():
        raise RuntimeError(
            "Security violation: catalog privilege audit must run within an active transaction"
        )

    tx_ro = await connection.scalar(text("SHOW transaction_read_only"))
    if not tx_ro or str(tx_ro).strip().lower() != "on":
        raise RuntimeError(
            f"Security violation: catalog privilege audit requires an active read-only transaction "
            f"(transaction_read_only is '{tx_ro}', expected 'on')"
        )

    # SQLAlchemy can have a logical transaction even in driver autocommit mode.
    driver = (await connection.get_raw_connection()).driver_connection
    if driver is None or driver.is_in_transaction() is not True:
        raise RuntimeError("Catalog audit requires an active PostgreSQL driver transaction")

    # Blocker 2: Determine PostgreSQL server version to dynamically audit
    # applicable table privileges
    server_ver_raw = await connection.scalar(text("SHOW server_version_num"))
    try:
        server_version_num = int(str(server_ver_raw).strip())
    except (ValueError, TypeError) as exc:
        raise RuntimeError(
            f"Catalog integrity failure: invalid server_version_num '{server_ver_raw}': {exc}"
        ) from exc

    applicable_table_privileges: tuple[str, ...] = (
        ALL_TABLE_PRIVILEGES_PG17
        if server_version_num >= PG17_VERSION_NUM
        else BASE_TABLE_PRIVILEGES
    )

    results: dict[str, Any] = {
        "server_version_num": server_version_num,
        "table_privileges": {},
        "catalog_assertions": [],
    }

    # 0. Inventory relations across non-system schemas and assert exact foundation baseline
    rel_inventory_res = await connection.execute(
        text(
            "SELECT c.oid, n.nspname, c.relname, c.relkind::text AS relkind, "
            "c.relowner::regrole::text AS owner "
            "FROM pg_class c "
            "JOIN pg_namespace n ON c.relnamespace = n.oid "
            "WHERE left(n.nspname, 3) <> 'pg_' "
            "AND n.nspname != 'information_schema' "
            "AND c.relkind::text = ANY(CAST(:monitored_kinds AS text[])) "
            "ORDER BY n.nspname, c.relname"
        ),
        {"monitored_kinds": list(MONITORED_RELATION_KINDS)},
    )
    rel_rows = rel_inventory_res.fetchall()
    if not rel_rows:
        raise RuntimeError(
            "Catalog integrity failure: relation inventory returned zero rows; "
            "expected foundation tables in schema public."
        )

    # Fail closed on null or corrupted catalog data
    for row in rel_rows:
        if any(row[i] is None for i in range(5)):
            raise RuntimeError(
                "Catalog integrity failure: relation inventory returned null "
                "OID, schema, name, kind, or owner"
            )

    governed_table_oids: dict[str, int] = {}
    for row in rel_rows:
        if str(row[1]) == "public" and str(row[2]) in ALL_GOVERNED_TABLES:
            governed_table_oids[str(row[2])] = int(row[0])

    public_rels: dict[str, str] = {str(r[2]): str(r[3]) for r in rel_rows if str(r[1]) == "public"}

    # Assert all 12 governed tables exist in public with relkind == 'r' (ordinary table)
    for expected_tbl in ALL_GOVERNED_TABLES:
        if expected_tbl not in public_rels:
            raise RuntimeError(
                f"Catalog integrity failure: expected governed table 'public.{expected_tbl}' "
                f"missing from relation inventory"
            )
        actual_kind = public_rels[expected_tbl]
        if actual_kind != "r":
            raise RuntimeError(
                f"Catalog security violation: expected table 'public.{expected_tbl}' has "
                f"unexpected relkind '{actual_kind}' (must be ordinary table 'r')"
            )

    # Audit unexpected relations and sequences across all non-system schemas (unexpected tables,
    # views 'v', matviews 'm', foreign tables 'f', partitioned tables 'p', sequences 'S').
    # Any relation not in the approved baseline is audited for privilege leakage
    # using its exact OID.
    for row in rel_rows:
        rel_oid, sch_name, rel_name, rel_kind, rel_owner = (
            int(row[0]),
            str(row[1]),
            str(row[2]),
            str(row[3]),
            str(row[4]),
        )
        if sch_name == "public" and rel_name in ALL_GOVERNED_TABLES and rel_kind == "r":
            continue

        if rel_kind == "S":
            # Audit sequence privileges (USAGE, SELECT, UPDATE) for target_role and
            # PUBLIC by sequence OID
            for seq_priv in SEQUENCE_PRIVILEGES:
                app_seq = await connection.scalar(
                    text("SELECT has_sequence_privilege(:role, CAST(:seq_oid AS oid), :priv)"),
                    {"role": target_role, "seq_oid": rel_oid, "priv": seq_priv},
                )
                if app_seq is not False:
                    raise RuntimeError(
                        f"Catalog security violation: sequence '{sch_name}.{rel_name}' "
                        f"(owner '{rel_owner}') is accessible to {target_role} "
                        f"(privilege: {seq_priv})"
                    )

                pub_seq = await connection.scalar(
                    text("SELECT has_sequence_privilege('public', CAST(:seq_oid AS oid), :priv)"),
                    {"seq_oid": rel_oid, "priv": seq_priv},
                )
                if pub_seq is not False:
                    raise RuntimeError(
                        f"Catalog security violation: sequence '{sch_name}.{rel_name}' "
                        f"(owner '{rel_owner}') is accessible to PUBLIC "
                        f"(privilege: {seq_priv})"
                    )
            continue

        # Check effective table privileges on unexpected relation for target_role
        # and PUBLIC by relation OID
        for priv in applicable_table_privileges:
            app_priv = await connection.scalar(
                text("SELECT has_table_privilege(:role, CAST(:tbl_oid AS oid), :priv)"),
                {"role": target_role, "tbl_oid": rel_oid, "priv": priv},
            )
            if app_priv is not False:
                raise RuntimeError(
                    f"Catalog security violation: unexpected relation '{sch_name}.{rel_name}' "
                    f"(kind '{rel_kind}', owner '{rel_owner}') is accessible to {target_role} "
                    f"(privilege: {priv})"
                )

            pub_priv = await connection.scalar(
                text("SELECT has_table_privilege('public', CAST(:tbl_oid AS oid), :priv)"),
                {"tbl_oid": rel_oid, "priv": priv},
            )
            if pub_priv is not False:
                raise RuntimeError(
                    f"Catalog security violation: unexpected relation '{sch_name}.{rel_name}' "
                    f"(kind '{rel_kind}', owner '{rel_owner}') is accessible to PUBLIC "
                    f"(privilege: {priv})"
                )

        # Check effective column privileges on unexpected relation for target_role
        # and PUBLIC by relation OID
        for col_priv in COLUMN_PRIVILEGES:
            app_col = await connection.scalar(
                text("SELECT has_any_column_privilege(:role, CAST(:tbl_oid AS oid), :priv)"),
                {"role": target_role, "tbl_oid": rel_oid, "priv": col_priv},
            )
            if app_col is not False:
                raise RuntimeError(
                    f"Catalog security violation: unexpected relation '{sch_name}.{rel_name}' "
                    f"(kind '{rel_kind}', owner '{rel_owner}') leaks column privilege {col_priv} "
                    f"to {target_role}"
                )

            pub_col = await connection.scalar(
                text("SELECT has_any_column_privilege('public', CAST(:tbl_oid AS oid), :priv)"),
                {"tbl_oid": rel_oid, "priv": col_priv},
            )
            if pub_col is not False:
                raise RuntimeError(
                    f"Catalog security violation: unexpected relation '{sch_name}.{rel_name}' "
                    f"(kind '{rel_kind}', owner '{rel_owner}') leaks column privilege {col_priv} "
                    f"to PUBLIC"
                )

    # 1. Verify zero table privileges across all 12 tables and applicable
    # privilege types by exact OID
    for tbl in ALL_GOVERNED_TABLES:
        tbl_oid = governed_table_oids[tbl]
        results["table_privileges"][tbl] = {}
        for priv in applicable_table_privileges:
            has_priv = await connection.scalar(
                text("SELECT has_table_privilege(:role, CAST(:tbl_oid AS oid), :priv)"),
                {"role": target_role, "tbl_oid": tbl_oid, "priv": priv},
            )
            results["table_privileges"][tbl][priv] = has_priv
            if has_priv is not False:
                raise RuntimeError(
                    f"Catalog security violation: {target_role} has unexpected {priv} "
                    f"privilege on public.{tbl} (zero-grant policy violated)"
                )

            pub_priv = await connection.scalar(
                text("SELECT has_table_privilege('public', CAST(:tbl_oid AS oid), :priv)"),
                {"tbl_oid": tbl_oid, "priv": priv},
            )
            if pub_priv is not False:
                raise RuntimeError(
                    f"Catalog security violation: PUBLIC has unexpected {priv} "
                    f"privilege on public.{tbl}"
                )

    # 2. Verify effective column privileges via has_any_column_privilege by exact OID
    for tbl in ALL_GOVERNED_TABLES:
        tbl_oid = governed_table_oids[tbl]
        for priv in COLUMN_PRIVILEGES:
            has_col = await connection.scalar(
                text("SELECT has_any_column_privilege(:role, CAST(:tbl_oid AS oid), :priv)"),
                {"role": target_role, "tbl_oid": tbl_oid, "priv": priv},
            )
            if has_col is not False:
                raise RuntimeError(
                    f"Effective column privilege leakage: {target_role} has unexpected {priv} "
                    f"on column(s) of public.{tbl}"
                )

            pub_col = await connection.scalar(
                text("SELECT has_any_column_privilege('public', CAST(:tbl_oid AS oid), :priv)"),
                {"tbl_oid": tbl_oid, "priv": priv},
            )
            if pub_col is not False:
                raise RuntimeError(
                    f"Effective column privilege leakage: PUBLIC has unexpected {priv} "
                    f"on column(s) of public.{tbl}"
                )

    # 3. Explicit check on audit_logs column privileges (including action) by exact OID
    audit_logs_oid = governed_table_oids["audit_logs"]
    audit_action_priv = await connection.scalar(
        text("SELECT has_column_privilege(:role, CAST(:tbl_oid AS oid), 'action', 'SELECT')"),
        {"role": target_role, "tbl_oid": audit_logs_oid},
    )
    if audit_action_priv is not False:
        raise RuntimeError(
            f"Effective column privilege leakage: {target_role} has SELECT on audit_logs.action"
        )

    # 4. Raw Column ACL Catalog (pg_attribute.attacl) by exact OID
    governed_oids_list = [governed_table_oids[t] for t in ALL_GOVERNED_TABLES]
    raw_col_acls = await connection.execute(
        text(
            "SELECT c.relname, a.attname, a.attacl "
            "FROM pg_attribute a "
            "JOIN pg_class c ON a.attrelid = c.oid "
            "JOIN pg_namespace n ON c.relnamespace = n.oid "
            "WHERE n.nspname = 'public' "
            "AND c.oid = ANY(CAST(:governed_oids AS oid[])) "
            "AND a.attnum > 0 "
            "AND NOT a.attisdropped "
            "AND a.attacl IS NOT NULL"
        ),
        {"governed_oids": governed_oids_list},
    )
    for row in raw_col_acls.fetchall():
        relname, attname, attacl = row[0], row[1], row[2]
        if attacl:
            for entry in attacl:
                entry_str = str(entry)
                if f"{target_role}=" in entry_str or entry_str.startswith("=") or "*" in entry_str:
                    raise RuntimeError(
                        f"Raw column ACL leakage: public.{relname}.{attname} has "
                        f"unexpected ACL: {entry_str}"
                    )

    # 5. Raw Table ACL Catalog (pg_class.relacl) by exact OID
    raw_tbl_acls = await connection.execute(
        text(
            "SELECT c.relname, c.relacl "
            "FROM pg_class c "
            "JOIN pg_namespace n ON c.relnamespace = n.oid "
            "WHERE n.nspname = 'public' "
            "AND c.oid = ANY(CAST(:governed_oids AS oid[])) "
            "AND c.relacl IS NOT NULL"
        ),
        {"governed_oids": governed_oids_list},
    )
    for row in raw_tbl_acls.fetchall():
        relname, relacl = row[0], row[1]
        if relacl:
            for entry in relacl:
                entry_str = str(entry)
                if (
                    f"{target_role}=" in entry_str
                    or entry_str.startswith("=")
                    or (f"{target_role}" in entry_str and "*" in entry_str)
                ):
                    raise RuntimeError(
                        f"Raw table ACL leakage: public.{relname} has "
                        f"unexpected relacl: {entry_str}"
                    )

    # 6. Verify target_role and PUBLIC hold zero table or column GRANT OPTIONs
    grant_opt_res = await connection.execute(
        text(
            "SELECT table_name, privilege_type "
            "FROM information_schema.table_privileges "
            "WHERE table_schema = 'public' "
            "AND grantee IN (:role, 'PUBLIC') "
            "AND is_grantable = 'YES'"
        ),
        {"role": target_role},
    )
    grant_opts = grant_opt_res.fetchall()
    if grant_opts:
        raise RuntimeError(
            f"Catalog security violation: {target_role} or PUBLIC holds GRANT OPTION: {grant_opts}"
        )

    # 7. Verify default ACLs do not leak privileges to target_role or PUBLIC
    defacl_res = await connection.execute(
        text(
            "SELECT defaclrole::regrole::text as grantor, defaclobjtype, defaclacl "
            "FROM pg_default_acl"
        )
    )
    for row in defacl_res.fetchall():
        acl_entries = row[2] or []
        for entry in acl_entries:
            entry_str = str(entry)
            if f"{target_role}=" in entry_str or entry_str.startswith("="):
                raise RuntimeError(
                    f"Catalog security violation: Default ACL leaks privileges: {entry_str}"
                )

    # 8. Inventory non-system schemas and verify least privilege
    schemas_res = await connection.execute(
        text(
            "SELECT nspname FROM pg_namespace "
            "WHERE left(nspname, 3) <> 'pg_' AND nspname != 'information_schema'"
        )
    )
    non_sys_schemas = [row[0] for row in schemas_res.fetchall()]
    for sch_name in non_sys_schemas:
        sch_create = await connection.scalar(
            text("SELECT has_schema_privilege(:app_role, :sch, 'CREATE')"),
            {"app_role": target_role, "sch": sch_name},
        )
        if sch_create is not False:
            raise RuntimeError(
                f"Security violation: role '{target_role}' has CREATE on schema '{sch_name}'"
            )

        sch_usage = await connection.scalar(
            text("SELECT has_schema_privilege(:app_role, :sch, 'USAGE')"),
            {"app_role": target_role, "sch": sch_name},
        )
        if sch_name == "public":
            if sch_usage is not True:
                raise RuntimeError(
                    f"Role '{target_role}' missing justified USAGE privilege on schema public"
                )
        else:
            if sch_usage is not False:
                raise RuntimeError(
                    f"Security violation: role '{target_role}' has unexpected USAGE "
                    f"on schema '{sch_name}'"
                )

    # 9. Verify no unexpected callable SECURITY DEFINER routines across all non-system schemas,
    # and verify zero callable routines in unexpected non-system schemas (e.g. pgextra)
    secdef_res = await connection.execute(
        text(
            "SELECT n.nspname, p.proname, p.oid, p.prosecdef "
            "FROM pg_proc p "
            "JOIN pg_namespace n ON p.pronamespace = n.oid "
            "WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname != 'information_schema' "
            "AND (p.prosecdef = true OR n.nspname != 'public')"
        )
    )
    for row in secdef_res.fetchall():
        sch_n, fn_n, fn_oid = str(row[0]), str(row[1]), row[2]
        is_secdef = bool(row[3]) if len(row) > 3 else True
        if is_secdef:
            if (sch_n, fn_n) not in ALLOWED_SECURITY_DEFINER_ROUTINES:
                raise RuntimeError(
                    f"Catalog security violation: Unexpected SECURITY DEFINER routine "
                    f"'{sch_n}.{fn_n}' found outside reviewed allowlist"
                )
            app_exec = await connection.scalar(
                text("SELECT has_function_privilege(:app_role, :oid, 'EXECUTE')"),
                {"app_role": target_role, "oid": fn_oid},
            )
            if app_exec is not False:
                raise RuntimeError(
                    f"Security violation: role '{target_role}' has EXECUTE on SECURITY DEFINER "
                    f"routine '{sch_n}.{fn_n}'"
                )
            pub_exec = await connection.scalar(
                text("SELECT has_function_privilege('public', :oid, 'EXECUTE')"),
                {"oid": fn_oid},
            )
            if pub_exec is not False:
                raise RuntimeError(
                    f"Security violation: PUBLIC has EXECUTE on SECURITY DEFINER "
                    f"routine '{sch_n}.{fn_n}'"
                )

        if sch_n != "public":
            # Any callable routine in an unexpected non-system schema must be rejected
            app_exec = await connection.scalar(
                text("SELECT has_function_privilege(:app_role, :oid, 'EXECUTE')"),
                {"app_role": target_role, "oid": fn_oid},
            )
            if app_exec is not False:
                raise RuntimeError(
                    f"Security violation: routine '{sch_n}.{fn_n}' in unexpected schema '{sch_n}' "
                    f"is executable by {target_role}"
                )
            pub_exec = await connection.scalar(
                text("SELECT has_function_privilege('public', :oid, 'EXECUTE')"),
                {"oid": fn_oid},
            )
            if pub_exec is not False:
                raise RuntimeError(
                    f"Security violation: routine '{sch_n}.{fn_n}' in unexpected schema '{sch_n}' "
                    f"is executable by PUBLIC"
                )

    # 10. Verify database privileges
    can_connect = await connection.scalar(
        text("SELECT has_database_privilege(:role, current_database(), 'CONNECT')"),
        {"role": target_role},
    )
    if can_connect is not True:
        raise RuntimeError(f"Role '{target_role}' missing justified CONNECT privilege on database")

    can_db_create = await connection.scalar(
        text("SELECT has_database_privilege(:role, current_database(), 'CREATE')"),
        {"role": target_role},
    )
    if can_db_create is not False:
        raise RuntimeError(f"Role '{target_role}' has forbidden CREATE privilege on database")

    # 11. Verify zero object ownership in catalogs
    owned_tables = await connection.scalar(
        text(
            "SELECT count(*) FROM pg_tables "
            "WHERE left(schemaname, 3) <> 'pg_' AND schemaname != 'information_schema' "
            "AND tableowner = :role"
        ),
        {"role": target_role},
    )
    if owned_tables is None or owned_tables != 0:
        raise RuntimeError(f"Role '{target_role}' owns {owned_tables} tables in non-system schemas")

    results["catalog_assertions"] = [
        "relation_inventory_verified",
        "zero_sequence_privileges_verified",
        "zero_table_privileges_verified",
        "zero_public_privileges_verified",
        "zero_effective_column_privileges_verified",
        "raw_acls_clean",
        "zero_grant_options_verified",
        "default_acls_clean",
        "non_system_schemas_audited",
        "no_unexpected_security_definer_routines",
        "unexpected_schema_routines_audited",
        "least_privilege_schema_db_verified",
        "zero_object_ownership_verified",
    ]
    return results


async def execute_gate4_grants_async(
    connection: AsyncConnection,
    expected_target: ApprovedTargetIdentity,
    target_role: str = APPROVED_APPLICATION_ROLE,
) -> dict[str, Any]:
    """Historical compatibility entry point. Retired before any connection use."""
    raise RuntimeError("GATE4_MUTATION_RETIRED")


async def audit_gate4_read_only(
    connection: AsyncConnection,
    expected_target: ApprovedTargetIdentity,
    target_role: str = APPROVED_APPLICATION_ROLE,
) -> dict[str, Any]:
    """Execute Gate 4 read-only security audit within a single controlled read-only transaction.

    Enforces that:
    1. The connection is not already in an unmanaged transaction.
    2. A single controlled transaction is established (`async with connection.begin():`).
    3. The transaction is set to READ ONLY (`SET TRANSACTION READ ONLY`).
    4. `transaction_read_only` is verified to be 'on'.
    5. Connection identity and target role prerequisites are verified via `verify_grant_connection`.
    6. Database migration revision is verified (`0001_foundation`).
    7. Catalog privileges and least-privilege invariants are verified via
       `verify_catalog_privileges`.
    8. Fails closed and rolls back on any violation.
    """
    if connection.in_transaction():
        raise RuntimeError(
            "Controlled read-only audit cannot be initiated: "
            "connection is already in an active transaction"
        )

    async with connection.begin():
        await connection.execute(text("SET TRANSACTION READ ONLY, ISOLATION LEVEL REPEATABLE READ"))
        await connection.execute(text("SET LOCAL search_path = pg_catalog, pg_temp"))
        tx_ro = await connection.scalar(text("SHOW transaction_read_only"))
        if not tx_ro or str(tx_ro).strip().lower() != "on":
            raise RuntimeError(
                f"Security violation: transaction_read_only is '{tx_ro}'; expected 'on'"
            )

        # 1. Verify connection identity and role prerequisites within the controlled transaction
        await verify_grant_connection(connection, expected_target, target_role)

        # 2. Verify migration revision (foundation schema)
        versions = await connection.scalars(text("SELECT version_num FROM public.alembic_version"))
        if versions.all() != ["0001_foundation"]:
            raise RuntimeError(
                "Catalog security violation: expected only alembic revision '0001_foundation'"
            )

        # 3. Verify catalog privileges under zero-table-grant policy
        catalog_results = await verify_catalog_privileges(connection, target_role)

    return {
        "status": "PASSED",
        "transaction_read_only": "on",
        "migration_revision": "0001_foundation",
        "catalog_results": catalog_results,
    }
