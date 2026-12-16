# T-26M Verification Report — Native Interactive Maps

**Merge status (recorded at T-27):** merged to `main` by PR #47 (`d6db0614b8690bd22c6660c27e6f78ae852550ad`); post-merge CI on that revision completed successfully. The hosted release gates below remain open.

**Status:** Final independent technical acceptance is **approved** (§21). C1, C2 (§19) and F-A1 (§20.7) are closed. The owner approved the current native map layout (§22). Publication for CI review is authorised (§22); merge is not. Production files are frozen at the accepted checkpoint. The release gates in §13, §18.5, §21.6 and §22 remain open.

**Scope:**
- Native (Android/iOS) list-first search with a full-screen map (§17): public-coordinate markers, selection preview, a three-state results sheet, and explicit map-area search on the T-26 `bbox`/`applied_bbox` contract.
- A reusable Owner pin-placement adapter for T-21M.
- Pure map helpers shared with Web.
- The public discovery base map on Web, Android and iOS: Geoapify **OSM Bright Smooth** (`osm-bright-smooth`), confirmed by the owner (§16, §18). The owner pin-placement (wizard) map keeps `osm-bright`.

There is no backend, migration, grant or policy change. The only Web behaviour change is the §16 base-map style.

**Style history:** earlier sections and the T-26 report record evidence gathered while the style was Geoapify **Positron**. That evidence is historical; the current implementation is OSM Bright Smooth.

## 1. Starting checkpoint

