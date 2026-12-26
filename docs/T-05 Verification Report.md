# T-05 Verification Report — Render Deployment & Environments

**Date:** 2026-11-22 (Initial Local Approval) | **Updated:** 2026-12-01 (Asia/Kolkata)
**Ticket:** T-05 (Render Deployment and Environments)
**Review branch:** `feature/t12-implementation` at `405711888ab8e3466899fd45923e5ac55f54be86` (committed remediation).

**T-05 GATE 4: APPROVED — INDEPENDENT SECURITY REVIEW**

**T-05 GATE 5: IN PROGRESS — FRONTEND LIVE, API TLS STARTUP FIX PENDING DEPLOYMENT**

The final decision in §7.7 approves the reviewed Gate 4 remediation. Section 7.8 closes the staging evidence requirement and records the release hold. Section 7.6 records the earlier evidence hold. Gates 1–3 retain their recorded status. Sections 1–7.5 preserve earlier reviews and dated staging observations. The historical file manifest in §4 applies to that earlier release.

## 1. Codex Astra Review Blockers Resolution Log

Codex Astra completed focused re-reviews and confirmed that all security blockers have been resolved. On 2026-11-22, Codex Astra formally issued **APPROVED FOR CONTROLLED STAGING HANDOFF**, validating the local implementation while live staging deployment remains pending.

| Blocker | Finding | Resolution Status | Verified Implementation |
|---|---|---|---|
| **BLOCKER 1: Replaceable staging approval** | `migration_guard.py` read approved staging identity from ordinary runtime environment variables. A caller could replace approval values alongside the database URL without independent Neon verification. | **FIXED** | Adopted safest security policy: **ALL remote database migrations are disabled** until independently verified staging infrastructure is available. Caller-controlled `APPROVED_STAGING_*` environment variables cannot authorize remote execution. Remote targets fail closed immediately with `ValueError` and `SystemExit("MIGRATION_TARGET_REJECTED")` before any SQL or DDL can be produced. |
| **BLOCKER 2: Alembic downgrade bypass** | `MIGRATION_ACTION=upgrade` could override actual CLI downgrade intent. Programmatic `command.downgrade()` was classified as an upgrade. Destructive `DROP TABLE` SQL was generated in offline mode. `process_revision_directives` was not a reliable execution-time downgrade guard. | **FIXED** | Implemented fail-safe action detection across CLI arguments, programmatic `EnvironmentContext.context_opts` (`fn=downgrade`, `destination_rev`), and configuration. Detected downgrades can never be overridden by `MIGRATION_ACTION=upgrade`. Upfront target rejection in `env.py` and `migration_guard.py` blocks execution before `context.configure()` or `context.run_migrations()`, guaranteeing zero DDL/SQL output on rejection. |
| **BLOCKER 3: Command-level regression tests** | Existing tests mostly passed action strings into helper functions; they failed to detect actual Alembic CLI and programmatic bypasses. Previously misreported as 13 tests (verified baseline was 11 existing command-level tests). | **FIXED** | Verified the exact baseline of **11 existing command-level tests** and added new focused tests for DNS resolution and canonical loopback handling. All tests directly exercise `alembic.command.upgrade()`, `alembic.command.downgrade()`, and `CommandLine().main()` entry points. Output buffers (`sys.stdout`/`sys.stderr`) are asserted to contain zero DDL on rejection. |
| **BLOCKER 4: Localhost DNS resolution bypass** | An approved disposable database URL using `localhost:5433` could be redirected to a remote IP (`203.0.113.17`) via a mocked DNS resolver, causing Alembic to attempt a socket connection to that remote address resulting in `MIGRATION_FAILED` rather than target rejection. | **FIXED** | In `apps/api/app/db/test_target.py` and `apps/api/alembic/env.py`, all accepted `localhost` targets are canonicalized to a literal loopback IP (`127.0.0.1`) before connection. Both online and offline Alembic executions consume this validated canonical `target`. When DNS resolves `localhost` to a remote IP, no remote socket connection is attempted and the migration connection uses literal `127.0.0.1`. Direct remote IP targets and connection override parameters are rejected. |

---

## 2. Executive Summary

| Verification Category | Status | Details |
|---|---|---|
| **Local Implementation Verification** | **PASS** | All infrastructure blueprints, build scripts, migration guards, route configs, startup probes, and test suites are 100% verified locally. |
| **Independent security review** | **Gate 1 & Gate 4 approved; Gate 5 not started** | See §7.7 and §7.8 for the current independent decision and release prerequisites. |
| **Gate 2 Staging Role Provisioning** | **COMPLETED & VERIFIED** | Restricted role `dormiostay_app` provisioned, least privilege asserted, password saved in macOS Keychain, and promoted with verified TLS auth. |
| **Gate 3 Staging Foundation Migration** | **COMPLETED & VERIFIED** | Alembic revision `0001_foundation` applied on staging branch `br-weathered-dust-bim5fibs`; 11 application tables + `alembic_version` created; baseline snapshot preserved. |
| **Gate 4 staging privilege audit** | **Approved** | Local PostgreSQL 18.6 fixture test passed (§7.7) and Neon staging PostgreSQL 18.7 read-only audit passed (§7.8) in the operator’s Mac Terminal. |
| **Gate 5 Render Service Deployment** | **NOT STARTED** | Actual creation of Render services (`dormiostay-api`, `dormiostay-web`) is NOT STARTED and deferred pending explicit user authorization. |
| **Pre-Gate-3 Recovery Snapshot** | **DELETED 2026-12-26** | Snapshot `snap-wandering-flower-bi9ojapb` (`pre-gate3-migration-baseline`, 32,047,104 bytes) was kept from 2026-11-24. Deleted by the Owner on 2026-12-26 to free the Free plan's one manual snapshot, after `0001_foundation` had replaced the state it held. See the DB-07 guard document, section 8. Current rollback point: `snap-spring-grass-bidm7569` (`pre-batch-e-staging-0016`), taken at `0016_policy_acceptances`, just before the last two grants. Later mentions in this document are dated records. |
| **Active Web API Proxy** | **BLOCKED** | Disabled in `render.yaml` pending live staging API provisioning and destination verification. |
| **Production Protection** | **PASS** | Protected production branch `br-holy-lake-bi0hc1lu` untouched; production migrations and grants strictly rejected across all pathways. |
| **Local Disposable Test Migrations**| **PERMITTED** | Allowed for integration testing under existing T-03 safeguards (`TEST_DATABASE_NAME=dormiostay_t03_test_*` on canonical loopback). |
| **Web Test & Build Suite** | **PASS** | 6 test suites, 82 passed tests (0 failures); ESLint 0 warnings; TypeScript strict 0 errors; Vite production build succeeded (`dist/`). |
| **Backend verification** | **Focused checks passed** | Current offline evidence, PG 18.6/18.7 outcomes, and earlier suite provenance are in §7.6–§7.8. |
| **Mobile Test & Quality Suite** | **PASS** | 10 test suites, 88 passed tests (0 failures); `config:mobile` passed across all 3 variants; ESLint 0 warnings; TypeScript strict 0 errors. |
| **Formatting & Whitespace Audit** | **PASS** | Prettier 100% clean across workspace; `git diff --check` returned 0 whitespace errors. |

---

## 3. Test Command Results & Evidence

### 3.1 Web Test Suite (Vitest)
```text
✓ config/render-routes.test.ts (10 tests)
✓ src/components/seo/PageHead.test.tsx (1 test)
✓ src/components/ui/startup-probe.test.tsx (4 tests)
✓ src/lib/api-client.test.tsx (32 tests)
✓ src/components/ui/ui.test.tsx (19 tests)
✓ src/app/App.test.tsx (16 tests)

Test Files: 6 passed, 6 total
Tests:      82 passed, 82 total
Time:       1.47s
```

### 3.2 Web Production Build (Vite)
```text
tsc --noEmit && vite build
✓ 2269 modules transformed.
dist/index.html                   0.89 kB │ gzip:   0.44 kB
dist/assets/index-Bf_4dLqG.css   25.91 kB │ gzip:   6.14 kB
dist/assets/index-CMCZs3Jf.js   417.46 kB │ gzip: 131.38 kB
✓ built in 141ms
```

