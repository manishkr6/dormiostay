# DormioStay T-14P Verification Report — Shared Profile/Account API and Client Screens

**Branch:** `feat/t14p-profile-account`  
**Base (`origin/main`):** `7f35f31a610e1b1124639988d293aaeb7e35183a`  
**Status:** `T-14P CONDITIONALLY APPROVED FOR CI VERIFICATION — MERGE BLOCKED PENDING MANDATORY EVIDENCE`  
**UI Refinement:** `PREMIUM UI DEFERRED` (by explicit owner decision; runtime accessibility evidence pending)  
**Public Auth Gate:** `AUTH_ENDPOINTS_ENABLED=false` (remains disabled until explicit owner release authorization)

---

## 1. Astra Independent Review Findings & Recovered Corrections

1. **Native profile API requests missing Bearer authentication:**
   - **Correction:** `apps/mobile/src/providers/auth-context.tsx` adds `credentialForUser(id)` (verifying active, unblocked, matching-user session before returning the Bearer token) and `syncProfile(id, updated)`. `apps/mobile/src/components/own-profile-section.tsx` passes `credentialForUser(userId)` to `getMyProfileApi` and `updateMyProfileApi`.
2. **Concurrent PATCH requests validating against stale budget values:**
   - **Correction:** `apps/api/app/services/profile_service.py` acquires a row-level lock via `user_repo.get_user_by_id_for_update(session, user.id)` and re-verifies `status == "active"` and `role == user.role` before loading `user_profiles` and validating merged `preferred_budget_min` / `preferred_budget_max`.
3. **PostgreSQL integration test retaining a Web cookie during native authentication requests:**
   - **Correction:** `apps/api/tests/integration/test_t14p_profile_postgres.py` explicitly clears cookies (`client.cookies.clear()`) before Owner Native Bearer requests and adds `_check_concurrent_patch` concurrency tests plus post-logout revocation checks.
4. **Late GET and PATCH callbacks affecting departed accounts & 5. Stale 401 responses affecting newer authenticated sessions:**
   - **Correction:** Both `apps/mobile/src/components/own-profile-section.tsx` and `apps/web/src/pages/profile/ProfilePages.tsx` key `AccountProfile` with `key={user.id}`, guard responses with `ownResponse`, abort on unmount via `AbortController`, and guard mutation callbacks (`originalQuery === currentQuery()` and `!signal.aborted`) before mutating cache or triggering `refreshSession()`.

---

## 2. Recovered local verification results

Gemini verified the following local runs. The final independent review inspected the candidate and its evidence without repeating those suites.

- **Backend (`apps/api`):**
  - `.venv/bin/ruff check .` & `.venv/bin/ruff format --check .`: passed (`All checks passed!`, `94 files already formatted`).
  - `.venv/bin/mypy`: passed (`Success: no issues found in 94 source files`).
  - `.venv/bin/pytest`: `767 passed, 35 skipped` (including 28 `test_t14p_profile.py` tests; `test_t14p_profile_postgres.py` skipped offline because no local PostgreSQL or Docker daemon is installed on this host).
- **Web (`apps/web`):**
  - `npm run lint`, `npm run typecheck`, `npm test` (`16/16` test files, `169/169` tests passed), `npm run build`: all passed.
- **Mobile (`apps/mobile`):**
  - `npm run config:check`, `npm run typecheck`, `npm run lint`, `npm test` (`23/23` suites, `199/199` tests passed): all passed.
- **Repo Formatting & Diff Hygiene:**
  - `npm run format:check` (Prettier) and `git diff --check`: passed cleanly.
- **CI Integration Identities & Enforcement Gates:**
  - Preserved all 29 existing integration identities and 9 gates (`t06`–`t13`, `t08` Redis).
  - Added `--suite t14p` (`T14P_PG_CI_ENFORCEMENT_PASSED`, 10th gate) and 30th mandatory identity `test_t14p_profile_roundtrip_and_rls_isolation[asyncio]` in `apps/api/scripts/check_t06_pg_junit.py` and `.github/workflows/ci.yml`.

---

## 3. Original T-14P Acceptance & Readiness Summary

- Own-profile `GET` / `PATCH /api/v1/users/me/profile` behind `auth_endpoints_enabled`, `require_role("tenant", "owner")`, `verify_csrf` / HTTPS Bearer, RLS, and `Cache-Control: no-store`: **Verified (unit/ASGI; CI PostgreSQL pending)**.
- Strict allowlist (`extra="forbid"`), merged budget validation under `FOR UPDATE`, Tenant-only preference enforcement, and honest `owner_application_status: "not_available"` (T-16 deferred): **Verified**.
- Web (`/tenant/profile`, `/owner/account`) & Mobile (`apps/mobile/app/tenant/profile.tsx`, `apps/mobile/app/owner/account.tsx`) implement role-specific read/edit, optional fields, validation, status feedback, recovery and account isolation. The Web and native component suites exercise profile behavior with test transports. Authenticated runtime and accessibility acceptance remains open as described in section 5.
- Preserved all 31 operational readiness IDs in `docs/Operational Readiness Checklist.md` (updated `DB-06` with T-14P verification notes), residual dependency-risk tracking, and pre-launch DPDP / `AUTH_ENDPOINTS_ENABLED=false` gates.

