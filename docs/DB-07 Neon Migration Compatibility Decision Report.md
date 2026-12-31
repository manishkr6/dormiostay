# DB-07 — Neon migration compatibility: decision report

> **Superseded for current status (26 December 2026):** this report is a record from 20 December. Staging has since moved to `0018_property_reviews`; see sections 8 and 9 of `docs/DB-07 Incremental Staging Migration Guard.md`.

**Status:** option E, the PostgreSQL 16 guard correction and the review findings R1 to R3 (A8) are implemented and tested locally, 20 December 2026. R1 to R3 await independent re-verification. Nothing is committed, GitHub CI has not run on this work, and no hosted migration or grant has been executed.

This page has two parts. **Part A** is current. **Part B** is the analysis written before the decision. It is kept as a record, and Part A replaces it wherever they differ.

# Part A — Implementation and verification

## A1. Decision and implementation

| Item | Outcome |
| --- | --- |
| **Option E** | Implemented. `0006_properties` and `0011_visits` set and restore `app.role` and `app.user_id` inside the two lookup functions. `0013_lookup_function_context` gives databases that ran the first version the same definitions |
| **PostgreSQL 16 `pg_trgm` correction** | Implemented as one condition in `migration_inventory.py` |
| **Guard** | `0013` added to the revision chain, inventory and boundary list. It introduces no privilege |
| **CI** | PostgreSQL 18 added to the `migration-guard` job. Its tests include non-superuser owners. This configuration has not yet run on GitHub |
| **Checklist** | The DB-04 row lists the nine `email_outbox` columns. The DB-07 row refers to the guard document |

## A2. Hosted state

Checked on 20 December 2026 with GET requests to the Neon management API. No database password, SQL session, grant or change was used.

| Database | Finding |
| --- | --- |
| **Staging**, PostgreSQL **18.7** | Its schema was loaded into a local PostgreSQL 18 server and compared with the reviewed inventory. All 53 objects match `0001_foundation`, with none missing or extra. Nothing from `0002` or later is present |
| **Production** | Archived, with zero compute time. Last active three seconds after it was created, so no migration can have run |

The account has one organization, one project and two branches, each with one database. No project is shared with it. The only snapshot is from 24 November 2026.

**Limitation.** The `alembic_version` row on staging was not read. The management API returns schema definitions, not table rows, and reading a row needs a SQL session. The revision is therefore inferred from the schema. The guard reads the row itself and stops if it is not `0001_foundation`.

## A3. Test results

All runs used throwaway local containers. "Ordinary" is a role with no special attributes. "Neon-like" has the attributes Neon gives `neondb_owner`. Neither is a superuser.

| Check | PostgreSQL 16 | PostgreSQL 17 | PostgreSQL 18 |
| --- | --- | --- | --- |
| DB-07 suite after R1 to R3, all mandatory tests present | 112 of 112 | 112 of 112 | 112 of 112 |
| New database, ordinary owner: T-18, T-22, T-23, T-24, T-27, T-28, T-29 | 45 of 45 | 45 of 45 | 45 of 45 * |
| New database, Neon-like owner: same suites | 45 of 45 | 45 of 45 | 45 of 45 * |
| First-version functions repaired by `0013`, ordinary owner: same suites | 45 of 45 | 45 of 45 | 45 of 45 * |
| T-28 after its test correction, new database, ordinary owner | 9 of 9 | 9 of 9 | 9 of 9 |

\* Rerun on 20 December 2026 after the T-28 test correction, each on a fresh PostgreSQL 18 container. The mandatory-test checker passed for every suite. Results are in `.agents/db07-evidence/neon-compat/pg18-rerun/`.

**Offline API suite** after R1 to R3, same day: 1,092 passed, 198 skipped, 0 failed. The skipped tests need a disposable PostgreSQL or Redis.

**Historical results (superseded).** Before R1 to R3, the DB-07 suite had 98 tests and passed on all three versions, and the offline API suite gave 1,070 passed and 184 skipped. The feature suites in the table ran before R1 to R3 and were not repeated: those findings changed only the guard, not a migration or a grant.

Before the T-28 correction, each of the three PostgreSQL 18 runs gave 44 of 45. The one failure was the T-28 test described in A4. The PostgreSQL 16 and 17 runs of these suites also date from before the correction; on those versions only T-28 was rerun afterwards.

