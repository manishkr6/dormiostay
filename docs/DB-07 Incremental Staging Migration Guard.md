# DB-07 — Incremental staging migration guard

**Status:** implemented and tested on local disposable databases; merged in PR #56 (`d9be14e`).

**No hosted migration or grant has been executed.** A read-only Neon API check on 20 December 2026 found staging with exactly the objects of `0001_foundation`, and production never used. The Owner's read-only query on 26 December 2026 found staging still at `0001_foundation`, with no `SELECT` for `dormiostay_app` in the visible rows (7 of 12 tables) and no `locations` or `amenities` rows. DB-02, DB-06 and DB-07 remain pending.

## 1. Why a second mode

The existing guard allows a staging migration only into an empty schema. Staging already holds `0001_foundation`, so that guard correctly refuses it. The empty-schema rule is unchanged and remains the default. A separate mode, `MIGRATION_MODE=incremental`, moves an existing, verified revision forward by exactly one step.

| | Foundation mode (default) | Incremental mode |
| --- | --- | --- |
| Selected by | `MIGRATION_MODE` unset | `MIGRATION_MODE=incremental` |
| Accepts | An empty schema | A verified revision from `0001_foundation` onward |
| Moves | As before | One named revision |
| Confirmation | `staging` or the staging branch ID | `staging:<current revision>:<next revision>` |

Any other value of `MIGRATION_MODE`, including an empty one, is rejected.

## 2. What the incremental mode checks

**Before connecting:**

- The command is `alembic upgrade` with one full revision name. `head`, relative steps, ranges, abbreviations, downgrades, stamping, offline SQL and every other command are rejected.
- The confirmation names the exact current and next revisions, so a skipped step cannot be confirmed.
- `TEST_DATABASE_NAME` is unset, so a disposable target cannot be substituted.
- The migration files are exactly the reviewed chain `0001` to `0015`: every revision and its predecessor, with no extra head, branch, dependency or inserted revision, whichever step is requested. A new migration stays blocked until it is added to the chain and the inventory.
- The URL names the approved direct endpoint, `neondb` and `neondb_owner`, with `sslmode=verify-full`. Pooled endpoints and production are rejected.
- The authenticated Neon API confirms the project, branch and endpoint.

**After connecting, in one transaction:**

1. Verify the TLS certificate and hostname, database, `current_user`, `session_user`, the branch ID reported by Neon's own settings, and that `dormiostay_app` has no elevated rights.
2. Take an exclusive advisory lock and lock `alembic_version`. If either is held, stop without waiting.
3. Verify every property of the runtime role in the table below.
4. Require the exact current revision, the exact expected objects, migration-role ownership, and no runtime or PUBLIC privilege outside the allowlist. This includes the privileges outside schema `public` listed below.
5. Take a privilege snapshot (section 4, "Grants at a migration boundary").
6. Run the one migration.
7. Repeat the identity checks of step 1 and the whole of step 3.
8. Take the snapshot again. The difference must equal the entry reviewed for this boundary.
9. Repeat step 4 for the new revision, then commit.

If any check fails, the transaction rolls back and nothing changes. After the commit, the runtime role and the new revision are read again in a new read-only transaction.

| Runtime role must | Reason code if not |
| --- | --- |
| Exist as `dormiostay_app` | `runtime_role_missing` |
| Be able to log in | `runtime_role_login_disabled` |
| Not be SUPERUSER, BYPASSRLS, CREATEDB, CREATEROLE or REPLICATION | `runtime_role_superuser`, `_bypassrls`, `_createdb`, `_createrole`, `_replication` |
| Be a member of no role | `runtime_role_has_memberships` |
| Own nothing in the database, nor the database | `runtime_role_owns_objects` |
| Have CONNECT on the database and USAGE on schema `public` | `runtime_role_connect_missing`, `runtime_role_schema_usage_missing` |
| Not have CREATE on schema `public` or the database, directly or through PUBLIC | `runtime_role_schema_create`, `runtime_role_database_create` |

Privileges outside schema `public` are checked in step 4 and again in step 9. Each of these is rejected with `privilege_outside_allowlist`:

