# T-39 verified-visit reviews

Reviewed on 2026-12-30 against `55f401a` on `feat/visit-gated-reviews`. Local changes only. The Web suite remains red on a reproduced baseline failure. The delta re-review identified N1–N4. Independent verification of those corrections, hosted CI, staging, publication and activation remain pending. This branch delivers the shared backend, Web reviews and native report-list compatibility for `target_type = 'review'`. The full native T-39 Reviews UI is on `feat/t39m-native-reviews`; see "Native Mobile Reviews UI (T-39M)" below.

## Product and API decisions

Reviews publish immediately and can be reported. Each tenant-confirmed completed visit allows one live review, including one hidden by moderation. A soft delete leaves the old row, reply and timestamps intact. A later POST creates a new row. Hidden reviews cannot be deleted, edited or replaced for that visit.

The public reviews GET returns a summary, a page of published items and viewer state. Only the authenticated tenant receives their own `eligible_visits` and `my_reviews`, including private visit IDs and any user-facing reason for hiding. The create payload requires `visit_request_id`. Public items omit visit and tenant IDs, email, phone fields, internal notes and moderation reasons. Owner reply publication and replacement require an active, verified owner with an approved application and ownership of the listing. Editing requires verified tenant email. An author may still remove their own published review after losing verification.

## Finding register

Line references use the final working files. API paths start at `apps/api/`, Web paths at `apps/web/src/` and Mobile paths at `apps/mobile/src/`.