The repair runs built the database from the original migration files in git. After `0013`, both functions matched a new installation and table permissions were unchanged.

## A4. T-28 on PostgreSQL 18

**Cause.** PostgreSQL 18 also lists `NOT NULL` columns in `pg_constraint`. `test_t28_01_schema_rls_catalog_and_least_privilege_grants` compared that list with an exact set of three constraints and found six.

**Not caused by option E.** A control run used the original migrations from git on PostgreSQL 18. The uncorrected test failed in the same place, for the same three `NOT NULL` entries, and the other eight tests passed.

**Correction.** The query now leaves out `NOT NULL` entries with `AND contype <> 'n'`. The expected set is unchanged, and the test still checks separately that all three columns are not nullable. No migration, schema, grant or policy changed. The corrected test also passes on the original migrations.

## A5. Required before hosted migration

1. Independent review, then commit, pull request, merge and successful GitHub CI.
2. A new staging snapshot and a practised restore. The existing snapshot predates `0001_foundation`.
3. Separate Owner approval for each of the 12 migrations, `0002` to `0013`, and each of the 16 grants. The grant procedure also needs approval.
4. Verification as the restricted `dormiostay_app` role after each step.
5. AUTH-02 stays off. Production remains blocked in the guard.

## A6. T-23M fingerprints

The checklist and the ticket list are shared with the uncommitted T-23M work, so documentation edits changed the T-23M fingerprints twice on 20 December 2026. No T-23M source or test file changed. R1 to R3 (A8) changed no T-23M file, so these values still apply.

**Current**

| | SHA-256 |
| --- | --- |
| Payload | `46cc308f7605891fcfce825210957d31f1b97d42fe5a05873e4309672fa79793` |
| Full candidate | `80205b88bc771f4ca31871987e3edd0611ab0b81d103e02e3604460f5dc3c1ad` |

These follow edits to the dependencies of DB-03, DB-04, DB-05 and DB-08 in the checklist, and to the T-23M branch and base references in the ticket list and the T-23M report.

**Historical (superseded)**

| | Accepted | After the DB-04 and DB-07 checklist edit |
| --- | --- | --- |
| Payload | `d19242112e3c5bf5a6a2630c73f111b24218bcd52532343184656acb46b3ab5e` | `01507d469c47523d0b75a7bd8b91b0ce053f6d47823748597109b71228830ba8` |
| Full candidate | `1cee5ee6c0f96cb4371b7df21627e0fba76a65a0909a4308609ad4bac2019ebb` | `a18719cf507d04e369103735436c85875ba1748308f34e82e43c73a8bf398672` |

The manifests are kept under the ignored folder `.agents/t23m-evidence/`: the current one in `checkpoint-grant-dependency-docs/`, and the historical ones in `listing-uuid/` and `checkpoint-db04-db07-checklist/`.

## A7. Evidence

In the ignored folder `.agents/db07-evidence/neon-compat/`:

- `hosted/`: the Neon inventory and the staging comparison. The staging schema is in `staging-schema-readonly.sql`.
- `review/`: the DB-07 and T-28 results, the PostgreSQL 18 control and the test that its runner stops on failure.
- `impl/`: the feature suites for new and repaired databases.

## A8. Independent review findings R1 to R3

| Finding | Problem | Correction |
| --- | --- | --- |
| **R1** Existing privileges outside schema `public` | The state check did not read them, so one that existed before a run was accepted: direct TEMPORARY, CONNECT or schema USAGE with grant option, CREATE on another schema without USAGE, and parameter privileges | `grant_allowlist.py`: the privilege query reports all of them. The same check runs before a step, after it and around each grant, and rejects them with `privilege_outside_allowlist`. `incremental_migration.py` needed no R1 edit, because it already calls this query at each point |
| **R2** Incomplete chain check | Only the head and the predecessor of the requested step were compared. A revision inserted elsewhere was not noticed | `_verify_script_chain` compares the whole ordered history with `REVISION_CHAIN`, with every predecessor and no dependencies, before the target is resolved |
| **R3** Privileges removed by a grant | `apply_grant_delta` compared only what was added | Removals are compared too and rejected with `unauthorized_privilege_removal`. An allowed column privilege that the delta covers with the whole table is not counted as removed; its catalog entry must remain |