- **Base:** authoritative `main` = `origin/main` = `0d0b1e1a490b1db14be3fd37ecde1d3991246eeb` (T-26 merge, PR #46). Post-merge CI run 49501466032 passed: API 825 passed / 48 skipped with all PostgreSQL and Redis gates at 0 skips; Web 430; Mobile 310.
- **Branch:** `feat/t26m-native-interactive-map`, created from that commit. The index is empty.
- **Preserved:**
  - historical branches;
  - both worktree registrations, including `/Users/manish/Desktop/dormiostay-frontend`, which is listed as prunable and was not pruned;
  - Docker resources;
  - the untracked `Icon\r`.

## 2. Dependency selection

| Item | Result |
| --- | --- |
| Library | `@maplibre/maplibre-react-native` **11.5.2** (latest on npm at selection; exact pin, `save-exact`) |
| Licence | **MIT** (`LICENSE.md`: © 2022 MapLibre contributors; © 2015-2020 Mapbox) |
| Peers | `expo >=54`, `react >=19.1`, `react-native >=0.80`. The project uses Expo SDK 57 (57.0.33), React Native 0.86.3 and React 19.2.3, which satisfy them. The library is New Architecture only; Expo Go is unsupported, so development builds are required. |
| Added lockfile entries | `@maplibre/maplibre-react-native` 11.5.2 (MIT); nested `@maplibre/maplibre-gl-style-spec` 26.4.4 (ISC); `@turf/distance`, `@turf/helpers`, `@turf/invariant`, `@turf/length`, `@turf/meta` and `@turf/nearest-point-on-line` 7.5.1 (MIT). This is a 140-line insertion with no removals. The existing Web `@maplibre/maplibre-gl-style-spec` 27.2.0 is unchanged. |
| Native SDKs | **iOS:** MapLibre.framework 6.31.0 (`MapLibreReactNative` pod 11.5.2). **Android:** `org.maplibre.gl:android-sdk` 13.6.1, annotation/scalebar plugins 3.0.2, `android-sdk-turf` 6.0.1 (minSdk 24). |
| Map style | Geoapify **OSM Bright Smooth** vector style (`https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json`), loaded only when a native key is configured. It replaced Positron on Web and Native in §16. |
| Not introduced | No WebView, MapLibre GL JS, duplicate geocoding service or backend tile proxy |

## 3. Reuse

- **Shared pure helpers (`apps/discovery-map.ts`).** These were moved verbatim from the Web modules, which now re-export them, so Web behaviour and tests are unchanged:
  - bbox validation, canonicalization and outward rounding: `validateBounds`, `normalizeViewportBounds`, `serializeBbox`, `parseBbox`, `wireBbox`, `boundsEqual`;
  - `applied_bbox` confirmation: `confirmsAppliedBbox`;
  - public-coordinate extraction: `projectPublicMapPoints`, which is generic over the item type;
  - price and accessible marker labels: `markerPriceLabel`, `markerAccessibleLabel`, `formatRupeeAmount`;
  - screen-space grouping: `groupMarkers`;
  - selection and reconciliation: `mapSelectionReducer`, `highlightedId`.

  Only the Web-only kill switch `VIEWPORT_SEARCH_API_SUPPORTED` stays in `apps/web/src/lib/map/map-bounds.ts`.
- **T-25M search is reused unchanged:** the discovery gate (sequence numbers, 404 latch), stale-response protection, filters, sorting, infinite scroll and error kinds. A map area is part of the React Query key (`searchResultsQueryKey(params, bbox)`; unchanged when there's no area), so every new area starts at page 1 with a fresh page sequence.
- **T-26 backend viewport search is reused without backend change:** optional `bbox`, plus the `applied_bbox` echo.
- **Not recreated on native:** the Web attribution-matching utility. Native maps use MapLibre's attribution button plus one canonical credit line (§4).

## 4. Implementation

- **List-first and lazy loading** (`apps/mobile/app/search.tsx`):
  - The list renders first. The toolbar's original **Show map / Show list** toggle has been replaced (§17) by a floating **Map** button in list mode and a **List** button in the results sheet.
  - The map module (`src/components/map/property-map-view.tsx` and `@maplibre/maplibre-react-native`) loads only on first Show map, through `lazy(async () => require(...))`. Metro evaluates the module on first require, and on device it was not initialized before Show map (§7).
  - The FlatList stays mounted while hidden, so switching back keeps its position. Since §17, a wrapping view hides it, which is needed on Android. On every switch, screen-reader focus moves to the switching button.
- **Markers:**
  - Only items with `location.public_latitude`/`public_longitude` are mapped. Items without them are listed only, and the coverage line says so.
  - Markers are white price pills. A selected marker is a violet pill. "Rent on request" is shown when rent is null.
  - Nearby markers group with real counts into indigo clusters, using the shared `groupMarkers` over `map.project()` screen points (52 dp). Pressing a cluster fits the camera to its members.
  - Coincident listings form a stack with a chooser.
  - Each marker is an accessible button labelled with name, price and exact/approximate location, with a `selected` state.
- **Selection preview:** shows name, place with "· approximate location" where applicable, straight-line distance text, "From ₹X / month", **View details**, and **Close preview**. A map press clears the selection.
- **"Stays on this map"** (added during device verification, §8): a map control that lists every mapped stay in the existing chooser. Choosing one opens the preview.
  - It is the non-gesture route to every marker on both platforms.
  - Since §17 it is shown while the results sheet is collapsed, and the sheet's cards with **Show on map** are a second route.
- **Area search:**
  - Gestures never search. A user gesture, or the zoom buttons, drafts the viewport with `normalizeViewportBounds`.
  - **Search this area** appears only for a valid draft that differs from the committed area. Otherwise a hint shows: "Zoom in to search this area" (span over 5°) or "Move the map to choose an area to search". "Searching approved stays…" shows while loading.
  - Committing writes the canonical `bbox` route parameter. That updates the query key, so the search starts at page 1.
  - A **Map area** chip ("Remove map area") and Clear all remove the area. Filter and sort changes keep it.
  - An invalid route `bbox` is removed, with a notice.
- **`applied_bbox` across pages:** `searchPublicProperties` sends `bbox` and requires `confirmsAppliedBbox` on **every** page, otherwise it throws `AREA_NOT_CONFIRMED`.
  - On page 1 this gives the error card "Map area search could not be confirmed", with Try again and the chip still removable.
  - On later pages, already loaded results stay and the map shows "More stays could not load."
  - `applied_bbox` is stripped before results reach the UI.
- **Camera:** refits once per committed search. It doesn't refit while an area is committed, so the user's viewport stays.
- **Failure handling:** a missing key, a provider or style failure (`onDidFailLoadingMap`, a 20 s load timeout, or a render error caught by the `MapBoundary` error boundary) all show a notice. The list, filters and Load more keep working; Retry map appears only when the configuration is valid.
- **Attribution:**
  - MapLibre's native attribution button stays enabled (top-left; logo off).
  - A visible canonical credit line always shows: "Powered by Geoapify · © OpenMapTiles · © OpenStreetMap contributors", exposed as "Map data: …".
  - The fixture style shows "Local fixture map: not provider tiles".
- **Fixture map:** the `map_fixture=1` route parameter is honoured only in `__DEV__`. It selects an inline local style (background plus a 1° graticule; no glyphs, sprite, tiles or network) for deterministic verification.
- **Owner pin adapter (`PinPlacementMap`):**
  - Controls: lazy map canvas; tap to place; draggable pin (`ViewAnnotation` `onDragEnd`); "Place pin at map centre"; nudge buttons ("Move pin north/west/east/south"); validated latitude/longitude inputs with "Use these coordinates".
  - Map failure and missing-key notices keep manual entry working.
  - Coordinates are normalized to 7 decimals and validated in `src/lib/pin-placement.ts`.
  - It makes no API calls and has no geocoding of its own; T-21M supplies the existing server geocoding. The full T-21M wizard is not implemented.

## 5. Environment configuration and the native-key limitation

- **New variable:** `EXPO_PUBLIC_GEOAPIFY_MAP_KEY` (mobile scope, public, feature "Native map").
  - Added to the `scripts/env-check.mjs` inventory only; checker logic unchanged.
  - Template entry in `apps/mobile/.env.example`, commented out with the OPS-06 note.
  - Covered by a focused test, "the native map key is a public feature and must not reuse the server key (T-26M)": not configured, configured, and an error on server-key reuse, without printing the value.
  - Documented in `docs/Environment Configuration.md` §4.4 and the Frontend and Technical Architecture documents.
- **No key is configured anywhere in this change.**
  - Local Metro ran with the variable set to an empty value. Device verification used the fixture style; the missing-key path was verified as well.
  - The server `GEOAPIFY_API_KEY` and the Web `VITE_GEOAPIFY_MAP_KEY` were neither reused nor read.
  - No live provider request was made (§7).
  - Tests don't read env files: `resolveNativeMapConfiguration` is driven by arguments or spies.
- **Limitation (OPS-06, open).** A native key is compiled into the app and cannot be origin-restricted like the Web key. A separate public key does not by itself satisfy application-level restriction. Before release, the owner must establish the available Geoapify restriction for native keys, a quota cap and usage monitoring, and configure a native-only key per EAS profile.

## 6. Native build compatibility

- **Expo config:** plugin `@maplibre/maplibre-react-native` is added before `./plugins/with-ios-scene-delegate.cjs`. `npm run config:check` passed: all variants, EAS profiles and environment isolation.
- **Prebuild:** `npx expo prebuild --no-install` (CI=1) regenerated the git-ignored `ios`/`android` directories.
  - The Podfile contains the generated `$MLRN.post_install(installer)` block.
  - `AppDelegate.swift` still contains the scene-delegate code from the existing plugin.
  - The merged Android manifest keeps `ACCESS_COARSE/FINE_LOCATION` removed (`tools:node="remove"`).
  - Regeneration removed the git-ignored T-25M debug network-security overlay used for local TLS. It was restored from a backup. It is local verification infrastructure, not part of the candidate.
- **iOS:** `pod install` added MapLibreReactNative 11.5.2.
  - The Debug simulator build **succeeded**, with MapLibre.framework 6.31.0 embedded.
  - The app ran under the scene lifecycle on iPhone 18 Pro (iOS 27.2 simulator, Xcode 27.3): launch, Explore and the map all rendered.
- **Android:** `./gradlew assembleDebug` (JDK 17) **succeeded** in 7 m 34 s, and the APK contains `libmaplibre`. It ran on the Pixel_8_Pro AVD (Android 17, API 37, arm64).
- **Export:** on the initial candidate, `npm run export:check` passed with Web 3746, iOS 4497 and Android 4581 modules. On the final candidate (§18) it passed with Web 2823, iOS 4499 and Android 4541 modules.
- The native builds predate the JavaScript-only corrections in §8 and §17. Those changes need no native rebuild; they ran on the same development binaries through Metro. No native dependency or configuration changed after the builds.

## 7. Device verification (simulator and emulator)

**Method**

- **Local fixture API:** HTTPS on `127.0.0.1:8443` with the git-ignored T-25M local certificate.
  - It serves 19 synthetic Gangtok listings: two coincident, one without a public location, one with no rent.
  - It filters by `bbox`, sorts, pages 12 at a time and echoes `applied_bbox`.
  - A control endpoint switches it to `fail` or `noconfirm` mode.
- **Metro** on port 8082, with `EXPO_PUBLIC_GEOAPIFY_MAP_KEY` empty. Port 8081 belongs to another process and was not touched.
- **Reaching the fixture map.** Incoming links with a query string are sent to `/` by the existing `safeIncomingPath` (`src/lib/linking.ts`), so `…/search?map_fixture=1` can't arrive by deep link on either platform. This is pre-existing security behaviour and was not changed. The harness instead called `router.push('/search?map_fixture=1')` through Metro's development-only Hermes inspector. This is dev tooling only; there was no source change.
- **iOS:** an XCUITest harness (git-ignored `apps/mobile/.expo/t26m-runtime`) with accessibility audits.
- **Android:** `adb` input plus `uiautomator` dumps.

**Results (initial implementation, before §16 and §17; simulator and emulator only, not physical devices)**

| Behaviour | Android emulator | iOS simulator |
| --- | --- | --- |
| List-first; map module not initialized before Show map, initialized after | Verified (module-state probe) | Verified |
| Provider style path not exercised (no key; at that time the configured style was Positron, now OSM Bright Smooth, §16); fixture style renders with graticule | Verified | Verified |
| White price pills, real cluster counts, "Rent on request" | Verified | Verified |
| Marker press → violet pill + preview; Close preview | Verified (after §8 fix) | Verified (`selectedState=true`) |
| Cluster press zooms in without offering a search | Verified | Verified |
| Stack chooser lists both coincident stays; row → preview | Verified | Verified (2 rows) |
| "Stays on this map" lists every mapped stay; row → preview | Verified | Verified |
| Pan offers Search this area with **no request** | Verified (API log) | Verified |
| Search this area → page 1 with canonical `bbox` (e.g. `88.60432,27.32611,88.63685,27.34552`), route `bbox`, Map area chip, Filters (1), no refit | Verified | Verified |
| Zoomed out over 5° → "Zoom in to search this area" | Verified | Verified |
| Unconfirmed `applied_bbox` → "Map area search could not be confirmed" + Try again, chip kept | Verified (`noconfirm`) | Jest |
| Remove map area → unfiltered request, route `bbox` removed | Verified | Verified |
| Show list → list restored at its position (original toolbar toggle; re-verified with the §17 layout) | Verified | Verified |
| Missing key → "The map is not available here", no Retry, Show list | Verified | Verified (audit 0 issues) |
| API failure on refresh → earlier results and map kept with a notice | Verified (`fail`) | Not repeated |
| Native attribution button + visible credit line | Verified | Verified |
| No provider requests | API log: only `/api/v1/*` and `/__control`; no provider host in either device log | Same |

The §17 layout was verified again on the same simulator and emulator (§17.3).

**Owner pin adapter.** It has no app route yet; T-21M will mount it. It is verified by Jest only (§9) and was **not exercised on any simulator, emulator or device**.

## 8. Defects found during device verification and their corrections

1. **Android marker press didn't select.**
   - **Cause:** MapLibre Android delivers a marker tap to the Marker's bubbling `onPress`, not to the child `Pressable`. The event then bubbled to the Map `onPress`, which cleared the selection straight away. This was confirmed with temporary instrumentation, since removed.
   - **Correction:** each `Marker` handles `onPress` with `event.stopPropagation()`. The inner `Pressable` keeps the accessible button and its action; selection is idempotent.
   - **Test:** the Jest mock now records Marker props and simulates the native bubble (`pressNativeMarker`). The test "keeps a native marker press selected instead of letting it clear on the map" covers it.
2. **Android markers aren't exposed to accessibility services.**
   - **Cause:** `uiautomator` and `dumpsys` show the library's `MLRNMarkerViewContent` wrappers with 0×0 bounds, so their children count as invisible. This is library behaviour and can't be fixed from JS.
   - **Correction:** the **Stays on this map** control (§4) lists every mapped stay in the existing chooser.
   - **Test:** "lists stays sharing one location and every stay on the map without gestures", which also adds the first Jest coverage of the stack chooser.
   - **Further fix:** the chooser list is capped at three rows (it scrolls), so its title and Close stay inside the map frame.
3. **Intermittent `act()` warnings in the new test file.** Query, projection and VirtualizedList batch updates landed after a test ended. `afterEach` now flushes them inside `act` (80 ms) before unmount, and five consecutive runs were clean.
4. **Harness only.** Metro started with `CI=1` doesn't watch files, so early device runs used a stale bundle. Metro was restarted with watching enabled, and every result in §7 comes from the final code, confirmed by fetching the served bundle.

## 9. Test and check results (final candidate, §18)

| Check | Result |
| --- | --- |
| Web typecheck, lint | Pass (final candidate) |
| Web `npm test` | **38 files, 430 passed**. Run after the §16 style change; no Web or shared file changed afterwards, so the result is reused for the final candidate |
| Mobile typecheck, lint (`--max-warnings 0`) | Pass (final candidate) |
| Mobile `npm run test:mobile` (complete suite, run once) | **31 suites, 349 passed**, 0 failed, 0 skipped. That's 310 on `main` plus 39 new: `native-map.test.tsx` 31 and `pin-placement.test.tsx` 8. No duplicate test files or titles |
| Env `npm run test:env` | **54 passed**, 0 failed, 0 skipped |
| `npm run env:check` | 0 errors, 0 warnings, 0 incomplete verifications |
| Mobile `config:check` | Pass: all variants, EAS profiles and environment isolation |
| Mobile `export:check` | Pass: Web 2823, Android 4541 and iOS 4499 modules |
| Prettier on all 29 candidate paths (`.env.example` has no Prettier parser); `git diff --check`; trailing-whitespace and final-newline scan of untracked files | Pass |
| API suite; native builds | Not rerun: there is no backend or native change since §6 |

The initial candidate recorded Mobile 341 tests (23 native-map tests); §17 added 8 more.

- **New native-map tests cover:**
  - list-first with no library load;
  - public-coordinate markers and coverage;
  - clusters and zoom;
  - preview, selection and View details;
  - native marker press propagation;
  - stack and full-map choosers;
  - focus return;
  - gestures never search; canonical `bbox` at page 1;
  - the too-large hint;
  - a filter change keeps the area; Remove area; Clear all;
  - unconfirmed page 1; a mismatched `applied_bbox` on page 2;
  - stale area response ignored;
  - invalid route `bbox`;
  - missing key; provider failure plus Retry; style timeout;
  - attribution and credit; the OSM Bright Smooth URL and Geoapify credit;
  - configuration units;
  - §17 map mode: sheet states and button alternatives, list-only stays, marker↔card synchronisation, sheet pagination with coverage, visible-area search, and credit placement.
- **Pin tests cover:** coordinate rules; tap, drag and nudge; map centre; typed validation; map failure with manual entry and retry; no key, with no API calls.
- **Observed in the final full Mobile run:** one `act()` warning (`ExploreHome`) from the unchanged `showcase.test.tsx`, with no failures. Earlier runs saw similar warnings from `host-application.test.tsx` and `search-results.test.tsx`. These are recorded as timing observations in unchanged suites, which were not modified.

## 10. Visual evidence

- The initial screenshots (§7) were taken with the original fixed-height map.
- The current screenshots (§17, §18.4) show the final layout on the iPhone 18 Pro simulator and the Pixel 8 Pro emulator.
- All are local verification artefacts outside the repository and are not part of the candidate.
- They show the local fixture style, not provider tiles. Credentials never appear in them: no key was configured.

## 11. Acceptance mapping

| Criterion | Source | Evidence |
| --- | --- | --- |
| Android/iOS map configuration documented and tested; public keys restricted; no backend keys bundled | `app.config.ts`, `map-config.ts`, env inventory/template/docs | `config:check`, export, both native builds, env test; restriction is OPS-06 (open, §5) |
| Only API-approved public coordinates; straight-line distance and attribution visible | `projectPublicMapPoints`, `MapPreview`, credit line | Jest; simulator/emulator (listing 19 listed only; credit and attribution button) |
| Map failure leaves the list usable; accessible alternatives to gestures | `MapBoundary`, timeout, notices; zoom buttons, Search this area, cluster/stack/full choosers, sheet buttons, list | Jest; simulator/emulator missing-key, failure and chooser runs; Android marker limit mitigated (§8) |
| Owner pin adapter for T-21M, no duplicate geocoding | `pin-placement-map.tsx`, `pin-map-canvas.tsx`, `pin-placement.ts` | 8 Jest tests; no API call |
| List-first, Map/List switching, lazy loading | `search.tsx` | Jest; simulator/emulator module-state probe |
| Full-screen map, floating Map button, three-state results sheet with button alternatives | `search.tsx`, `results-sheet.tsx`, `property-map-view.tsx` | Jest; simulator and emulator (§17.3) |
| Marker/card synchronisation; unloaded stays never shown as markers | `search.tsx`, `property-map-view.tsx` | Jest; simulator and emulator (§17.3) |
| Cross-platform OSM Bright Smooth; wizard keeps `osm-bright` | both `map-config.ts`; `PropertyLocationMap.tsx` unchanged | Web and Mobile style tests; live rendering is a hosted gate |
| Viewport search: canonical bbox, `applied_bbox` on every page, pagination reset, stale protection | `public-discovery-api.ts`, `search.tsx` | Jest; fixture API log |
| Filter/sort sync, area chip and removal | `search.tsx` | Jest; simulator/emulator |

## 12. Known limitations and observations

- **Android:** individual map markers aren't reachable by TalkBack (library 0×0 wrappers). Stays on this map and the list are the accessible routes.
- **iOS:** the simulator accessibility audit reports unlabelled, marker-sized MapLibre annotation elements beside the labelled marker buttons. Their count varies with map state; up to 16 were seen with the preview open. Labelling them through the annotation `title` isn't exposed by `Marker` and couldn't be checked for double announcement without a screen reader, so it's left for physical-device spoken verification.
- **iOS attribution button:** the MapLibre attribution ("i") button has no accessibility description in the simulator audit (library ornament).
- **Selected marker under the sheet:** while the sheet is open, a selected marker in the covered part of the map is not visible; the highlighted card represents the selection.
- **Simulator/emulator only:** every native result in §7 and §17 comes from the iPhone 18 Pro simulator and the Pixel 8 Pro emulator. None is physical-device verification.
- **Deep links:** with a query string they land on `/` by design (`safeIncomingPath`), so the dev-only fixture parameter is reached in-app only.
- **Not exercised:**
  - real OSM Bright Smooth tiles and provider failure (no key; OPS-06/hosted gate);
  - physical devices, and VoiceOver/TalkBack speech;
  - the Owner pin adapter on any simulator, emulator or device (no route until T-21M).

## 13. Remaining release gates

- **Hosted native provider verification:** after a native key exists and with authorization, verify OSM Bright Smooth loading, the credit line and attribution button, and style-failure fallback on development builds.
- **Live OSM Bright Smooth on Web:** style, tiles, sprites and glyphs; single credits with links; marker contrast and readability. This is part of the T-26 hosted provider gate (Readiness Checklist).
- **Owner visual approval** of the final native layout (§17) and of live OSM Bright Smooth rendering.
- **Owner pin adapter on a device:** when T-21M mounts it.
- **OPS-06:** native key restriction, quota cap and monitoring, set per EAS profile. Never the server or Web key.
- **OPS-05 and the other T-26 hosted gates:** as recorded in the T-26 report and the Readiness Checklist.
- **Physical-device and spoken accessibility** for T-25M and T-26M, including the §12 map limitations.
- **AUTH-02:** public authentication stays disabled (`AUTH_ENDPOINTS_ENABLED=false`), and activation is not authorized.
- **CI:** mandatory CI on the final PR revision, then independent review, publication, merge and post-merge CI. None of these is authorized or done.

## 14. Changed-file manifest

| Path | Change |
| --- | --- |
| `apps/discovery-map.ts` | New: shared pure map helpers moved from Web |
| `apps/web/src/lib/map/map-bounds.ts` | Re-exports shared bounds; keeps the Web kill switch |
| `apps/web/src/lib/map/map-features.ts` | Re-exports shared helpers; typed Web wrapper; keeps coverage text |
| `apps/web/src/lib/map/map-selection.ts` | Re-exports the shared reducer |
| `apps/mobile/package.json` | `@maplibre/maplibre-react-native` 11.5.2 |
| `package-lock.json` | Additive entries (§2) |
| `apps/mobile/app.config.ts` | MapLibre config plugin |
| `apps/mobile/.env.example` | `EXPO_PUBLIC_GEOAPIFY_MAP_KEY` template entry (commented) |
| `apps/mobile/app/search.tsx` | Lazy map, area route state, chip, coverage, failure notices; floating Map button, full-screen map, results sheet, marker/card sync (§17) |
| `apps/mobile/src/lib/public-discovery-api.ts` | `bbox` request, per-page `applied_bbox` confirmation, `area` error kind, area query key |
| `apps/mobile/src/lib/map-config.ts` | New: key, OSM Bright Smooth URL, fixture style, configuration |
| `apps/mobile/src/lib/pin-placement.ts` | New: coordinate rules |
| `apps/mobile/src/components/map/property-map-view.tsx` | New: search map; sheet inset, visible-area search, focus requests (§17) |
| `apps/mobile/src/components/map/pin-placement-map.tsx` | New: Owner pin adapter |
| `apps/mobile/src/components/map/pin-map-canvas.tsx` | New: lazy pin map canvas |
| `apps/mobile/src/components/map/results-sheet.tsx` | New: map-mode results bottom sheet (§17) |
| `apps/mobile/__mocks__/@maplibre/maplibre-react-native.tsx` | New: Jest stand-in (test only), including call-time `unproject` |
| `apps/mobile/src/__tests__/native-map.test.tsx` | New tests |
| `apps/mobile/src/__tests__/pin-placement.test.tsx` | New tests |
| `scripts/env-check.mjs` | One inventory entry |
| `scripts/env-check.test.mjs` | One focused test |
| `docs/Environment Configuration.md` | Native key rules and §4.4 row |
| `docs/Feature Ticket List.md` | T-26M status |
| `docs/Frontend Specification Document.md` | Native map row; key handling |
| `docs/Technical Architecture Document.md` | Native maps selection, §4.3, env row |
| `docs/Operational Readiness Checklist.md` | T-26M section; OSM Bright Smooth hosted items |
| `apps/web/src/lib/map/map-config.ts` | Public discovery style `positron` → `osm-bright-smooth` (§16) |
| `apps/web/src/lib/map/map-core.test.ts` | Style URL assertions (§16) |
| `docs/T-26M Verification Report.md` | This report |

That's 29 paths (18 modified, 11 new), and the untracked `Icon\r` is excluded. There is no backend, migration, grant, role, policy or workflow change. Generated native projects, harness files, the fixture API and screenshots are git-ignored or outside the repository. Fingerprints are computed after this report is finalized and delivered in the handoff (method in §18.3), so the report doesn't fingerprint itself.

## 15. Processes and boundaries

- In each verification round I started and stopped only my own processes: the fixture API, Metro on 8082 and the Android emulator. The iOS simulator was already running and was left running. Port 8081 belongs to another process and was not touched.
- Android display density was overridden for the narrow-screen check, then reset to 480.
- There were no database writes, live provider calls, hosted changes, staging, commits, pushes or merges.

## 16. Cross-platform map style consistency (owner-requested change)

The owner preferred a geographically detailed map with clearer roads, green areas and prominent locality names. The public discovery base map on Web, Android and iOS changed from Geoapify Positron to **OSM Bright Smooth**. This is included in the T-26M branch; T-26 is not reopened.

**Identifier verification.** The official Geoapify Map Tiles documentation (`https://apidocs.geoapify.com/docs/maps/map-tiles/`, "OpenStreetMap styles URLs" table) lists `osm-bright-smooth` as a vector and raster style, with `https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json?apiKey=YOUR_API_KEY`. The same page requires the Geoapify (Free plan), OpenStreetMap and OpenMapTiles credits for every style except `osm-carto`. These are the three credits the application already enforces. Only the documentation page was read; no Geoapify API, style, tile or key request was made.

**Change.**

| Path | Change |
| --- | --- |
| `apps/web/src/lib/map/map-config.ts` | `buildGeoapifyStyleUrl` now returns the `osm-bright-smooth` style URL; comments updated |
| `apps/mobile/src/lib/map-config.ts` | Same style for the native map; comments updated |
| `apps/web/src/lib/map/map-core.test.ts` | Web style URL and configuration assertions |
| `apps/mobile/src/__tests__/native-map.test.tsx` | Native style URL and configuration assertions |
| Spec, architecture, environment and readiness documents | Style name and hosted verification items |

**Preserved, unchanged:** the owner wizard map (`PropertyLocationMap.tsx`, `osm-bright`, asserted by its existing test); white price markers and violet selected markers (style-independent DOM/native markers); clustering, viewport search, `bbox`/`applied_bbox`, previews and geographic privacy; the attribution matcher, canonical credits and source links; the environment checker; the backend. The key variables and key separation are unchanged.

**Attribution.** The matcher is not redesigned. Its tests keep the Positron markup recorded live in T-26 §22 as matcher fixtures; they don't describe the new style. The live OSM Bright Smooth attribution has not been inspected. If it lacks a recognised credit, the application adds its canonical credit with the link, so no mandatory credit or link can be lost. Whether each credit appears exactly once with the new style is a hosted check.

**Checks (this change, run once).**

| Check | Result |
| --- | --- |
| Web `map-core.test.ts` + `PropertyLocationMap.test.tsx` | 2 files, 56 tests passed |
| Web full suite (`npm test`) | 38 files, 430 tests passed |
| Mobile `native-map.test.tsx` + `pin-placement.test.tsx` | 2 suites, 31 tests passed |
| Web and Mobile `tsc --noEmit` | Clean |
| ESLint (changed source and test files, `--max-warnings 0`) | Clean |
| Prettier (changed files and `docs/*.md`) | Clean after formatting `map-core.test.ts` |
| `git diff --check` | Clean |

The full Mobile Jest suite, device builds and `env:check` were not rerun: the change is a style URL constant and its tests, with no configuration, dependency or native change.

**Not verified (hosted gates, not authorized here).** Live loading of the `osm-bright-smooth` style, tiles, sprites and glyphs on Web and on native development builds; the readability of roads, green areas and locality names beneath the markers; marker contrast against the brighter base map; and the live attribution (single credits with links). The owner has confirmed OSM Bright Smooth as the authoritative public discovery style (§18). The T-26 visual approval covered Positron, so **visual approval of live OSM Bright Smooth rendering is still pending**. It belongs with the hosted provider verification (Readiness Checklist).

## 17. Premium native map and list experience (owner-approved refinement)

An owner-approved mobile layout refinement, inspired by the map-browsing pattern of large stay marketplaces without their branding or booking features. It is JavaScript-only. There is no backend, dependency, native-configuration, environment or provider change. The Owner pin-placement adapter is unchanged.

**Checkpoint.** Before starting, the T-26M working tree was preserved outside the repository: the tracked diff, an archive of the untracked files and `HEAD` `0d0b1e1`, in the session scratchpad (`t26m-checkpoint-pre-premium/`). Nothing was staged or committed.

**Style.** The §17 brief said "Keep Geoapify Positron", which conflicted with the earlier §16 instruction. §16 was kept unchanged, and the owner has since confirmed OSM Bright Smooth, superseding the Positron instruction (§18).

### 17.1 What changed

| Area | Behaviour |
| --- | --- |
| List mode | The V6 cards, toolbar (Filters, Sort, Refresh), chips, count and pagination are unchanged. A compact floating indigo **Map** button (48 dp, label "Show map") sits above the bottom safe area. The list stays mounted while the map is open, so its scroll position and loaded pages are kept. |
| Map mode | The map fills everything below the compact header (toolbar plus one horizontally scrolling chip row). The fixed-height card, coverage block and margins are gone. Search this area stays at the top centre; the zoom controls are 40 dp with a 4 dp hit slop (48 dp targets). |
| Results sheet | `ResultsSheet`, on React Native's own `Animated` (native driver) and `PanResponder`. The installed Reanimated and Gesture Handler are not wired into the app (no root view or Jest setup), so they weren't used. Three states: **collapsed** (actual total plus "· N on map" when not every stay has a marker), **partly expanded** (cards, map visible above), **expanded** (scrollable results). Dragging works on the handle and header only, so it never competes with list scrolling; Expand and Collapse buttons are the non-gesture route. Collapsed content is hidden from screen readers and fades in as the sheet rises. Reduced motion skips the spring. |
| Sheet list | Reuses `PublicPropertyCard` and the shared pagination (end-reached, Load more stays, retry footer, end-of-results line), plus the coverage sentence. Each mapped card has **Show on map**; a stay without a public location reads "No public map location · listed only" and never gets a marker. |
| Synchronisation | A marker selects the stay, collapses the sheet, shows the preview and highlights its card (violet outline, "Selected on map"). The card is aligned at the top of the list when the sheet next opens. **Show on map** selects the marker, or the cluster containing it, and centres the map with a programmatic move, which never offers or runs an area search. While the sheet is open, the preview and choosers stay closed so they never cover the map; the selection remains. |
| Viewport search | Still explicit. Search this area now uses only the part of the map visible above the sheet: rotation and pitch are off, so the southern edge is `unproject` of the sheet's top edge. If that fails, the full map bounds are used. Fitting pads for the sheet. `applied_bbox` confirmation, stale-response protection, area chip, Remove map area and Clear all are unchanged. |
| Attribution | The native attribution button and the visible credit line remain. The credit sits above the sheet whenever the map is visible. |
| Failure | Missing key or map failure: the notice (with Retry map where applicable) and Show list sit at the top of the map area, and the results sheet still works. |

### 17.2 Defects found on devices and corrected

1. **Android unused space (the reported defect).** A `FlatList` with a `RefreshControl` is wrapped on Android in a native swipe-refresh layout that ignores the list's own `display: 'none'`. The hidden list therefore kept half the screen in map mode. The list is now hidden through a wrapping `View`, and the map area measured 514–2992 px instead of ending at 1753 px.
2. **Floating Map button rendered without its background (iOS).** It was fixed by using a static style array instead of the function form.
3. **Collapsed sheet text peeking into the Android gesture area.** The sheet body now fades with the sheet position.
4. **Selected card misaligned after selecting a far marker.** The first scroll can only estimate unmeasured rows, so it now retries (bounded to three times) and aligns again when the sheet opens.
5. **Preview covering the selected marker with the sheet partly expanded.** Overlays now close while the sheet is open.
6. **Sheet title truncated at 320 dp.** The title wraps to two lines.

**Harness notes, not product defects:**
- The XCUITest derived data was inside `apps/mobile`, so Metro's watcher pushed Fast Refresh mid-run and reset state. It was moved to the scratchpad.
- One Android area request before defect 1 was corrected matched the earlier 413 dp map height (native view kept across Fast Refresh). With temporary logging, since removed, the visible-area bounds then matched exactly: event bounds for 826 dp, sheet cover 100 dp, and a request `bbox` equal to the logged values.

### 17.3 Verification (deterministic fixtures, no provider)

**Setup.**
- The fixture API was the T-26M loopback HTTPS fixture (19 synthetic listings: two coincident, one without a public location, one with rent on request).
- Metro ran on 8082 with an empty native map key and the development fixture style.
- iPhone 18 Pro simulator (iOS 27.2) with the git-ignored XCUITest harness, extended with `testP*` cases.
- Pixel 8 Pro emulator (Android 17), driven by `uiautomator` and `adb`.
- The existing development builds were used; no native rebuild was needed.

| Behaviour | iOS simulator | Android emulator |
| --- | --- | --- |
| Floating Map button, 48 dp, above the safe area; toolbar intact | Verified (audit 0 issues) | Verified |
| Full-screen map below the compact header, no unused space | Verified (map 402×693 pt) | Verified after defect 1 |
| Collapsed / partly expanded / expanded via buttons; Expand/Collapse disabled at the ends | Verified | Verified |
| Drag on the handle up and down | Verified (to half and back) | Verified |
| Actual count; "· N on map"; coverage sentence | Verified (19 · 12 → 18 after page 2) | Verified |
| Sheet pagination by scrolling; end-of-results line; unmapped stay listed only | Verified (page 2 requested once) | Verified |
| Marker → violet pill, preview, collapsed sheet, highlighted card at top | Verified | Verified |
| Show on map → marker or cluster selected, centred, no area search | Verified (cluster of 3 highlighted) | Verified |
| Pan → Search this area → canonical `bbox` page 1, chip, removal | Verified | Verified (bounds exclude the sheet) |
| Return to list keeps position and loaded pages | Verified (identical screenshots) | Verified (pixel-identical list region) |
| Missing key → notice, no Retry, Show list; results sheet available | Verified (audit 0 issues) | Verified |
| Credit line above the sheet; attribution button | Verified | Verified |
| Narrow screen (320 dp, density override, then reset) | Not run | Verified; title wraps |
| Requests | — | 102 logged, all `/api/v1/*`; no provider host |

**Accessibility audits:**
- iOS map-mode audits report the MapLibre annotation elements without descriptions, already recorded in §12, plus the MapLibre attribution ("i") button.
- List mode, list-premium and no-key audits report 0 issues.
- Android still exposes no individual marker to accessibility services (§8). The results sheet's cards and the "Stays on this map" chooser are the accessible routes.

**Checks.**

| Check | Result |
| --- | --- |
| `native-map`, `search-results`, `guest-navigation-and-hero`, `pin-placement` | 4 suites, 96 tests passed |
| Mobile `tsc --noEmit`; ESLint `--max-warnings 0` on changed files; Prettier; `git diff --check` | Clean |

There are 8 new Jest tests for map mode: the sheet states and button alternatives; cards with list-only stays; marker→card and card→marker sync; sheet pagination with honest coverage; visible-area search; and credit placement. The existing tests were updated for the compact button labels.

**Not run in §17:** the full Mobile suite and `export:check`. Both were run in §18. Physical devices, VoiceOver/TalkBack speech and real provider tiles (OPS-06, hosted gate) remain unverified.

### 17.4 Files

`apps/mobile/app/search.tsx`, `apps/mobile/src/components/map/property-map-view.tsx`, new `apps/mobile/src/components/map/results-sheet.tsx`, `apps/mobile/src/__tests__/native-map.test.tsx`, `apps/mobile/__mocks__/@maplibre/maplibre-react-native.tsx` (call-time `unproject`).

### 17.5 Owner gates

- **Owner visual approval** of the map and list experience on both platforms (screenshots, §18.4).
- The style decision is resolved (§18).
- All earlier T-26M release gates (§13) are unchanged.

## 18. Final candidate consolidation

### 18.1 Owner decision

Geoapify **OSM Bright Smooth** (`osm-bright-smooth`) is the authoritative public discovery style on Web, Android and iOS. It supersedes the Positron instruction in the §17 brief. The owner pin-placement (wizard) style stays `osm-bright`. No further design enhancement was made in this step, and no source file changed.

### 18.2 What the candidate contains

- the T-26M native map implementation (§4);
- shared map helpers (`apps/discovery-map.ts`);
- the cross-platform OSM Bright Smooth style change (§16);
- the full-screen native map layout, floating Map button, three-state draggable results sheet and marker/card synchronisation (§17);
- the reusable Owner pin-placement adapter (§4).

### 18.3 Final checks

See §9.
- The complete Mobile suite was run once: 31 suites, 349 tests.
- `export:check`, `config:check`, `env:check` and `test:env` were run on the final candidate.
- Web 430/430 is reused because no Web or shared file changed after that run. This was confirmed by modification times: the last Web edits, `map-config.ts` and `map-core.test.ts`, precede the run, and `apps/discovery-map.ts` is older.
- Final typecheck, lint, formatting and `git diff --check` pass.
- The payload was scanned for credential patterns (API keys, private keys, connection strings), with no matches.

**Fingerprint method.** These are computed after this report is finalized and delivered in the handoff.
- A payload fingerprint is the SHA-256 of the sorted lines `<sha256 of file>  <path>` for the 28 paths other than this report.
- The report fingerprint is the SHA-256 of this file.
- The full fingerprint is the same construction over all 29 paths.

### 18.4 Visual evidence

The screenshots are in the session scratchpad, outside the repository. All come from the iPhone 18 Pro simulator (iOS 27.2) and the Pixel 8 Pro emulator (Android 17), with the local fixture style.

- iOS contact sheet: `final-ios.png` (list with Map button, collapsed map, marker preview, partly expanded with highlighted card, expanded).
- Android contact sheet: `final-android.png` (the same five states).
- Narrow 320 dp Android and the no-key state: `and-narrow.png`; the wrapped title: `and-17-narrow-map.png`.

### 18.5 Open items (unchanged)

- Native key restriction, quota and monitoring (OPS-06).
- Hosted Web and native provider checks for OSM Bright Smooth, including live attribution.
- Owner visual approval of the final layout and of live OSM Bright Smooth rendering.
- Physical-device and spoken accessibility.
- The Owner pin adapter on a device (T-21M).
- All T-26 hosted gates (OPS-05, worker asset, browser key, LCP, and the others in the Readiness Checklist).
- AUTH-02.
- Mandatory CI, independent review, publication, merge and post-merge CI. None of these is authorized or done.

## 19. Targeted acceptance corrections

Independent review of the §18 candidate found two correctness defects. The review checkpoint was verified before any edit: `HEAD` `0d0b1e1`, 29 paths, payload `971924cb…d88f`, report `3dd939e4…84f8`, full `8513ff07…5c`. It was preserved outside the repository. No other behaviour was changed.

### 19.1 C1: stale viewport after the sheet moved

**Defect.** Search this area submitted the bounds computed at the last camera event. If the sheet then moved without a camera move, the request used the old sheet's southern edge. For example, a pan with the sheet collapsed followed by partly expanding it sent 27.32 while the visible edge was 27.34.

**Correction** (`property-map-view.tsx`):
- **Inputs:** the map keeps the latest camera bounds from every region event, user or programmatic.
- **Usable viewport:** computed from the current camera bounds, the current sheet height and the measured map height, with the southern edge from `unproject` of the sheet's top edge.
  - If any of those inputs changes while `unproject` is pending, the computation restarts (at most three attempts).
  - If the map hasn't been measured above the sheet, there is no usable viewport and nothing is searched.
- **Search this area** computes the usable viewport at press time; it never submits a stored draft.
- **Offered area:** a sheet change recomputes it, and only the latest recomputation may update it. This never searches.
- **Unchanged:** `normalizeViewportBounds` validation and outward rounding, the span hint, `applied_bbox` confirmation, the page-1 reset, stale-response protection, and explicit user-triggered search. A gesture or a sheet move alone still never issues a request.

### 19.2 C2: a cleared Owner pin could be restored

**Defect.** When the controlled value became `null`, the adapter showed "No pin placed yet" but kept the old latitude and longitude in its text fields. Use these coordinates then restored the cleared pin.

**Correction** (`pin-placement-map.tsx`): a change of the controlled value now sets both fields from the new value and empties them when it is `null`. Errors are reset. Typed entry, tap, drag, nudge, map-centre placement and manual fallback are unchanged.

### 19.3 Tests and fail-before/pass-after

**New tests**

`native-map.test.tsx` (4):
- pan, then expand, then search;
- pan, then collapse, then search;
- search pressed while the recomputation started by a sheet change is still pending (`unproject` held unresolved);
- a sheet move alone never searches, and an ordinary pan still searches correctly.

`pin-placement.test.tsx` (3):
- an existing coordinate set to `null`: both fields empty, and Use these coordinates cannot restore the pin;
- an existing coordinate changed to another: both fields update;
- after clearing, newly typed valid coordinates place a pin.

**Test helper change.** `showMap` now reports the map view's measured height, as a device always does before any gesture. Two existing tests relied on an unmeasured map; they fail without the helper change because an unmeasured map now offers no area.

| Run | Result |
| --- | --- |
| New tests against the pre-correction sources (both source files restored from the checkpoint) | 4 failed, 42 passed. Failing: the three C1 reproductions (south 27.341 instead of 27.365, 27.365 instead of 27.341, and an immediate stale request) and the C2 null-clear test (latitude field still `27.33`) |
| Same tests against the corrected sources | 46 passed |
| Affected suites: `native-map`, `search-results`, `guest-navigation-and-hero`, `pin-placement` | 4 suites, **103 passed**, no `act()` warnings |
| Mobile typecheck; lint (`--max-warnings 0`); Prettier on the changed files; `git diff --check` | Clean |

`native-map.test.tsx` now has 35 tests and `pin-placement.test.tsx` 11. The complete Mobile suite, Web, API and environment-checker suites were not rerun, as instructed. By arithmetic the Mobile total is 356 (349 + 7), but that total was not executed as one run.

### 19.4 Simulator check (iOS, bounded)

- **Setup:** iPhone 18 Pro simulator with the existing development build, so no rebuild. The fixture API ran on 8443 and Metro on 8082 with an empty map key and the fixture style. The existing XCUITest steps were used.
- **Run A:** after a fresh reload, pan with the sheet collapsed, then search. Request `bbox` = 88.58156, 27.29757, 88.61309, 27.3382.
- **Run B:** after a fresh reload, the identical pan, then partly expand, then search. Moving the sheet issued no request. Request `bbox` = 88.58156, **27.31409**, 88.61309, 27.3382.
- **Prediction from geometry:** map 693 pt, collapsed sheet 110 pt, partly expanded 347 pt. Run A's span scaled to the 346 pt visible area gives a south of 27.31409, which matches. Before the correction, run B would have sent run A's 27.29757.
- The `SearchArea` harness step reports a failure only at its pre-§17 evidence line: the coverage text is in the collapsed sheet. Its area-commit assertion passed.
- **Requests:** 16, all `/api/v1/*`; no provider host. Metro and the fixture API were stopped. Port 8081 was not touched.
- **Not run:** Android emulator, physical devices, and the pin adapter on any device (no route until T-21M).

### 19.5 Files and remaining limitations

- **Changed in this step:**
  - `apps/mobile/src/components/map/property-map-view.tsx`;
  - `apps/mobile/src/components/map/pin-placement-map.tsx`;
  - `apps/mobile/src/__tests__/native-map.test.tsx`;
  - `apps/mobile/src/__tests__/pin-placement.test.tsx`;
  - this report.

  All were already in the candidate, so the manifest is still 29 paths (§14).
- **Not changed:** backend, Web, shared helpers, map library or provider, style, environment checker, attribution, design and native configuration.
- **Limitation:** before the map view is measured, Search this area does nothing; on a device the measurement precedes any gesture.
- **Still open:** every release gate in §13 and §18.5.


## 20. Final Android verification and closure preparation

### 20.1 Independent technical acceptance and checkpoint

- **Acceptance:** independent technical acceptance of the §19 candidate was approved by the owner's reviewer, and all implementation files were then frozen. No source, test, configuration or dependency file changed in this step. Only this report changed.
- **Checkpoint verified before any action:**
  - `HEAD` = `origin/main` = `0d0b1e1a490b1db14be3fd37ecde1d3991246eeb`;
  - 29 paths (28 payload files and this report);
  - payload `5b9c5e872abd1a264e8dd46d6975873955c45962c34cc79698db1d19f87bb500`, report `fc21729c…6ba7` and full `8890b88b…5128` all matched.
- **Manifest file:** the handoff manifest file had been removed with its session scratchpad. The manifest was recomputed with the §18.3 method, with lines ordered by path.
- **Payload after verification:** recomputed after the Android run, unchanged (`5b9c5e87…b500`).

### 20.2 Setup (deterministic, no provider)

- **Reused:**
  - the existing Android development build (`app.dormiostay.mobile.development`, already installed; no native rebuild);
  - the Pixel_8_Pro AVD (Android 17, API 37; 1344×2992, density 480);
  - the git-ignored T-25M local CA and certificate;
  - `adb reverse` for 8082 and 8443.
- **Replacement fixture.** The original T-26M fixture API and the inspector driver were held only in an earlier session scratchpad, which had been cleared. With owner approval, I wrote a minimal replacement in the session scratchpad, outside the repository:
  - It serves 19 synthetic Gangtok listings: two coincident, one without a public location, one with rent on request.
  - It filters by `bbox`, pages 12 at a time and echoes `applied_bbox` verbatim.
  - It logs every request to a JSONL file.
  - It is not the identical fixture used in §7 and §17.
- **Metro:** started on 8082 with `EXPO_PUBLIC_API_BASE_URL=https://localhost:8443/api/v1` and an empty `EXPO_PUBLIC_GEOAPIFY_MAP_KEY`. The debug network-security configuration trusts the local CA for `localhost` only.
- **Fixture map route:** reached with `router.push('/search?map_fixture=1')` through Metro's development-only inspector, as in §7.
- **Driving the app:** `adb input` and `uiautomator`. Sheet states were changed with the Expand results and Collapse results buttons.
- **Pan gesture:** identical in every run: a 1.5 s swipe from (900, 1200) to (650, 1000) px.
- **Geometry (px):**

  | Element | Without the area chip | With the area chip |
  | --- | --- | --- |
  | Map | 2478 tall (y 514–2992) | 2286 tall (y 706–2992) |
  | Collapsed sheet | 300 | 300 |
  | Partly expanded sheet | 1239 | 1143 |
  | Fully expanded sheet | covers the whole map | covers the whole map |

  The latitude scale was 1.7755×10⁻⁵ °/px, consistent with the longitude span × cos(latitude).

### 20.3 Results (Android emulator; request evidence from the fixture log)

Each of R1–R5 started from a fresh app start: force-stop, relaunch, route, then Show map.

| Run | Sequence | Requests during the sheet moves | Submitted `bbox` (W, S, E, N) | Check | Result |
| --- | --- | --- | --- | --- | --- |
| R1 | Collapsed: pan, then search (baseline) | — | 88.60098, 27.30955, 88.62785, 27.34822 | Span 0.03867 = 2178 px visible | 15 stays (fixture total 15) |
| R2 | **Pan collapsed, then partly expand, then search** | 0 | 88.60098, **27.32622**, 88.62785, 27.34822 | Predicted south from R1: 27.34822 − 0.03867 × 1239/2178 = **27.32622** (exact). W, E and N unchanged | 10 stays (total 10) |
| R3 | Partly expanded: pan, then search (baseline) | — | 88.60098, 27.32622, 88.62784, 27.34822 | Span 0.02200 = 1239 px visible | 10 stays |
| R4 | **Pan partly expanded, then collapse, then search** | 0 | 88.60104, **27.30951**, 88.6279, 27.34818 | Span 0.03867 = collapsed geometry. A stale value would have been 0.02200 (27.32618) | 15 stays |
| R5 | Pan collapsed, then fully expand, then collapse twice, then search | 0 | 88.60108, 27.30948, 88.62795, 27.34815 | Span 0.03867 = collapsed geometry | 15 stays |
| R5, continued | 13 sheet moves with no pan (3 × expand/expand/collapse/collapse, then expand) | **0** | — | Search this area was offered again. Nothing was sent until it was pressed | — |
| R6 (same camera as R5) | Partly expanded, then search | — | 88.60108, **27.32615**, 88.62795, 27.34815 | South matches `unproject` on the resized map (§20.4) | 10 stays |
| R7 | Fresh start: pan, then search; then partly expand, then search; then collapse, then search | 0 | 1) 88.60098, 27.30955, 88.62784, 27.34822<br>2) …, 27.32622, …, 27.34822<br>3) …, 27.31125, …, 27.34822 | 1) correct. 2) and 3): south is live, north is stale (§20.4) | 15 / 10 / 15 stays |

