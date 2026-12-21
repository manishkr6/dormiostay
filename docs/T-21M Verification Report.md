# T-21M Verification Report — Native Owner Property Wizard and Photo Uploads

**Date:** 2026-12-19
**Branch:** `feat/t21m-owner-wizard`
**Base (`main` / `origin/main`):** `8e8a73772717bb1e3dea6341915dc8269b9b06dc`
**Status:** MERGED AND CLOSED (2026-12-19). PR #54 was merged by the owner as `22c9d3e80af6a69c3b45e26c22174811c6f5d91e`; post-merge CI passed (§5). Independent technical acceptance and owner visual approval within the observed simulator/emulator scope (§3) are recorded. The pre-release gates in §3 remain open.

> **Handoff Note:** The prior 63-character full fingerprint typo in the handoff record is corrected to `b9411ee74c4c82ef3d34ab8ebdb6291cf4d82f02ed91b30f7ae3d853f976e3c6` (64 hex chars). All fingerprints below are verified to be 64 hexadecimal characters.

---

## 1. B1–B10 & R1–R11 Closure Matrix

### B1–B10 Status
- **B1, B2, B9, B10:** **CLOSED** (independently accepted; contracts, destination validation, and system picker without broad permissions preserved).
- **B3, B4, B5, B6, B7, B8:** **UPDATED & CLOSED via R1–R11** below.

### R1–R11 Residual Closure Evidence

