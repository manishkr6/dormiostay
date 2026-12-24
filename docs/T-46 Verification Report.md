# T-46 Verification Report — Launch hardening and readiness gate

**Ticket:** T-46 · Launch hardening and readiness gate

**Branch:** `feat/t46-launch-hardening` from `main` (`a5b066c4578918d0a19f929e8aeb016fe2a1f224`)

**Update (2026-12-24):** PR #71 is merged and deployed to staging; see section 11. **The ticket stays open**, and every launch gate still applies. The status below and sections 1 to 10 are the record from before publication.

**Status (2026-12-23):** The code, configuration and document layer is complete and passes locally. Nothing is staged or committed. The first independent review returned HOLD; its findings `B1`–`B4` and `S1`–`S7` are corrected (section 9). The re-review accepted them and left one blocker, `B1-R1`, which is corrected too (section 10). The final `B1-R1` clearance, publication, PR CI, merge and deployment are pending. **The ticket stays open (D8):** a second pull request must bring the live launch evidence in section 8.

No migration, grant, dependency, environment variable, production service or GitHub setting was added or changed. No hosted service was touched. No browser, simulator, Playwright or Maestro run was made.

## 1. For the reviewer first

1. **`verify-email` limit (confirmed by the owner).** 30 per 15 minutes for each IP address, and 10 per 15 minutes while Redis is down. This is what the code, the tests and the documents have.
2. **An existing defect was found and fixed: Sentry could not deliver any event.** `sanitize_event` returned an event without the `event_id` that the Sentry library needs. The library raised `KeyError`, so no event was sent whenever a DSN was set, ordinary API errors included. The earlier tests replaced the library with a mock and could not see this. The filter now keeps the library's random ID, only when it is 32 hexadecimal characters. Tests now run the real library with a recording transport.
3. **The Redis alert is a log handler in `sentry.py`.** It listens to the event codes that `rate_limit.py` already writes. This keeps `rate_limit.py` in Commit 1 only.
4. **The restore test on real PostgreSQL is opt-in and not a CI step.** It creates and drops databases. The rules themselves (healthy copy, 15 kinds of damage, each of the 12 runtime-role rules, refused targets) run in the normal CI baseline without a database.
5. **Specification discrepancy, left open on purpose.** `GET /admin/audit` now also returns `total_capped`. `docs/Frontend Specification Document.md:462` still describes `{items, total, limit, offset}`. The field is additive, so existing clients keep working. The specification was **not** edited: this waits for a separate amendment authorized by the owner.

## 2. Approved decisions as implemented

| Decision | Implementation |
| --- | --- |
| **D1** Rate limits | Section 3 |
| **D2** Web CSP | Four directives enforced; the full policy is report-only. The inline font handler is now `/font-loader.js`. The full policy also has `default-src 'self'`, so an unlisted resource type is reported. There is no report endpoint: reports appear in the browser console |
| **D3** Capped audit count | Stops at 10,051; `total_capped` in the response; `403+` pages in the Web page. No migration |
| **D4** Alerts | Worker starts Sentry and waits up to 2 seconds for a queued alert before it exits. Three fixed alerts, each at most once an hour for each process |
| **D5** Runbooks | Two-person Admin recovery and the key runbook in `docs/operations-runbooks.md`. Planned key rotation is blocked until a Web screen exists. No reset tool |
| **D6** Copy | "student accounts with a verified email address" on Web and Mobile. "Discover verified PGs…" is left for `LEGAL-01` |
| **D7** Staging plan kept | `render.yaml` stays on the free plan. The cost guide shows about $26 a month |
| **D8** Two pull requests | T-46 stays open. The blank owner and date fields in `docs/launch-checklist.md` are outstanding launch gates |
| **D9** Docker | PostgreSQL 16 on port 5433 and Redis 7 on port 6379, removed afterwards |

## 3. Rate limits (D1)

