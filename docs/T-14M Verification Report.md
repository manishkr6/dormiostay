# T-14M independent verification report

**T-14M INDEPENDENT REVIEW APPROVED — READY FOR CONTROLLED PUBLICATION**

The reviewed working tree is on `feat/t14m-native-auth-integration`. HEAD, the local tracking ref and a read-only lookup of GitHub main all returned `15e80ca13a399812bb734cb0a1a5e1374ae5d650`. GitHub Actions run `47277698406` on that base succeeded for API, Web and Mobile. This report covers implementation review only. Public authentication remains disabled. Publication, CI on the candidate, merge and staging verification are outstanding.

## Recovery and scope

The recovery report mixed the initial 151-test run with the later 183-test run, included an obsolete 25-file list, and described an obsolete shared Keychain key and route-param scrubbing. At intake Git showed 21 modified and 17 new candidate files, plus the unrelated Finder icon. The recovered Jest JSON verifies the later 183 tests in 22 suites. The retained export, simulator screenshots, generated platform properties, CocoaPods lock and successful Xcode build log establish distinct build and runtime checkpoints. The lockfile adds exactly one direct workspace dependency declaration for the already-resolved `expo-file-system@57.0.7`.

No interruption-time file hashes, independent Git revision or destination-side transport transcript were located in the workspace. The available thread history contains the resumed task. File timestamps cannot establish byte-for-byte equivalence or attribute edits to an individual. The rebuild and simulator navigation after the interruption are reported by the owner and recovery report. Exact source differences across that interruption remain unverified. Changes made by this review are identified below.

## Original ticket acceptance

Dependencies are T-04M, T-06, T-07, T-08, T-10, T-11 and T-12. The reviewed client uses the existing FastAPI contract. Web, API and CI paths have an empty candidate diff.

| Original requirement | Implementation and evidence | Decision |
| --- | --- | --- |
| Tenant/Owner authentication and verified actions through existing APIs. Protect raw credentials across storage, routing and telemetry. | `auth-api.ts` defines per-endpoint bodies, explicit Bearer selection and native headers. `auth-contract` checks the wire contract with a mocked client. Admin and unexpected/inactive identities are rejected. `secure-auth-store.ts` stores the credential in device-only SecureStore. `+native-intent.tsx` returns a clean path, with the action held in module memory. Telemetry uses an allowlist and disables breadcrumbs. | Final iOS transport and custom-scheme state checks passed under the conditions below. Historical comparison and Android runtime remain open. |
| Idle/absolute expiry, logout, reset, ban, suspension, storage failure and honest offline logout | The server owns session validity. Restore/resume calls `/auth/me` before protected navigation. Denial clears identity and private queries. Epoch checks and serialized mutations guard stale refresh and account switches. Reset calls `refreshSession()`, preserving a valid unrelated identity after successful revalidation. Logout reports failed device removal or unconfirmed server revocation. Lifecycle, screen and storage tests mock the server and device. | Client behavior reviewed. Live expiry, revocation and device lifecycle remain AUTH-07/09 checks. |
| Valid/expired/reused action links, safe returns, Android/iOS and Web fallback | Pinned Expo Router applies `redirectSystemPath` to initial URLs and incoming events before passing the result to its navigation listener. Scheme and host checks select the current variant. Screens require explicit submission and retire rejected action tokens. Login limits returns to allowlisted paths under the verified user's role. Tenant/Owner layouts enforce loading, guest, unverified and wrong-role redirects. Owner operational tabs require a future server-backed approval contract. Web fallback routes exist on the base. | Final iOS runtime inspection passed for two warm routes and one cold route. Android runtime, signed HTTPS association and browser fallback from actual links remain unverified. |
| Loading, field errors, rate limits, password-manager/paste, keyboard avoidance and screen-reader flow tested | Screen tests exercise form validation, retry intervals, accessible labels, checkbox state and password visibility. The login input exposes password autofill metadata and keeps its context menu available. The auth layout uses keyboard avoidance and scrolling. | Component evidence only for assistive interaction. Actual password-manager/paste, keyboard reachability and screen-reader traversal require runtime observations. |

## Independent security findings