| ID | Root Cause | Production Fix | Regression Evidence |
| --- | --- | --- | --- |
| **R1/R2** | Baseline-diff auto-selected 1 newly discovered ID; abort/unmount during `POST` resolved as `rejected`; `isUncertainWriteError` checked `INVALID_JSON` instead of `INVALID_RESPONSE` (HTTP 201); invalid `owner_id` was not rejected; recovery actions could clear `createUncertain` while another workspace still had `createPending`; `created.id` was not validated as a UUID before binding/GET. | Removed all baseline-diff auto-selection; bind only on definitive UUID `created.id` + `created.owner_id === ownerId`; tracked `createPendingOwnerInstance` + `markCreateInterruptedOnUnmount` in [owner-wizard-session.ts](../apps/mobile/src/lib/owner-wizard-session.ts) so recovery actions cannot clear an active pending create owned by another mounted workspace; abort/unmount/timeout/5xx/`INVALID_RESPONSE`/malformed UUID/invalid identity set `createUncertain` (distinguished from `isPreDispatchLocalError`). Residual non-idempotent API limitation documented: under a late server commit after client abort/timeout, duplicate creation cannot be prevented by the client alone without an explicit Owner reconciliation check. | [t21m-residual-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx) (`R1/R2` cases) + [t21m-remaining-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx) (`R1/R2`: 2 mounted workspaces single-POST guard + malformed UUID rejection; failed before fix, passes after fix). |
| **R3** | `handleReconcileRooms` trusted cached `propertyQuery.refetch()` success; background refresh errors replaced the room form with a full-screen error branch, losing entered values. | Replaced `handleReconcileRooms` with direct per-request aborted `getOwnerProperty(bearer, activePropertyId, controller.signal)` verification so cancelled/stale/cached reads never unlock `roomUncertain`; kept room form mounted through background refresh failures with inline recoverable error (`Offline refetch`) preserving all 5 entered room fields. | [t21m-residual-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx) (`R3`) + [t21m-remaining-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx) (`R3`: cancelled held detail request keeps lock; failed room POST + failed reconcile + Retry preserves all 5 inputs; failed before fix, passes after fix). |
| **R4** | `apps/mobile/app/owner/properties/index.tsx` `profileQuery` lacked durable `isAccountWideDenial` refusal handling; creation reconciliation did not check both mounted lifetime and live global `useAuthStore` ownership. | Applied `isAccountWideDenial` + `isOperationOwned` to `profileQuery` in [index.tsx](../apps/mobile/app/owner/properties/index.tsx) (profile Retry alone cannot expose cached listings before protected-data recovery); added `reconcileAbortRef` + live `useAuthStore.getState()` checks in [OwnerWizardWorkspace.tsx](../apps/mobile/src/components/owner/wizard/OwnerWizardWorkspace.tsx) so unmount, account change, logout, or refusal aborts and blocks stale cache writes. | [t21m-residual-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx) (`R4`) + [t21m-remaining-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx) (`R4`: list profile 401 + Retry while protected read held; unmount + account switch during reconciliation; failed before fix, passes after fix). |
| **R5** | `workspaceKey` depended on `status === 'authenticated'`, unmounting active draft state during temporary `status === 'loading'` revalidation; `isRevalidating` changed tree wrapper shape. | Keyed `OwnerWizardWorkspace` by stable `user?.id` + `sessionGeneration` + `initialPropertyId`; kept single consistent `<View>` wrapper during `isRevalidating` with loading overlay so confirmed `activePropertyId`, step, and unsaved inputs survive revalidation. | [t21m-residual-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx) (`R5`: confirmed draft ID and unsaved address preserved across `authenticated -> loading -> authenticated`). |
| **R6/R7/R8** | Confirmations completing during temporary `status: 'loading'` auth revalidation could stay stuck in `'confirming'`; `createApiClient` cancellation after dispatch needed explicit `controller.signal.aborted` check; `IMAGE_REMOVED` (`409`) was retryable; post-confirmation `onRefreshPhotos()` interrupted by temporary `status: 'loading'` left the queue item stuck in `'confirming'` after `handleRefreshPhotos` returned `null` (`!isLiveAuthorized()`). | In [Step6Photos.tsx](../apps/mobile/src/components/owner/wizard/Step6Photos.tsx), extracted `markConfirmUncertain` and applied it in both `handleConfirmOnly` and `runUploadItem` whenever `confirmPropertyImage` succeeded under valid ownership (`boundContext` + `isOperationOwned`) and post-confirmation `onRefreshPhotos()` is interrupted (`!mountedRef.current || !isLiveAuthorized() || !fresh`), transitioning the item to `confirm_uncertain` so no item remains stuck in `confirming`, capacity stays reserved until authoritative `public_id` reconciliation, and no duplicate upload/confirm occurs; `IMAGE_REMOVED` (`409`) remains terminal in [property-images-api.ts](../apps/mobile/src/lib/property-images-api.ts). | [t21m-residual-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx) (`R6/R7/R8`), [t21m-photo-upload.test.tsx](../apps/mobile/src/__tests__/t21m-photo-upload.test.tsx), + [t21m-remaining-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx) (`R6/R8` + 2 R8 post-confirmation refresh race tests for initial confirm and confirm-only retry: both failed with stuck `Confirming photo...` before fix, pass after fix). |
| **R9** | Empty/loading/failed catalogs satisfied `categories.length === 0 || ...` in `hasActiveCategory`/`hasActiveLocation`. | Required `!isLoading && !isError && some(...)` for both category and location; added `catalogsLoading`/`catalogsError`/`Retry catalog check` in [Step7ReviewSubmit.tsx](../apps/mobile/src/components/owner/wizard/Step7ReviewSubmit.tsx). | [t21m-residual-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx) (`R9/R10/R11`: errored/empty catalog disables `Submit for review` and shows `Retry catalog check`). |
| **R10** | No approved Mobile coverage radius existed (`VITE_SUPPORTED_AREA_RADIUS_KM` was Web-only). | Owner authorized `EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM=20` (Gangtok `27.3300, 88.6100`, 20 km inclusive straight-line Haversine, non-blocking warning, draft saving permitted outside coverage). Updated [apps/mobile/.env.example](../apps/mobile/.env.example), [env-check.mjs](../scripts/env-check.mjs), [Environment Configuration.md](../docs/Environment%20Configuration.md), and [geo-api.ts](../apps/mobile/src/lib/geo-api.ts); preserves honest `unverified_boundary` warning when unset/invalid. | [t21m-remaining-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx) (`R10`: inside, 20 km inclusive boundary, outside non-blocking warning + save permitted, unset `unverified_boundary`; failed before fix, passes after fix). |
| **R11** | `BackHandler` registered unconditionally even when wizard route was blurred. | Tracked `isFocused` via `navigation.isFocused()` + `focus`/`blur` listeners and registered `BackHandler` only while focused, preserving dirty-step, `beforeRemove`, and upload unsaved-work prompts. | [t21m-residual-lifecycle.test.tsx](../apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx) (`R9/R10/R11`: `blur` removes `hardwareBackPress` listener). |

