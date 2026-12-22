# T-33 Verification Report — Admin dashboard overview and audit log viewer

**Ticket:** T-33 · Admin dashboard overview and audit log viewer

**Branch:** `feat/t33-admin-overview-audit` from `main` (`753edf2771e50b950f5f390d2119aef62e8ed7fa`)

**Status (2026-12-22):** Implemented and tested locally. The first independent review returned HOLD with one blocker (B1) and four other findings (S1–S4). All five were fixed (section 8), and the focused re-review returned `CLEAR TO PUBLISH` (section 10). PR CI, merge and deployment are pending. Live and visual browser checks with screenshots are deferred until after project completion.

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

The whole T-33 suite took 12.77 s. **CI timing:** pending the first PR run; the step prints the same `T33_BENCHMARK` lines and has a 3-minute limit.

**Limits of this test.** It measures elapsed time, and a shared CI runner can pause or slow the job at any moment. The median ignores up to two slow calls of five, so a single pause cannot fail the step, but a runner that is slow throughout still can. For the same reason, one or two calls over 2 s would not fail it: read the printed times as well as the result.

**Growth.** PostgreSQL evaluates the audit read policy for every row, so times rise with the table. An earlier run on 150,036 rows took at most 0.88 s for the overview and 2.06 s for the unfiltered audit list. The Operational Readiness Checklist records a follow-up: evaluate the policy once per query and index `created_at`, in a separately approved migration.

## 5. Local test results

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

- **Independent review (Step 5):** cleared for PR publication. **PR CI, merge and deployment:** pending.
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

## 9. Publication manifest (41 files)

`Icon\r` is untracked, does not belong to this change, and must not be staged.

**Modified (26)**

- `.github/workflows/ci.yml`
- `apps/api/app/api/v1/admin_reports.py`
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

Only status text in `docs/` changed after this review.
