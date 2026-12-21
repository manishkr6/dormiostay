# T-30 Verification Report — Visit request screens (Web)

**Status:** Final independent technical acceptance granted (2026-12-21, including §3d announcement privacy correction). Verified: 858 Web tests in 48 files, 293 T-30 focused tests, real API compatibility across all 15 legal paths, and 34/34 browser verification (with documented qualifications in §4). Owner visual approval granted on 2026-12-21, from the existing browser verification screenshots. The owner authorized publication and merged the pull request. **Merged and closed on 2026-12-21** by PR #59, with successful post-merge CI (§9). Not released: the gates in §9 remain open.
**Branch:** `feat/t30-visit-screens`, from `main` at `0f17b8ec4f2bada08bd3d2851cd92d93e86af32f`. **Date:** 2026-12-20.

## 1. Scope

Web only. The T-29 API, database, grants, dependencies, configuration, CI and mobile app are unchanged. T-30M and T-31 are not started.

Owner decisions applied: branded placeholder thumbnail (D1); T-29 state machine, with "Request again" as a link only (D2); one-tap Accept, dialogs for Reject and Suggest another time (D3); no 8 AM–8 PM limit (D4); pending T-21M and checklist edits preserved (D5, see §7).

## 2. Criteria

| Requirement | Source | Evidence |
| --- | --- | --- |
| All times display in IST | `apps/visits.ts` | Rule tests in four device time zones; browser run with the tenant's device in Los Angeles, checked against the stored UTC value |
| Unverified users get an explanation and a resend | `RequestVisitDialog.tsx` | Page test and browser run; no visit request sent |
| The full flow works on a phone | All new screens | Browser run at 360 × 780: guest, sign-in, request, suggested time, confirmation, completion, cancellation. Emulated phone, not a physical one |
| Modal, or bottom sheet on phones; room and message | `RequestVisitDialog.tsx` | Page tests, screenshots |
| Tenant Visits with badges and actions | `TenantVisitsPage.tsx`, `VisitCard.tsx` | Every status tested |
| Owner Visits, pending first, one-tap actions, note | `OwnerVisitsPage.tsx` | Every status tested; old pending requests beyond the first page are listed first |
| Empty states; optimistic updates with rollback | `VisitsPageFrame.tsx`, `visits-session.ts` | Page and session tests |

## 3. Safeguards tested

Tests use the real router, auth provider and API client over a controlled transport.

- Duplicate taps, request bodies and CSRF headers; 401, 403, 404, 409, 422, 429, 5xx, offline, dropped connections and unusable successes.
- Uncertain requests and actions stay locked through ordinary refreshes and failed checks. The explicit check reads every page.
- Older reads and slower answers do not undo newer states. Contradictory identities, statuses, times and phone disclosures are rejected.
- Sign-out, account change, same-account sign-in and refused access drop all visit data and ignore late answers.
- Phone numbers and hidden-listing details, including during unconfirmed changes and after failed refreshes.
- Dashboard counts after an action.

**Deliberate breakage, first round (historical, reported by the implementer).** 19 safeguards were broken and 18 reported as detected. The report called the 19th, immediate session disposal at sign-out, redundant. **That was wrong.** The second signal arrives only after the server has answered, so without immediate disposal visits and drafts stayed in memory while sign-out was in progress. The independent review established this; the old test missed it because it compared with empty objects in a way that accepts any content.

**Deliberate breakage, second round (F1–F5).** 33 of 33 detected, run by the implementer (output in `mutations.log`). The final round is in §3b.

## 3a. Corrections after the independent review

The F1–F4 regressions were written first and failed against the reviewed code: 15 failures, in `f1f5-failing-first.log`. More were added during the correction. F5 concerned the test and the report, not the behaviour.

