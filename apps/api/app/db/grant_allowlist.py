"""The only privileges the runtime role `dormiostay_app` may be given on staging.

Each `GrantDelta` is one separately authorized change. Grants are structured data, never SQL from a
caller, so schema-wide, PUBLIC, ownership and DDL grants cannot be expressed. A privilege is listed
only if application code uses it, and CI applies exactly these grants to its disposable database.
The reasoning is in `docs/DB-07 Incremental Staging Migration Guard.md`.

`GRANT_DELTAS` says what the role may hold in the end. It does not authorize a migration to grant
anything: `BOUNDARY_GRANTS` lists, per migration, the only privileges that step may introduce.

No delta is available before `0003_row_level_security`: the runtime role receives nothing until
forced row-level security protects the tables it would read.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

from app.db.migration_inventory import REVISION_CHAIN

RUNTIME_ROLE = "dormiostay_app"

_IDENTIFIER = re.compile(r"[a-z_][a-z0-9_]*")
_TABLE_PRIVILEGES = frozenset({"SELECT", "INSERT", "UPDATE", "DELETE"})
# Every other table uses status-based soft deletion.
_DELETE_TABLES = frozenset({"property_amenities", "saved_properties"})
# Written only by the database (visit history) or append-only (audit, policy acceptances).
_TABLE_LIMITS = {
    "visit_events": frozenset({"SELECT"}),
    "audit_logs": frozenset({"SELECT", "INSERT"}),
    "policy_acceptances": frozenset({"INSERT"}),
    "alembic_version": frozenset[str](),
}
_RUNTIME_FUNCTIONS = frozenset(
    {
        "dormiostay_public_location(uuid)",
        "dormiostay_is_eligible_owner(uuid)",
        "dormiostay_public_listing_owner_ids()",
        "dormiostay_visit_counterparty(uuid)",
        "dormiostay_visit_participants(uuid)",
        "dormiostay_review_author_names(uuid[])",
    }
)

# SECURITY INVOKER helpers whose migrations left PostgreSQL's default PUBLIC EXECUTE in place. The
# RLS policies need dormiostay_current_user_id(). No other PUBLIC privilege is accepted.
PUBLIC_FUNCTIONS = frozenset(
    {
        "dormiostay_alias_text(text[])",
        "dormiostay_audit_immutable()",
        "dormiostay_current_user_id()",
        "dormiostay_protect_users_sensitive_columns()",
        "dormiostay_protect_host_application_review_columns()",
        "dormiostay_protect_visit_columns()",
    }
)


class GrantRejected(ValueError):
    """A grant outside the reviewed allowlist. Messages contain fixed text only."""


@dataclass(frozen=True)
class ObjectGrant:
    """Privileges on one table, view or function; `columns` limits them to named columns."""

    name: str
    privileges: tuple[str, ...]
    columns: tuple[str, ...] = ()

    @property
    def is_function(self) -> bool:
        return self.privileges == ("EXECUTE",)

    def validate(self) -> None:
        if self.is_function:
            if self.name not in _RUNTIME_FUNCTIONS or self.columns:
                raise GrantRejected("Function is not in the runtime allowlist")
            return
        if not _IDENTIFIER.fullmatch(self.name):
            raise GrantRejected("A grant must name exactly one table or view")
        if not self.privileges or not set(self.privileges) <= _TABLE_PRIVILEGES:
            raise GrantRejected("Privilege is not grantable to the runtime role")
        if not set(self.privileges) <= _TABLE_LIMITS.get(self.name, _TABLE_PRIVILEGES):
            raise GrantRejected("The runtime role may not write this table")
        if "DELETE" in self.privileges and (self.name not in _DELETE_TABLES or self.columns):
            raise GrantRejected("DELETE is not allowed on this table")
        if any(not _IDENTIFIER.fullmatch(column) for column in self.columns):
            raise GrantRejected("Invalid column name")

    def tokens(self) -> frozenset[str]:
        """Describe this grant in the form returned by `read_runtime_privileges`."""
        if self.is_function:
            return frozenset({f"function:{self.name}"})
        if self.columns:
            return frozenset(
                f"column:{self.name}:{privilege}:{column}"
                for privilege in self.privileges
                for column in self.columns
            )
        return frozenset(f"table:{self.name}:{privilege}" for privilege in self.privileges)

    def acl_tokens(self) -> frozenset[str]:
        """Describe the catalog entries of this grant as `read_privilege_snapshot` returns them."""
        if self.is_function:
            return frozenset({f"acl:function:public.{self.name}:{RUNTIME_ROLE}:EXECUTE"})
        return frozenset(
            f"acl:column:public.{self.name}.{column}:{RUNTIME_ROLE}:{privilege}"
            if column
            else f"acl:table:public.{self.name}:{RUNTIME_ROLE}:{privilege}"
            for privilege in self.privileges
            for column in self.columns or ("",)
        )

    def statement(self) -> str:
        self.validate()
        if self.is_function:
            return f"GRANT EXECUTE ON FUNCTION public.{self.name} TO {RUNTIME_ROLE}"
        columns = f" ({', '.join(self.columns)})" if self.columns else ""
        privileges = ", ".join(f"{privilege}{columns}" for privilege in self.privileges)
        return f"GRANT {privileges} ON TABLE public.{self.name} TO {RUNTIME_ROLE}"


@dataclass(frozen=True)
class GrantDelta:
    """One separately authorized grant change, available from `minimum_revision`."""

    delta_id: str
    minimum_revision: str
    source: str
    grants: tuple[ObjectGrant, ...]

    def tokens(self) -> frozenset[str]:
        return frozenset().union(*(grant.tokens() for grant in self.grants))

    def acl_tokens(self) -> frozenset[str]:
        return frozenset().union(*(grant.acl_tokens() for grant in self.grants))


@dataclass(frozen=True)
class BoundaryGrants:
    """The complete set of privileges one reviewed migration may introduce."""

    predecessor: str
    grants: tuple[ObjectGrant, ...] = ()
    # New SECURITY INVOKER functions that keep PostgreSQL's default PUBLIC EXECUTE.
    public_functions: tuple[str, ...] = ()

    def tokens(self) -> frozenset[str]:
        for grant in self.grants:
            grant.validate()
        if not set(self.public_functions) <= PUBLIC_FUNCTIONS:
            raise GrantRejected("Function is not reviewed for PUBLIC EXECUTE")
        return frozenset().union(
            *(grant.tokens() | grant.acl_tokens() for grant in self.grants),
            *(
                {f"PUBLIC:function:{name}", f"acl:function:public.{name}:PUBLIC:EXECUTE"}
                for name in self.public_functions
            ),
        )


_READ_WRITE = ("SELECT", "INSERT", "UPDATE")


def _tables(privileges: tuple[str, ...], *names: str) -> tuple[ObjectGrant, ...]:
    return tuple(ObjectGrant(name, privileges) for name in names)


def _execute(*names: str) -> tuple[ObjectGrant, ...]:
    return tuple(ObjectGrant(name, ("EXECUTE",)) for name in names)


GRANT_DELTAS: tuple[GrantDelta, ...] = (
    GrantDelta(
        "accounts",
        "0003_row_level_security",
        "DB-03",
        (
            *_tables(_READ_WRITE, "users", "user_sessions"),
            *_tables(("SELECT", "INSERT"), "user_profiles"),
        ),
    ),
    GrantDelta(
        "email_outbox",
        "0003_row_level_security",
        "DB-04, narrowed to the columns the worker and webhook write",
        (
            *_tables(("SELECT", "INSERT"), "email_outbox"),
            ObjectGrant(
                "email_outbox",
                ("UPDATE",),
                (
                    "status",
                    "attempts",
                    "last_error",
                    "send_after",
                    "sent_at",
                    "delivered_at",
                    "failed_at",
                    "provider_message_id",
                    "updated_at",
                ),
            ),
        ),
    ),
    GrantDelta(
        "email_verification",
        "0003_row_level_security",
        "DB-05",
        _tables(_READ_WRITE, "email_verification_tokens"),
    ),
    GrantDelta(
        "password_reset",
        "0003_row_level_security",
        "DB-08",
        _tables(_READ_WRITE, "password_reset_tokens"),
    ),
    GrantDelta(
        "profile_update",
        "0003_row_level_security",
        "DB-06 (T-14P)",
        (
            ObjectGrant(
                "user_profiles",
                ("UPDATE",),
                (
                    "full_name",
                    "phone",
                    "gender",
                    "preferred_budget_min",
                    "preferred_budget_max",
                    "preferred_areas",
                    "updated_at",
                ),
            ),
        ),
    ),
    GrantDelta(
        "catalog",
        "0003_row_level_security",
        "DB-06 (T-12, T-15)",
        _tables(_READ_WRITE, "locations", "institutions", "amenities", "property_categories"),
    ),
    GrantDelta(
        "outbox_status",
        "0003_row_level_security",
        "DB-06 (T-12)",
        _tables(("SELECT",), "admin_email_outbox_status"),
    ),
    GrantDelta(
        "audit",
        "0003_row_level_security",
        "DB-06 (T-12)",
        _tables(("SELECT", "INSERT"), "audit_logs"),
    ),
    GrantDelta(
        "admin_mfa",
        "0004_admin_mfa",
        "DB-06 (T-13)",
        _tables(_READ_WRITE, "admin_mfa", "admin_recovery_codes", "admin_mfa_challenges"),
    ),
    GrantDelta(
        "host_applications",
        "0005_host_applications",
        "T-16 report",
        (
            *_tables(_READ_WRITE, "host_applications"),
            *_tables(("SELECT", "INSERT"), "verification_documents"),
        ),
    ),
    GrantDelta(
        "properties",
        "0007_property_moderation",
        "T-18 and T-22 reports",
        (
            *_execute("dormiostay_public_location(uuid)", "dormiostay_is_eligible_owner(uuid)"),
            *_tables(_READ_WRITE, "properties", "property_locations", "room_configurations"),
            *_tables(("SELECT",), "property_images"),
            *_tables(("SELECT", "INSERT", "DELETE"), "property_amenities"),
        ),
    ),
    GrantDelta(
        "property_images",
        "0007_property_moderation",
        "T-20 report, section 7.1",
        (
            ObjectGrant(
                "property_images",
                ("INSERT",),
                (
                    "id",
                    "property_id",
                    "cloudinary_public_id",
                    "url",
                    "alt_text",
                    "sort_order",
                    "is_cover",
                    "is_active",
                ),
            ),
            ObjectGrant(
                "property_images",
                ("UPDATE",),
                ("alt_text", "sort_order", "is_cover", "is_active", "updated_at"),
            ),
        ),
    ),
    GrantDelta(
        "public_locations",
        "0008_public_property_locations",
        "T-24 report",
        _tables(("SELECT",), "public_property_locations"),
    ),
    GrantDelta(
        "public_owner_set",
        "0009_public_listing_owner_set",
        "T-24 report, section 14",
        _execute("dormiostay_public_listing_owner_ids()"),
    ),
    GrantDelta(
        "saved_properties",
        "0010_saved_properties",
        "T-28 report",
        (
            *_tables(("SELECT", "DELETE"), "saved_properties"),
            ObjectGrant("saved_properties", ("INSERT",), ("user_id", "property_id")),
        ),
    ),
    GrantDelta(
        "visits",
        "0011_visits",
        "T-29 report, section 12.2",
        (
            *_tables(("SELECT",), "visits", "visit_events"),
            ObjectGrant(
                "visits",
                ("INSERT",),
                (
                    "id",
                    "property_id",
                    "room_configuration_id",
                    "tenant_id",
                    "requested_datetime",
                    "message",
                ),
            ),
            ObjectGrant(
                "visits",
                ("UPDATE",),
                (
                    "status",
                    "proposed_datetime",
                    "owner_response_note",
                    "tenant_confirmed_completed_at",
                    "updated_at",
                ),
            ),
            *_execute("dormiostay_visit_participants(uuid)"),
        ),
    ),
    # 0012_owner_availability (T-23) adds no delta: its trigger uses the privileges above.
    GrantDelta(
        "notifications",
        "0014_notifications",
        "T-31 report",
        (
            *_tables(("SELECT", "INSERT"), "notifications"),
            ObjectGrant("notifications", ("UPDATE",), ("read_at", "updated_at")),
            *_tables(("SELECT",), "admin_email_outbox_summary"),
        ),
    ),
    GrantDelta(
        "reports_moderation",
        "0015_reports_moderation",
        "T-32 report",
        (
            *_tables(("SELECT",), "reports", "moderation_actions"),
            ObjectGrant(
                "reports",
                ("INSERT",),
                (
                    "id",
                    "reporter_id",
                    "target_type",
                    "target_id",
                    "visit_id",
                    "reason",
                    "details",
                ),
            ),
            ObjectGrant("reports", ("UPDATE",), ("status", "review_version", "updated_at")),
            ObjectGrant(
                "moderation_actions",
                ("INSERT",),
                (
                    "id",
                    "report_id",
                    "admin_id",
                    "action",
                    "target_type",
                    "target_id",
                    "internal_note",
                    "user_facing_reason",
                ),
            ),
            *_execute("dormiostay_visit_counterparty(uuid)"),
        ),
    ),
    GrantDelta(
        "policy_acceptances",
        "0016_policy_acceptances",
        "T-44 report",
        (ObjectGrant("policy_acceptances", ("INSERT",), ("user_id", "document", "version")),),
    ),
    GrantDelta(
        "listing_daily_views",
        "0017_listing_daily_views",
        "Owner view history",
        (
            *_tables(("SELECT",), "listing_daily_views"),
            ObjectGrant(
                "listing_daily_views", ("INSERT",), ("property_id", "view_date", "view_count")
            ),
            ObjectGrant("listing_daily_views", ("UPDATE",), ("view_count",)),
        ),
    ),
    GrantDelta(
        "property_reviews",
        "0018_property_reviews",
        "Visit-gated reviews",
        (
            *_tables(("SELECT",), "property_reviews"),
            ObjectGrant(
                "property_reviews",
                ("INSERT",),
                (
                    "id",
                    "property_id",
                    "tenant_id",
                    "visit_request_id",
                    "rating",
                    "cleanliness_rating",
                    "food_rating",
                    "wifi_power_rating",
                    "safety_rating",
                    "comment",
                ),
            ),
            ObjectGrant(
                "property_reviews",
                ("UPDATE",),
                (
                    "rating",
                    "cleanliness_rating",
                    "food_rating",
                    "wifi_power_rating",
                    "safety_rating",
                    "comment",
                    "owner_reply",
                    "owner_replied_at",
                    "status",
                    "moderation_reason",
                    "deleted_at",
                    "updated_at",
                ),
            ),
            *_execute("dormiostay_review_author_names(uuid[])"),
        ),
    ),
    GrantDelta(
        "home_hero_themes",
        "0019_home_hero_themes",
        "Dynamic seasonal home hero themes",
        (
            *_tables(("SELECT",), "home_hero_themes"),
            ObjectGrant(
                "home_hero_themes",
                ("INSERT",),
                (
                    "id",
                    "title",
                    "media_type",
                    "media_url",
                    "poster_url",
                    "mobile_media_url",
                    "mobile_poster_url",
                    "greeting_prefix",
                    "badge_text",
                    "overlay_opacity",
                    "target_platform",
                    "starts_at",
                    "ends_at",
                    "priority",
                    "is_active",
                    "created_by",
                    "updated_by",
                ),
            ),
            ObjectGrant(
                "home_hero_themes",
                ("UPDATE",),
                (
                    "title",
                    "media_type",
                    "media_url",
                    "poster_url",
                    "mobile_media_url",
                    "mobile_poster_url",
                    "greeting_prefix",
                    "badge_text",
                    "overlay_opacity",
                    "target_platform",
                    "starts_at",
                    "ends_at",
                    "priority",
                    "is_active",
                    "updated_by",
                    "deleted_at",
                    "updated_at",
                ),
            ),
        ),
    ),
)


# Keyed by the migration's own revision. No reviewed migration grants anything to the runtime role;
# four functions only keep their default PUBLIC EXECUTE. A migration without an entry cannot run.
BOUNDARY_GRANTS: dict[str, BoundaryGrants] = {
    "0002_email_outbox": BoundaryGrants("0001_foundation"),
    "0003_row_level_security": BoundaryGrants(
        "0002_email_outbox",
        public_functions=(
            "dormiostay_current_user_id()",
            "dormiostay_protect_users_sensitive_columns()",
        ),
    ),
    "0004_admin_mfa": BoundaryGrants("0003_row_level_security"),
    "0005_host_applications": BoundaryGrants(
        "0004_admin_mfa",
        public_functions=("dormiostay_protect_host_application_review_columns()",),
    ),
    "0006_properties": BoundaryGrants("0005_host_applications"),
    "0007_property_moderation": BoundaryGrants("0006_properties"),
    "0008_public_property_locations": BoundaryGrants("0007_property_moderation"),
    "0009_public_listing_owner_set": BoundaryGrants("0008_public_property_locations"),
    "0010_saved_properties": BoundaryGrants("0009_public_listing_owner_set"),
    "0011_visits": BoundaryGrants(
        "0010_saved_properties",
        public_functions=("dormiostay_protect_visit_columns()",),
    ),
    "0012_owner_availability": BoundaryGrants("0011_visits"),
    "0013_lookup_function_context": BoundaryGrants("0012_owner_availability"),
    "0014_notifications": BoundaryGrants("0013_lookup_function_context"),
    "0015_reports_moderation": BoundaryGrants("0014_notifications"),
    "0016_policy_acceptances": BoundaryGrants("0015_reports_moderation"),
    "0017_listing_daily_views": BoundaryGrants("0016_policy_acceptances"),
    "0018_property_reviews": BoundaryGrants("0017_listing_daily_views"),
    "0019_home_hero_themes": BoundaryGrants("0018_property_reviews"),
}


def boundary_tokens(predecessor: str, target: str) -> frozenset[str]:
    """Return exactly what the migration from `predecessor` to `target` may introduce."""
    boundary = BOUNDARY_GRANTS.get(target)
    if boundary is None or boundary.predecessor != predecessor:
        raise GrantRejected("Migration boundary has no reviewed grant entry")
    return boundary.tokens()


def authorize_grant_delta(
    delta_id: str, authorization: str | None, current_revision: str
) -> GrantDelta:
    """Return one delta if it is listed, separately authorized and available at this revision."""
    delta = next((item for item in GRANT_DELTAS if item.delta_id == delta_id), None)
    if delta is None:
        raise GrantRejected("Grant delta is not in the reviewed allowlist")
    if authorization != f"staging:grant:{delta_id}":
        raise GrantRejected("Each grant delta requires its own explicit authorization")
    if current_revision not in REVISION_CHAIN or REVISION_CHAIN.index(
        current_revision
    ) < REVISION_CHAIN.index(delta.minimum_revision):
        raise GrantRejected("Grant delta is not available at this revision")
    for grant in delta.grants:
        grant.validate()
    return delta


def allowed_privileges(revision: str) -> frozenset[str]:
    """Return every runtime privilege that may exist at `revision`."""
    limit = REVISION_CHAIN.index(revision)
    return frozenset().union(
        *(
            delta.tokens()
            for delta in GRANT_DELTAS
            if REVISION_CHAIN.index(delta.minimum_revision) <= limit
        )
    )


_PRIVILEGES_SQL = """
WITH rel AS (
  SELECT c.oid, c.relname, c.relkind, c.relacl FROM pg_class c
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'm', 'S', 'f', 'p')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass
                    AND d.objid = c.oid AND d.deptype = 'e')
), fn AS (
  SELECT p.oid, p.proname || '(' || oidvectortypes(p.proargtypes) || ')' AS name,
         coalesce(p.proacl, acldefault('f', p.proowner)) AS acl
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass
                    AND d.objid = p.oid AND d.deptype = 'e')
), col AS (
  SELECT rel.oid, rel.relname, a.attnum, a.attname, a.attacl
  FROM rel JOIN pg_attribute a ON a.attrelid = rel.oid AND NOT a.attisdropped
  WHERE rel.relkind <> 'S'
), acl AS (
  SELECT 'table:' || relname AS name, x.* FROM rel, aclexplode(relacl) x
  UNION ALL SELECT 'column:' || relname || '.' || attname, x.* FROM col, aclexplode(attacl) x
  UNION ALL SELECT 'function:' || fn.name, x.* FROM fn, aclexplode(fn.acl) x
  UNION ALL SELECT 'default_acl', x.* FROM pg_default_acl, aclexplode(defaclacl) x
), outer_acl AS (
  SELECT 'database' AS name, x.* FROM pg_database, aclexplode(datacl) x
  WHERE datname = current_database()
  UNION ALL SELECT 'schema:' || nspname, x.* FROM pg_namespace, aclexplode(nspacl) x
  UNION ALL SELECT 'parameter:' || parname, x.* FROM pg_parameter_acl, aclexplode(paracl) x
)
SELECT 'table:' || relname || ':' || priv
FROM rel, unnest(CAST(:table_privileges AS text[])) AS priv
WHERE relkind <> 'S' AND has_table_privilege(:role, rel.oid, priv)
UNION ALL
SELECT 'sequence:' || relname || ':' || priv
FROM rel, unnest(ARRAY['USAGE', 'SELECT', 'UPDATE']) AS priv
WHERE CASE WHEN relkind = 'S' THEN has_sequence_privilege(:role, rel.oid, priv) ELSE false END
UNION ALL
SELECT 'column:' || relname || ':' || priv || ':' || attname
FROM col, unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) AS priv
WHERE NOT has_table_privilege(:role, col.oid, priv)
  AND has_column_privilege(:role, col.oid, col.attnum, priv)