### 3.3 Backend Test Suite (Pytest)
```text
tests/integration/test_database.py ssss (4 skipped: requires disposable DB)
tests/unit/test_bootstrap.py . (1 test)
tests/unit/test_deployment_config.py ......................................... (41 tests)
tests/unit/test_models.py . (1 test)
tests/unit/test_sentry_security.py . (1 test)
tests/unit/test_t02.py ........ (8 tests)
tests/unit/test_t03_security.py ..................... (21 tests)

Total: 73 passed, 4 skipped in 0.41s
```

### 3.4 Backend Static Analysis & Formatting
- **Ruff Lint:** `uv run --no-sync ruff check .` -> `All checks passed!`
- **Ruff Format:** `uv run --no-sync ruff format --check .` -> `28 files already formatted`
- **Mypy Strict:** `uv run --no-sync mypy` -> `Success: no issues found in 28 source files`

### 3.5 Mobile Test Suite (Jest)
```text
PASS src/__tests__/components.test.tsx (19 tests)
PASS src/__tests__/api-client.test.ts (10 tests)
PASS src/__tests__/telemetry.test.ts (10 tests)
PASS src/__tests__/showcase.test.tsx (8 tests)
PASS src/__tests__/with-ios-scene-delegate.test.ts (3 tests)
PASS src/__tests__/session-store.test.ts (7 tests)
PASS src/__tests__/form-validation.test.ts (5 tests)
PASS src/__tests__/tokens.test.ts (4 tests)
PASS src/__tests__/linking.test.ts (10 tests)
PASS src/__tests__/config.test.ts (12 tests)

Test Suites: 10 passed, 10 total
Tests:       88 passed, 88 total
Time:        1.028 s
```

### 3.6 Mobile Configuration Matrix Check (`check-config.cjs`)
```text
✓ Expo config verified for variant: development (app.dormiostay.mobile.development)
✓ Expo config verified for variant: preview (app.dormiostay.mobile.preview)
✓ Expo config verified for variant: production (app.dormiostay.mobile)
✓ EAS build profiles and environment isolation verified.
All Expo configuration checks passed.
```

### 3.7 Workspace Lint, Types & Prettier
- **Web Lint:** `npm run lint` -> ESLint passed with 0 warnings, 0 errors.
- **Web Types:** `npm run typecheck` -> TypeScript strict passed with 0 errors.
- **Mobile Lint:** `npm run lint:mobile` -> ESLint passed with 0 warnings, 0 errors.
- **Mobile Types:** `npm run typecheck:mobile` -> TypeScript strict passed with 0 errors.
- **Prettier Format Check:** `npm run format:check` -> `All matched files use Prettier code style!`
- **Git Whitespace Check:** `git diff --check` -> 0 errors.

---

## 4. Exact Safe-to-Commit File Manifest

### 4.1 New Files (8 files)
1. `render.yaml` — Root Render Blueprint specification (`plan: free`, `branch: main`, `APP_ENV: staging`, SPA fallback, unverified proxy disabled).
2. `apps/api/requirements.txt` — Pinned production dependencies for Python 3.12 on Render.
3. `apps/api/app/db/migration_guard.py` — Authoritative identity resolver, action detector, and fail-closed migration guard.
4. `apps/api/tests/unit/test_deployment_config.py` — Blueprint, requirements, probes, and migration guard CLI/programmatic regression tests (41 tests).
5. `apps/web/src/components/ui/startup-probe.tsx` — Web startup readiness probe component.
6. `apps/web/src/components/ui/startup-probe.test.tsx` — Vitest tests for startup probe and waking banner interaction.
7. `docs/deployment-and-environments.md` — 12-section deployment, environments, and migration safety guide.
8. `docs/T-05 Verification Report.md` — This verification report.

### 4.2 Modified Files (12 files)
9. `README.md` — Updated Render deployment documentation reference.
10. `apps/api/alembic/env.py` — Integrated fail-closed `migration_guard` with canonical URL consumption and downgrade rejection.
11. `apps/api/app/api/v1/router.py` — Registered `health_router` under `/api/v1`.
12. `apps/api/app/db/test_target.py` — Loopback host canonicalization to literal `127.0.0.1` and `::1`, rejecting multi-host and Unix socket overrides.
13. `apps/mobile/app.config.ts` — Deferred active `associatedDomains` and `intentFilters`.
14. `apps/mobile/eas.json` — Explicit build profiles with environment-isolated API bases.
15. `apps/mobile/scripts/check-config.cjs` — Updated assertions matching deferred linking declarations.
16. `apps/mobile/src/__tests__/config.test.ts` — Profile isolation and SecureStore partition tests.
17. `apps/mobile/src/__tests__/linking.test.ts` — Allowlisted HTTPS link handling and route security tests.
18. `apps/mobile/src/lib/linking.ts` — Allowlisted HTTPS domain handling, parameter stripping, and route validation.
19. `apps/web/config/render-routes.test.ts` — Blueprint assertions (SPA fallback active, unverified proxy rewrite disabled).
20. `apps/web/src/app/providers.tsx` — Mounted `<StartupProbe />` in top-level `Providers`.

**Total Scope:** Exactly **20 files** (8 new, 12 modified). Zero unrelated files modified.

---

## 5. Security & Verification Policy Summary

1. **Proxy Destination Safety:**
   - Active proxy forwarding in `render.yaml` is disabled until the staging API is provisioned and its assigned URL is verified.
   - Guessing hostnames is prevented; cookies and Authorization headers are protected from accidental leakage.
2. **Neon Migration Identity & Operation Safety:**
   - **All remote migrations are disabled, including upgrades, downgrades and forward fixes, until a separately reviewed enabling change is explicitly authorized.**
   - Remote staging upgrades, remote staging downgrades, remote production upgrades, remote production downgrades, and remote offline SQL generation are strictly rejected.
   - Self-declared `APPROVED_STAGING_*` variables cannot authorize remote execution.
   - `MIGRATION_ACTION=upgrade` cannot bypass downgrade protection; programmatic `command.downgrade()` and CLI downgrade arguments are accurately detected.
   - Rejection occurs before any SQL or DDL is produced.
   - Local disposable test databases (`TEST_DATABASE_NAME=dormiostay_t03_test_*`) remain fully operational for automated test runs.
3. **Localhost Resolution & Transport Safety:**
   - Accepted `localhost` targets are canonicalized to literal loopback IP (`127.0.0.1`) before connection.
   - Both online and offline Alembic executions consume this validated canonical `target`.
   - Mocked DNS mapping `localhost` to a remote IP cannot redirect connections; no remote socket connection is attempted.
   - Safe TLS configuration via `sslmode=require` (or `ssl=require`) is explicitly preserved and supported under T-03 rules. Target parameter overrides (e.g. `host=`, `port=`, `database=`, `dsn=`, `service=`, `server_settings=`) and conflicting/duplicate TLS parameters (e.g. `ssl=disable&ssl=require`, `sslmode=require&ssl=require`) are strictly rejected.
4. **Current Infrastructure Status:**
   - Local disposable test migrations: **PERMITTED**.
   - Gate 1 Technical Security Review: **APPROVED** by Codex Astra.
   - Gate 2 Staging Role Provisioning: **COMPLETED & VERIFIED** (`dormiostay_app` created, restricted, promoted with verified TLS auth).
   - Gate 3 Staging Foundation Migration: **COMPLETED & VERIFIED** (`0001_foundation` applied; snapshot `snap-wandering-flower-bi9ojapb` created and preserved).
   - Gate 4 Staging Table Grants: **LIVE BASELINE VERIFIED COMPLIANT** (`GATE 4 LIVE BASELINE — VERIFIED COMPLIANT`; 0 table and 0 column privileges on all 12 tables; no live GRANT/REVOKE necessary or executed; Astra independent approval PENDING).
   - Gate 5 Backend Render Service Deployment: **NOT STARTED**.
   - Render API destination verification and proxy activation: **BLOCKED / PENDING**.
   - Production protection: Branch `br-holy-lake-bi0hc1lu` untouched and rejected across all validation pathways.