- TEMPORARY, or anything else except CONNECT, granted directly to the runtime role on the database.
- CONNECT on the database, or USAGE on a schema, held with grant option.
- USAGE or CREATE on any other non-system schema. Either one is enough.
- Any parameter privilege held by the runtime role, directly or through PUBLIC.

TEMPORARY inherited from PUBLIC is accepted. It is PostgreSQL's default, and the Owner accepted it for staging only (T-05 plan, Decision B).

Failures print a fixed reason code such as `revision_mismatch`, never a URL, host, role or database message. `committed_but_unverified` means the change was saved but the final check failed: investigate it, do not retry.

**Limits.** The inventory compares names, columns, constraints, indexes, triggers, policy names and commands, row-level-security flags and function bodies. It does not compare policy expressions, view definitions or the definitions behind constraints and indexes.

## 3. Procedure for each revision

Every revision is a separate run with its own approval.

**Before the run**

1. The Owner approves this revision on staging by name.
2. Create a Neon snapshot of the staging branch. Record its ID, time and the revision it holds. The T-05 snapshot predates `0001_foundation` and is not a substitute.
3. Before the first incremental migration, practise a restore on an isolated branch and record the result. Downgrades are rejected, so restoring is the only way back.
4. Pause other database work on the staging branch, and confirm `AUTH_ENDPOINTS_ENABLED=false`.

**Run**, from `apps/api`, with credentials typed at hidden prompts:

```sh
(
  printf 'Direct staging URL: '; read -rs DATABASE_URL_DIRECT; echo
  printf 'Neon API key: '; read -rs NEON_API_KEY; echo
  export DATABASE_URL_DIRECT NEON_API_KEY
  export PGSSLROOTCERT=/etc/ssl/cert.pem   # trusted CA bundle, as used for the T-05 audit
  export MIGRATION_MODE=incremental MIGRATION_ENVIRONMENT=staging
  export MIGRATION_CONFIRMATION='staging:0001_foundation:0002_email_outbox'
  uv run --no-sync alembic upgrade 0002_email_outbox
)
```

**After the run**

1. Record the command result, the new revision and the snapshot ID, without credentials.
2. Request approval for each grant that becomes available at this revision (section 4).
3. Ask for a new approval before the next revision.

If the connection drops during the run, read the revision before doing anything else. Do not assume that the run failed.

## 4. Runtime grants

`app/db/grant_allowlist.py` lists the only privileges `dormiostay_app` may hold. Each row is one delta and needs its own authorization, `staging:grant:<delta>`.