Swipe end positions vary by up to about 6×10⁻⁵° between fresh runs. The cross-run checks therefore use spans, and R6 and R7 compare searches on the same camera.

**Applied area and results**

- **Requests:** 16 `/properties` requests: 10 area searches and 6 unfiltered page-1 loads. The only other requests were 404 lookups of `/locations`, `/amenities` and `/institutions`, which the fixture does not serve. Every request was an `/api/v1/*` call to the local fixture. The fixture style loads no tiles, and no provider key was configured.
- **Area confirmation:** every area response echoed the requested wire `bbox` as `applied_bbox`, and the app accepted it. No area-not-confirmed state appeared.
- **Results:** each response's `total` and returned IDs were checked independently against the fixture coordinates for all 10 boxes, and all matched. The UI count matched each time (15 or 10 stays; "Map shows 10 of 10 loaded stays").

**Requested checks**

| Check | Result |
| --- | --- |
| Pan collapsed → partly expand → Search this area | **Pass** (R2 exact; R7 search 2 south also correct) |
| Pan expanded → collapse → Search this area | **Pass** (R4). Panning is only possible at partly expanded: fully expanded covers the map, so there is no usable viewport (§19.5). The full → collapse path also passes (R5) |
| Submitted `bbox` matches the current usable viewport | **Pass** for every search made after a pan. **Deviation F-A1** on the north edge when the map resized after the previous search and there was no pan before the next one (§20.4) |
| A sheet move alone sends no request | **Pass** (0 requests across every sheet move in R2–R7, including 13 consecutive moves) |
| `applied_bbox` confirmation and results correct | **Pass** (all 10 area responses) |