| Finding | Correction | Regression |
| --- | --- | --- |
| F1 delayed answers restored hidden details | An answer to a write never shows more of the listing or phone than newer reads do, whatever its status. This also covers a new visit to a stay that another visit shows as hidden, and older overlapping reads. Only a later read can restore details | Tenant page test on text and `tel:` links; four session tests |
| F2 contradictory successes accepted | Every create and action answer is compared with the latest known record: identity, times, notes, completion and history (`couldVisitFollow` in `apps/visits.ts`). A contradiction keeps the cached visit, the input and the lock. A later check no longer reports another person's suggested time as this one saved | Both reproduced cases, and three further contradictions |
| F3 shrinking list reported as complete | A scan is complete only if every page gave the same total, no visit came twice and all were listed. Otherwise it restarts once, then is reported as incomplete: a notice, and no count | 101-visit case; a list that never settles; Owner page |
| F4 approval not checked again | Approval is read before Refresh, Load more, a retry after refusal and status checks, and each time the page opens. A newer check cancels an older one and ignores its answer | Refresh, late answer, status check, cached approval, failed check; browser run |
| F5 sign-out test proved nothing | The test first proves that visits, a phone number, drafts and an uncertain write are present, then requires the exact empty state while sign-out is unanswered. The disposal code is unchanged | Fails when immediate disposal is removed |

## 3b. Remaining F2 corrections: room identity and visit history

The independent re-verification found that a success could still give a roomless visit a room, or rewrite the note of an existing history event.

**Contract.** The T-29 trigger forbids changing a visit's room. The foreign key is `ON DELETE SET NULL` and the API may return no room, so a reference can disappear but never appear or change. Today rooms are only deactivated and the trigger blocks clearing, so removal is allowed here as a possibility of the contract, not as something the API currently does. History events are only ever added, one per status change.

**Correction.** One rule, `couldVisitFollow` in `apps/visits.ts`, decides whether one answer can be a later state of another. Every comparison of two answers now uses it.

- **Room.** No room to a room, and one room to another, are refused. A room to no room is allowed. A slower answer cannot bring a removed room back.
- **History.** An event must keep its identity, actor, actor role, action, transition, note, scheduled time and event time. Times are compared as instants, identifiers without regard to case, and order does not matter. Equal statuses must have equally long histories. An answer that repeats an event is refused.
- **Where.** Action answers, against both the record the action started from and the latest one; creation answers; overlapping and later reads; the check of an uncertain request, which also finds it if its room has been removed since.
- **On a contradiction.** The cached visit, the input and the lock stay, nothing is announced as saved, the status check stays available and nothing is sent again. A contradictory read is refused as a whole. If the server keeps contradicting the record already loaded, the lock stays until the page is reloaded.

**Regressions.** The finished tests were run against the previous candidate and then against the correction.

| `visits-session.test.ts` and `OwnerVisitsPage.test.tsx` | Failed | Passed |
| --- | --- | --- |
| Previous candidate (`f2/before.log`) | 17 | 55 |
| Corrected (`f2/after.log`) | 0 | 72 |

The 17 include the three reported contradictions and two on the rendered Owner page. The new tests that also pass on the previous candidate are positive controls or cases that were already protected. One earlier F2 test was adjusted: its simulated read rewrote a cached event, and is now refused before the point the test is about.

**Deliberate breakage, final round.** 49 of 49 detected (`f2/mutations.log`), run by the implementer and not independently verified. A first pass detected 47; the two gaps led to two more tests.

**Files changed by this correction.** `apps/visits.ts`, `apps/web/src/lib/visits-api.ts`, `apps/web/src/lib/visits-rules.test.ts`, `apps/web/src/lib/visits-session.test.ts`, `apps/web/src/lib/visits-session.ts`, `apps/web/src/pages/owner/OwnerVisitsPage.test.tsx`, and this report.

## 3c. F2 history validation: F2-A, F2-B, F2-C

The re-verification found that an empty history erased known facts, that a second creation under another id was accepted, and that changes smaller than a millisecond were not seen.

**Contract.** Taken from migration `0011_visits.py`, `visit_service.py`, `visit_repo.py` and `schemas/visit.py`. "Before" describes the check in the previous candidate.

