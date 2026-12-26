"""Incremental staging migrations: exactly one reviewed revision per authorized run.

Selected with `MIGRATION_MODE=incremental`. The default mode keeps its empty-schema rule for a
fresh foundation installation, so it refuses the existing staging database. This mode is the
opposite: it accepts only a verified, unmodified reviewed revision, starting from
`0001_foundation`, and moves it forward by one step.

Verification, the migration and the checks on its result share one transaction that holds an
exclusive lock. If any check fails, nothing is committed.
"""

from __future__ import annotations

import os
import urllib.request
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

from sqlalchemy import text
from sqlalchemy.engine import URL, Connection
from sqlalchemy.ext.asyncio import AsyncConnection

from app.db.grant_allowlist import (
    RUNTIME_ROLE,
    GrantDelta,
    GrantRejected,
    authorize_grant_delta,
    boundary_tokens,
    read_privilege_snapshot,
    read_runtime_privileges,
    unexpected_privileges,
)
from app.db.grant_guard import resolve_grant_target, verify_grant_connection
from app.db.migration_guard import (
    ApprovedTargetIdentity,
    detect_migration_action,
    is_offline_migration_requested,
    resolve_migration_target,
)
from app.db.migration_inventory import (
    REVISION_CHAIN,
    count_foreign_owned_objects,
    expected_inventory,
    read_inventory,
)

INCREMENTAL_MODE = "incremental"
# Arbitrary fixed key shared by every incremental migration and grant run on the database.
COORDINATION_LOCK_KEY = 4_407_000_001

# Reason code and the SQL condition that must be false. `r` is the runtime role's pg_roles row.
# pg_shdepend records the owner of every kind of object in this database, and of the database.
_RUNTIME_ROLE_VIOLATIONS: tuple[tuple[str, str], ...] = (
    ("runtime_role_superuser", "r.rolsuper"),
    ("runtime_role_bypassrls", "r.rolbypassrls"),
    ("runtime_role_createdb", "r.rolcreatedb"),
    ("runtime_role_createrole", "r.rolcreaterole"),
    ("runtime_role_replication", "r.rolreplication"),
    ("runtime_role_login_disabled", "NOT r.rolcanlogin"),
    (
        "runtime_role_has_memberships",
        "EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)",
    ),
    (
        "runtime_role_owns_objects",
        "EXISTS (SELECT 1 FROM pg_shdepend d WHERE d.refclassid = 'pg_authid'::regclass "
        "AND d.refobjid = r.oid AND d.deptype = 'o' AND d.dbid IN "
        "(0, (SELECT oid FROM pg_database WHERE datname = current_database())))",
    ),
    (
        "runtime_role_connect_missing",
        "NOT has_database_privilege(r.oid, current_database(), 'CONNECT')",
    ),
    ("runtime_role_schema_usage_missing", "NOT has_schema_privilege(r.oid, 'public', 'USAGE')"),
    ("runtime_role_schema_create", "has_schema_privilege(r.oid, 'public', 'CREATE')"),
    ("runtime_role_database_create", "has_database_privilege(r.oid, current_database(), 'CREATE')"),
)
_RUNTIME_ROLE_SQL = (
    "SELECT "
    + ", ".join(condition for _, condition in _RUNTIME_ROLE_VIOLATIONS)
    + " FROM pg_roles r WHERE r.rolname = :role"
)


