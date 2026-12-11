# DormioStay T-14P Verification Report — Shared Profile/Account API and Client Screens

- **Branch:** `feat/t14p-profile-account`
- **Base (`origin/main`):** `7f35f31a610e1b1124639988d293aaeb7e35183a`
- **Status:** `T-14P CORRECTIONS APPROVED — REMAINING SPECIFIED VERIFICATION AND CI GATES ONLY. See §10.`
- **PR & Head SHA:** PR #33 (`https://github.com/manishkr6/dormiostay/pull/33`), head `76e92e06a333809032904a936b00f2ee1bb01ac1`
- **CI Runs:** `pull_request` `47390258252` (`success`), `push` `47390110441` (`success`) — `api`, `web`, and `mobile` all passed
- **UI Refinement:** `PREMIUM UI DEFERRED` (by explicit owner decision; runtime accessibility evidence pending)
- **Public Auth Gate:** `AUTH_ENDPOINTS_ENABLED=false` (remains disabled until explicit owner release authorization)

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

## 4. Approved PR manifest (14 modified, 14 new)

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

## 6. Controlled Publication & CI Evidence (PR #33)

- **PR:** `#33` (`https://github.com/manishkr6/dormiostay/pull/33`), base `main` (`7f35f31a610e1b1124639988d293aaeb7e35183a`), head `76e92e06a333809032904a936b00f2ee1bb01ac1`.
- **`pull_request` CI (`47390258252`):** `api` (`145241398078`), `web` (`145241397491`), `mobile` (`145241396885`) — all `success`.
- **`push` CI (`47390110441`):** `api` (`145240874765`), `web` (`145240875131`), `mobile` (`145240875147`) — all `success`.
- **Mandatory PostgreSQL & Redis Enforcement Gates (10 gates, 30 identities, 0 skips/failures):**
  - `tests/integration/test_t14p_profile_postgres.py::test_t14p_profile_roundtrip_and_rls_isolation[asyncio]` — `PASSED [100%]` as `dormiostay_app`
  - `T14P_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`
  - `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T09_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T10_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T11_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T12_PG_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`
  - `T13_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T08_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`

---

## 7. Local Docker PostgreSQL Runtime & Accessibility Verification

### 7.1 Restored Local Docker Services & Disposable Database
- **Containers:** `dormiostay-postgres-1` (`postgres:16-alpine`, `127.0.0.1:5433`) and `dormiostay-redis-1` (`redis:7-alpine`, `127.0.0.1:6380`); existing volumes `dormiostay_postgres_data` and `dormiostay_redis_data` preserved.
- **Disposable Local Database:** `dormiostay_t03_test_t14p` migrated to head (`0004_admin_mfa`) as `dormiostay_local_admin` with least-privilege runtime grants applied to `dormiostay_app`.
- **Local PostgreSQL Integration Execution:** `tests/integration/test_t14p_profile_postgres.py::test_t14p_profile_roundtrip_and_rls_isolation[asyncio]` — `PASSED [100%]` (`0.65s`) locally against `dormiostay_t03_test_t14p` as `dormiostay_app`.
- **Live Cross-Client HTTP/HTTPS Persistence (Real FastAPI + PostgreSQL + Redis):**
  - Tenant: Web Cookie+CSRF `PATCH` → Native HTTPS Bearer `GET` → Native `PATCH` → Web `GET` verified persisted state (`Aarav Cross-Client`, budget `6000`–`11000`, `['Tadong', '5th Mile']`) and inverted-budget `422` rejection.
  - Owner: Native HTTPS Bearer `GET` (`owner_application_status: "not_available"`), forbidden Tenant preference `422`, Native `PATCH` → Web `GET` verified persisted state (`Karma PG Saved`).

### 7.2 Web Runtime & Keyboard-Only Accessibility (Verified)
- **Web Tenant (`/tenant/profile`):** Verified real login, read-only `tenant.runtime@dormiostay.local`, keyboard-only `Tab` focus order (`INPUT:fullName` → `INPUT:phone` → `SELECT:gender` → `INPUT:budgetMin` → `INPUT:budgetMax` → `INPUT:preferredAreasText`), inverted-budget validation error, valid save (`Aarav Web Runtime`), and full-page reload persistence from PostgreSQL (`t14p_web_tenant_profile.png`).
- **Web Owner (`/owner/account`):** Verified real login, read-only `owner.runtime@dormiostay.local`, `Not yet available (host verification workflow opens in T-16)`, absence of Tenant preference controls (`budgetMin`, `preferredAreasText`), valid save (`Karma Web Runtime`), and full-page reload persistence from PostgreSQL (`t14p_web_owner_account.png`).

### 7.3 Native walkthrough on the published head (historical baseline)
**Recovered checkpoint, 5 December 2026.** The workspace was on the approved PR head recorded above. Both existing Docker containers reported healthy. The API process listened on loopback ports 8000 and 8443. Metro on port 8082 reported running with `--max-workers 2` and the configured native API base was `https://localhost:8443/api/v1`. The iPhone 18 Pro simulator (iOS 27.2) was booted with the development app and XCUITest runner installed. ADB reported no attached Android device. Host thermal checks reported no recorded thermal or performance warnings.

**Observed iOS state.** The development app displayed Welcome and then the sign-in form. The form visibly displayed Email address, Password, the password visibility control and Sign in to DormioStay. Simulator Safari received the API's JSON `NOT_FOUND` response for `https://localhost:8443/health` without a certificate prompt during the visit. This verifies simulator browser connectivity only. The app was returned to sign-in. The local capture `apps/mobile/.expo/t14p-runtime/ios-login.png` shows the pre-authentication screen.

**Fixture and target verification.** The active loopback API launcher supplies the two original synthetic credentials and overrides the database path with `dormiostay_t03_test_t14p`. Its resolved connection uses `dormiostay_app` at `127.0.0.1:5433`, mapped to port 5432 of the existing local PostgreSQL container. A query in that container returned the exact database name and both active fixture roles. The runner used the normal app sign-in form. Passwords stayed out of this report.

**iOS Tenant — authenticated edit and persistence passed.** After reconnecting the installed development app to the configured Metro bundle, XCUITest signed in as the Tenant, opened Profile, verified the fixture email and Tenant budget control, edited the full name and tapped Save while the keyboard was present. The screen reported “Profile updated successfully.” After terminating and reopening the app, the field read `Aarav Web Runtime iOS`. A separate query in the disposable database returned the same value. An inverted budget displayed “Maximum budget must be greater than or equal to minimum budget.” Discard restored the disabled Save state.

**iOS Tenant — accessibility findings.** XCUITest resolved Full name as a text field and Save Changes as a button. Their accessibility frames measured 334 × 48 pt and 336 × 24 pt respectively. Save also measured 24 pt high with the keyboard dismissed, below the 44 pt acceptance minimum. A focused XCTest audit of the visible controls reported no issues in the trait, description, hit-region and clipped-text categories at the default text setting. At Accessibility Extra Large the signed-in Tenant screen showed two bottom navigation rows, with labels running together and clipped in the upper row. The simulator text size was restored to its original Large setting. Spoken announcements and VoiceOver focus order await manual observation.

Local screenshots in `apps/mobile/.expo/t14p-runtime/` include `ios-tenant-account.png`, `ios-tenant-reopened.png` and `ios-tenant-large.png`.

**iOS Owner — authenticated edit and persistence passed.** After Tenant sign-out, the Owner signed in through the same development app. Account displayed the Owner fixture email and “Not yet available (host verification workflow opens in T-16)”. XCUITest found no minimum or maximum budget field, Preferred areas field or gender options. The full-name edit produced the success message. Both a cold reopen and the independent local PostgreSQL query returned `Karma Web Runtime iOS`.