- **Persistence and restart.** The iOS SecureStore delete implementation discards the Keychain deletion status. The recovered adapter reads the value back after deletion. This review also verifies a login write by reading the token back, checks that the restore marker was removed/recreated before accepting the login, and verifies the signed-out overwrite by reading it back. A marker creation failure fails login and triggers best-effort revocation. Successful marker removal prevents restoration even if Keychain deletion fails. Cache eviction similarly requires a fresh login. That can leave a server-side session alive until expiry or revocation.
- **Combined storage failure.** If marker removal, credential deletion and overwrite all fail and the server is unreachable, the provider withholds access in memory and reports incomplete removal. A restart loses that in-memory block. A surviving marker and still-valid credential can then pass revalidation. Retry removal before restart or confirm server revocation. There is no evidence of durable logout under simultaneous failure of all persistence and revocation mechanisms.
- **Isolation.** The Keychain key and empty cache-marker filename both include the configured API base. The added regression uses two origins distinguished by port and a shared mock Keychain. It checks both marker names, the second origin's empty key and restoration on return to the first origin.
- **Identity.** SessionProvider derives the identity from AuthProvider and resets saved IDs/return state on identity change. Owner account uses returned profile/name or email. The recovered Tenant profile still displayed “Verified Student” although only role and email verification are authoritative. This review changed the badge to “Tenant account.”
- **Links.** The recovered version filtered action hosts in JavaScript but lacked iOS associated domains and Android verified intent filters. This review used the candidate's existing per-variant hosts for native registration and ingress validation. Android filters match the two existing Web action paths. The generated development manifest and entitlement were inspected. Domain ownership, AASA, assetlinks, signing identities and on-device association are AUTH-04 operator gates. No domain or infrastructure was changed.
- **Transport.** The production adapter uses `expo/fetch`. In the pinned Android `NativeRequest.kt`, omit selects `CookieJar.NO_COOKIES` and error disables both OkHttp redirect settings before execution. On iOS, `ExpoURLSessionTask.swift` disables request cookie handling and `NativeResponse.swift` returns nil to the redirection delegate for error mode. The development inspector has a separate URLProtocol path. Its compile flag and binary matter. JavaScript response-origin checks occur after dispatch and cannot establish what the destination received.
- **Binary evidence.** The recovered build log ends in BUILD SUCCEEDED. The generated inspector setting is false on both platforms. The iOS Podfile propagates it to the dev-launcher build. Independent inspection of the installed debug dylib found 11 symbol lines containing `DevLauncherNetworkInterceptor`, zero containing `createNetworkInspectorUrl`, zero containing `EXDevLauncher_urlSessionConfiguration`, and 13 containing `ExpoFileSystem`. The pinned Swift file also defines a no-op class in its disabled branch. Searching exported symbols only for “NetworkInspector” misses the actual class name.
- **Runtime evidence gap.** The retained `.expo/review-keychain-small.png` displays the actual simulator write/read/delete probe's success. It predates the rebuilt client's marker changes. The simulator screenshots and recovery record cover Login, Signup, Forgot Password, Verify Email and Reset Password. Custom-scheme navigation alone cannot prove destination counts, cookie omission, credential confinement, HTTPS association, or absence of action data in all native sinks. No historical result has been inferred from a screen, mock or source inspection.

## Final iOS simulator observations

A new development prebuild generated the app-link entitlement and intent filters. CocoaPods resolved 113 pods including ExpoFileSystem 57.0.7. Xcode built the debug simulator app, then built with normal simulator signing and installed it on the existing iPhone 18 Pro. The final debug dylib matched the recovered binary’s inspector-hook and filesystem symbol counts. The simulator declined to open an intermediate unsigned build. All checks below used the signed build.

The following observations used temporary test instrumentation and synthetic values. Both the instrumentation and the temporary import were removed after each run. Evidence files are ignored under `apps/mobile/.expo/`.

| Experiment | Direct control and observed result |
| --- | --- |
| Native cookie handling | A loopback origin seeded a short-lived cookie. An include request returned it. An omit request sent no cookie. |
| Native redirect handling | The Expo transport sent one POST with a synthetic authorization header and body to the loopback source. It sent no cookie. A direct request reached the second port once. The source returned 307, the native call rejected, and the second port received **zero redirected requests**. Consequently it received no header, cookie or body from that POST. `transport-summary.json` records counts and presence flags. |
| Real action ingress | The simulator opened custom-scheme Verify Email and Reset Password URLs in the running app and a Verify Email URL after process termination. At all three destinations the expected route was active. The synthetic token marker was absent from serialized root navigation state and route info. `ingress-summary.json` records the observations. |
| SecureStore and restart | The final adapter wrote and read a disposable credential on an isolated API namespace. The non-secret marker existed. The probe evicted the marker, terminated the app and reopened it. Raw SecureStore still held the synthetic credential while the adapter returned null. Cleanup through the adapter succeeded and a direct Keychain read returned null. |

