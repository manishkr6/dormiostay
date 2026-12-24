# DormioStay T-16M Verification Report

## 1. Baseline and Scope

- **Ticket:** T-16M — Native Host Application and Private Verification Documents
- **Branch:** `feat/t16m-native-host-application`
- **Base `main`:** `2769556dca811f3450f42b1e0a4ae48ee3fce770` (T-16 closed, PR #35 merged, post-merge CI #143 `48717217158` passed)
- **Authoritative Dependencies & Baseline Preserved:**
  - `expo`: `57.0.33`, `expo-router`: `57.0.31`, `expo-file-system`: `57.0.7`, Mobile `react` / `react-dom`: `19.2.3`, Web `react` / `react-dom`: `19.3.1`
  - **Authorized dependency addition:** `expo-document-picker` `57.0.3` (`57.0.3` installed in `apps/mobile/package.json` and root `package-lock.json`)
  - **Permissions preserved:** `blockedPermissions` in `apps/mobile/app.config.ts` untouched; no extra storage, camera, or media-library permissions requested (`ExpoDocumentPicker` uses Android `ACTION_OPEN_DOCUMENT` and iOS `UIDocumentPickerViewController`).
  - **Pre-existing artifacts & baseline preserved:** Untracked `Icon\r` preserved; all 31 operational readiness IDs preserved; 4 deferred T-14P spoken accessibility records remain mandatory pre-production-release gates; hosted R2/Neon prerequisites, DPDP requirements, and disabled hosted authentication (`AUTH_ENDPOINTS_ENABLED=false`) remain preserved.

## 2. Final Candidate Manifest (12 Files)

### Modified (6)

- `docs/Operational Readiness Checklist.md` — recorded the native build-time storage origin and two pending T-16M spoken observations under the existing release process.
- `.env.example` — documented `EXPO_PUBLIC_R2_UPLOAD_ORIGIN` (public HTTPS origin of the private R2 upload account).
- `apps/mobile/package.json` — added `expo-document-picker` `57.0.3`.
- `package-lock.json` — updated lockfile for `expo-document-picker@57.0.3`.
- `apps/mobile/app/owner/_layout.tsx` — allowed `/owner/application` route (`href: null` in Owner Tabs, reachable from `/owner/account`).
- `apps/mobile/app/owner/account.tsx` — added `Host Verification Application` shortcut button navigating to `/owner/application`.

### Added (6)

- `apps/mobile/src/lib/host-application-api.ts` — Owner host application API client, `validateStorageUploadUrl` (strict HTTPS, `EXPO_PUBLIC_R2_UPLOAD_ORIGIN` + `*.r2.cloudflarestorage.com` without port, or development-only configured API origin `/__local_r2/`), `uploadDocumentDirectToR2` (`expo/fetch` raw-byte `PUT`, `If-None-Match: *`, `Content-Type`, `Content-Length`, `credentials: 'omit'`, `redirect: 'error'`, explicit `res.redirected` / cross-origin rejection, 120s timeout + abort forwarding), `containsFullAadhaarNumber`, and session-keyed TanStack Query hooks.
- `apps/mobile/src/lib/document-picker.ts` — `pickVerificationDocument`, `readDocumentBytes`, and `cleanupTemporaryDocumentCopy` using `expo-document-picker` and Expo 57 `File`/`Paths` (`expo-file-system`), enforcing PDF/JPG/PNG and 5 MB limit, cancelling cleanly, and removing only app-cache copies.
- `apps/mobile/src/components/host-application-section.tsx` — accessible native Owner host application form (`OwnerForm` keyed by `${user.id}:${sessionGeneration}`), status tracker (`draft`, `submitted`, `needs_info`, `approved`, `rejected`), dynamic T-15 `locations` chips, 12-digit Aadhaar rejection, upload lifecycle states (`preparing`, `uploading`, `confirming`, `completed`, `failed`, `cancelled`), `409 DUPLICATE_DOCUMENT` reconciliation, `submitted`/`approved` lock, `AbortController` + `alive` lifecycle binding across picker/presign/upload/confirm, and `requireBearer()` foreground-resume recovery.
- `apps/mobile/app/owner/application.tsx` — Owner host application screen wrapper using the shared `Screen` safe-area and keyboard layout.
- `apps/mobile/src/__tests__/host-application.test.tsx` — focused Jest/RNTL unit, transport-contract, and stale-session regression tests.
- `docs/T-16M Verification Report.md` — this verification report.

## 3. Astra Independent Review Findings & Targeted Corrections

1. **Native storage upload transport (`expo/fetch`):**
   - **Finding:** `uploadDocumentDirectToR2` previously used React Native's global `fetch`, whereas verified native redirect rejection and cookie isolation evidence applies to `expo/fetch`, and R2 upload URLs needed strict origin pinning (`EXPO_PUBLIC_R2_UPLOAD_ORIGIN`).
   - **Correction:** Switched `uploadDocumentDirectToR2` default transport to `fetch as expoFetch` from `expo/fetch`, added `EXPO_PUBLIC_R2_UPLOAD_ORIGIN` validation in `validateStorageUploadUrl` (preserving local dev `/__local_r2/` HTTPS fixture support), enforced `res.redirected` / cross-origin `res.url` rejection, bounded size (`1..5 MB`), and added a 120s `AbortController` timeout.
2. **Document-picker & upload session isolation:**
   - **Finding:** Native `ExpoDocumentPicker` can return after the initiating authenticated session has ended, switched accounts, or reauthenticated, and initial `requireBearer` needed to distinguish temporary Android `onActivityResult` -> `AppState` foreground revalidation from genuine session replacement or expiration.
   - **Correction:** Keyed `OwnerForm` on `${user.id}:${sessionGeneration}` so logout, account switch, or same-owner reauthentication unmounts the stale form, flips `alive.current = false`, and aborts `operation.current` (`AbortController`). `signal.aborted` is checked after every `await` (picker, draft save, `readDocumentBytes`, presign, R2 `PUT`, confirm), `finally` always cleans up `temporaryCopy`, and `requireBearer(signal)` yields briefly only while `alive.current && !signal.aborted` for Android `ACTION_OPEN_DOCUMENT` foreground `AppState` revalidation before failing closed (`Session validation failed.`).

## 4. Prior Automated Mobile Verification

Gemini's corrected 11-file candidate produced the following results. Section 8 records verification after independent review changes.

- `npm run lint:mobile` (`eslint . --max-warnings 0`): **PASS** (0 errors, 0 warnings)
- `npm run typecheck:mobile` (`tsc --noEmit`): **PASS** (`0` errors)
- `npm run test:mobile` (`jest --runInBand`): **PASS** — **25 passed suites, 223 passed tests** (up from 213 baseline tests; includes all 10 test cases/parameterized runs in `src/__tests__/host-application.test.tsx` covering `expo/fetch` default transport + redirect rejection, `If-None-Match: *` + `credentials: 'omit'` + zero auth headers, picker validation/cache cleanup, `409 DUPLICATE_DOCUMENT` reconciliation, account-switch draft isolation, unmount late-picker discard + cleanup, unvalidated-credential fail-closed, and same-owner reauth `sessionGeneration` abort).
- `npm run config:check --workspace @dormiostay/mobile`: **PASS** (`development`, `preview`, `production` variants and EAS isolation verified)
- `npm run export:check --workspace @dormiostay/mobile`: **PASS** (Web, iOS, and Android bundles exported cleanly; `apps/mobile/dist` removed)
- `npm run format:check` (`prettier --check .`) and `git diff --check`: **PASS**

## 5. Native Runtime Verification (iOS & Android)

### Prior Full Walkthrough (Preserved)

- Full iOS (`iPhone 18 Pro` XCUITest `testHostApplicationLifecycle`, 55.062s) and Android (`Pixel_8_Pro` ADB/UIAutomator `ANDROID_FLOW_SUCCESS`) walkthroughs verified login, draft save, PDF pick/upload/confirm, submit, `submitted` lock, reopen persistence, and enlarged-text layout (`t16m_ios_doc_uploaded.png`, `t16m_ios_submitted.png`, `t16m_ios_reopen_large.png`, `t16m_android_doc_uploaded.png`, `t16m_android_submitted.png`, `t16m_android_reopen_large.png`).

### Targeted `expo/fetch` Transport Runtime Checks (Post-Correction)

Both platforms were verified one at a time against a local HTTPS FastAPI + conditional R2 double (`https://127.0.0.1:8443`, `dormiostay_t03_test_t14p`, synthetic `%PDF-1.4` `t16m_sample_id.pdf`, 303 bytes):

- **iOS (`iPhone 18 Pro` Simulator, existing binary reused):** XCUITest `testExpoFetchUpload` **PASS** (24.761s):
  - `POST /api/v1/owner/application` (`200 OK`) -> `POST /api/v1/owner/documents/presign` (`200 OK`) -> `PUT /__local_r2/...` (`200 OK`, `bytes=303`, `content_length=303`, `ctype=application/pdf`, `if_none_match=*`, `auth=False`, `cookie=False`) -> `POST /api/v1/owner/documents` (`201 Created`) -> `Verification document uploaded securely.` rendered.
- **Android (`Pixel_8_Pro` Emulator, incremental debug APK for temporary local HTTPS cert):** ADB/UIAutomator `ANDROID_EXPO_FETCH_UPLOAD_SUCCESS` **PASS**:
  - `ACTION_OPEN_DOCUMENT` selection of `t16m_sample_id.pdf` -> foreground-resume `GET /api/v1/auth/me` (`200 OK`) -> `POST /api/v1/owner/application` (`200 OK`) -> `POST /api/v1/owner/documents/presign` (`200 OK`) -> `PUT /__local_r2/...` (`200 OK`, `bytes=303`, `content_length=303`, `ctype=application/pdf`, `if_none_match=*`, `auth=False`, `cookie=False`) -> `POST /api/v1/owner/documents` (`201 Created`).
- **Cleanup Confirmed:** `iPhone 18 Pro` keychain reset and simulator shut down; `Pixel_8_Pro` emulator shut down; temporary Metro, HTTPS FastAPI, `/tmp` certs/scripts/PDF, and temporary Android debug `network_security_config` removed.

## 6. Accessibility Evidence & Conditional Acceptance

- **Automated & Structural Evidence:**
  - `host-application-section.tsx` provides explicit `accessibilityLabel` and `accessibilityRole` on all inputs, locality chips, document-type chips (`accessibilityState={{ selected }}`), and action buttons (`accessibilityState={{ disabled }}`); focuses `errorSummary` via `AccessibilityInfo.setAccessibilityFocus` and announces errors/upload stages via `AccessibilityInfo.announceForAccessibility` + `accessibilityLiveRegion="polite"`; enforces `minHeight: 48` touch targets and `flexWrap: 'wrap'` for enlarged text (visually verified in `t16m_ios_reopen_large.png` and `t16m_android_reopen_large.png`).
- **Limitation (Spoken Screen-Reader Verification):**
  - Direct spoken TalkBack (Android) and VoiceOver (iOS) observations on `/owner/application` have **not** been performed for T-16M (no physical iPhone VoiceOver hardware; TalkBack was not executed on `/owner/application`).
- **Decision.** T-16M requires accessibility to be checked at the ticket. The ticket gives no separate pre-publication deadline for direct spoken observations. Structural checks and enlarged-text walkthroughs supply ticket evidence. Frontend Specification Part C requires both readers to be tested, Technical Architecture allows later physical-device testing, and T-45 and the PRD launch checklist retain both platforms as release gates.
- **Owner authorization recorded (December 11, 2026):** Manish Kumar Baitha explicitly authorized deferring the two T-16M spoken accessibility observations (`Android TalkBack — Owner host application` and `iOS VoiceOver — Owner host application`) to the mandatory pre-production-release accessibility checkpoint. This is a verification timing change, not a waiver of accessibility requirements; both records remain **PENDING**, **UNVERIFIED**, and **RELEASE-BLOCKING** (responsible verifier: Manish Kumar Baitha; deadline: before public production release). All six screen-reader records (the 4 preserved T-14P records and these 2 T-16M records) must pass, and any confirmed accessibility defects must be resolved, before public production release.
- **Pending spoken observations.** Android TalkBack — Owner host application (`PENDING`) and iOS VoiceOver — Owner host application (`PENDING`). For each, Manish Kumar Baitha must verify form labels, roles, values, states and bidirectional focus traversal, document selection, upload progress, completion and error announcements, validation feedback and focus recovery, submitted and approved locked-state announcements, and enlarged-text usability. Record build, device, OS, date, observed speech and focus, defects and retests before public production release. Keep both entries pending until verified and retain the four separate T-14P entries.

## 7. Outstanding Pre-Release Requirements Preserved

- **Hosted Cloudflare R2:** Real R2 bucket privacy, CORS rules, and conditional-write (`If-None-Match: *`) behavior remain outstanding hosted integration gates before production release.
- **Hosted Staging Database:** Existing T-15/T-16 hosted staging migration and runtime grant prerequisites remain unchanged.
- **T-14P Spoken Accessibility Gates:** All 4 deferred TalkBack/VoiceOver records remain pending and mandatory before public production release.
- **DPDP & Feature Flags:** `AUTH_ENDPOINTS_ENABLED=false` and live email delivery disabled remain unchanged.


## 8. Resumed independent review

- Verified remote main at `2769556dca811f3450f42b1e0a4ae48ee3fce770`. The incoming 11-file candidate grew to 12 files with the operational readiness entry. The pre-existing untracked Finder icon is outside the manifest.
- Corrected cache-copy cleanup for Expo’s generated filename with a space or Unicode in the original extension. Regression coverage exercises rejected MIME and excludes encoded path separators from cleanup.
- A concurrent server lock could leave the old application editable after a rejected save or presign, and unsaved edits could mask server fields once locked. The screen now reloads on `APPLICATION_LOCKED` and renders persisted fields in submitted and approved states. The regression observes an edited draft, a rejected save, a fresh approved application and removal of write controls.
- The auth provider checks the captured generation, current owner, validation, foreground state and pending auth mutations at credential lookup. The keyed form aborts its controller on session replacement. Additional regressions hold the actual presign, PUT and confirm promises across replacement, inspect each signal, then resolve the old operation and check subsequent requests, cleanup and UI. Existing tests cover picker return after unmount, same-owner reauthentication, account switching, failed foreground validation, and retry with the same confirmation tuple after an ambiguous response. The T-16 duplicate response is scoped to the verified owner and storage key.
- Verified the hosted origin comparison against the T-16 signer and inspected the installed Expo transport’s redirect and cookie handling. A focused test confirms the default transport receives zero calls for missing or malformed hosted origin configuration. Section 5 supplies the retained Android/iOS successful upload evidence. The local HTTPS storage double supplies no evidence of hosted R2 readiness.
- Final focused run passed 15/15. The workflow commands `lint:mobile`, `typecheck:mobile`, `test:mobile` and `config:mobile` passed on Node 24.21.0. Jest passed 228/228 across 25 suites and emitted one React test-renderer `act` warning from a query notification. Root formatting passed. The earlier export check and device walkthroughs were reused. Remote candidate CI awaits authorized publication.
- The baseline T-16 verification report records 12 mandatory integration gates and 32 distinct identities. The resumed review changed neither the workflow nor the integration suite. DB-02/06/07, OPS-04/06, EMAIL-05 and AUTH-02 retain the hosted prerequisites described in Section 7 and the readiness checklist.
- **Final independent verdict:** `T-16M ACCEPTANCE APPROVED — EXPLICIT ACCESSIBILITY DEFERRAL AND PUBLICATION AUTHORIZATION REQUIRED` (recorded with dated owner authorization on December 11, 2026).

## 9. Follow-up: strict Owner onboarding lock (2026-12-24)

On `feat/post-verify-owner-onboarding`, verified Owners stay on the native host application until approved. Scope, tests, results and pending checks for both clients are in `docs/T-16 Verification Report.md`, section 7. Independent review, PR CI, merge and every simulator and device check are **PENDING**. The two spoken records in section 6 stay pending and must now also cover the locked header and Check approval status.