| Route | Per | Normal | Redis down |
| --- | --- | --- | --- |
| `GET /properties` | IP | 300 / minute | 120 / minute |
| `POST /owner/documents/presign` | Owner account | 30 / hour | 10 / hour |
| `POST /auth/verify-email` | IP | 30 / 15 min | 10 / 15 min |
| `POST /auth/reset-password` | IP | 20 / 15 min | 10 / 15 min |

- **Tested through the real routes**, with a stub that counts each database session a route opens. Exactly the allowed number reach it; the next request gets `429` with `Retry-After` and opens none.
- A second address has its own allowance. For uploads, a second address does not help the same Owner, and a second Owner has a full allowance.
- Window expiry is tested in Redis (shortened to 2 seconds) and in memory (with a controlled clock).
- **Presign sign-in comes first.** The limit is per account, so the session is looked up in the database before the limit is checked. The limit precedes the route's own session.
- With `RATE_LIMIT_ENABLED=false` these routes stay open, like the other auth limits.
- **`NET-02` is a hard gate before `AUTH-02`:** without `TRUSTED_PROXIES`, every website visitor shares one allowance.

## 4. Audit count (D3)

One local run on PostgreSQL 16 through the restricted role with forced RLS. The first column is the unchanged code, on a separate run.

| Measurement | Before (50,013 rows) | After (100,026 rows) |
| --- | --- | --- |
| `T33_AUDIT_PLAN` total | 300.1 ms, 50,013 rows read | **23.3 ms, 10,051 rows read** |
| The old exact count on the same data | — | 220.5 ms, 100,026 rows read |
| `T33_AUDIT_PLAN` page | 0.23 ms | 0.33 ms |
| `/admin/audit`, median of 5 | 465.6 ms | 37.9 ms |
| `/admin/audit?actor_role=admin&offset=10000`, median of 5 | 552.8 ms | 360.5 ms |

- `T33_08` now fails unless the count reads exactly 10,051 rows. It also prints the old count's plan, so every CI run shows both.
- **Remaining cost.** A filter with fewer than 10,051 matches still reads until the table ends, and a deep page still reads the rows before it. `0017` is deferred until about 150,000 rows.
- A log with exactly 10,051 matching entries is also shown with `+`. "At least" is still correct.

## 5. Restore check and runbook rehearsal

- `verify_restore.py` passes on a healthy `0016` copy. A write in its session is refused by PostgreSQL. It fails on 17 real kinds of damage:
  - **Schema and grants (7):** a dropped table, RLS not forced, a dropped policy, a dropped index, a wrong migration head, a missing grant and an extra grant.
  - **Runtime role and ownership (10, new):** login switched off; `CREATE` on `public` for the role, and through `PUBLIC`; `CREATE` on the database; the role owning the database, a table or a function; a table owned by a third role; no `CONNECT`; no `USAGE` on `public`.
- **The role rules are not a second copy.** The script uses the list that guards every DB-07 migration (`app/db/incremental_migration.py`), and the same ownership count. A unit test pins all 12 rules, so a weakened rule fails there.
- **Test databases.** Each run uses its own random names and drops only what it created. A test proves that a database that already has the name stays: same identity, same row. The configured URL is checked exactly as given, before any name is derived from it (section 10).
- **Which owner can run the check.** The script sets `row_security = off`, so that a role bound by RLS cannot silently count too few rows. An owner with `BYPASSRLS`, as documented for Neon, can read the counts. A plain owner is bound by forced RLS, so PostgreSQL refuses the query and the check fails. It never passes wrongly. This is still to be confirmed on a hosted restore.
- **Local drill:** `pg_dump` and `pg_restore` of a database with 100,000 audit rows, then the check with minimum row counts: passed. This is not the hosted restore that the ticket requires.
- **Limits of the check.** It compares structure, privileges and row counts. It cannot tell whether a row's content is right. Without `--min-rows`, a copy without data passes. Policies are compared by name, command, type and role, not by expression. Index and constraint definitions are not compared.
- **Key rotation, rehearsed with the real services:** under a new key the old authenticator fails, a recovery code still signs in, and the services can enrol the Admin again. **No Web screen offers that last step to an Admin who is signed in,** so the runbook blocks planned rotation and describes the emergency path with recovery codes only.
- **Recovery after a restore.** The runbook keeps public traffic off until old sessions, tokens, passwords, bans and hidden listings are reconciled and signed off. Its SQL was read from the runbook and run on two local copies (before and after the restore point) as an owner without superuser or `BYPASSRLS`. Every open session, token, challenge, recovery code and queued email ended at zero, and the ban, the blocked password, the hidden listing and the withdrawn badge were applied. With `AUTH_ENDPOINTS_ENABLED=false` the sign-in, CSRF and search routes answered `404`.
- **Admin recovery:** the SQL block was read from the runbook and run as written. All sessions were revoked, old recovery codes were refused and the Admin enrolled again. `admin_mfa_manual_recovery` is not in the audit page's action filter; the runbook says how to find it.