The redirect check exercised the same native Expo transport and option values as the product, over two local HTTP origins. Production requests additionally require a validated HTTPS API base. This was a fresh measurement on the corrected binary. It cannot reconstruct the pre-interruption build's behavior or establish the results of an earlier probe. Hosted HTTPS fallback, hardware-backed storage failure and live authentication remain separate gates.

## Verification totals

| Run | Observed result |
| --- | --- |
| Recovered Mobile Jest JSON | 183 passed in 22 suites |
| Focused secure storage and auth contract | 24 passed in 2 suites |
| Focused storage and auth screens after origin test | 18 passed in 2 suites |
| Focused profile navigation and route guards | 19 passed in 2 suites |
| Final Mobile Jest | 187 passed in 22 suites. All 183 recovered identities retained, 187 distinct file/test identities, zero skipped or failed. |
| Final config, TypeScript and ESLint | All three variants and EAS checks passed. Typecheck and zero-warning lint passed. |
| Final iOS and Android exports | Both Hermes bundles exported, 77 assets. The export packages JavaScript and assets. |
| Web and Backend | Historical T-14 post-merge CI `47275933261` recorded 163/163 Web tests and 29 mandatory backend executions across nine enforcement gates. Their source, tests and gates are unchanged. |
| Readiness | All 31 unique IDs match the base in order. AUTH-04, AUTH-07 and AUTH-09 retain their release gates. |

## Privacy and pre-launch requirements

Native signup requires acknowledgement of two explicitly labelled previews. Both dialogs identify the final documents as pending. Opening them preserves the form. Web enforces its checkbox client-side. The API accepts the supported registration fields and records no consent, version, purpose or timestamp. The previews and checkboxes provide no legal sign-off.

The following items from the DPDP gap assessment remain mandatory for owner and qualified Indian counsel review before public launch. Technical review makes no determination of statutory compliance or commencement dates.

| Area | Outstanding work |
| --- | --- |
| Inventory, purposes and lawful grounds | Inventory data and processors, map each use to a lawful ground, and define purpose-specific choices where consent applies. |
| Notices, acceptance and consent | Publish reviewed Terms and standalone privacy notices, distinguish acknowledgement from consent, version documents and maintain verifiable records where required. Establish a withdrawal flow. Keep any future marketing opt-in separate. |
| Rights and grievance | Provide access, correction and erasure processes, designated operator/grievance contacts, escalation and response handling. Decide and implement notice-language access. |
| Children | Owner and counsel must decide eligibility and any applicable age/parental-consent workflow. |
| Retention, processors and transfers | Approve deletion windows, outbox cleanup, processor agreements and cross-border assessment. |
| Security and incident response | Complete incident and breach notification procedures, responsibilities and timing with counsel. |

T-44/T-44M, T-14P, EMAIL-05 and OPS-04 cover related work. Backend acceptance persistence or new policy text requires separate authorization.

## Candidate allowlist

### Modified (21)

- `apps/mobile/app.config.ts`
- `apps/mobile/app/+native-intent.tsx`
- `apps/mobile/app/auth/_layout.tsx`
- `apps/mobile/app/auth/login.tsx`
- `apps/mobile/app/auth/signup.tsx`
- `apps/mobile/app/owner/_layout.tsx`
- `apps/mobile/app/owner/account.tsx`
- `apps/mobile/app/owner/index.tsx`
- `apps/mobile/app/tenant/_layout.tsx`
- `apps/mobile/app/tenant/profile.tsx`
- `apps/mobile/package.json`
- `apps/mobile/src/__tests__/showcase.test.tsx`
- `apps/mobile/src/lib/api-client.ts`
- `apps/mobile/src/lib/client.ts`
- `apps/mobile/src/lib/linking.ts`
- `apps/mobile/src/lib/session-store.ts`
- `apps/mobile/src/providers/app-providers.tsx`
- `apps/mobile/src/providers/session-context.tsx`
- `apps/mobile/src/types/images.d.ts`
- `docs/Operational Readiness Checklist.md`
- `package-lock.json`

