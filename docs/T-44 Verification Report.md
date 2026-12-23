# T-44 Verification Report — Legal, help and trust pages

**Ticket:** T-44 · Legal, help and trust pages

**Branch:** `feat/t44-legal-help-trust` from `main` (`31eee21770998d17bf89cb7e6080725bdd900307`)

**Status (2026-12-23):** Merged and closed through PR #68 (`cf5b18ea02963f51fc9767b088ee6f7748a6555b`). PR CI, post-merge CI and both Render deployments passed (section 8). Hosted use still needs `DB-11` and `LEGAL-01`, both before `AUTH-02`. Live and visual checks with screenshots are deferred until after project completion.

This branch also carries the T-33 post-merge documentation update (PR #67) and, as a separate Commit 2 (`4711a6b`), two test cleanups from the final T-33 review.

## 1. Approved decisions as implemented

| Decision | Implementation |
| --- | --- |
| **D1** Acceptance record | Migration `0016_policy_acceptances`: append-only table `policy_acceptances`, forced RLS, a trigger that refuses `UPDATE`, `DELETE` and `TRUNCATE`, and column `INSERT (user_id, document, version)` for `dormiostay_app` with no `RETURNING` |
| **D2** Signup contract | `terms_version` and `privacy_version` are required. Missing or malformed: `422`. Not current: `409 POLICY_VERSION_OUTDATED`. The database sets the time, in the same transaction as the account. Asking existing users again is out of scope |
| **D3** All clients | The rule has no exception for native. `apps/mobile/` is unchanged, so native signup returns `422` until T-44M |
| **D4** Older CI suites | T-06, T-08, T-10, T-11, T-12 and T-14P run on schemas older than `0016`. One shared fixture replaces only the acceptance write there. A test checks that no later suite uses it |
| **D5** Audit index | `ix_audit_logs_created_at_id` on `(created_at DESC, id DESC)`. The RLS rewrite and the full-list count are deferred |
| **D6** CI | The `api` job limit is 15 minutes. The 2,000 ms overview limit and all step limits are unchanged |
| **D7** T-33 test cleanups | Commit 2, section 6 |
| **D8** Signup form | Two separate, unticked boxes with links that open in a new tab, inline errors, and clear copy after a `409` |
| **D9** Tracking | `apps/web/src/` loads no analytics or advertising code, so there is no banner. `/privacy` lists the cookies and browser storage |
| **D10** Release gates | `DB-11` and `LEGAL-01`, both before `AUTH-02` |
| **D11** Mobile follow-ups | Stay in T-44M. The D9 list now includes `search-results` and `showcase` |

## 2. Acceptance evidence

| Criterion | Evidence |
| --- | --- |
| Signup requires accepting Terms and Privacy | `SignupConsent.test.tsx`: either box unticked sends nothing. `test_t44_03`: a request without both current versions writes nothing |
| The time of acceptance is stored | `test_t44_02`: Web and native signups each store two rows with the database time, read back from a separate connection. `test_t44_04`: if the acceptance write fails, no account remains |
| The verification page says what "Verified" means and that it cannot be purchased | `LegalPage.test.tsx` |
| Placeholder text is marked "pending legal review" | `LegalPage.test.tsx` checks the notice on all seven pages |
| Links in the footer and at signup | `LegalPage.test.tsx` checks the public, welcome and shared layout footers. `SignupConsent.test.tsx` checks both signup links |

## 3. Audit index benchmark (D5)

PostgreSQL 16, 50,000 audit rows, `dormiostay_app` with forced RLS, after `VACUUM ANALYZE`, on a development Mac.

| Measurement | Before | After |
| --- | --- | --- |
| `EXPLAIN ANALYZE`, 10 newest entries (overview) | 309.7 ms, sequential scan of 50,000 rows, 1,677 buffers | 0.17 ms, index scan of 10 rows, 7 buffers |
| `EXPLAIN ANALYZE`, first page of the audit list (50 rows) | 285.9 ms, 1,671 buffers | 0.44 ms, 8 buffers |
| `EXPLAIN ANALYZE`, `count(*)` for the unfiltered list | 107.6 ms | 111.1 ms (unchanged) |
| `GET /admin/overview`, median of 5 | 188.3 ms | 86.0 ms |
| `GET /admin/audit`, unfiltered, median of 5 | 920.9 ms | 464.8 ms |

The unfiltered list still counts every row, so its time grows with the table. `CREATE INDEX` took 11 ms here. It blocks writes to `audit_logs` while it runs, which matters if a hosted table is large (`DB-11`).

## 4. Test results

| Command | Result |
| --- | --- |
| `ruff check .`, `ruff format --check .`, `mypy` (`apps/api`) | Exit `0` each; 206 files |
| `pytest` (`apps/api`), in four parallel parts | Exit `0` each; 1,242 passed, 232 skipped (the database and Redis suites below) |
| Every PostgreSQL and Redis step of `ci.yml` in order through `0016`, on new PostgreSQL 16 and Redis 7 containers | 32 of 32 steps exit `0`. T-23 13/13, T-22 3/3, T-29 10/10, T-31 3/3, T-32 11/11, T-33 8/8, T-44 8/8 |
| The six suites with the stubbed write, in the same run | T-06 7/7, T-08 1/1, T-10 3/3, T-11 3/3, T-12 4/4, T-14P 1/1 |
| `DB-07` migration guard on PostgreSQL 16 | Exit `0`; total 112, mandatory 112 |
| `0016` upgrade, downgrade to `0015`, upgrade | Exit `0`; the catalog matched the reviewed inventory exactly each time (256, 248 and 256 objects) |
| Web lint, typecheck, `vitest run`, build | Exit `0` each; 951 passed |
| Mobile typecheck, `npm test` (no edits) | Exit `0` each; 1,288 passed, 45 suites |
| `npm run format:check`, `npm run env:check`, `git diff --check` (root) | Exit `0` each |

- The local runs used private ports, through a test plugin outside the repository that changes the allowed port in memory.
- The first full API run failed one test, `test_all_foundation_models_have_identity_and_timestamps`, because its table list did not include `policy_acceptances`. The list was updated and that half of the unit tests passed when run again. The first `format:check` failed on `migration_inventory.json`, which was then formatted.
- After the full replay, the T-33 fallback page size was corrected from 100 to 50, and T-33 (8/8) and T-44 (8/8) were run again on the same database. A separate run of `test_t33_04` with the page limit lowered to 60 used the size of 50.
- `DB-07` on PostgreSQL 17 and 18 is left to PR CI. `apps/api/uv.lock` was not created.

## 5. Points for the reviewer

1. **Listing-view cookie.** The API sets `dormiostay_property_view`, an anonymous cookie that counts one view per listing (T-27). It is not strictly essential. `/privacy` names it, and `LEGAL-01` must decide whether it needs consent.
2. **Verified standard.** The PRD leaves open whether the badge needs an in-person visit. The page describes only what the code enforces: an approved host, an approved listing and an Admin's decision. It says that the badge does not mean DormioStay has visited.
3. **After a `409`.** The versions are part of the loaded page, so trying again without a reload would fail again. The message therefore asks the person to reload.
4. **Admin read policy without a grant.** The table has a `SELECT` policy for Admin, like `audit_logs`, but no `SELECT` grant. Nobody can read the rows through the API until a later ticket adds one on purpose.
5. **Footer links.** "About DormioStay" and "Listing Verification" now open the new pages instead of `/welcome` and a homepage section. The homepage section is still linked as "The DormioStay Standard".
6. **All seven pages carry the draft notice**, although the ticket needs it only for the policies.

## 6. Commit 2 (T-33 test cleanups)

Only `apps/api/tests/integration/test_t33_admin_overview_postgres.py`:

- **S1.** The page size for finding a new listing grows from 2 to 20 to 50 (the API maximum) when the position is past page 500, the highest page the API accepts.
- **S2.** The plan check keeps every scan of each table, not only the last one. Its message says that it describes PostgreSQL 16 plans and what to check if they change.

## 7. Publication Manifest (`49` files across 2 commits)

Counts: **36 modified + 12 new = 48 files** in Commit 1 (`T-44` + `T-33` reconciliation), plus **1 modified file** in Commit 2 (`D7` `T-33` test cleanups), for **49 files total**. Untracked `Icon\r` is unrelated and explicitly excluded.

### Commit 1 (`48` files — `T-44` + `T-33` reconciliation)

**Modified (`36`):**

1. `.github/workflows/ci.yml`
2. `apps/api/app/db/grant_allowlist.py`
3. `apps/api/app/db/migration_inventory.json`
4. `apps/api/app/db/migration_inventory.py`
5. `apps/api/app/db/models/__init__.py`
6. `apps/api/app/schemas/auth.py`
7. `apps/api/app/services/auth_service.py`
8. `apps/api/scripts/check_t06_pg_junit.py`
9. `apps/api/tests/conftest.py`
10. `apps/api/tests/integration/test_t06_auth_postgres.py`
11. `apps/api/tests/integration/test_t08_rate_limit_postgres.py`
12. `apps/api/tests/integration/test_t10_email_verification_postgres.py`
13. `apps/api/tests/integration/test_t11_password_reset_postgres.py`
14. `apps/api/tests/integration/test_t14p_profile_postgres.py`
15. `apps/api/tests/security/test_postgres_rls_integration.py`
16. `apps/api/tests/unit/test_incremental_migration.py`
17. `apps/api/tests/unit/test_models.py`
18. `apps/api/tests/unit/test_t06_auth.py`
19. `apps/api/tests/unit/test_t07_csrf.py`
20. `apps/api/tests/unit/test_t08_rate_limit.py`
21. `apps/api/tests/unit/test_t10_email_verification.py`
22. `apps/api/tests/unit/test_t33_admin_overview.py`
23. `apps/web/src/app/router.tsx`
24. `apps/web/src/components/auth/AuthForms.test.tsx`
25. `apps/web/src/components/auth/SignupForm.tsx`
26. `apps/web/src/components/navigation/PublicFooter.tsx`
27. `apps/web/src/components/ui/checkbox.tsx`
28. `apps/web/src/layouts/LayoutFrame.tsx`
29. `apps/web/src/lib/auth-api.ts`
30. `apps/web/src/pages/public/Welcome.tsx`
31. `docs/Feature Ticket List.md`
32. `docs/Frontend Specification Document.md`
33. `docs/Operational Readiness Checklist.md`
34. `docs/Security and Access Document.md`
35. `docs/T-33 Verification Report.md`
36. `docs/Technical Architecture Document.md`

**New (`12`):**

1. `apps/api/alembic/versions/0016_policy_acceptances.py`
2. `apps/api/app/core/policies.py`
3. `apps/api/app/db/repositories/policy_repo.py`
4. `apps/api/tests/integration/test_t44_policy_acceptances_postgres.py`
5. `apps/api/tests/support.py`
6. `apps/api/tests/unit/test_t44_policy_acceptances.py`
7. `apps/legal-content.ts`
8. `apps/web/src/components/auth/SignupConsent.test.tsx`
9. `apps/web/src/components/navigation/LegalLinks.tsx`
10. `apps/web/src/pages/legal/LegalPage.test.tsx`
11. `apps/web/src/pages/legal/LegalPage.tsx`
12. `docs/T-44 Verification Report.md`

### Commit 2 (`1` file — `D7` `T-33` test cleanups)

1. `apps/api/tests/integration/test_t33_admin_overview_postgres.py`

## 8. Publication, merge and pending work

- **Pull request.** PR #68 was merged on `2026-12-23T03:28:30Z` by `manishkr6` as `cf5b18ea02963f51fc9767b088ee6f7748a6555b` (parents `31eee21770998d17bf89cb7e6080725bdd900307` and `4711a6bf3653c5ce52663c5bece23f3e410e1f0c`). Commit 1 is `2434946` and Commit 2 is `4711a6b`.
- **Review.** No GitHub review or approval is recorded on PR #68. Off GitHub, Astra returned `HOLD` for the documentation only (`B1`, `S1`, `S2`). Two later off-GitHub checks returned `CLEAR TO PUBLISH` (documentation re-review) and `CLEAR TO MERGE` (`4711a6b` with CI `51235914847`). This report does not claim who carried out those two checks, or that they ran in a separate session. The PR was merged on the owner's instruction.
- **Mobile follow-ups.** D9 also covers `t23m-owner-dashboard`, which first warned in the post-merge run. The T-44M branch carries D8 and D9.

| CI run | Revision | Result | `api` job | T-33 step | T-44 step | Overview median | Audit list median |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `51235914847` (PR, attempt 1) | `4711a6b` | 6/6 | 413 s | 8/8 in 25.22 s | 8/8 in 1.69 s | 173.5 ms | 1,097.1 ms |
| `51237929137` (post-merge, attempt 1) | `cf5b18e` | 6/6 | 377 s of 900 s | 8/8 in 15.22 s | 8/8 in 1.54 s | 119.0 ms | 250.0 ms |

- **Post-merge details.** `mypy` checked 206 files. The API baseline had 1,242 passed and 232 skipped. The filtered audit page at offset 10,000 had a median of 514.2 ms. `DB-07` passed 112/112 on PostgreSQL 16, 17 and 18. The `web` job took 104 s (951 tests, 59 files). The `mobile` job took 119 s (1,288 tests, 45 suites, 79.5 s in Jest) and printed 9 console errors: 6 in `t30m-visits`, 2 in `search-results` and 1 in `t23m-owner-dashboard` (`BottomTabView`).
- **Deployments.** `dormiostay-api` `dep-dcljvo67bikc73b46l50` (GitHub `8779622755`, `03:28:33Z` to `03:29:33Z`) and `dormiostay-web` `dep-dcljvo67bikc73b46l30` (GitHub `8779622728`, `03:28:32Z` to `03:29:32Z`) succeeded.
- **Staging smoke check.** Read-only `curl` requests from `03:30:05Z`: `/healthz`, `/readyz`, the Web home page and the Web-to-API proxy returned `200`. Auth and Admin routes returned `404` and are absent from the public OpenAPI document. All seven policy routes returned `200`, and the deployed JavaScript contains the policy text, the draft version and the new signup fields. How the pages look was not checked.

**Pending or deferred**

- `DB-09`, `DB-10`, `DB-11`, `LEGAL-01`, `EMAIL-01`–`05` and `AUTH-02`. No hosted database was touched.
- T-44M (native pages and signup consent), including the storage-key wording for `dormiostay:t21:step` and the T-33 follow-ups D8 and D9. See `docs/T-44M Verification Report.md`.
- T-31M push delivery (its D1).
- Live and visual checks with screenshots.