## 6. Checks run locally on 2026-12-23

**Run again in the `B1-R1` pass, on the final files**

| Check | Result | Exit code |
| --- | --- | --- |
| API `ruff check .` | All checks passed | 0 |
| API `ruff format --check .` | 217 files already formatted | 0 |
| API `mypy` | No issues in 217 source files | 0 |
| `test_t46_verify_restore.py` | 58 passed, 5 of them new for `B1-R1` | 0 |
| API baseline, `pytest` in one run | 1,378 passed, 266 skipped (opt-in database and Redis tests). Includes `test_t46_rate_limits.py` | 0 |
| `test_t46_verify_restore_postgres.py` on PostgreSQL 16 | 21/21; no database left behind | 0 |
| Root `format:check`, `env:check`, `git diff --check` | Clean | 0 |

`apps/api/uv.lock` is absent.

**Carried forward from earlier passes. Not run again, because none of their code changed**

| Check | Result |
| --- | --- |
| T-33 on PostgreSQL 16, with `check_t06_pg_junit.py` | 8/8, accepted |
| T-45 on PostgreSQL 16, with `check_t06_pg_junit.py` | 10/10, accepted |
| Redis suites T-08, T-19, T-27, T-29, T-32 and T-46, with `check_t08_redis_junit.py` | 4, 1, 4, 1, 3 and 3, all accepted |
| Web lint, types, tests, build | Clean; 962 tests in 61 files; the built page has no inline handler |
| Mobile lint, types, configuration, tests | Clean; 1,334 tests in 47 suites; 0 `console.error`, 0 `requestClose` |
| Commits on their own | Commits 1, 1–2 and 1–4: related API tests. Commits 1–2 and 1–3: Web types and related tests. All passed |

PostgreSQL 17 and 18, and the DB-07 migration guard, are left to PR CI: no migration changed. The other PostgreSQL suites were not repeated locally. The CI `api` job gains about 10 seconds from the new Redis step.

**Clean-up.** The containers created for this work were removed: two in the first pass and one in each correction pass. The system PostgreSQL 18 on port 5432 and the two stopped `dormiostay` containers were not touched.

## 7. Prospective commits (`8 + 9 + 8 + 6 + 10 = 41` files)

**Commit 1 — API limits (8 files: 6 modified, 2 new)**

- New: `apps/api/tests/unit/test_t46_rate_limits.py`, `apps/api/tests/integration/test_t46_rate_limits_redis.py`
- Modified: `apps/api/app/core/rate_limit.py`, `apps/api/app/api/v1/auth.py`, `apps/api/app/api/v1/public_properties.py`, `apps/api/app/api/v1/owner.py`, `apps/api/scripts/check_t08_redis_junit.py`, `.github/workflows/ci.yml`

**Commit 2 — Audit count cap (9 files: 9 modified, 0 new)**