### New (18)

- `apps/mobile/app/auth/forgot-password.tsx`
- `apps/mobile/app/auth/reset-password.tsx`
- `apps/mobile/app/auth/verify-email.tsx`
- `apps/mobile/assets/sikkim-auth-bg.webp`
- `apps/mobile/plugins/with-network-inspector-disabled.cjs`
- `apps/mobile/src/__tests__/auth-contract.test.ts`
- `apps/mobile/src/__tests__/auth-guards.test.tsx`
- `apps/mobile/src/__tests__/native-auth-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/native-auth-screens.test.tsx`
- `apps/mobile/src/__tests__/secure-auth-store.test.ts`
- `apps/mobile/src/components/auth-input.tsx`
- `apps/mobile/src/components/auth-mobile-layout.tsx`
- `apps/mobile/src/lib/action-hosts.json`
- `apps/mobile/src/lib/action-link.ts`
- `apps/mobile/src/lib/auth-api.ts`
- `apps/mobile/src/lib/secure-auth-store.ts`
- `apps/mobile/src/providers/auth-context.tsx`
- `docs/T-14M Verification Report.md`

The 39 paths above are the publication candidate only. Exclude the pre-existing Finder icon, generated native projects, simulator artifacts, build products, local logs, credentials and environment files.

## Minimum evidence for approval

1. Recover the earlier native transport transcript with the tested build/inspector state, redirect status, destination count and credential-presence results. Compare its redirect status, transport and build settings with the signed-build controls recorded above. Resolve any discrepancy in recipient requests or header/body exposure. Any unexpected destination delivery requires a transport correction before approval.
2. Complete native action-ingress and interaction evidence sufficient for the original acceptance criteria, including Android behavior and accessible form operation. Track device hardware, production association and live staging separately. Keep AUTH-04/07/09 and EMAIL-05 open pending their own release evidence.
3. Record the interruption-time manifest if available, so attribution and byte-level preservation can be established. Publication remains subject to owner authorization.

## Recovered Android & Consolidated Findings Matrix

### Android Build & Emulator Recovery (Post-Interruption)

- **Source / Config Changes After Second Interruption:** **None.** All 39 candidate source, test, config, and lockfile paths remain identical to Astra's second-review checkpoint; only `docs/T-14M Verification Report.md` was updated.
- **Android Build Diagnosis & Resolution:** Astra's interrupted Gradle build (`apps/mobile/.expo/independent-android-build.log`) failed at `:react-native-screens:configureCMakeDebug[arm64-v8a]` and `:react-native-worklets:configureCMakeDebug[arm64-v8a]` under Android Studio's Java 25 JBR (`openjdk version "25.0.3"`) with `WARNING: A restricted method in java.lang.System has been called`. Re-running with `JAVA_HOME=/opt/homebrew/opt/openjdk@17` (`17.0.21.1`, `-PreactNativeArchitectures=arm64-v8a --max-workers=2`) succeeded in 26s (`513` tasks: `36` executed, `477` up-to-date).
- **Android Emulator Runtime (`Pixel_8_Pro`, `emulator-5554`):** Verified `EX_DEV_CLIENT_NETWORK_INSPECTOR=false` in `apps/mobile/android/gradle.properties`, installed `app-debug.apk`, and launched against a 2-worker Metro bundler (`127.0.0.1:8081`). Confirmed rendering and deep-link navigation for `/auth/login`, `/auth/signup`, `dormiostay-development://verify-email#token=...`, and `dormiostay-development://reset-password#token=...` with zero `ReactNativeJS` or `FATAL EXCEPTION` errors in `logcat`, then shut down emulator and Metro cleanly under nominal macOS thermal status (`pmset -g therm`).
- **HTTPS Action-Link Registration vs. Remote Association:** Verified `DormioStaydevelopment.entitlements` (`applinks:development.dormiostay.com`) and `AndroidManifest.xml` (`android:autoVerify="true"` for `/verify-email` and `/reset-password` on `development.dormiostay.com`). Remote `apple-app-site-association` / `assetlinks.json` domain hosting and live universal/app-link verification remain deferred under `AUTH-04`.