---

## 2. Verification Results

All checks executed on the final candidate with natural exit codes (no `--forceExit`):

| Check | Command | Result | Exit Code |
| --- | --- | --- | --- |
| Mobile TypeScript | `npm run typecheck:mobile` | 0 errors | `0` |
| Mobile ESLint | `npm run lint:mobile` | 0 errors, 0 warnings | `0` |
| Prettier format | `npm run format:check` | All matched files formatted | `0` |
| Expo config | `npm run config:mobile` | `development`, `preview`, `production` verified | `0` |
| Env check | `npm run env:check` | 0 error(s), 0 warning(s) | `0` |
| Env check unit tests | `node --test scripts/env-check.test.mjs` | 54/54 tests passed | `0` |
| Mobile Jest suite (`src/__tests__`) | `npm run test:mobile -- src/__tests__` | 40/40 suites passed, 507/507 tests passed | `0` |
| T-21M focused suites | `t21m-owner-wizard.test.tsx` (9), `t21m-photo-upload.test.tsx` (6), `t21m-residual-lifecycle.test.tsx` (7), `t21m-remaining-lifecycle.test.tsx` (7) | 29/29 tests passed, 0 warnings | `0` |

**Discovery exclusion disclosure:** `npm run test:mobile -- src/__tests__` scopes Jest to `apps/mobile/src/__tests__` to exclude the pre-existing untracked local artifact `.expo/t26m-runtime/fa1-evidence/fa1-checkpoint/native-map.test.tsx` (outside the candidate and absent in CI). Production Jest configuration was not modified.

---

## 3. Native Runtime Verification & Evidence Boundaries

### Local Development-Client Rebuild & Effective Permissions
- **iOS (`iPhone 18 Pro`, iOS 27.2):** Ran `pod install` (linked `ExpoImagePicker 57.0.22`) and `xcodebuild` (`** BUILD SUCCEEDED **`). The rebuild reused the existing generated `Info.plist` (last generated 2026-12-15, before this ticket), which contains no `NSPhotoLibrary*`, `NSCamera*` or `NSMicrophone*` keys.
  - **Correction (pre-publication check):** that result does not describe a freshly generated project. `expo config --type introspect` on the candidate `app.config.ts` yields `NSPhotoLibraryUsageDescription` (from the `expo-image-picker` `photosPermission` option) and no camera or microphone keys. The key is a usage description only: the picker requests no library permission (Jest `B10`). An iOS build from a fresh prebuild, or an EAS build, has not been run and stays an open pre-release check.
- **Android (`Pixel_8_Pro`, Android 17 / API 36+):** Ran `./gradlew -p apps/mobile/android app:assembleDebug` (`BUILD SUCCESSFUL`). Verified merged `AndroidManifest.xml` contains zero `CAMERA`, `RECORD_AUDIO`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_EXTERNAL_STORAGE`, or `WRITE_EXTERNAL_STORAGE` permissions.

### Simulator & Emulator Runtime Passes (Local HTTPS Fixture Only)
Executed against a deterministic local HTTPS fixture (`https://localhost:8443`, DormioStay T-25M Local Dev CA, `adb reverse` on `8082`/`8443`) and Metro on port `8082` (`EXPO_PUBLIC_API_BASE_URL=https://localhost:8443/api/v1`, `EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM=20`):

