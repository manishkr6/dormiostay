# Dependency audit triage (D9)

**Date:** 2026-12-23 · **Base:** `main` at `7d8a51143723d12b76845b5f817c4e184beec94c`

**Update (2026-12-24):** `npm audit` now reports **13** entries (3 moderate, 10 high), not 27. No package changed. On `2026-12-23T15:33Z` GitHub narrowed the `plist` advisory to `>= 5.0.0, < 5.0.1`, so our `plist` 3.1.1 is no longer affected and its 14 entries are gone. The other 13 are unchanged, `decode-uri-component` included, and **its launch gate stays open**. The rest of this note is the record of 2026-12-23, except where a date says otherwise.

One advisory is fixed. The remaining 27 entries come from the Mobile/Expo packages and have no safe patch within Expo SDK 57. The Web workspace has none. This note adds to the [Dependency Security Maintenance Report](<Dependency Security Maintenance Report.md>), which covers an earlier round.

## Counts

| `npm audit` | Low | Moderate | High | Critical | Total |
| --- | --- | --- | --- | --- | --- |
| Before (2026-12-23) | 1 | 3 | 24 | 0 | 28 |
| After (2026-12-23) | 0 | 3 | 24 | 0 | 27 |
| Now (2026-12-24), `plist` advisory narrowed | 0 | 3 | 10 | 0 | 13 |

npm counts packages, not advisories: a package that depends on a flagged one is flagged too. npm sometimes also listed 31 dependents of the old `minimatch` as low, which gave 59 for the same lockfile. The high and moderate entries were the same in both cases.

## Fixed

`minimatch` `11.0.8` to `11.0.10`, in the root `overrides` and the lockfile ([GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w), low, tooling only). It is the first fixed version and has the same dependencies.

## Remaining

"In the app" means present in the iOS and Android bundles from `expo export`. The Web production bundle contains none of these packages.

