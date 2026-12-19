# T-23 Verification Report — Owner Dashboard and Availability Updates

**Date:** 2026-12-19<br>
**Branch:** `feat/t23-owner-dashboard`, based on `main` / `origin/main` `3c4873be8c2d3eb351ef285eebe9cb5c685fbc93` (PR #52 merge).<br>
**Status:** FINAL INDEPENDENT TECHNICAL ACCEPTANCE COMPLETE — OWNER VISUAL APPROVAL GRANTED — AUTHORIZED FOR COMMIT, PUSH, AND PR CREATION (DO NOT MERGE YET). Not merged, not formally closed, and not production-ready; hosted migration `0012`, runtime privilege verification, `AUTH-02` activation, physical-device/spoken accessibility checks, and `T-23M` remain open.

---

## 1. Approved Decisions (T23-D1–D7)

- **T23-D1 (Enquiries):** `GET /api/v1/owner/dashboard` returns `enquiries: { supported: false, count: null, label: "Enquiries (coming in T-40)" }`. The Web UI renders an honest unavailable state (`Not yet enabled`), never `0`.
- **T23-D2 (Editable property statuses):** `PATCH /api/v1/owner/rooms/{room_id}/availability` permits availability-only updates on active rooms belonging to eligible Owners for `draft`, `changes_requested`, and `approved` listings; rejects `pending_review` (`409 PROPERTY_UNDER_REVIEW`) and `rejected` / `suspended` / `archived` (`409 PROPERTY_LOCKED`).
- **T23-D3 (Concurrency):** Uses `room_configurations.updated_at` via required timezone-aware `expected_updated_at`. PostgreSQL stamps `v_server_now := GREATEST(clock_timestamp(), v_room_updated_at + interval '1 microsecond')` on every update or unchanged-value confirmation, strictly advancing `room_configurations.updated_at` and invalidating the prior token (`409 STALE_AVAILABILITY_STATE`).
- **T23-D4 (Freshness):** An `approved` listing is stale when `last_availability_update_at` is `NULL` or strictly older than 14 days in UTC (`last_availability_update_at < now - 14 days`). Never-updated live listings are distinguished from >14-day listings in the UI.
- **T23-D5 (Confirmation & audit):** Unchanged-value confirmations (`Confirm still accurate`) renew `last_availability_update_at` and `room_configurations.updated_at` and write one `audit_logs` row (`room.availability_updated`). Failed or rolled-back operations leave zero audit or timestamp changes.
- **T23-D6 (Migration & grants):** Added `0012_owner_availability` after `0011_visits`. Existing migrations were untouched and **zero** new `dormiostay_app` grants were added.
- **T23-D7 (Admin scope):** Existing Admin permissions and behavior are preserved untouched; no Admin availability endpoints or UI were added.

---

## 2. Implemented API Contracts

Both routes are mounted only when `AUTH_ENDPOINTS_ENABLED=true` (`404` and absent from OpenAPI otherwise), enforce `reject_ambiguous_credentials`, `require_role("owner")`, `require_verified`, live `is_owner_approved` inside PostgreSQL, and `Cache-Control: private, no-store` on all responses and errors ([request_id.py](../apps/api/app/core/request_id.py), [owner_dashboard.py](../apps/api/app/api/v1/owner_dashboard.py)).

- **`GET /api/v1/owner/dashboard?limit=50&offset=0[&property_id=<uuid>]`:** Runs in `verified_read_snapshot(session_factory, owner.id, "owner")` (`REPEATABLE READ, READ ONLY`). Returns `listing_counts` (independent of pagination), `pending_visit_requests_count` (from T-29 `visits`), `enquiries`, `stale_threshold_days: 14`, `needs_attention` (`stale_availability`, `pending_visits`, `changes_requested`, bounded to 25 each), `properties` (with batched active `rooms` and `pending_visit_count`, zero N+1), `total_properties`, `limit`, and `offset`. The optional `property_id` (added for WEB-5) narrows `properties`/`total_properties` to one own listing; a foreign or unknown id returns none.
- **`PATCH /api/v1/owner/rooms/{room_id}/availability`:** Protected by `verify_csrf` (Web Origin + `X-CSRF-Token`, or cookie-free HTTPS `Authorization: Bearer`). Validates strict integer `available_beds >= 0` (`<= room.total_beds`, `422 INVALID_BED_COUNT`) and timezone-aware `expected_updated_at`. Uniform `404 ROOM_NOT_FOUND` for unknown, cross-owner, or inactive rooms, whatever the listing status.

---

## 3. Migration, RLS, Trigger, Audit, and Concurrency Design

- **Migration `0012_owner_availability` ([`0012_owner_availability.py`](../apps/api/alembic/versions/0012_owner_availability.py)):**
  - Creates `public.dormiostay_apply_room_availability()` (`SECURITY INVOKER`, `SET search_path = pg_catalog`, `REVOKE ALL ... FROM PUBLIC`) and trigger `apply_room_availability` (`AFTER INSERT ON public.audit_logs FOR EACH ROW WHEN (NEW.action = 'room.availability_updated' AND NEW.target_type = 'room_configuration')`).
  - Requires `app.role = 'system'`, `app.user_id = ''`, and the exact transaction-local binding `app.availability_update = '<actor_id>/<room_id>/<event_id>'`, which is consumed at once. It stays in the system context throughout, so there is no identity to restore inside the trigger; the repository restores the Owner identity afterwards.
  - Requires `after` to be exactly `{property_id: string, available_beds: non-negative integer}`, `reason` to be null, and `before` to equal the locked current row (`property_id`, `available_beds`, `total_beds`, microsecond UTC `expected_updated_at`).
  - Takes the locks itself and only then validates: moderation advisory lock, Owner lifecycle advisory lock, property row, `users` and `host_applications` rows (`FOR SHARE`), room row. All but the two account rows are non-blocking (`55P03`), following `dormiostay_lock_editable_parent` in `0007`: the new audit row already holds a foreign-key lock on the actor, so waiting for a lifecycle lock could deadlock with a suspension. On the API path the first three locks are already held, so these requests are re-entrant.
  - Denials: `42501` unbound; `23514` invalid payload, changed prerequisites or stale snapshot; `55P03` lock held.
  - Preserves all `0007_property_moderation` protections: direct `owner` SQL on `approved` `room_configurations` affects 0 rows (RLS), direct `owner` SQL on `approved` `properties` raises `42501`, and unbound `audit_logs` inserts raise `42501`.
- **Lock order (same as T-22):** `acquire_property_moderation_lock(property_id)` -> `acquire_owner_application_lock(owner_id)` -> `Property FOR UPDATE` -> `get_owned_active_room` -> bound audit insert.
- **Trust boundary (DB-2):** the binding correlates one operation with one audit row inside FastAPI's trusted transaction identity. It does not authenticate the database user: code that controls arbitrary SQL as `dormiostay_app` can set the system context, as it already could before T-23. No new architecture was added for that.
- **Separate wizard path:** in `draft` and `changes_requested`, the T-18 property wizard may still edit beds directly. That is an ordinary listing edit: it writes no `room.availability_updated` event, and it supersedes older availability tokens. On `approved` listings only the audited T-23 operation can change beds (`test_t23_12`).
- **Grants:** Zero new grants; reuses existing `dormiostay_app` privileges.

---

## 4. Independent Review Findings and Corrections

The complete independent review (verdict: CHANGES REQUIRED) is kept in `.agents/t23-evidence/review/independent-review.md`. Before any change, the 21-path candidate matched its payload `ae25bed8…a8d3`, report `54aecd9a…b4b37d5` and full `521ff127…6ec22` fingerprints, and was saved restorably in `checkpoint/pre-corrections/`. Evidence paths below are relative to `.agents/t23-evidence/` (git-ignored, outside the publication candidate).

| Finding | Correction | Before | After |
| --- | --- | --- | --- |
| **DB-1** trigger did not establish locks; loose metadata; no email check | Migration `0012` (unreleased) takes the shared locks, re-validates live state, and requires exact metadata and a verified email | `before/probe-db.txt`: bound writes **ACCEPTED** while the moderation lock, the lifecycle lock, an uncommitted suspension or an uncommitted application rejection was held elsewhere; also with extra metadata, a free-text reason and an unverified Owner | `after/probe-db.txt`: each is denied with its SQLSTATE or waits for the holder; `test_t23_07`, `test_t23_08` |
| **DB-2** identity versus authorization boundary | Documented above and in the migration; wizard path distinguished | Review observation | `test_t23_12` |
| **DB-3** weak denial evidence | Every denial asserts SQLSTATE **and** message on the operation itself, then compares the complete persisted rows in an independent transaction | Any `DBAPIError` passed | `test_t23_01`, `_07`, `_08`, `_12` |
| **API-1** nested queries not Owner-correlated | Room and visit queries join `properties` on `owner_id` | `before/probe-db.txt`: 1 foreign room returned for a foreign listing id | 0 returned; `test_t23_02` also walks every page for two Owners |
| **API-2** inactive room leaked listing status | Activity is checked in the lookup and before listing status | `before/t23-pg-fail-before.txt`: `409 PROPERTY_UNDER_REVIEW` | One identical 404 for inactive rooms in all 7 statuses, foreign and unknown rooms; `test_t23_03` |
| Endpoint regressions | Missing, invalid and mixed credentials, invalid CSRF (missing, malformed, another session's), wrong Origin, tenant, unapproved, unverified, archived; each compares persisted state and audits | Not covered | `test_t23_03`, `test_t23_11` |
| **CON-1** no proven contention | Holder keeps the real lock, `pg_blocking_pids` shows each competitor waiting on it, bounded waits, deliberate release, drained cleanup, application engine disposed | Not proven (see note 1) | `test_t23_04`, `after/t23-contention.txt` |
| **CON-2** sequential "races" | The real T-22 listing suspension and T-17 Owner suspension run against an update, in both orders | Not proven (see note 1) | `test_t23_05` |
| **CON-3** atomicity and confirmation | Strict token advance (including a token ahead of the clock), superseded token refused, exact audit rows; failures injected in application, SQL and mid-trigger | Not covered | `test_t23_09`, `test_t23_10`, `after/failure-injection.txt` |
| **CON-4** inconclusive search assertion | `location_id` with a location unique to the test, so `total` is the whole result: present, then absent, then present again | `location` was ignored by the API | `test_t23_06` |
| **WEB-1** static identity guard | Session generation (T-28 pattern), captured per write; reworked for R-1/R-2 below | `before/web-fail-before.txt`: late success after same-account re-login was applied | 5 deferred-response tests through the real `AuthProvider` |
| **WEB-2** offline write sent on reconnect | `networkMode: 'always'` plus an explicit connectivity check; nothing is queued | Fails in `before/web-fail-before.txt` | 2 tests: no request after reconnecting |
| **WEB-3** refresh left editing locked | Refresh awaits a real refetch; success unlocks and keeps the draft, failure keeps the lock; extended across remounts by R-1 below | Fails in `before/web-fail-before.txt` | Full failed save → failed refresh → refresh → save sequence |
| **WEB-4** saved notice lost on remount | Notices live outside the editors with one always-mounted live region; editors are keyed by room only | Fails in `before/web-fail-before.txt` | Rendered and announced text checked after refetch and after a forced remount |
| **WEB-5** cold focus, off-page links, subtotals | Focus moves once per navigation when the destination exists; `?property=` opens any own listing; all seven subtotals | Fails in `before/web-fail-before.txt` | 4 tests |
| **CI-1** checker accepted invalid evidence | T-23 joins the existing structural and non-passing checks; other suites unchanged | `before/checker-defects.txt`: both defects **ACCEPTED** | 26 invalid documents and 5 invalid environments rejected in the unit test; 8 tampered copies of the real result rejected in `after/checker-rejection.txt` |
| **DOC-1** malformed hashes | Regenerated by script; every hash is 64 characters | 63 and 47 characters | §8 |

**Note 1.** The original service code already serialized correctly. The new `test_t23_04` and `test_t23_05` pass against it, so CON-1 and CON-2 were missing proof, not wrong behaviour. Likewise `test_t23_01`, `_06`, `_09`, `_10` and `_12` passed before the corrections.

### Additional defects found while correcting

1. **Every Web availability save failed.** `updateRoomAvailability` stringified a body that `apiClient` stringifies again. The real API answers that request `422 VALIDATION_ERROR` (`before/web-encoding-real-api.txt`). Earlier component tests mocked the function, so they could not see it. Fixed, and now tested at the `fetch` level.
2. **Client timeouts did not lock the editor.** It checked `REQUEST_TIMEOUT`; the client emits `TIMEOUT`. Fixed, together with unreadable responses.
3. **The CI upgrade step could not have run.** It used a `postgres` login that the CI service does not have, and no `TEST_DATABASE_NAME`, which the migration guard requires. Fixed, with a unit contract test. The step itself has not run on GitHub yet.
4. **A failed dashboard refetch replaced the listings with an error page**, and an offline cold load showed the "host verification required" message. Loaded listings now stay visible with a notice (unless access was refused), and offline reads fail visibly.

### Fail-before boundaries

- `before/t23-pg-junit-fail-before.xml`: the strengthened tests against the original code gave 5 failed, 7 passed. `test_t23_02` failed on the changed function signature (the leak itself is shown by the probe). `test_t23_11` failed only on a wrong expectation in the new test, since corrected; it revealed no defect.
- `before/web-fail-before.txt`: original Web sources gave 16 failed, 8 passed. With only the request encoding fixed, so that it no longer hid later steps, 17 failed, 7 passed. The `409` banner test fails there only because the Refresh button gained a specific accessible name.

### Re-verification findings R-1 and R-2

The independent re-verification (`review/independent-reverification.md`) closed the database, API, concurrency, checker and fingerprint findings and reproduced two Web defects. The 24-path candidate it reviewed matched payload `88dbc8dd…24091e6`, report `28c90bf5…59d868` and full `8ce5d1b7…d38574`, and is saved in `checkpoint/pre-r1r2/`.

**Root causes**

- **R-1.** The lock for an in-flight or uncertain write was React state inside the editor, and unmounting also ended the authorization generation. A focus check of an unchanged session unmounts the dashboard, so it removed the lock and discarded the write's answer.
- **R-2.** Only the main dashboard query was checked for a 401/403. The selected-listing query kept showing its cached listing and an enabled editor.

**Correction.** `owner-availability-session.ts` (new) holds the writes, saved feedback and access refusal of one Owner authorization, outside React, one per query client.

| Requirement | Behaviour |
| --- | --- |
| Survive remounts | A remounted page continues the same session while the account, its status and the session generation are unchanged, even after a failed session check |
| Unlocking | Every dashboard read and every write settlement takes a number from one counter. A read unlocks a room only if it contains that room, succeeded, and started after the write settled, whether or not the timestamp changed |
| Successful write | Its response is the new state. Older reads still in flight are cancelled first, so they cannot restore the old value |
| Failed read | Keeps the lock, the explanation and the Refresh button |
| No replay | A save is one direct request, refused while the room is unresolved, and never queued |
| Rooms | Each room has its own state |
| Refusal (R-2) | A 401/403 on either read, or on a save, ends the authorization: cached dashboard reads are dropped, content is hidden, outstanding answers are ignored. Approval or the session is re-checked once. The refused read runs again only on Retry or a new page visit. CSRF and Origin refusals concern one request and stay ordinary errors |
| Authorization change | Sign-out, another tab, re-login, another account, status change or lost approval start from a clean state |

`authorization-generation.ts` now tracks the session itself instead of a component's lifetime. `AuthProvider` and its focus check are unchanged.

**Also fixed.** The earlier editor sent two requests when Save was tapped twice in the same moment; now one is sent. A transient failure of the selected-listing read now shows the "couldn't refresh" notice.

**Regressions.** 24 new tests, and one existing test now expects a late answer after a same-session remount to be applied instead of discarded. All use the real `AuthProvider`, API client and query client with held responses; the timeout case stubs the save call itself.

| Required scenario | Tests (in `OwnerDashboardPage.test.tsx`) |
| --- | --- |
| 1. Write, remount, read completes, late commit | `keeps an in-flight write locked across a remount…`; `discards an old read…`; `replaces a first read…` |
| 2. HTTP 500 or timeout, remount, failed read | `keeps an uncertain write (server error / timeout) locked…` |
| 3. Fresh read after settlement unlocks | `unlocks an uncertain write when the remount itself loads fresh state`; `does not let a read that began before the write settled…` |
| 4. Unchanged timestamp | Both tests in row 2 |
| 5. No additional save | Every locked control is tapped and the request count checked; `sends one request for two taps…` |
| 6. Selected listing refused | `conceals cached listings after…` (selected and main reads, 401 and 403) |
| 7. Late responses after refusal | `keeps late reads and writes from restoring refused content` |
| 8. Sign-out, approval loss, switch, re-login | `starts clean after signing back in…`; `never carries a write over to another account`; `shows the same account its listing again…`; existing sign-out and approval tests |

| Evidence in `r1r2/` | Result |
| --- | --- |
| `web-fail-before.txt` (same tests, checkpoint sources) | **20 failed, 28 passed**, exit 1 |
| `web-pass-after.txt` | **48 passed**, exit 0 |
| `guard-mutations.txt` | Each of 10 guards removed in turn; every removal fails at least one test |

Not every fail-before result is a reported defect. The two main-read refusal tests failed only on the new single re-check; the content was already hidden. Five new tests also pass on the old sources and pin behaviour that must stay.

---

## 5. Verification Results and Mandatory Gates

Web results are for the final R-1/R-2 revision. Database and backend results are the accepted evidence from the previous revision. No backend, migration or CI file has changed since (hashes compared with `checkpoint/pre-r1r2/`), so they were not repeated. They were recorded on a database rebuilt from `0001` with the exact CI migrations and grants (`after/migration-chain.txt`).

| Check | Result | Evidence |
| --- | --- | --- |
| T-23 PostgreSQL gate | **12 passed, 0 skipped**, exit 0 | `junit/t23-pg-junit.xml`, `after/t23-pg-gate.txt` |
| T-23 mandatory checker | `T23_PG_CI_ENFORCEMENT_PASSED: total=12, mandatory=12`, exit 0 | `after/t23-checker.txt` |
| Contention tests repeated | 10 of 10 runs passed | `after/concurrency-repeat.txt` |
| Compatibility at `0012` | T-17 1, T-18 1, T-20 1, **T-22 3, T-24 4, T-27 6, T-28 9, T-29 7** passed; every checker exit 0 | `after/compat-at-0012.txt`, `junit/compat-*.xml` |
| `0012` downgrade and re-upgrade | Exit 0 both ways. Downgrade removes exactly one function and one trigger; policies, columns, constraints, indexes and grants keep identical digests. Gate afterwards 12 passed | `after/downgrade-cycle.txt` |
| Mid-trigger failure injection | 4 of 4 fault points: HTTP 500, rows unchanged, 0 audits | `after/failure-injection.txt` |
| Ruff, format, full mypy (CI commands) | Clean; 172 files; exit 0 | `after/backend-static.txt` |
| Full backend suite | **920 passed, 87 skipped**, exit 0 (918/81 before; +2 unit tests, +6 opt-in PostgreSQL skips) | `after/backend-suite-full.txt` |
| Web lint, Prettier, typecheck, build | Exit 0 | `npm run lint && npm run format:check && npm run typecheck && npm run build` |
| Full Web suite | **565 passed across 44 files**, exit 0 (564 at R-1/R-2; +1 responsive header/drawer regression in `App.test.tsx`) | `npm test` |
| Latest independent App regression (`App.test.tsx`) | **18 passed**, exit 0 | `npm test --workspace @dormiostay/web -- src/app/App.test.tsx` |
| Browser verification (Chrome DevTools, synthetic local fixture) | Passed at `1440x900`, `1024x768`, `768x1024`, `390x844`, `360x800` (Owner role): single-row desktop header, mobile drawer workspace navigation, availability Save / Confirm / 500 retry / 409 conflict recovery, empty & error states | Before/after Chrome screenshots |

### Responsive Header Correction (`LayoutFrame.tsx`)

- **Defect:** Authenticated workspace links and `Sign out` were rendered outside `.desktop-nav` and omitted from the mobile `<Drawer>`. At `390x844`, Owner links (`Overview`, `Properties`, `Availability`, `Host application`, `Account`, `Sign out`) stacked inside the sticky header (~280px tall) and obscured `"OWNER STUDIO"`, `"Owner overview"`, and `"Manage properties"`. At `1440x900`, header items wrapped onto a second row. (Pre-existing header structure amplified by T-23's added Owner links.)
- **Correction:** Moved header account actions (`My workspace`, tenant links, `Sign out`/`Sign in`) inside `.desktop-nav` (with `Properties` shown on non-Owner layouts when `role === 'owner'`, since `OwnerLayout` renders all 5 Owner links in its sidebar), and added role-scoped `Workspace navigation` links + `Sign out`/`Sign in` inside the mobile `<Drawer>` in [`LayoutFrame.tsx`](../apps/web/src/layouts/LayoutFrame.tsx). Added a regression test in [`App.test.tsx`](../apps/web/src/app/App.test.tsx).
| Whitespace | `git diff --check` and untracked files clean | — |

- **Compatibility targets.** The T-24, T-27, T-28 and T-29 test files allow only their own local database names, and `dormiostay_t03_test_t24` is an existing database that must not be touched. An evidence-only pytest plugin (`tools/t23_compat.py`) allowed the disposable T-23 database in memory. No accepted test file changed.
- **Environment restoration.** Docker was stopped at the start and is stopped again. The disposable database was dropped; the databases and roles match the initial snapshot (`cluster-before.txt`, `cluster-after.txt`), and Redis DB 15 is empty.

---

## 6. Limitations

- Chrome DevTools `evaluate_script` was blocked by browser-subagent policy, so overflow was verified visually from screenshots rather than via JS `scrollWidth <= innerWidth`. Actual Chrome browser verification covered the Owner role; Guest, Tenant, Owner, and Admin layout/drawer role scoping is covered by automated Vitest tests (`App.test.tsx`). Physical-device and spoken screen-reader output are **not** verified. Owner visual approval granted within the demonstrated Chrome browser scope.
- GitHub Actions has not run on this revision.
- Reconciliation state lives in memory. A full page reload or a new sign-in starts from a fresh read, which may precede a write still being processed.
- After a timeout the server may still commit the write later than the reconciling read. The editor then shows the older value until the next read.
- In both cases, if two writes then carry the same token, the server applies one and refuses the other as stale.
- The bound trigger refuses instead of waiting when a moderation or lifecycle lock is held. The API path already holds those locks, so this affects only direct database callers.

## 7. Remaining Production Release Gates

- Focused independent re-verification, owner visual approval, then explicit owner authorization to stage, commit, push, open a PR and merge, with CI passing on that revision.
- Hosted migration `0012_owner_availability` (after `0011_visits`) requires separate owner authorization (DB-02), with effective-grant verification (DB-06/DB-07).
- `AUTH_ENDPOINTS_ENABLED` remains `false` (`AUTH-02` deferred).
- `T-23M`, `T-30`, `T-31` and `T-40` remain separate tickets.

---

## 8. Final File Inventory and SHA-256 Fingerprints

25 candidate paths: the original 21 plus four Web source files. `authorization-generation.ts` holds the reusable session guard (WEB-1). `owner-availability-session.ts` holds write, reconciliation and refusal state (R-1, R-2). `OwnerPropertyCard.tsx` and `owner-property-card-id.ts` let the page list and a selected off-page listing share one card (WEB-5). The unrelated empty `Icon\r` file is preserved and excluded.

**Convention (same as T-29).** A manifest is one `<sha256>  <path>` line per file, each ending in a newline, sorted by path. *Payload* is the SHA-256 of the manifest of the 24 paths other than this report. *Report* is this file's own SHA-256, and *full* covers all 25 paths. A file cannot contain its own hash, so report and full are recorded in `.agents/t23-evidence/checkpoint/final-r1r2/aggregates.txt` and in the hand-off message.

| File | SHA-256 |
| --- | --- |
| `.github/workflows/ci.yml` | `ed15ef6dfbb29da2ce00e4baf483aad041acceba3252168c7d998bb4a48b8c11` |
| `apps/api/alembic/versions/0012_owner_availability.py` | `e75b0eea1908c3961a9a6750556d999fb3b3ca6d06e4e743bb868bf5167054c4` |
| `apps/api/app/api/v1/owner_dashboard.py` | `df6a3cf140e78d7a3152ff52073f2ff403a8e7d19a82724a2ae681a04459b7d2` |
| `apps/api/app/core/request_id.py` | `57bd5897d52c18a11d444330132a68d1b50c0533d75e23199058aa1fc78fc508` |
| `apps/api/app/db/repositories/owner_dashboard_repo.py` | `b69c5cfe7791355c3dc80719dfac78e4124eaf5e8ba83b6b27a1965a6371d6a4` |
| `apps/api/app/main.py` | `a2db3547d9faba8886c9a389105a2cd6e0378923cc2127398abcd57e5b117204` |
| `apps/api/app/schemas/owner_dashboard.py` | `39aa01e6bde18ead787456d95210251664add401225c7c8c68e0876660b936f8` |
| `apps/api/app/services/owner_dashboard_service.py` | `d288248b4d52c829a439d1be9d388d0c1b5361456bc7c50267abce263304f2f4` |
| `apps/api/scripts/check_t06_pg_junit.py` | `e4b3755ced90cf2ddc990a5b05c203f6a3960b669d39bb06bb36e6641cd0451d` |
| `apps/api/tests/integration/test_t23_owner_availability_postgres.py` | `597ac8e7c64c62825929903eec093b3026614291d1f584cfaccd59b7a5ac3ad6` |
| `apps/api/tests/unit/test_t23_owner_dashboard.py` | `21109aa79323380d54b6414a0045006342d8a18b8053deb992b1dd74d0f860ee` |
| `apps/web/src/app/App.test.tsx` | `f5efebd908260f0ccd5f2e0cbd25f1548aace9b79a66fb8e003ba877fe373a1e` |
| `apps/web/src/app/router.tsx` | `4199e26f8bf859854722b25dd941fc1aac7620da95b49cd440150b77a21defc2` |
| `apps/web/src/components/owner/OwnerPropertyCard.tsx` | `21ee755c47aa442ac885920929de24a75336baa33cf6c2230d1f5cf21955d479` |
| `apps/web/src/components/owner/RoomAvailabilityEditor.tsx` | `87870d9dab28e77f59b1c2b1771c402522517aa973c81aa20d8699bee8ce8c9d` |
| `apps/web/src/components/owner/owner-property-card-id.ts` | `cd75f95e90c8a2e4be594b5f4a321f7326e6435b8262f918468293a72e95f3ae` |
| `apps/web/src/layouts/LayoutFrame.tsx` | `13f34fd7cb8696a4d8c51a2342b01e1fa76582ffc0280a6fb141af200635afb8` |
| `apps/web/src/lib/authorization-generation.ts` | `a6f8525279126b9dfe198bd7724cdd609889bdd5df2dd32ead07d671be5cfd11` |
| `apps/web/src/lib/owner-availability-session.ts` | `eabd9738c006d3083d1d8868cc06915b1abb23245f9c2f15150ed8df5c30500d` |
| `apps/web/src/lib/owner-dashboard-api.ts` | `442c4c086e925865e6e57b9d1f5cdd23c5ee55c4eb12185232e83ee2adcb3624` |
| `apps/web/src/pages/owner/OwnerDashboardPage.test.tsx` | `aef6ce42793a1aa31c2733c1b8f080f308a705b2e22c0d55668c524cc0c37c31` |
| `apps/web/src/pages/owner/OwnerDashboardPage.tsx` | `756927c04646dc42fc7f9ba9a39504178c36df1b2e4f55d46fbce68a28c18f76` |
| `docs/Frontend Specification Document.md` | `54dc6d2de2e83f6793e7873d505e264fefab6fbe7fc857ab8b1ea82375492e2f` |
| `docs/Operational Readiness Checklist.md` | `0f6cfda75d6b338425745e598f529ee2cd2940c0b9d0f598a576bf774bf072b8` |

**Payload fingerprint (24 paths):** `0c7e36eaa6c8701657f35687fd654389215c7b3062ac43834812debb15827faf`
