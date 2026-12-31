# DB-07 — Incremental staging migration guard

**Status:** implemented and tested on local disposable databases; merged in PR #56 (`d9be14e`).

**Staging is at `0018_property_reviews`**, the end of the reviewed chain, verified on 31 December 2026 with all 21 grants (section 9). `0002` to `0016`, their 19 grants and the catalog seed were applied on 26 December 2026 (section 8). Production has never been used. DB-02, DB-06 and DB-07 stay pending for production and the runtime checks.

## 1. Why a second mode

The existing guard allows a staging migration only into an empty schema. Staging is no longer empty, so that guard correctly refuses it. The empty-schema rule is unchanged and remains the default. A separate mode, `MIGRATION_MODE=incremental`, moves an existing, verified revision forward by exactly one step.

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
- The migration files are exactly the reviewed chain `0001` to `0016`: every revision and its predecessor, with no extra head, branch, dependency or inserted revision, whichever step is requested. A new migration stays blocked until it is added to the chain and the inventory.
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
2. Create a Neon snapshot of the staging branch. Record its ID, time and the revision it holds.
3. Before the first incremental migration, practise a restore on an isolated branch and record the result. Downgrades are rejected, so restoring is the only way back.
4. Pause other database work on the staging branch, and confirm `AUTH_ENDPOINTS_ENABLED=false`.

**Run**, from `apps/api`, with credentials typed at hidden prompts:

```sh
(
  printf 'Direct staging URL: '; read -rs DATABASE_URL_DIRECT; echo
  printf 'Neon API key: '; read -rs NEON_API_KEY; echo
  export DATABASE_URL_DIRECT NEON_API_KEY
  export PGSSLROOTCERT=/etc/ssl/cert.pem
  export MIGRATION_MODE=incremental MIGRATION_ENVIRONMENT=staging
  export MIGRATION_CONFIRMATION='staging:0003_row_level_security:0004_admin_mfa'
  uv run --no-sync alembic upgrade 0004_admin_mfa
)
```

**No output means success.** This project configures no Alembic logging, so a successful run returns to the prompt without printing anything. A failure prints `MIGRATION_TARGET_REJECTED` or `MIGRATION_FAILED`. Confirm the new revision with a read-only query, and do not run the block again.

The block shows the `0003` to `0004` step. For another step, change both revision names in the confirmation and the one in the `alembic upgrade` line.

**After the run**

1. Record the command result, the new revision and the snapshot ID, without credentials.
2. Request approval for each grant that becomes available at this revision (section 4).
3. Ask for a new approval before the next revision.

`/etc/ssl/cert.pem` is the trusted CA bundle used for the T-05 audit. The block has no `#` comments, because an interactive zsh rejects them when pasted.

**The direct URL.** In Neon, choose the `staging` branch, `neondb`, `neondb_owner`, and connection pooling off. Neon ends the URL with `sslmode=require`; replace everything after `?` with `sslmode=verify-full`, or the guard rejects it.

**Snapshots on the Free plan.** Neon allows one manual snapshot, so each new one means deleting the last. Do both back to back, while no other database work is running. Check that the new snapshot's `timestamp` is later than the end of the previous step.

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
| `policy_acceptances` | `0016` | INSERT on `policy_acceptances` (`user_id`, `document`, `version`) | T-44 |
| `listing_daily_views` | `0017` | SELECT; INSERT on `property_id`, `view_date`, `view_count`; UPDATE on `view_count` | Daily listing views, DB-12 |
| `property_reviews` | `0018` | SELECT; INSERT on `id`, `property_id`, `tenant_id`, `visit_request_id`, the five ratings and `comment`; UPDATE on the five ratings, `comment`, `owner_reply`, `owner_replied_at`, `status`, `moderation_reason`, `deleted_at`, `updated_at`; EXECUTE on `dormiostay_review_author_names(uuid[])` | T-39, DB-13 |

`0012_owner_availability` (T23-D6) and `0013_lookup_function_context` need no grant.

`0015` and its grants were merged in PR #65 (`81b3548`). The migrations of `DB-09` (`0014`) and `DB-10` (`0015`) were applied to staging on 26 December 2026. Their grants followed the same day. Both items stay open for production and are required before `AUTH-02`.

