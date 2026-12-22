# T-32M Verification Report — Native reporting and own report status

**Ticket:** T-32M · Native reporting and own report status

**Branch:** `feat/t32m-native-reports` from `main` (`81b354874591504c86440eac558bc0a445edc1e2`)

**Status (2026-12-22):** Implemented and tested locally. Two independent reviews returned HOLD; their findings were fixed (sections 8 and 9), and the final review returned `CLEAR TO PUBLISH` (section 10). Merged to `main` through PR #66, with CI and both Render deployments successful (section 6). Live and visual checks are deferred.

This branch also carries the T-32 post-merge documentation reconciliation (PR #65), older documentation cleanups, and a separate test-clock fix for `test_t27_redis_01` (D7).

## 1. Approved decisions as implemented

| Decision | Implementation |
| --- | --- |
| **D1** Filing UI | One `ReportSheet` per screen, a keyboard-safe page sheet like the visit request |
| **D2** Entry points | "My reports" on the Tenant profile and Owner account, in the sheet after sending, and from report-outcome notifications. No new tab |
| **D3** Access (adjusted by the owner) | Any active Tenant can open `/tenant/reports` and any active Owner `/owner/reports`, verified or not and approved or not. All other Owner routes keep their checks. Guests are asked to sign in. Admins make no report requests |
| **D4** Visit statuses | "Report this user" is on every visit card, whatever its status |
| **D5** Reasons and labels | A Mobile copy in `src/lib/reports-api.ts` with the keys and labels of the Web client. No change under `apps/web/` |
| **D6** Reviews and messages | Deferred to T-39 and T-40 |
| **D7** T-27 test clock | `property_view_service._now` is pinned only around the one-second token block. No production change |

## 2. What was built

**Contract reuse.** `POST /api/v1/reports` and `GET /api/v1/reports` are used unchanged. There is no backend, migration, grant, dependency or environment change.

- **`src/lib/reports-api.ts`:** native and Bearer headers; strict checks of ids, dates, enums, totals and duplicate ids; numeric `Retry-After` only; error copy. Fields outside the reporter's own view are dropped.
- **`ReportSheet.tsx`:** counts trimmed characters as the API does. A session recheck hides the sheet and keeps the text. Logout, an account switch, a role change, a new session, `401` or an authorization `403` clears it. `403 SELF_REPORT_FORBIDDEN` keeps it. After a timeout, a lost or unreadable response, or a `5xx`, it says the outcome is unconfirmed and that sending again is safe.
- **`OwnReports.tsx`:** state belongs to one account, role and session, and is dropped on the first render of another. A newer read aborts and replaces the previous one. Pages are joined by report id.
- **Routes and links:** hidden `reports` screens in both layouts. Deep links (relative, HTTPS and custom scheme) and notification links accept only the exact path; notification links also require the matching role. An active unverified account that signs in with its own report path as the return destination goes there. The earlier exceptions for unverified Tenants are unchanged: Home, Search, Saved and valid property links. `/tenant/profile`, `/tenant/visits`, `/owner/account`, `/owner/notifications`, cross-role or malformed report paths, Admins and suspended users stay behind the verification redirect.

## 3. Acceptance evidence

| Requirement | Evidence |
| --- | --- |
| Request headers and strict response checks | `t32m-reports.test.tsx`, "reports API" (real API client with a mocked `fetch`) |
| Validation, double submit, error copy, unconfirmed outcome | `t32m-reports.test.tsx`, "ReportSheet" |
| Draft kept on recheck, cleared on identity change or denial | `t32m-reports.test.tsx`; also on the real property and visit screens in `property-detail-screen.test.tsx` and `t30m-visits.test.tsx` |
| Only the caller's own reports; no cross-account render | `t32m-reports.test.tsx`, "own reports" |
| Paging, refresh, races, honest empty and error states | `t32m-reports.test.tsx`, "own reports" |
| D3 access, links and entry points | `t32m-reports.test.tsx`, `auth-guards.test.tsx`, `linking.test.ts`, `t31m-notifications.test.tsx`, `native-auth-screens.test.tsx` (return after sign-in) |
| D4 on all eight visit statuses | `t30m-visits.test.tsx`, driven by the shared `VISIT_STATUSES` list |

Nine guards were removed one at a time (account scope, race check, page de-duplication, double submit, sheet scope, denial clearing, self-report exception, Owner route rule, notification link rule). Each removal made at least one test fail; the files were then restored.

## 4. Local test results

Results after the second round of review fixes:

| Command | Result |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm run config:check` (`apps/mobile`) | Exit `0` each |
| Targeted Jest with `--detectOpenHandles` (5 suites) | Exit `0`; 218 passed; no open handles reported |
| `npm test` (`apps/mobile`) | Exit `0`; 1,288 passed in 45 suites; no crash and no open-handle or forced-exit warning |
| `npm run format:check`, `npm run env:check`, `git diff --check` (root) | Exit `0` each. `format:check` skips `docs/` by configuration |

### Candid notes on the Jest runs

- **One Node crash.** The initial full `npm test` crashed with exit `139` after 29 of 45 suites. The macOS crash report shows a segmentation fault inside V8's garbage collector (Node 24.21.0). It is unattributed: the cause was not established. Two subsequent full runs before the review succeeded (1,220 passed each), and so did the full runs after the first (1,261 passed) and second (1,288 passed) rounds of review fixes. The crash did not recur.
- **One regression found by that run, and fixed.** `ReportSheet` required an auth provider, but the Tenant visits screen supports having none (`guest-navigation-and-hero.test.tsx`).
- **Console errors, last run before the review:** 7 in total: 6 in `t30m-visits.test.tsx` and 1 intermittent in `host-application.test.tsx`.
- **Console errors, run after the first review fixes:** 7 in total: 6 in `t30m-visits.test.tsx` and 1 in `showcase.test.tsx`. The `showcase` one is an `act()` warning ("An update to ExploreHome inside a test was not wrapped in act(...)"); it did not appear in the earlier runs.
- **Console errors, run after the second review fixes (latest):** 7 in total: 6 in `t30m-visits.test.tsx` and 1 in `host-application.test.tsx`, an `act()` warning about `OwnerForm`. `showcase.test.tsx` printed none.
- **Where they come from.** The older T-30M tests print the 6 `t30m-visits.test.tsx` errors on their own; targeted runs with `--detectOpenHandles` that include this suite print 7. The existing test `B10` leaves overlapping `act()` calls behind that break any test after it, so the new visit tests run before it. This ticket did not edit `host-application.test.tsx`, `showcase.test.tsx` or `search-results.test.tsx` (2 errors, in the crashed run only).

## 5. D7: `test_t27_redis_01`

Run on a new `redis:7-alpine` container, which was removed afterwards.

| Check | Result |
| --- | --- |
| T-27 Redis gate (`T08_REDIS_TEST=1`) and `check_t08_redis_junit.py --suite t27` | 4 passed; `total=4, mandatory=4` |
| Service clock forced one second ahead, **old** test | Failed with `assert None is True` at line 134, as in PR #65 CI attempt 1 |
| Service clock forced one second ahead, **fixed** test | Passed |
| Fixed test started just before a real second boundary | 20 of 20 passed. The old test also passed its single run this way, so the forced case is the proof |
| Clock restored after the test | Confirmed in the forced runs |
| `ruff check`, `ruff format --check`, `mypy` on the file | Passed |

`apps/api/uv.lock` does not exist. A `dormiostay-api` redeployment on merge is expected under the repository configuration (`render.yaml` sets `rootDir: apps/api`, and this file is under it), with no runtime change. The hosted automatic-deployment settings were not independently inspected. The redeployment happened as expected (section 6).

The file did not change after the first review, so this section was not rerun.

## 6. Publication, and pending or deferred work

- **Merge:** PR #66 merged `2026-12-22T13:55:25Z` at `753edf2771e50b950f5f390d2119aef62e8ed7fa` (parents `81b354874591504c86440eac558bc0a445edc1e2` and `59e0415c2d782c3311ce9a186b6dcb0bc432c39c`). Commit 1, `0fa3823d8b8da175630a5c513387f6b6edff390f`, holds T-32M and the documentation. Commit 2, `59e0415c2d782c3311ce9a186b6dcb0bc432c39c`, holds the D7 clock fix for `test_t27_redis_01`.
- **CI:** PR run `51072417678` and post-merge run `51075219359` both passed 6 of 6 jobs on attempt 1. The post-merge `mobile` job printed 10 React `act()` or render-update warnings: 7 in `t30m-visits`, 2 in `host-application` and 1 in `property-detail-screen`.
- **Render:** `dormiostay-api` `dep-dcl82ju7bikc73b0fopg` (GitHub deployment `8760174372`, `13:56:36Z`) and `dormiostay-web` `dep-dcl82k67bikc73b0fov0` (GitHub deployment `8760174434`, `13:56:33Z`) succeeded. Web was redeployed although `apps/web/` did not change.
- **Live and visual Web, iOS and Android checks and screenshots:** deferred until after project completion. None were run.
- **`DB-09` and `DB-10`** (both required before `AUTH-02`), **`EMAIL-01`–`05`** and **`AUTH-02`:** pending. No hosted database was touched.
- **T-31M push delivery (its D1):** deferred.
- **`extractAuthActionLink` hardening** (section 10) and the **Mobile test-warning cleanup:** deferred to T-44M, as separate commits (T-33 decisions D8 and D9).

## 7. Points for the reviewer

1. **Own listings.** The public listing details do not say who owns a listing, so the property screen cannot hide the action from its Owner. The API's `403 SELF_REPORT_FORBIDDEN` decides.
2. **Unverified Owners.** `/owner/account`, `/owner` and `/owner/notifications` still send them to email verification. They reach `/owner/reports` from the sheet, a direct link, or sign-in with that return destination, not from those screens.
3. **Unverified Tenants.** `/tenant/profile` also stays behind verification. They reach `/tenant/reports` from the sheet, a report-outcome notification, a direct link, or sign-in with that return destination.
4. **Owner Overview.** The access notice shown to unapproved Owners also has a "My reports" button.

## 8. Independent review fixes (HOLD, 2026-12-22)

| Finding | Fix | Test |
| --- | --- | --- |
| **B1** Absolute report links were cleaned up before the check, so variants such as a trailing slash or a bare `?` were accepted | An absolute link that resolves to a report route must also be written exactly as host and route. A rejected link opens the safe home route (`/`), as every rejected link does. Allowed hosts and other routes are unchanged | `linking.test.ts`: both roles in relative, HTTPS and custom-scheme forms, 21 malformed variants each |
| **S1** Sign-in ignored a report return destination for unverified accounts | `app/auth/login.tsx` honours it for an active account and its own exact report path only | `native-auth-screens.test.tsx`: 17 cases, including cross-role, malformed, other routes, Admin and suspended accounts |
| **S2** Only six of eight visit statuses were tested | The test uses the shared `VISIT_STATUSES` list | `t30m-visits.test.tsx` |
| **S3** Evidence wording | Sections 4 and 5 updated | — |

The link check and each part of the sign-in rule were removed or loosened one at a time (four changes). Each made tests fail, and the files were then restored.

**Files.** The change set is now 34 files, up from 32. S1 added `apps/mobile/app/auth/login.tsx` and `apps/mobile/src/__tests__/native-auth-screens.test.tsx`.

## 9. Second review fixes (HOLD, 2026-12-22)

| Finding | Fix | Test |
| --- | --- | --- |
| **B1** `new URL` resolved a link such as `https://dormiostay.com/tenant/reports/..?` to its parent, and the check missed a `..` directly before `?` | `safeIncomingPath` now checks the path as written, up to the first `?` or `#`, before URL parsing. It refuses `.` and `..` segments, any percent-encoded character in the path, and all control characters. This applies to every route | `linking.test.ts`: both roles in relative, HTTPS and custom-scheme forms, with 14 dot or encoded forms and 7 endings each, and 7 control characters in 4 positions. Notification links return `null` for the same inputs |
| **S1** Missing malformed `returnTo` cases | Tests only: whitespace, letter case and percent-encoding, two cases each. All go to email verification | `native-auth-screens.test.tsx`, now 23 cases |
| **S3** Two imprecise statements | Section 2 names the existing Tenant exceptions; section 4 identifies the `showcase` error as an `act()` warning | — |

- **Guard check.** Removing the raw path check, removing the control-character check, and letting the path run past `?` each made tests fail (the first and third on `..?` links). `linking.ts` was then restored, with the same checksum.
- **Queries on other routes.** Valid search and property queries still work. `/properties/{slug}?source=share` and `/auth/login?returnTo=…` open the safe home route as incoming links. That was already so before T-32M, because those routes accept no such parameters. Internal navigation to sign-in with `returnTo` does not pass through this check.
- **Files.** The change set is still the same 34 files.

## 10. Final review (`CLEAR TO PUBLISH`, 2026-12-22)

- **Links.** The reviewer independently ran 2,448 malformed-link cases in memory. All returned `/`, and invalid notification links returned `null`.
- **Sign-in.** The six new malformed `returnTo` cases go to email verification.
- **Recorded results.** Full suite 1,288 passed in 45 suites; targeted run 218 passed in 5 suites.
- **D7.** Cleared as a separate second commit. SHA-1 of `test_t27_property_views_redis.py`: `8e723f9b1ebd69809bd8557da8c7ab6b19effcd0`.
- **Follow-up, not blocking.** `extractAuthActionLink` resolves a link such as `https://dormiostay.com/verify-email/x/..?token=...` to `/verify-email` and accepts it. This happens on both `main` and this branch. The host is still checked, and the link only opens the email verification screen. It belongs in a separate low-risk hardening ticket.
