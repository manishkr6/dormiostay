# T-30M Verification Report — Native Tenant and Owner visits

**Status:** **T-30M INDEPENDENTLY ACCEPTED** (2026-12-21), after the B1–B10 re-review corrections. The owner gave visual sign-off for the merge bar, authorized publication and merged the pull request. **Merged and closed on 2026-12-21** by PR #60, with successful post-merge CI (§6). Not released: the gates in §5 remain open.
**Branch:** `feat/t30m-native-visits`, from `main` at `08d3280e750f4274c8069c375180bcc78efe4677`. **Date:** 2026-12-21.

## 1. Scope

Native Mobile (`apps/mobile`) only, reusing `apps/visits.ts` and the T-29 / T-23 backend endpoints unchanged. `apps/api`, `apps/web`, migrations, grants, and `.github/workflows/ci.yml` are unchanged. The three carried-over T-30 closure doc edits and `Icon\r` are preserved.

Approved decisions applied:
- **D1 (Date/Time Picker):** Pure-JS IST date + time selector (`apps/mobile/src/lib/visit-form.ts`, `apps/mobile/src/components/visits/IstDateTimePicker.tsx`); no new dependency or native rebuild for visits; device time zone does not affect IST display or selection.
- **D2 (Session Logic):** Native visits session module (`apps/mobile/src/lib/visits-session.ts`) reusing `apps/visits.ts` unchanged.
- **D3 (Tenant Navigation):** Keep 5 Tenant tabs (`Explore`, `Saved`, `Visits`, `Notifications`, `Profile`); allow unverified tenants to reach `/tenant/visits` (`apps/mobile/app/tenant/_layout.tsx`) and show verification explanation + resend-email controls in both `RequestVisitSheet` and `TenantVisitsScreen` with zero protected `/visits` calls.
- **D4 (Owner Navigation):** Enable `Visits` as the 5th Owner tab (`Overview`, `Properties`, `Visits`, `Availability`, `Account`), remove the `/owner/visits` blocking redirect in `apps/mobile/app/owner/_layout.tsx`, and update `apps/mobile/app/owner/index.tsx` waiting-visits links.
- **D5 (Device Verification):** Automated mobile checks + Android emulator E2E and iOS simulator verification against the real local HTTPS API and disposable PostgreSQL database.

## 2. Review Blockers Resolved (B1–B10)