Grants are built from structured entries, not from SQL. Schema-wide grants, PUBLIC, ownership changes, DDL, GRANT OPTION, functions that are not listed, and writes to `visit_events` cannot be expressed. No grant is available before `0003`, because forced row-level security does not protect the tables until then.

After `0009`, public listing reads fail closed until `public_owner_set` is granted, because the new policies call that function.

### Grants at a migration boundary

The table above is cumulative: it says what the role may hold in the end. It does not authorize a migration to grant any of it. `BOUNDARY_GRANTS` in the same file does that, with one entry for each of the 15 steps.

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
| The other twelve | Nothing |

A future migration that grants something itself must list it in both places: its boundary entry and the cumulative allowlist.

The snapshot includes roles and memberships, which are shared by the whole server. If someone changes a role during a run, the run is rejected.

### Applying a grant

`apply_grant_delta` applies one delta with the same identity, lock, runtime-role and state checks as a migration, and rejects any added privilege that the delta does not list. It also rejects any privilege that disappears (`unauthorized_privilege_removal`), for any role. One case is not a removal: when the delta grants a privilege on a whole table, an allowed grant of it on a single column is no longer reported separately, but its catalog entry must remain. The retired Gate 4 runner stays retired.

### Grant and seed command

`scripts/staging_catalog.py` is the only command that calls `apply_grant_delta`. It offers the 21 deltas above, one per run, and the catalog seed, on staging only. There is no option for several deltas or for all of them.

| Command, from `apps/api` | `MIGRATION_CONFIRMATION` |
| --- | --- |
| `uv run --no-sync python -m scripts.staging_catalog grant <delta>` | `staging:grant:<delta>` |
| `uv run --no-sync python -m scripts.staging_catalog seed` | `staging:seed:catalog` |

- **Each run needs its own approval,** and the revision in the "Available from" column or a later one.
- **Snapshots.** Take a new one before each batch below, and before a seed. The Owner approved one per batch, instead of one per grant, on 26 December 2026: a grant changes no rows and can be revoked on its own. Restoring a snapshot also undoes the earlier grants of that batch.
- **Set the environment as in section 3,** without `MIGRATION_MODE`. The command reads no env file.
- **Run it with `--dry-run` first.** A dry run needs no confirmation. It makes the same checks and reports what is missing. For a grant it executes no `GRANT`; for the seed it adds the rows and rolls them back.
- **Unlike Alembic, it reports success:** `Committed. Added: 2 of 2 privileges`.
- **Checks.** The target, TLS, Neon identity, lock, runtime role, revision, objects and privileges are verified before the change and again before the commit.
- **If the connection drops,** use `--dry-run` to read the state before another attempt.
- **To undo a delta,** revoke exactly its privileges with a separately approved statement. The features that use it then fail again. Without `catalog` the catalog endpoints return HTTP 500; the seeded rows can stay.

**Seed**

- **The seed connects as the migration owner,** so it needs neither grant. The API needs `catalog` to read the rows. `audit` is for Admin changes.
- **The Owner confirmed the three approximate points** (Tadong, Deorali and Sichey) on 26 December 2026. Check any later change to `LOCATION_COORDINATES` (`scripts/seed_locations.py`) before a run, because a second run cannot correct a saved point.
- **The seed adds only missing rows** and coordinates that are empty. It runs twice in one transaction and rolls back if the second pass adds anything.

### Order of the other 17 grants

Staging received them in this order on 26 December 2026 (section 8). Use the same order on any other target.

| Batch | Deltas, in order | Reason |
| --- | --- | --- |
| A. Accounts and email | `accounts`, `profile_update`, `email_outbox`, `email_verification`, `password_reset`, `policy_acceptances` | Later features read `users`. Signup needs `policy_acceptances`. **Check the Brevo webhook before `email_outbox`** (below) |
| B. Admin | `admin_mfa`, `outbox_status` | Admin MFA also updates `user_sessions` |
| C. Listings | `host_applications`, `public_owner_set`, `properties`, `property_images`, `public_locations` | The read policy on `properties` calls the `public_owner_set` function |
| D. Tenants | `saved_properties`, `visits` | Their policies read `properties` |
| E. Notices and reports | `notifications`, `reports_moderation` | Reports refer to visits and listings |