---

## 6. Final Status

**Status: GATE 1 APPROVED; GATE 2 COMPLETED & VERIFIED; GATE 3 COMPLETED & VERIFIED; GATE 4 UPDATED LIVE BASELINE VERIFIED COMPLIANT & GEMINI 4 HYDROGEN PROVISIONAL PASS (INDEPENDENT ASTRA APPROVAL PENDING); GATE 5 NOT STARTED**
Gate 1 was formally approved by Codex Astra. Gate 2 (role provisioning) and Gate 3 (Alembic foundation migration `0001_foundation`) completed and were live verified on authorized Neon staging branch `br-weathered-dust-bim5fibs`. Updated Gate 4 live read-only verification on commit `173f6a697b5e84c86e88fd75da12c430af9a8ae4` (`task-4237`, `gate4_live_baseline_report.json`) executed the complete committed `verify_catalog_privileges()` implementation without exceptions and proved that all 12 governed tables hold zero effective table and column privileges for `dormiostay_app` and `PUBLIC`, with zero unexpected relations or routines, without executing any live database mutations. Gemini 4 Hydrogen returned `PROVISIONAL PASS — READY FOR ASTRA INDEPENDENT APPROVAL`. Independent Codex Astra security approval for Gate 4 remains **PENDING** due to temporary quota limits. Recovery snapshot `snap-wandering-flower-bi9ojapb` remains active and preserved. Gate 5 (Render service deployment) is **NOT STARTED** and strictly deferred pending independent Astra approval and separate user authorization.

---

## 7. Staging Infrastructure Progression & Gate 4 Live Baseline Verification

### 7.1 Staging Gate Progression Summary
1. **Gate 1 — Technical Security Review:** APPROVED by Codex Astra. Verified local implementation, signal runner, Keychain adapter, and 245 offline tests.
2. **Gate 2 — Staging Role Provisioning Execution:** COMPLETED & VERIFIED on Neon staging branch `br-weathered-dust-bim5fibs`. Role `dormiostay_app` created in `NOLOGIN`, unprivileged attributes asserted, password reset via Neon API, saved to macOS Keychain, and promoted to `LOGIN` with verified TLS connection.
3. **Gate 3 — Staging Schema Migration Execution:** COMPLETED & VERIFIED on staging branch `br-weathered-dust-bim5fibs`. Alembic revision `0001_foundation` applied, creating 11 application tables and `alembic_version`. Pre-migration recovery snapshot `snap-wandering-flower-bi9ojapb` created and preserved.
4. **Gate 4 — Staging Table Grants & Privilege Hardening:** UPDATED LIVE BASELINE VERIFIED COMPLIANT (`GATE 4 UPDATED LIVE BASELINE — VERIFIED COMPLIANT` on commit `173f6a697b5e84c86e88fd75da12c430af9a8ae4`). All 12 governed tables hold zero effective table and column privileges for `dormiostay_app` and `PUBLIC`, zero unexpected relations or routines exist, and zero live mutations were executed or required. 37 focused Gate 4 regression tests and 434 full API unit tests pass. Gemini 4 Hydrogen issued a provisional pass (`PROVISIONAL PASS — READY FOR ASTRA INDEPENDENT APPROVAL`). Independent Codex Astra approval explicitly remains **PENDING**.
5. **Gate 5 — Backend Render Service Deployment:** **NOT STARTED**. Local deployment readiness verified (`render.yaml`, `requirements.txt`, `session.py`, `/healthz`, `/readyz`); Render service provisioning in Singapore region deferred pending independent Astra approval and explicit user authorization.

---

### 7.2 Part A — Live Read-Only Verification Specification (Neon Staging Baseline)
- **Verification Timestamp:** `2026-11-24T17:54:25Z` (`23:24:25 IST`)
- **Verification Mode:** Strict Read-Only Catalog Inspection (`SET default_transaction_read_only = on; SET TRANSACTION READ ONLY;`)
- **Authorized Neon Project:** `small-dew-81510029` (AWS ap-southeast-1, Singapore)
- **Authorized Staging Branch:** `br-weathered-dust-bim5fibs` (staging)
- **Direct Compute Endpoint:** `ep-cold-smoke-bir1s74t.c-5.ap-southeast-1.aws.neon.tech`
- **Target Database:** `neondb`
- **Administrator Role:** `neondb_owner`
- **Governed Application Role:** `dormiostay_app`
- **Approved Local Commit:** `3a87d4e2f6d887e58a14ecde6cb538d967177676` (`fix(staging): harden Gate 4 zero-grant security baseline`)
- **Git Branch:** `feature/t05-staging-infrastructure` (clean working tree)
- **Protected Production Branch:** `br-holy-lake-bi0hc1lu` (**Untouched; strictly rejected**)
- **Preserved Recovery Snapshot:** `snap-wandering-flower-bi9ojapb` (`pre-gate3-migration-baseline`, 32,047,104 bytes, source `br-weathered-dust-bim5fibs`, created 2026-11-24T16:22:26Z)

#### Detailed Catalog Verification Results (Observed Staging State)

| Verification Item | Tested Catalog Surface | Verified Live Result | Status |
|---|---|---|---|
| **Connection Transport** | `asyncpg` client SSL context | TLS validated (`CERT_REQUIRED`, trusted CA, SNI match) | **PASS** |
| **Transaction Isolation** | `SHOW transaction_read_only` | `transaction_read_only = on` | **PASS** |
| **Authoritative Neon Identity**| `pg_settings` (`neon.*`) | `neon.branch_id = br-weathered-dust-bim5fibs`, `neon.project_id = small-dew-81510029`, `neon.endpoint_id = ep-cold-smoke-bir1s74t` | **PASS** |
| **Table Ownership** | `pg_tables` in `public` | All 12 tables owned exclusively by `neondb_owner` | **PASS** |
| **Alembic Version** | `SELECT version_num FROM alembic_version` | `0001_foundation` | **PASS** |
| **Table Privileges (12 tables)**| `has_table_privilege()` (all 7 privileges) | `False` for `dormiostay_app` and `False` for `PUBLIC` across all 12 tables | **PASS** |
| **Column Privileges (12 tables)**| `has_any_column_privilege()` (all 4 privileges) | `False` for `dormiostay_app` and `False` for `PUBLIC` across all 12 tables | **PASS** |
| **Audit Logs Protection** | `has_column_privilege('dormiostay_app', 'public.audit_logs', 'action', 'SELECT')` | `False` (zero table or column access) | **PASS** |
| **Raw Column ACLs** | `pg_attribute.attacl` on governed tables | 0 non-null ACL entries | **PASS** |
| **Raw Table ACLs** | `pg_class.relacl` on governed tables | 0 grants to `dormiostay_app` or `PUBLIC`; clean owner ACLs only | **PASS** |
| **GRANT OPTIONs** | `information_schema.table_privileges` | 0 grant options held by `dormiostay_app` or `PUBLIC` | **PASS** |
| **Default ACLs** | `pg_default_acl` | Clean; 0 grants to `dormiostay_app` or `PUBLIC` | **PASS** |
| **Role Attributes** | `pg_roles` attributes | `rolcanlogin = True`, all elevated flags (`rolsuper`, `rolcreaterole`, `rolcreatedb`, `rolreplication`, `rolbypassrls`) = `False` | **PASS** |
| **Role Memberships** | `pg_auth_members` | 0 memberships (no inherited roles or privileges) | **PASS** |
| **Object Ownership** | `pg_class`, `pg_namespace`, `pg_proc`, `pg_type` | 0 relations, 0 schemas, 0 routines, 0 types owned | **PASS** |
| **Database & Schema Grants** | `has_database_privilege`, `has_schema_privilege` | `CONNECT` on `neondb` = True, `USAGE` on `public` = True; `CREATE` = False across all | **PASS** |
| **SECURITY DEFINER Routines** | `pg_proc` where `prosecdef = True` | 0 routines in non-system schemas | **PASS** |
| **Recovery Snapshot Status** | Neon CLI control-plane query | `snap-wandering-flower-bi9ojapb` active, available, and untampered | **PASS** |