UNION ALL
SELECT 'function:' || fn.name FROM fn
WHERE has_function_privilege(:role, fn.oid, 'EXECUTE')
  AND NOT EXISTS (SELECT 1 FROM aclexplode(fn.acl) x WHERE x.grantee = 0)
UNION ALL
SELECT 'PUBLIC:' || name FROM acl WHERE grantee = 0 AND name <> 'default_acl'
UNION ALL
SELECT 'default_acl' FROM acl
WHERE name = 'default_acl' AND (grantee = 0 OR grantee = to_regrole(:role))
UNION ALL
SELECT 'grant_option:' || name FROM acl
WHERE is_grantable AND (grantee = 0 OR grantee = to_regrole(:role))
UNION ALL
SELECT 'schema:' || n.nspname || ':' || priv
FROM pg_namespace n, unnest(ARRAY['USAGE', 'CREATE']) AS priv
WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname NOT IN ('public', 'information_schema')
  AND has_schema_privilege(:role, n.oid, priv)
UNION ALL
SELECT 'grant_option:' || name || ':' || privilege_type FROM outer_acl
WHERE is_grantable AND grantee = to_regrole(:role)
UNION ALL
SELECT name || ':' || privilege_type FROM outer_acl
WHERE (name = 'database' AND privilege_type <> 'CONNECT' AND grantee = to_regrole(:role))
   OR (name LIKE 'parameter:%' AND (grantee = 0 OR grantee = to_regrole(:role)))