| Journey | iOS (`iPhone 18 Pro`, iOS 27.2) | Android (`Pixel_8_Pro`, Android 17) |
| --- | --- | --- |
| Owner sign-in & Properties tab | Passed | Passed |
| Existing draft list & resume | Passed (`Himalayan Haven PG`, `Step 7`) | Passed (`Himalayan Haven PG`, `Step 7`) |
| New draft creation (Step 1 -> Step 2) | Covered via Jest (`t21m-owner-wizard`) | Passed (`Sikkim Pines Hostel` -> `Step 2`) |
| Address & Map privacy notice (Step 2) | Passed | Passed |
| Rooms & Pricing (Step 3) | Passed | Passed (`Double (₹9,500)`) |
| Photos: persisted previews, alt text, cover, reorder (Step 6) | Passed | Passed |
| System photo picker open & cancel (zero permission prompts) | Passed (`PHPicker`: `Select up to 10 photos` + `Private Access to Photos`) | Passed (`Photos \| Collections` picker sheet) |
| R9 catalog check error & retry recovery | Passed (`Retry catalog check`) | Passed (`Retry catalog check`) |
| Submission & read-only Pending review state (Step 7) | Covered via Jest | Passed (`POST .../submit` -> `Pending review`) |
| Dirty-form hardware Back guard | — (Android-specific) | Passed (`Discard unsaved changes?`) |

### Owner Visual Approval (2026-12-19)
The owner approved the T-21M visual design within the simulator and emulator scope in the table above, and accepted the remaining runtime and accessibility verification as pre-release gates. Deferred scenarios are **not** recorded as passed:

| Deferred verification | Status |
| --- | --- |
| Simulator journeys not exercised, including iOS draft creation, iOS submission and other states covered only by Jest | NOT RUN — pre-release gate |
| Live photo upload, progress, retry and confirmation against Cloudinary | NOT RUN — pre-release gate |
| Older Android picker compatibility (`< API 33`) | NOT RUN — pre-release gate |
| Physical iOS and Android devices; EAS/release builds | NOT RUN — pre-release gate |
| Spoken VoiceOver and TalkBack | NOT RUN — pre-release gate |

### Explicit Limitations & Open Pre-Release Gates
- **Upload transport & live providers:** Production Cloudinary destination validation (`https://api.cloudinary.com/v1_1/<cloud>/image/upload`) and credential isolation were preserved untouched; no live Cloudinary, Geoapify, or Sentry calls were made. Live multipart upload progress and confirmation retry remain covered by Jest (`t21m-photo-upload`, `t21m-residual-lifecycle`, `t21m-remaining-lifecycle`).
- **Platform/device gaps:** Android `< API 33` runtime, physical iOS/Android devices, EAS/release builds, spoken VoiceOver/TalkBack accessibility checks, hosted `EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM=20` config, hosted migrations and runtime grants, provider key and upload restrictions, and `AUTH_ENDPOINTS_ENABLED` activation remain open pre-release gates.
- **Orphaned provider assets (T-20 limitation preserved):** Signed-but-unconfirmed Cloudinary uploads do not automatically expire or delete on the provider; the T-20 orphan-cleanup gate remains open.

---

## 4. Changed File Inventory & Fingerprints

**Deleted (1):**
- `apps/mobile/app/owner/properties.tsx`

**Payload Files (31; SHA-256).** The accepted payload had 30 files (`6477028fa20a48f1c19a5e6bbaef9c736a15a528e2c94d0cdb2119412592bafa`). Publication documentation changed only `docs/Operational Readiness Checklist.md` and added `docs/Feature Ticket List.md`; the other 29 files are unchanged.