#### Zero Live Mutations & Natural Catalog State
- **Zero Live Mutations Executed:** No SQL `GRANT` or `REVOKE` command was executed on the live staging database.
- **Natural Catalog Compliance:** When Alembic executed revision `0001_foundation` under `neondb_owner` during Gate 3, PostgreSQL catalog rules ensured that newly created objects were owned strictly by `neondb_owner` with zero privileges extended to `dormiostay_app` or `PUBLIC`. Combined with Gate 2's least-privilege role provisioning (`CONNECT` on `neondb`, `USAGE` on `public`), the live database naturally satisfies the Gate 4 Zero-Table-Grant policy.

---

### 7.3 Part B — Newly Identified Security Coverage Gaps (Codex Astra Review)
1. **Gap 1 (Unexpected View Access):** Astra demonstrated that an administrator-owned view (e.g. `public.users_export`) could expose underlying table data through the view owner's elevated privileges if accessible directly or through explicit, default ACL, or inherited `PUBLIC` permissions. (Note: PostgreSQL does not automatically grant `PUBLIC SELECT` on newly created views; explicit permissions, altered default privileges, or inherited memberships create the vulnerability).
2. **Gap 2 (Wildcard Schema-Prefix Matching):** Astra identified that `WHERE nspname NOT LIKE 'pg_%'` unintentionally excluded schemas such as `pgextra` because `_` matched any single character in SQL `LIKE`.
3. **Gap 3 (Transaction Testing Accuracy):** Astra noted that unit tests previously simulated transaction objects with `AsyncMock` rather than exercising genuine SQLAlchemy transaction state machinery, while integration tests remained unexecuted against a local database.

---

### 7.4 Part C — Local Corrections & Regression Test Verification
1. **Fix 1 — Relation Inventory & View Governance:**
   - Implemented relation inventory querying `pg_class` where `relkind IN ('r', 'v', 'm', 'f', 'p')` across non-system schemas.
   - Strictly asserts that all 12 governed tables in `public` exist with `relkind == 'r'`. Fails closed if governed tables are missing, if kinds mismatch, or if catalog queries return empty or null values.
   - For all unexpected relations in accessible non-system schemas (ordinary views, materialized views, foreign tables, partitioned tables, unexpected tables), verifies all 7 table privileges and all 4 column privileges against `dormiostay_app` and `PUBLIC`. Any accessible relation raises `RuntimeError`.
   - Added 7 regression tests covering admin-owned views (`users_export`), views accessible via `PUBLIC`, materialized views, column privilege leaks, missing governed tables, empty catalogs, and invalid relation kinds.
2. **Fix 2 — Literal Schema-Prefix Matching & Routine Audit:**
   - Replaced wildcard-sensitive matching with exact literal prefix comparison `left(nspname, 3) <> 'pg_' AND nspname != 'information_schema'` across schema inventory, routine audits, and table ownership.
   - Preserves exclusions for PostgreSQL system namespaces (`pg_catalog`, `pg_toast`, etc.) while correctly including `pgextra` and boundary schemas.
   - Audits routines in non-system schemas: enforces allowlist on `SECURITY DEFINER` routines, and verifies that callable routines in unexpected schemas (e.g. `pgextra`) cannot be executed by `dormiostay_app` or `PUBLIC`.
   - Added 3 regression tests covering `pgextra` USAGE rejection, and rejection of callable routines in unexpected schemas for `dormiostay_app` and `PUBLIC`.
3. **Fix 3 — Accurate Transaction Test Evidence & Test Tier Distinction:**
   - Clearly documented the 5 verification tiers to prevent conflation of simulated mocks, real engines, and live targets:
     1. **Real SQLAlchemy transaction testing using SQLite:** `test_genuine_sqlalchemy_transaction_machinery_offline` exercises genuine SQLAlchemy 2.0 transaction machinery offline via SQLite in-memory, reproducing the autobegin collision (`InvalidRequestError`), proving the single `begin()` boundary, and verifying automatic rollback on error.
     2. **Simulated Python unit tests:** `StatefulTransactionConnection` is a simulated unit mock verifying runner control flow, preflight ordering, and fail-closed branching in Python memory.
     3. **Earlier Neon live read-only verification:** Live read-only baseline on 2026-11-24 verified zero table and column privileges on all 12 governed tables on staging branch `br-weathered-dust-bim5fibs` without live mutations.
     4. **New security checks not yet verified against Neon:** The new relation inventory, view auditing, and literal schema checks in `grant_guard.py` have been verified locally via unit tests, but have **NOT** yet been executed against live Neon staging.
     5. **PostgreSQL integration tests not performed:** Live PostgreSQL integration tests against a real PostgreSQL instance remain unexecuted in local offline testing due to the absence of a disposable local PostgreSQL container.
4. **Fix 4 — asyncpg PostgreSQL Internal "char" Array Codec Compatibility:**
   - **Identified Failure:** During the final live read-only verification against Neon staging, `verify_catalog_privileges()` aborted with `asyncpg.exceptions.DataError: invalid input for query argument $1: ['r', 'v', 'm', 'f', 'p'] (invalid array element at index 0: a bytes-like object is required, not 'str')`.
   - **Root Cause:** In PostgreSQL's system catalog, `pg_class.relkind` is stored as PostgreSQL's internal single-byte char type (`"char"`). In the query `c.relkind = ANY(:monitored_kinds)`, PostgreSQL inferred parameter `$1` as type `"char"[]`. `asyncpg`'s array encoder for `"char"[]` expects single-byte `bytes` (e.g. `b'r'`) rather than Python `str`, triggering a `DataError`.
   - **Narrowly Scoped Correction:**
     In `grant_guard.py:410-416`, explicitly cast `c.relkind` to `text` and cast the parameter array to `text[]`:
     `c.relkind::text AS relkind` in SELECT, and `c.relkind::text = ANY(CAST(:monitored_kinds AS text[]))` in WHERE.
     This forces PostgreSQL to infer parameter type as `text[]` (OID 1009), which `asyncpg`'s text array encoder encodes cleanly from Python `list[str]`.
   - **Preserved Invariants:** Preserves the relation inventory query, relation kinds `('r', 'v', 'm', 'f', 'p')`, unexpected view/matview/foreign/partitioned table detection, table/column privilege assertions, and fail-closed integrity checks. No other queries in `grant_guard.py` compare against internal `"char"` arrays (`c.relname` is type `name`, which handles `str` arrays cleanly).
   - **New Regression Test:** Added `test_relation_inventory_query_syntax_and_parameter_binding` asserting explicit `text`/`text[]` casting, `list[str]` parameter binding, and clean SQLAlchemy PostgreSQL dialect compilation.
5. **Test Suite Results:**
   - **42/42 Gate 4 focused regression tests passed** (includes 5 new sequence `'S'` privilege tests).
   - **439/439 full API unit test suite passed**.
   - **Ruff Lint:** Clean (0 errors).
   - **Ruff Format:** Clean (35 files formatted).
   - **Strict Mypy:** Clean (0 issues in `grant_guard.py` and `test_gate4_grant_guard.py`).

6. **Fix 5 — PostgreSQL Sequence (`relkind = 'S'`) Privilege Governance (Astra Blocker):**
   - **Astra Finding:** Codex Astra returned `CHANGES REQUIRED — REPRODUCIBLE SECURITY BLOCKER` because `MONITORED_RELATION_KINDS` in `grant_guard.py` excluded `'S'` (sequences), creating a source-level coverage gap where an administrator-owned sequence with effective `USAGE`, `SELECT`, or `UPDATE` privileges could be accessed by `dormiostay_app` or `PUBLIC` despite zero table privileges.
   - **Exact Local Correction:**
     - Added `'S'` to `MONITORED_RELATION_KINDS = ("r", "v", "m", "f", "p", "S")` while preserving `c.relkind::text = ANY(CAST(:monitored_kinds AS text[]))` `asyncpg` binding.
     - Added `SEQUENCE_PRIVILEGES = ("USAGE", "SELECT", "UPDATE")` and audited every sequence in non-system schemas via PostgreSQL's `has_sequence_privilege(:role, :seq, :priv)` for both `dormiostay_app` and `PUBLIC`.
     - Distinguished sequence existence from effective access (owned/identity/serial sequences with zero `dormiostay_app` and `PUBLIC` privileges pass cleanly; any `True` or malformed/null response fails closed with `RuntimeError`).
   - **New Regression Tests:** Added 5 unit tests covering `MONITORED_RELATION_KINDS` sequence inclusion, rejection of sequence `UPDATE` granted to `dormiostay_app`, rejection of sequence `USAGE` granted via `PUBLIC`, clean pass for unprivileged owned sequences, and fail-closed handling of malformed `has_sequence_privilege` returns.

