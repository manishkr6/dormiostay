# T-33 Verification Report — Admin dashboard overview and audit log viewer

**Ticket:** T-33 · Admin dashboard overview and audit log viewer

**Branch:** `feat/t33-admin-overview-audit` from `main` (`753edf2771e50b950f5f390d2119aef62e8ed7fa`)

**Status (2026-12-22):** Merged and closed. The first independent review by Astra returned HOLD with one blocker (B1) and four other findings (S1–S4). All five were fixed (section 8), and Astra's focused re-review returned `CLEAR TO PUBLISH` (section 10). PR #67 was opened with Commit 1 (`37e1d3d6e6d06b50e782cf7bc5e61e8b8c3c7746`), and its CI passed on attempt 2. That run exposed a slow Admin listings query from T-22, fixed in Commit 2 (`8c80388ea79fb78fb9e28181ba7bfb0c313208b8`, section 11; also cleared by Astra off-GitHub). The PR was merged as `31eee21770998d17bf89cb7e6080725bdd900307` and deployed (section 12). Sections 1–11 are the record from before the merge. Live and visual browser checks with screenshots are deferred until after project completion.

This branch also carries the T-32M post-merge documentation reconciliation (PR #66).

## 1. Approved decisions as implemented

| Decision | Implementation |
| --- | --- |
| **D1** No migration unless the benchmark misses 2 s | Alembic head stays `0015_reports_moderation`, with no new grant. The median overview took 0.31 s with 50,056 audit rows (section 4), so no `0016` is proposed |
| **D2** Open reports | `pending`, `under_investigation` or `action_required`. `GET /admin/reports?status=open` uses the same list, so the count and the linked queue match. Single-status filters are unchanged and unknown values return `422` |
| **D3** Visits this week | `accepted`, `confirmed` or `completed`, scheduled Monday 00:00:00 to Sunday 23:59:59 in IST. A confirmed new time replaces the requested one. The card shows both dates and "(IST)" and has no link |
| **D4** Live listings | Reuses `public_visibility_clause()`. The card links to the Approved queue and says that the queue can be longer |
| **D5** Audit redaction | Denied by default; allowlist in section 3 |
| **D6** Actor filter | `actor_role`, or `actor_id` chosen from a row. No email search: an unknown parameter returns `422` |
| **D7** Admin shell | Dashboard, Hosts, Listings, Reports, Locations, Email status, Audit log. No developer preview links in the Admin layout. Other layouts are unchanged |
| **D8, D9** Mobile follow-ups | Not touched. Deferred to T-44M as separate commits and recorded in the Operational Readiness Checklist |

## 2. Acceptance evidence

| Criterion | Evidence |
| --- | --- |
| Queue counts link to the filtered queue | `test_t33_02` compares each count with the total of its queue. `AdminDashboardPage.test.tsx` checks the links. `admin-queue-filters.test.tsx` checks that all four pages read `?status=`, follow Back and Forward, and ignore unknown values, and that the three paged queues restart at page 1 each time |
| The audit log cannot be edited or deleted from the UI or the API | `test_t33_01`: write methods return `405`. `test_t33_07`: `UPDATE`, `DELETE` and `TRUNCATE` fail for the runtime role and for the table owner. `AdminAuditPage.test.tsx`: the only buttons are filters and paging |
| Dashboard loads in under 2 seconds with seeded data | `test_t33_08`, section 4. This measures the API, not a browser |
| Every number comes from a real query | `test_t33_02` to `test_t33_04`: exact differences after known rows are added. `test_t33_04` also compares live listings with what a guest can read |
| Access | `test_t33_01`: guest `401`; Tenant, Owner, Admin without MFA and native clients `403` |
| No Admin data after sign-out or an account switch | `admin-session-cache.test.tsx`, with the real auth provider: Dashboard, Audit log and Email status |
| Values shown as plain text | HTML in names, actions, IDs, reasons and fields is displayed, not rendered, in both page suites |

Four guards were broken one at a time in a scratch copy: nested redaction, unknown target types, the IST week, and the open-report filter. Each made a unit test fail.

## 3. Audit fields returned (D5)

Every entry has `id`, `created_at`, `actor` (`id`, `role`, `display_name`), `action`, `target_type`, `target_id`, `reason`, `before` and `after`. The stored IP address is never selected.

**Actor name.** A profile name is shown unchanged unless it is missing, has no letter, or looks like contact details or an IP address: `@`; seven or more digits in total; a `tel:`-style prefix; `://`, `www.` or a common domain ending; or an IPv4 or IPv6 address, alone or inside a longer name. In those cases the role is shown instead (`Tenant`, `Owner`, `Admin`, or `Account` for an unknown role). The check also covers full-width and Indic digits and ignores invisible characters.

| Target type | `before` / `after` fields |
| --- | --- |
| `amenity` | `id`, `name`, `icon`, `is_active` |
| `host_application` | `status`, `city_location_id`, `submitted_at` |
| `institution` | `id`, `name`, `aliases`, `location_id`, `latitude`, `longitude`, `is_active` |
| `location` | `id`, `name`, `type`, `parent_id`, `latitude`, `longitude`, `aliases`, `display_order`, `is_active` |
| `property` | `status`, `review_version`, `verification_status`, `verified_by` |
| `property_category` | `id`, `name`, `is_active` |
| `report` | `status`, `review_version`, `decision` |
| `room_configuration` | `property_id`, `available_beds`, `total_beds` |
| `user` | `status`, `sessions_revoked` (a number) |
| `verification_document` | `application_id`, `owner_id`, `doc_type`, `content_type`, `size_bytes`, `status` |

The same allowlist applies at every nesting level. Target types that are not listed return no fields.

## 4. Benchmark (D1)

Local, `postgres:16-alpine` in Docker on macOS. Seeding (`generate_series`, 50,000 rows) and measuring both ran as `dormiostay_app`, which the test confirms is neither superuser nor `BYPASSRLS`, with forced RLS on. A Tenant sees 0 of the rows. Each route was called five times over the in-process HTTP client, including session and MFA checks.

**What is asserted:** the median of the five overview calls must be under 2,000 ms. All five times are printed, and here the slowest was 315.2 ms. The two audit rows are reported only.

| 50,056 audit rows, seeded in 0.32 s | Five calls (ms) |
| --- | --- |
| `GET /admin/overview` (median enforced) | 134.2, 315.2, 314.7, 310.5, 311.3 |
| `GET /admin/audit` (reported only) | 943.1, 935.8, 939.2, 935.9, 942.3 |
| `GET /admin/audit?actor_role=admin&offset=10000` (reported only) | 450.9, 559.2, 558.5, 558.5, 577.1 |

The whole T-33 suite took 12.77 s. **CI timing:** section 11. The step prints the same `T33_BENCHMARK` lines and has a 3-minute limit.

**Limits of this test.** It measures elapsed time, and a shared CI runner can pause or slow the job at any moment. The median ignores up to two slow calls of five, so a single pause cannot fail the step, but a runner that is slow throughout still can. For the same reason, one or two calls over 2 s would not fail it: read the printed times as well as the result.

**Growth.** PostgreSQL evaluates the audit read policy for every row, so times rise with the table. An earlier run on 150,036 rows took at most 0.88 s for the overview and 2.06 s for the unfiltered audit list. The Operational Readiness Checklist records a follow-up: evaluate the policy once per query and index `created_at`, in a separately approved migration.

## 5. Local test results (Commit 1)

Results for Commit 2 are in section 11.

| Command | Result |
| --- | --- |
| `ruff check`, `ruff format --check`, `mypy` (`apps/api`) | Exit `0` each; `mypy` checked 200 files |
| `pytest` (`apps/api`) | Exit `0`; 1,199 passed, 224 skipped (almost all are integration suites that need PostgreSQL or Redis). Run as four separate parts at the same time, which together hold every test: 272, 484, 430 and 13 passed |
| PostgreSQL gates, new container, every migration and grant step from `ci.yml` in order through `0015` | After the review fixes: T-32 11/11 and T-33 8/8. Before them: T-22 3/3 and T-31 3/3, which the fixes do not touch. Each JUnit check passed |
| `npm run lint`, `npm run typecheck`, `npm run build` (`apps/web`) | Exit `0` each |
| `npm test` (`apps/web`) | Exit `0`; 932 passed in 57 files; no `act()` warnings |
| `npm run format:check`, `npm run env:check`, `git diff --check` (root) | Exit `0` each. `format:check` skips `docs/` by configuration |

- `apps/api/uv.lock` does not exist.
- The replay used port 55433 instead of 5432, because another PostgreSQL server on this machine uses 5432. The suites' allowed port was changed in memory only.
- Other PostgreSQL suites, the Redis suites and `DB-07` were not run locally. No migration, inventory or grant file changed. PR CI runs all of them.
- The disposable container was removed. The existing `dormiostay-postgres-1` and `dormiostay-redis-1` containers were not started or changed.

## 6. Points for the reviewer

1. **Moderation notes.** `review_notes`, `rejection_reason` and `suspension_reason` in the snapshots are not returned, because they are free text. `reason` carries the text of the decision.
2. **`reason` is returned as written.** An Admin could have typed personal data into it. Only Admins can read it.
3. **`actor_role=system`** was added for entries without an actor, such as catalog seeds.
4. **Paging stops at offset 10,000.** The page then asks for a date range. `AdminAuditPage.test.tsx` opens all 401 pages to reach it.
5. **Email status page.** It now uses the same query cache as the other Admin pages, so that a filter change through Back or Forward cannot show the previous list.
6. **Action filter.** The list of actions is fixed in `AuditAction` and copied to the Web client. Tests compare it with the code that writes audit entries and with the Web copy.

## 7. Pending / deferred

- **Commit 1:** cleared by Astra in independent review (Step 5); PR CI passed on attempt 2.
- **Commit 2:** cleared by Astra in independent review; PR CI `51093577760` passed on attempt 1.
- **Merge and deployment:** done (section 12).
- **Live and visual browser checks and screenshots:** deferred until after project completion. None were run.
- **`DB-09` and `DB-10`** (both required before `AUTH-02`), **`EMAIL-01`–`05`** and **`AUTH-02`:** pending. No hosted database was touched.
- **T-31M push delivery (its D1)** and the **Mobile follow-ups (D8, D9):** deferred.

## 8. Independent review fixes (HOLD, 2026-12-22)

| Finding | Fix | Test |
| --- | --- | --- |
| **B1** Only names with `@` were replaced, so a phone number or IP address typed as a name was shown | The actor-name rule in section 3 | Unit: 30 unsafe values for four roles and 17 human names, on both routes. `test_t33_06`: email, phone, embedded phone, IPv4, embedded IPv6, blank and three human names, on both routes |
| **S1** Email status was missing from the session cache tests | Tests only: it is opened and cached with the other two pages | Sign-out empties the cache. After an account switch on Audit log or on Email status, only the new Admin's data is shown and cached |
| **S2** Back and then Forward restored the old page number | `use-status-filter.ts` drops the page as soon as the status in the URL changes | Hosts, Listings and Reports: page 2, Back, Forward. Each step sends one request, for page 1 |
| **S3** Random week, and a live clock around Sunday midnight in IST | The T-33 PostgreSQL suite uses the fixed week of 1 January 2001 and a fixed service clock. The service reads the time through `_now()`. The benchmark asserts the median (section 4) | `test_t33_03` reads three weeks through the route, each at its first and its last second (Sunday 18:29:59 and 18:30:00 UTC) |
| **S4** The offset limit was untested, and there was no manifest | A boundary test, and section 9 | At offset 10,000 of 10,051 entries, the date-range prompt is shown and Next is disabled |

- **Guard checks.** The phone, IPv4, IPv6, URL and character-normalisation rules, and the S2 reset, were removed one at a time. Each removal made tests fail.
- **Limits of B1.** The rule is a pattern check. It does not catch contact details written in words, such as "pema at example dot test". A name with a domain-like part, such as `Pema.in`, is replaced by the role even if it is real.
- **Unchanged.** The eight PostgreSQL test names, the CI workflow and the JUnit checker did not change in this round.

## 9. Publication manifest (42 files)

Commit 1 (`37e1d3d6e6d06b50e782cf7bc5e61e8b8c3c7746`) holds 41 files. Commit 2 adds `apps/api/app/db/repositories/property_repo.py`, and changes `apps/api/tests/integration/test_t33_admin_overview_postgres.py` and this report again. "Modified" and "New" are relative to `main`.

`Icon\r` is untracked, does not belong to this change, and must not be staged.

**Modified (27)**

- `.github/workflows/ci.yml`
- `apps/api/app/api/v1/admin_reports.py`
- `apps/api/app/db/repositories/property_repo.py` (Commit 2)
- `apps/api/app/db/repositories/report_repo.py`
- `apps/api/app/main.py`
- `apps/api/app/schemas/report.py`
- `apps/api/app/services/report_service.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/web/src/app/App.test.tsx`
- `apps/web/src/app/router.tsx`
- `apps/web/src/layouts/LayoutFrame.tsx`
- `apps/web/src/lib/auth-integration.test.tsx`
- `apps/web/src/lib/notifications-api.ts`
- `apps/web/src/lib/reports-api.ts`
- `apps/web/src/pages/admin/AdminEmailStatusPage.test.tsx`
- `apps/web/src/pages/admin/AdminEmailStatusPage.tsx`
- `apps/web/src/pages/admin/AdminHostsPage.test.tsx`
- `apps/web/src/pages/admin/AdminHostsPage.tsx`
- `apps/web/src/pages/admin/AdminPropertiesPage.tsx`
- `apps/web/src/pages/admin/AdminReportsPage.test.tsx`
- `apps/web/src/pages/admin/AdminReportsPage.tsx`
- `docs/Feature Ticket List.md`
- `docs/Frontend Specification Document.md`
- `docs/Operational Readiness Checklist.md`
- `docs/Security and Access Document.md`
- `docs/T-32M Verification Report.md`
- `docs/Technical Architecture Document.md`

**New (15)**

- `apps/api/app/api/v1/admin_overview.py`
- `apps/api/app/db/repositories/admin_overview_repo.py`
- `apps/api/app/schemas/admin_overview.py`
- `apps/api/app/services/admin_overview_service.py`
- `apps/api/tests/integration/test_t33_admin_overview_postgres.py`
- `apps/api/tests/unit/test_t33_admin_overview.py`
- `apps/web/src/hooks/use-status-filter.ts`
- `apps/web/src/lib/admin-overview-api.ts`
- `apps/web/src/pages/admin/AdminAuditPage.test.tsx`
- `apps/web/src/pages/admin/AdminAuditPage.tsx`
- `apps/web/src/pages/admin/AdminDashboardPage.test.tsx`
- `apps/web/src/pages/admin/AdminDashboardPage.tsx`
- `apps/web/src/pages/admin/admin-queue-filters.test.tsx`
- `apps/web/src/pages/admin/admin-session-cache.test.tsx`
- `docs/T-33 Verification Report.md`

## 10. Final review (`CLEAR TO PUBLISH`, 2026-12-22)

The focused re-review found no blockers and no further fixes to make. The reviewer reported:

- **Actor names (B1).** 264 independent in-memory assertions passed across the four roles.
- **S1–S4.** Verified: Email status is cleared from the cache, Back and Forward restart at page 1, the week fixtures and the IST rollover are deterministic, and the 401-page test reaches offset 10,000.
- **Gate and manifest.** All 8 JUnit identities and all 41 files match.
- **Benchmark recorded.** Median 311.3 ms and maximum 315.2 ms over five overview calls with 50,056 rows.

Only status text in `docs/` changed between this review and Commit 1.

## 11. PR #67 CI and the listings query fix (Commit 2)

### CI run `51085691668` on Commit 1

| Job | Attempt 1 | Attempt 2 (only `mobile` was rerun) |
| --- | --- | --- |
| `mobile` | **Failed**: 1,287 of 1,288 passed; Jest 122.7 s; 11 console errors | Passed: 1,288 of 1,288 in 45 suites; Jest 111.4 s; 8 console errors (6 `t30m-visits`, 1 `host-application`, 1 `t23m-owner-dashboard`) |
| `api` | Passed: baseline 1,199 passed, 224 skipped; T-33 8/8 | Not rerun |
| `web`, `DB-07` PG 16, 17 and 18 | Passed: 932, and 112 each | Not rerun |

- **`mobile` failure:** `t21m-owner-wizard.test.tsx:272` waited for "North Campus PG" while the screen was still loading. It passed on the same commit in attempt 2, and this PR changes nothing in `apps/mobile/`. A timing flake is likely but not proven.
- **`api` benchmark** (50,175 rows, seeded in 0.68 s):

| Request | Five calls (ms) |
| --- | --- |
| `GET /admin/overview` | 339.1, 944.3, 876.2, 866.2, 929.3 (median 876.2) |
| `GET /admin/audit` | 1767.9, 1252.5, 1180.0, 1186.2, 1240.2 |
| `GET /admin/audit?actor_role=admin&offset=10000` | 1107.2, 1269.8, 1271.5, 1428.4, 1454.8 |

- **Stall:** the T-33 suite took 161.1 s of the step's 180 s limit. `test_t33_04` took 134.5 s of that.

### Cause

- **Query.** `list_admin_properties` (T-22, `b04e10e`), behind `GET /admin/properties`, joined two grouped counts, of rooms and of photos. Under RLS PostgreSQL expected 1 matching listing and found 1,776, so it grouped every room and photo again for each one. This took about 2.99 million buffers and 8.3 s for a page of 20.
- **Why it was not seen locally.** It needs the listings that earlier CI suites leave behind (1,979, of which 1,776 approved). Earlier local runs skipped most of those suites.
- **Not the overview.** `GET /admin/overview` took under 0.1 s in the same test. The Live listings card links to the slow page.
- **Ruled out.** Full `ANALYZE` did not help (8.9 s). No waiting lock or leftover session was found.
- **Not explained.** The second of the test's five calls took about 32 s (32.2 s and 32.6 s in two runs), with the same plan shape as the first.

### Fix

The query now selects the page of listing IDs first, and then counts active rooms and photos for those listings only. Filters, order, `total`, zero counts and the response are unchanged. There is no migration, grant or index change. Nothing filters or sorts by the counts, and an owner has at most one host application, so the joins cannot repeat a listing.

### Before and after

Local, after every earlier PostgreSQL step of `ci.yml`, as `dormiostay_app` under forced RLS:

| | Before | After |
| --- | --- | --- |
| `EXPLAIN (ANALYZE, BUFFERS)`, Approved page 1 | 8,353 ms; 2,967,667 buffers | 15.9 ms; 329 buffers |
| `EXPLAIN (ANALYZE, BUFFERS)`, Approved page 3 | 8,326 ms; 2,967,664 buffers | 13.4 ms; 327 buffers |
| Times each count ran | 1,776 | 20 (page 1 and page 3) |
| `test_t33_04` | 65.1 s | 1.74 s and 1.67 s, including the new checks |
| Whole T-33 suite | 78.2 s | 16.3 s (run 1) and 14.5 s (run 2) |

- **Logging caveat:** the two "before" suite times (65.1 s and 78.2 s) come from a container with slow-query logging on. The "after" runs had it off. Logging does not explain the difference: CI, without it, still took 134.5 s for `test_t33_04`.
- **Indexes used:** `ix_room_configurations_search` (it starts with `property_id`) and `ix_property_images_property_id`.
- **Same result:** old and new rows were identical, including every column and their order, for Approved pages 1 and 3, Pending review page 1 and All page 1.
- **The 32 s call did not recur** in two runs. The slowest of the 40 timed queue requests took 29.9 ms.

### Regression test

`test_t33_04` keeps its name and now also checks:

- Room and photo counts from 0 to 4, with inactive rows that must not be counted; `total`; and order and pages, compared with an independent query.
- In the plan of the statement the route really sent, each count runs once for each listing on the page, also with an offset. This does not depend on timing. The old query fails it even on a nearly empty database (6 instead of 2).
- The median of five requests is under 2 s. The step prints all times and a plan summary as `T33_QUEUE`.

### Results for Commit 2

| Command | Result |
| --- | --- |
| `ruff check`, `ruff format --check`, `mypy` (`apps/api`) | Exit `0` each; 200 files |
| `pytest` (`apps/api`), in four parallel parts | Exit `0` each; 1,199 passed, 224 skipped |
| **Run 1:** every PostgreSQL step of `ci.yml` in order through `0015`, new PostgreSQL 16 and Redis containers | Exit `0`; all gates passed, including T-22 3/3, T-23 13/13, T-32 11/11 and T-33 8/8 (16.3 s) |
| **Run 2:** T-33 on a copy of the same populated database, final version of the test | Exit `0`; 8/8 in 14.5 s |
| T-33 on a clean `0015` database, final version of the test | Exit `0`; 8/8 in 12.7 s |
| `npm run format:check`, `npm run env:check`, `git diff --check` (root) | Exit `0` each |

Between run 1 and run 2 only the test was tidied: one shared statement listener, and index names in the printed summary. No assertion was removed, and `property_repo.py` did not change.

Web and Mobile suites were not rerun, because Commit 2 changes neither. The Redis-only steps and `DB-07` are left to PR CI.

## 12. Merge and deployment (recorded with T-44)

- **Merge.** PR #67 was merged at `2026-12-22T15:30:18Z` as `31eee21770998d17bf89cb7e6080725bdd900307`, with parents `753edf2771e50b950f5f390d2119aef62e8ed7fa` and `8c80388ea79fb78fb9e28181ba7bfb0c313208b8`.
- **Review.** Astra (independent reviewer) returned `CLEAR TO PUBLISH` off-GitHub for both Commit 1 (`37e1d3d`) and Commit 2 (`8c80388`), so no GitHub review/approval is recorded on PR #67. The last check of CI run `51093577760` was a self-review, not a separate independent reviewer sign-off.

| CI run | Revision | Result | T-33 step | Median overview |
| --- | --- | --- | --- | --- |
| `51085691668` (PR, attempt 2) | `37e1d3d` | 6/6 | 161.1 s | 876.2 ms |
| `51093577760` (PR, attempt 1) | `8c80388` | 6/6 | 23.71 s | 608.6 ms |
| `51096447739` (post-merge) | `31eee21` | 6/6 | 51.14 s | 1,567.7 ms |

- **Slow post-merge run.** The five overview calls took 642.6, 1,574.2, 1,567.7, 1,568.0 and 701.5 ms, and the unfiltered audit list about 3.0 s. The `api` job used 534 of its 600 seconds. T-44 adds an index for the newest audit entries and raises the job limit to 15 minutes.
- **Mobile job.** It passed and printed 8 console errors: 7 in `t30m-visits` and 1 in `search-results`. They are part of the T-44M follow-up D9.
- **Deployments.** `dormiostay-api` `dep-dcl9f349v7es73a8oe30` (GitHub `8762880139`) and `dormiostay-web` `dep-dcl9f3c9v7es73a8oe9g` (GitHub `8762880108`) succeeded. The owner reported that the staging smoke check passed: Web home, API health and readiness, and the Web-to-API proxy. Auth and Admin routes still return `404` and are absent from the public OpenAPI document.
- **Test cleanups from the final review.** The page size in `test_t33_04` (`_check_approved_queue`) now adapts to the number of listings, and the plan check looks at every scan of each table. Both are test-only and were merged as the second commit (`4711a6b`) of the T-44 PR #68.

## 13. Admin console redesign (`feat/admin-ui-redesign`, 2026-12-28)

Local evidence only. Independent review, PR, CI, merge and deployment are pending.

- **Scope.** `/admin/mfa` (both steps), the shared Admin console shell, `/admin` and `/admin/audit`. The other Admin pages get the new shell and spacing only.
- **API.** New read-only `GET /admin/audit/summary`, a `window` filter (`24h`, `7d`, `30d`) on `GET /admin/audit`, and `environment` on `GET /admin/overview`. No migration, grant, environment variable or dependency was added. The redaction rules did not change.
- **Dashboard data.** The dashboard reads only existing endpoints: the overview, the email status, the audit summary for 7 days and the 8 latest audit entries. It has no chart of listings or visits and no visit queue link, because the API has neither.
- **Browser defect found and fixed.** After switching to Recovery code, a valid code was refused at the first try, because two fields shared one form name. A regression test covers it.

| Check | Local result |
| --- | --- |
| T-33 on PostgreSQL 18 | 8 of 8 passed; CI gate script passed |
| T-45 on PostgreSQL 18 | 10 of 10 passed; CI gate script passed; protected routes are now 70 |
| T-45 route matrix | Passed; the summary route is classified as Admin |
| Web unit tests | 1,237 passed |
| Playwright W1–W5 | 14 of 14 passed |
| Screens at 1440×900, 1366×768 and 390×844 | No sideways scrolling on any Admin page |

Local PostgreSQL is 18, while CI uses its own version. The browser had no internet access, so the screens were checked with fallback fonts.

## 14. Factual labels in the audit log (`fix/admin-audit-factual-labels`, 2026-12-29)

Local evidence only. Independent review, PR, CI, merge and deployment are pending.

- **Scope.** Web only. Stored action keys, the API, the database and the counts did not change, so older entries get the new wording too. No new readiness prerequisite.
- **Titles.** A confirmed upload reads "Verification document uploaded", an issued link "Temporary document link issued to admin", `admin_mfa_verified` "Admin signed in with MFA" (its only call site completes a sign-in), and `property.restore` "Property suspension lifted, changes requested", because the listing is not live again.
- **Badges.** Approval is left for approved host applications, approved listings and the awarded Verified badge. Reactivated owners and tenants are "Reinstated", a restored listing is "Pending", and uploads and reactivated catalogue entries are "Update". The server still counts all of these as `moderation`; `security` and `system` are unchanged.
- **Rooms.** "Confirm still accurate" reads "Room availability confirmed" with "No change: N beds available". Inspect says that the total beds are "not part of this update": the trigger of `0012_owner_availability` allows only the property and the available beds in the later snapshot.
- **Details.** A row names the sanction of a resolved report. Inspect shows seconds in IST and UTC. The header search says when it shows only 6 of the matching actions.
- **CSV.** The message gives the number of saved rows, and names the limit only at 1,000 rows. The category has the name of the badge. An event that is written during an export can still be missing from the file.
- **Reports page.** Both reasons are checked for a full 12-digit Aadhaar number before the confirmation, as on the Hosts and Listings pages. This closes the follow-up in the T-22 report.
- **Local results.** All 1,430 Web tests in 82 files, typecheck, lint, formatting and the production build passed. Against the old code, 15 of the new or changed tests fail. Playwright, and the pages in a real browser, were not checked locally.