class IncrementalMigrationError(RuntimeError):
    """A rejection identified by a fixed reason code. It never carries connection details."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class IncrementalPlan:
    """One authorized step against the verified staging target."""

    url: URL
    identity: ApprovedTargetIdentity
    predecessor: str
    target: str


def required_confirmation(predecessor: str, target: str) -> str:
    """Return the confirmation that authorizes exactly one step."""
    return f"staging:{predecessor}:{target}"


def _requested_revision(environment: Any) -> str:
    """Return the revision named by `alembic upgrade`; reject every other command and form."""
    options = getattr(environment, "context_opts", None)
    if not isinstance(options, dict):
        raise IncrementalMigrationError("command_unknown")
    command = getattr(options.get("fn"), "__name__", "")
    if command == "downgrade":
        raise IncrementalMigrationError("downgrade_rejected")
    if command == "do_stamp":
        raise IncrementalMigrationError("stamp_rejected")
    if command != "upgrade":
        raise IncrementalMigrationError("command_not_upgrade")
    revision = options.get("destination_rev")
    if options.get("starting_rev") is not None or revision not in REVISION_CHAIN[1:]:
        # Covers head, heads, relative steps, ranges, abbreviations and the foundation itself.
        raise IncrementalMigrationError("explicit_next_revision_required")
    return str(revision)


def _verify_script_chain(script: Any) -> None:
    """Require the migration files to be exactly the reviewed linear history, whatever the step."""
    try:
        # From every head down to the base, so an extra head or branch is included.
        history = [
            (item.revision, item.down_revision, item.dependencies)
            for item in script.walk_revisions()
        ]
    except Exception:
        raise IncrementalMigrationError("script_chain_mismatch") from None
    reviewed = zip(REVISION_CHAIN, (None, *REVISION_CHAIN), strict=False)
    if history[::-1] != [(revision, previous, None) for revision, previous in reviewed]:
        raise IncrementalMigrationError("script_chain_mismatch")


def resolve_incremental_plan(
    direct_url: str | None,
    environment: Any,
    *,
    control_plane_transport: Any = None,
    control_plane_opener: urllib.request.OpenerDirector | None = None,
) -> IncrementalPlan:
    """Validate the mode, command, confirmation and target before any database connection."""
    config = getattr(environment, "config", None)
    if os.environ.get("MIGRATION_MODE") != INCREMENTAL_MODE:
        raise IncrementalMigrationError("mode_unknown")
    if os.environ.get("TEST_DATABASE_NAME"):
        raise IncrementalMigrationError("disposable_override_rejected")
    if is_offline_migration_requested(config, environment):
        raise IncrementalMigrationError("offline_rejected")
    target = _requested_revision(environment)
    if detect_migration_action(config, environment) != "upgrade":
        raise IncrementalMigrationError("downgrade_rejected")
    predecessor = REVISION_CHAIN[REVISION_CHAIN.index(target) - 1]
    _verify_script_chain(getattr(environment, "script", None))

    if os.environ.get("MIGRATION_ENVIRONMENT") != "staging":
        raise IncrementalMigrationError("staging_environment_required")
    if os.environ.get("MIGRATION_CONFIRMATION") != required_confirmation(predecessor, target):
        raise IncrementalMigrationError("confirmation_mismatch")

    try:
        hostname = urlparse(direct_url or "").hostname or ""
    except ValueError:
        raise IncrementalMigrationError("target_rejected") from None
    if "-pooler" in hostname:
        raise IncrementalMigrationError("pooled_connection_rejected")
    try:
        url, identity = resolve_migration_target(
            direct_url,
            migration_env="staging",
            migration_confirmation="staging",
            config=config,
            context_obj=environment,
            control_plane_transport=control_plane_transport,
            control_plane_opener=control_plane_opener,
        )
    except Exception:
        raise IncrementalMigrationError("target_rejected") from None
    if not isinstance(identity, ApprovedTargetIdentity):
        raise IncrementalMigrationError("target_rejected")
    return IncrementalPlan(url=url, identity=identity, predecessor=predecessor, target=target)


async def verify_runtime_role_security(connection: AsyncConnection) -> None:
    """Require every security property of the runtime role. The same check runs before and after."""
    row = (await connection.execute(text(_RUNTIME_ROLE_SQL), {"role": RUNTIME_ROLE})).first()
    if row is None:
        raise IncrementalMigrationError("runtime_role_missing")
    for (reason, _), violated in zip(_RUNTIME_ROLE_VIOLATIONS, row, strict=True):
        if violated is not False:
            raise IncrementalMigrationError(reason)


async def verify_revision_state(connection: AsyncConnection, revision: str) -> None:
    """Require the exact revision, objects, ownership and no privilege beyond the allowlist."""
    versions = (
        await connection.scalars(text("SELECT version_num FROM public.alembic_version"))
    ).all()
    if versions != [revision]:
        raise IncrementalMigrationError("revision_mismatch")
    if await read_inventory(connection) != expected_inventory(revision):
        raise IncrementalMigrationError("object_inventory_mismatch")
    if await count_foreign_owned_objects(connection) != 0:
        raise IncrementalMigrationError("object_ownership_mismatch")
    if unexpected_privileges(await read_runtime_privileges(connection), revision):
        raise IncrementalMigrationError("privilege_outside_allowlist")


async def _verify_identity(connection: AsyncConnection, identity: ApprovedTargetIdentity) -> None:
    """Verify TLS, Neon identity, the connected roles and the schema that unqualified names use."""
    try:
        await verify_grant_connection(connection, identity)
    except Exception:
        raise IncrementalMigrationError("connection_identity_rejected") from None
    if await connection.scalar(text("SELECT current_schema()")) != "public":
        raise IncrementalMigrationError("unexpected_search_path")


async def _verify_identity_and_lock(
    connection: AsyncConnection, identity: ApprovedTargetIdentity
) -> None:
    """Verify the connection, then take the exclusive locks for this transaction."""
    await _verify_identity(connection, identity)
    acquired = await connection.scalar(
        text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": COORDINATION_LOCK_KEY}
    )
    if acquired is not True:
        raise IncrementalMigrationError("coordination_lock_held")
    if await connection.scalar(text("SELECT to_regclass('public.alembic_version')")) is None:
        raise IncrementalMigrationError("baseline_missing")
    # Also excludes an Alembic process that does not use the advisory lock.
    try:
        await connection.execute(
            text("LOCK TABLE public.alembic_version IN SHARE ROW EXCLUSIVE MODE NOWAIT")
        )
    except Exception:
        raise IncrementalMigrationError("coordination_lock_held") from None


def _verify_boundary_delta(
    before: frozenset[str], after: frozenset[str], authorized: frozenset[str]
) -> None:
    """Require the privileges a migration changed to equal those reviewed for its boundary."""
    added = after - before
    if added - authorized:
        raise IncrementalMigrationError("unauthorized_privilege_change")
    if authorized - added:
        raise IncrementalMigrationError("reviewed_privilege_missing")
    if before - after:
        raise IncrementalMigrationError("unauthorized_privilege_removal")


def _verify_grant_delta(before: frozenset[str], after: frozenset[str], delta: GrantDelta) -> None:
    """Require a grant to add nothing but its delta and to remove nothing.

    Parts of a delta may already be held, so what it adds may be less than the whole delta.
    """
    granted = delta.tokens()
    if after - before - granted - delta.acl_tokens():
        raise IncrementalMigrationError("unauthorized_privilege_change")
    # A column privilege is no longer reported separately once the delta grants it on the whole
    # table. Its ACL entry has its own token, which must remain.
    absorbed = {
        token
        for token in before
        if token.startswith("column:") and f"table:{':'.join(token.split(':')[1:3])}" in granted
    }
    if before - after - absorbed:
        raise IncrementalMigrationError("unauthorized_privilege_removal")


async def run_incremental_upgrade(
    connection: AsyncConnection,
    plan: IncrementalPlan,
    migrate: Callable[[Connection], None],
) -> None:
    """Apply one step. Every check runs inside the transaction that makes the change."""
    if connection.in_transaction():
        raise IncrementalMigrationError("connection_already_in_transaction")
    async with connection.begin():
        await _verify_identity_and_lock(connection, plan.identity)
        await verify_runtime_role_security(connection)
        await verify_revision_state(connection, plan.predecessor)
        try:
            authorized = boundary_tokens(plan.predecessor, plan.target)
        except GrantRejected:
            raise IncrementalMigrationError("boundary_not_reviewed") from None
        before = await read_privilege_snapshot(connection)
        try:
            await connection.run_sync(migrate)
        except Exception:
            raise IncrementalMigrationError("migration_statement_failed") from None
        await _verify_identity(connection, plan.identity)
        await verify_runtime_role_security(connection)
        _verify_boundary_delta(before, await read_privilege_snapshot(connection), authorized)
        await verify_revision_state(connection, plan.target)

    # The change is durable from here. A failure below needs investigation, not a retry.
    async with connection.begin():
        await connection.execute(text("SET TRANSACTION READ ONLY"))
        try:
            await verify_runtime_role_security(connection)
            await verify_revision_state(connection, plan.target)
        except Exception:
            raise IncrementalMigrationError("committed_but_unverified") from None


def resolve_staging_operation(
    direct_url: str | None,
    *,
    control_plane_transport: Any = None,
    control_plane_opener: urllib.request.OpenerDirector | None = None,
) -> tuple[URL, ApprovedTargetIdentity]:
    """Validate the target of a grant or seed run before any database connection."""
    if os.environ.get("TEST_DATABASE_NAME"):
        raise IncrementalMigrationError("disposable_override_rejected")
    if os.environ.get("MIGRATION_ENVIRONMENT") != "staging":
        raise IncrementalMigrationError("staging_environment_required")
    try:
        return resolve_grant_target(
            direct_url,
            migration_env="staging",
            migration_confirmation="staging",
            target_role=RUNTIME_ROLE,
            control_plane_transport=control_plane_transport,
            control_plane_opener=control_plane_opener,
        )
    except Exception:
        raise IncrementalMigrationError("target_rejected") from None


@asynccontextmanager
async def verified_staging_transaction(
    connection: AsyncConnection, identity: ApprovedTargetIdentity, *, dry_run: bool
) -> AsyncIterator[str]:
    """Hold one locked transaction on a verified target and yield its revision.

    Everything is verified again after the body. A dry run is always rolled back.
    """
    if connection.in_transaction():
        raise IncrementalMigrationError("connection_already_in_transaction")
    async with connection.begin() as transaction:
        await _verify_identity_and_lock(connection, identity)
        revision = str(
            await connection.scalar(text("SELECT version_num FROM public.alembic_version"))
        )
        await verify_runtime_role_security(connection)
        await verify_revision_state(connection, revision)
        yield revision
        await _verify_identity(connection, identity)
        await verify_runtime_role_security(connection)
        await verify_revision_state(connection, revision)
        if dry_run:
            await transaction.rollback()


async def apply_grant_delta(
    connection: AsyncConnection,
    identity: ApprovedTargetIdentity,
    delta_id: str,
    authorization: str | None,
    *,
    dry_run: bool = False,
) -> frozenset[str]:
    """Apply one authorized grant delta under the same identity, lock and state checks.

    `identity` must come from `resolve_staging_operation`. Returns the privileges that were missing.
    A dry run reads them and executes no grant.
    """
    async with verified_staging_transaction(connection, identity, dry_run=dry_run) as revision:
        delta = authorize_grant_delta(delta_id, authorization, revision)
        missing = delta.tokens() - await read_runtime_privileges(connection)
        if not dry_run:
            before = await read_privilege_snapshot(connection)
            for grant in delta.grants:
                await connection.execute(text(grant.statement()))
            _verify_grant_delta(before, await read_privilege_snapshot(connection), delta)
            if not delta.tokens() <= await read_runtime_privileges(connection):
                raise IncrementalMigrationError("grant_not_effective")
    return missing