**The command does not enforce this order.** A wrong order adds no privilege outside the allowlist, but features fail until the missing delta is applied.

**Apply `public_owner_set` before `properties` and `public_locations`, in the same session.** Since `0009`, every read of `properties` or the public view by `dormiostay_app` fails without it, for guests, Users, Owners, Admins and system tasks alike. A PostgreSQL test covers this.

**Batch A, before `email_outbox`: the Brevo webhook.** `POST /api/v1/webhooks/brevo` is mounted even while authentication is off, and this delta lets it read and update queued emails. Its only protection is `BREVO_WEBHOOK_SECRET`. Before running `email_outbox` on staging, set that secret on the API service, then send the body `[]` and record only the status codes:

| Request | Expected | Otherwise |
| --- | --- | --- |
| No secret | 401 | 503 means that the secret is not set: do not apply the grant |
| Wrong secret | 401 | Do not apply the grant |
| Correct secret in the `X-Webhook-Secret` header | 200, `processed: 0` | 401 means that the value differs |

An empty list reads no table, so all three work before the grant. Keep the secret out of the URL, shell history and records. Brevo's own configuration is `EMAIL-03`.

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

- A new staging snapshot before each batch of grants (section 4) and each further migration.
- No migration or grant remains on staging. Any new one needs its own approval.
- Verification on staging that the features work as the restricted pooled role. So far only catalog reads have been checked this way.
- Authentication activation (AUTH-02). Production remains blocked in code.
- Separate follow-up: test the possible `0014` deletion defect (section 8) before any permanent-deletion or data-erasure work. The grants do not test or correct it.

## 6. Corrections for the hosted owner and PostgreSQL version

`neondb_owner` on Neon is not a superuser, but CI and the local cluster migrate as one. Testing with an ordinary owner found two problems. Both are corrected. The analysis is in `docs/DB-07 Neon Migration Compatibility Decision Report.md`.

1. **`0006_properties` and `0011_visits`** attached `SET app.role` and `SET app.user_id` to a lookup function, which only a superuser may do. The functions now set and restore those values in their bodies. The Owner approved editing both files after a read-only check on 20 December 2026 showed that no hosted database had applied them. `0013_lookup_function_context` gives local databases that ran the first version the same definitions. It changes nothing elsewhere, and its inventory entry is empty.
2. **PostgreSQL 16 only:** the guard counted the array type of the `pg_trgm` extension as foreign-owned and rejected every step. It now treats an array type as an extension member when its element type is one.

**Staging runs PostgreSQL 18.7**, not 17. The guard tests pass locally on 16, 17 and 18, and the `migration-guard` CI job is configured for all three.

The DB-04 row of `docs/Operational Readiness Checklist.md` now lists the nine `email_outbox` columns from decision 3, and the DB-07 row refers to this document. No status changed.

## 7. Tests

- Offline: `tests/unit/test_incremental_migration.py`.
- PostgreSQL, opt-in: `tests/integration/test_db07_incremental_migration_postgres.py`. It runs only against a disposable database named `dormiostay_t03_test_db07`, whose `public` schema it recreates. It replaces the TLS and Neon identity checks, which a loopback database cannot satisfy; the offline tests cover those. It requires `TEST_DATABASE_URL` as well as `DATABASE_URL_DIRECT`. The `migration-guard` CI job runs it on PostgreSQL 16, 17 and 18.
- Enforcement: `scripts/check_t06_pg_junit.py --suite db07` requires all 121 test identities, with no missing, duplicate, unexpected, skipped, failed or errored test.

Before the fixture drops `public`, it verifies the following in the same transaction as the drop. If anything differs, it stops without writing:

- Both URLs name the dedicated database on loopback, with no query parameters that could redirect them.
- The server reports that database, and has no Neon settings or Neon roles.
- `current_user` and `session_user` are the same expected owner, `neondb_owner` in CI or `dormiostay_local_admin` locally.
- The second connection is `dormiostay_app` on the same server. It can log in, has no elevated attribute or membership, and has no CREATE on the database or schema.
- The server refuses when that role tries to create a table or schema, change the schema's comment or become the owner. Each attempt is rolled back.