---

## 4. Candidate Manifest (14 Modified, 14 New)

### Modified
- `.github/workflows/ci.yml`
- `apps/api/app/db/repositories/user_repo.py`
- `apps/api/app/main.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/mobile/app/owner/account.tsx`
- `apps/mobile/app/tenant/profile.tsx`
- `apps/mobile/src/__tests__/auth-contract.test.ts`
- `apps/mobile/src/__tests__/native-auth-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/native-auth-screens.test.tsx`
- `apps/mobile/src/__tests__/showcase.test.tsx`
- `apps/mobile/src/providers/auth-context.tsx`
- `apps/web/src/app/router.tsx`
- `apps/web/src/layouts/LayoutFrame.tsx`
- `docs/Operational Readiness Checklist.md`

### New
- `apps/api/app/api/v1/users.py`
- `apps/api/app/schemas/profile.py`
- `apps/api/app/services/profile_service.py`
- `apps/api/tests/integration/test_t14p_profile_postgres.py`
- `apps/api/tests/unit/test_t14p_profile.py`
- `apps/mobile/src/__tests__/native-profile-screens.test.tsx`
- `apps/mobile/src/components/own-profile-section.tsx`
- `apps/mobile/src/components/profile-editor.tsx`
- `apps/mobile/src/lib/profile-api.ts`
- `apps/web/src/components/profile/ProfileSections.tsx`
- `apps/web/src/lib/profile-api.ts`
- `apps/web/src/pages/profile/ProfilePages.test.tsx`
- `apps/web/src/pages/profile/ProfilePages.tsx`
- `docs/T-14P Verification Report.md`

---

## 5. Independent decision and remaining evidence

**T-14P CONDITIONALLY APPROVED FOR CI VERIFICATION — MERGE BLOCKED PENDING MANDATORY EVIDENCE**

AGENTS.md steps 6 and 7 permit an owner-authorized, scoped PR to obtain mandatory CI evidence. The offline PostgreSQL skip and outstanding client walkthroughs permit this publication step. The owner must separately authorize staging, committing, pushing and opening the PR. Merge requires the evidence below and explicit owner authorization.

**Candidate checked.** Branch HEAD and the local origin/main reference both resolve to the approved base above. The manifest exactly matches 14 tracked changes and 14 new candidate paths, including this report. The unrelated root Finder file named `Icon` followed by a carriage return is outside the allowlist. The index was empty. All 31 unique readiness IDs match the base. The workflow invokes 10 enforcement gates. Their 30 distinct mandatory identities each map to a single test definition.

**Recovered corrections checked.** Native GET and PATCH pass the current user's credential through the existing HTTPS client with cookies omitted. Both clients key the editor and query by account, validate response identity, role and active status, and cancel reads through the query signal. Mutation callbacks check the editor lifetime and original cache entry before writing or refreshing the session. Both screen suites cover a late read, late PATCH success and late PATCH 401 after leaving the account. The service locks the account before reading the profile and validating the merged budget. The PostgreSQL test clears Web cookies before Owner Bearer requests, observes the contender blocked by the first transaction, bounds the wait, and checks independently committed state after compatible and conflicting edits. It also checks cross-user isolation, a denied protected-column update and rejection after logout. These database assertions await execution.

**Acceptance boundaries.** The safe response schema and session-derived identity restrict reads. The documented PATCH schema rejects extra fields, including email, password and account controls. The service limits housing preferences to Tenants. Both clients apply corresponding field and range validation and expose existing logout, recovery and Help actions. The implementation reuses the existing account and profile tables. T-16 owns the future host application source. The current Owner response reports `not_available` and grants no approval. The unit and component results in section 2 support these checks. Real RLS behavior, cross-client persistence and platform accessibility require the following evidence.

### Before merge — Gemini verification

1. On the final PR revision, record the SHA, Actions run and applicable successful checks. Require the real disposable PostgreSQL run as `dormiostay_app` to execute `test_t14p_profile_roundtrip_and_rls_isolation[asyncio]` once and emit `T14P_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`. Verify all 10 gates and 30 mandatory identities pass with zero skips, failures or errors in the mandatory runs.
2. On a controlled test backend with disposable Tenant and Owner accounts, use the candidate Web, Android and iOS clients. For each role, save an allowed edit, reopen or refresh and verify the persisted result across clients. Check the Owner status display and absence of Tenant preference controls on the Owner screen.
3. During those same visits, use keyboard-only navigation on Web and TalkBack on Android and VoiceOver on iOS. Check labels, roles, selected states, focus and error feedback after an invalid submission. Confirm the focused field and Save remain reachable with the keyboard open, touch targets meet the platform minimum and large text stays readable. Record the revision, platform/build, role, actions, expected and observed outcomes. Keep credentials and private data out of the evidence. Resolve any failed criterion and repeat the affected check before merge.

Authenticated test-client walkthroughs and the database gate are **merge requirements**. Hosted staging authentication under AUTH-09, remote privilege verification under DB-06, and public activation under AUTH-02 retain their separate readiness gates. Public authentication stays disabled. All pre-launch DPDP requirements tracked in the T-14M report remain open for owner and counsel review. Premium UI refinement remains owner-deferred. Ticket closure still requires the authorized merge, successful post-merge CI and applicable staging verification.
