"""Apply one reviewed runtime grant, or seed the catalog, on the approved staging database.

    python -m scripts.staging_catalog grant <delta> [--dry-run]
    python -m scripts.staging_catalog seed [--dry-run]

Staging only: production, local and unknown targets are rejected. The target, lock, runtime role,
revision, objects and privileges are verified as for a migration. The procedure is in
`docs/DB-07 Incremental Staging Migration Guard.md`, section 4. Environment:

- DATABASE_URL_DIRECT and NEON_API_KEY, typed at hidden prompts. No env file is read.
- MIGRATION_ENVIRONMENT=staging
- MIGRATION_CONFIRMATION=staging:grant:<delta> or staging:seed:catalog. A dry run needs none.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys

from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

from app.db.grant_allowlist import GRANT_DELTAS, GrantRejected
from app.db.incremental_migration import (
    IncrementalMigrationError,
    apply_grant_delta,
    resolve_staging_operation,
    verified_staging_transaction,
)
from app.db.migration_guard import ApprovedTargetIdentity
from app.db.migration_inventory import REVISION_CHAIN
from app.db.session import create_engine, set_session_identity
from scripts.seed_locations import SEED_RLS_ADMIN_UUID, seed_master_data

# The deltas this command may apply, one per run, in the order to apply them. The order is not
# enforced. A new delta must be added here as well as to the allowlist.
GRANTS = (
    "catalog",
    "audit",
    # Batch A: accounts and email
    "accounts",
    "profile_update",
    "email_outbox",
    "email_verification",
    "password_reset",
    "policy_acceptances",
    # Batch B: Admin
    "admin_mfa",
    "outbox_status",
    # Batch C: listings. The read policy on properties calls the public_owner_set function.
    "host_applications",
    "public_owner_set",
    "properties",
    "property_images",
    "listing_daily_views",
    "public_locations",
    # Batch D: tenants
    "saved_properties",
    "visits",
    # Batch E: notices and reports
    "notifications",
    "reports_moderation",
    # 0018 depends on both visits and the reports/moderation batch.
    "property_reviews",
    # 0019 dynamic seasonal Home hero themes.
    "home_hero_themes",
)
SEED_CONFIRMATION = "staging:seed:catalog"
_SEED_FROM = "0003_row_level_security"


async def seed_catalog(
    connection: AsyncConnection, identity: ApprovedTargetIdentity, *, dry_run: bool
) -> dict[str, int]:
    """Add the missing catalog rows and return how many. A dry run adds and rolls them back."""
    async with verified_staging_transaction(connection, identity, dry_run=dry_run) as revision:
        if REVISION_CHAIN.index(revision) < REVISION_CHAIN.index(_SEED_FROM):
            raise IncrementalMigrationError("seed_not_available_at_this_revision")
        # The session joins this transaction and cannot commit it.
        async with AsyncSession(bind=connection, expire_on_commit=False) as session:
            await set_session_identity(session, role="admin", user_id=SEED_RLS_ADMIN_UUID)
            added = await seed_master_data(session)
            if any((await seed_master_data(session)).values()):
                raise IncrementalMigrationError("seed_not_idempotent")
    return added


async def _run(args: argparse.Namespace) -> None:
    dry_run: bool = args.dry_run
    required = f"staging:grant:{args.delta}" if args.command == "grant" else SEED_CONFIRMATION
    if not dry_run and os.environ.get("MIGRATION_CONFIRMATION") != required:
        raise IncrementalMigrationError("confirmation_mismatch")
    url, identity = resolve_staging_operation(os.environ.get("DATABASE_URL_DIRECT"))
    engine = create_engine(url.render_as_string(hide_password=False))
    try:
        async with engine.connect() as connection:
            if args.command == "grant":
                missing = await apply_grant_delta(
                    connection, identity, args.delta, required, dry_run=dry_run
                )
                delta = next(item for item in GRANT_DELTAS if item.delta_id == args.delta)
                for grant in delta.grants:
                    print(grant.statement())
                result = f"{len(missing)} of {len(delta.tokens())} privileges"
            else:
                added = await seed_catalog(connection, identity, dry_run=dry_run)
                result = ", ".join(f"{kind}={count}" for kind, count in added.items())
    finally:
        await engine.dispose()
    if dry_run:
        print(f"DRY RUN, nothing changed. Would add: {result}")
    else:
        print(f"Committed. Added: {result}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Staging grants and catalog seed (DB-07).")
    commands = parser.add_subparsers(dest="command", required=True)
    grant = commands.add_parser("grant", help="apply one reviewed grant delta")
    grant.add_argument("delta", choices=GRANTS)
    seed = commands.add_parser("seed", help="add the missing catalog rows")
    for command in (grant, seed):
        command.add_argument("--dry-run", action="store_true", help="verify and report only")
    args = parser.parse_args(argv)
    try:
        asyncio.run(_run(args))
    except (IncrementalMigrationError, GrantRejected) as exc:
        # Both carry fixed text only.
        print(f"STAGING_CATALOG_REJECTED: {exc}", file=sys.stderr)
    except Exception:
        print(
            "STAGING_CATALOG_FAILED: details suppressed. Use --dry-run to read the current state "
            "before another attempt.",
            file=sys.stderr,
        )
    else:
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