| ID | Source and evidence | Change |
| --- | --- | --- |
| B1 | API `alembic/versions/0018_property_reviews.py:57-62`, `app/db/repositories/review_repo.py:110-145`, `app/services/review_service.py:150-159,224-234`. Web `components/property/detail/ReviewsSection.tsx:275-279,596-598` | Require completed status with a recorded tenant confirmation. Pending and accepted inserts were denied. |
| B2 | API `alembic/versions/0018_property_reviews.py:188-194`, `app/db/models/__init__.py:610-615`, `app/schemas/review.py:109-140`. Web `components/property/detail/ReviewsSection.tsx:235-240,283-315` | Partial unique visit index, private lists of eligible visits and own reviews, explicit visit selector. Two completed visits yielded two reviews. |
| B3 | API `tests/integration/test_property_reviews_postgres.py:35-84` | Both URLs are allowlisted before connecting. Effective database, current and session users, runtime role, inventory and exact grants precede fixture writes and fixture cleanup. Only engine disposal runs on guard failure. Verified in code before execution. |
| B4 | API `app/db/repositories/property_repo.py:272-297,354`, `tests/integration/test_t27_property_details_postgres.py:64,1752-1757` | Historical T-27 substitutes the isolated aggregate. The 0018 test uses real SQL for zero, one and two reviews. |
| B5 | API `app/services/admin_overview_service.py:61`, `tests/unit/test_t33_admin_overview.py:826-837` | Only status survives review snapshot redaction. Both transitions tested. |
| B6 | API `tests/unit/test_visit_gated_reviews.py:44-80`, `tests/integration/test_property_reviews_postgres.py:35-84,385-413` | Typed helpers, direct repository imports and typed SQL results. Ruff passed on all 29 changed or new Python files. |
| H1 | API `app/services/review_service.py:36-48`, `tests/unit/test_visit_gated_reviews.py:445-456` | Check contact safety before formatting initials or display names. Unsafe names fall back to Student and S. |
| H2 | API `app/services/review_service.py:235-273`, `alembic/versions/0018_property_reviews.py:235-239` | Fresh inserts preserve the deleted row and prevent reply resurrection. |
| H3 | API `app/services/review_service.py:254-262`, `tests/integration/test_property_reviews_postgres.py:385-440` | The live index serializes concurrent inserts. A bounded test observed the competing connection blocked, one success and one 23505 conflict. The API maps the named conflict to 409. |
| H4 | API `app/api/v1/reviews.py:170-180`, `app/services/review_service.py:292-294,356-359`, `alembic/versions/0018_property_reviews.py:240-265` | Verified edits and approved, active, verified replies. Deletion remains separate. |
| H5 | Mobile `lib/reports-api.ts:8,53,77-87`, `__tests__/t32m-reports.test.tsx:211-220`. Web `components/reports/report-metrics.ts:44,230-244`, `components/reports/ReportsInsights.tsx:107,440-451`, `components/reports/report-metrics.test.ts:1-19` | Review reports parse on Mobile and have a distinct Web category and count. |
| H6 | `.github/workflows/ci.yml:501-510`. API `scripts/check_t06_pg_junit.py:429,445,1161-1188,1314`, `tests/unit/test_visit_gated_reviews.py:495-530`, `tests/integration/test_property_reviews_postgres.py:72-78,202-213,258-266,362` | Require the exact test identity and grants. Reject missing configuration, duplicate or missing tests, skips, errors and failures. Check SQLSTATE 42501 and 23505. |
| H7 | API `app/api/v1/reviews.py:103-108`, `app/services/review_service.py:132-184`, `tests/integration/test_property_reviews_postgres.py:467-496` | Repeatable-read snapshots, one aggregate count and separate private results. A concurrent commit became visible only to the next snapshot. |
| M1 | API `app/services/review_service.py:415-419`. Web `pages/admin/report-styles.ts:201-203` | Deleted reviews return 409 and have neither moderation action. |
| M2 | Web `components/property/detail/ReviewsSection.tsx:339-364`. API `app/services/review_service.py:295-302,333-341` | Hidden reviews are read-only with a notice. Both write paths reject them. |
| M3 | API `app/schemas/review.py:28-47`, `tests/unit/test_visit_gated_reviews.py:82-119`. Web `lib/reviews-api.ts:81-102`, `components/property/detail/ReviewsSection.test.tsx:357-368` | Matching normalization, Unicode digits, invisible format characters, separators and ordinary-number exceptions. |
| M4 | Web `components/property/detail/ReviewsSection.tsx:210-233,561-577`, `components/property/detail/ReviewsSection.test.tsx:201-217` | Append pages by offset and retry page failures. Tested continuation at offset 50. |
| M5 | API `alembic/versions/0018_property_reviews.py:414-446` | Lock history tables and refuse downgrade with a fixed diagnostic when review reports or moderation records exist. Tested both paths on disposable PostgreSQL. |
| M6 | Web `pages/admin/AdminReportsPage.tsx:247-256` | Invalidate listing detail and review query prefixes after hide or restore. |
| M7 | API `app/schemas/review.py:114-116`, `app/services/review_service.py:164-169,429`, `tests/integration/test_property_reviews_postgres.py:321-352`. Web `components/property/detail/ReviewsSection.tsx:347-351` | Only the author's private review includes the reason. Restore clears it. Internal notes stay in moderation history. |
| M8 | Web `lib/audit-format.ts:80-81,291`, `lib/audit-format.test.ts:36,66,158` | Hide is a restriction, restore is reinstatement, and compact decision summaries identify the sanction. |
| M9 | API `app/db/repositories/review_repo.py:188-198`, `app/services/review_service.py:358-366,388-396` | Lock the review row before changing a reply. RLS excludes newly hidden or deleted rows on the locked read. |
| L1 | Web `pages/tenant/TenantVisits.test.tsx:113` | Restored HEAD exactly. The original assertion fails against HEAD's `components/visits/RequestVisitDialog.tsx:153` in an independent baseline run. |
| L2 | Web `lib/audit-format.test.ts:115-118` | Explicit title assertions and the original strict pattern for all other actions. |
| L3 | Web `components/property/detail/ReviewModal.tsx:75-92`, `components/property/detail/ReviewsSection.test.tsx:219-252` | One tab stop per group with wrapping arrow keys, selection and focus. |
| L4 | Web `components/property/detail/ReviewModal.tsx:199,351,359,397`, `components/property/detail/ReviewsSection.test.tsx:254-275` | Mutations exclude one another. Confirmation disables saving. |
| L5 | Web `components/property/detail/ReviewsSection.tsx:342,499,529`, `pages/admin/ReportReview.tsx:51` | Long words wrap in public and moderation views. |
| L6 | `.github/workflows/ci.yml:511,528,539,551,563,572` | All six post-upgrade labels reference 0018. |

## N1–N4 corrections and targeted verification