### 20.4 Finding F-A1: stale north edge after the map resizes without a camera event (corrected in §20.7)

**Observation**
- The first area search adds the "Map area" chip row, and the map shrinks by 192 px (2478 → 2286).
- No camera move follows. A later Search this area, offered because the sheet move changed the usable area, submits:
  - a correct, live south edge;
  - the north, west and east from the camera bounds recorded before the resize.

**Evidence (R6, same camera)**
- The two searches sent south 27.32615 (partly expanded, 1143 px) and 27.31118 (collapsed, 300 px).
- Both imply the same actual map top: 27.32615 + 1143 × 1.7755×10⁻⁵ = 27.31118 + 1986 × 1.7755×10⁻⁵ = **27.34644**. That equals the old north minus 96 px, which is a centre-preserving resize.
- The submitted north was **27.34815**.
- R7 reproduced this from a fresh start: north sent 27.34822, actual about 27.34652.

**Cause** (`property-map-view.tsx`)
- `cameraBounds` changes only in `onRegionDidChange`.
- `onLayout` updates `mapHeight` but not the camera bounds.
- On Android, the resize raised no region event.

**Impact**
- The submitted area extends about 32 dp (0.0017°, about 190 m at this zoom) north of the visible top edge, so a stay just above the visible top could be returned. The amount equals half the height change.
- It occurs only on a re-search without a pan after a layout height change, such as the area chip appearing.
- Any pan or zoom refreshes the bounds, after which the submitted area is correct.
- `applied_bbox` confirmation still holds: the server applies exactly what was sent. This is a viewport-precision issue, not a data-isolation one.
- iOS was not tested on this path. The §19.4 iOS runs were first searches after a fresh reload.

