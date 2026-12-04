# DormioStay Dependency Security Maintenance Report

**Branch:** `fix/dependency-security-post-t14m`  
**Base (`origin/main`):** `b24d2b1906daf87467a0e29ae799e081b4a9653b`  
**Status:** `DEPENDENCY MAINTENANCE APPROVED — READY FOR CONTROLLED PUBLICATION`

---

## 1. Before-and-After Audit Summary

| Check | Before (`b24d2b1`) | After (`fix/dependency-security-post-t14m`) |
| --- | --- | --- |
| `npm audit --json` | `1 critical, 3 high, 1 moderate, 1 low` (`6` total) | `0 critical, 3 high, 0 moderate, 0 low` (`3` total — single `expo-router -> query-string -> decode-uri-component` chain) |
| `npm audit --omit=dev --json` | `1 critical, 3 high, 1 moderate, 1 low` (`6` total) | `0 critical, 3 high, 0 moderate, 0 low` (`3` total) |

---

## 2. Exact Dependency Versions Changed & Advisories

| Package | Before | After | Official Advisories | Workspaces & Compatibility |
| --- | --- | --- | --- | --- |
| `cross-spawn` | `7.0.6` | `7.1.2` | `GHSA-ghv9-86vm-4v8m` (critical), `GHSA-m6qr-m48x-3xhh` (high) | Transitive under `@dormiostay/mobile` (`eslint@10.15.0`, `@expo/spawn-async@1.8.0`, `@react-native/debugger-shell@0.86.3`, `execa@5.1.1`). Compatible within `^7.0.6`. |
| `terser` | `5.51.2` | `5.51.4` | `GHSA-6jpm-p5cq-9q44` (moderate) | Transitive under `@dormiostay/web` (`vite@8.3.8`) & `@dormiostay/mobile` (`metro-minify-terser@0.84.5`/`0.84.6`). Compatible patch update. |
| `node-forge` | `1.4.3` | `1.4.4` | `GHSA-w73w-hhm4-q25p` (low) | Transitive under `@dormiostay/mobile` (`@expo/cli@57.0.34`, `@expo/code-signing-certificates@0.0.6`). Compatible patch update. |

---

## 3. Remaining Vulnerability & Compatibility Analysis

The production dependency graph contains `expo-router@57.0.31 → query-string@7.1.3 → decode-uri-component@0.2.2`. npm counts three affected package entries at high severity. The decoder itself has two availability advisories, one moderate and one high. Version 0.5.1 fixes both. [Moderate advisory](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr), [high advisory](https://github.com/advisories/GHSA-qr28-fpjm-wq7f).

**Module compatibility.** The installed query-string requests `^0.2.2`, assigns the direct result of CommonJS `require('decode-uri-component')` to a variable and calls it as a function. Version 0.5.1 is outside that range and provides an ESM default export. A loader may reject the import or return a namespace whose callable function is under `.default`. The source establishes a contract mismatch for a blind override. No failure under a particular Jest or Metro configuration was measured in this review. [Patched package manifest](https://raw.githubusercontent.com/SamVerschueren/decode-uri-component/v0.5.1/package.json), [patched module](https://raw.githubusercontent.com/SamVerschueren/decode-uri-component/v0.5.1/index.js).

**Ingress coverage.** The four new assertions call the production helpers used by `redirectSystemPath → routeIncomingLink`. They establish the fallback route or null action for the selected inputs. Both helpers have additional rejection conditions, so the assertions do not isolate the percent-character check. They exercise neither Expo Router's event dispatch nor query-string's decoder. The pinned Router performs some URL processing before the app hook and contains a navigation parser that calls `queryString.parse`. The review establishes neither universal interception nor a demonstrated bypass.

**Development decision and launch gate.** The three dependency updates reduce exposure and the candidate can proceed for controlled development with public authentication disabled. URL processing remains available before login. An untrusted URL reaching the affected decoder could stall the Mobile JavaScript thread. Before public Mobile distribution or public auth activation, resolve both advisories in the shipped dependency graph. Prefer a compatible upstream Router or query-string fix for SDK 57 if available. A reviewed CommonJS-compatible backport of both fixes is also viable. The audit-suggested Router 58 upgrade would need separate compatibility review and authorization. Verify the resolved production graph, exercise normal and malformed links through cold and warm Router entry points on Android and iOS, and retain T-14M action-token confinement and safe-return checks. For a backport, record the patch provenance and verify the installed artifact if the audit still flags its original version.

---

## 4. Compatibility & Verification Results

- **Pinned Versions Preserved:**
  - `@dormiostay/mobile`: `react@19.2.3`, `react-dom@19.2.3`, `expo@57.0.33`, `expo-router@57.0.31`
  - `@dormiostay/web`: `react@19.3.1`, `react-dom@19.3.1`
- **Clean Install & Hygiene:** `npm ci` (`added 1177 packages`), `npm run format:check`, and `git diff --check` passed.
- **Web (`apps/web`):** `npm run lint` (0 errors/warnings), `npm run typecheck` (0 errors), `npm test` (**15/15** files, **163/163** tests), `npm run build` (`dist/assets/index-BbPQUVjc.js` `594.75 kB`, `183.87 kB` gzip).
- **Mobile (`apps/mobile`):** `npm run config:check` (`development`, `preview`, `production` + EAS), `npm run typecheck` (0 errors), `npm run lint` (0 errors/warnings), `npm test` (**22/22** suites, **190/190** tests including malformed percent-encoding mitigation), `npx expo export --platform ios --platform android` (`4394` iOS modules, `9MB` iOS Hermes `.hbc`, `9.3MB` Android Hermes `.hbc`, `77` assets).
- **Preserved T-14M & Baseline Guarantees:** Unchanged backend (`739` passes / `34` skips, `9` enforcement gates / `29` mandatory integration identities), `31` operational readiness IDs, and pre-launch DPDP gates remain intact.
- **Focused independent decision.** Approved for controlled publication against the recorded base. The lockfile diff changes only version, tarball URL and integrity for the three named packages. All installed versions satisfy every locked consumer range, including Vite’s optional Terser peer. Expo SDK 57, React, React Native and runtime application source are unchanged. The 163 Web and 190 Mobile passes are the candidate’s reported runs. The residual decoder risk and launch gate are recorded in section 3.

---

## 5. Changed-File Manifest (`fix/dependency-security-post-t14m`)

- `package-lock.json` (modified: `cross-spawn` `7.0.6 -> 7.1.2`, `terser` `5.51.2 -> 5.51.4`, `node-forge` `1.4.3 -> 1.4.4`)
- `apps/mobile/src/__tests__/linking.test.ts` (modified: added malformed percent-encoding mitigation tests)
- `docs/Dependency Security Maintenance Report.md` (new)
- Untouched pre-existing artifact: `Icon\r`