| Delta | Available from | Privileges | Source |
| --- | --- | --- | --- |
| `accounts` | `0003` | SELECT, INSERT, UPDATE on `users`, `user_sessions`; SELECT, INSERT on `user_profiles` | DB-03 |
| `email_outbox` | `0003` | SELECT, INSERT; UPDATE on 9 columns (decision 3) | DB-04, narrowed |
| `email_verification` | `0003` | SELECT, INSERT, UPDATE on `email_verification_tokens` | DB-05 |
| `password_reset` | `0003` | SELECT, INSERT, UPDATE on `password_reset_tokens` | DB-08 |
| `profile_update` | `0003` | UPDATE on `full_name`, `phone`, `gender`, `preferred_budget_min`, `preferred_budget_max`, `preferred_areas`, `updated_at` of `user_profiles` | DB-06 |
| `catalog` | `0003` | SELECT, INSERT, UPDATE on `locations`, `institutions`, `amenities`, `property_categories` | T-12, T-15 |
| `outbox_status` | `0003` | SELECT on `admin_email_outbox_status` | T-12 |
| `audit` | `0003` | SELECT, INSERT on `audit_logs` | T-12 |
| `admin_mfa` | `0004` | SELECT, INSERT, UPDATE on the three MFA tables | T-13 |
| `host_applications` | `0005` | SELECT, INSERT, UPDATE on applications; SELECT, INSERT on `verification_documents` | T-16 |
| `properties` | `0007` | SELECT, INSERT, UPDATE on `properties`, `property_locations`, `room_configurations`; SELECT on `property_images`; SELECT, INSERT, DELETE on `property_amenities`; EXECUTE on `dormiostay_public_location(uuid)` and `dormiostay_is_eligible_owner(uuid)` | T-18, T-22 |
| `property_images` | `0007` | INSERT on `id`, `property_id`, `cloudinary_public_id`, `url`, `alt_text`, `sort_order`, `is_cover`, `is_active`; UPDATE on `alt_text`, `sort_order`, `is_cover`, `is_active`, `updated_at` | T-20 |
| `public_locations` | `0008` | SELECT on `public_property_locations` | T-24 |
| `public_owner_set` | `0009` | EXECUTE on `dormiostay_public_listing_owner_ids()` | T-24 |
| `saved_properties` | `0010` | SELECT, DELETE; INSERT on `user_id`, `property_id` | T-28 |
| `visits` | `0011` | SELECT on `visits`, `visit_events`; INSERT on `visits` (`id`, `property_id`, `room_configuration_id`, `tenant_id`, `requested_datetime`, `message`); UPDATE on `visits` (`status`, `proposed_datetime`, `owner_response_note`, `tenant_confirmed_completed_at`, `updated_at`); EXECUTE on `dormiostay_visit_participants(uuid)` | T-29 |
| `notifications` | `0014` | SELECT, INSERT; UPDATE on `read_at`, `updated_at` of `notifications`; SELECT on `admin_email_outbox_summary` | T-31, DB-09 |
| `reports_moderation` | `0015` | SELECT on `reports`, `moderation_actions`; INSERT on `reports` (`id`, `reporter_id`, `target_type`, `target_id`, `visit_id`, `reason`, `details`); UPDATE on `reports` (`status`, `review_version`, `updated_at`); INSERT on `moderation_actions` (`id`, `report_id`, `admin_id`, `action`, `target_type`, `target_id`, `internal_note`, `user_facing_reason`); EXECUTE on `dormiostay_visit_counterparty(uuid)` | T-32, DB-10 |

`0012_owner_availability` (T23-D6) and `0013_lookup_function_context` need no grant.

`0015` and its grants were merged in PR #65 (`81b3548`). `DB-09` (`0014`) and `DB-10` (`0015`) have not been applied to a hosted database, and both are required before `AUTH-02`.

Grants are built from structured entries, not from SQL. Schema-wide grants, PUBLIC, ownership changes, DDL, GRANT OPTION, functions that are not listed, and writes to `visit_events` cannot be expressed. No grant is available before `0003`, because forced row-level security does not protect the tables until then.

After `0009`, public listing reads fail closed until `public_owner_set` is granted, because the new policies call that function.

### Grants at a migration boundary

The table above is cumulative: it says what the role may hold in the end. It does not authorize a migration to grant any of it. `BOUNDARY_GRANTS` in the same file does that, with one entry for each of the 12 steps.

The guard takes a snapshot before and after the migration and compares the difference with that entry. The comparison is exact:

| Difference | Reason code |
| --- | --- |
| Something was added that the entry does not list | `unauthorized_privilege_change` |
| Something the entry lists was not added | `reviewed_privilege_missing` |
| Something was removed | `unauthorized_privilege_removal` |
| The step has no entry | `boundary_not_reviewed` |

The snapshot holds the runtime role's effective privileges, including inherited ones. It also holds every ACL entry for every role and PUBLIC, every object owned by another role, default privileges, extensions, role attributes and role memberships. It covers tables, columns, sequences, functions, types, schemas, the database and system objects, so a grant made indirectly is seen as well. An owner's own rights and PostgreSQL's built-in PUBLIC defaults on system objects, extension members and table row types are not listed.

No reviewed migration grants anything to `dormiostay_app`. Four functions keep PostgreSQL's default PUBLIC EXECUTE (decision 4), and these are the only listed changes:

| Boundary | May introduce |
| --- | --- |
| `0002` to `0003` | PUBLIC EXECUTE on `dormiostay_current_user_id()` and `dormiostay_protect_users_sensitive_columns()` |
| `0004` to `0005` | PUBLIC EXECUTE on `dormiostay_protect_host_application_review_columns()` |
| `0010` to `0011` | PUBLIC EXECUTE on `dormiostay_protect_visit_columns()` |
| The other nine | Nothing |