| Finding | Source and result |
| --- | --- |
| N1 | API `tests/integration/test_t18_properties_postgres.py:30,154-155` and `tests/integration/test_t28_saved_properties_postgres.py:22,44,62,582-586` substitute only `property_repo.get_detail_rating` with `(None, 0)` inside the affected tests. Real visibility checks remain in place. No production fallback or shared fixture changed. |
| N2 | API `app/schemas/review.py:13,182-197` uses the existing full Aadhaar rejection for both moderation fields. `tests/unit/test_visit_gated_reviews.py:122-133` checks all four action and field combinations. |
| N3 | API `app/schemas/review.py:28-47` and Web `lib/reviews-api.ts:81-102` normalize NFKC, decimal digits and dashes, remove Cf/Mn/Me and retain whitespace and separator detection. API `tests/unit/test_visit_gated_reviews.py:82-119` and Web `lib/reviews-api.test.ts:1-29` cover Unicode separators, marks, Devanagari digits and ordinary-number exemptions. |
| N4 | Web `pages/admin/AdminReportsPage.tsx:524-540` explains the reporter’s in-app outcome and private author reason on hide, reason removal on restore and no author email for either action. Other sanctions retain their email warning. `pages/admin/AdminReportsPage.test.tsx:189-224` checks both dialogs. |

### Historical CI scan

Checked the workflow and integration callers of the public detail route, property service and repository loaders. At 0009 the suites are T-18 (direct service call, now isolated), T-20 (images, no detail call), T-24 (search, no detail call) and T-27 (existing local substitution). T-18 and T-20 also run at 0008. At 0010 T-28 checks public detail parity and now isolates the aggregate. No other PostgreSQL suite runs at 0011–0017 before the 0018 upgrade. See `.github/workflows/ci.yml:240-369,376-486`. The real aggregate remains active at 0018.

### New local results

- Ruff format check and lint passed on 31 changed or new Python files. Strict mypy passed on 113 app files.
- API unit suites `test_visit_gated_reviews.py`, `test_t32_reports.py` and `test_t33_admin_overview.py` passed 181/181 with one Starlette deprecation warning. The isolated source copy excluded local environment files, the lockfile and the untracked seed script. No duplicate test definitions within these modules.
- Fresh disposable PostgreSQL 16 on loopback port 55439 passed T-18 at 0008 and 0009 (1/1 at each) and T-28 at 0010 (9/9). All three mandatory JUnit validations passed. Ports 5432 and 5433 were occupied, so T-28 also allows the existing T-27 review-test database and port pair. Database and runtime role checks preceded fixture writes. Only the new container was stopped and removed.
- Web typecheck and lint passed. Vitest passed 57/57 across `reviews-api`, `ReviewsSection`, `AdminReportsPage` and `PropertyDetailPage`. The test DOM reported unimplemented canvas and scroll methods.
- No shared fixture changed. T-27 and the 0018 review lifecycle were not rerun. Their earlier results appear below. The full Web suite was not rerun. The separate baseline failure at `TenantVisits.test.tsx:113` on HEAD `55f401a` remains unchanged.
- `git diff --check HEAD` passed. Staging remains empty.

## Prior local verification before N1–N4

- API Ruff format check and lint passed on 29 files. Strict mypy passed for the app, review tests, migration and JUnit checker.
- All 451 cases passed across the seven requested unit modules with 18 warnings, including an unawaited mock warning during incremental-migration testing. An isolated source copy excluded local environment files, the lockfile and the untracked seed script. T-33 scanned only the intended scripts. No duplicate top-level test definitions were detected.
- Fresh PostgreSQL 16 and Redis containers on loopback passed T-27 at 0009 (6/6) and the review lifecycle at 0018 (1/1). Both JUnit checks passed. The first race attempt timed out observing a statistics snapshot. The corrected test interrogates the waiting backend PID directly. Disposable containers were stopped after verification.
- Web typecheck and lint passed. The full suite passed 1,480 of 1,481 tests across 88 files. The sole failure is L1. A separate exported HEAD copy reproduced it with 65 passing and one failing tenant visit test. Mobile T-32M reports passed 75/75.
- Headless Chromium used the actual property detail and Admin Reports pages with synthetic API responses, two eligible visits and 500-character unbroken text. At 1280, 768 and 375 CSS pixels, document and checked container horizontal overflow were 0px in empty and populated states, the modal, and both admin action states. Six section links rendered and Escape dismissed the modal. This was a local browser check, not a hosted end-to-end test.

## Native Mobile Reviews UI (T-39M)

**Status, 2026-12-31: implementation complete and verified locally.** On `feat/t39m-native-reviews`, from `main` `d7a2038`. No backend, Web, migration, grant, configuration, secret or dependency change. No known defect is open. PR CI, independent review, merge and the manual checks below are pending. Mobile paths below start at `apps/mobile/`.