- **B1 (Explicit opt-in unlocking, `!incomplete` & `checkStatus` request recovery):** `settleAfterRead()` and the request-recovery branch in `checkStatus()` in `apps/mobile/src/lib/visits-session.ts` both require `!incomplete`, `startedAt >= settledAt` (for request recovery), and `returnedIds.has(vid)` before unlocking any locked write or settling an uncertain request. `readAll` and `readPage` default `allowUnlock = false` so automatic refetches, invalidations, and multipage infinite-query refetches never unlock uncertainty. Only explicit recovery reads (`checkStatus` and user-triggered `TenantVisitsScreen` / `OwnerVisitsScreen` `handleRefresh`) pass `allowUnlock: true`.
- **B2 (Optimistic rollback & phone privacy):** `VisitCard.tsx` only shows optimistic `write.target` / `write.proposedAt` while `write !== undefined && write.problem === null`. `visibleOwnerPhone()` in `visits-session.ts` suppresses owner phone whenever a write is in-flight (`write.problem === null`) OR uncertain/locked (`write.problem.locked`), restoring it on definite non-locked rollback or authoritative recovery.
- **B3 (Timestamped offline fresh-read gate):** `visits-session.ts` records `needsFreshReadSince = ++this.clock` whenever `needsFreshRead` is set. `settleAfterRead()` clears `needsFreshRead` only when `!incomplete && startedAt > this.needsFreshReadSince`, protecting both `sendRequest` and `performAction` from pre-offline in-flight reads resolving after reconnect.
- **B4 (Subsequent requests after terminal visit — CLOSED):** `sendRequest` and `RequestVisitSheet.tsx` distinguish in-flight (`sentId === null && problem === null`) from completed receipts (`sentId !== null`) and clear completed receipts when the visit becomes terminal.
- **B5 (Unverified Tenant Visits route — CLOSED):** `apps/mobile/app/tenant/_layout.tsx` permits `/tenant/visits` for unverified tenants; `TenantVisitsScreen` renders verification explanation + resend controls with `canRead = false`.
- **B6 (Owner approval).** `OwnerVisitsScreen` installs a per-instance guard in `useLayoutEffect` for each committed user and session generation and clears it on cleanup. Discarded renders leave the active guard untouched. Before the next commit, the provider’s `credentialForUser` rejects obsolete sessions. A sequence check rejects superseded confirmations and recoveries. Tests settle a stale failure after the auth generation advances and before rerender, then verify the new session’s profile request. Separate StrictMode mount cycles verify that late failures after unmount trigger no recovery and a fresh instance can load more. Transient failures immediately conceal visits and dialogs while preserving drafts and uncertainty locks during fresh recovery (`cancelRefetch: true`). Confirmed non-approval takes precedence, clears the transient error, closes the dialog and shows `OwnerAccessNotice`.
- **B7 (Owner server-side pagination, completeness & empty states):** `app/owner/visits.tsx` uses `useQuery(pendingVisitsQueryKey)` (`status: 'pending'`) + `useInfiniteQuery(visitHistoryQueryKey)` (`readPage` with `limit=50` + server `offset`), renders `Load more` whenever `hasNextPage` is true (even if `otherVisits.length === 0`), detects cross-page duplicate IDs and changed `total` as incomplete history, never falls back to stale `snapshot.known` on empty results, and suppresses `"Pending requests (0)"`, `"No pending visit requests right now."`, and `"No visit requests yet"` whenever pending OR history reads failed or are incomplete.
- **B8 (Dialog target resolution & listing concealment — CLOSED):** Dialogs store only `{ visitId, action }`, validate legality and due-time rules against current confirmed state, and `propagateListingConcealment()` conceals `property_name === null` across all cached visits for that `property_id`.
- **B9 (Touch targets — CLOSED):** `IstDateTimePicker.tsx` (`chip`, `stepBtn`) and `VisitCard.tsx` (`phoneRow`, `historyToggle`) use `t.target` (`48`).
- **B10 (Tests & device evidence):** Fixed weak assertions and expanded `visits-session.test.ts` and `t30m-visits.test.tsx` (all B1–B10 regressions, non-IST `TZ=America/Los_Angeles`, 30-day boundary, server pagination with 100-item page-1 pending fixture, isolated microsecond-mismatch / contradictory-history-role / malformed-response validation cases, real `OwnerVisitsScreen` transient approval-failure vs definitive-refusal handlers, all 5 Owner/Tenant transitions, phone suppression while locked, approval-loss dialog clearing, incomplete-pending/history empty-state suppression, and chip/stepper/link/history touch targets). Corrected timeout documentation to reflect the **65-second default timeout** in `apps/mobile/src/lib/api-client.ts:53` (no override in `visits-api.ts`).

## 3. Criteria-to-Evidence Matrix

| Requirement / Safeguard | Automated Coverage (`Jest`) | Emulator / Simulator Runtime | Open Gate |
| --- | --- | --- | --- |
| IST selection, 30-day boundary, non-IST `TZ` | `visits-session.test.ts` (`TZ=America/Los_Angeles`, day 30/31) | Android `Pixel_8_Pro` E2E (`Tomorrow, 22 Dec`) | Physical device timezone check |
| Request sheet, room choice, message, unverified resend | `t30m-visits.test.tsx`, `property-detail-screen.test.tsx` | Android `Pixel_8_Pro` E2E; iOS `iPhone 18 Pro` (`Request a visit` CTA) | iOS interactive tap-through / physical devices |
| Unverified `/tenant/visits` & zero protected `/visits` calls | `t30m-visits.test.tsx` (real `TenantLayout` + `TenantVisitsScreen`) | Android `Pixel_8_Pro` (`t30m-unverified@example.com` at `1.3x` font scale); iOS `iPhone 18 Pro` guest redirect to `/auth/login` | iOS interactive unverified tap-through / physical devices |
| All legal transitions (accept, reject, suggest time, no-show, confirm, visited, cancel) | `visits-session.test.ts`, `t30m-visits.test.tsx` | Android `Pixel_8_Pro` E2E (request → accept → call link → cancel) | iOS interactive tap-through / physical devices |
| Offline refusal, fresh-read gate, rollback, timeout/conflict, locked phone suppression | `visits-session.test.ts`, `t30m-visits.test.tsx` | Android `Pixel_8_Pro` real-API offline refusal (`You’re offline...`), HTTP 409 conflict (`Cannot cancel a visit in 'rejected' status.`), and in-flight disabled state during API pause | **Owner-authorized pre-release deferral** (timing change only, not a waiver): Android live completed 65-second default timeout recovery (`api-client.ts:53`) & iOS interactive simulator flows (blocked on headless host without `idb`) deferred to mandatory pre-release device gates; automated Jest coverage verified |
| Owner approval refusal/failure, `authEpoch` isolation, server 50-item pagination, empty-state honesty | `visits-session.test.ts`, `t30m-visits.test.tsx` | Android `Pixel_8_Pro` Overview (`Pending visit requests: 1`) + Visits | — |
| Expired session & accessibility sizing / large text | `auth-guards.test.tsx`, `t30m-visits.test.tsx` (`t.target >= 48` on chips, steppers, call, history) | Android `Pixel_8_Pro` expired-session banner + `1.3x` font scale; iOS `iPhone 18 Pro` `extra-large` Dynamic Type error recovery screen | Physical phones & spoken VoiceOver / TalkBack |