| Invariant | Backend source | Before | Now |
| --- | --- | --- | --- |
| A visible visit has its whole history. `events: []` occurs only for a tenant whose listing is hidden, together with no name, slug, room type or phone | RLS on `visit_events` and `properties`; owners always see their own listing | Missing | Enforced for both roles |
| Exactly one creation: tenant, `create`, no earlier status, to `pending`; its note is the message and its time is the visit's `created_at` | `record_visit_event` on insert; both times are `now()` in one transaction | Missing | Enforced |
| One event per status change, only along legal transitions; no status recurs, and final statuses end the history | `record_visit_event`, `protect_visit_columns`, `_TRANSITIONS` | Incomplete: unique ids only | The events must form one connected, legal path |
| The last event leads to the current status | Trigger, same transaction | Incomplete: any event could match | Enforced |
| Action, role and transition belong together; tenant steps are by this tenant, owner steps by one owner who is not the tenant | Trigger CASE on status; caller identity; immutable `owner_id` | Missing | Enforced; an owner must be the signed-in one |
| `scheduled_datetime` is the suggested time from the suggestion on, otherwise the requested time; never null | `COALESCE` of both in the trigger, although the column is nullable | Missing | Enforced |
| The owner note is the last note an owner step recorded; tenant steps never change it; a pending visit has none | Service and trigger | Incomplete | Enforced, also while history is hidden |
| Events are never changed or removed | Append-only; trigger writer only | Reusable, but bypassed by an empty history | Compared with everything accepted earlier |
| Times have microseconds and any offset | `timestamptz`, ISO 8601 output | Incomplete: milliseconds | Exact |
| Several steps between two answers; events in any array order | Contract | Reusable | Kept |
| Order of event times | Not guaranteed: `now()` is taken before the row is locked | Not checked | Deliberately not required |

**F2-A.** An empty history in a visible answer is refused. The session keeps, apart from what pages can see, the first accepted answer for each status of a visit, without its listing's name, link, phone or the student's name. Every answer (read, action, creation or check) must be a later state of each, or an earlier one where the requests overlapped. Hiding a listing therefore removes its history from the page but not from the comparison, and history that returns must contain what was known before and every status and owner note seen meanwhile. These records are never returned to pages or used to fill them, and are dropped on sign-out, account change and refusal of access.

**F2-B.** `parseVisit` accepts a visible history only if it is the one the database would have written, as in the table. A successful action must also end with this person's own step and the note that was sent.

**F2-C.** `isSameInstant` compares the whole second and the fraction as written, so one microsecond counts, while other offsets and trailing zeros do not. Every equality check of visit times uses it. Unreal dates such as 31 February are now refused. Due times and display order still use milliseconds: the server decides the first, and neither compares identities.

**Regressions.** The same 280 tests, with identical names, were run on both versions.

| `visits-rules`, `visits-session`, Owner and Tenant page tests | Failed | Passed |
| --- | --- | --- |
| Previous candidate (`f2h/before.log`) | 60 | 220 |
| Corrected (`f2h/after.log`) | 0 | 280 |

The 60 include every reported example, two of them on the rendered Owner page. Tests that pass on both are positive controls or existing protection. The tests' simulated server used to invent impossible histories; it now writes what the trigger writes, and the older tests that relied on such histories were rewritten with possible ones.

**Positive controls.** All 15 legal paths, in both array orders and for both roles; several steps at once; hiding and restoring with the same or further history; equal times in other offsets or with trailing zeros; event times out of order; a new sign-in without old comparisons.

**Real API.** The same 15 paths were run through the real FastAPI application on disposable PostgreSQL, with the listing then hidden and restored. All 187 answers are accepted, in order, by the client rules. The API returned six fractional digits throughout. Variants of every visible answer with an empty history, a second creation or a time one microsecond off are refused (`tools/capture.py`, `tools/real-answers.test.ts`).

**Deliberate breakage.** 92 of 93 detected (`f2h/mutations.log`), run by the implementer and not independently verified. The other is equivalent: without the branch check in `historyPath`, an extra event still cannot be placed and the history is refused. A first pass left 19 undetected and led to 24 more tests.