TEMPORARY inherited from PUBLIC is still accepted, as the Owner decided for staging (T-05 plan, Decision B). A test covers it.

**Tests.** There are 14 new PostgreSQL tests. Each was also run alone on a fresh PostgreSQL 18 container against the modules as they were before: the 12 rejection tests failed, and the two acceptance tests passed. They check committed state from a separate connection, and the R3 rejection tests also ask the server as `dormiostay_app`. Offline, an inserted revision is rejected for each of the 11 steps whose own predecessor is unchanged, without contacting the target. The old chain check accepted all 11.

**Limit.** Direct database privileges are read for the connected database only, not for other databases on the server.

**DB-07 payload fingerprint (SHA-256):** `8ffc64ab5d2ad6da6ef214670a1a18bb03f0a8405b6f0337f5681498956eb5e3`

It covers the 20 changed DB-07 files that are not shared with T-23M, except this report, as sorted `<sha256>  <path>` lines. The manifest and all results are in the ignored folder `.agents/db07-evidence/r1r3/`.

# Part B — Historical analysis (superseded)

> Written before the decision. These statements are **no longer current**:
>
> - that an Owner decision is pending, or that nothing has been implemented;
> - that staging runs PostgreSQL 17, or that 17 is the only supported hosted version. It runs 18.7;
> - that Neon was not contacted. The read-only check in A2 came later;
> - that the DB-04 wording is outstanding.

## 1. Summary

- **Problem:** `0006` and `0011` each create a function that stores `app.role` and `app.user_id` settings. PostgreSQL allows this only for a superuser or a role holding `SET` on those parameters. `neondb_owner` is neither.
- **Effect:** staging can reach `0005`. `0006` then fails and rolls back, so `0006` to `0012` are blocked.
- **Granting the privilege is not practical on Neon:** only a superuser can grant it, and Neon customers have no superuser.
- **Recommendation:** change the two functions to set and restore those values inside their bodies, which needs no privilege. Edit `0006` and `0011`, which have never run on a hosted database, and add `0013` for local databases that already have the old functions.
- **DB-07 guard:** ready for independent review now. This fix is a separate change.

## 2. Exact failing SQL

`0006_properties.py`, lines 406–408:

```sql
CREATE FUNCTION public.dormiostay_lookup_owner_eligibility(target_owner_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
SET app.role = 'system' SET app.user_id = '' AS $$ ... $$
```

`0011_visits.py`, lines 344–351:

```sql
CREATE FUNCTION public.dormiostay_lookup_visit_participants(
    target_visit_id uuid, caller_role text, caller_id uuid)
RETURNS TABLE(owner_phone text, tenant_name text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog
SET app.role = 'system' SET app.user_id = '' AS $$ ... $$
```

Only the two `SET app.*` clauses fail. No other statement in `0001` to `0012` needs elevated rights: with both privileges present, the full chain passed.