---

### 7.5 Part D — Gate 4 Sequence-Aware Live Verification Evidence (`0a576a3`), Review & Downstream Status
- **Gate 4 Sequence-Aware Live Staging Verification (`2026-11-25T13:31:50Z` / `19:01:50 IST`, `task-4511` on commit `0a576a3c3f5761a341eb87873b7e4e2e9569c05c`):** **PASSED** (`GATE 4 SEQUENCE-AWARE LIVE BASELINE — VERIFIED COMPLIANT`, recorded in `gate4_sequence_live_baseline_report.json`).
  - **Target:** Commit `0a576a3c3f5761a341eb87873b7e4e2e9569c05c` on branch `feature/t05-staging-infrastructure` (clean working tree); Neon project `small-dew-81510029`, staging branch `br-weathered-dust-bim5fibs`, endpoint `ep-cold-smoke-bir1s74t`, host `ep-cold-smoke-bir1s74t.c-5.ap-southeast-1.aws.neon.tech`, database `neondb`, admin `neondb_owner`, runtime application role `dormiostay_app`.
  - **Transport & Transaction Safety:** Verified TLS connection (`sslmode=verify-full`, `PGSSLROOTCERT=/etc/ssl/cert.pem`) inside an enforced `READ ONLY` transaction (`transaction_read_only = on`).
  - **Committed Verifier Execution:** The complete, committed `verify_catalog_privileges()` function executed without modification or exceptions, evaluating 330 security assertions with zero violations.
  - **12 Governed Tables Verified:** All 12 governed tables (`11` application tables + `alembic_version`, `relkind = 'r'`, owner `neondb_owner`) verified at Alembic revision `0001_foundation` with strictly **zero effective application-table privileges** (all 7 privileges: `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER` returning `False` for both `dormiostay_app` and `PUBLIC`) and zero column privileges (including `audit_logs.action` `SELECT`).
  - **Sequence Discovery & Live Limitation:** `MONITORED_RELATION_KINDS = ("r", "v", "m", "f", "p", "S")` executed via the corrected text array query. Exactly **zero sequences** (`relkind = 'S'`) were found in non-system schemas because the foundation schema uses UUID primary keys across all 11 tables. **Explicit limitation:** Because zero sequences exist in the live staging database, live sequence privilege checks (`has_sequence_privilege`) were not exercised against an existing sequence; live verification confirmed catalog inventory filtering and zero-grant assertion on 0 live sequences.
  - **Simulated Unit Tests vs. Real PostgreSQL Execution:** Positive and negative sequence privilege grant scenarios (rejection of sequence `UPDATE` granted to `dormiostay_app`, rejection of sequence `USAGE` granted via `PUBLIC`, clean pass for unprivileged owned sequences, and fail-closed handling of malformed returns) were verified via the **5 simulated in-memory unit regression tests** in `test_gate4_grant_guard.py` (which test Python control flow and SQL branching against mock connection objects), distinct from the **live PostgreSQL catalog execution** on Neon staging.
  - **Raw ACLs, Schemas, Ownership & Routines:** Raw column ACLs are clean (`0` custom ACLs); raw table ACLs contain only owner ACL on `audit_logs` (`0` grants to `dormiostay_app` or `PUBLIC`); `0` GRANT OPTIONs; `0` default ACL grants; `0` elevated role attributes; `0` role memberships; `0` objects owned by `dormiostay_app`; `CONNECT` on `neondb` = `True`, `USAGE` on `public` = `True`, `CREATE` = `False`; `0` `SECURITY DEFINER` routines in non-system schemas.
  - **No Live Database Mutations:** Zero live `GRANT` or `REVOKE` operations were executed or necessary; the staging database is natively compliant with the zero-table-grant and zero-sequence-grant security policy.
  - **Preserved Recovery Snapshot:** Snapshot `snap-wandering-flower-bi9ojapb` (`pre-gate3-migration-baseline`, `32,047,104` bytes, created `2026-11-24T16:22:26Z`) verified active, untampered, and available. Production branch `br-holy-lake-bi0hc1lu` untouched.
- **Gemini 4 Hydrogen Provisional Review:** Returned **`PROVISIONAL PASS — SEQUENCE FINDING RESOLVED`** on `0a576a3c3f5761a341eb87873b7e4e2e9569c05c` (technical audit; does not replace independent Astra certification).
- **Independent Codex Astra Approval:** Explicitly **PENDING** (re-review submission ready with live sequence verification evidence).
- **Gate 5 (Render Service Deployment):** **NOT STARTED** and strictly deferred pending independent Astra approval and explicit user authorization. Zero cloud resources provisioned on Render. Zero migrations or live SQL executed.


---

### 7.6 Independent Gate 4 re-review, 2026-11-30

**Prior decision, superseded by §7.7. CHANGES REQUIRED — GATE 4 SECURITY BLOCKERS.** The three source defects are corrected. The remaining blocker is execution evidence for the corrected verifier on PostgreSQL 17 or later. This review used only the local checkout. No staging or production access occurred.

#### Security corrections and regression evidence

- **Exact relation identity.** `verify_catalog_privileges()` selects `pg_class.oid` alongside namespace, name, owner and text-cast relation kind. The inventory includes ordinary and partitioned tables, leaves, views, materialized views, foreign tables and sequences. The literal system-schema prefix filter is preserved. PostgreSQL privilege functions accept a relation OID as their object argument. The verifier binds an integer with an explicit `oid` cast for table, column and sequence checks, including the individual `audit_logs.action` check. The raw table and column ACL scans bind the governed OIDs as `oid[]`. Quoting in a discovered name only affects diagnostics. Coverage includes `test_oid_based_privilege_audit_handles_quoted_identifiers` and `test_governed_tables_audited_by_exact_catalog_oid`.
- **Version-aware privilege coverage.** The verifier reads and records `server_version_num`. At 170000 and above it checks the seven base table privileges plus `MAINTAIN` for the application role and PUBLIC on every monitored non-sequence relation, including unexpected materialized views. Earlier servers receive the seven base privilege names. Sequences take their own branch for USAGE, SELECT and UPDATE. A privilege lookup must return exactly false. An unsupported call or database exception aborts the audit. The existing role-membership, raw ACL and global/per-schema default ACL checks remain in place. Tests include `test_pg17_maintain_privilege_granted_to_app_rejected`, `test_pg17_maintain_privilege_granted_to_public_rejected`, `test_pg17_maintain_on_unexpected_matview_rejected` and `test_pg16_omits_maintain_privilege_without_error`.
- **One read-only snapshot.** `audit_gate4_read_only()` rejects a connection with an existing transaction. Its first statement sets READ ONLY and REPEATABLE READ. It fixes transaction-local catalog lookup order, checks read-only mode, verifies connection and role identity, requires exactly one row containing `0001_foundation` in `public.alembic_version`, and calls the catalog verifier on the same connection. The verifier independently checks SQLAlchemy transaction state, the server read-only setting and the asyncpg driver's physical transaction state. Exceptions exit the transaction through SQLAlchemy and success is returned only after context exit. Independent inspection corrected the draft's unqualified, first-row-only revision read and added physical transaction and consistent-snapshot protection. Tests include `test_audit_gate4_read_only_success_lifecycle`, `test_audit_gate4_read_only_rejects_already_active_transaction`, `test_audit_gate4_read_only_rejects_wrong_migration_revision` (empty, wrong or multiple heads), `test_logical_transaction_without_driver_transaction_rejected` and `test_audit_gate4_read_only_automatic_rollback_on_failure`. Runner tests use mocks. The existing SQLite transaction test exercises SQLAlchemy rollback.