**Resolution:** the owner authorized a targeted correction instead of accepting a limitation. All four edges are now read from the live map at press time (§20.7).

### 20.5 Limitations

- **Fixture:** a replacement fixture was used, with the same listing shape and contract behaviour (§20.2), not the identical §7 and §17 fixture.
- **Device coverage:** emulator only, not a physical device. The iOS simulator was not rerun.
- **Tests not rerun:** no Jest or full-suite run in this step. The 356 Mobile total (§19.3) is arithmetic only and has **not** been executed as one run. Final CI will establish the actual totals.
- **Processes:** I started and stopped only my own processes: the fixture API, Metro on 8082, the Android emulator, and the adb server it needed. Port 8081 was not touched.
- **No side effects:** no database writes, provider calls, hosted changes, staging, commits, pushes or merges.
- **Preserved:** branches, both worktrees, Docker resources and `Icon\r`.

### 20.6 Open items and fingerprints

- **F-A1:** corrected (§20.7). It awaits focused independent acceptance.
- **Owner visual approval:** pending.
- **Release gates:** every gate in §13 and §18.5 stays open:
  - live provider, OPS-05 and OPS-06;
  - the hosted worker MIME check;
  - Owner pin adapter device verification;
  - physical-device accessibility;
  - AUTH-02;
  - mandatory CI, publication, merge and post-merge CI.