Some of the tests migrate as a temporary owner that is not a superuser, once as an ordinary role and once with the attributes Neon gives `neondb_owner`. They run every step and grant, repair the first version of the lookup functions, and check the extension type count. The role is dropped afterwards.

The CI job uses only its own service container. It has no Neon or other hosted credentials and cannot run a hosted migration.

## 8. Staging record, 26 December 2026

The Owner approved and ran each step separately: the snapshots and the restore in the Neon Console, the others with credentials typed at hidden prompts. Times are UTC. Each result was then read from staging through a read-only connection.

| Step | Snapshot taken before it | Finished | Result |
| --- | --- | --- | --- |
| Practised restore | `snap-wandering-king-bi9pe147` | 07:25:16 | The restored branch `br-dark-moon-bijpoo2k` matched staging. Deleted afterwards |
| `0002_email_outbox` | The same | 08:31:36 | 13 tables |
| `0003_row_level_security` | `snap-empty-unit-bi7eryz7` | 08:41:25 | Forced RLS on all 12 application tables |
| `catalog` grant | `snap-snowy-glade-biv61ddl` | 08:47:50 | Exactly 12 privileges. No DELETE, nothing for PUBLIC |
| Catalog seed | `snap-autumn-hat-biswwhaj` | 08:54:28 | 11 locations, 1 institution, 8 amenities, 4 categories, 24 audit rows. A dry run afterwards found nothing to add |
| `0004_admin_mfa` | `snap-hidden-shadow-bi4dr0c1` | Between 11:19:18 and 11:22:23 | 16 tables, 15 with forced RLS. The three MFA tables have nine policies, and `user_sessions.mfa_verified_at` exists. `dormiostay_app` kept its 12 catalog table privileges and has none on the MFA tables |
| `0005_host_applications` | `snap-fragrant-tooth-bigh0l3z` | Between 11:32:17 and 11:34:59 | 18 tables, 17 with forced RLS. Five policies and the review trigger. PUBLIC EXECUTE added only on `dormiostay_protect_host_application_review_columns()`, as reviewed |
| `0006_properties` | `snap-bold-silence-bib8vv68` | Between 11:36:30 and 11:39:55 | 23 tables, 22 with forced RLS. 16 policies, four triggers and five private functions. First hosted run of the corrected file |
| `0007_property_moderation` | `snap-withered-mountain-biwga3jg` | Between 11:41:36 and 11:47:50 | Table counts unchanged. Seven columns on `properties`, nine tightened policies, five triggers and two new private functions |
| `0008_public_property_locations` | `snap-cold-king-bim6yi8s` | Between 11:49:57 and 11:52:11 | Table counts unchanged. The security-barrier view shows only its seven public columns |
| `0009_public_listing_owner_set` | `snap-bitter-wind-bivvn2tz` | Between 11:53:31 and 11:56:06 | Table counts unchanged. One private function, and three reader policies for `neondb_owner` only. Four read policies and the view use the new function |
| `0010_saved_properties` | `snap-lucky-credit-biyj8prh` | Between 11:57:41 and 12:00:11 | 24 tables, 23 with forced RLS. Three policies, none for UPDATE |
| `0011_visits` | `snap-hidden-recipe-biaf5ytl` | Between 12:02:06 and 12:04:31 | 26 tables, 25 with forced RLS. Five policies, two triggers and four functions. PUBLIC EXECUTE added only on `dormiostay_protect_visit_columns()`, as reviewed. First hosted run of the corrected file |
| `0012_owner_availability` | `snap-dawn-bonus-biujbuno` | Between 12:08:17 and 12:11:16 | Table counts unchanged. One private function and one trigger on `audit_logs` |
| `0013_lookup_function_context` | `snap-hidden-bread-bikzobyg` | Between 12:12:34 and 12:14:39 | Table counts unchanged. Both lookup function bodies had the same hash before and after |
| `0014_notifications` | `snap-round-unit-biczb6gq` | Between 12:16:20 and 12:18:42 | 27 tables, 26 with forced RLS. Three policies, one trigger with a private function, and the view `admin_email_outbox_summary` |
| `0015_reports_moderation` | `snap-proud-mud-bi00tia5` | Between 12:20:21 and 12:22:33 | 29 tables, 28 with forced RLS. Five policies, two triggers and three private functions |
| `0016_policy_acceptances` | `snap-gentle-pine-bi480fer` | Between 12:23:57 and 12:26:12 | 30 tables, 29 with forced RLS. Two policies, one trigger with a private function, and the index `ix_audit_logs_created_at_id` |
| `audit` grant | `snap-odd-queen-bisk9saq` | Between 12:29:51 and 12:36:00 | The command reported 2 of 2 privileges added: SELECT and INSERT on `audit_logs`. `dormiostay_app` then held exactly 14 table privileges, with no column grant and no UPDATE, DELETE or TRUNCATE on `audit_logs`. The 24 audit rows, forced RLS, both policies and the `audit_immutable` trigger were unchanged |