[Guard and read-only runner](../apps/api/app/db/grant_guard.py) · [Gate 4 regression suite](../apps/api/tests/unit/test_gate4_grant_guard.py)

#### Evidence by source

| Evidence                                        | Result                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Astra, final affected offline suites            | 398 passed, 1 skipped in 28.13s across Gate 4, staging migration guard, staging role provisioning, T-12 release contract and Render readiness. Gate 4 contributed 56 passed and 1 skipped. The release contract contributed 7 passed.                                                            |
| T-12 subprocess correction                      | `test_remote_entry_refuses_even_with_dispatch_arguments` resolves the API root from the test file and executes the module with that working directory. It still requires a nonzero exit and the specific `GATE3B_DISABLED` stderr marker. A module discovery error cannot pass.                  |
| Astra, static checks                            | Ruff lint and Ruff format check passed for the three modified Python files. Strict project-configured Mypy passed for the same three.                                                                                                                                                            |
| Gemini, earlier checkout of the working changes | Gate 4 53 passed and 1 skipped. T-05 suite 418 passed and 1 skipped. Full backend unit suite after the subprocess correction 735 passed, 1 skipped, 0 failed. No full-run transcript was located in the workspace. These are historical reported outcomes. Astra reran the affected suites only. |
| Formatting and release hygiene                  | The repository's Prettier policy excludes `docs/`. The new closure section was separately formatted and checked with the project Markdown formatter. Final whitespace and four-file manifest checks cover the unstaged patch.                                                                    |
| Historical Neon evidence                        | Section 7.5 records a read-only run at `0a576a3` on 2026-11-25 with 12 governed relations, foundation revision and zero sequences. It predates the OID overloads, MAINTAIN and controlled runner. The original live JSON and a new live observation were unavailable for this review.            |

Historical T-12 development-branch paths (intentionally excluded from this T-05 release candidate, which contains only foundation migration `0001_foundation` and does not include T-12 incremental migration or Gate 3b entry points): `apps/api/tests/unit/test_t12_release_contract.py` (subprocess test, historical revision `4057118`) · `apps/api/scripts/gate3b.py` (retired staging migration CLI, historical revision `dc9312d`).

#### PostgreSQL execution gap at initial review

Gemini reported a local PostgreSQL 18 installation, an apparent listener on port 5432 and sandbox permission errors on TCP and Unix sockets. This review found no supplied, authorized, reachable disposable fixture. The interrupted real-catalog test had only a skip condition and would silently succeed when enabled. The corrected test requires explicit opt-in, validates a loopback disposable URL and its database name, verifies the connected database and executes actual assertions in a read-only transaction. Its offline skip is the only skip in the affected run.

**Exact follow-up for an authorized operator.** Use an existing approved loopback PostgreSQL 17+ disposable fixture named `dormiostay_t03_test_<suffix>`. It needs the 12 clean foundation tables, the expected application role and schema privileges, a public sequence named `gate4"sequence` and a public materialized view named `gate4"maintenance`. The app and PUBLIC must have no effective relation grants. A distinct fixture role `gate4_catalog_probe` needs MAINTAIN on that materialized view and no earlier effective relation grants. Supply the existing connection through `TEST_DATABASE_URL` and the exact approved name through `TEST_DATABASE_NAME` in the environment. From `apps/api`, run:

```sh
OFFLINE_ONLY=0 .venv/bin/python -m pytest -q -p no:cacheprovider tests/unit/test_gate4_grant_guard.py::test_disposable_postgres_oid_and_maintain_real_catalog
```

The test requires the quoted fixtures to exist, runs the full clean catalog audit, checks the reported server version and requires the second audit to reject MAINTAIN on the exact materialized view. Capture the pytest outcome and server version without credentials. Fixture preparation, if needed, requires separate authorization. The command performs only read-only inspection and transaction-local settings. A successful disposable run closes the driver/catalog execution gap. Fresh verification of the staging state requires a separately authorized read-only run of the controlled runner on the selected revision.

#### Deployment revision and authority

Both Blueprint services select `main`. The locally recorded `origin/main` is `f0eaaf80e78c3d6e7a8fa7c2f9f898ea19d1f171`. It lacks the Gate 4 verifier and the explicit `AUTH_ENDPOINTS_ENABLED=false` Blueprint entry. The local feature HEAD includes the auth setting, and the three remediations exist only in its working tree. With this Blueprint, a separately reviewed PR to main and verification of the resulting deployment SHA are required before deployment. A different deployment source would require separate authorization.

The API build installs dependencies and its start command launches Uvicorn. Neither runs Alembic. The remote foundation guard requires an empty database baseline, the incremental staging CLI exits disabled, and the active incremental runner is restricted to disposable targets. The historical Gate 4 Python mutation entries remain retired and the legacy SQL entry raises an exception. The documented Neon baseline remains `0001_foundation`. Source inspection found no automatic path to apply `0002_email_outbox` or `0003_row_level_security`; today's live revision was not observed.

[Blueprint](../render.yaml) · [Foundation guard](../apps/api/app/db/migration_guard.py) · [Retired mutation CLI](../apps/api/scripts/execute_gate4_grants.py) · Historical T-12 incremental runner (intentionally excluded from this T-05 release candidate, which contains only `0001_foundation` and no T-12 incremental migration or Gate 3b entry points): `apps/api/app/db/gate3b.py` (historical revision `4057118`).

The pre-commit manifest comprises `apps/api/app/db/grant_guard.py`, `apps/api/tests/unit/test_gate4_grant_guard.py`, `apps/api/tests/unit/test_t12_release_contract.py` and this report. Proposed subject: `fix(security): harden Gate 4 privilege audit and verification`. Keep the candidate on the feature branch pending the missing evidence and explicit commit authorization. Gate 5 remains unstarted.

#### Operator preflight and local fixture authorization

The operator reported an authenticated read-only preflight on PostgreSQL 18.6 at `127.0.0.1:5432` as `postgres`. The proposed database and both role names were absent, and `pg_trgm` 1.6 was available. The operator authorized creation of the named local fixture, revision `0001_foundation`, its specified grants, and one real-catalog test. The agent has no interactive password channel to the operator's Mac Terminal. No creation, migration, grant, or test result was observed in this session. The subsequent operator execution is recorded below.

### 7.7 Final independent Gate 4 decision

**APPROVED** for the reviewed four-file working-tree patch based on `6d1718c364b9473cbe2eee21de784995c56b4da6`. All three source findings are resolved. Gate 5 remains unstarted.

**Operator execution.** The operator reported that `tests/unit/test_gate4_grant_guard.py::test_disposable_postgres_oid_and_maintain_real_catalog[asyncio]` completed on PostgreSQL 18.6 in the Mac Terminal with **1 passed, 0 failed, 1 warning** (PytestAssertRewriteWarning involving anyio). Fixture verification reported database `dormiostay_t03_test_gate4`, revision `0001_foundation`, 12 ordinary foundation tables including `alembic_version`, the sequence `gate4"sequence`, the materialized view `gate4"maintenance`, and successful fixture grant checks. The fixture was retained.

**Independent interpretation.** The test checks both quoted catalog names and kinds, then calls the actual OID-based verifier through asyncpg. The clean run checks effective relation and column privileges and all three sequence privileges for the application role and PUBLIC. It asserts MAINTAIN is false on users. The probe run must reject MAINTAIN on the named materialized view. Both run within a read-only repeatable-read transaction; the verifier checks the PostgreSQL setting and the physical driver transaction. The test calls the catalog helper directly. Revision evidence comes from fixture verification; runner identity, revision, rollback and invalid transaction cases have separate source and unit-test evidence.

**Agent verification at closure.** Inspected source and assertions. Offline Gate 4 and T-12 release-contract suites returned 63 passed and 1 expected offline skip in 0.73s. Ruff lint and format checks and strict Mypy passed for the three modified Python files. The host result above is operator-supplied. No database access or cleanup occurred during this review.