- **Fingerprints:** superseded by §20.7.6.

### 20.7 F-A1 correction (owner-authorized)

#### 20.7.1 Checkpoint and scope

- **Verified before any edit:**
  - `HEAD` = `origin/main` = `0d0b1e1a490b1db14be3fd37ecde1d3991246eeb`;
  - 29 paths, nothing staged;
  - payload `5b9c5e87…b500`, report `090e36bc…f00e` and full `f59ac081…f945` all matched.
- **Checkpoint copies:** the two files to be edited and this report were copied outside the repository before editing.
- **Changed:**
  - `apps/mobile/src/components/map/property-map-view.tsx` (the viewport implementation only);
  - `apps/mobile/src/__tests__/native-map.test.tsx`;
  - this report.

  All three were already in the candidate, so the manifest is still 29 paths (§14).
- **Not changed:**
  - C2 and the pin adapter;
  - the Web and shared helpers;
  - attribution, environment configuration, backend and dependencies;
  - design;
  - the Jest MapLibre stand-in (`__mocks__/…`, §20.7.5).

#### 20.7.2 Correction (`property-map-view.tsx`)

**Live geometry**
- The usable viewport is read from the live native map through MapLibre 11.5.2's supported `MapRef.unproject(point)`, which is already used for the southern edge (§19.1). It needs two conversions, made together:
  - **north-west:** `unproject([0, 0])`;
  - **south-east:** `unproject([width, height − sheet])`.