| Advisory source | Flagged entries | In the app | Reachable | Why it is not patched now |
| --- | --- | --- | --- | --- |
| `decode-uri-component` 0.2.2: [GHSA-qr28-fpjm-wq7f](https://github.com/advisories/GHSA-qr28-fpjm-wq7f) (high), [GHSA-vcc3-ghjq-m6fr](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr) (moderate) | 3 high: itself, `query-string`, `expo-router` | **Yes** | **No route found**; see below | The fix, 0.5.1, is an ES module. `query-string` 7 calls the result of `require()` as a function, but gets an object. The newest SDK 57 router (57.0.32) still uses `query-string` 7 |
| **No longer flagged (2026-12-24).** `plist` 3.1.1: [GHSA-rwwr-mcmf-whxp](https://github.com/advisories/GHSA-rwwr-mcmf-whxp) (high) | 14 high: itself, `simple-plist`, `xcode`, `expo`, `expo-splash-screen`, `@maplibre/maplibre-react-native`, `@sentry/react-native`, and `@expo/` `cli`, `config`, `config-plugins`, `inline-modules`, `local-build-cache-provider`, `metro-config`, `prebuild-config` | No; only parent packages are | No. Used while generating the iOS project, on our own files | The fix, 5.0.1, is two major versions up, and `simple-plist` needs version 3 |
| `parse5` 7.3.0: [GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84) (high) | 5 high: itself, `jsdom` 20, `@types/jsdom`, `jest-environment-jsdom`, `jest-expo` | No | No. Mobile tests only | The fix, 8.1.1, is a major version and an ES module. `jest-expo` for SDK 57 uses `jsdom` 20 |
| `domutils` 3.2.2: [GHSA-42h4-gpjh-8xhf](https://github.com/advisories/GHSA-42h4-gpjh-8xhf), [GHSA-67qx-9g9r-35qr](https://github.com/advisories/GHSA-67qx-9g9r-35qr) (high) and four moderate; `css-what` 6.2.2: [GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4), [GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942), [GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff) (moderate) | 2 high: `domutils`, `css-select`. 3 moderate: `css-what`, `react-native-svg`, `lucide-react-native` | No; only `react-native-svg` and `lucide-react-native` are | No. Only `react-native-svg/css` loads them, and nothing imports it | npm offers no fix. The fixed versions are major versions and ES modules, and `react-native-svg` 15.16.2 still needs `css-select` 5 |

Overriding `query-string` to 9.5.0, 9.5.1 or 10.0.1 is also unsafe: those versions export only a default object, while Expo Router calls `queryString.parse` and `queryString.stringify` directly on the import, and overriding only the decoder fails because `decode-uri-component` 0.5.1 is ESM-only, which the CommonJS `query-string` 7 cannot call directly.

Do not run `npm audit fix --force`. It proposes `expo` 46, `@sentry/react-native` 5 and other breaking changes.

## `decode-uri-component` and links

The decoder is in the shipped app, but no link or navigation path in the app was found to call it.

- **The path the app uses:** link → `+native-intent.tsx` → `routeIncomingLink` → `safeIncomingPath` → `getLinkingConfig.js` → `fork/getStateFromPath.js` → `parseQueryParams` in `fork/getStateFromPath-forks.js`. The last step uses `URLSearchParams`. `router.push` uses the same parser.
- **The path that reaches the decoder:** `react-navigation/core/getStateFromPath.js:499` → `queryString.parse` → `decode-uri-component`. It is the default for React Navigation's own `NavigationContainer`, `useLinking` and `useLinkTo`. Expo Router always supplies its own parser, and the app uses none of the three.
- **Other uses:** the router also calls `queryString.stringify`, which does not decode.

A temporary Jest probe counted decoder calls, using the real router and the real `+native-intent.tsx` with test screens. Malformed links gave **0 calls** on cold start, on a link received while running, and through `router.push`. The first two also gave 0 with `+native-intent.tsx` removed. A direct call to the React Navigation parser gave 2, which shows that the probe detects calls. The probe was not run on a device and is not kept in the repository.

This corrects `docs/T-04M Verification Report.md`, which says that internal navigation and universal links reach line 499.

**The launch gate stays.** As section 3 of the earlier report requires, before public Mobile distribution or public auth activation:

- both `decode-uri-component` advisories must be resolved in the shipped app, and the resolved production dependencies checked; and
- normal and malformed links must be verified, cold and warm, on Android and iOS, with the T-14M action-token and safe-return checks still in place.

The reachability finding above does not replace either condition. The possible fixes are a compatible upstream release, a reviewed CommonJS backport, or a separately approved move to a fixed Expo SDK.

## `@sentry/cli` install script

`npm ci` warns that the install script of `@sentry/cli` 2.58.4 is not in `allowScripts`. **This is only a warning: npm 11 (`11.19.0`) still runs unreviewed install scripts by default**, and neither our npm configuration nor the plain `npm ci` in CI blocks them. So the script runs on every clean install. It exits early, without a download, when the platform package from the lockfile is present (macOS, Linux and Windows are listed); otherwise it tries to download the program from Sentry. That early exit depends on the platform package, not on any script blocking. **Leave the package out of `allowScripts` in this change:** the warning stays visible instead of the script being silently approved, and no package or npm configuration change is needed here. Review this again when hardening CI with `strict-allow-scripts` or explicit `allowScripts` entries, when updating the Sentry packages, or before enabling source-map or debug-symbol upload.

## Check again

- At every Expo, `expo-router`, `react-native-svg` or `@sentry/react-native` update.
- When planning Expo SDK 58. npm lists `expo-router` 58.1.2 and `jest-expo` 58.0.18 as fixed.
- Before the T-46 release builds, and before public Mobile distribution or `AUTH-02`.
- At once, if code starts to import `react-native-svg/css`, `useLinkTo` or React Navigation's `NavigationContainer`.