### Consolidated Findings Matrix (Astra Sessions 1 & 2)

| Finding | Original Defect | Astra Correction | Regression Evidence | Native Runtime Evidence | Remaining Limitation | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Action tokens in Router params | Tokens passed via route params | In-memory `action-link.ts` + `+native-intent.tsx` host/scheme filter | `native-auth-screens.test.tsx`, `linking.test.ts` (187/187) | iOS `ingress-summary.json` (2 warm, 1 cold clean) & Android `verify-email`/`reset-password` deep links | Remote AASA/`assetlinks.json` deferred (`AUTH-04`) | Corrected |
| Password reset logout | Unrelated session forced out | Calls `refreshSession()` to revalidate | `native-auth-screens.test.tsx` | Verified screen routing on iOS & Android | Live server reset E2E deferred (`AUTH-09`) | Corrected |
| Simulated profile state | `loginSimulated` & hardcoded badges | Derived from `AuthProvider`; removed `loginSimulated`; `Tenant account` / `Owner account` badges | `auth-guards.test.tsx`, `showcase.test.tsx` | Verified in `iPhone 18 Pro` & `Pixel_8_Pro` | Owner operational tabs need future server approval | Corrected |
| SecureStore delete & restore | Silent `SecItemDelete` + post-delete restore | Per-origin `.restore` marker (`expo-file-system@57.0.7`), write/overwrite read-back, `blockRestore` | `secure-auth-store.test.ts`, `native-auth-lifecycle.test.tsx` | iOS `ingress-summary.json` marker-eviction restart test | Simultaneous failure of all 3 storage layers + offline (`AUTH-07`) | Corrected |
| Native transport privacy | Unverified native redirect/cookie behavior | `expo/fetch` with `credentials: 'omit'`, `redirect: 'error'`, origin check, `skipAuth`, `bearer` | `api-client.test.ts`, `auth-contract.test.ts` | iOS `transport-summary.json` (307 rejected, 0 destination requests, no cookies) | Android loopback HTTP probe not separately scripted; uses pinned `NativeRequest.kt` | Corrected (iOS probed) |
| Dev network inspector | Retained auth bodies in dev client | `with-network-inspector-disabled.cjs` sets `EX_DEV_CLIENT_NETWORK_INSPECTOR=false` | `config:check` (`development`, `preview`, `production`) | Rebuilt iOS dylib (`0` `createNetworkInspectorUrl` / `EXDevLauncher_urlSessionConfiguration` hooks) & Android `gradle.properties` | Production builds exclude dev-launcher entirely | Corrected |
| Signup & DPDP readiness | Lavender box, missing Terms check | Compact guidance, `Student / Guest` vs `Property Owner`, Terms/Privacy modal previews | `native-auth-screens.test.tsx` | Rendered on `iPhone 18 Pro` & `Pixel_8_Pro` | Full DPDP notices, consent persistence & counsel review pending (`T-44`/`T-44M`) | UI Complete / Legal Pending |

### Previous independent decision (187-test checkpoint)

**T-14M BLOCKED.** HEAD and the local main tracking ref match the approved base. The working tree matches the 21 modified and 18 new allowlisted paths, with the Finder icon outside the candidate. The retained Jest result confirms 187 passes in 22 suites. Source continuity since the second interruption is owner-reported. There is no checkpoint digest for an independent byte comparison.

The retained iOS transport summary records a positive cookie control, a cookie-free source request carrying the synthetic authorization and body, a reached destination control, a rejected 307 and zero redirected requests. The iOS ingress summary records three clean routes and passing storage checks. Gemini's Android recovery establishes a built APK and navigation to the four reported screens. Android uses separate native networking and secure-storage implementations. The current Android evidence stops at configuration, source inspection and navigation. For this candidate, direct Android evidence is needed to close the credential-confinement and restore findings. The ticket prescribes the behavior and platform scope, without prescribing a particular probe.

**Minimum correction for Gemini**