- Rotation and pitch are off, so these two corners bound the area. This replaces the old calculation; it is not a second, parallel one.

**Removed cached state**
- The cached camera-event bounds are gone.
- `onRegionDidChange` now only counts camera moves. The count is used to detect a move while a conversion is pending.

**Map size**
- The map view's measured width and height are kept together and replaced on every layout change, so a resize under a pending conversion is detected.

**Preserved**
- **Bounded recalculation:** if the camera, the sheet height or the map size changes while `unproject` is pending, the calculation starts again, with at most three attempts.
- **Unchanged:** `normalizeViewportBounds` validation and outward rounding, the span hint, `applied_bbox` confirmation (every page), the page-1 reset, stale-response protection and request sequencing.
- **Explicit search:** Search this area reads the viewport when pressed. A sheet move recomputes the offered area and never searches.

**Fail closed**
- Nothing is searched, and no stale bounds are used, in any of these cases:
  - the map cannot convert points;
  - a conversion throws;
  - the map has not been measured above the sheet;
  - the inputs never hold still for three attempts.
- Previously, a conversion failure fell back to the full camera bounds.

**Resize alone**
- A resize, such as the Map area chip row appearing or going, updates only the measured size. It neither searches nor re-offers the committed area.
- A first version refreshed the offer on every layout change. On device that re-showed Search this area immediately after every first area search, because the chip shrinks the map. That was a visible behaviour change, so it was removed.
- The next press after a sheet move or pan reads the resized map.

#### 20.7.3 Tests

**New tests** (`native-map.test.tsx`; 5 new, 40 in total, no duplicate names)

The test file gives the existing stand-in a live projection: points convert through the latest camera and the current map size, and a resize keeps the centre and raises no camera event, as MapLibre does on device. All edge assertions check the four edges: each submitted edge must lie on or outside the live edge and within one 0.00001° wire step of it.

- After the area chip resizes the map, a sheet move then a search uses all four live edges.
- A resize alone never searches and does not re-offer the committed area; the next search after a sheet move uses the resized map.
- After Remove map area and the map growing back with no camera event, an explicit search uses the live viewport.
- A resize while the conversion is pending restarts it with the new size.
- If the live map cannot convert coordinates, Search this area submits nothing.

**Updated tests**
- The C1 expand, collapse, pending-sheet-change and sheet-alone/pan tests now assert all four edges rather than only the south edge.
- "Searches only the part of the map visible above the sheet" now expects the two corner conversions.
- The canonical-bbox test sets a camera whose visible part above the sheet is the canonical area.

**Results**

| Run | Result |
| --- | --- |
| Final `native-map` tests against the checkpoint source (restored afterwards and compared byte for byte) | **6 failed, 34 passed.** Three show the north edge stale: submitted 27.4 vs live 27.39543 (twice), and 27.39 vs live 27.39443, which is *inside* the viewport after the chip was removed. The resize-alone test failed on the same stale north. The fail-closed test failed because the stale full bounds were submitted. The corner-conversion test failed on the old single conversion. West, east and south passed throughout, and the C1 regressions passed |
| Same tests against the corrected source | **40 passed** |
| Affected suites: `native-map`, `search-results`, `guest-navigation-and-hero`, `pin-placement` | 4 suites, **108 passed** (103 + 5), no `act()` warnings |
| Mobile typecheck; lint (`--max-warnings 0`); Prettier on the changed files; `git diff --check` | Clean |

- **Not rerun:** the full Mobile suite, Web, API and environment-checker suites, as instructed.
- **Mobile total:** by arithmetic 361 (356 + 5), but that total has **not** been executed as one run. Final CI will establish it.

#### 20.7.4 Device verification (deterministic fixtures, no provider, no rebuild)

**Android setup**
- The §20.2 replacement fixture, unchanged, on 8443. It logged to a new file, so the §20.3 log is preserved (checksum verified).
- My Metro on 8082, restarted so that it served the final bundle. That bundle was checked for the new code and for the absence of cached camera bounds.
- The same development build on the Pixel_8_Pro emulator.

**Android results**

Prediction scale: k = 1.77548×10⁻⁵ °/px, from the first search. The chip shrinks the map by 192 px, keeping its centre.

| Run | Sequence | Submitted `bbox` (W, S, E, N) | Check |
| --- | --- | --- | --- |
| G1 | Pan, then search; the chip appears and the map resizes | 88.60104, 27.30951, 88.6279, 27.34818 | Matches §20.3. **Search this area not re-offered after the resize; 0 requests** |
| G1 | Partly expand (1143 px), then search, no pan | …, 27.32618, …, **27.34648** | N = 27.34818 − 96k = 27.34648 (**live**; the frozen code sent the stale 27.34822 in §20.3 R7). S = N − 1143k ✓ |
| G1 | Collapse, then search, no pan | …, 27.31121, …, 27.34648 | S = 27.30951 + 96k ✓. W and E unchanged (width unchanged) |
| G2 | Pan, then search; pan on the resized map, then search; Remove map area; search | B: 88.59725, 27.31374, 88.62411, 27.349; C: 88.59632, 27.31286, 88.62318, 27.35153 | B: span 0.03526 = 1986 px × k. C: the app refits the camera after removal, which is a camera event; full width, and 2178 px × the longitude-derived scale |
| G3 | Pan collapsed, then partly expand, then search (C1) | 88.60087, 27.3263, 88.62773, 27.3483 | Span 0.022 = 1239 px × k ✓ |
| G4 | Partly expand, pan, collapse, then search (C1) | 88.60098, 27.30955, 88.62785, 27.34822 | Span 0.03867 = 2178 px × k ✓ |

- **Sheet and layout changes:** 0 requests from every sheet move, resize, chip appearance and chip removal. Removal reloads the unfiltered results, as before.
- **Results:** all 8 area responses matched the independent check of totals and IDs. `applied_bbox` was accepted each time, and the UI counts matched.
- **Run history:**
  - An earlier pass (F1, F2) ran the first correction, which refreshed the offer on resize (§20.7.2). It produced the same G1 bounding boxes.
  - F2 also started before the initial camera fit had settled. That was a harness timing issue, fixed with a settle step.
  - Four runs right after the Metro restart never reached the search screen, because the driver used a stale module id. They sent no requests and are void.

**iOS setup (bounded)**
- iPhone 18 Pro simulator, booted for this check and shut down afterwards, with the existing development build.
- The existing prebuilt XCUITest steps, run with `test-without-building`.
- The same fixture and Metro, and no rebuild.

**iOS results**

Geometry: map 693 pt, collapsed sheet 110 pt. k = 6.1269×10⁻⁵ °/pt, from the first search.

| Sequence | Submitted `bbox` | Check |
| --- | --- | --- |
| Pan, then search | 88.58316, 27.30334, 88.61089, 27.33906 | k agrees with the longitude span × cos(latitude) |
| The chip shrinks the map 64 pt; partly expand (315 pt), then search, no pan | …, 27.31786, …, **27.3371** | N = N₁ − 32k (**live**); S = N − 314k ✓ |
| Fully expand, then collapse twice, then search, no pan | …, 27.3053, …, 27.3371 | S = N − 519k ✓. S₃ − S₁ = N₁ − N₂ = 0.00196 (centre-preserving) ✓ |
| Remove map area, then search | 88.59357, 27.31136, 88.62593, 27.35304 | Visible height 583 pt × the longitude-derived scale ✓ |

- **No requests** from the pan or from any sheet move. All 4 area responses matched the independent check.
- **Harness note:** three `SearchArea` steps exit at their pre-§17 evidence line ("Map shows" is hidden in the collapsed sheet), as recorded in §19.4. Their area-commit assertion passed. As a result, the harness's "not re-offered" assertion ran on iOS only after the partly expanded search, where it passed.
- **Not tested:** whether the frozen code was affected on iOS. That needs the old bundle and was not run.

**Last change and evidence location**
- **After the device runs:** one change was made after the device runs. The stability check now compares the raw sheet height instead of its non-negative clamp, so a (never observed) negative value cannot cause endless restarts. It is behaviour-identical for every real sheet height. Jest, typecheck, lint and formatting were rerun on it (108 passed). The device runs used the bundle from just before it.
- **Evidence:** fixture, drivers, request logs, XCUITest logs, screenshots, Jest outputs and the checkpoint copies are preserved until ticket closure in the git-ignored `apps/mobile/.expo/t26m-runtime/fa1-evidence/`, outside the payload.

#### 20.7.5 Limitations and housekeeping

