#!/usr/bin/env python3
"""Read-only check of a restored database copy (T-46).

It compares a restored copy with the reviewed schema at the current migration head: every table,
column list, constraint, valid index, trigger, policy, function and forced RLS flag, plus object
ownership, the runtime role and its privileges. It prints object names, reason codes and row counts
only, never a row value, an address or a credential.

It compares names and flags. It does not compare index definitions, constraint definitions, policy
expressions or stored values.

The connection URL is read from a hidden prompt, or from standard input when that is a pipe. It is
never taken from an environment variable or an argument, so a configured database cannot be checked
by mistake and the credential does not reach the shell history. The host and database must be
repeated as arguments. Use the owner role's direct URL of the restored copy:

    python scripts/verify_restore.py --host HOST --database NAME --min-rows users=1

Exit status: 0 when the copy passes, 1 when a check fails, 2 when the target is refused.
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import sys
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

_API_ROOT = str(Path(__file__).resolve().parent.parent)
if _API_ROOT not in sys.path:
    sys.path.insert(0, _API_ROOT)

from sqlalchemy import text  # noqa: E402
from sqlalchemy.engine import URL  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine  # noqa: E402

from app.db.grant_allowlist import (  # noqa: E402
    RUNTIME_ROLE,
    allowed_privileges,
    read_runtime_privileges,
    unexpected_privileges,
)
from app.db.incremental_migration import (  # noqa: E402
    _RUNTIME_ROLE_SQL,
    _RUNTIME_ROLE_VIOLATIONS,
)
from app.db.migration_inventory import (  # noqa: E402
    REVISION_CHAIN,
    count_foreign_owned_objects,
    expected_inventory,
    read_inventory,
)
from app.db.session import _engine_url_and_connect_args, async_url  # noqa: E402

HEAD = REVISION_CHAIN[-1]
_LOOPBACK = frozenset({"localhost", "127.0.0.1", "::1"})
_TIMEOUT_SECONDS = 120
_SHOWN = 20


class TargetRefused(ValueError):
    """The target is not safe to check. The message never contains the URL."""


@dataclass(frozen=True)
class RestoreState:
    """What was read from the copy. It holds schema names and counts, never row values."""

    read_only: bool
    revisions: tuple[str, ...]
    inventory: frozenset[str]
    invalid_objects: int
    foreign_owned_objects: int
    # Reason codes of the DB-07 role rules that are broken. None means that the role is missing.
    runtime_role_violations: tuple[str, ...] | None
    privileges: frozenset[str]
    row_counts: Mapping[str, int] = field(default_factory=dict)


def expected_tables() -> frozenset[str]:
    """Return the application tables at the current head. `alembic_version` is not one of them."""
    return frozenset(
        parts[1]
        for parts in (token.split(":") for token in expected_inventory(HEAD))
        if parts[0] == "relation" and parts[2] == "r" and parts[1] != "alembic_version"
    )


def validate_target(raw_url: str, host: str, database: str) -> URL:
    """Accept only the named database, by a direct connection, with verified TLS when remote."""
    try:
        url = async_url(raw_url.strip())
    except Exception:
        raise TargetRefused("The connection URL is not a valid PostgreSQL URL.") from None
    if url.host != host or url.database != database:
        raise TargetRefused("The connection URL does not match --host and --database.")
    if url.username == RUNTIME_ROLE:
        raise TargetRefused("Use the owner role. The runtime role cannot see every object.")
    if "-pooler" in host:
        raise TargetRefused("Use the direct host, not the pooled one.")
    if host not in _LOOPBACK and url.query.get("ssl") != "verify-full":
        raise TargetRefused("A remote copy needs sslmode=verify-full.")
    return url


def _failure(label: str, names: Iterable[str]) -> list[str]:
    ordered = sorted(names)
    more = f" (and {len(ordered) - _SHOWN} more)" if len(ordered) > _SHOWN else ""
    return [f"{label}: {', '.join(ordered[:_SHOWN])}{more}"] if ordered else []


def _object_name(token: str) -> str:
    return ":".join(token.split(":")[:2])


def find_failures(state: RestoreState, min_rows: Mapping[str, int]) -> list[str]:
    """Return every way in which the copy differs from a healthy one. Empty means it passes."""
    failures: list[str] = []
    if not state.read_only:
        failures.append("The session was not read-only")
    if state.revisions != (HEAD,):
        failures.append(f"The migration head is not exactly {HEAD}")

    expected = expected_inventory(HEAD)
    forced = {
        token.split(":")[1]
        for token in state.inventory
        if token.startswith("relation:") and token.split(":")[3] == "rls_forced"
    }
    tables = expected_tables()
    failures += _failure("Tables without forced RLS, or missing", tables - forced)
    failures += _failure("Missing or changed", map(_object_name, expected - state.inventory))
    failures += _failure("Unexpected or changed", map(_object_name, state.inventory - expected))
    if state.invalid_objects:
        failures.append(f"Invalid indexes or constraints: {state.invalid_objects}")

    if state.foreign_owned_objects:
        failures.append(
            f"Application objects not owned by the connected owner: {state.foreign_owned_objects}"
        )

    if state.runtime_role_violations is None:
        failures.append(f"The role {RUNTIME_ROLE} does not exist")
    else:
        failures += _failure(f"Unsafe role {RUNTIME_ROLE}", state.runtime_role_violations)
    failures += _failure("Missing runtime privileges", allowed_privileges(HEAD) - state.privileges)
    failures += _failure(
        "Unexpected runtime privileges", unexpected_privileges(state.privileges, HEAD)
    )
    failures += [
        f"Too few rows in {table}: {state.row_counts.get(table, 0)}, expected at least {minimum}"
        for table, minimum in sorted(min_rows.items())
        if state.row_counts.get(table, 0) < minimum
    ]
    return failures


_INVALID_SQL = """
SELECT (SELECT count(*) FROM pg_index x JOIN pg_class c ON c.oid = x.indrelid
        WHERE c.relnamespace = 'public'::regnamespace AND NOT (x.indisvalid AND x.indisready))
     + (SELECT count(*) FROM pg_constraint k
        WHERE k.connamespace = 'public'::regnamespace AND NOT k.convalidated)