**Gate 5 prerequisites at the time of §7.7.** Reconcile the approved patch and auth-disable setting with the Blueprint’s selected main revision, verify the intended staging baseline with the corrected read-only runner under separate authorization, and obtain explicit deployment authorization. Historical Neon observations in §7.5 predate these fixes.

### 7.8 Neon staging evidence closure and release decision, 2026-12-01

**Gate 4 security evidence is complete. Render Gate 5 remains on hold.** The operator reported PASS from an approved Mac Terminal run of the committed `resolve_grant_target()` and `audit_gate4_read_only()`. This review compared the supplied summary with the source at `4057118`. The terminal session and raw return dictionary were not independently observed.

| Evidence | Validation against the committed source |
| --- | --- |
| Target | Project `small-dew-81510029`, staging branch `br-weathered-dust-bim5fibs`, endpoint `ep-cold-smoke-bir1s74t`, database `neondb` and connection role `neondb_owner` match the approved identity. Production shares the project but uses protected branch `br-holy-lake-bi0hc1lu`. The resolver checks the pinned host and control-plane identity. The privilege subject is `dormiostay_app`. Target identifiers come from target resolution and operator context. |
| Runner | Operator verdict PASS corresponds to top-level `status="PASSED"`. The other top-level fields are `transaction_read_only="on"`, `migration_revision="0001_foundation"` and `catalog_results`. The runner checks the single revision and identity inside one read-only, repeatable-read transaction. |
| Catalog | Nested `server_version_num=180007` selects PostgreSQL 18.7 privilege coverage including MAINTAIN. The 12 reported names below match the governed keys of nested `table_privileges`. The count and sorted list summarize that mapping. The summary omits its individual boolean values. |
| Assertions | All 13 labels below match nested `catalog_assertions` in source order. They summarize checks completed before return. They supply neither row counts nor a per-object trace. |

**Governed tables (12).** `alembic_version`, `amenities`, `audit_logs`, `email_verification_tokens`, `institutions`, `locations`, `password_reset_tokens`, `platform_settings`, `property_categories`, `user_profiles`, `user_sessions`, `users`.

**Returned catalog assertions (13).** `relation_inventory_verified`, `zero_sequence_privileges_verified`, `zero_table_privileges_verified`, `zero_public_privileges_verified`, `zero_effective_column_privileges_verified`, `raw_acls_clean`, `zero_grant_options_verified`, `default_acls_clean`, `non_system_schemas_audited`, `no_unexpected_security_definer_routines`, `unexpected_schema_routines_audited`, `least_privilege_schema_db_verified`, `zero_object_ownership_verified`.

**Scope.** The staging PASS establishes the operator-reported foundation snapshot under the corrected runner. The summary supplies no exact execution SHA, timestamp, current sequence count or deliberate failing case. Section 7.5’s zero-sequence count belongs to the earlier staging run. Section 7.7’s separate PostgreSQL 18.6 disposable integration test exercised actual quoted objects and deliberate MAINTAIN rejection through the catalog helper. Together with the independent source approval, these results satisfy Gate 4’s outstanding security evidence requirements. The local fixture remains retained.

**Release alignment before Gate 5.**

1. Obtain authorization for a scoped T-05 release PR. Refresh the remote refs when authorized and base an isolated release branch on the verified current `origin/main`. Both Blueprint services select `main`. Local `main` is `fab4a45`; cached `origin/main` is `f0eaaf8` and lacks the verifier and explicit API auth-disable entry.
2. Review and integrate the T-05 foundation, target guards, retired mutation paths, controlled verifier and applicable regression tests and evidence through `4057118`. Bring over the API Blueprint setting `AUTH_ENDPOINTS_ENABLED=false` and its readiness checks from `1f0033f`, checking all dependencies against the release base. The T-05 branch at `b5ceae2` predates both fixes. The T-12 feature history includes later tickets, so a wholesale merge exceeds this release scope.
3. Review the complete PR diff, verify both service branch selectors, run the affected offline guard and Render readiness suites, and confirm the build and start commands perform no migrations. Check deployment triggers before any push or merge that could deploy. Following approved integration, record and verify the resulting remote main SHA and Blueprint there. Gate 5 requires separate owner authorization for that SHA and verification of the effective API auth-disable setting on Render.

Git publication and integration, Render provisioning/configuration/deployment and smoke tests, further live audits or credential use, database changes including migrations and grants, production access, fixture cleanup and T-06 each remain outside this evidence closure.

[Committed verifier source](../apps/api/app/db/grant_guard.py) · [Pinned target identity](../apps/api/app/db/migration_guard.py) · [Render Blueprint](../render.yaml)

### 7.9 Gate 5 initial Blueprint deployment & runtime TLS remediation, 2026-12-01

- **Observed Render frontend (`dormiostay-web`):** Deployed `live` (`dep-dc7en33m8hqs738084p0`) at `1efe9e75166de283ffebda22103ed6a98eb71f87` serving `https://dormiostay-web.onrender.com` (HTTP `200`).
- **Observed Render backend (`dormiostay-api`) failure & masked exception:** Deploy `dep-dc7enqbm8hqs73809v20` (`update_failed`) emitted 2 `APP_EVENT` and 2 `INTERNAL_SERVER_ERROR` JSON log lines (~400ms into lifespan) and exited with Uvicorn status `3`.
- **Observed Neon idle endpoint metadata:** Read-only Neon metadata for `ep-cold-smoke-bir1s74t` showed `current_state: idle`, `last_active: 2026-12-01T12:20:45Z`, and `suspended_at: 2026-12-01T12:26:31Z` (observed after the failed deploy; this metadata does not by itself prove whether a socket was opened).
- **Independently reproduced failure & inferred live exception:** Local execution with `?sslmode=verify-full` and absent `~/.postgresql/root.crt` raised `asyncpg.exceptions.ClientConfigurationError` before socket connect and produced the same 2 `APP_EVENT`, 2 `INTERNAL_SERVER_ERROR`, Uvicorn exit `3` sequence. Live exception identity on Render remains **inferred** (not directly observed) because `JsonFormatter` masks startup exceptions.
- **Implemented remediation (`apps/api/app/db/session.py`):** When `ssl=verify-full` is configured, `create_engine()` supports either (1) no explicit PostgreSQL TLS policy (a genuinely absent `~/.postgresql` directory or one with no TLS policy files, and no `PGSSL*` env vars), constructing `ssl.create_default_context()` (`CERT_REQUIRED`, `check_hostname=True`) using the system CA trust store and passing it via `connect_args["ssl"]`, or (2) explicit CA trust via `PGSSLROOTCERT` or `~/.postgresql/root.crt` (preserving `ssl=verify-full` so `asyncpg` enforces or rejects it before transport). Unsupported/incomplete client-identity, CRL, or protocol-override policies (`PGSSLCERT`, `PGSSLKEY`, `PGSSLCRL`, `PGSSLMINPROTOCOLVERSION`, `PGSSLMAXPROTOCOLVERSION`, and `~/.postgresql/{postgresql.crt,postgresql.key,root.crl}`), empty `PGSSL*` values, invalid `HOME`, non-directory or inaccessible `~/.postgresql` paths, dangling symlinks, and unsupported URL TLS parameters fail closed with `ValueError` before transport.
- **Verification & pending live checks:** Added deterministic unit, mocked-driver-boundary, intercepted actual-`asyncpg` driver (with isolated `HOME`/`PGSSL*`/`PGPORT` and explicit port `5432`), orphan/unsupported client-cert/key, invalid `HOME`/`~/.postgresql`/dangling-symlink, and in-memory untrusted-cert handshake tests in `apps/api/tests/unit/test_t03_security.py`. Live API redeployment on Render, `GET /healthz`, `GET /readyz`, auth-disabled verification, and runtime `FRONTEND_ORIGIN` CORS verification remain **PENDING**.

## Post-merge staging verification and proxy configuration

Remote main and both live Render deploys matched `631c340f55a118780d69b359ee5f8fc005c3f9fa` after PR #5. The web deploy was `dep-dc7fdohsrm7s73d18i1g` and the API deploy was `dep-dc7feiec6qcc73env1i0`. Post-merge CI passed. [GitHub Actions run](https://github.com/manishkr6/dormiostay/actions/runs/46692651364)