| Behaviour | Source | Evidence so far |
| --- | --- | --- |
| Listing section after Location: summary, five reviews, "Show more", own review, guest and ended-session states | `src/components/reviews/ReviewsSection.tsx`, `src/hooks/use-property-reviews.ts` | Automated tests, API smoke check, iOS, Android emulator |
| Write, edit, delete; phone-number and 500-character checks; no repeat of an uncertain write before a re-read | `src/components/reviews/ReviewSheet.tsx`, `src/lib/reviews-api.ts` | Automated tests, API smoke check, iOS, Android including a physical phone |
| Owner reply | `src/components/reviews/OwnerReplySheet.tsx` | Automated tests, API smoke check, iOS, Android emulator |
| "Review this stay", `section=reviews` links, return after sign-in | `app/tenant/visits.tsx`, `src/components/visits/VisitCard.tsx`, `src/lib/linking.ts`, `app/properties/[slug].tsx` | Automated tests, iOS, Android emulator (Visits entry on an earlier build) |
| "View public page" on approved listings; title rating; reporting a review | `app/owner/properties/index.tsx`, `src/components/property-detail/property-detail-sections.tsx`, `src/components/reports/ReportSheet.tsx` | Automated tests. Device check of the first and last pending |

**Fixes after the first device runs**

- **Saved message.** On iOS the floating "Your review was posted" message covered "Edit or delete" for at least five seconds and took the tap, so the edit sheet did not reopen. The message now appears in the Reviews section below the review, or inside the review's card for an owner reply. The shared floating message is unchanged.
- **Large text.** At the largest iOS text sizes the fixed title and buttons left almost no room to type. Above 2x text scale they now scroll with the form.

**Evidence on the final code**

- **Automated (passed).** `lint:mobile`, `typecheck:mobile`, the whole-repository `format:check`, `config:mobile`, and the Android and iOS bundle export. `test:mobile` passed 1,705 of 1,705 tests in 63 suites (`main` baseline: 1,602 in 62). The mobile-only format script ran out of memory and gave no result; the whole-repository check covers the same source.
- **API smoke check (passed, 35 of 35; run before the two fixes above, which changed no API code).** The app's own client against the local API as `dormiostay_app`, on a temporary clone since dropped. It covered reading, eligibility, posting, duplicates, editing, deleting, replies, reports, hidden reviews and ended sessions. The client and server phone-number checks agreed on 40,000 random texts.
- **iOS, iPhone 18 Pro simulator, final build (passed).** Four edits in a row; edit, delete and "Show more"; Visits to "Review this stay"; large text including typing and posting; owner reply; return after sign-in; posting with the keyboard open.
- **Android, Pixel 8 Pro emulator, final build (passed).** Owner reply and return after sign-in. `font_scale` was reset to `1.0`. An earlier build also passed four edits in a row, delete, paging, Visits entry and font scale 2.0.
- **Android, physical arm64 phone, Android 16, final build (passed, manual, by the Owner).** Saving, editing and deleting a review. The phone used Wireless Debugging and `adb reverse` on port `8443` against the local API and the temporary clone `dormiostay_t39m_phone_tmp`, since dropped. The local request log shows one post (201), one edit (200) and one delete (204).

**Pending and follow-up**

- **Manual checks (PENDING).** Four edits in a row on Android on the final build, TalkBack, VoiceOver, and offline or airplane mode on a device.
- **Device check (PENDING).** "View public page" and reporting a review have automated tests only.
- **Out of scope.** The existing visit and report sheets share the older Android keyboard setup, so the keyboard may hide their buttons. This needs a separate change.
- **Local APK.** The git-ignored `app-release.apk` trusts the local test certificate for `localhost` and must not be distributed. The temporary certificate files were removed from `android/app/src/release` and are not in this change.
- **Hosted CI, independent review, merge and release: PENDING.**

## Database rollout and development refresh

**Update, 2026-12-31.** PR #105 merged as `38b8170`. The Owner applied `0018` and its grant to staging, and both were verified (`docs/DB-07 Incremental Staging Migration Guard.md`, section 9). The listing detail query and review operations have not been exercised there, and production is pending. The text below is the pre-merge record.

**Local reset, 2026-12-31.** `dormiostay-tenant-dev-pg` (`127.0.0.1:5434`), described below as left untouched, was reset after the merge from the draft `0018` to `0017_listing_daily_views` and then to the final `0018_property_reviews`: 273 of 273 objects, 167 of 167 privileges, the contents of all 32 tables unchanged, and the temporary backup deleted.