- `1975532a651d39b96240464505c0b787e1f27e7d7d676e10b4b52ec6439f95bb  apps/mobile/.env.example`
- `02e5a998f72a3f8074bd72eab604aefe592f41d4622747bc67a6fc5a5c23d692  apps/mobile/app.config.ts`
- `4d95976ed476fa647019682f2942fc144f7597652a5a6ae5a46ce9a039a638f8  apps/mobile/app/owner/_layout.tsx`
- `e59696df0278014029fb2d4cd3520294b295996931bfb76acaec07686ebe5991  apps/mobile/app/owner/properties/[propertyId]/edit.tsx`
- `b6a95178f9b9fa0e30d103f35477c7f3517e2926f66d895f63467dcd5e07e5f6  apps/mobile/app/owner/properties/_layout.tsx`
- `342ca66879dffca838c222a29065f87d989024d782ef03d87a52c9d5f91a65ff  apps/mobile/app/owner/properties/index.tsx`
- `b87ec1f51b7f2cb4de06f01c54f2fff622ceeaf4f6772a2c4b5e222c284b7ece  apps/mobile/app/owner/properties/new.tsx`
- `7939f3241fec769ff468c8d31adbf94e23ce421e31b2c8629ffc7498fe0d559c  apps/mobile/package.json`
- `a135eb0adf8c63f2872dfe36c86a61208e32c0cba125e91c90ddc6492633f1b1  apps/mobile/src/__tests__/auth-guards.test.tsx`
- `20a82d6bb2d6e03925d477a1f2a9cb789e229ca550b2464e2448a5622177cfef  apps/mobile/src/__tests__/t21m-owner-wizard.test.tsx`
- `ff7108eec65026a5b5810ec9b6ee9af5aace3529580d9b7234bdb1e4aed659e3  apps/mobile/src/__tests__/t21m-photo-upload.test.tsx`
- `d9ce75c75e1b43682930ddf74c2772debb871bcb66b022266644e1042ed190e8  apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx`
- `10fdabf6afdeedd9ba7472d78d6fe0279f5818f53f62a4ace67d9b4210ed0e1d  apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx`
- `1b04aaf74c8b1473f520024d4a51fa2f8b7a40d1b24898274cb66cf165a5585d  apps/mobile/src/components/owner/wizard/OwnerWizardWorkspace.tsx`
- `1fb46c767504831791c32d68466eecd5147cb663599a02c1974d1bc62b23d34d  apps/mobile/src/components/owner/wizard/Step1BasicInfo.tsx`
- `717aaba0b954083026d146337f9ac73ec2268b2d393cce74f14795238e3cbbf0  apps/mobile/src/components/owner/wizard/Step2AddressMap.tsx`
- `3252ce9a721eb12e674071ce7240ae72780e9a58e00499e9d1f18afdcd45178f  apps/mobile/src/components/owner/wizard/Step3RoomsPricing.tsx`
- `38c97dd987dbbcf5f3611df29feaf06da750aaa8d8e1b7a5764b78f0603d2259  apps/mobile/src/components/owner/wizard/Step4Amenities.tsx`
- `63457a75db3406b2da1e2ab9f29857934596318c7fb124052dfa0cd669c12f19  apps/mobile/src/components/owner/wizard/Step5HouseRules.tsx`
- `11c83db765712de492bd748cd8f95e0303f57c5bf872fabe031436946be5e71b  apps/mobile/src/components/owner/wizard/Step6Photos.tsx`
- `49e66855327bd08d3e76f2ee67ad5201de4056f773f13d2304e423bae94a4090  apps/mobile/src/components/owner/wizard/Step7ReviewSubmit.tsx`
- `7478fa0674be8319d09e7129ce8141295eeee4eb240e9a8234ffb7f8cb5af6ec  apps/mobile/src/lib/geo-api.ts`
- `6b73d6c5d132d2216221d77d4d45fe476611e5885618b5684bcdb08bb70bfbc9  apps/mobile/src/lib/image-picker.ts`
- `6cf2550d94318858ebae4683f27277d1fdde121d63b89be1b1248b5339b9bddf  apps/mobile/src/lib/owner-properties-api.ts`
- `45585d2bd830153b099997349751b02697b3498314eb94c782fad67a75ec3dfe  apps/mobile/src/lib/owner-wizard-session.ts`
- `f87754d416749436d3506a125b55fe541f54dde6e2bc5692e40b5ec02af2e698  apps/mobile/src/lib/property-images-api.ts`
- `9ddb92eb362ea05bf66bd9309dbd410629e0a3bbe58834afeab2f58d527d8576  docs/Environment Configuration.md`
- `ac2450e259ddb983d8d8543d3fb0954f08e4f89ec941f41c49fed4d8a746b289  docs/Feature Ticket List.md`
- `1ec4723c2258351c30af1b03ddecdeda896c27a2b4110b77643578fd7734882c  docs/Operational Readiness Checklist.md`
- `f9bfa13a1a1420284e9d23b0fb5c596b0986fd4d9d1ab5e7cc769c8f48c95bc4  package-lock.json`
- `265fbaf3cdb3a961adbf0d96bc372aeaf352f248bb0d4a7c9a61506e30f28b31  scripts/env-check.mjs`