Fresh HTTPS probes returned 200 HTML for the web root, 200 JSON with status `ok` for both liveness paths and 200 JSON with status `ready` for both readiness paths. The API startup window contained sanitized APP_EVENT records. Trusted frontend preflight returned 200 and the exact frontend origin. Unauthorized preflight returned 400 without an allow-origin header. Only the four probe routes appeared in OpenAPI. Empty login and registration POSTs returned API 404s.

The 108 backend and 48 overlapping isolation test passes belong to the earlier TLS verification. Gates 1–4 retain their historical approvals. The proxy configuration targets the verified API origin. Post-proxy deployment evidence and final approval remain pending.

Proxy candidate checks passed locally (11 web routing tests and one backend Blueprint test). Web lint, TypeScript, scoped Prettier, Ruff lint and format, and the Render Blueprint validator passed. Render reported one planned action.

### 7.10 Final Gate 5 closure — API proxy, mobile staging handoff, and live verification, 2026-12-02

- **Merged PRs closing T-05:**
  - **PR #5** (`631c340f55a118780d69b359ee5f8fc005c3f9fa`): `fix(db): use verified SSLContext for Render Neon runtime connections`.
  - **PR #6** (`5c1add50ce1349df7bea673b1a065afb6fcd6fd0`, commit `aa6e3f196d17f566ee4f07471b23c15cda04fcf7`): `fix(deploy): route staging API requests before the SPA fallback`. Post-merge CI (`https://github.com/manishkr6/dormiostay/actions/runs/46813606645`) passed (`api`, `web`, `mobile`).
  - **PR #7** (`275b0102f74514e7ade6768c5c6d2d2ffad46401`, head `e2018389d26c756744fda6aeeaf605ab16880366`): `fix(mobile): use verified Render staging API for preview builds`. Replaced the non-resolving `https://staging-api.dormiostay.com/api/v1` placeholder with `https://dormiostay-api.onrender.com/api/v1` in `apps/mobile/eas.json`, `apps/mobile/src/__tests__/config.test.ts` (with direct `eas.json` validation), and `docs/deployment-and-environments.md`. Pre-merge checks passed: `lint:mobile` (0 warnings), `typecheck:mobile`, `test:mobile` (16 suites, 132 tests passed), `config:mobile`, Prettier, `git diff --check`, and PR #7 CI (`api`, `web`, `mobile`).
- **Live Render HTTP & Proxy Verification (2026-12-02):**
  - `dormiostay-web` (`srv-dc7en2rm8hqs738083mg`, `https://dormiostay-web.onrender.com`): `GET /` returned HTTP `200` (`text/html`) with `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.
  - `dormiostay-api` (`srv-dc7enprm8hqs73809tlg`, `https://dormiostay-api.onrender.com`): `GET /healthz` (`200`, `{"status":"ok"}`), `GET /readyz` (`200`, `{"status":"ready"}`), and `GET /api/v1/healthz` (`200`, `{"status":"ok"}`).
  - Proxied API via `dormiostay-web`: `GET /api/v1/healthz` (`200`, `{"status":"ok"}`), `GET /api/v1/readyz` (`200`, `{"status":"ready"}`), `GET /api/v1/does-not-exist` (`404`, `NOT_FOUND` JSON), and `POST /api/v1/auth/login` (`404`, `NOT_FOUND` JSON confirming `AUTH_ENDPOINTS_ENABLED=false`).
  - CORS preflight on `/api/v1/healthz`: `Origin: https://dormiostay-web.onrender.com` returned `200` with `access-control-allow-origin: https://dormiostay-web.onrender.com`; `Origin: https://evil.example.com` returned `400` (`Disallowed CORS origin`).
- **Neon Staging Isolation Verification (2026-12-02):**
  - `staging` (`br-weathered-dust-bim5fibs`, endpoint `ep-cold-smoke-bir1s74t`): `active` (`last_active: 2026-12-02T05:07:08Z`).
  - `production` (`br-holy-lake-bi0hc1lu`, endpoint `ep-broad-frost-bi5j1ht7`): `idle` (`last_active: 2026-11-22T11:34:58Z`, `compute_time_seconds: 0`, `written_data_bytes: 0`, untouched).
  - Snapshot `snap-wandering-flower-bi9ojapb` (`pre-gate3-migration-baseline`) preserved.
- **T-05 Acceptance Criteria Summary:**

| Criterion | Status | Notes |
|---|---|---|
| Staging deploys from `main` & web reaches API via proxy | `PASS` | Live `dormiostay-web` (`dep-dc7qj6jrjlhs73bprqr0`, `17594a74495a979a34ac973b13dd7f16fa11729f`) and `dormiostay-api` (`dep-dc7qai4ipgvc73ds6070`, `5c1add50ce1349df7bea673b1a065afb6fcd6fd0`) verified via HTTPS |
| Live cold-start startup probe, `WakingBanner` appearance, wake-up, and auto-dismissal | `PASS` | Verified in headless Chrome on `https://dormiostay-web.onrender.com` at `2026-12-02T05:42:57.580Z` after ~18 min natural idle (details in §7.11) |
| Runtime TLS & Neon staging connectivity (`verify-full`) | `PASS` | PR #5 `SSLContext` + live `/readyz` `200` |
| Auth endpoints disabled (`AUTH_ENDPOINTS_ENABLED=false`) & CORS/headers | `PASS` | Verified live `404` on `/api/v1/auth/login` and strict CORS/headers |
| Mobile profile isolation, zero secrets, preview -> Render staging API | `PASS` | PR #7 + `test:mobile` (132 tests) + `config:mobile` |
| App-link ownership & native signing prerequisites documented | `PASS` | Documented in `docs/deployment-and-environments.md`; native association deferred to T-10/T-14M |
| Native EAS preview build / physical iOS & Android execution | `DEFERRED` (`NOT RUN`) | Legitimately deferred under T-05; config & Jest checks `PASS` |

### 7.11 Live cold-start & WakingBanner verification, 2026-12-02

After allowing `dormiostay-api` to remain naturally idle for ~18 minutes (from `05:24:25Z` to `05:42:57Z`, exceeding Render's 15-minute free-tier sleep window without forced shutdowns or manual restarts), a real headless Chrome visit to `https://dormiostay-web.onrender.com` was recorded via Chrome DevTools Protocol:

1. **Navigation started:** `2026-12-02T05:42:57.580Z` (`t = 0 ms`).
2. **Startup probe initiated:** `GET https://dormiostay-web.onrender.com/api/v1/healthz` sent at `+1,500 ms`.
3. **`WakingBanner` appeared:** Top-level `#root > .waking-banner` (`"Waking things up… this can take up to a minute."`) appeared at `+5,547 ms` (`4,047 ms` after the startup probe started, matching the `4,000 ms` `wakeTimer` threshold in `apps/web/src/lib/api-client.ts`).
4. **Backend woke and responded:** `GET /api/v1/healthz` returned HTTP `200` at `+34,274 ms` (Render API deploy `dep-dc7qai4ipgvc73ds6070` recorded `updatedAt: 2026-12-02T05:43:01.001275Z`).
5. **`WakingBanner` auto-dismissed & UI loaded:** `#root > .waking-banner` automatically unmounted at `+34,309 ms` (`35 ms` after the `200` response), leaving `https://dormiostay-web.onrender.com/` loaded (`title: "Component library | DormioStay"`, `0` browser console/runtime errors).

- **Deployed vs. `main` identities (at time of §7.11):**
  - **Deployed `dormiostay-web`:** `17594a74495a979a34ac973b13dd7f16fa11729f` (`dep-dc7qj6jrjlhs73bprqr0`, `live`; auto-deploys on documentation PR merge).
  - **Deployed `dormiostay-api`:** `5c1add50ce1349df7bea673b1a065afb6fcd6fd0` (`dep-dc7qai4ipgvc73ds6070`, `live`).
  - **Pre-closure `main` SHA:** `17594a74495a979a34ac973b13dd7f16fa11729f` (latest `main` advances on this documentation closure PR merge).