**Batches A to E.** After PR #87 was merged (`26a05e9`) and its CI run on `main` (`51954125983`) passed, the Owner applied the other 17 grants, with a dry run and a separate confirmation for each. Each result was checked read-only before the next grant.

| Batch | Delta | Snapshot taken before the batch | Finished | Added | Held by `dormiostay_app` afterwards |
| --- | --- | --- | --- | --- | --- |
| A | `accounts` | `snap-hidden-grass-bi154iro` | Between 13:38:21 and 13:43:00 | 8 | 22 table |
| A | `profile_update` | `snap-hidden-grass-bi154iro` | Between 13:43:00 and 13:45:42 | 7 | 22 table, 7 column |
| A | `email_outbox` | `snap-hidden-grass-bi154iro` | Between 13:45:42 and 13:48:34 | 11 | 24 table, 16 column |
| A | `email_verification` | `snap-hidden-grass-bi154iro` | Between 13:48:34 and 13:51:08 | 3 | 27 table, 16 column |
| A | `password_reset` | `snap-hidden-grass-bi154iro` | Between 13:51:08 and 13:53:11 | 3 | 30 table, 16 column |
| A | `policy_acceptances` | `snap-hidden-grass-bi154iro` | Between 13:53:11 and 13:56:14 | 3 | 30 table, 19 column |
| B | `admin_mfa` | `snap-royal-bar-bibbpkn5` | Between 13:58:12 and 14:00:25 | 9 | 39 table, 19 column |
| B | `outbox_status` | `snap-royal-bar-bibbpkn5` | Between 14:00:25 and 14:02:42 | 1 | 40 table, 19 column |
| C | `host_applications` | `snap-misty-meadow-bihja5ci` | Between 14:04:37 and 14:07:29 | 5 | 45 table, 19 column |
| C | `public_owner_set` | `snap-misty-meadow-bihja5ci` | Between 14:07:29 and 14:09:28 | 1 | 45 table, 19 column, 1 function |
| C | `properties` | `snap-misty-meadow-bihja5ci` | Between 14:09:28 and 14:12:31 | 15 | 58 table, 19 column, 3 function |
| C | `property_images` | `snap-misty-meadow-bihja5ci` | Between 14:12:31 and 14:14:33 | 13 | 58 table, 32 column, 3 function |
| C | `public_locations` | `snap-misty-meadow-bihja5ci` | Between 14:14:33 and 14:17:05 | 1 | 59 table, 32 column, 3 function |
| D | `saved_properties` | `snap-weathered-cake-bix3t5ve` | Between 14:18:32 and 14:21:03 | 4 | 61 table, 34 column, 3 function |
| D | `visits` | `snap-weathered-cake-bix3t5ve` | Between 14:21:03 and 14:24:33 | 14 | 63 table, 45 column, 4 function |
| E | `notifications` | `snap-spring-grass-bidm7569` | Between 14:26:06 and 14:28:37 | 5 | 66 table, 47 column, 4 function |
| E | `reports_moderation` | `snap-spring-grass-bidm7569` | Between 14:28:37 and 14:31:21 | 21 | 68 table, 65 column, 5 function |