**iOS Owner — accessibility findings.** With Phone number focused and the keyboard open, Save was reachable above the keyboard. Submitting a one-character phone number displayed “Phone number must be 7-20 valid phone characters.” Discard cleared the edit. The Full name field measured approximately 334 × 48 pt. The Save accessibility frame measured 336 × 24 pt with the keyboard dismissed. The same focused XCTest audit reported no issues on the visible default-size controls. At Accessibility Extra Large the Account title was partially visible and the read-only explanation extended beyond the card edge. Local screenshots alongside the Tenant evidence include `ios-owner-account.png`, `ios-owner-reopened.png` and `ios-owner-large.png`. No fix or retest of the size or clipping findings is included.

**Android and manual checkpoint.** Both Android role walkthroughs, authenticated Android screenshots and TalkBack observations remain pending. The iPhone simulator was retained as requested and ADB had no attached device. To proceed with Android, attach an authorized physical Android device that can reach the controlled backend over verified HTTPS, or authorize switching from the iPhone simulator to the existing Pixel_8_Pro emulator. The iOS spoken feedback and focus sequence also remain pending. The accessibility findings above remain open before merge.

**Owner screen-reader checks** (record each platform and role separately).

1. On Android enable TalkBack. On a VoiceOver-capable iOS device enable VoiceOver. Navigate by swiping forward and backward on Tenant Profile and Owner Account. Record whether each editable field announces its label and value, Save announces its enabled or disabled state, and the Tenant gender choices announce the selected state. Check the Owner status is readable and Tenant preferences are absent.
2. With the keyboard open, reach the focused field and Save. On Tenant, enter a minimum budget above the maximum and submit. On Owner, submit an invalid phone number. Record where focus lands, what error is spoken and whether the field can be corrected. Submit a valid change and record the success feedback. Reopen the profile and read back the saved value.
3. Repeat navigation at enlarged system text size and record clipped or unreachable controls. Measure interactive controls against 48 dp on Android and 44 pt on iOS. Record device, OS, build, role, expected and observed behavior, and any failures. Keep passwords and session credentials out of evidence.

Authenticated test-client walkthroughs and the database gate are **merge requirements**. Hosted staging authentication under AUTH-09, remote privilege verification under DB-06, and public activation under AUTH-02 retain their separate readiness gates. Public authentication stays disabled. All pre-launch DPDP requirements tracked in the T-14M report remain open for owner and counsel review. Premium UI refinement remains owner-deferred. Ticket closure still requires the authorized merge, successful post-merge CI and applicable staging verification.


## 8. Local accessibility correction candidate

**Revision and manifest.** Remote main and PR #33 still resolve to the base and head in section 6. The corrections are local working-tree changes over the approved head. Relative to main, the revised candidate contains the 28 paths in section 4 plus four modified paths below (18 modified and 14 new in total).

- `apps/mobile/app/owner/_layout.tsx`
- `apps/mobile/app/tenant/_layout.tsx`
- `apps/mobile/src/components/bottom-tab-bar.tsx`
- `apps/mobile/src/components/ui.tsx`

Four existing candidate paths also changed in this correction: `apps/mobile/app/tenant/profile.tsx`, `apps/mobile/src/components/profile-editor.tsx`, `apps/mobile/src/__tests__/native-profile-screens.test.tsx`, and this report. Screenshots, test harnesses, build products, credentials and the unrelated Finder file are outside the publication manifest. CI and independent review in section 6 and section 1 apply to the published head. The local corrections await independent review and final-revision CI.

**Changes and affected callers.** The shared Button passes its 48-unit minimum width and height, padding and colors directly to Pressable. Press-in and press-out update the existing pressed colors. The shared consumer tab bar now sizes items to their labels and minimum targets in a horizontally scrollable row. Tenant Profile uses that single row and retains the authenticated Explore destination. Both profile routes use their in-content heading so titles can grow in the vertical scroll view. The account explanation takes the width of the card and uses native text line heights. The summary remounts when system font scale changes so its read-only information is remeasured. Profile editing state is outside that summary.

**Focused checks.** Mobile profile, guest-navigation and showcase suites passed (3 files, 27 tests). After adding assertions on the horizontal navigation container and the account explanation's width, scaling and line-count properties, the profile file passed again (8 tests included in the original 27). Mobile typecheck and changed-file ESLint passed. The tests also check Save and tab minimum dimensions on the rendered controls and the authenticated Explore destination. The iOS Tenant and Owner editing, validation and cold-reopen results in section 7 remain the functional baseline. All 31 readiness IDs and the pre-launch DPDP requirements remain in place.

### 8.1 Resumed checkpoint, 5 December 2026

**Candidate.** The checked-out branch is `feat/t14p-profile-account` at `76e92e06a333809032904a936b00f2ee1bb01ac1`. The exact diff against that revision consists of the eight paths in section 8. Comparing the working tree to the recorded main base `7f35f31a610e1b1124639988d293aaeb7e35183a` gives exactly the section 4 manifest plus the four listed additions in section 8 (32 paths). The index is empty. The readiness checklist still contains 31 distinct IDs. This checkpoint adds evidence only to this report. The 10 CI gates and 30 mandatory identities apply to the published revision.

**Focused results recovered from the runtime directory.** `correction-jest.log` records 27/27 across three suites. `correction-profile-jest.log` records the final 8/8 profile tests after the extra assertions. Those eight are included in the 27 distinct tests. The checkpoint reused both logs.

| iPhone 18 Pro, iOS 27.2 | Observation | Result |
| --- | --- | --- |
| Save Changes, keyboard dismissed | XCUITest measured 336 × 50 pt for each role in `corrected-tenantInspect.log` and `corrected-ownerInspect.log`. | Both measured targets pass 44 × 44 pt. |
| Owner, Accessibility Extra Large | Previously completed visible clipped-text audit passed. | Retained. |
| Tenant, Accessibility Extra Large | `corrected-tenantLarge.log` records a 99 × 48 pt Notifications tab, absence of the duplicate navigator Profile tab, and a wrapped summary explanation measuring 336 × 307.3 pt inside a 402 pt window. The visible clipped-text XCTest audit passed. | Measured tab and summary pass. |
| Tenant, enlarged visual inspection | `corrected-ios-tenant-large.png` shows the summary explanation wrapping through “read-only.” The tab captions are cut off vertically. The introductory subtitle is cut off on the right and the title is only partially visible in this capture. | Enlarged readability remains open. The audit result alone does not establish visual acceptance. |

**Android transport checkpoint.** After confirming one booted iPhone and zero attached Android devices, the iPhone was shut down and the existing Pixel_8_Pro was started. Android 17, density 480, font scale 1.0, installed development client 0.1.0 (1), target SDK 36. Metro served the local candidate on port 8082 with two workers. ADB reverse mapped 8082 and 8443. The existing app opened and displayed its normal sign-in form. Submitting the disposable Tenant fixture displayed “Unable to reach DormioStay right now. Check your connection and try again.” The app remained on sign-in. This was a pre-authentication transport failure.