**Files changed by this correction.** `apps/visits.ts`, `apps/web/src/lib/visits-api.ts`, `apps/web/src/lib/visits-rules.test.ts`, `apps/web/src/lib/visits-session.test.ts`, `apps/web/src/lib/visits-session.ts`, `apps/web/src/pages/owner/OwnerVisitsPage.test.tsx`, `apps/web/src/pages/tenant/TenantVisits.test.tsx`, `apps/web/src/test-utils/visit-harness.tsx`, `docs/Frontend Specification Document.md`, and this report.

## 3d. Accessibility announcement privacy

**Finding.** The "Visit updates" live region kept its text, such as "Stay 1. Saved. Status: Confirmed.", after a later answer hid the stay or changed the visit. It survived the remount of a same-session check.

**Correction**, in `visits-session.ts` only. An announcement now records the visit, status and stay name it speaks about. Every change to the known visits checks it, in the same update, and empties it when:

- the visit has another status; or
- the named stay is concealed, by its own visit or by a later answer about another visit to the same stay.

Nothing new is announced in its place, and an emptied announcement does not return if the stay becomes visible again. An announcement still true stays, whatever happens to other visits. There are two writers: saved or checked actions, which name the stay only if it is not concealed, and sent requests, which name no stay and last until the visit moves on. Sign-out, account change and refused access still drop everything.

**Regressions.** The same 293 tests, with identical names, on both versions:

| Version | Failed | Passed |
| --- | --- | --- |
| Previous candidate (`a11y/before.log`) | 6 | 287 |
| Corrected (`a11y/after.log`) | 0 | 293 |

Three of the six are rendered: hidden, later status, and both, each followed by a remount whose live region is checked to be a new element. They read the live region itself, not the card. The 13 new tests also cover a valid announcement kept through unrelated changes, late reads and late answers, sign-out and refused access. An older sign-out assertion compared the region with an empty string, which any text passes; it now requires an empty region.

**Deliberate breakage.** 9 of 9 detected (`a11y/probes.log`), run by the implementer. A first pass detected 8 and led to one more test.

API, PostgreSQL, browser and earlier breakage evidence is reused: the correction changes no request, answer check or layout. These are checks of the accessible DOM. No spoken screen reader was used.

**Files changed by this correction.** `apps/web/src/lib/visits-session.test.ts`, `apps/web/src/lib/visits-session.ts`, `apps/web/src/pages/tenant/TenantVisits.test.tsx`, and this report.

## 4. Results

| Check | Result |
| --- | --- |
| Full Web suite | 858 passed in 48 files, natural exit 0, no skips (845 after §3c, 730 after §3b, 704 after F1–F5, 686 before them, 565 in 44 files before this ticket) |
| Typecheck, lint, formatting, `git diff --check` | Clean. `npm run format:check` was repeated before publication: exit 0. Prettier exits nonzero only if the unrelated, untracked `Icon\r` file is named explicitly, because it has no parser for it; that file is not published. `docs/` is excluded by `.prettierignore` |
| Repeated test identities in the full suite | None in 858 |
| T-30 test files | 293 passed: rules 125, session 72, Owner page 32, Tenant page 64 |
| Browser run, production build, real API, disposable PostgreSQL at `0012_owner_availability` | 34 of 34, repeated after the F1–F5 corrections after §3b and after §3c; not repeated for §3d |

The browser run used separate signed-in sessions for two students, an unverified student and an owner, with the CI migrations and grants. Two of its 34 entries ("sign-in returns the guest to the same stay", "no page reached a provider") are recorded once the preceding step succeeds or from the request log, not as separate assertions. Its only external requests were for Google Fonts, and they were blocked, so screenshots show fallback fonts. Email delivery was not exercised.

Two early browser attempts were discarded: they loaded pages from an unrelated development server already using port 5173. The run was moved to private ports, and that server was left running. The screenshots also led to two layout fixes (page spacing, and markers on expandable sections); the full run was repeated afterwards.