1. Use the existing Android debug APK and disposable values. Exercise the production Expo transport options with the retained two-origin controls. Record a working cookie-positive control, a cookie-free source POST carrying the synthetic header and body, a direct destination hit, rejection of the 307 and zero redirected destination hits. On an isolated storage namespace, write and read through the actual adapter, evict its marker, restart, confirm the adapter withholds the still-stored credential, then clear it and confirm a direct SecureStore read is empty. Retain counts and booleans only.
2. On the existing Android and iOS builds, record a focused auth-form walkthrough covering password-manager fill and paste, focused-field and submit reachability with the keyboard open, and TalkBack/VoiceOver traversal through validation and recovery. The retained iOS UI run timed out waiting for accessibility before it exercised the flow. Rendering and component label assertions leave these interaction outcomes open.
3. Exercise the native reset screen with the existing API contract's `TOKEN_EXPIRED` and `TOKEN_ALREADY_USED` responses. A focused component check with mocked responses suffices. Show that the rejected action cannot be submitted again and a fresh reset link is usable. The retained parameterized rejection test covers the verification screen.

These are the outstanding publication findings. The earlier transcript and interruption manifest remain historical limitations. The direct controls on the current build are sufficient for the iOS transport decision. Hosted association and fallback, hardware backup/reinstall, live staging and delivery remain under AUTH-04/07/09 and EMAIL-05. Public auth activation and all pre-launch DPDP gates remain pending.

## Three-Gap Closure Matrix (Post-Astra Verification)

### Files Changed After Astra's Last Review

- `apps/mobile/src/components/auth-mobile-layout.tsx`: Positioned `scenicHeader` with `position: 'absolute'` (`height: headerHeight`) behind an `overlayFlex` + transparent `ScrollView` (`paddingTop: headerHeight - 24`) so the entire rounded `#FAF9F6` `sheet` slides up over the fixed Sikkim background on scroll while preserving `KeyboardAvoidingView`.
- `apps/mobile/src/__tests__/native-auth-screens.test.tsx`: Added `it.each(['TOKEN_EXPIRED', 'TOKEN_ALREADY_USED'])` regression tests on `ResetPasswordScreen` verifying `consumeAction` retires the rejected token (`Update password` removed, `resetPasswordApi` called once) and a fresh valid link via `redirectSystemPath` completes recovery (`Password updated successfully!`).
- `docs/Operational Readiness Checklist.md`: Updated `AUTH-07` evidence strictly from verified automated, simulator/emulator, and owner-reported manual checks (all 31 readiness IDs preserved).
- `docs/T-14M Verification Report.md`: Updated with post-Astra gap-closure evidence, owner manual verification records, and final independent-approval handoff.
- **Candidate Manifest:** 39 files unchanged in count (**21 modified, 18 new**; `Icon\r` untouched).
- **Final Mobile Verification:** `config:check` (`development`, `preview`, `production` + EAS), `tsc --noEmit` (0 errors), `eslint . --max-warnings 0` (0 errors/warnings), and `jest --runInBand` (**22/22 suites, 189/189 unique tests**, 0 skipped, 0 failed).

### Three-Gap Evidence Matrix