"""


async def read_runtime_role_violations(connection: AsyncConnection) -> tuple[str, ...] | None:
    """Apply the same role rules as a DB-07 migration, and return every broken one.

    They cover role attributes, login, memberships, ownership of the database or of any object in
    it, and the effective CONNECT, USAGE and CREATE privileges, including those held by PUBLIC.
    """
    row = (await connection.execute(text(_RUNTIME_ROLE_SQL), {"role": RUNTIME_ROLE})).first()
    if row is None:
        return None
    return tuple(
        reason
        for (reason, _), violated in zip(_RUNTIME_ROLE_VIOLATIONS, row, strict=True)
        if violated is not False
    )


async def read_state(connection: AsyncConnection) -> RestoreState:
    """Read the copy inside one read-only transaction."""
    await connection.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
    # Without this, a role that is bound by RLS would silently count too few rows.
    await connection.execute(text("SET LOCAL row_security = off"))
    session_default = await connection.scalar(text("SHOW default_transaction_read_only"))
    transaction = await connection.scalar(text("SHOW transaction_read_only"))
    inventory = await read_inventory(connection)
    present = {token.split(":")[1] for token in inventory if token.startswith("relation:")}
    revisions: tuple[str, ...] = ()
    if "alembic_version" in present:
        rows = await connection.scalars(text("SELECT version_num FROM public.alembic_version"))
        revisions = tuple(rows.all())
    violations = await read_runtime_role_violations(connection)
    # The names come from the reviewed inventory, not from the database or the caller.
    counts = {
        table: int(await connection.scalar(text(f'SELECT count(*) FROM public."{table}"')) or 0)
        for table in sorted(expected_tables() & present)
    }
    return RestoreState(
        read_only=(session_default, transaction) == ("on", "on"),
        revisions=revisions,
        inventory=inventory,
        invalid_objects=int(await connection.scalar(text(_INVALID_SQL)) or 0),
        foreign_owned_objects=await count_foreign_owned_objects(connection),
        runtime_role_violations=violations,
        privileges=(
            frozenset() if violations is None else await read_runtime_privileges(connection)
        ),
        row_counts=counts,
    )


async def check(url: URL) -> RestoreState:
    engine_url, connect_args = _engine_url_and_connect_args(
        url.render_as_string(hide_password=False)
    )
    connect_args["server_settings"]["default_transaction_read_only"] = "on"
    engine = create_async_engine(engine_url, hide_parameters=True, connect_args=connect_args)
    try:
        async with engine.connect() as connection:
            return await read_state(connection)
    finally:
        await engine.dispose()


def _minimum(value: str) -> tuple[str, int]:
    table, _, count = value.partition("=")
    if table not in expected_tables() or not count.isdigit():
        raise argparse.ArgumentTypeError("use TABLE=NUMBER with an application table")
    return table, int(count)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check a restored database copy, read only.")
    parser.add_argument("--host", required=True, help="host of the restored copy")
    parser.add_argument("--database", required=True, help="database name of the restored copy")
    parser.add_argument(
        "--min-rows",
        action="append",
        default=[],
        type=_minimum,
        metavar="TABLE=NUMBER",
        help="fail when the table has fewer rows; repeat for each table",
    )
    args = parser.parse_args(argv)
    try:
        raw = (
            getpass.getpass("Direct owner URL of the restored copy (hidden): ")
            if sys.stdin.isatty()
            else sys.stdin.readline()
        )
        url = validate_target(raw, args.host, args.database)
    except TargetRefused as exc:
        print(f"RESTORE_TARGET_REFUSED: {exc}", file=sys.stderr)
        return 2

    async def bounded() -> RestoreState:
        return await asyncio.wait_for(check(url), timeout=_TIMEOUT_SECONDS)

    try:
        state = asyncio.run(bounded())
    except Exception as exc:
        # A driver message can contain the host, the user or a value, so print only its type.
        print(f"RESTORE_CHECK_FAILED: could not read the copy ({type(exc).__name__})")
        return 1
    for table, count in state.row_counts.items():
        print(f"rows {table}: {count}")
    failures = find_failures(state, dict(args.min_rows))
    for failure in failures:
        print(f"RESTORE_CHECK_FAILED: {failure}")
    if failures:
        return 1
    print(f"RESTORE_CHECK_PASSED: head={HEAD}, tables={len(expected_tables())}, forced RLS on all")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