**Aggregate Payload Fingerprint (SHA-256):** `317fdf799ce341091d3b82266d0212ac62117b213dc1e0fbcaf181c36edac3a4`

The aggregate is the SHA-256 of the sorted `<sha256>  <path>` lines, each newline-terminated. The report and full fingerprints are recorded in the pull request, since this file cannot contain its own hash.

These fingerprints describe the published revision `ba1cf876d3ee6ee6e1a036038fcd8e194e181bdd`, not the later closure documentation.

---

## 5. Publication and Closure

- **PR:** [#54](https://github.com/manishkr6/dormiostay/pull/54), merged 2026-12-19T10:03:30Z by the owner, who confirmed the merge was intentional and authorized.
- **Publication commit:** `ba1cf876d3ee6ee6e1a036038fcd8e194e181bdd`
- **Merge commit:** `22c9d3e80af6a69c3b45e26c22174811c6f5d91e`, with parents `8e8a73772717bb1e3dea6341915dc8269b9b06dc` and `ba1cf876d3ee6ee6e1a036038fcd8e194e181bdd`. Its tree `0f83f70cd907bc87cb6f7f15c6c6bf434797e0ca` is identical to the publication commit's tree.
- **Committed scope:** exactly 33 paths (22 added, 10 modified, 1 deleted).
- **Published fingerprints, reproduced from the merged blobs (SHA-256):**
  - Payload (31 files): `317fdf799ce341091d3b82266d0212ac62117b213dc1e0fbcaf181c36edac3a4`
  - Report: `8b14c673a91a438ec59bf8532e501ce7028fc27a47c440c6300962c9025a14bb`
  - Full (32 files): `6d15483ed738f8ccf19840e49b15f9981ad1e4bea4002b7f647aeafa4724bedb`

| CI run | API | Web | Mobile | Mandatory gate checks |
| --- | --- | --- | --- | --- |
| Push `50473371766` | 920 passed, 87 skipped | 565 passed (44 files) | 507 passed (40 suites) | 24 PostgreSQL, 4 Redis passed |
| PR `50473376053` | 920 passed, 87 skipped | 565 passed (44 files) | 507 passed (40 suites) | 24 PostgreSQL, 4 Redis passed |
| Post-merge `50474015072` | 920 passed, 87 skipped | 565 passed (44 files) | 507 passed (40 suites) | 24 PostgreSQL, 4 Redis passed |

The 24 PostgreSQL checks include the second run of T-17, T-18, T-20 and T-22 against the `0009` schema. The 87 skips are in the API baseline run.

**Open release gates:** closure does not change any gate in §3. Fresh effective iOS `Info.plist` verification, remaining simulator and physical-device checks, spoken accessibility, live provider checks, hosted configuration, migrations, runtime grants, orphaned-asset cleanup and `AUTH_ENDPOINTS_ENABLED` activation remain open.