| Finding | Required Verification | Actual Evidence | Evidence Artifact Location | Source Corrections | Regression Results | Final Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1. Android transport & SecureStore | Loopback cookie control, cookie-free source POST, 307 rejection, 0 destination hits; SecureStore write/read, marker eviction, `am force-stop` restart, refusal to restore, deletion read-back | **Agent-observed (`Pixel_8_Pro`, `emulator-5554`, existing `app-debug.apk`):** `seed: 1`, `cookiePositive: true`, `cookieOmit: false`, `source: 1` (`sourceAuthorization: true`, `sourceBody: true`, `sourceCookie: false`), `destinationControl: 1`, `redirectRejected: true`, `destination: 0`; Phase 1 write/read (`storage: true`), Phase 2 post-`am force-stop` marker-eviction refusal + `clearSessionToken()` read-back `null` (`storage: true`, `clean: true` on warm & cold routes) | `apps/mobile/.expo/android-transport-summary.json`, `apps/mobile/.expo/android-ingress-summary.json`, `apps/mobile/.expo/android-transport-check.cjs`, `apps/mobile/.expo/android-ingress-check.cjs` | None | `api-client.test.ts`, `auth-contract.test.ts`, `secure-auth-store.test.ts` (part of 189/189) | **Addressed (Agent-Observed)** |
| 2. Native form interaction & accessibility | Password-manager/autofill, paste, keyboard-open input/submit reachability, accessible validation, recovery navigation, VoiceOver (iOS) & TalkBack (Android) traversal | **Agent-observed (automated/emulator):** `Review.swift` (`warm.log`, 5.76s) verified iOS paste (`Allow Paste`), `Show`/`Hide password`, `Sign in to DormioStay`, and `performAccessibilityAudit`; `Pixel_8_Pro` verified validation errors, keyboard-open scroll reachability (`Sign in to DormioStay` `[66,1312][1278,1480]` above keyboard `y=1822`), `/auth/forgot-password` navigation, and `TalkBackService` binding. **Owner-performed manual verification (not agent-observed):** Android (`Pixel 8 Pro`) & iOS (specific iOS device/OS build not named) passed TalkBack/VoiceOver Login navigation, Signup fields & role selector traversal, validation error announcements, Forgot Password navigation, Reset Password traversal, and OS password-manager autofill | `apps/mobile/.expo/independent-ui/warm.log`, `apps/mobile/.expo/independent-ui/Review.swift`, Android `uiautomator` dumps, `t14m_android_keyboard.png`, and Owner Manual Report (2026-12-04) | `auth-mobile-layout.tsx` (pinned header / sliding sheet) | `native-auth-screens.test.tsx` (part of 189/189) | **Addressed (Automated + Owner Manual)** |
| 3. Rejected password-reset links | `TOKEN_EXPIRED` & `TOKEN_ALREADY_USED` on `ResetPasswordScreen`, block resubmission, allow fresh valid link | **Agent-observed (Jest):** Added `it.each(['TOKEN_EXPIRED', 'TOKEN_ALREADY_USED'])` test exercising `redirectSystemPath`, `ResetPasswordScreen` error card (`Update password` removed, `resetPasswordApi` called once), and fresh valid token recovery (`Password updated successfully!`) | `apps/mobile/src/__tests__/native-auth-screens.test.tsx` | None (existing `consumeAction` + `useActionRevision` behavior verified) | `native-auth-screens.test.tsx`: **11/11** passed; total **189/189** across **22/22** suites | **Addressed (Agent-Observed)** |

### Owner-Performed Manual Verification Record (Not Agent-Observed)

- **Android (`Pixel 8 Pro`, owner-reported 2026-12-04):** PASS on TalkBack Login navigation, Signup fields & role selector traversal, validation error announcements, Forgot Password navigation, Reset Password traversal, and OS password-manager autofill.
- **iOS (owner-reported 2026-12-04; specific iOS device/simulator model and iOS version not recorded):** PASS on VoiceOver Login navigation, Signup fields & role selector traversal, validation error announcements, Forgot Password navigation, Reset Password traversal, and OS password-manager autofill.
- **Limitations & Preserved Release Gates:** Owner manual checks were not recorded with screen-capture/voice logs and are attributed strictly to the owner. Physical release-candidate SecureStore/hardware lifecycle (`AUTH-07`), hosted AASA/`assetlinks.json` universal/app links (`AUTH-04`), live staging E2E & delivery (`AUTH-09`, `EMAIL-05`), and pre-launch DPDP legal/counsel gates remain open.

### Final Independent-Approval Handoff

- **Scope for Astra Final Decision:**
  1. Confirm acceptance of the three addressed gap items (Android loopback transport/SecureStore probes, `TOKEN_EXPIRED`/`TOKEN_ALREADY_USED` reset-screen regression tests, and owner-reported manual TalkBack/VoiceOver/OS-autofill results).
  2. Review the two post-interruption code/test diffs (`apps/mobile/src/components/auth-mobile-layout.tsx` and `apps/mobile/src/__tests__/native-auth-screens.test.tsx`) alongside `189/189` Mobile Jest passes (`22/22` suites).
  3. Issue the independent publication decision; staging, commit, PR, CI, and merge remain subject to explicit owner authorization.

### Updated Final Verdict

**T-14M INDEPENDENT REVIEW APPROVED — READY FOR CONTROLLED PUBLICATION**

All three prior findings are closed for the 39-path candidate on `feat/t14m-native-auth-integration` at base `15e80ca13a399812bb734cb0a1a5e1374ae5d650`. The current path list matches the allowlist. The review used the retained results and inspected the current layout and reset-screen tests. The final Mobile run is recorded as 189/189 across 22 suites.