The full run was repeated after the corrections because every journey uses the corrected session code. It was repeated after §3b and §3c to confirm that the stricter checks accept the real API's answers. F1 and F2 depend on exact response order and are covered by tests with controlled transport, not by the browser run.

The disposable database was dropped, and the cluster's databases and roles match the earlier snapshot. The earlier statement that Docker had been returned to its stopped state was wrong: it had hung while quitting. That instance was ended and restarted for this run, and Docker is now fully stopped. Evidence is in the ignored folder `.agents/t30-evidence/`.

## 5. Limitations

- A check that finds an unchanged visit releases it. If the lost request reaches the server even later, a second attempt is refused by the state machine or by the one-active-visit rule, and the page then shows the real status.
- The API lists at most 5,100 visits per account. Beyond that, a lost request for a visit that cannot be listed stays locked.
- The API pages by offset. A change that leaves every page's total the same cannot be seen, so a complete scan is a consistency check, not a snapshot.
- Approval is confirmed just before visits are read, not in the same transaction. The list refresh that follows a saved action does not ask again, because the API checks approval for the action itself.
- When a lost action was saved and the other person then changed the visit again, the check shows the right status but can say that the action was not applied. The independent review classified this as a non-blocking follow-up; it is not changed.
- A write answer is not read from one database snapshot. If a listing is hidden or restored between its queries, the answer can mix both states. It is then treated as unconfirmed, and the next check, which does use one snapshot, settles it.
- If the server keeps contradicting what it said earlier about a visit, the visit list cannot refresh and that visit stays locked until the page is reloaded.
- There is no live update. Pages refresh when opened, after an action, or with Refresh.
- The daily limit is enforced by the server and counts refused duplicates too. It was tested with a controlled 429, not against Redis.

## 6. Open gates

CI, merge and post-merge CI are complete (§9). Still open: physical phones, Safari and Firefox; spoken screen readers; hosted migrations and grants (DB-02, DB-06/DB-07); `AUTH-02` activation. Visit notifications belong to T-31.

## 7. Files