PostgreSQL treats `app.role` as an unknown custom parameter. It refuses to store one on a function for an ordinary role, because an extension could later define that name as a protected setting ([source, `validate_option_array_item`](https://github.com/postgres/postgres/blob/REL_17_STABLE/src/backend/utils/misc/guc.c)). Setting the value during a session is always allowed, so the application and the other migrations are unaffected.

## 3. Minimum privilege

```sql
GRANT SET ON PARAMETER app.role    TO <migration owner>;
GRANT SET ON PARAMETER app.user_id TO <migration owner>;
```

Both are required, and nothing else is. Only a superuser, or a role that already holds the privilege with grant option, can grant them.

## 4. Reproduction

Two owners were tested: a plain login role, and one built like Neon's. Neon's source creates project roles as `INHERIT CREATEROLE CREATEDB BYPASSRLS REPLICATION IN ROLE neon_superuser` ([`spec_apply.rs`](https://github.com/neondatabase/neon/blob/main/compute_tools/src/spec_apply.rs)). Each step ran through the DB-07 guard, with its Neon and TLS identity check replaced because the server was local.

Results were the same for both owners on both versions:

| Privileges held | Step | Result |
| --- | --- | --- |
| None | `0006` | `42501 permission denied to set parameter "app.role"`; still at `0005` |
| `app.role` only | `0006` | `42501 ... "app.user_id"`; still at `0005` |
| `app.user_id` only | `0006` | `42501 ... "app.role"`; still at `0005` |
| Both | `0006` to `0010` | Passed |
| Both removed | `0011` | `42501 ... "app.role"`; still at `0010` |
| Both restored | `0011` and `0012` | Passed |
| Owner grants itself either one | – | `42501 permission denied for parameter` |

On PostgreSQL 16 the guard first needed the correction in section 9.

**Can the privilege be temporary?** Yes. After it was removed, the functions still worked for `dormiostay_app` and no parameter privilege remained. It would be needed again to change either function's settings, and probably to restore a logical dump, which was not tested.

**Does `dormiostay_app` ever hold it?** No. `has_parameter_privilege` returned false for both parameters while the owner held them and afterwards. PostgreSQL gives PUBLIC no parameter privileges by default.

## 5. What Neon supports

| Question | Finding | Confidence |
| --- | --- | --- |
| Is a superuser available? | No. Customers get `neon_superuser` membership, which is not a PostgreSQL superuser ([roles](https://neon.com/docs/manage/roles), [compatibility](https://neon.com/docs/reference/compatibility)) | Documented |
| Can `neondb_owner` grant itself the privilege? | No. A role with the same attributes was refused locally, and a third-party article says Neon refuses it too ([article](https://news.lavx.hu/article/postgresql-rls-for-multi-tenant-saas-four-production-rules-and-a-neon-gotcha)) | High; not tested on Neon |
| Is a more privileged migration role available? | None is documented. Console, API and CLI roles get the same `neon_superuser` membership | High |
| Could Neon Support grant it? | Unknown. The documentation mentions requests for instance-level settings on the Scale plan, but not this privilege | Unconfirmed |

## 6. Options

| Option | Works on Neon? | Advantages | Disadvantages |
| --- | --- | --- | --- |
| **A. Temporary privilege for `neondb_owner`** | Only if Neon Support grants it | No code change | Depends on Neon for staging, production, and any later change to these functions |
| **B. Privileged migration role** | No such role found | – | Not available |
| **C. Rewrite the SQL while migrating** | Yes | Files stay the same | The SQL that runs differs from the reviewed file, and environments diverge |
| **D. New forward migration only** | No | Leaves old files alone | Cannot be reached: `0006` fails first. A second branch after `0005` would break the single-head rule |
| **E. Correct `0006` and `0011`, and add `0013`** | Yes, in the local Neon-like test | No privilege; same result everywhere; no dependency on Neon | Edits two merged migrations, so it needs an explicit exception |

## 7. Recommendation: option E (since approved and implemented)

Both functions become `plpgsql`. They save the two settings, switch to the system context with `set_config`, run the same query, then restore the settings. Signatures, ownership, volatility, `SECURITY INVOKER` and grants stay the same.

**Why editing merged migrations is acceptable here.** The rule protects databases that have already run them. Staging is recorded at `0001_foundation`, so neither file has run on a hosted database. Local databases that have run them would be brought into line by `0013`, which replaces both functions.

**Why not drop the settings and rely on Neon's `BYPASSRLS`?** The functions would then work only for an owner that bypasses row-level security, and would fail differently elsewhere.

A prototype outside the source tree gave these results:

| Check | Result |
| --- | --- |
| `0002` to `0012` through the guard, no parameter privilege | Passed for both owners on both versions |
| T-18, T-22, T-23, T-24, T-28 and T-29 PostgreSQL suites on PostgreSQL 17 | 39 of 39 for superuser, Neon-like and ordinary owners, the same as the original migrations |
| T-27 suite, with Redis | 6 of 6, ordinary owner only |
| Caller's context after a call, and after an error caught by a savepoint | Restored |
| Direct runtime call to the internal eligibility function | Denied, as before |
| Replacing the old functions at `0012` as an ordinary owner | Worked without the privilege; definitions identical to a new install |
| 50,000 eligibility calls | About 0.5 s, against 2.4 s for the original |

For the guard run, the two changed functions were left out of the object comparison, because the inventory still records the originals. The suites ran with the expected port changed in memory.

**Work needed if approved (since completed, except the final review):**

1. Edit the two functions in `0006` and `0011`. Nothing else in those files changes.
2. Add `0013` to replace both functions. Its downgrade must not restore the old form, which an ordinary owner cannot create.
3. Update the guard's revision chain, inventory and boundary entries. `0013` introduces no privilege.
4. Add a CI run of the whole chain with a non-superuser, Neon-like owner. CI currently migrates as a superuser, which is why this was missed.
5. Run the full PostgreSQL gates, then a focused independent review.

## 8. Rollback and cleanup

**Option E**

- **A failed step** rolls back in its own transaction. The database stays at the previous revision.
- **After a commit**, restore the snapshot taken before that step. The guard rejects downgrades.
- **Before merge**, revert the commit. There is no privilege to clean up.

**Option A, if chosen instead**

1. Take the snapshot and confirm the revision.
2. Neon grants the two privileges to `neondb_owner` only. Confirm `dormiostay_app` and PUBLIC do not have them.
3. Run `0006`. Either keep the privileges until `0011` is done, or remove them and ask again.
4. Whether the step passes or fails, have Neon run:

   ```sql
   REVOKE SET ON PARAMETER app.role    FROM neondb_owner;
   REVOKE SET ON PARAMETER app.user_id FROM neondb_owner;
   ```

5. Before the application uses the database, confirm this returns no rows: `SELECT parname, paracl FROM pg_parameter_acl WHERE parname IN ('app.role', 'app.user_id');`

The guard detects parameter privileges that change during a step, but not ones granted beforehand. Step 5 must therefore be done by hand.

## 9. PostgreSQL 16 ownership count

**Cause.** The guard skips objects that belong to an extension. PostgreSQL 16 marks the `pg_trgm` type `gtrgm` as a member, but not its array type `_gtrgm`. PostgreSQL 17 marks both. With an ordinary owner, the extension's objects belong to the superuser, so on 16 the guard counts `_gtrgm` as foreign-owned and rejects every step with `object_ownership_mismatch`. This fails safely and does not affect PostgreSQL 17.

**Recommendation at the time (the version statement is superseded; staging runs 18.7): fix it in the guard, and keep PostgreSQL 17 as the only supported hosted version.** It does not block staging, but CI claims support for 16 and the fix is one condition in `migration_inventory.py`: treat an array type as an extension member when its element type is one.

```sql
d.objid IN (t.oid, t.typelem)   -- instead of d.objid = t.oid, for types only
```

With this change both owners passed the chain on 16. An array type always has the same owner as its element type, so no real ownership problem is hidden. Include it in the same change as option E.

## 10. Effect on DB-02, DB-06 and DB-07 (before the correction)

| Item | Effect |
| --- | --- |
| **DB-02** (`0002`) | Not blocked by this problem. Its existing prerequisites still apply |
| **DB-06** (roles and row-level security) | `0003` to `0005` and their grants are not blocked. Everything from `0006` on is, so DB-06 cannot be completed |
| **DB-07** (guard) | Behaved correctly: it stopped and rolled back each failed step. The staging rollout cannot go past `0005` until this is decided |
| **DB-04** wording | Still outstanding: the checklist's table-wide `email_outbox` UPDATE must be corrected before any hosted migration |

Statuses in the Operational Readiness Checklist were not changed.

I recommend deciding before starting `0002`, even though `0002` to `0005` would work. Otherwise staging may wait at a partial schema.

## 11. Owner authorization required (historical; see A5)

1. **Choose the option.** E is recommended. It needs a one-time exception to edit the merged `0006` and `0011`.
2. **Approve the PostgreSQL 16 guard correction.**
3. **Approve the non-superuser CI run.**
4. **Before step 1 is carried out**, confirm that no other hosted database has run `0006` or `0011`. This report relies on the recorded staging baseline.

Hosted migrations, grants, commits and deployment still need their own approvals.

## 12. Can DB-07 go to independent review? (historical; see A5)

**Yes.** The guard corrections are complete and do not depend on this choice. The reviewer should treat the `0006`/`0011` failure and the PostgreSQL 16 count as known, open items. Option E changes the guard's chain and inventory, so that part needs a focused review of its own.

**Hosted migration is not ready.**

Evidence is in the ignored folder `.agents/db07-evidence/neon-compat/`: `matrix-16.log`, `matrix-17.log`, the suite logs and `prototype.diff`.