- **Final state, 14:31:21.** All 19 deltas are applied. `dormiostay_app` holds 138 privileges: 68 on tables and views, 65 on columns and 5 on functions. A hash of the sorted list was equal on staging and in the reviewed allowlist for `0016`. The table counts include the 14 from `catalog` and `audit`. The function counts exclude the six it has through PUBLIC.
- **DELETE** is held only on `property_amenities` and `saved_properties`. `moderation_actions` has no UPDATE or DELETE, and its append-only trigger is enabled. No other role holds a privilege on a table, view or column in `public`, except the owner.
- **Webhook secret.** Before `email_outbox`, the Owner set `BREVO_WEBHOOK_SECRET` and sent `[]`: 401 without a secret, 401 with a wrong one, 200 with `processed: 0` for the correct one. No real Brevo callback has been tested (`EMAIL-03`).
- **Not tested on staging.** These checks prove the privileges, not the features. Authentication is off and there are no users, listings, visits or queued emails, so apart from the catalog reads the API has not used these grants.

**Notes on the whole record**

- **Checks from `0004` to `0016`.** The guard ran its own checks in each migration. Read-only queries before and after each run confirmed the revision and that `dormiostay_app` held only its 12 catalog table privileges. The queries after each run also confirmed the new objects and, from `0005` on, that the seeded row counts were unchanged (24 audit rows among them). The finish time is given as the interval between those two queries, because staging does not record commit times.
- **PUBLIC EXECUTE.** At `0016` it is held on exactly the six functions in section 4, decision 4.
- **Comparison (not repeated from `0004` on).** At `0001`, `0002` and `0003`, hashes of the rows and of the tables, columns, constraints, indexes, policies, triggers, functions and table and column privileges were equal on staging and on a local PostgreSQL 18 database built from the same migrations.
- **API.** Before the grant the catalog endpoints returned HTTP 500. After it all four returned 200 with empty lists, and after the seed with the seeded rows. `/healthz` and `/readyz` returned 200.
- **Authentication stayed off.** `/api/v1/auth/csrf` returned 404, and the live OpenAPI document listed no auth route. Both were checked again after `0016`, when `/healthz`, `/readyz` and all four catalog endpoints returned 200. After the `audit` grant and after the last grant of Batch E, `/api/v1/auth/csrf` still returned 404 and the same endpoints 200.
- **Snapshots (as of 26 December; section 9 has the current one).** Only `snap-spring-grass-bidm7569` (`pre-batch-e-staging-0016`) is kept. It was taken at 14:25:26, before Batch E, and holds staging at `0016` with the seed and every grant except `notifications` and `reports_moderation`. Each earlier snapshot was deleted when the next one was taken.
- **Possible defect in `0014`, not tested.** Deleting a listing or a queued email should set the link on its notifications to NULL. `dormiostay_protect_notification_columns()` appears to reject that update, so the deletion would fail. No code in `app/` or `scripts/` deletes listings or queued emails today. Test this before any permanent-deletion or data-erasure work, and correct it in a new migration if confirmed.
- **Limit of the restore.** The only row was the migration version, so it proved structure and privileges, not the recovery of data. The timed restore for launch (T-46) remains open.

## 9. Staging record, 31 December 2026

`0017_listing_daily_views` and `0018_property_reviews`, on Neon project `small-dew-81510029`, branch `staging` (`br-weathered-dust-bim5fibs`), database `neondb`. Reported by the Owner from their own runs. Times are IST (GMT+5:30), unlike section 8. The code was `main` at `38b8170`, `Live` on Render `dormiostay-api` (`srv-dc7enprm8hqs73809tlg`).

| Step | Result |
| --- | --- |
| `0016` to `0017_listing_daily_views` | Applied. The run time and the grant output were not recorded here. The final check below shows no missing grant, so its delta is held |
| `0017` to `0018_property_reviews` | `alembic upgrade 0018_property_reviews` exited `0` |
| `property_reviews` grant | `Committed. Added: 24 of 24 privileges`: SELECT, INSERT on 10 columns, UPDATE on 12 columns, and EXECUTE on `public.dormiostay_review_author_names(uuid[])`. No DELETE or TRUNCATE |
| Final read-only check | Revision `0018_property_reviews`; `property_reviews` exists; inventory match, 273 of 273; 0 foreign-owned objects; no missing grant; 167 of 167 allowlisted privileges held; no unexpected privilege; author-name EXECUTE held |
| Neon Console, Tables | `property_reviews` exists with RLS enabled and 0 rows, as expected without listings or visits |
| Snapshot | `post-t39-staging-0018`, manual, 11:32, 35.36 MB, never expires. It replaced `post-batch-e-staging-0017` and is the only one. The Neon Console does not show its ID |