- **Android transport and storage.** The probe scripts and summaries agree. The cookie and destination controls succeeded. The source received one cookie-free POST with the synthetic authorization and body. The client rejected the 307 and the destination received zero redirected requests. After marker eviction and process restart, the raw store still held the fixture, the adapter refused restoration, and cleanup left the raw store empty.
- **Native forms.** The scrolling sheet retains keyboard avoidance and safe-area padding. The successful warm iOS UI run exercised password paste and visibility. The recorded Android keyboard check and the owner's twelve manual checks provide the remaining interaction evidence, including TalkBack, VoiceOver, validation announcements, recovery navigation and OS autofill. The exact iOS environment for the owner's session is unrecorded. The original ticket requires the interaction outcomes and those are sufficiently documented for publication.
- **Rejected reset links.** Both new cases submit through the reset screen, assert one API call and removal of the submit control after rejection, then complete recovery on the same screen. The second call explicitly checks the fresh token and password.

AUTH-07 remains pending for physical release-candidate credential lifecycle verification. Hosted link association and Web fallback, live staging authentication, delivery, public activation and pre-launch DPDP requirements retain their existing gates. Controlled publication requires owner authorization.

## Post-Merge Closure Evidence

- **PR #30:** https://github.com/manishkr6/dormiostay/pull/30 (`feat/t14m-native-auth-integration` -> `main`, base `15e80ca13a399812bb734cb0a1a5e1374ae5d650`)
- **Implementation & Formatting Commits:** `fe72e57aece7893329b727d632bb84a0518437f3` (`feat(mobile): integrate secure native authentication (T-14M)`) and `e9a90c9c7608dadea534ceefe5dc0269cbe5729e` (`style(mobile): format native-auth-screens test with Prettier`)
- **Merge Commit SHA (`main`):** `75cda8e447d8f4e8f418f837df85e56fec481210`
- **PR #30 Push & PR CI:** Push CI (`47353293469`) and PR CI (`47353303183`) both `completed` / **`success`** (`mobile` `22/22` suites, `189/189` tests; `web` `15/15` files; `api` `739` passed, `34` skipped, `9` enforcement gates / `29` mandatory identities).
- **Post-Merge GitHub CI (`47354426628` on `75cda8e447d8f4e8f418f837df85e56fec481210`):** `completed` / **`success`**
  - `mobile` (`145115055615`): **`success`** — `22/22` suites, `189/189` tests passed
  - `web` (`145115056161`): **`success`** — `15/15` test files, `163/163` tests passed
  - `api` (`145115056342`): **`success`** — `739` passed, `34` expected offline skips, plus all 9 enforcement gates / 29 mandatory integration identities (`T06_PG: 7/7`, `T07_PG: 1/1`, `T08_PG: 1/1`, `T08_REDIS: 4/4`, `T09_PG: 3/3`, `T10_PG: 3/3`, `T11_PG: 3/3`, `T12_PG: 4/4`, `T13_PG: 3/3`)
- **Applicable Render Staging Verification:** PR #30 touched only `apps/mobile`, `package-lock.json`, and `docs/`, so `dormiostay-web` (`7852111e00a194dda09ba4cb20fe9ce0a14146d9`) and `dormiostay-api` (`3b16acd5748b99f90245792e1f9328d63f1c0292`) remain intentionally unchanged. Live staging checks verified `200` Web root + security headers (`Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`), `200` direct & proxied `/api/v1/healthz` and `/api/v1/readyz`, `404` unknown route and disabled `/api/v1/auth/{login,signup}`, exact trusted vs. untrusted CORS, and 5-path OpenAPI (`auth_or_admin_paths=[]`).
- **Remaining Readiness & DPDP Gates:** `AUTH-04` (hosted AASA/`assetlinks.json`), `AUTH-07` (physical release-candidate hardware lifecycle), `AUTH-09` & `EMAIL-05` (live staging E2E & email delivery), `AUTH-02` (`AUTH_ENDPOINTS_ENABLED=false`), `DB-02`–`DB-08` (remote migrations/grants), and pre-launch DPDP legal/counsel compliance (`T-44`/`T-44M`).

**T-14M COMPLETE — IMPLEMENTATION MERGED, INDEPENDENT REVIEW APPROVED, FINAL CI AND DOCUMENTATION VERIFIED**