"""


async def read_runtime_privileges(connection: AsyncConnection) -> frozenset[str]:
    """Read the runtime role's effective privileges and every PUBLIC privilege.

    On the database, only grants made directly to the role are reported. TEMPORARY inherited from
    PUBLIC is PostgreSQL's default and is accepted for staging (T-05 plan, Decision B); the same
    privilege granted directly is not.
    """
    privileges = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]
    if int(await connection.scalar(text("SHOW server_version_num")) or 0) >= 170000:
        privileges.append("MAINTAIN")
    rows = await connection.scalars(
        text(_PRIVILEGES_SQL), {"role": RUNTIME_ROLE, "table_privileges": privileges}
    )
    return frozenset(rows.all())


# Every ACL entry, owner, role attribute and role membership in the database, for every grantee, so
# that a change is visible whoever receives it and whichever schema it is in. An owner's implicit
# privileges are omitted because ownership has its own token. System and extension objects report
# only explicit ACLs: their default PUBLIC privileges come with PostgreSQL or the extension, which
# has its own token. PostgreSQL gives every type PUBLIC USAGE, including the row type of each table,
# so the default is reported only for standalone types.
_SNAPSHOT_SQL = """
WITH nsp AS (
  SELECT oid, nspname, nspowner, nspacl,
         nspname IN ('pg_catalog', 'information_schema', 'pg_toast') AS builtin
  FROM pg_namespace WHERE nspname !~ '^pg_(toast_)?temp_'
), ext AS (
  SELECT classid, objid FROM pg_depend WHERE deptype = 'e'
), rel AS (
  SELECT c.oid, nsp.nspname || '.' || c.relname AS name, c.relkind, c.relowner, c.relacl,
         EXISTS (SELECT 1 FROM ext WHERE classid = 'pg_class'::regclass AND objid = c.oid)
           AS member
  FROM pg_class c JOIN nsp ON nsp.oid = c.relnamespace
), fn AS (
  SELECT nsp.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' AS name,
         p.proowner, p.proacl, nsp.builtin,
         EXISTS (SELECT 1 FROM ext WHERE classid = 'pg_proc'::regclass AND objid = p.oid) AS member
  FROM pg_proc p JOIN nsp ON nsp.oid = p.pronamespace
), typ AS (
  SELECT nsp.nspname || '.' || t.typname AS name, t.typowner, t.typacl,
         nsp.builtin OR t.typtype NOT IN ('e', 'd', 'r', 'm') AS implicit,
         EXISTS (SELECT 1 FROM ext WHERE classid = 'pg_type'::regclass AND objid = t.oid) AS member
  FROM pg_type t JOIN nsp ON nsp.oid = t.typnamespace
), obj (kind, name, owner, acl, member) AS (
  SELECT CASE WHEN relkind = 'S' THEN 'sequence' ELSE 'table' END, name, relowner, relacl, member
  FROM rel
  UNION ALL
  SELECT 'column', rel.name || '.' || a.attname, rel.relowner, a.attacl, true
  FROM rel JOIN pg_attribute a ON a.attrelid = rel.oid
  WHERE a.attacl IS NOT NULL AND NOT a.attisdropped
  UNION ALL
  SELECT 'function', name, proowner,
         CASE WHEN builtin OR member THEN proacl
              ELSE coalesce(proacl, acldefault('f', proowner)) END, member
  FROM fn
  UNION ALL
  SELECT 'type', name, typowner,
         CASE WHEN implicit OR member THEN typacl
              ELSE coalesce(typacl, acldefault('T', typowner)) END, member
  FROM typ
  UNION ALL
  SELECT 'schema', nspname, nspowner, nspacl, false FROM nsp
  UNION ALL
  SELECT 'database', datname, datdba, coalesce(datacl, acldefault('d', datdba)), false
  FROM pg_database WHERE datname = current_database()
  UNION ALL
  SELECT 'language', lanname, lanowner, lanacl, false FROM pg_language
  UNION ALL
  SELECT 'large_object', oid::text, lomowner, lomacl, false FROM pg_largeobject_metadata
  UNION ALL
  SELECT 'foreign_data_wrapper', fdwname, fdwowner, fdwacl, false FROM pg_foreign_data_wrapper
  UNION ALL
  SELECT 'foreign_server', srvname, srvowner, srvacl, false FROM pg_foreign_server
  UNION ALL
  SELECT 'tablespace', spcname, spcowner, spcacl, false FROM pg_tablespace
  UNION ALL
  SELECT 'parameter', parname, 10, paracl, true FROM pg_parameter_acl
  UNION ALL
  SELECT 'default', concat_ws('/', pg_get_userbyid(d.defaclrole), coalesce(nsp.nspname, '*'),
                              d.defaclobjtype::text), d.defaclrole, d.defaclacl, true
  FROM pg_default_acl d LEFT JOIN nsp ON nsp.oid = d.defaclnamespace
)
SELECT concat_ws(':', 'acl', obj.kind, obj.name,
                 CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END,
                 x.privilege_type, CASE WHEN x.is_grantable THEN 'GRANT_OPTION' END)