The loopback endpoint presented the existing self-signed localhost certificate. A host HTTPS request explicitly trusting that certificate reached the protected endpoint and received the expected unauthenticated 401. The matching issuer hash was absent from the Pixel system CA directory, and inspection of the installed APK found no network security configuration. This SDK target trusts system roots by default. Adding a certificate to the user store alone does not supply trust to this binary. Continuing requires an Android-trusted HTTPS route to the same disposable backend or an owner-approved local debug build restricted to the fixture certificate for localhost. [Android network security configuration](https://developer.android.com/privacy-and-security/security-config)

**Android evidence pending.** Neither authenticated role screen was reached. Role-specific editing, cold-reopen persistence, invalid submission, keyboard reachability, control measurements, enlarged-text inspection and spoken feedback all remain open. TalkBack is present and disabled. The Pixel is the only running emulator, the development app is foregrounded, and the loopback fixture API, Metro and both Docker services are available for resumption. The simulator snapshots, screenshots and runner files remain local evidence outside the candidate manifest.

### 8.2 Owner screen-reader observation sheet

Use four separate records: VoiceOver/Tenant, VoiceOver/Owner, TalkBack/Tenant and TalkBack/Owner. Start Android after the HTTPS prerequisite in section 8.1. For actual iOS speech, use a VoiceOver-capable iPhone with the candidate app and verified access to the same controlled backend. The simulator evidence covers geometry and XCTest audits. A physical phone needs a reachable certificate-matching backend address; its localhost refers to the phone itself.

1. Sign in with the assigned disposable account. Open Tenant **Profile** or Owner **Account**. Enable **Settings → Accessibility → VoiceOver** on iPhone or **Settings → Accessibility → TalkBack** on Pixel. Turn on device audio. Swipe right one item at a time and swipe left back through the form. Double-tap to activate. Record actual focus order, spoken label, role, value and state. Check the account identity is read-only, including Owner application status. Check that Owner traversal skips all Tenant preference fields.
2. On Tenant, traverse Full name, Phone number, gender choices, minimum, maximum and Preferred areas. Change a gender choice and return to it to hear the selected state. On Owner, traverse Full name and Phone number. For each role, listen to Save Changes before editing and again after changing a value. Confirm the announcement distinguishes disabled and enabled.
3. Leave the software keyboard open. On Tenant set minimum to 15000 and maximum to 10000. On Owner enter a one-character phone number. Locate Save using reader navigation and activate it. Record whether focus stays reachable, the exact first utterance, where focus lands and whether the relevant error can be found on returning to the field. Expected errors are “Maximum budget must be greater than or equal to minimum budget.” and “Phone number must be 7-20 valid phone characters.”
4. Correct the invalid value, make an identifiable synthetic full-name edit, activate Save, and record the spoken success feedback and focus location. Cold-reopen the app, return to the same role screen and read back the edited value. Also make an unsaved edit, activate Discard Unsaved Changes and verify the earlier value and disabled Save state by speech.
5. Set iOS to Accessibility Extra Large or increase Android system font size and record its actual scale. Return to the form, traverse in both directions, and check heading, instructions, tab labels, fields, validation and Save for clipping or unreachable focus. Restore the starting text size after recording observations. For each record include device, OS, binary version, candidate revision plus local diff, text size, expected outcome, actual words/focus and pass/fail for each step. Omit credentials, session material and personal information.

The remaining owner decision concerns the verified Android TLS setup. Spoken observations and the Tenant enlarged-text visual issue remain separate merge gates.

### 8.3 Authorized local Android build and final text correction

The owner authorized one local debug build. The Pixel_8_Pro was attached and CoreSimulator reported zero booted devices. The single offline arm64 `:app:assembleDebug` invocation used Java 17, the existing Gradle cache and two workers. The build succeeded and ADB installed the APK in place. The packaged XML restricts the existing fixture certificate to the exact `localhost` domain, with HTTPS required and subdomains excluded. Its SHA-256 fingerprint is `55:CC:37:52:49:FF:55:DF:C4:38:3A:3A:3C:7C:0F:17:72:FB:2D:29:72:33:8F:1E:F4:6D:BF:2C:AF:3F:0A:D2`. Default trust uses the system roots. The development bundle uses the numeric loopback address 127.0.0.1 for Metro. Authentication uses https://localhost:8443/api/v1 with platform hostname and certificate validation. The installed client successfully signed in as the disposable Tenant.

The temporary files existed only in the generated Android `src/debug` source set. After installation the original debug manifest compared byte-for-byte equal to its backup and the temporary resource tree was absent. The packaged debug XML and certificate fingerprint were checked using aapt and OpenSSL. Main sources, Expo configuration, config plugins and EAS preview/production configuration contain no fixture trust change. No release build was needed. The APK, logs, screenshots and fixture configuration are excluded from publication.

The screen header and horizontally scrolling tab bar remeasure their text subtrees when the system font scale changes. The header uses the available content width. The profile form stays mounted. The focused regression changes the font scale and checks that the subtitle and Profile tab remount while the active tab remains selected. The final profile, guest-navigation and showcase run passed **28/28** across three suites. Mobile typecheck and changed-file ESLint passed. The final log is `apps/mobile/.expo/t14p-runtime/final-clipping-jest.log`.

**Final correction manifest relative to PR #33 head** (nine modified paths):

- `apps/mobile/app/owner/_layout.tsx`
- `apps/mobile/app/tenant/_layout.tsx`
- `apps/mobile/app/tenant/profile.tsx`
- `apps/mobile/src/__tests__/native-profile-screens.test.tsx`
- `apps/mobile/src/components/bottom-tab-bar.tsx`
- `apps/mobile/src/components/profile-editor.tsx`
- `apps/mobile/src/components/screen.tsx`
- `apps/mobile/src/components/ui.tsx`
- `docs/T-14P Verification Report.md`

Relative to the recorded main base the final manifest is section 4 plus the four additional files in section 8 and `apps/mobile/src/components/screen.tsx` (19 modified and 14 added). This updates the earlier 32-path checkpoint. The published CI runs remain evidence for the published revision.

**Pixel Tenant.** On Android 17 at 480 dpi, the development client opened the authenticated Profile. Full name and Save each measured 382 × 50 dp. An edit to `Aarav Pixel Profile` enabled Save. A drag while editing dismissed the keyboard. Refocusing Preferred areas made the focused field and the full Save button reachable together with the IME visible. Tapping Save displayed “Profile updated successfully.” Force-stopping and reopening the development client returned the edited name. An inverted minimum produced “Maximum budget must be greater than or equal to minimum budget.” Discard restored disabled Save. The screen exposed the Tenant budget, areas and five gender options. UI Automator reported the selected option as checked. The five radio targets measured at least 61 × 48 dp. Tenant tabs measured at least 81 × 50 dp at default size. The form fields and Discard measured 382 × 50 dp.

At font scale 2.0 the Tenant subtitle occupied 416 × 108 dp and the screenshot shows the full phrase wrapping over three lines. The enlarged navigation captions are visible on a single horizontally scrollable bar. The four inactive tab heights were 66 dp and the selected Profile tab was 71.3 dp. Enlarged Full name and Save each measured 382 × 62 dp. Captures under `apps/mobile/.expo/t14p-runtime/`: `corrected-android-tenant-authenticated.png`, `corrected-android-tenant-keyboard-save.png`, `corrected-android-tenant-invalid.png`, `corrected-android-tenant-persisted.png`, `corrected-android-tenant-large-top.png`, `corrected-android-tenant-large-fields.png` and `corrected-android-tenant-large-save.png`.

**Pixel Owner.** The disposable Owner signed in after Tenant sign-out. Account displayed the T-16 status notice. A scan from the header through the navigation shortcuts found zero Tenant budget controls, areas field or gender choices. Full name, Phone number, Save and Discard each measured 382 × 50 dp. With Phone number focused, the full Save button was reachable above the open IME. Saving `Karma Pixel Profile` displayed the success message and a force-stop/reopen returned the same value. Submitting a one-character phone number produced “Phone number must be 7-20 valid phone characters.” Discard restored disabled Save. Default-size captures in the same directory are `corrected-android-owner-authenticated.png`, `corrected-android-owner-keyboard-save.png`, `corrected-android-owner-invalid.png` and `corrected-android-owner-persisted.png`.

**Independent persistence evidence.** A separate read-only PostgreSQL transaction joined the two synthetic accounts to their profile rows in `dormiostay_t03_test_t14p`. It returned exactly two rows: Tenant `Aarav Pixel Profile`, budgets 6000 and 11500, and Owner `Karma Pixel Profile`, both budgets NULL. Each full name matched the corresponding cold-reopen observation.

**Owner enlarged text.** At Android font scale 2.0, the automation sent a navigation intent during activity recreation and the development client displayed a root-layout navigation error. After a cold launch at the same scale, the authenticated Account screen displayed the complete heading, subtitle, summary and T-16 notice. The name, phone, Save and Discard were reachable. Full name and Save measured 382 × 62 dp. The enlarged captures are `corrected-android-owner-large-top.png`, `corrected-android-owner-large-fields.png` and `corrected-android-owner-large-save.png`. The enlarged Owner result is from the stable reopened activity. The first interrupted navigation attempt is excluded from the pass evidence. Android font scale was restored to 1.0 before shutdown.

### 8.4 Final checkpoint, 10 December 2026

This section gives the current disposition of the earlier checkpoints. All capture and log names below are relative to `apps/mobile/.expo/t14p-runtime/`.

| Check | Recovered evidence and outcome |
| --- | --- |
| Android Owner validation and default targets | `final-android-owner-invalid.log` records the invalid-phone error. `final-android-owner-controls.log` records 382 × 50 dp for all nine measured form and shortcut controls. `final-android-owner-edit.log` records the full Save control with the keyboard open. Screenshots include `corrected-android-owner-invalid.png` and `corrected-android-owner-keyboard-save.png`. |
| Android Owner enlarged text | `final-android-owner-open-account.log` identifies the Owner screen at scale 2.0. `final-android-owner-large-tail.log` records 382 × 62 dp for Full name and Save. The top and Save captures in §8.3 show the heading, subtitle, wrapping status notice, fields and actions. This covers the recovered cold-launch case. The separate recreation attempt in `final-android-owner-large.log` failed before reaching the form. |
| iOS Tenant final font correction | On the iPhone 18 Pro at Accessibility Extra Large, `final-ios-tenant-large-top.png` shows the complete two-line title, five-line subtitle and vertically readable Visits, Notifications and Profile captions. The preceding tab is partly outside the horizontal viewport. `final-ios-tenant-large.log` records a 185 × 69.3 pt Notifications tab, a 336 × 307.3 pt summary explanation within the 402 pt window, and one passing visible clipped-text audit. Post-audit capture: `final-ios-tenant-large-audit.png`. |
| iOS Owner final font correction | Open. `corrected-ios-owner-large.png` and `corrected-ownerLarge.log` predate the final header correction. The final iOS runner script exercised Tenant only. On resumption no iOS simulator was booted, the Docker daemon socket was unavailable, and neither Metro nor the fixture HTTPS endpoint had a listener. The workspace lacks the original localhost TLS private key and the login harness's fixture credential was unset. Resume with the existing verified fixture launcher and binary. On authenticated Owner Account, switch from Large to Accessibility Extra Large, inspect the complete title, subtitle, summary and navigation labels, capture the top and scrolled content, run the existing Owner clipped-text audit without building, then restore Large. |

**Publication cleanup.** The generated debug manifest and saved original both hash to `fb1795032c764d975376e1612ab7022058eca2268a45efbe731a47a5d3ac0f60` (SHA-256). The debug source set contains only that manifest. The main manifest has no network-security override. Inspection found no fixture trust anchor in the Android source sets, Expo config, config plugins or EAS config. The tracked release configuration matches the recorded main base, and Git ignores both the generated Android tree and local fixture APK. The release trust settings are unchanged in the source candidate.

**Manifest and gates.** The nine-path correction manifest in §8.3 matches the working tree against PR #33 head. The full candidate against the recorded base contains 19 modified and 14 added paths. Only this report was edited during this resumption. The index is empty, the readiness checklist retains 31 distinct IDs, and the pre-launch DPDP items and activation gates remain open as previously recorded.

**Owner interaction checkpoint.** The five steps in §8.2 are the observation sheet for four outstanding records: TalkBack/Tenant, TalkBack/Owner, VoiceOver/Tenant and VoiceOver/Owner. Use the existing Pixel development client for TalkBack and a VoiceOver-capable iPhone with verified fixture access for VoiceOver. Use those runs to record actual speech, focus direction and recovery after errors, including at enlarged text. The prior visual, geometry and persistence evidence stands. Independent review and CI on the final correction revision, owner-authorized merge, post-merge CI and applicable staging verification remain outstanding.

### 8.5 Owner interaction preparation

**Fixture recovery.** Docker Desktop resumed the existing healthy PostgreSQL and Redis containers. A read-only query in `dormiostay_t03_test_t14p` found exactly the two requested active fixture rows, with roles Tenant and Owner. The runtime role `dormiostay_app` has neither superuser nor BYPASSRLS privileges. Loopback Metro on port 8082 returned `packager-status:running` with two workers. The installed iPhone 18 Pro client was opened against that Metro URL while ADB listed no attached device.

**Android recreation evidence.** The captured overlay in `owner-large-view.png` says “Attempted to navigate before mounting the Root Layout component.” In `final-android.py`, the enlarged step waits 1.5 seconds after changing the system scale and calls `goform()`. When its UI snapshot has neither the tab nor the expected screen markers, that helper sends an external route intent. The saved trace ends inside the subsequent heading search. This documents an automation timing hazard. The trace alone cannot determine whether changing system text size without that injected intent can cause the same failure.

The original launcher and its matching localhost certificate/key were recovered using the path in the saved harness. The HTTPS-only process bound to loopback port 8443 with the recorded certificate fingerprint, original restricted database URL, CSRF and rate limits enabled. The Tenant native login and subsequent logout both returned HTTP 200 over certificate- and hostname-verified TLS. The Owner signed in on the existing iOS client after a cold relaunch allowed its expired session to clear normally. Both credentials were recovered without password resets. The owner-only, Git-ignored handoff file is `apps/mobile/.expo/t14p-runtime/interaction-credentials.txt` (mode 0600).

**iOS Owner, final candidate.** At Accessibility Extra Large the iPhone 18 Pro displayed “Owner Account” and “Your DormioStay account” in full across two lines each. The Account Summary heading wrapped, and Overview and Account remained visible in the bottom bar. See `prep-ios-owner-account-top.png`. The existing XCUITest runner reported a 336 × 307.3 pt explanation within the 402 pt window and passed its visible clipped-text audit (`prep-ios-owner-large.log`, `prep-ios-owner-large-audit.png`). The earlier top capture containing the system password-save sheet is excluded. VoiceOver speech and focus remain pending.

The scrolled summary in `prep-ios-owner-account-scrolled.png` shows the explanation ending in “read-only”, the status badges and the wrapped email address. A separate multi-category XCTest audit at enlarged text (`prep-ios-owner-inspect.log`) flagged “Label not human-readable” on the synthetic email address. The audit failed. During VoiceOver/Owner, record the exact spoken address and whether the Email Address label, value and read-only context make it identifiable. The simulator was restored to Large before switching to Android.

**Android result and handoff.** With the authenticated Pixel on Owner Account at 1.0, the controlled run changed font scale to 2.0 and only read the UI hierarchy for 14 polls. The development client returned to Welcome. No root-layout overlay appeared in the observed hierarchy. The prior failure is specific to the run that navigated during recreation. The clean run also establishes that this development client loses its current route on recreation. It does not establish draft retention or release-build behavior. No application correction was made. After restoring 1.0, tapping the Welcome sign-in link and then the Owner Account tab returned to the authenticated Owner fixture without another login. Evidence: `prep-android-recreation.log`, `prep-android-owner-recreation.png`, and `prep-android-owner-handoff.png`.

At handoff the Pixel is the sole emulator, TalkBack is installed and disabled, and Metro serves the candidate on loopback with two workers. Begin with Android Owner. Enable **Settings → Accessibility → TalkBack → Use TalkBack**, return to DormioStay through Recents, and open **Account** if needed. For Tenant, use **Account → Sign Out**, then **Sign In → Sign in to DormioStay → Profile** with the Tenant credentials. On a VoiceOver-capable iPhone with the candidate and a reachable hostname-verified fixture endpoint, enable **Settings → Accessibility → VoiceOver** and follow the same role-specific sign-in and navigation. No physical iPhone was reported by Xcode. The current localhost-only fixture is reachable by the simulator and ADB-reversed Pixel. Physical iPhone fixture access remains to be arranged.

Complete the five steps in §8.2 once for each reader and role. On both readers, swipe right/left to traverse and double-tap to activate. Record the exact speech and focus after invalid Save, successful Save and Discard, and the saved value on reopening. Check the iOS Owner email audit finding explicitly. Record enlarged traversal at Android 2.0 and iOS Accessibility Extra Large, then restore the starting size. All four spoken records are pending owner interaction.

## 9. Independent decision on the earlier nine-path accessibility correction

**T-14P CORRECTIONS APPROVED — MERGE BLOCKED PENDING SPECIFIED EVIDENCE**

The correction against PR #33 head `76e92e06a333809032904a936b00f2ee1bb01ac1` consists of the nine modified paths in §8.3. Against the recorded main base, the candidate contains 33 paths (19 modified, 14 added). This review used Gemini’s recorded results in §2, the before-merge criteria in §5 and the subsequent runtime observations through §8.5.

**Shared components and navigation.** Button applies target dimensions to the Pressable and retains its press handler, focus styling, loading guard and disabled/busy semantics. Screen remeasures the heading and subtitle. AccountSummaryCard remeasures its own subtree, which includes the account actions. Neither keys the profile form on font scale. Tenant Profile hides its duplicate navigator bar, keeps the five destinations in the scrollable bar and sends authenticated Explore to `/tenant`. Guest Explore and existing callers retain the default `/`. Owner Account retains its navigator tabs and uses its scrollable page heading. The saved 28/28 profile, guest-navigation and showcase tests cover target styling, the authenticated Explore destination, selected Profile tab and text subtree remounting. Typecheck and changed-file lint passed. The mocked rerender tests do not exercise Android activity recreation or native reader focus.

| Original T-14P acceptance area | Independent disposition |
| --- | --- |
| Own-account reads, cross-user isolation, protected fields, role-specific allowlists, Owner status source, dedicated email/password flows, existing database and test coverage | Carry forward §§1–7. The correction touches presentation and navigation. The role checks, authentication transports, session ownership, query and mutation isolation, API payload construction, database grants and RLS are unchanged. The unavailable Owner workflow still grants no approval. |
| Persisted updates, validation, loading/error/expired/offline/success/optional states, Web keyboard access | Retain the recorded unit/component evidence and the six authenticated Tenant/Owner persistence walkthroughs across Web, Android and iOS. Web keyboard observations and native keyboard-open Save and invalid-input observations remain applicable. |
| Native targets and enlarged text | The previously undersized Save now measures 336 × 50 pt on iOS and 382 × 50 dp at Android default size. The recorded enlarged captures and visible clipped-text audits support the header, summary and measured controls on the inspected screens. |
| Native screen-reader labels and behavior | **Open before merge.** The original native accessibility criterion is qualified by Frontend Specification Part C, which requires testing VoiceOver and TalkBack names, roles, values, states, reading order, focus and validation announcements. Section 5 explicitly places these observations before merge. Geometry, accessibility trees, Jest assertions and clipped-text audits establish only part of that behavior. |

**Minimum outstanding evidence**

1. Complete §8.2 for **TalkBack/Tenant, TalkBack/Owner, VoiceOver/Tenant and VoiceOver/Owner**. Record actual utterances and focus order, selected/disabled states, keyboard-open invalid Save, focus at the first invalid field or error summary, recovery, success and Discard at the specified text sizes. On iOS Owner, explicitly record the email label, the spoken value and its read-only context. The enlarged multi-category email-label audit failed. Close it with intelligible VoiceOver evidence or correct the accessible label/value and recheck that field.
2. During the Android enlarged-text check, begin on Account with a disposable unsaved edit, change the system size through Settings and return via Recents without a route intent. Record the route, draft, focus and recovery. The observed return to Welcome is real. Session survival and successful re-entry do not establish draft retention. The root-layout overlay occurred only in the recorded intent-injection run. If ordinary use silently discards the edit or prevents accessible recovery, correct the affected lifecycle behavior and recheck that path.
3. Obtain successful applicable CI, including the existing mandatory gates, on the actual final PR revision after authorized publication. The green runs in §6 cover the published head. Independent review finds no demonstrated mandatory source change in this nine-path patch at this checkpoint. Confirmed failures in the outstanding checks require a focused correction before merge.

All 31 readiness IDs, pre-launch DPDP requirements, public authentication activation gates and deferred premium UI refinement retain their recorded status. This decision changes only this report.

### 8.6 Android draft retention & email-label accessibility correction

- **Root causes & durable correction:**
  1. **Native activity recreation (`apps/mobile/plugins/with-android-font-scale.cjs`, `apps/mobile/app.config.ts`):** Added a durable `withAndroidManifest` Expo config plugin adding `fontScale` to `.MainActivity` `android:configChanges` (without disabling font scaling). Verified via one incremental debug build (`:app:assembleDebug -PreactNativeArchitectures=arm64-v8a --max-workers=2`, `JAVA_HOME=/opt/homebrew/opt/openjdk@17`) and `aapt dump xmltree` (`android:configChanges=0xc0000fb0`, `CONFIG_FONT_SCALE` bit `0x40000000` set), then restored the clean debug manifest (`apps/mobile/android/app/src/debug/AndroidManifest.xml`, no release trust changes).
  2. **Background revalidation unmount (`apps/mobile/app/owner/_layout.tsx`, `apps/mobile/app/tenant/_layout.tsx`, `apps/mobile/app/tenant/profile.tsx`, `apps/mobile/src/components/own-profile-section.tsx`):** Kept `<Tabs>` and `<AccountProfile>` mounted behind an opaque `Checking session` overlay (`pointerEvents="none"`, `accessibilityElementsHidden`, `importantForAccessibility="no-hide-descendants"`) when `status === 'loading'` and an authenticated role-matching `user` is present during foreground revalidation, while still unmounting `<Tabs>` and redirecting when `user === null` or session validation fails.
  3. **Background query refetch & save-race preservation (`apps/mobile/src/components/profile-editor.tsx`):**
     - `useEffect` calls `reset(toFormDefaults(data.profile), { keepDirtyValues: true })` so background `TanStack Query` refetches update the saved baseline without discarding dirty edits.
     - `handleSavePress` enforces a synchronous `saving.current` double-submit guard outside `handleSubmit(...)` (satisfying `react-hooks/refs`), snapshots `submitted = getValues()`, and on resolved `saved` (`onSave(payload)`) calls `reset(toFormDefaults(saved))` and re-applies any fields modified while the `PATCH` was pending (`current[field] !== submitted[field]`) via `setValue(field, current[field], { shouldDirty: true })`.
     - Newer edits remain dirty and can be saved or discarded (reverting to the new `saved` baseline), while failed, aborted, or stale (`undefined`) responses never reset the form. Sensitive profile drafts are never persisted to disk.
  4. **Same-user session replacement & revalidation isolation (`apps/mobile/src/providers/auth-context.tsx`, `apps/mobile/src/components/own-profile-section.tsx`, `apps/mobile/app/owner/_layout.tsx`, `apps/mobile/app/tenant/_layout.tsx`):**
     - Added `sessionGeneration` and `validated` ref in `AuthProvider`; `credentialForUser` throws `'Session changed before request'` while `!validated.current`, and `refreshSession` / `login` clear `queryClient` and increment `sessionGeneration` on token replacement or user change.
     - `OwnProfileSection` keys `<AccountProfile>` by `JSON.stringify([user.id, sessionGeneration])` (clearing drafts on logout, account switch, or same-user session replacement) and gates `profileQuery` with `enabled: status === 'authenticated'`.
     - `OwnerLayout` and `TenantLayout` dismiss the keyboard on `revalidating` (`useLayoutEffect`), hide `<Tabs>` with `display: revalidating ? 'none' : 'flex'`, `pointerEvents={revalidating ? 'none' : 'auto'}`, `accessibilityElementsHidden={revalidating}`, and `importantForAccessibility={revalidating ? 'no-hide-descendants' : 'auto'}` behind the `Checking session` indicator.
- **Android draft-retention runtime verification (`Pixel_8_Pro`, `font_scale` `1.0` → `2.0`, Recents return without external route intent):**
  - **Owner (`Owner Account`, `/owner/account`):** `Full name='Karma Pixel Profile'` (`height_px=150`) → entered unsaved draft `'Owner Draft Test'` → opened `DISPLAY_SETTINGS`, set `font_scale=2.0`, returned via `KEYCODE_APP_SWITCH` Recents → remained on `Owner Account` with `'Owner Draft Test'` retained (`height_px=186`); `Discard Unsaved Changes` restored `'Karma Pixel Profile'`; `Save Changes` persisted `'Karma Pixel Profile V2'` at `font_scale=2.0`; restored `'Karma Pixel Profile'` and `font_scale=1.0`.
  - **Tenant (`Student Profile`, `/tenant/profile`):** `Full name='Aarav Pixel Profile'` (`height_px=150`) → entered unsaved draft `'Tenant Draft Test'` → opened `DISPLAY_SETTINGS`, set `font_scale=2.0`, returned via `KEYCODE_APP_SWITCH` Recents → remained on `Student Profile` with `'Tenant Draft Test'` retained (`height_px=186`); `Discard Unsaved Changes` restored `'Aarav Pixel Profile'`; `Save Changes` persisted `'Aarav Pixel Profile V2'` at `font_scale=2.0`; restored `'Aarav Pixel Profile'` and `font_scale=1.0`.
- **iOS Owner email-label & focused regression verification:** Preserved `accessibilityLabel={`Email address: ${account.email}, read-only`}` in `apps/mobile/src/components/profile-editor.tsx`. Affected verification passed: `auth-guards.test.tsx`, `native-auth-screens.test.tsx`, `native-auth-lifecycle.test.tsx`, `native-profile-screens.test.tsx`, and `with-android-font-scale.test.ts` (**45/45 passed across 5 suites**, covering deferred `PATCH` save-race preservation, failed `PATCH` draft retention, same-user `sessionGeneration` replacement, `credentialForUser` revalidation blocking, and layout `pointerEvents` / `accessibilityElementsHidden` / `importantForAccessibility` / `display: 'none'` isolation), `npm run typecheck` (`0` errors), and `eslint --max-warnings 0` on all changed files.
- **Updated cumulative correction manifest (against PR #33 head `76e92e06a333809032904a936b00f2ee1bb01ac1`):**
  - Modified (15): `apps/mobile/app.config.ts`, `apps/mobile/app/owner/_layout.tsx`, `apps/mobile/app/tenant/_layout.tsx`, `apps/mobile/app/tenant/profile.tsx`, `apps/mobile/src/__tests__/auth-guards.test.tsx`, `apps/mobile/src/__tests__/native-auth-lifecycle.test.tsx`, `apps/mobile/src/__tests__/native-auth-screens.test.tsx`, `apps/mobile/src/__tests__/native-profile-screens.test.tsx`, `apps/mobile/src/components/bottom-tab-bar.tsx`, `apps/mobile/src/components/own-profile-section.tsx`, `apps/mobile/src/components/profile-editor.tsx`, `apps/mobile/src/components/screen.tsx`, `apps/mobile/src/components/ui.tsx`, `apps/mobile/src/providers/auth-context.tsx`, `docs/T-14P Verification Report.md`.
  - Added (2): `apps/mobile/plugins/with-android-font-scale.cjs`, `apps/mobile/src/__tests__/with-android-font-scale.test.ts`.
- **Remaining merge conditions:**
  1. Owner spoken accessibility observations (`§8.2`) for **TalkBack/Tenant, TalkBack/Owner, VoiceOver/Tenant, and VoiceOver/Owner** (`Pixel_8_Pro` at `font_scale=1.0`, Metro `8082` with 2 workers, local HTTPS fixture `8443`, and Docker PostgreSQL/Redis remain running for TalkBack inspection; physical-device VoiceOver remains pending an attached VoiceOver-capable iPhone with reachable HTTPS fixture access).
  2. Focused independent correction approval (Astra) and mandatory GitHub CI on the final published PR revision.

## 10. Final focused save-race and session-isolation decision

**T-14P CORRECTIONS APPROVED — REMAINING SPECIFIED VERIFICATION AND CI GATES ONLY**

The read-only remote lookup confirmed the main and PR revisions in the header. The final working-tree correction consists of exactly the **15 modified and two added paths enumerated in §8.6** against that PR head. Against main the complete candidate has 21 modified and 16 added paths. The Git index is empty. The unrelated untracked Finder icon is outside both manifests.

### Source findings and focused verification

- **Response ownership.** Before this pass, the original query and form could both survive while foreground validation awaited a replacement credential. An old PATCH could then populate the cache or a late 401 could remove it and start a competing refresh. The mutation now checks its form lifetime, original query and live validated credential before applying either outcome. The provider binds credential lookup to the generation that issued the callback. Cache clearance and remount by user ID and generation also apply when the same account replaces its token.
- **Regression evidence.** Four cases in `native-profile-screens.test.tsx` mount the real AuthProvider and editor with a real QueryClient and deferred test transports. Both success and 401 settle either while the replacement’s authenticated read is pending or after validation finishes. Assertions cover the original and replacement cache and provider profile, the absence of an extra refresh, the old callback being rejected, the abort signal after remount, the replacement credential used for the read and the clean replacement form. The separate draft test now retains its provider hierarchy across rerenders and exercises replacement, logout and subsequent sign-in as another Owner.
- **Form reconciliation.** Save marks the edited fields at press time and tracks further user input through validation and the PATCH. On success the server response becomes the baseline. Later field edits are reapplied and their dirty state is computed against that baseline. Discard uses the current form baseline. A refetch updates clean fields, preserves newer edits even if they equal the old baseline, and clears dirtiness when a draft matches the server. A transient read failure shows Retry alongside an existing draft. Initial read failure and access denial still take the error path. Failed saves keep the draft. Stale completions leave the replacement form alone.
- **Assertions for user input.** Two synchronous accessibility activations before validation settles produce one PATCH. The test edits the submitted name back to its original value, delivers a different background refetch, then resolves the PATCH. The edit survives, Save and Discard remain available, and Discard restores the PATCH result. Further assertions exercise a visible offline error with the draft still editable and a matching server baseline disabling Save.
- **Layout, font scale and email.** Both layouts dismiss the keyboard on entry to revalidation and retain the authorized role subtree with display, touch and native accessibility access disabled. Loss of identity removes the subtree. The §8.6 guard assertions cover both layouts. The registered Expo manifest plugin and its idempotence test preserve the existing activity flags and add `fontScale`. The earlier packaged flag and Pixel results still apply. The selectable Owner email retains its explicit label, address and read-only context.
- **Run accounting.** Retain Gemini’s 45/45 in five suites as prior evidence. This pass ran name-filtered native-profile cases only. The PATCH/draft filter passed all 11 selected cases, the read-error/refetch filter passed all three selected cases, and the strengthened logout/account-switch and visible-offline assertions each passed their individual rerun. These selections overlap. Unselected cases were excluded by the filter. An intermediate two-press test called a missing host handler and left a queued mock in that failed run. The corrected test uses the actual accessibility click handler and resets transport mocks between cases. Final mobile TypeScript, ESLint with zero warnings, and Prettier checks on the edited TypeScript files passed.

### Mandatory evidence still open

1. **Final-candidate device lifecycle regression, before merge.** Incorporate a background/foreground cycle into the pending native reader observations on Android and iOS. Start on the authenticated profile with the keyboard open and a disposable draft. During a controlled revalidation delay verify that only the checking state is accessible, the keyboard dismisses, and touch and reader traversal cannot reach protected controls. Return through Recents or the app switcher. With the same session verify the route, draft, restored interaction and usable reader focus, then Discard and check the saved value. Include the Android Settings font-size change on the final layout. The two earlier Pixel runs establish the plugin and earlier draft-retention behavior. They predate the final hide/show and response changes. The deferred credential/PATCH orderings have deterministic component coverage.
2. **Actual reader observations.** All four §8.2 records remain pending for TalkBack/Tenant, TalkBack/Owner, VoiceOver/Tenant and VoiceOver/Owner, including enlarged text, focus order, announcements, invalid Save, recovery, successful Save and Discard. Record the spoken iOS Owner email address and read-only context. The existing iOS audit finding remains open until verified on a VoiceOver-capable iPhone with verified HTTPS fixture access.
3. **Publication and CI.** Successful applicable GitHub checks on the owner-authorized final PR revision remain mandatory. The §6 green checks cover the published head. Ticket closure still requires authorized merge, passing post-merge CI and applicable staging verification.

All 31 operational readiness IDs retain their recorded status. The fixes introduce no new migration, grant, service or secret. Public auth activation, pre-launch DPDP requirements and deferred premium UI refinement retain their existing gates.

### 10.1 Final-candidate verification & remaining blockers

- **Automated & hygiene closure (17-path correction against PR #33 head `76e92e06a333809032904a936b00f2ee1bb01ac1`; 37-path complete candidate against main: 21 modified, 16 added):**
  - Affected Mobile Jest suites (`native-auth-screens.test.tsx`, `native-auth-lifecycle.test.tsx`, `native-profile-screens.test.tsx`, `auth-guards.test.tsx`, `with-android-font-scale.test.ts`): **49/49 passed across 5 suites**.
  - `npm run typecheck` (`0` errors), `npm run config:check` (passed), `eslint --max-warnings 0` on all 16 changed code/test paths (`0` errors/warnings), `npx prettier --check` on all 17 candidate paths (`passed`), `git diff --check` (`passed`).
  - Clean debug manifest verified (`apps/mobile/android/app/src/debug/AndroidManifest.xml` SHA-256 `fb1795032c764d975376e1612ab7022058eca2268a45efbe731a47a5d3ac0f60`; `apps/mobile/android/app/src/debug/res` absent); Git index empty; no temporary certificates, credentials, or runtime artifacts in the candidate (`Icon\r` remains untracked/excluded).
- **Final-candidate Android device lifecycle regression (`Pixel_8_Pro`, `emulator-5554`, Dec 10 debug APK with `CONFIG_FONT_SCALE`):**
  - **Owner (`Owner Account`):** Typed `'Owner Draft Test'` with keyboard open (`mInputShown=True`) → `DISPLAY_SETTINGS` `font_scale=2.0` → returned via Recents (`KEYCODE_APP_SWITCH`, no route intent) → keyboard dismissed (`mInputShown=False`), route retained, `'Owner Draft Test'` preserved (`height_px=186`), `Discard Unsaved Changes` restored `'Karma Pixel Profile'`, `Save Changes` persisted `'Karma Pixel Profile V2'` at `font_scale=2.0`, restored `'Karma Pixel Profile'` and `font_scale=1.0`.
  - **Tenant (`Student Profile`):** Typed `'Tenant Draft Test'` with keyboard open (`mInputShown=True`) → `DISPLAY_SETTINGS` `font_scale=2.0` → returned via Recents (`KEYCODE_APP_SWITCH`, no route intent) → keyboard dismissed (`mInputShown=False`), route retained, `'Tenant Draft Test'` preserved (`height_px=186`), `Discard Unsaved Changes` restored `'Aarav Pixel Profile'`, `Save Changes` persisted `'Aarav Pixel Profile V2'` at `font_scale=2.0`, restored `'Aarav Pixel Profile'` and `font_scale=1.0`.
- **Exact remaining blockers before merge:**
  1. **TalkBack/Tenant & TalkBack/Owner (`§8.2`):** Requires owner spoken observation on `Pixel_8_Pro` (left running at `font_scale=1.0` with Metro `8082`, HTTPS fixture `8443`, and Docker Postgres/Redis `dormiostay_t03_test_t14p`, Redis flushed).
  2. **VoiceOver/Tenant & VoiceOver/Owner (`§8.2`, including spoken iOS Owner email address & read-only context):** `xcrun devicectl list devices` reports physical iPhone `00008120-001238C22201A01E` `unavailable` (disconnected). Requires attaching a VoiceOver-capable iPhone with reachable hostname-verified HTTPS fixture access.
  3. **Controlled publication & mandatory GitHub CI** on the owner-authorized final PR revision (followed by authorized merge, post-merge CI, and applicable staging verification).

### 10.2 Mobile CI regression correction (post-`4ddabc6`)

- **Failed CI runs on `4ddabc6733feeb5dbb352fab6cfc1144c0db5bbf`:**
  - Push CI #129 (`48552237799`): `api` (`149172018067`) `success`, `web` (`149172017889`) `success`, `mobile` (`149172017524`) `failure` at Step 7 (`Run npm run test:mobile`).
  - PR CI #130 (`48552249337`): `api` (`149172058491`) `success`, `web` (`149172059254`) `success`, `mobile` (`149172059100`) `failure` at Step 7 (`Run npm run test:mobile`).
- **Exact failing test & root cause:** `apps/mobile/src/__tests__/guest-navigation-and-hero.test.tsx` (`V5 Guest Navigation & Authentication Gates › Guest Profile Screen › shows genuine guest state with auth actions and public Sikkim guides`) threw `Error: useAuth must be used inside AuthProvider` because `TenantProfileScreen` (`apps/mobile/app/tenant/profile.tsx`) called `useAuth()` directly when rendered outside `<AuthProvider>`.
- **Minimum correction:** Switched `apps/mobile/app/tenant/profile.tsx` from `useAuth()` to `useOptionalAuth()` (`const showGuest = isGuest && !(auth?.status === 'loading' && auth.user?.role === 'tenant')`), and exposed `useOptionalAuth` in the `auth-context` mocks in `apps/mobile/src/__tests__/showcase.test.tsx` and `apps/mobile/src/__tests__/native-profile-screens.test.tsx`.
- **Complete Mobile verification:** `npm run lint:mobile` (`0` errors/warnings), `npm run typecheck:mobile` (`0` errors), `npm run test:mobile` (**212/212 passed across 24 suites**, including `guest-navigation-and-hero.test.tsx`, `showcase.test.tsx`, `auth-guards.test.tsx`, `native-profile-screens.test.tsx`, `native-auth-lifecycle.test.tsx`, and `native-auth-screens.test.tsx`), `npm run config:mobile` (`passed`), `npm run format:check` (`passed`), and `git diff --check` (`passed`).
- **Exact updated correction manifest:**
  - Against `4ddabc6733feeb5dbb352fab6cfc1144c0db5bbf` (4 modified): `apps/mobile/app/tenant/profile.tsx`, `apps/mobile/src/__tests__/native-profile-screens.test.tsx`, `apps/mobile/src/__tests__/showcase.test.tsx`, `docs/T-14P Verification Report.md`.
  - Cumulative against `76e92e06a333809032904a936b00f2ee1bb01ac1` (18 paths: 16 modified, 2 added) and against `main` (38 paths: 22 modified, 16 added).
- **Independent-review impact assessment:** Narrow `useAuth` → `useOptionalAuth` swap in `TenantProfileScreen` (matching `SessionProvider`) plus test-mock alignment in `showcase.test.tsx` and `native-profile-screens.test.tsx`; zero change to authentication boundaries, `AuthProvider`, `sessionGeneration`, `OwnerLayout`/`TenantLayout` revalidation isolation, `ProfileFormCard` save-race reconciliation, or `fontScale` draft retention.
- **Remaining merge conditions:** TalkBack/Tenant, TalkBack/Owner, VoiceOver/Tenant, and VoiceOver/Owner spoken observations (`§8.2`), publication and passing CI on the updated PR #33 revision, and explicit final merge authorization.

## 11. Final CI, iOS Simulator Audit, and Explicit VoiceOver Pre-Release Deferral

- **Final PR #33 CI evidence (`1e0486e189b4cb8473dc3ce46bb627633e7432f6`):**
  - Push CI #131 (`48556576863`): `api` (`149187328666`), `web` (`149187328795`), `mobile` (`149187328148`) — all `completed / success`.
  - PR CI #132 (`48556591023`): `api` (`149187377467`), `web` (`149187377001`), `mobile` (`149187377586`) — all `completed / success`.
  - All 10 mandatory enforcement gates and 30 distinct integration identities are covered by the passing `api` CI steps (`ci.yml` lines 107–183; raw GitHub Actions job logs return `HTTP 403` unauthenticated and `gh` is not installed locally). Verified test counts: Mobile `212/212` across 24 suites, Web `169/169`, API `767` passed (`35` expected offline skips). GitHub Actions Node.js 20 deprecation warnings are tracked separately.
- **iOS Simulator XCUITest audit (`iPhone 18 Pro`, `Review.xcodeproj` `testInspect`):**
  - Owner (`Large` and `Accessibility Extra Large`): `TEST EXECUTE SUCCEEDED`, 0 audit issues (`Save Changes` `336.0 × 50.0 pt`), confirming `Email address: ${account.email}, read-only` closed the prior Owner email audit finding.
  - Tenant (`Large`): `TEST EXECUTE SUCCEEDED`, 0 audit issues. (`Accessibility Extra Large`): `OwnProfileSection` (`AccountSummaryCard` and `ProfileFormCard`) passed, while static support footer text in `apps/mobile/app/tenant/profile.tsx` flagged `AUDIT ISSUE 8 Label not human-readable element=dormiostay@gmail.com`. Simulator audits do not constitute actual spoken VoiceOver verification.
- **Explicit owner-authorized pre-production-release VoiceOver deferral (timing change only, not a waiver):**
  - **Responsible verifier:** Manish Kumar Baitha, project owner, with agent-assisted verification.
  - **Deadline:** Before public production release.
  - **VoiceOver/Tenant:** Pending.
  - **VoiceOver/Owner:** Pending.
  - **Tenant support email intelligibility (`dormiostay@gmail.com`):** Pending.
  - **Owner read-only email context:** Pending.
  - **Spoken labels, roles, states, traversal, validation announcements, focus recovery, and successful save feedback:** Pending.
  - Public production release remains blocked until these requirements pass and any confirmed accessibility defects discovered during verification are resolved.
- **Android TalkBack (`§8.2`):**
  - **TalkBack service & technical limitation:** Enabled `com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService` (`17.0.0.889642762`, `Explore by touch=true`, `Display speech output=true`) on `Pixel_8_Pro` (`emulator-5554`, Android 17). Headless ADB automation cannot capture direct TalkBack swipe traversal or spoken TTS output: `adb shell input` bypasses `TouchExplorer` (verified on Welcome `Get Started`), `/dev/input/event1` (`virtio_input_multi_touch_1`) is `crw-rw---- root input` (denying `sendevent`), `adb emu event send` (`EV_ABS` + `EV_KEY:BTN_TOUCH:1` + `EV_SYN:0:0`) does not drive `TouchExplorer`, and `uiautomator dump` exits `137` while `TalkBackService` holds the accessibility lock. Direct spoken TalkBack TTS output and swipe-gesture focus order therefore remain **UNVERIFIED** via headless ADB.
  - **Owner manual testing note:** The owner indicated manual TalkBack testing was performed, but detailed §8.2 observations were not recorded and are not fabricated here.
  - **Strongest available alternative evidence (UIAutomator + Jest RNTL + final-candidate runtime, `§8.3`, `§8.4`, `§10.1`, `212/212` Mobile tests):** Verified for both Tenant and Owner: read-only `Account Summary` + Owner `not_available` status, absence of Tenant preferences on Owner, Tenant `Gender:` radio `checked` state, `Save Changes` `disabled` vs. `enabled` state, keyboard-open (`mInputShown=true`) validation errors (`Maximum budget must be greater than or equal to minimum budget.` and `Phone number must be 7-20 valid phone characters.`), `Profile updated successfully.` + cold-reopen persistence + `Discard Unsaved Changes` recovery, and `font_scale` `1.0` → `2.0` Recents return with `Keyboard.dismiss()`, route retention, and unsaved draft retention (`§10.1`).
  - **Cleanup verified:** TalkBack disabled (`accessibility_enabled=0`, `enabled_accessibility_services` deleted), `font_scale=1.0` restored, `Pixel_8_Pro` shut down, Metro (`8082`) and temporary HTTPS API (`8443`) stopped, and Docker PostgreSQL/Redis (`dormiostay-postgres-1`, `dormiostay-redis-1`, `dormiostay_t03_test_t14p`), certificates, and artifacts preserved.
  - **Independent acceptance decision:** Astra returned **`T-14P ACCEPTANCE APPROVED — EXPLICIT OWNER DEFERRAL AND MERGE AUTHORIZATION REQUIRED`**, permitting explicit owner deferral of the direct spoken Android TalkBack (`TalkBack/Tenant`, `TalkBack/Owner`) and physical iPhone VoiceOver (`VoiceOver/Tenant`, `VoiceOver/Owner`) §8.2 observations to the mandatory pre-production-release gate.
- **Explicit owner-authorized pre-production-release accessibility deferral (timing change only, not a waiver):**
  - **Responsible verifier:** Manish Kumar Baitha, project owner, with agent-assisted verification.
  - **Deadline:** Before public production release.
  - **Pending & release-blocking §8.2 records:**
    1. **Android TalkBack/Tenant:** Pending.
    2. **Android TalkBack/Owner:** Pending.
    3. **iOS VoiceOver/Tenant:** Pending.
    4. **iOS VoiceOver/Owner:** Pending.
  - **Preserved §8.2 scope:** Spoken labels, roles, states, bidirectional traversal, Tenant support email intelligibility (`dormiostay@gmail.com`), Owner read-only email context, spoken validation announcements, focus recovery, successful save feedback, and enlarged-text traversal.
  - **Release block:** Public production release remains blocked until all four records pass and any confirmed accessibility defects are resolved. Direct spoken accessibility verification is not claimed as complete at merge.