SHA-256 of every T-30 file except this report is in §8. Files changed by the last correction are listed in §3d. Three paths are not part of T-30: `docs/T-21M Verification Report.md` (the owner's edit, untouched), the owner's edits inside `docs/Operational Readiness Checklist.md`, both published in a separate commit of the same pull request, and `Icon\r`.

The checklist therefore holds two sets of changes. The T-30 change is only the section "T-30 Visit request screens (Web)". Removing it gives the owner's pending version exactly, SHA-256 `e6fde805022c4d21aebb024fc803c11b48c790623d0b283f39692fafb7fd2ec4`.

## 8. Fingerprints

### Accepted candidate (historical evidence)

All 26 implementation/test files and 3 documentation files below were independently accepted, with report SHA-256 `817c852a00aea20ed7f510ae9f2ed43fd5e3a03eda8923db4ddf9ca79e75e2ea`:

```text
ea51cf5534169103ed5bbb885c799fbe58d9ec898b8b9264d9512f58db154e43  apps/visits.ts
2573d6dde558a4f1f2d111d7302a23c0970a095ceae02892c7260e13623bb3b2  apps/web/src/app/router.tsx
8a05afa226d219f32aeb061ab4df9fcbe9b27aee79e6dd70ab55190e6641786f  apps/web/src/components/navigation/PublicDiscoveryHeader.tsx
0e738ff0c52eee014ed39c35f0a80f5b3da634e657a8b880e6f08a6667a5bb51  apps/web/src/components/visits/RequestVisitDialog.tsx
bed7e5b1772657a934b6d743430be32a712e0665b4ae0fd8c54604187c6d56bb  apps/web/src/components/visits/VisitActionDialog.tsx
785cba9ac30857e5b12389c65c55ab8810be574f42a9cc5c837227c59c9f2b17  apps/web/src/components/visits/VisitCard.tsx
79feb80042b31e3cccc354c87bbc1a4cdb10b84194d74f17c11f91aef0ff72d0  apps/web/src/components/visits/VisitDateTimeFields.tsx
a9119f43c9631ffad3d31a586182da0ced39c11b4a67ea165202235be9cee064  apps/web/src/components/visits/VisitStatusBadge.tsx
e63d42cca76438633db4a6c281a578b9bb665f8134cd2fb6d367c1431f988aa3  apps/web/src/components/visits/VisitsPageFrame.tsx
b87c70ed1d4db58a76dba704c46cdb9980964943ca13e2ff30ec621929003f5f  apps/web/src/components/visits/VisitsSessionGuard.tsx
908cec9869e8e18d925f864d864e17848304012c2413ae8d87a1e6e41d6297ae  apps/web/src/components/visits/visit-status.ts
084a3d89d089adba18bf1965a4c12b5c9245a1b93d17844d0258f13e27929dff  apps/web/src/layouts/LayoutFrame.tsx
b27f0d8d0a458377d1ee56cf68aae6672cfa1e8a66de4504d24a32e5053cad93  apps/web/src/lib/auth-api.ts
30f9c77dcc3ddad55232a7463ba031451f570f70cc6d58640abb8161ebe97636  apps/web/src/lib/auth-integration.test.tsx
25c65c42c29e30f6a4b3d788e25510cfd7c0fafa30484fed63161bec70d47bfd  apps/web/src/lib/visit-form.ts
e705293f98cc480586a4fa61ed600fe456b81b10e5ae3afadc04ad233387e2dd  apps/web/src/lib/visits-api.ts
73832f4c7fd982958763a4623e71ef601db8c4c04de472d63834e405ca739299  apps/web/src/lib/visits-rules.test.ts
ca217f5891bae20e68185991b4cc4feb30599113e59ac7a13d158f5c43fbe8d1  apps/web/src/lib/visits-session.test.ts
8021db32cefff8e7516930351d4a278df779833ab8f56700a05632646d49abf4  apps/web/src/lib/visits-session.ts
68304c62db05c61cc2dc46dbcf597bf47961cfeaa2be9b8d330a8dc08736f564  apps/web/src/pages/owner/OwnerDashboardPage.tsx
c58b95af794ed0703c01f52fd6af02a208d5f79cefd6db61de3bafe5b58d877f  apps/web/src/pages/owner/OwnerVisitsPage.test.tsx
a3adca9f33089f4f3826b9642e7262954d4e6b05e5cdc24f13951b736e72ca59  apps/web/src/pages/owner/OwnerVisitsPage.tsx
090316d132287b35d26c5338fd38efe73da60f2875497e165bd0b3338e76da50  apps/web/src/pages/public/PropertyDetailPage.tsx
a5fcf472da978ec48974b5dc2723dda152bf154f709d506bb8349e9bf0b1e796  apps/web/src/pages/tenant/TenantVisits.test.tsx
2a93f826d32752740c7056f4523e35ee21cd8421c214e153b2dec58e0bdd781a  apps/web/src/pages/tenant/TenantVisitsPage.tsx
6c91df1e6575bbc0a988b9f47fb967cc4efc8498233ffb235b3bb78464a4ae44  apps/web/src/test-utils/visit-harness.tsx
6750f6d2984806bb4c2021bf550a352fa51335a8c42d1d1b84d1c19ede3396ad  docs/Feature Ticket List.md
f3e2a9a73fbfd3ca6ce12d7a80bf417fddc64e7092bbc7374cc92f8abfde897f  docs/Frontend Specification Document.md
35637309ac9ce3d93495939de2fe1cec3a105225f1a3d44aaee3498a7b49b383  docs/Operational Readiness Checklist.md
```

### Updated documentation-only reconciliation (publication preparation)

The 26 implementation/test files and `docs/Frontend Specification Document.md` above remain unchanged. Only these documentation files were updated after acceptance to record final independent technical acceptance and publication readiness:

```text
f67f4bc2fec2274a8b7bd94aba05376446e4414c81d6249da90741a59b58f6ab  docs/Feature Ticket List.md
6abcf6f751a314ea36907f5a6e79ae13223ea3540bd50575b3a476845c474a9c  docs/Operational Readiness Checklist.md
```

The report itself had SHA-256 `d1b485aac31efde6df2882858878e2fcbf229a35e87989c91ee054e31ecb0a52` at that point.

### Publication candidate (owner visual approval recorded; the revision merged by PR #59)

Only this report and the two files below changed again, to record the owner's visual approval, the publication authorization and the expected deployment. The 26 implementation/test files and `docs/Frontend Specification Document.md` still match the accepted candidate.

```text
3f59ab5c6beef2d53c3801297a5f0538d3909ec8c1b7378b0524a863eff1dc58  docs/Feature Ticket List.md
e6b3928bea825457f947fc5d6b7b69262531c4d41619e610b50a0646017a1c64  docs/Operational Readiness Checklist.md
```

These are the published versions. The closure recorded in §9 changes both files and this report again.

## 9. Publication and closure

Recorded on 2026-12-21. This closure changes documentation only. §1 to §5 stay as dated evidence.

| Item | Value |
| --- | --- |
| Pull request | #59, from `feat/t30-visit-screens`, merged by the owner at 2026-12-21 05:13:38 UTC |
| Commits | `ae5eff7f10c2cb5579e6eb8f4997e319083f7648` (T-21M closure and DB-07 prerequisites, 2 files) and `1c641ffd43b3d8a934cf31b41aab89fd24bb2867` (T-30, 30 files); 31 unique paths |
| Merge | `08d3280e750f4274c8069c375180bcc78efe4677`, parents `0f17b8ec4f2bada08bd3d2851cd92d93e86af32f` and `1c641ffd43b3d8a934cf31b41aab89fd24bb2867`. Its tree `a9bad56616a72a2327eec58614f1e0050cbeddec` is identical to that of the head commit |
| Report as published | SHA-256 `bd43fa39590153b5e93c0daed8fa149ccee8bf60c9fd014cabf6cbf22455e5f7` |

### CI

| Run | Revision | Result |
| --- | --- | --- |
| Push `50731024072` | `1c641ff` | Passed on attempt 1 |
| Pull request `50731031444` | `1c641ff` | Passed on attempt 2. One API unit test failed on attempt 1. The owner authorized running only that job again, without code changes |
| Post-merge `50733585061` | `08d3280` | Passed on attempt 1 |

Post-merge results: API unit tests 1,092 passed and 199 skipped; Web 858 passed in 48 files; Mobile 1,064 passed in 41 suites; all 24 mandatory PostgreSQL checks (82 tests, including T-29 10/10 and T-23 13/13) and all 4 Redis checks (10 tests) passed; the DB-07 guard passed 112/112 on each of PostgreSQL 16, 17 and 18.

The test that failed is `test_astra_sigint_blocker_single_sigint_blocked_worker_reports_critical_uncertainty`. It exceeded its own 3-second limit. T-30 changes neither the test nor the script it runs, and earlier failures are recorded in `docs/T-23M Verification Report.md` §20. It was also reproduced locally, once in 541 runs. The cause is not proven and is not fixed. It is tracked as **OPS-07** in the readiness checklist, to be resolved before any further real staging provisioning.

### Deployment

Render deployed `dormiostay-web` automatically from the merge (GitHub deployment `8718084173`, success at 2026-12-21 05:14:37 UTC). No `dormiostay-api` deployment was recorded for this merge, because `apps/api` did not change. **The hosted site was not live-checked:** no hosted endpoint was called and no live setting was read. `AUTH_ENDPOINTS_ENABLED` is `'false'` in `render.yaml`, so the visit screens cannot be used there yet. No hosted migration or grant was applied as part of T-30.

### Open release gates

The ticket is closed for implementation, merge and CI. It is not released. These remain pending:

- physical phones, Safari and Firefox, and spoken screen readers;
- a live check of the hosted site;
- hosted migrations, including `0011_visits` and `0012_owner_availability` (DB-02), and runtime grants (DB-06, DB-07);
- AUTH-02 activation.

Visit emails and notifications belong to T-31. The native companion is T-30M.