## 4. Automated checks on the final mobile sources

- `npm run lint:mobile`: passed (0 errors, 0 warnings).
- `npm run typecheck:mobile`: passed (0 errors).
- `npm run env:check`: passed (0 errors, 0 warnings, 0 incomplete verifications).
- `npm run format:check`: passed.
- `TZ=America/Los_Angeles npm run test:mobile -- src/__tests__/visits-session.test.ts src/__tests__/t30m-visits.test.tsx` passed three consecutive runs with 28 unique tests across 2 suites and no skips.
- `npm run test:mobile -- src/__tests__` passed all 1,092 tests across 43 suites. Jest JSON confirmed 1,092 unique file and full test name pairs, with zero duplicates, skips, failures or pending TODOs. The StrictMode remount test replaces a duplicate registration.

## 5. Remaining Pre-Release Gates

Independent acceptance, owner visual sign-off for the merge bar, PR CI, merge and post-merge CI are complete (§6). Still open:

- Local Docker containers and PostgreSQL 18 databases, roles and grants were **not checked** for leftovers before publication: Docker was not running and PostgreSQL 18 requires a password. The owner deferred this check. It concerns the local host only; this ticket changes no API, migration or grant.
- Physical iOS and Android device verification (including owner-authorized pre-release deferrals for interactive iOS simulator visit flows and Android live completed 65-second default timeout recovery — timing change only, not a waiver).
- Spoken VoiceOver and TalkBack accessibility checks.
- Hosted migrations (`0011_visits`, `0012_owner_availability`), runtime privilege verification (`DB-06/DB-07`), and `AUTH_ENDPOINTS_ENABLED` (`AUTH-02`) activation.

## 6. Publication and closure

Recorded on 2026-12-21. This closure changes documentation only. §1 to §4 stay as dated evidence.

| Item | Value |
| --- | --- |
| Pull request | #60, from `feat/t30m-native-visits`, merged by the owner at 2026-12-21 15:19:03 UTC |
| Commits | `4cc060f` (T-30 closure and OPS-07, 3 files) and `9cacdb38a449d88870d371b50a0e37b945f8698d` (T-30M, 27 files); 28 unique paths |
| Merge | `67c201d38b2f079ca31c6da3ea8086f653957e30`, parents `08d3280e750f4274c8069c375180bcc78efe4677` and `9cacdb38a449d88870d371b50a0e37b945f8698d`. Its tree is identical to that of the head commit |

### CI

| Run | Revision | Result |
| --- | --- | --- |
| Push `50829841682` | `9cacdb3` | All 6 jobs passed on attempt 1 |
| Pull request `50829860161` | `9cacdb3` | All 6 jobs passed on attempt 1 |
| Post-merge `50832370800` | `67c201d` | All 6 jobs passed on attempt 1 |

Post-merge results: Mobile 1,092 passed in 43 suites; Web 858 passed in 48 files; API unit tests 1,092 passed and 199 skipped; every mandatory PostgreSQL and Redis gate passed; the DB-07 guard passed 112/112 on each of PostgreSQL 16, 17 and 18.

### Deployment

Render deployed `dormiostay-web` automatically from the merge (GitHub deployment `8730702802`, success at 2026-12-21 15:21:49 UTC). No `dormiostay-api` deployment was recorded for this merge. **The hosted site was not live-checked.** `AUTH_ENDPOINTS_ENABLED` is `'false'` in `render.yaml`, so the visit endpoints are not mounted there. No mobile build was distributed, and no hosted migration or grant was applied as part of T-30M.

The ticket is closed for implementation, merge and CI. It is not released: every gate in §5 remains open.