- New: none
- Modified: `apps/api/app/db/repositories/admin_overview_repo.py`, `apps/api/app/services/admin_overview_service.py`, `apps/api/app/schemas/admin_overview.py`, `apps/api/tests/unit/test_t33_admin_overview.py`, `apps/api/tests/integration/test_t33_admin_overview_postgres.py`, `apps/web/src/lib/admin-overview-api.ts`, `apps/web/src/pages/admin/AdminAuditPage.tsx`, `apps/web/src/pages/admin/AdminAuditPage.test.tsx`, `apps/web/src/pages/admin/admin-session-cache.test.tsx`

**Commit 3 — Web CSP and copy (8 files: 6 modified, 2 new)**

- New: `apps/web/public/font-loader.js`, `apps/web/config/web-security.test.ts`
- Modified: `render.yaml`, `apps/web/index.html`, `apps/web/src/components/visits/RequestVisitDialog.tsx`, `apps/web/src/pages/tenant/TenantVisits.test.tsx`, `apps/mobile/src/components/visits/RequestVisitSheet.tsx`, `apps/mobile/src/__tests__/t30m-visits.test.tsx`

**Commit 4 — Operations code (6 files: 2 modified, 4 new)**

- New: `apps/api/scripts/verify_restore.py`, `apps/api/tests/unit/test_t46_alerts.py`, `apps/api/tests/unit/test_t46_verify_restore.py`, `apps/api/tests/integration/test_t46_verify_restore_postgres.py`
- Modified: `apps/api/app/core/sentry.py`, `apps/api/scripts/worker.py`

**Commit 5 — Documents and PR #70 reconciliation (10 files: 6 modified, 4 new)**

- New: `docs/launch-checklist.md`, `docs/operations-runbooks.md`, `docs/owner-onboarding-guide.md`, `docs/T-46 Verification Report.md`
- Modified: `docs/deployment-and-environments.md`, `docs/Security and Access Document.md`, `docs/Feature Ticket List.md`, `docs/Operational Readiness Checklist.md`, `docs/T-45 Verification Report.md`, `docs/T-44M Verification Report.md`

No file is in two commits. Untracked `Icon\r` is unrelated and excluded.

## 8. Pending or deferred

**After merge**

- PR CI, post-merge CI and both Render deployments.
- `curl` check of the two Web policy headers. A change to `headers` in `render.yaml` may need a **Blueprint sync** instead of a normal deployment.

**Second T-46 pull request (live evidence)**

- One hosted restore, completed and timed; the backup-capable Neon plan; the always-on API plan.
- Sentry test events from each hosted environment; usage alerts at 70% and 90%; Upstash command usage.
- `DB-09`–`DB-11`, `NET-01`, `NET-02`, `EMAIL-01`–`05`, `LEGAL-01`, `AUTH-04`, `AUTH-02`.
- Branch protection (T-45 `D6`), the T-45 live checks, signed builds, inbox with push denied, real listings, pilots and an outside tester.
- The full Content Security Policy enforced, after the hosted journeys show no report.

Each item is in `docs/launch-checklist.md`, with space for an owner, a date and evidence.

## 9. Corrections after the first independent review

| Finding | Correction |
| --- | --- |
| `B1` Test databases with fixed names | Random names for each run; each database is dropped only if this run created it; collision test for both databases |
| `B2` Incomplete role checks | All 12 DB-07 role rules and the ownership count; unit and PostgreSQL tests (section 5) |
| `B3` Key rotation needed a Web screen that does not exist | Planned rotation blocked; emergency path with recovery codes only |
| `B4` Traffic could return before old access was cancelled | Reordered; written sign-off first; both the API and the email worker confirmed on the restored branch |
| `S1` Checklist listed two limits | All four, normal and Redis down, with a link to the authoritative table |
| `S2` `verify-email` still asked for confirmation | Recorded as confirmed |
| `S3` Visit request copy listed as open | Recorded as implemented locally; the headline stays with `LEGAL-01` |
| `S4` "No charge at launch" | Removed |
| `S5` `total_capped` is not in the Frontend Specification | Recorded as open (section 1, item 5) |
| `S6` Missing Redis evidence tests | Contradictory root totals, stray results and nested or repeated suites are rejected |
| `S7` The runbook claimed too much for the check | Table of what is and is not checked |

