# T-44M Verification Report — Native legal, help and trust surfaces

**Ticket:** T-44M · Native legal, help and trust surfaces

**Branch:** `feat/t44m-native-legal` from `main` (`cf5b18ea02963f51fc9767b088ee6f7748a6555b`)

**Status (2026-12-23):** Merged and closed through PR #69 (`44750d74328285cd8721a872be75587d87fcae7c`). PR CI, post-merge CI and both Render deployments passed (section 9). Hosted use still needs `DB-11` and `LEGAL-01`, both before `AUTH-02`. Live and visual checks with screenshots are deferred until after project completion.

This branch also carries the T-44 post-merge documentation update (PR #68) and two T-33 follow-ups as separate commits: D8 (Commit 2, `9df5463`) and D9 (Commit 3, `101bd44`).

## 1. Approved decisions as implemented

| Decision | Implementation |
| --- | --- |
| **D1** Navigation | Signup opens documents in a modal, so nothing typed is lost. Everywhere else they open as `app/legal/[id].tsx`. Both use `src/components/legal-document.tsx`. An unknown id shows "Page not found" with links to all seven |
| **D2** One Privacy text | `apps/legal-content.ts` has the sections "On the website" and "In the mobile app". Both clients show both |
| **D3** Privacy version | `2026-12-24-draft` in `apps/legal-content.ts` and `apps/api/app/core/policies.py`. The Terms version is unchanged |
| **D4** Storage key | The text now says that names start with `dormiostay:t21:step` and what the rest of the name identifies |
| **D5** Disclosures | SecureStore, the app cache, Geoapify, bundled fonts, optional Sentry in the app and the API, and what is not used: AsyncStorage, advertising, third-party analytics and push notifications. It also describes DormioStay's own listing-view count (section 8, B1) |
| **D6** `409` | Both boxes are cleared, the rest of the form stays, and the message asks for an app update. Final policy versions must be set before any store release, because over-the-air (OTA) updates are unavailable; `LEGAL-01` says the same |
| **D7** Contact | Selectable address, a `mailto:` button, and an inline message when no mail app opens. No clipboard package |
| **D8** Wrong claims | All five fixed, plus the related ones in section 5 |
| **D9** No app links | `/terms`, `/privacy` and `/legal/...` from outside the app are not accepted. `linking.ts` routes and `app.config.ts` are unchanged |
| **D10** Version parity | The API parity test is unchanged. Mobile tests check that signup sends the imported constants |
| **D11** Production fix | Only the session replacement in `visits-session.ts`, with regression tests |
| **D12** CI policy | CI does not fail on `console.error`. Counts per run are in section 4 |
| **D13** PR #68 review | Recorded in section 8 of the T-44 report |

## 2. Acceptance evidence

`t44m` means `apps/mobile/src/__tests__/t44m-legal.test.tsx`.

| Criterion | Evidence |
| --- | --- |
| Signup consent, version and time follow the backend contract | `t44m`: either box unticked sends nothing; both ticked sends the shared `terms_version` and `privacy_version`. `auth-contract.test.ts` checks the request body. The server records the time (T-44 suite, unchanged) |
| Policies are reachable before signup | `t44m`: Terms and Privacy open directly from their own links, all seven from the list, and the form survives Close, "Done reading" and Android's back button. Welcome, Sign in and Help link to them |
| Storage, notifications and privacy disclosures match behaviour | `t44m` checks the named facts, including the listing-view count and its 24-hour, in-memory lifetime. It fails if a third-party storage, analytics, push, location or over-the-air update package is added |
| Verification cannot be purchased | `t44m` checks the text. Section 5 lists the claims that were removed |
| Help and contact links work | `t44m`: links, the `mailto:` address, and the message after a failure |
| Large text and screen readers | **Automated only.** `t44m` checks headings, link and checkbox names, selectable text, and that no policy text or container has a fixed height, a line limit or disabled scaling. VoiceOver, TalkBack and real devices were **not** checked |

## 3. Commit 2 (D8) and Commit 3 (D9)

**D8.** `extractAuthActionLink` now checks the link as written, before `new URL` resolves dot segments and drops control characters. It reuses `hasUnsafeRawPath`. The tests cover dot segments and nine control or space characters at five positions, for HTTPS and custom-scheme links, and that plain links still work.

**D9.** Causes found by recording the test name of every warning:

| Suite | Cause | Fix |
| --- | --- | --- |
| `t30m-visits` | **App code:** a new visits session told the old one's listeners while React was rendering | The replacement clears the old session without notifying. Sign-out still notifies |
| `t30m-visits` | Tests: three `unmount()` calls not awaited, and four requests started or finished outside `act()` | Awaited or wrapped |
| `t30m-visits`, `showcase`, `search-results`, `host-application`, `property-detail-screen` | TanStack Query tells components about results from a zero-delay timer that can fire between two test steps | `src/test-support/query-notifications.ts` uses the library's own scheduler hook to notify at once |
| `search-results`, `property-detail-screen` | React Native's list has a 50 ms timer | The shared `settle()` helpers wait for it inside `act()` |
| `t23m-owner-dashboard` | Changing tab starts a 16 ms timer and then a 32 ms one | `settle()` waits for both, in that order, when the route has changed |

`property-detail-screen`, seen once after PR #66, **was reproduced** (4 warnings in 6 loaded runs before the fix) and is fixed.

## 4. Local test results

| Command | Result |
| --- | --- |
| Mobile lint, typecheck, `config:check` | Exit `0` each |
| Mobile `npm test`, before the review fixes | Exit `0`; 1,328 passed, 46 suites, **0** console errors. Section 8 has the run after them |
| `expo export` for iOS and for Android, into a temporary folder that was then deleted | Exit `0` each; both bundles contain the new text and version. This first export was made before the B1 and S1 edits to app code. Section 8 has the fresh export of the final code |
| Web lint, typecheck, `vitest run`, build | Exit `0` each; 951 passed, 59 files |
| API `ruff check`, `ruff format --check`, `mypy` | Exit `0` each; 206 files |
| API `pytest` | Exit `0`; 1,242 passed, 232 skipped (the database and Redis suites) |
| `npm run format:check`, `npm run env:check`, `git diff --check` (root) | Exit `0` each |

Console errors per run of the D9 suites. Each round starts all seven suites at once on a 10-core Mac. The loaded rounds also keep four cores busy.

| Suite (tests) | Unloaded 1 | Unloaded 2 | Loaded 1 | Loaded 2 | Loaded 3 |
| --- | --- | --- | --- | --- | --- |
| `t30m-visits` (27) | 0 | 0 | 0 | 0 | 0 |
| `showcase` (8) | 0 | 0 | 0 | 0 | 0 |
| `search-results` (39) | 0 | 0 | 0 | 0 | 0 |
| `host-application` (15) | 0 | 0 | 0 | 0 | 0 |
| `t23m-owner-dashboard` (556) | 0 | 0 | 0 | 0 | 0 |
| `property-detail-screen` (23) | 0 | 0 | 0 | 0 | 0 |
| `visits-session` (13) | 0 | 0 | 0 | 0 | 0 |

- Before the fixes, six runs of the first six suites, three at a time, printed 8 to 10 console errors each.
- Two earlier versions of the D9 fix still warned and were replaced. Wrapping each notification in `act()` caused 2 errors in a full run. A single 40 ms wait in `t23m-owner-dashboard` still let up to 2 through under load. The final version also passed 8 of 8 extra loaded runs of that suite.
- With the D8 and D9 source fixes removed, 10 of the 79 tests in `linking.test.ts` and `visits-session.test.ts` fail.

Database, Redis and `DB-07` suites were not run locally, because the schema does not change. They run in PR CI.

## 5. Points for the reviewer

1. **Version date.** The new Privacy version is `2026-12-24-draft`, one day after it was written. The version has to be a date, may have one suffix, must end in `-draft` (checked by an API test) and must differ from `2026-12-23-draft`.
2. **Redeploy.** `legal-content.ts` and `policies.py` change, so the API and Web redeploy on merge. There is no migration. While only one of them is new, a signup would get `409`; hosted authentication is off.
3. **More disclosed than D5 lists.** The code also copies picked photos to the cache, caches images and map tiles, and loads photos from the photo storage provider. The Privacy text says so. `LEGAL-01` reviews the wording.
4. **More claims corrected.** Besides the five in D8: "100% free" and "verified property owners" in Help, "Verified student PGs ... no brokerage", "verify your student status" and the FAQ description on the Tenant profile. Owners now see their real host application status instead of the T-16 text.
5. **Left as is, for the owner to decide.** "Discover verified PGs, hostels and student stays near your campus" is approved hero copy on Web, Mobile and in Mobile test data. Not every published listing has the badge. `RequestVisitSheet.tsx:227` says "verified student accounts", but the check is email verification; prefer "student accounts with a verified email address". Both are recorded in the Operational Readiness Checklist as a follow-up with `LEGAL-01`.
6. **Help uses the shared FAQ.** It no longer has its own questions, so there is no second text to keep in step.
7. **Test timing.** The scheduler hook changes when the five suites see query results: at once, not after a timer. The microtask scheduler does not itself create an `act()` boundary: an update is covered only when the step that produced it runs inside `act()`. It applies only to suites that import it.

## 6. Commits as merged (`25 + 2 + 9 = 36` files)

Total: 31 modified and 5 new files.

**Commit 1 — T-44M, shared content and T-44 reconciliation (25 files: 21 modified, 4 new)**

- New: `apps/mobile/app/legal/[id].tsx`, `apps/mobile/src/components/legal-document.tsx`, `apps/mobile/src/__tests__/t44m-legal.test.tsx`, `docs/T-44M Verification Report.md`
- Shared content and API: `apps/legal-content.ts`, `apps/api/app/core/policies.py`
- Mobile screens: `apps/mobile/app/_layout.tsx`, `apps/mobile/app/auth/login.tsx`, `apps/mobile/app/auth/signup.tsx`, `apps/mobile/app/help.tsx`, `apps/mobile/app/owner/account.tsx`, `apps/mobile/app/tenant/profile.tsx`, `apps/mobile/app/welcome.tsx`
- Mobile components and library: `apps/mobile/src/components/auth-gate-modal.tsx`, `apps/mobile/src/components/profile-editor.tsx`, `apps/mobile/src/lib/auth-api.ts`
- Mobile tests: `auth-contract.test.ts`, `guest-navigation-and-hero.test.tsx`, `native-auth-screens.test.tsx`, `native-profile-screens.test.tsx` in `apps/mobile/src/__tests__/`
- Docs: `Feature Ticket List.md`, `Frontend Specification Document.md`, `Operational Readiness Checklist.md`, `T-33 Verification Report.md`, `T-44 Verification Report.md`

**Commit 2 — D8 (2 files)**

- `apps/mobile/src/lib/linking.ts`, `apps/mobile/src/__tests__/linking.test.ts`

**Commit 3 — D9 (9 files)**

- `apps/mobile/src/lib/visits-session.ts`, `apps/mobile/src/test-support/query-notifications.ts` (new)
- In `apps/mobile/src/__tests__/`: `visits-session.test.ts`, `t30m-visits.test.tsx`, `showcase.test.tsx`, `search-results.test.tsx`, `host-application.test.tsx`, `t23m-owner-dashboard.test.tsx`, `property-detail-screen.test.tsx`

No file is in two commits, and no D9 suite needed a Commit 1 edit. Untracked `Icon\r` is unrelated and excluded.

## 7. Pending or deferred

- **Store release gate:** final policy versions must be set before any store release, because over-the-air (OTA) updates are unavailable. After a later change, every installed app must be updated from the store before it can sign anyone up (`LEGAL-01`).
- `DB-09`, `DB-10`, `DB-11`, `LEGAL-01`, `EMAIL-01`–`05` and `AUTH-02`. No hosted service was touched.
- Live and visual Web, iOS and Android checks with screenshots, including VoiceOver, TalkBack and the largest text sizes.
- T-31M push delivery (its D1). The Privacy text must change with it.

## 8. Independent review fixes (`HOLD`, Commit 1 only, 2026-12-23)

| Finding | Fix |
| --- | --- |
| **B1** The Privacy text said "no analytics", but the app counts listing views | The text now rules out advertising and third-party analytics only, and describes the count: a temporary identifier kept in memory, at most one view per listing per visitor session, and an end after 24 hours or when the app process discards it. It also names the random value sent with each request, and the session token sent when signed in, which excludes views by the listing's owner or an administrator. Checked against `property-view.ts`, `app/properties/[slug].tsx` and `property_view_service.py`. `LEGAL-01` reviews it together with the website cookie `dormiostay_property_view` |
| **S1** "Campus Guides" opened Help, which has none | The row is now "Help & Support", "Common questions and how to contact DormioStay", with a matching label and icon |
| **S2** `RequestVisitSheet.tsx:227` | Not edited. Recorded as a follow-up (section 5, point 5) |
| **S3** No over-the-air updates | Stated under D6 and in section 7 |

The Privacy version stays `2026-12-24-draft`, because it was not on `main` when these fixes were made.

| Check after the fixes | Result |
| --- | --- |
| Mobile lint, typecheck, `config:check` | Exit `0` each |
| Mobile `npm test`, final | Exit `0`; 1,328 passed, 46 suites, **0** console errors |
| Web lint, typecheck, `vitest run`, build | Exit `0` each; 951 passed, 59 files |
| API `test_t44_policy_acceptances.py` (version parity) | Exit `0`; 41 passed |
| `npm run format:check`, `npm run env:check`, `git diff --check` (root) | Exit `0` each |
| SHA-256 of the 11 files in Commits 2 and 3, before and after | Identical |

**One file added to Commit 1.** The first run after the S1 rename failed one test (1,327 passed): `guest-navigation-and-hero.test.tsx:439` still expected the title "Campus Guides". The owner approved changing that line to "Help & Support" and adding the file, so the list grew from 35 to 36 files.

**Second review (`HOLD`, two Commit 1 items).** `t44m` now also checks that the Privacy text names the random value sent with each view request, and says that views by the listing's owner or an administrator are not counted. With either clause removed from the text in memory, that test fails; `apps/legal-content.ts` was not edited. This pass changed only `t44m-legal.test.tsx` and this report.

| Check | Last run |
| --- | --- |
| Mobile lint, typecheck, `config:mobile` (runs `config:check`) | Rerun in this pass; exit `0` each |
| Mobile `npm test` | Rerun in this pass; exit `0`, 1,328 passed, 46 suites, **0** console errors |
| `expo export` for iOS and for Android, into a temporary folder that was then deleted | Rerun in this pass on the final app code; exit `0` each. Both bundles contain the listing-view text with both clauses, Privacy version `2026-12-24-draft` and "Help & Support", and neither contains "Campus Guides" |
| `npm run format:check`, `npm run env:check`, `git diff --check` (root) | Rerun in this pass; exit `0` each |
| SHA-256 of the 11 files in Commits 2 and 3 | Identical before and after this pass |
| Web lint, typecheck, `vitest run`, build (951 passed, 59 files) | **Carried forward**, not rerun. Run after the B1 and S1 fixes, before the `guest-navigation-and-hero.test.tsx` change and this pass |
| API version parity, `test_t44_policy_acceptances.py` (41 passed) | **Carried forward**, not rerun. Same point in time as Web |

The edits made after the carried-forward runs touched only two Mobile test files and this report, not Web, API or shared content.

## 9. Publication and merge

- **Pull request.** PR #69 was merged on `2026-12-23T06:12:20Z` by `manishkr6` as `44750d74328285cd8721a872be75587d87fcae7c` (parents `cf5b18e` and `101bd44`). The commits are `e5fb8bd`, `9df5463` and `101bd44`: 36 files, 1,258 lines added and 260 removed. The remote branch was kept.
- **Review.** No GitHub review or comment is recorded on PR #69. Astra's clearances to publish and to merge were given off GitHub, and the PR was merged on the owner's instruction.

| CI run | Revision | Result | `api` job | T-33 step | T-44 step | `mobile` job |
| --- | --- | --- | --- | --- | --- | --- |
| `51261751493` (PR) | `101bd44` | 6/6 | 411 s | 8/8 in 21.17 s | 8/8 in 1.74 s | 1,328 tests, 46 suites, 0 console errors |
| `51263456758` (post-merge) | `44750d7` | 6/6 | 374 s of 900 s | 8/8 in 21.29 s | 8/8 in 1.52 s | 140 s |

- **Post-merge details.** `DB-07` took 152 s, 173 s and 156 s on its three PostgreSQL versions, and the `web` job took 120 s. `/admin/overview` took 101 to 159 ms and `/admin/audit` 205 to 1,185 ms.
- **Leftover notice.** The `mobile` job still printed one test-library notice about a bubbling `requestClose` event in `t44m-legal`. It was a test matter only. PR #70 fixed it (`a191c43`), and the post-merge run `51284821179` printed no such notice.
- **Deployments.** `dormiostay-api` `dep-dclmchjncjis738a25ug` (GitHub `8782476107`, `06:13:26Z`) and `dormiostay-web` `dep-dclmchjncjis738a2640` (GitHub `8782476124`, `06:13:23Z`) succeeded. Read-only staging checks with `curl` started at `06:19:29Z`.