DB-13 remains pending in the operational readiness checklist. Check the predecessor before applying 0018. The revision chain is in `apps/api/app/db/migration_inventory.py:43`, the catalog and both function hashes in `apps/api/app/db/migration_inventory.json:389-403`, and the grants in `apps/api/app/db/grant_allowlist.py:432-473,509` and `apps/api/scripts/staging_catalog.py:64-65`. The disposable inventory and exact effective privileges matched. The CI grant step is at `.github/workflows/ci.yml:480-500`.

The existing `dormiostay-tenant-dev-pg` database was left untouched. If it already records the earlier draft of 0018, upgrading to head alone will skip the amended definition. First verify the effective database, role, revision, disposability and absence of real data. Only with explicit reset authorization and an empty disposable target, downgrade to `0017_listing_daily_views` or recreate the disposable database, upgrade through the amended `0018_property_reviews`, reapply the reviewed grants and compare the inventory and privileges. Downgrade drops the review table. If history exists or data must be retained, stop and use a separate disposable database or plan a forward migration. Never delete history to force a downgrade. No hosted grants, migration, activation or deployment are authorized by this evidence.

## Final tracked diff against HEAD

Git omits untracked files, including this report, the migration, new review modules and new tests.

```text
 .github/workflows/ci.yml                           | 43 ++++++++++--
 apps/api/app/core/rate_limit.py                    | 10 +++
 apps/api/app/db/grant_allowlist.py                 | 45 ++++++++++++
 apps/api/app/db/migration_inventory.json           | 15 ++++
 apps/api/app/db/migration_inventory.py             |  1 +
 apps/api/app/db/models/__init__.py                 | 79 ++++++++++++++++++++--
 apps/api/app/db/repositories/property_repo.py      | 35 ++++++++++
 apps/api/app/db/repositories/report_repo.py        | 37 +++++++++-
 apps/api/app/main.py                               |  3 +
 apps/api/app/schemas/admin_overview.py             |  3 +
 apps/api/app/schemas/property.py                   |  2 +
 apps/api/app/schemas/report.py                     | 47 +++++++++++--
 apps/api/app/services/admin_overview_service.py    |  1 +
 apps/api/app/services/property_service.py          |  2 +
 apps/api/app/services/report_service.py            | 67 +++++++++++++++++-
 apps/api/scripts/check_t06_pg_junit.py             | 36 +++++++++-
 apps/api/scripts/staging_catalog.py                |  2 +
 .../integration/test_t18_properties_postgres.py    |  4 +-
 .../test_t27_property_details_postgres.py          | 15 +++-
 .../test_t28_saved_properties_postgres.py          |  9 ++-
 apps/api/tests/unit/test_incremental_migration.py  |  2 +-
 apps/api/tests/unit/test_models.py                 |  1 +
 apps/api/tests/unit/test_staging_catalog.py        |  2 +-
 apps/api/tests/unit/test_t32_reports.py            | 21 ++++--
 apps/api/tests/unit/test_t33_admin_overview.py     | 13 ++++
 apps/api/tests/unit/test_t46_verify_restore.py     |  4 +-
 apps/mobile/src/__tests__/t32m-reports.test.tsx    | 11 ++-
 apps/mobile/src/lib/reports-api.ts                 |  7 +-
 .../property/detail/PropertyDetailSections.tsx     | 28 +++++++-
 apps/web/src/components/reports/ReportDialog.tsx   | 18 +++--
 .../web/src/components/reports/ReportsInsights.tsx | 16 ++++-
 apps/web/src/components/reports/report-metrics.ts  | 11 ++-
 apps/web/src/lib/admin-overview-api.ts             |  3 +
 apps/web/src/lib/audit-format.test.ts              | 13 +++-
 apps/web/src/lib/audit-format.ts                   |  7 +-
 apps/web/src/lib/property-detail-api.ts            |  2 +
 apps/web/src/lib/reports-api.ts                    | 33 +++++++--
 apps/web/src/pages/admin/AdminReportsPage.test.tsx | 37 ++++++++++
 apps/web/src/pages/admin/AdminReportsPage.tsx      | 37 ++++++++--
 apps/web/src/pages/admin/ReportReview.tsx          | 38 ++++++++++-
 apps/web/src/pages/admin/report-styles.ts          | 28 +++++++-
 .../src/pages/public/PropertyDetailPage.test.tsx   | 20 ++++++
 apps/web/src/pages/public/PropertyDetailPage.tsx   | 18 ++++-
 docs/Operational Readiness Checklist.md            |  1 +
 44 files changed, 763 insertions(+), 64 deletions(-)
```
