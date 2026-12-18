# T-28M Verification Report — Native Saved Properties

- **Ticket:** T-28M (Native saved properties)
- **Branch:** `feat/t28m-native-saved-properties`
- **Base (`main`):** `197d636cddb925043cf2526e57dee0e0499254ba` (T-28 merged via PR #50, head `96c436327dc785f33e92aa14b62bdbf30be1c411`, Push CI `50041902054`, PR CI `50041960368`, post-merge CI `50043482150`)
- **Date:** 2026-12-18
- **Status:** **T-28M INDEPENDENTLY ACCEPTED — PUBLISHED FOR PR CI (AWAITING MERGE AUTHORIZATION)**
  *(Final independent technical verdict accepted by owner; observed native visual implementation approved; remaining native visual verification and continuous Web–Native device evidence explicitly deferred by owner to documented production release gates.)*

---

## 1. Checkpoints

- **Prior checkpoint:** Payload `681cccc84a3702aecb7e4fcd2fced1e319b0a11e17532f4db78c9e2df38b1c3a`, Report `9c5b6f9a2f34157185f61d552ded080d74f2f47a86e07c52ba4b59e165e59854`, Full `100e589e7d7a112958da4e94de73a0819c7026b4c6d19dcbab390bd600e87201`.
- Production source outside `apps/mobile/src/providers/saved-properties-context.tsx` and `apps/mobile/src/__tests__/saved-properties.test.tsx`, backend, migrations, grants, Web production source, dependencies, lockfiles, both worktrees, historical branches, Docker resources, and `Icon\r` remain unchanged.

---

## 2. Authorization Denial & Race Corrections

- **Fail-before reproduction (`saved-properties.test.tsx`):**
  1. `locks down ready, blocks writes, conceals optimistic intents, and ignores same-tenant 200 /auth/me on 403/404 denial`: initially failed at `dn-ready` (`Expected: "false", Received: "true"`).
  2. `prevents stale GET initiated before a newer mutation denial from clearing denial or restoring state`: initially failed at `rc-status` (`Expected: "error", Received: "loading"`), and stale `GET` `200` cleared denial.
- **Correction (`apps/mobile/src/providers/saved-properties-context.tsx`):**
  - Added `denialEpochRef`, `deniedScope` / `deniedScopeRef`, and `isMutationAuthDenialError()` (`401`, `403`, `SAVED_SESSION_ERROR_CODES`, `ACCOUNT_DISABLED`, `FORBIDDEN_ROLE`, explicitly excluding property-specific `404` `PROPERTY_NOT_FOUND`).
  - Both `listQuery.queryFn` and `run()` capture `startedDenialEpoch = denialEpochRef.current` at start and verify `denialEpochRef.current === startedDenialEpoch` after awaits. Any account-wide denial increments `denialEpochRef.current`, latches `deniedScope`, clears `intents`, and bounds `refreshSession()` to once per generation (`revalidatedForGenRef`).
  - Requests initiated before a newer denial throw `StaleScopeError()` on completion and cannot clear `deniedScope` or repopulate `listData`. Earlier mutation callbacks exit immediately on epoch/denial mismatch.
  - While `isDenied` is true: `ready` is `false`, `list.status` is `'error'` (never indefinite `'loading'`), `isSaved`/`isPending` return `false`, and `setDesired` returns early. Recovery occurs only on a fresh `GET /saved` `200` initiated after the latest denial or on a fresh `scopeKey` transition.

---

## 3. Jest Termination Root Cause & Fix

- **Root Cause:** `AppProviders` (`apps/mobile/src/providers/app-providers.tsx`) constructs `new QueryClient` with TanStack Query's default `gcTime: 300_000` (5 minutes). In React, parent `useEffect` cleanup (`AppProviders` → `client.clear()`) runs before child `useEffect` cleanup (`useQuery` observer unsubscribe → `scheduleGc(300_000)`), leaving 4 active `Timeout` handles (`process.getActiveResourcesInfo()`) after unmount in `reconciles saved list through real AppProviders and Expo Network listener`.
- **Fix (Test-only, preserving production `AppProviders`):** In `saved-properties.test.tsx`, `reconciles saved list through real AppProviders` spies on `QueryClient.prototype.defaultQueryOptions` to enforce test-only `gcTime: 0` while preserving the real `Network.addNetworkStateListener` connectivity adapter.
- **Verification:** Both the isolated `AppProviders` regression (`0.621 s`, exit `0`), the 5-suite focused run (**89/89 passed, 0 `act(...)` warnings, natural exit `0`**), and the complete 36-suite Mobile suite (**477/477 passed, 0 `act(...)` warnings in T-28M suites, natural exit `0`** in `18.62 s` without `--forceExit`) exited cleanly.

---

## 4. Verification Summary (Current Revision)

- **Reused T-28 baseline (`197d636cddb925043cf2526e57dee0e0499254ba`, PR #50):**
  - Push CI `50041902054`, PR CI `50041960368`, Post-merge CI `50043482150`: Backend `899 passed, 67 skipped`, Web `516 passed`, Mobile baseline `454 passed`, T-28 PostgreSQL mandatory gate `9/9 passed`.
- **Directly observed Mobile static checks (clean exit `0`):**
  - `npx prettier --check apps/mobile/src/providers/saved-properties-context.tsx apps/mobile/src/__tests__/saved-properties.test.tsx`: **Passed**.
  - `git diff --check`: **Passed**.
  - `npm run typecheck:mobile`: **Passed**.
  - `npm run lint:mobile`: **Passed** (`eslint . --max-warnings 0`).
  - `npm run config:mobile`: **Passed** (`development`, `preview`, `production`).
- **Directly observed Mobile Jest runs (clean natural exit `0`):**
  - Focused 5-suite run (`saved-properties.test.tsx`, `property-links.test.tsx`, `linking.test.ts`, `auth-guards.test.tsx`, `native-auth-lifecycle.test.tsx`, `task-1276`): **5 suites, 89 passed, 0 failed**, **0 `act(...)` warnings**, **natural exit `0`** (`2.501 s`).
  - Complete Mobile suite (`npm test --workspace @dormiostay/mobile -- --testPathIgnorePatterns=/.expo/`, `task-1280`): **36 suites, 477 passed, 0 failed**, **0 `act(...)` warnings in T-28M suites** (pre-existing `act(...)` warnings remain in `host-application.test.tsx` and `showcase.test.tsx`), **natural exit `0`** (`18.62 s`).
- **Retained Qualified Device, Web–Native & Geoapify Findings:**
  - Prior targeted local fixture verification (`final-20261218`, `offline-20261218-080315`) established Android guest flow (`PASS`), Android Save + `Saved` tab (`1 of 200 saved`), Web login + unverified `Saved` access, and owner-observed Web–Native Save/Remove reconciliation with Wi-Fi enabled (`en0` active; configuration-based isolation only). Continuous single-log 4-step `--web-native-seq` and isolated iOS/Android Maestro visual flows for account-switch/unavailable/error/large-text remain qualified findings for owner deferral.
  - Geoapify owner-observed dashboard evidence (151 tile requests / 38 credits Nov 18–Dec 18 on Web Maps key; 0 on Backend key; origin restrictions on Web Maps key; no restrictions on Backend key) and `OPS-06` incident disclosure remain preserved.

---

## 5. Deferred Operational Gates (Unchanged)

- Hosted migration `0010_saved_properties` and narrow `dormiostay_app` grants (`DB-02`, `DB-06`, `DB-07`).
- `AUTH-02` public activation and `AUTH-04` (App Links / AASA).
- `OPS-05` / `OPS-06` (including Geoapify key rotation and backend key restrictions).
- Remaining DB prerequisites, `T-15` content, hosted `/api/v1/saved` proxy/CDN cache-control verification, physical-device accessibility, spoken VoiceOver/TalkBack accessibility, and map-preview Save controls (`D5`).

---

## 6. Changed Paths & SHA-256 Fingerprints

| Path | SHA-256 |
| --- | --- |
| `apps/mobile/app/auth/login.tsx` | `260ad4b2d28234b809175c2d5edf9951915425ecc9cb5d8771ad4e183c6c5e46` |
| `apps/mobile/app/properties/[slug].tsx` | `2915bf3bba3f64a7b081312a51cc30c2b3ccdfcfb12715fc56e07e8eeb152bc0` |
| `apps/mobile/app/search.tsx` | `4a57560ac4d764c025c38e7d97d7e17192b8a563f1c0eb67c174e797aac705b4` |
| `apps/mobile/app/tenant/_layout.tsx` | `ad582b420205120cee39e1f126266d3ba179cdf2df1da9e3d8213eafa8ca928d` |
| `apps/mobile/app/tenant/saved.tsx` | `cd9c6662a2a970946784019e98ee600cd203a14894be2616212a34a93a8f9997` |
| `apps/mobile/src/__tests__/auth-guards.test.tsx` | `f381afc22536f2b8ec25bc8a629103fbad889f8bb816becd181191621e1e4c22` |
| `apps/mobile/src/__tests__/property-links.test.tsx` | `552b532b2cfec90a6e667609076e3d8a22216068f8660985eb8b3ba43d77a3ee` |
| `apps/mobile/src/__tests__/saved-properties.test.tsx` | `b36c57c1a9435dc333bacad3b9ec61770dff39b2746f61e1d497a8f84adc9b89` |
| `apps/mobile/src/components/auth-gate-modal.tsx` | `b30f51377b577e845e67bdb81a766ba486676b28a428a810f6760c05d13cf2e1` |
| `apps/mobile/src/components/explore-home.tsx` | `4016a71c2005b30c60ee3b3a1f0b1ac7f2238c79e85cd908bea2975200fd38a7` |
| `apps/mobile/src/components/handpicked-section.tsx` | `c710f7998c821cbd6f3c200e1496e200f104ebf7a8d75efa6c70668316819ee2` |
| `apps/mobile/src/components/property-detail/property-detail-sections.tsx` | `bae261d3d1cec0692177ee0b2c983c551f07c6c32dc1a300e01c67cb2dea36b8` |
| `apps/mobile/src/components/public-property-card.tsx` | `77d7608eaeb2adcc0e61b62be1d70fa4a17a6acc0436d6d7805b266f1cfc8748` |
| `apps/mobile/src/hooks/use-save-attempt.tsx` | `a38ab5d8f37021df39d6a7e5e726ecab2fd55f20093e082fd9cec6980c1fa134` |
| `apps/mobile/src/lib/linking.ts` | `dde9c1e6a07c81ddc9c53e536bc2a8f57bdd8cfd58dca68009e8bfb94019e441` |
| `apps/mobile/src/lib/saved-properties-api.ts` | `49aa0dedc524ca81d03fb4395f28cdc43c8b42bf8daab085107cf789f51fb504` |
| `apps/mobile/src/providers/app-providers.tsx` | `42341a18945f38991530a5882a6f5e92e6defcfbe02621f87d8df12bd26f1bde` |
| `apps/mobile/src/providers/saved-properties-context.tsx` | `ac5bae35885f2b51a9f3bab4b360725e495181df48dc3f44bc733589d6fe8964` |
| `apps/mobile/src/providers/session-context.tsx` | `7f2720fa9f690ab4e36f575c276eb6c7cfd26842ceb56f8b55242f6d2ceb5c66` |
| `apps/saved-properties.ts` | `71e248f889336042b31627ef84581c34da3d4cf78bf6ca47456923dc5d0b2427` |
| `docs/Feature Ticket List.md` | `a12d7d1336604d53ad60addc06a0451d1bfc31dc299f403cfb47f65abf348499` |
| `docs/Frontend Specification Document.md` | `39de8c02ed853073cd636b54f1e8e5d3c3a01b1d8d33dbb79bcde3ba9b293b71` |
| `docs/Operational Readiness Checklist.md` | `f285ddeb7cf584f82479d74c6df207390c7cba429365e96f43562fe045a3c19f` |
| `docs/T-28 Verification Report.md` | `0488a5df02294f69039d594d15e094a9a69701b42cf41e411b8b59e10f55a32f` |

- **Payload fingerprint (24 paths):** `8c3b37b8d28cddc3f32c60891649a98a3e955dffaeed1c43ef2931d9e423476a`
- **Report (`docs/T-28M Verification Report.md`) & Full (25 paths) fingerprints:** computed at handoff without modifying this report.