A future migration that grants something itself must list it in both places: its boundary entry and the cumulative allowlist.

The snapshot includes roles and memberships, which are shared by the whole server. If someone changes a role during a run, the run is rejected.

### Applying a grant

`apply_grant_delta` applies one delta with the same identity, lock, runtime-role and state checks as a migration, and rejects any added privilege that the delta does not list. It also rejects any privilege that disappears (`unauthorized_privilege_removal`), for any role. One case is not a removal: when the delta grants a privilege on a whole table, an allowed grant of it on a single column is no longer reported separately, but its catalog entry must remain. The retired Gate 4 runner stays retired.

### Catalog grants and seed

`scripts/staging_catalog.py` is the only command that calls `apply_grant_delta`. It offers the `catalog` and `audit` deltas and the catalog seed, on staging only. The other deltas still need their own reviewed procedure.

| Command, from `apps/api` | `MIGRATION_CONFIRMATION` |
| --- | --- |
| `uv run --no-sync python -m scripts.staging_catalog grant catalog` | `staging:grant:catalog` |
| `uv run --no-sync python -m scripts.staging_catalog grant audit` | `staging:grant:audit` |
| `uv run --no-sync python -m scripts.staging_catalog seed` | `staging:seed:catalog` |

- **Each run needs its own approval,** a new snapshot, and the revision `0003_row_level_security` or later.
- **Set the environment as in section 3,** without `MIGRATION_MODE`. The command reads no env file.
- **Run it with `--dry-run` first.** A dry run needs no confirmation. It makes the same checks and reports what is missing. For a grant it executes no `GRANT`; for the seed it adds the rows and rolls them back.
- **Checks.** The target, TLS, Neon identity, lock, runtime role, revision, objects and privileges are verified before the change and again before the commit.
- **The seed connects as the migration owner,** so it needs neither grant. The API needs `catalog` to read the rows. `audit` is for Admin changes.
- **The Owner confirmed the three approximate points** (Tadong, Deorali and Sichey) on 26 December 2026. Check any later change to `LOCATION_COORDINATES` (`scripts/seed_locations.py`) before a run, because a second run cannot correct a saved point.
- **The seed adds only missing rows** and coordinates that are empty. It runs twice in one transaction and rolls back if the second pass adds anything.
- **If the connection drops,** use `--dry-run` to read the state before another attempt.
- **To undo** the `catalog` delta, revoke it with a separately approved statement. The catalog endpoints then return HTTP 500 again. The seeded rows can stay.

### Final decisions

1. **`user_profiles.avatar_url` and `institution_id`: no UPDATE.** The profile service updates only the six fields above, and the ORM sets `updated_at`. `institution_id` is written once, by the signup INSERT. Nothing writes `avatar_url`.
2. **`platform_settings`: no access.** No application code uses the table. The T-12 test used to read and write it as `dormiostay_app`. It now proves that the runtime role is denied, and tests the table's policies through a temporary role that is rolled back in the same transaction. Its policies are unchanged. The feature that first needs the table must add its own reviewed grant.
3. **`email_outbox`: UPDATE only on the columns the code writes.** Recipient, subject, content, tags and the attempt limit cannot be changed after queueing.

   | Column | Written by |
   | --- | --- |
   | `status`, `last_error` | Worker, send step and Brevo webhook |
   | `attempts`, `send_after` | Worker |
   | `sent_at`, `provider_message_id` | Send step |
   | `delivered_at` | Webhook |
   | `failed_at` | Worker and webhook |
   | `updated_at` | ORM, on every update |

   This is narrower than the table-wide UPDATE in DB-04. A unit test compares the list with the assignments in the code.