FROM obj, aclexplode(obj.acl) x WHERE x.grantee <> obj.owner
UNION ALL
SELECT concat_ws(':', 'owner', kind, name, pg_get_userbyid(owner))
FROM obj WHERE NOT member AND owner <> current_user::regrole
UNION ALL
SELECT concat_ws(':', 'extension', extname, pg_get_userbyid(extowner)) FROM pg_extension
UNION ALL
SELECT concat_ws(':', 'role', r.rolname, a.name)
FROM pg_roles r, LATERAL (VALUES
  ('EXISTS', true), ('LOGIN', r.rolcanlogin), ('SUPERUSER', r.rolsuper),
  ('BYPASSRLS', r.rolbypassrls), ('CREATEDB', r.rolcreatedb), ('CREATEROLE', r.rolcreaterole),
  ('REPLICATION', r.rolreplication), ('INHERIT', r.rolinherit)
) AS a (name, enabled) WHERE a.enabled
UNION ALL
SELECT concat_ws(':', 'membership', pg_get_userbyid(m.roleid), pg_get_userbyid(m.member),
                 (to_jsonb(m) - 'oid' - 'roleid' - 'member' - 'grantor')::text)
FROM pg_auth_members m
"""


async def read_privilege_snapshot(connection: AsyncConnection) -> frozenset[str]:
    """Read every privilege that a migration could change, for an exact before/after comparison.

    It combines the runtime role's effective privileges, which include inherited ones, with the
    underlying ACLs, owners, role attributes and memberships.
    """
    rows = await connection.scalars(text(_SNAPSHOT_SQL))
    return frozenset(rows.all()) | await read_runtime_privileges(connection)


def unexpected_privileges(actual: frozenset[str], revision: str) -> frozenset[str]:
    """Return privileges outside the allowlist for `revision`. An empty result is safe."""
    allowed = allowed_privileges(revision)
    public = {f"PUBLIC:function:{name}" for name in PUBLIC_FUNCTIONS}
    return frozenset(
        token
        for token in actual - allowed - public
        # A column privilege is also covered by an allowed privilege on the whole table.
        if not (
            token.startswith("column:") and f"table:{':'.join(token.split(':')[1:3])}" in allowed
        )
    )