- **Coverage:** emulator and simulator only, not physical devices, with the replacement fixture (§20.2).
- **Removal with no camera event:** "chip removal with no camera event" is reachable only in Jest. On device, the app refits the camera after removal.
- **Stale mock comment:** in the Jest MapLibre stand-in, the comment on `unproject` said an absent conversion falls back to the event bounds. Reworded in §21.3.
- **Processes:** I started and stopped only my own processes: the fixture, Metro on 8082, the Android emulator and its adb server, and the simulator I booted. Port 8081 was not touched.
- **No side effects:** no database writes, provider calls, hosted changes, native rebuilds, staging, commits, pushes or merges.
- **Preserved:** branches, both worktrees, Docker resources and `Icon\r`.
- **Release gates:** every gate in §13, §18.5 and §20.6 stays open:
  - live provider, OPS-05 and OPS-06;
  - the hosted worker MIME check;
  - Owner pin adapter device verification;
  - physical-device accessibility;
  - AUTH-02;
  - owner visual approval;
  - mandatory CI, publication, merge and post-merge CI.

#### 20.7.6 Fingerprints

- **Method:** §18.3, with lines ordered by path.
- **Payload (28 paths, including the corrected source and tests):** delivered in the handoff together with the report and full fingerprints, so the report does not fingerprint itself.
- **Superseded:** the previous payload, `5b9c5e87…b500`, is superseded by this correction.

## 21. Final independent technical acceptance

### 21.1 Decision and checkpoint

- **Decision:** final independent technical acceptance is **approved**. Production implementation files are frozen.
- **Accepted checkpoint** (verified before recording; preserved as `fa1-evidence/final-manifest.txt`):
  - branch `feat/t26m-native-interactive-map`; `HEAD` = `origin/main` = `0d0b1e1a490b1db14be3fd37ecde1d3991246eeb`; 29 paths, nothing staged;
  - payload `51105803253e285426b5f6e8c68722f80d3091d6d21df7a161d89373b5a6441b`;
  - report `0e5571c4f452c7ce017e412ab566ebc468a43a47dc9238114f0e857707af83cf`;
  - full `51ad54d5d384471a2d200edd8d6d3ddac0523221aaa08da50528af517cd3042d`.

  All three were recomputed from the preserved manifest and matched. Every production file in the current tree still matches its accepted hash.

### 21.2 Closure of C1, C2 and F-A1

| Finding | Correction | Status |
| --- | --- | --- |
| C1: stale viewport after the sheet moved | §19.1 | **Closed**: accepted in final independent review |
| C2: a cleared Owner pin could be restored | §19.2 | **Closed**: accepted in final independent review |
| F-A1: stale north edge after a resize without a camera event | §20.7 | **Closed**: accepted in final independent review |

### 21.3 Independent review results and the test-isolation correction

**Independent results:** the independent reviewer reported **13/13** checks passing. Initially, one finding was raised: the canonical-bbox test (`never searches on a gesture; Search this area sends the canonical bbox at page 1`) passed in file order but depended on another test having first initialised the persistent map-mock record. The itemised list of the 13 checks is in the reviewer's handoff. It is not held in this repository or the preserved evidence, so it is not reproduced here.

**Cause:** `lib()` returns a throwaway placeholder until the mocked map library first loads. In a fresh run, `installLiveMap()` in `beforeEach` therefore wrote the live projection to the placeholder. When the screen then loaded the library, the mock created its record with `unproject` absent. With no conversion, the screen offers no area and fails closed, so Search this area never appeared.

**Reproduced on the accepted checkpoint:** `jest native-map.test.tsx -t 'canonical bbox'` gave **1 failed, 39 skipped**, at `findByText('Search this area')`.

**Correction** (test code only):
- `native-map.test.tsx`: `showMap()` installs the live projection on the real record once the map has mounted, if it is not already present. Every `unproject` override in the file is made after `showMap()`, so none is replaced. The `lib()` comment now states that writes made before the first load do not persist.
- `__mocks__/@maplibre/maplibre-react-native.tsx`: the obsolete `unproject` comment (§20.7.5) now says that an absent conversion rejects and offers no area, never falling back to camera-event bounds.
- **Unchanged:** no assertion, test or coverage was added, removed or weakened, and no production source changed. Reversing the three edits in a scratch copy reproduces both accepted file hashes exactly (`0b931642…`, `1a680928…`).

**Results** (saved to `fa1-evidence/jest/acceptance-isolation.txt`):

| Run | Result |
| --- | --- |
| Canonical-bbox test alone | **1 passed**, 39 skipped |
| Complete `native-map.test.tsx` | **40 passed** |
| `native-map.test.tsx` in randomised order, seeds 1, 2 and 3 | **40 passed** each |
| `pin-placement.test.tsx` (shares the mock) | **11 passed** |
| Mobile typecheck; ESLint and Prettier on both changed files | Clean |

**Not rerun:** full Mobile, Web, API and environment suites, as instructed. Final CI will establish the totals.

### 21.4 Android and iOS verification limitations

- All native evidence comes from the Pixel 8 Pro emulator (Android 17) and the iPhone 18 Pro simulator (iOS 27.2), with local fixture data and the local fixture style. None of it is physical-device evidence or comes from provider tiles.
- **Android:** individual markers are not reachable by TalkBack (§12). "Chip removal with no camera event" is reachable only in Jest (§20.7.5).
- **iOS:** the bounded F-A1 run used existing XCUITest steps whose harness exits early in three steps (§20.7.4). Unlabelled annotation elements and the attribution button were noted in §12. Whether the pre-F-A1 code was affected on iOS was not tested.
- **Not exercised:** VoiceOver and TalkBack speech, real OSM Bright Smooth tiles and provider failure, and the Owner pin adapter on any device.
- No simulator, emulator or native build was started for this step.

### 21.5 Visual evidence

- The §18.4 contact sheets (`final-ios.png`, `final-android.png`, `and-narrow.png`, `and-17-narrow-map.png`) were in an earlier session scratchpad. They are **no longer on disk**, and they were not regenerated.
- **Preserved final-layout screenshots** (git-ignored, outside the payload), from the final F-A1 bundle:
  - `apps/mobile/.expo/t26m-runtime/fa1-evidence/ios/fa1-ios-final.png`: iOS full-screen map, Map area chip, collapsed sheet ("17 stays · 12 on map");
  - `…/android/fa1-shot-G1.png`: Android full-screen map, Map area chip, collapsed sheet ("14 stays · 12 on map");
  - `…/android/fa1-shot-G3.png`: Android partly expanded sheet with Search this area and the first card.
- The Android frames show the Expo development-menu button (development build), which is not part of the app.
- The owner's **visual approval remains pending**. If the five-state contact sheets are required for approval, they need a new, separately authorised capture.

### 21.6 Fresh candidate manifest, fingerprints and outstanding requirements

- **Manifest:** unchanged at 29 paths, the same set as §14. The two changed files were already candidates. `Icon\r` is excluded.
- **Payload** (28 paths, method §18.3): `01159c6ec0a494af09d714e3515e023dbb1a123c51df00d99f73e1f867e611d5`. It supersedes `51105803…441b`; the only differences are the two test-support files in §21.3.
- **Report and full fingerprints:** delivered in the handoff, so the report does not fingerprint itself.
- **Outstanding requirements:** all remain open, and none is authorised or done:
  - owner visual approval;
  - live provider rendering on Web and native, OPS-05 and OPS-06;
  - the hosted worker MIME check and the other T-26 hosted gates;
  - Owner pin adapter device verification (T-21M);
  - physical-device and spoken accessibility;
  - AUTH-02;
  - staging, commit, PR, mandatory CI on the final PR revision, merge and post-merge CI.
- **No side effects:** no production source changes, dependencies, native rebuilds, provider calls, database writes or hosted changes; no staging, commits, pushes or PRs. Branches, worktrees, Docker resources and `Icon\r` are preserved.

## 22. Owner visual approval and controlled publication

### 22.1 Owner visual approval

- On 2026-12-16 the owner explicitly approved the current T-26M native map layout: the full-screen map, floating Map control, three-state results sheet, and marker and card synchronisation (§17, §21.5).
- Optional further UI/UX refinements are deferred until the complete DormioStay Web and Mobile applications are implemented.
- **Scope of the approval:** the current layout, as shown in local fixture-style evidence. It does **not** cover live Geoapify or OSM Bright Smooth rendering, attribution on provider tiles, or any outstanding production requirement.

### 22.2 Publication authorisation

- The owner authorised staging the 29 approved manifest paths, one commit, a push of `feat/t26m-native-interactive-map`, and one pull request against `main`.
- **Not authorised:** merge, rebase, force push, branch deletion, hosted configuration changes, provider calls, database mutations or AUTH-02 activation.
- **Verified before this record:** `HEAD` = `main` = `origin/main` = `0d0b1e1a490b1db14be3fd37ecde1d3991246eeb`; 29 paths, nothing staged; payload `01159c6e…11d5`, report `5df79c4f…6b96` and full `af8996f8…a499` all matched.
- **Changed for this record (documentation only):**
  - this report;
  - `docs/Operational Readiness Checklist.md` (owner visual approval);
  - `docs/Feature Ticket List.md` (T-26M status).

  The payload fingerprint therefore changes. The final publication fingerprints, commit, PR and CI results are recorded in the handoff and the PR, so the report does not fingerprint itself.

### 22.3 Remaining release gates (unchanged)

- Live OSM Bright Smooth rendering and attribution on Web and native (hosted provider verification).
- OPS-06 native key restriction, quota and monitoring; OPS-05 and the other T-26 hosted gates, including the hosted worker MIME check.
- Owner pin adapter device verification (T-21M).
- Physical-device and spoken accessibility (T-25M, T-26M).
- AUTH-02: public authentication stays disabled.
- Mandatory CI on the final PR revision, merge authorisation, merge and post-merge CI. Formal ticket completion is recorded only after these.