4. **PUBLIC EXECUTE: unchanged here.** Six `SECURITY INVOKER` helper functions keep PostgreSQL's default PUBLIC EXECUTE, because their migrations did not revoke it. No existing requirement orders the revocation. The guard accepts exactly those six. Removing it is **future security work**: a new migration that revokes it, with an explicit grant on `dormiostay_current_user_id()`, which the row-level-security policies call. It needs its own ticket. The six are `dormiostay_alias_text(text[])`, `dormiostay_audit_immutable()`, `dormiostay_current_user_id()`, `dormiostay_protect_users_sensitive_columns()`, `dormiostay_protect_host_application_review_columns()` and `dormiostay_protect_visit_columns()`.
5. **Grant timing.** On staging the account, token and outbox grants wait for `0003`. CI applies them at `0002`, because the older suites run at that revision on a disposable database.
6. **`dormiostay_bootstrap`.** The temporary administrator role used in T-13 is outside this allowlist and needs its own approval.

CI applies exactly these privileges to its disposable database, and a unit test fails if the two differ. The feature gates therefore cannot pass because of a privilege that staging will not have.

## 5. Owner approvals still required

- Independent review, then commit, push, PR and merge of this work.
- A staging snapshot and a practised restore.
- Each of the 14 migrations, `0002` to `0015`, separately.
- Each of the 18 grant deltas, separately, and the procedure for applying those other than `catalog` and `audit`. Also the catalog seed.
- Verification on staging as the restricted pooled role after each step.
- Authentication activation (AUTH-02). Production remains blocked in code.

## 6. Corrections for the hosted owner and PostgreSQL version

`neondb_owner` on Neon is not a superuser, but CI and the local cluster migrate as one. Testing with an ordinary owner found two problems. Both are corrected. The analysis is in `docs/DB-07 Neon Migration Compatibility Decision Report.md`.

1. **`0006_properties` and `0011_visits`** attached `SET app.role` and `SET app.user_id` to a lookup function, which only a superuser may do. The functions now set and restore those values in their bodies. The Owner approved editing both files after a read-only check on 20 December 2026 showed that no hosted database had applied them. `0013_lookup_function_context` gives local databases that ran the first version the same definitions. It changes nothing elsewhere, and its inventory entry is empty.
2. **PostgreSQL 16 only:** the guard counted the array type of the `pg_trgm` extension as foreign-owned and rejected every step. It now treats an array type as an extension member when its element type is one.

**Staging runs PostgreSQL 18.7**, not 17. The guard tests pass locally on 16, 17 and 18, and the `migration-guard` CI job is configured for all three.

The DB-04 row of `docs/Operational Readiness Checklist.md` now lists the nine `email_outbox` columns from decision 3, and the DB-07 row refers to this document. No status changed.

## 7. Tests

- Offline: `tests/unit/test_incremental_migration.py`.
- PostgreSQL, opt-in: `tests/integration/test_db07_incremental_migration_postgres.py`. It runs only against a disposable database named `dormiostay_t03_test_db07`, whose `public` schema it recreates. It replaces the TLS and Neon identity checks, which a loopback database cannot satisfy; the offline tests cover those. It requires `TEST_DATABASE_URL` as well as `DATABASE_URL_DIRECT`. The `migration-guard` CI job runs it on PostgreSQL 16, 17 and 18.
- Enforcement: `scripts/check_t06_pg_junit.py --suite db07` requires all 119 test identities, with no missing, duplicate, unexpected, skipped, failed or errored test.

Before the fixture drops `public`, it verifies the following in the same transaction as the drop. If anything differs, it stops without writing:

- Both URLs name the dedicated database on loopback, with no query parameters that could redirect them.
- The server reports that database, and has no Neon settings or Neon roles.
- `current_user` and `session_user` are the same expected owner, `neondb_owner` in CI or `dormiostay_local_admin` locally.
- The second connection is `dormiostay_app` on the same server. It can log in, has no elevated attribute or membership, and has no CREATE on the database or schema.
- The server refuses when that role tries to create a table or schema, change the schema's comment or become the owner. Each attempt is rolled back.

Some of the tests migrate as a temporary owner that is not a superuser, once as an ordinary role and once with the attributes Neon gives `neondb_owner`. They run every step and grant, repair the first version of the lookup functions, and check the extension type count. The role is dropped afterwards.

The CI job uses only its own service container. It has no Neon or other hosted credentials and cannot run a hosted migration.