The final check was a temporary script that is not in the repository. It used `read_inventory`, `expected_inventory` and the allowlist in a read-only transaction.

**Smoke checks**

| Time | Request | Result |
| --- | --- | --- |
| 11:14, 11:25 | API `/healthz` | `{"status":"ok"}` |
| 11:13, 11:25 | API `/readyz` | `{"status":"ready"}` |
| 11:17, 11:25 | API `/api/v1/properties` | 200, empty list: `total` 0, `page` 1, `page_size` 12 |
| 11:19 | Web `/search` at 360 x 800 | `healthz`, `locations`, `institutions`, `amenities` and `properties?sort...` returned 200, and `me` 401 (signed out). The first requests on mount showed `(canceled)` before succeeding. The page showed `0 stays` and `No stays live yet` |
| 11:26 | API `/api/v1/properties/search` | `PROPERTY_NOT_FOUND` (`021ea176-48a1-4df0-bca6-6c76ab2ef8eb`). It matched the `{slug}` route, and no such listing exists |
| 11:29 | API `/api/v1/properties/search` | Generic `NOT_FOUND` (`ab138b77-b132-4782-baf7-6ec8173e421f`), from the new instance |
| 11:30 | API `/api/v1/properties` | Generic `NOT_FOUND` (`c442f700-abc4-4bbe-bf95-74bcc20bf50b`): the route was no longer mounted |
| 11:31 | Render Environment tab | `AUTH_ENDPOINTS_ENABLED=false`, as in `render.yaml` |

- **Authentication routes were on until the 11:27 deploy.** `app/main.py` mounts the property, account and review routes only when `AUTH_ENDPOINTS_ENABLED` is `true`. The 200 for `/api/v1/properties` from 11:17 to 11:25, the 401 for `me` at 11:19 and the `{slug}` match at 11:26 therefore show that the running API had it on. This is inferred from the code and responses, and the deploy below fits it. When and why it was first switched on is not recorded, and `AUTH-02` was not approved here.
- **It is now `false`.** `public_properties_router` and `reviews_router` are then not mounted by design, so `/search` gets 404 for the property calls.
- **Render deploy (confirmed by the Owner in the browser).** `dep-dcqutldg1s2s739j0170` for `38b8170`, `Deploy succeeded | Live`, 1m 10s, shown as 11:27:41. Its trigger was `Environment updated by you`, which accounts for `AUTH_ENDPOINTS_ENABLED=false` taking effect. The previous instance answered at 11:26:01 and the new one by 11:29.
- **Runtime logs (pasted by the Owner from the browser, 11:13:44 to 11:52:00).** They show `EMAIL_WORKER_STARTED` at 11:13:45, `==> Deploying...` after 11:28:07, a clean stop with `EMAIL_WORKER_STOPPED` at 11:28:50, and `Your service is live` before 11:29:55. There were no `WARNING`, `ERROR` or `CRITICAL` lines, no Python tracebacks, and no entry with `500`, `42P01`, `42501`, `property_reviews` or `dormiostay_review_author_names`.
- **Limits of the log check.** The paste has a gap of about 65 seconds, from 11:28:50 to 11:29:55; the deploy screenshot shows only `INFO` and `APP_EVENT` lines from 11:29:20 to 11:29:50. The application logs generic `APP_EVENT` JSON without HTTP status codes, so a missing `500` in the logs does not prove that no request failed. The Render CLI was not used, because its token had expired.
- **Not exercised on staging.** There are no published listings, so no request reached the listing detail page or its `property_reviews` query. The review endpoints were not tested either.
- **Way back.** Hosted downgrades are rejected. Once real review rows exist, use a snapshot restore, which loses later writes, or a forward migration.
- **Follow-ups.** On `/search` at 360 x 800, the floating `Show map` button overlaps the empty-state text. The full native Mobile T-39 Reviews UI is separate work.