**Unchanged files.** In this pass, only 9 of the 41 files were edited. The SHA-256 digests of the other 32, and of `docs/Frontend Specification Document.md`, were the same before and after. Digest of the sorted `sha256sum` list of the 32 files: `13d790c952a9da9bb2e0dccdeaeeb8cc96685238d1d4b10180102771a75e7ac8`.

## 10. Correction of `B1-R1`

- **Finding.** The PostgreSQL restore test replaced the database name in `DATABASE_URL_DIRECT` with the approved name before it validated the URL. A URL that named a different database was therefore accepted.
- **Correction.** The configured URL is now validated unchanged, before anything is derived from it. Each derived name is still validated on its own, with the same rules: approved name, loopback and port 5433. Opt-in, random names and per-database clean-up are as before.
- **Regression test, without a database.** It is in `test_t46_verify_restore.py`, so the CI baseline runs it. It starts a real case of the PostgreSQL suite with a stand-in for the database engine. Two wrong database names, a remote host and port 5432 are each refused before the engine is reached. The approved URL does reach it, which proves that the stand-in is in the path. With the old rewrite put back, both wrong-name cases fail.

**Unchanged files.** Only 3 of the 41 files were edited: the two restore test files and this report. The SHA-256 digests of the other 38 were the same before and after. Combined digest of the 38 files, made as in section 9: `abf7bdf34ae2dd4b67115a5e8fef9ee442529160b6c874ec1b472e7ba23f00ad`. The digest of the 32 files in section 9 has not changed.

## 11. Addendum (2026-12-24): merge and deployment

Read again from GitHub on 2026-12-24. This replaces the "After merge" items in section 8.

- **PR #71** was merged on `2026-12-23T11:23:58Z` as `7d8a51143723d12b76845b5f817c4e184beec94c` (head `ffa9222aac1103e5b6442de3a490a4636fa35b96`).
- **CI.** PR run [`51317869503`](https://github.com/manishkr6/dormiostay/actions/runs/51317869503) and post-merge run [`51320160040`](https://github.com/manishkr6/dormiostay/actions/runs/51320160040) both passed 6/6 on the first attempt. The T-46 Redis gate passed 3/3 after the merge.
- **Staging.** Both Render deployments succeeded at `2026-12-23T11:25:01Z`: API `dep-dclqujp42hec7398m7eg` (GitHub `8789261819`) and Web `dep-dclqujp42hec7398m7k0` (GitHub `8789261879`). A `curl` check from `11:25:09Z` to `11:25:14Z` on 2026-12-23 found both Web policy headers live, so no Blueprint sync was needed.
- **PR #72** (dependency triage) followed as `93d177c4e43bf761bb8a67c96984eece24a5a93f`. It redeployed Web only; the API stays on `7d8a511`.
- **Details and T-45.** Job times, the PR #72 record and the local browser and Mobile runs are in the [T-45 Verification Report](T-45%20Verification%20Report.md), sections 12 to 20. That work was merged as PR #73 (`9001b632cfe3d4da7b3e49aeeef6f036fc974e9f`) on `2026-12-24T03:12:48Z`.

**All T-46 launch gates remain open and none is waived.** This includes everything under "Second T-46 pull request" in section 8, the T-45 physical-device checks (`D7`), the supervised Cloudinary upload (T-45 `D5`) and the `decode-uri-component` gate. Branch protection is on, but four of its seven required check names must be corrected (T-45 report, section 21). The current list is [`launch-checklist.md`](launch-checklist.md).
