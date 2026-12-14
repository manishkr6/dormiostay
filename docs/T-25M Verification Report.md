# T-25M Verification Report — Native Explore, Homepage and Search

**Branch:** `feat/t25m-native-discovery` (created from verified `main`)
**Base `main`:** `cb583ccf02461dfb07f02127ed2047cafe39ea17` (T-25 PR #44 merged; T-25 formally closed)
**Owner visual approval.** The owner approved the current functional V6 native UI. Major premium UI refinement is deferred to separate future work.
**Status.** Claude independently accepted the implementation. The owner authorized controlled publication for PR review and CI. Mandatory pre-release physical-device checks remain OPEN (§8.9 and §10.8). Merge and hosted activation require separate authorization.

## 1. Starting Checkpoint & Scope

- `main` at `cb583ccf02461dfb07f02127ed2047cafe39ea17`; T-25 closure recorded in `docs/T-25 Verification Report.md`. The final per-job CI test counts for that revision are not recorded here: unauthenticated job-log access returned `403`.
- Baseline before T-25M (measured on this branch before editing): Mobile Jest `228` passed across `25` suites.
- T-25M delivers the native public discovery flow: Explore home (`/` for guests, the Tenant **Explore** tab for signed-in students), Search Results (`/search`) and a property-detail placeholder (`/properties/[slug]`, full page is T-27M). It reuses the shared `GET /api/v1/homepage`, `GET /api/v1/properties` and public catalog endpoints.
- Out of scope and untouched: backend, database, migrations, hosted services, Web UI, maps (T-26/T-26M), property details (T-27/T-27M), saved properties (T-28/T-28M), visit requests, notification delivery (T-31M), homepage CMS (T-34), sponsorship (T-48), offers (T-49) and AI search.

## 2. Requirement Analysis & Reuse Classification

| Existing item                                                     | Classification       | Decision                                                                                                                                                                                                                    |
| ----------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/index.tsx` mock-filtered home                                | Reusable with change | Kept the welcome redirect and dev-only showcase entry. Mock filtering, sample listings and the simulated save ("Saved to your favorites") were replaced by the shared, API-backed `ExploreHome`.                              |
| `app/tenant/index.tsx` placeholder shell                          | Missing              | Now renders the same `ExploreHome` inside the role-guarded tenant tabs. All tenant guards are unchanged.                                                                                                                    |
| `HomeHero`                                                        | Reusable with change | Uses the published `hero_title`/`hero_subtitle`; the styled V6 headline is kept when the title equals the default. The invented red notification dot was removed. The location pill opens the area/campus selector. Search and Filter are now sibling controls, so screen readers reach both. |
| `QuickFilterCards`                                                | Reusable with change | The budget card shows the configured threshold (`Up to ₹{budget_threshold}`). Each card maps to a supported filter.                                                                                                        |
| `StayCategoriesSection`                                           | Reusable with change | The search API has no category filter. Cards now map to real filters: Boys PG and Girls PG (`gender_policy`), **Co-ed stays** (`gender_policy=coed`, never labelled Co-living) and **Beds available** (`available_only`). |
| `HandpickedSection` (one static mock card)                        | Reusable with change | Rebuilt as `PropertyRailSection`, a horizontal rail backed by one real search query with loading, empty, error and disabled states.                                                                                         |
| `FeaturedStayCard` ("Editor's Pick", local photos)                | Outside scope        | Removed from the production home (sponsorship is T-48). The file and its tests are retained.                                                                                                                                |
| `SearchModal` (property-name search over mock listings)           | Reusable with change | Now an area/campus selector over the public catalog. Free text becomes `location_query`. Property-name search, which the API does not support, was removed.                                                                |
| `SearchFilterSheet` (mock state)                                  | Reusable with change | Rewritten to the API contract with draft/committed state; see §3.                                                                                                                                                          |
| `BottomTabBar`                                                    | Reusable with change | The hard-coded unread dot was removed; no unread counts are invented.                                                                                                                                                       |
| `overlay.tsx` `Modal`/`BottomSheet`                               | Reusable with change | Added optional `footer` and `closeLabel` props. Existing callers are unchanged.                                                                                                                                             |
| Mock `PropertyCard`, `/property-preview`, saved screen            | Outside scope        | Retained unchanged for the showcase, saved and preview screens. Not used by discovery.                                                                                                                                      |
| Web `public-discovery-api.ts` / `search-params.ts` / card rules   | Reference            | Mirrored exactly in the shared `apps/discovery-search.ts`. Web source is unchanged; parity is enforced by a new Web Vitest.                                                                                                 |

## 3. Implementation Summary

- **Shared contract (`apps/discovery-search.ts`):** Pure TypeScript placed beside `apps/catalog-filters.ts`.
  - Search types and constants, with a fixed page size of `12`; `page_size` is never sent.
  - `normalizeSearchParams` and `buildPropertySearchQueryString`, byte-identical to Web.
  - Route/deep-link parsing with Web rules: invalid values are dropped and reported, and distance sort requires a campus.
  - Inclusive rent validation.
  - Accepted T-25 availability logic (`describeAvailability`).
  - Labels, de-duplicating page merge and next-page calculation.
- **Native data layer (`src/lib/public-discovery-api.ts`):**
  - `skipAuth: true` requests, and Zod parsing that keeps only the public projection; unknown and private fields are stripped. Invalid bed counts become unknown, never zero.
  - Malformed responses raise `INVALID_RESPONSE` and are never reported as zero results.
  - Homepage `404` or invalid content falls back to default copy.
  - Error classification: `disabled` (404), `offline`, `invalid`, `rejected` (422), `unavailable`.
  - `useInfiniteQuery` is keyed by filters only, so an older filter set cannot overwrite newer results. React Query aborts unobserved requests through the forwarded `AbortSignal`.
- **Explore home (`src/components/explore-home.tsx`):** Hero, quick filters, **Verified stays** rail (`verified_only=true`, `sort=recent`), kind-of-stay cards, **Budget-friendly stays** rail (`max_rent=budget_threshold`, `sort=price_asc`), Browse by location chips from the real catalog, and an **Explore all stays** button. Pull-to-refresh invalidates public queries. Organic results only; nothing is labelled featured, sponsored, editorial or personalised.
- **Results (`app/search.tsx`):**
  - Committed filters live in route params via `router.setParams`.
  - Removable chips, a filter count summary and an accessibility announcement of the result count.
  - Virtualized `FlatList` keyed by property id.
  - `onEndReached` is guarded by `hasNextPage`, no fetch in progress, no next-page error and no refresh.
  - Footer states: loading, retry, end of results.
  - Pull-to-refresh trims cached data to page 1 and refetches page 1 only.
  - A filter or sort change scrolls to the top.
  - Distinct loading, empty, error, disabled and invalid-link states.
- **Sheets:**
  - `SearchFilterSheet` covers area, campus, minimum/maximum rent (number pad, inline errors, Apply disabled while invalid), sharing, Boys/Girls/Co-ed, verified-only, available-only and amenities (UUIDs, all required). Clear all resets the draft; Cancel or Back discards it.
  - `SearchSortSheet` is a separate radio group. Distance is disabled as "Distance (Select Campus First)" until a campus is selected.
- **Cards (`src/components/public-property-card.tsx`, rail cards):**
  - `expo-image` (an existing dependency) with HTTPS-only sources and Cloudinary width transforms. Insecure or relative URLs show "Photo not available".
  - Public area text only; no coordinates are rendered. Straight-line distance appears only when the API computed it.
  - "Rent on request" when no rent is given; accepted availability labels.
  - A separate 48 dp **Save** control.
- **Saving (`src/hooks/use-save-attempt.tsx`):** Guests see the sign-in gate. Signed-in users see "Saved properties are coming soon in T-28M." Nothing is stored or reported as saved.

## 4. Acceptance Criteria Mapping

| Criterion                                                                                                              | Source                                                                         | Test evidence                                                                                                                                                                                                           | Observed                                                                  |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Public browsing and every filter work without AI; results agree with Web for the same query                            | `discovery-search.ts`, `public-discovery-api.ts`, sheets, `explore-home.tsx`   | `discovery-search.test.ts` (9), `public-discovery-api.test.ts` (6), `search-filter-sheet.test.tsx` (6), `guest-navigation-and-hero.test.tsx` Explore cases (5), Web `native-discovery-parity.test.ts` (24), FastAPI contract run (16) | Pass. Identical query strings and normalization; real route accepted all. |
| Back navigation preserves filters and scroll; pagination, refresh and interrupted requests avoid duplicates and stale overwrites | `app/search.tsx` (route-param filters, pushed detail route), per-filter query keys | `search-results.test.tsx` (9), plus device runs on 26 results across 3 pages (§8.8) | **Pass on iOS and Android:** 26 unique cards in API order with no duplicates, end-of-list notice, the page-3 card returns to identical bounds after details and Back, filters and sort are kept, pull-to-refresh trims to page 1 and re-pages cleanly, and a delayed superseded request never overwrites the latest filter. |
| No private addresses or hidden coordinates leak; lists usable without a map                                            | Zod projection, `publicAreaLabel`, no map import                               | `public-discovery-api.test.ts` (private fields stripped), `public-property-card.test.tsx` (no coordinates, HTTPS-only images)                                                                                            | Pass.                                                                     |
| Accessible Android/iOS layouts and image/list performance checked on development builds | Roles, labels, 48 dp targets, `FlatList` virtualization, `expo-image` caching | XCUITest audits, Dynamic Type, `uiautomator` bounds, font scale 2.0, real fixture photos, a 404 photo and a missing photo, XCTest scroll metric, Android `gfxinfo` (§8.4, §8.5, §8.8) | Layout, accessibility tree, image loading and fallbacks: **pass**. Frame-rate jank on the emulator is environment-bound (the system Settings app is equally janky). VoiceOver/TalkBack spoken output is **open** (§8.9). |

## 5. Security & Privacy

- Public browsing sends no stored credential (`skipAuth: true` is asserted in every discovery suite). No tokens appear in route params, logs or diagnostic output. Role and authentication guards are unchanged, and there is no role switching or account conversion.
- Only public projection fields are kept. Owner phone, private address, moderation fields and any other unknown keys are stripped and tested. Coordinates are never rendered.
- Hosted `AUTH_ENDPOINTS_ENABLED=false` is preserved. Discovery `404` shows "Public search is not enabled yet". Failures never display zero results, and sample listings are never substituted.
- No fixtures are imported by discovery code. Test data exists only in Jest suites. `dist/` from `export:check` is git-ignored and excluded.

## 6. Accessibility (Code-Level)

- Every action has an accessible name. Filter choices are `radio` items in labelled `radiogroup`s with `checked` state. Switches and checkboxes come from the shared kit.
- Disabled Apply and Distance controls expose a `disabled` state together with an explanation. Inline rent errors are shown.
- Card body and Save are siblings, so neither is nested inside the other. The hero Search and Filter buttons were un-nested for the same reason.
- Targets are at least 48 dp. The hero Notifications and Profile buttons are visually 44 with an 8-point `hitSlop` (60 effective), and the location pill has a 49 dp touch area through vertical `hitSlop` (§8.4). Live regions cover loading, errors and the end-of-list notice, and the result count is announced once per settled filter set.
- Reduced motion disables image transitions and modal slide animation. Rows wrap for large text.
- Previously recorded deferred spoken-accessibility items (`T-14P`, `T-16M`) remain preserved. No VoiceOver or TalkBack spoken-output verification is claimed for T-25M. The device accessibility tree was verified instead (§8).

## 7. Verification Runs (This Session)

| Check                                                                                           | Result                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mobile `npm run lint`                                                                           | Pass (`--max-warnings 0`).                                                                                                                                                 |
| Mobile `npm run typecheck`                                                                      | Pass. One earlier attempt crashed inside Node while the Web build ran in parallel; the rerun on its own passed.                                                            |
| Mobile `npm test`                                                                               | **`262` passed across `29` suites** (baseline `228`/`25`; `+40` new, `−6` replaced mock-based tests), run twice. The only `act(...)` warning comes from `OwnerForm` in the unchanged `host-application` suite. |
| Mobile `npm run config:check`                                                                   | Pass (production variant and EAS profile isolation).                                                                                                                      |
| Mobile `npm run export:check`                                                                   | Pass (`Exported: dist`; git-ignored).                                                                                                                                      |
| Root `npm run format:check` (CI gate)                                                           | Pass. Mobile-local `prettier --check .` aborts on the git-ignored `.expo/gradle` cache that the root `.prettierignore` excludes.                                            |
| `git diff --check`                                                                              | Clean.                                                                                                                                                                     |
| Web `lint`, `typecheck`, `test`, `build`                                                        | Pass; **`273` tests across `34` files** (includes the `24` new parity cases).                                                                                             |
| FastAPI contract run (scratch, in-process `create_app`, DB dependency overridden, service patched to capture the parsed query; no backend change) | **`16/16`** native-built queries returned `200`, each parsed exactly to the native-normalized parameters, with `page_size == 12`.                                                 |

| Device-phase rerun: mobile `tsc`, `eslint --max-warnings 0`, `npm test` | Pass: **`263` tests across `29` suites** (`+1` sort-sheet test; new assertions in the guest, discovery-search and sort tests). |
| Device-phase rerun: Web `vitest` (shared `discovery-search.ts` changed) | Pass: **`273`/`34`**, including **`24`/`24`** parity cases. |
| Device-phase rerun: root `format:check`, `git diff --check`, index | Pass, clean, empty. |
| iOS XCUITest device runs and Android `uiautomator` runs | See §8.4 and §8.5. |

Note: the HTTP service on `127.0.0.1:8000` is an external preview stub (`t25_preview_api.py`, no OpenAPI, no homepage route), not the repository API. It was not used as evidence.

## 8. Device Verification (Development Builds)

### 8.1 Simulator compile error — root cause and correction

- **Symptom:** the simulator showed "Failed to compile — None of these files exist: `../../discovery-search`", imported from `app/search.tsx`.
- **Root cause:** a stale Metro process, not the import.
  - The owner's Metro was started at 18:15:03, before `apps/discovery-search.ts` was created at 18:19:06.
  - `getDefaultConfig` watches `node_modules`, `apps/web` and `apps/mobile`, but not the `apps/` directory itself.
  - A Metro started before the file existed therefore never sees it, even though resolution of the shared module succeeds. `apps/catalog-filters.ts`, which pre-dated that Metro, bundled normally.
- **Evidence the import path is correct:** a fresh Metro bundled it ("iOS Bundled … 4606 modules"), `export:check`'s Hermes bundle contains the search utility, and `tsc` and Jest resolve it.
- **Correction:** start a fresh Metro (`npx expo start --dev-client --port 8082`, development variant). No source, import path, Metro, TypeScript or Jest configuration was changed. The search utility was not duplicated, and validation was not weakened. The owner's Metro process was left running and untouched.
- **Owner action:** restart the owner's own Metro (or use `--clear`) before reusing it.

### 8.2 Local TLS (development only)

- A new local CA ("DormioStay T-25M Local Dev CA": `CA:TRUE`, `pathlen:0`, 30 days) signed a server certificate:
  - `CN=localhost`, SAN `DNS:localhost` and `IP:127.0.0.1`.
  - EKU `serverAuth`, valid until `2027-01-12 13:17:31 GMT`.
  - `openssl verify` reports OK.
- The CA private key was deleted after signing. The server key (mode `600`) and certificates are in git-ignored `apps/mobile/.expo/t25m-tls/` and were never printed or committed.
- **iOS:** the CA was added only to the booted simulator (`xcrun simctl keychain booted add-root-cert`). The macOS system trust store is unchanged.
- **Android:** see §8.5.
- HTTPS certificate verification stays enabled everywhere. Hosted and Render certificates were not touched.

### 8.3 API connection

- **Containers:** the existing containers `dormiostay-postgres-1` (`127.0.0.1:5433`) and `dormiostay-redis-1` (`127.0.0.1:6380`) were started with `docker start`. Both are healthy (`pg_isready`, `PONG`). Volumes, images, roles and grants are unchanged.
- **Local database finding:** the local `dormiostay` database is unmigrated (no tables, no `alembic_version`), so every discovery route returned `500`. Migrating it was not authorized and was not done.
- **What the API ran against:** the repository FastAPI app (`uvicorn app.main:app`, TLS on `https://localhost:8443`, `AUTH_ENDPOINTS_ENABLED=true`). It used `apps/api/.env` credentials, with a process-local database override to the existing migrated disposable database `dormiostay_t03_test_t24` (Alembic head `0009`).
  - `CSRF_SECRET` was a fresh process-local random value, never printed.
  - `REDIS_URL` was the local Redis container.
- **Reads only:** no fixtures, migrations or writes were made.
- **Endpoints:** `curl --cacert` returned `200` for `/api/v1/homepage`, `/properties`, `/locations`, `/institutions` and `/amenities`. The port-8000 preview stub was not used.
- **Data available:** one approved public listing ("T18 Sunrise PG ed4e6928": unverified, rent on request, `0/0` beds, no photo). The data also includes 19 locations (several test-generated names), 2 institutions and 11 amenities.

### 8.4 iOS results — iPhone 18 Pro simulator (iOS 27.2), development dev client

The XCUITest harness drove the installed dev client. Screenshots were saved to the session scratchpad. Every run listed passed on its final execution (`rc=0`). Frames are in points.

| Area | Observed |
| --- | --- |
| Metro compile and startup | Fresh Metro bundle built; app started with no red box. The Welcome screen's "Explore Stays" button enters guest Explore. |
| Guest Explore homepage (screenshot `ios-02-explore-top`) | Uses the real API data: hero title, subtitle from the API default configuration, and ₹8,000 budget. The verified rail correctly shows "No stays here yet", because the one listing is unverified. Truthful substitutions are present (Verified stays, Budget-friendly stays, Co-ed, Beds available). No fake badges or notification dot. The accessibility audit found `0` issues at the top and the bottom. |
| Safe area | At scroll top, Notifications sits at `(284, 62, 44, 44)`, below the status-bar and Dynamic Island inset, in a `402×874` window. The bottom tab bar sits above the home indicator. |
| Location and institution selection | The selector lists campuses with area ("Stays near ICFAI University Sikkim, Tadong"), with `0` audit issues. Choosing that campus opened results with a removable campus chip and 1 result. |
| Filter sheet (screenshot `ios-08-filter-sheet`) | Area, campus, rent, sharing and gender radios, Verified and Beds switches, and amenity checkboxes are all 48 pt tall. Invalid rent disables Apply. "Girls" returned the empty state. Removing the chip restored the result. |
| Sort sheet (screenshot `ios-12-sort-sheet`) | Five radios, the current one checked. Distance is disabled with an explanation when no campus is selected. Choosing "Price: Low to High" re-ran the search. |
| Populated results and cards (screenshot `ios-06-results`) | "1 stay" with the T18 card: no-photo placeholder, Boys tag, "Rent on request", "Currently full" and the end-of-list notice. The card is announced as one label. Save is `48×48` and Filters `94×48`. Audit: `0` issues. |
| Refresh | The Refresh button and pull-to-refresh both kept the results. |
| Back navigation and scroll | Opening the detail route and returning showed the same results and filters. |
| Error/offline state | With the API stopped, Refresh kept the earlier results with "You appear to be offline. Showing earlier results." A cold start showed per-rail "You appear to be offline" with Retry, "Areas could not load.", and a results-screen error card. None of these showed zero results. |
| Disabled state | With the API restarted at `AUTH_ENDPOINTS_ENABLED=false`, routes returned `404`. Results and both rails showed "Public search is not enabled yet" without Retry. Audit: `0` issues. |
| Loading | Skeleton and loading regions were exposed transiently (`Loading …` labels); with a local API they last well under a second. |
| Enlarged text (accessibility-extra-large, fresh launch) | Explore, results, filter sheet and sort sheet reflow and wrap: sheet rows grow, sheet bodies scroll, and the sheet buttons wrap to two lines. The `.textClipped` and `.dynamicType` audit found `0` issues on each screen. Text size was restored to `large` afterwards. |

**Defects found on device and corrected in source:**

1. **Function-form `Pressable` styles were ignored on device.**
   - With NativeWind css-interop, `style={({ pressed }) => …}` is not applied. Location chips and "See all →" rendered unstyled and stacked.
   - All 18 such styles in T-25M files were converted to static style arrays: `app/search.tsx`, `public-property-card.tsx`, `search-modal.tsx`, `handpicked-section.tsx`, `explore-home.tsx`, `search-filter-sheet.tsx`, `search-sort-sheet.tsx` and `stay-categories-section.tsx`. Android ripple is kept.
   - Pre-existing instances in `property-card.tsx`, `featured-residences-carousel.tsx` and `auth-gate-modal.tsx` are outside T-25M and unchanged.
2. **Hero Notifications and Profile buttons were 38×38 pt.** Resized to 44×44 in `home-hero.tsx`, which meets the iOS minimum; re-measured at `(284, 62, 44, 44)`.
3. **Campus without coordinates forced an unsupported distance sort.**
   - Picking "ICFAI University Sikkim" (no public coordinates) sent `sort=distance`. The API correctly answered `422 INSTITUTION_COORDINATES_MISSING`, and the app showed "Some filters were not accepted".
   - Fix: the selector applies the distance sort only when the campus has coordinates, and the sort sheet disables Distance with "Distance (Campus Location Unavailable)". The API remains the authority.
   - Covered by new Jest assertions in `guest-navigation-and-hero.test.tsx` and `search-filter-sheet.test.tsx`. On device, the campus now opens with "Most Relevant" and 1 result.

**Observations, not defects:**

- The default-size filter and sort sheets report `1` and `3` "Potentially inaccessible text" findings from the audit's text-recognition check (no element, zero frame).
  - These are attributed, not proven, to the dimmed results header that remains visible above the sheet but is hidden by `accessibilityViewIsModal`. The counts follow how much of that header is uncovered, and there are none at enlarged text.
  - Every sheet control is exposed in the accessibility tree.
- An earlier enlarged-text capture showed clipped sheet text. That happened only when the size category changed while a sheet was open. A fresh launch at that size reflows correctly.
- The Welcome screen (T-04M, outside T-25M) splits the wordmark ("DormioS / tay") and clips its headline at accessibility-extra-large. It is recorded for its owning ticket.
- `/search` is not in the T-04M deep-link allowlist, so external `/search` links fall back to `/`. In-app navigation is unaffected.

4. **Distance label qualified twice.**
   - The API's `distance_label` is already qualified ("28.9 km from … (straight-line, approximate)"), and `formatDistance` appended ", straight-line (approximate)" again. First seen on Android.
   - Fix: `apps/discovery-search.ts` shows the API label as given, and builds its own text only when no label exists. A new assertion in `discovery-search.test.ts` covers it.
   - The Web parity suite was rerun (24/24). Query building is unchanged, so the 16-query FastAPI contract evidence still applies.
5. **Stale "Loading …" content description on Android.**
   - After a rail loaded, its empty notice was still announced as "Loading Verified stays", because Android reuses the native view and keeps the removed label.
   - Fix: distinct `key`s on the loading and notice views in `handpicked-section.tsx`. Re-dumped: the label is gone.
6. **Location pill touch target was 31 dp.** Vertical `hitSlop` (9 + 9) gives a 49 dp touch area without changing the V6 look. Verified by tapping 7 dp below the visible pill, which opened the selector.
7. **Long area-name chips overflowed the row.** `explore-home.tsx` chips now have `maxWidth: '100%'` and shrinkable text. Re-measured: 60–1284 px within 1344 px.
8. **Font scale 2.0 issues.**
   - The location pill ran off-screen. It is now shrinkable and truncates with an ellipsis; the removed override was `flexShrink: 0`.
   - The "Near Campus" quick-filter label broke mid-word.
   - "Profile" in the tab bar was cut off at the right edge.
   - For the last two, the labels in `quick-filter-cards.tsx` (2 lines) and `bottom-tab-bar.tsx` (1 line) used `adjustsFontSizeToFit` with `minimumFontScale 0.6`. **Superseded by §10 finding 5:** that shrinking defeated accessibility text scaling and was removed.
   - Re-captured after a cold start.

The hero Notifications and Profile buttons are visually 44 pt/dp. With their existing `hitSlop={8}`, their touch area is 60.

### 8.5 Android results — Pixel 8 Pro emulator (API 37, Google Play image), debug dev client

**Trust setup (development only):**

- The AVD's Play Store image cannot be rooted, so a system CA could not be installed.
- In the git-ignored generated `android/` project, the **debug** variant received a network security config (`res/xml/t25m_dev_network_security.xml`, `res/raw/t25m_dev_ca.crt`):
  - It trusts the local dev CA, plus system CAs, for `localhost` only, with cleartext disabled for that domain.
  - Every other host keeps default trust, and the existing debug base configuration is unchanged.
- Release builds, `app.config.ts`, the source tree and hosted services are unaffected. Verification stays enabled: the API certificate is still validated against the local CA.

**Build and connection:**

- Rebuilt with `./gradlew assembleDebug --offline` using Homebrew OpenJDK 17. Android Studio's bundled JDK 25 fails the `react-native-worklets` CMake configure step.
- `adb reverse tcp:8082` / `tcp:8443` connected the dev client to Metro and the API.

Bounds below come from `uiautomator` at density 480 (1 dp = 3 px).

| Area | Observed |
| --- | --- |
| Startup and guest Explore (screenshot `android-02-explore-top`) | Bundle loaded and Welcome → "Explore Stays" opened Explore with the real API data. The verified rail shows "No stays here yet". Notifications is 44 dp, Filter stays 48 dp, Search 52 dp, the quick filters 110×96 dp, the rail "See all" 71×48 dp, and the area chips 48 dp tall. The status-bar inset and the bottom tab bar over the gesture area are respected. |
| Campus selection and distance (screenshot `android-04-campus-results`) | "Stays near Sikkim Govt College 3d8c1c" (which has coordinates) opened results sorted by "Distance (Nearest to Campus)" with a removable campus chip, 1 result, and "28.9 km from Sikkim Govt College 3d8c1c (straight-line, approximate)" after correction 4. |
| Sort sheet (screenshot `android-07-sort-sheet`) | Five 48 dp radios and a 50 dp Close. "Price: Low to High" applied. |
| Filter sheet (screenshot `android-06-filter-sheet`) | Radios are 48 dp and Apply/Cancel are 50 dp. "Girls" produced "0 stays — No stays match these filters". Removing the "Girls" chip restored "1 stay" with the sort and campus kept. |
| Refresh, detail and back | Refresh results kept "1 stay". The card opened "Property details" (the T-26 placeholder). System Back returned with the sort, campus chip and result intact. |
| Font scale 2.0 (cold start; screenshots `android-10/11/12-large-*`) | Results, the card and the sort sheet reflow and wrap. After correction 8, Explore's pill, quick filters and tab labels fit. The scale was restored to `1.0`. |

On Android, error/offline and disabled states were not repeated; they share the JavaScript verified on iOS (§8.4). The Expo dev-client "Tools" gear overlays the Profile button in debug builds only.

### 8.6 Not performed or not verifiable — exact blockers

- **VoiceOver and TalkBack spoken output:** open; see §8.9 for the attempt, the blocker and the owner checklist.
- **Physical-device frame rate:** not measured. The emulator renders through an emulated GPU and the simulator reports no hitch metrics (§8.8). A release or profile build on real hardware is needed for frame-rate figures.
- **Hosted verification:** remains gated by the separately authorized activation (`AUTH-02`).
- **Outside T-25M, recorded for owners:**
  - The Welcome screen (T-04M) breaks the wordmark and clips its headline at accessibility-extra-large.
  - `/search` is not in the deep-link allowlist.
  - Function-form `Pressable` styles remain in `property-card.tsx`, `featured-residences-carousel.tsx` and `auth-gate-modal.tsx`.
  - The merged Web card (`apps/web/src/components/property/PublicPropertyCard.tsx:125`) has the same doubled distance qualifier as correction 4. Web was not changed.

### 8.7 Local runtime left in place

- **Still running (my processes):** Metro on `8082`, the repository API on `https://localhost:8443` (`uvicorn` with a process-local environment and no proxy), the Pixel 8 Pro emulator, and the started Docker containers.
- **Stopped:** the temporary image server (`8444`) and the delay proxy. The `adb reverse` for `8444` was removed.
- **Never touched:** the owner's Metro (PID `57800`) and the port-8000 preview stub.
- **Restored:**
  - Simulator text size is `large` and emulator font scale is `1.0`.
  - TalkBack is disabled again: `enabled_accessibility_services` is back to `null` and `accessibility_enabled` to `0`, as before.
- Harness files are in git-ignored `apps/mobile/.expo/t25m-runtime/`. Screenshots, logs and fixture scripts are in the session scratchpad.

### 8.8 Populated multi-page verification (temporary synthetic fixtures)

**Authorization and target:**

- The owner authorized temporary synthetic fixtures only in `dormiostay_t03_test_t24` (local Docker PostgreSQL `127.0.0.1:5433`).
- `dormiostay`, `dormiostay_t03_test_t18` and hosted Neon were not touched.
- No migrations, grants, RLS changes or resets were made.

**Mechanism:**

- Inserts used the T-24 integration-test pattern: ORM models written through `system_transaction` on the restricted runtime role `dormiostay_app`. Guards checked the target database, host, port, login and runtime role.
- Public eligibility was satisfied normally: an active `owner` user with an `approved` host application, which `dormiostay_is_eligible_owner` requires. The running API's eligibility rules were not bypassed.

**Baseline:**

- Before inserting, a read-only snapshot recorded the row count and a full-content MD5 for all 23 public tables. It ran on the existing direct local login inside a `READ ONLY` transaction, because the runtime role cannot see inactive master data under RLS.
- Selected baseline counts: `properties` 11, `property_images` 16, `users` 31, `host_applications` 10, `audit_logs` 74.

**Fixture tag `t25mfx2467ab`:** every inserted identity is recorded in the session scratchpad (`fx/identities.json`).

| Records | Count |
| --- | --- |
| Owner (`t25mfx2467ab-owner@example.invalid`), user ID `7ad4ee43-7830-4e9d-9b36-9aee2c748cda` | 1 |
| Approved host application `c3e97036-9121-4e0c-bda9-7318489e253a` | 1 |
| Approved listings "T25M Fixture Stay 01–25" (slugs `t25mfx2467ab-stay-NN`) | 25 |
| Locations | 25 |
| Room configurations | 32 |
| Cover images | 24 |
| Amenity links | 114 |

**Variation across the 25 listings:**

- Seven real Gangtok neighbourhoods, existing categories and amenities.
- Rent ₹3,650–₹12,400.
- Boys 9, Girls 8, Co-ed 8; 8 verified.
- All four sharing types; some listings have two rooms; full and partly available beds.
- Exact and approximate public pins.
- Photos:
  - 22 use copies of existing app photo assets served by a local HTTPS server at `https://localhost:8444` with the dev certificate. Nothing was uploaded and no external provider was called.
  - 2 point to a missing file (HTTP `404`).
  - 1 has no image.
- No fabricated photo is attached to a genuine listing.

**Seeding incident:** the first run stopped at listing 02 because exact pins require public coordinates equal to exact ones (`ck_property_locations_public_pin`). The failed transaction rolled back. The committed owner, host application and listing 01 were recovered by their unique tag and recorded before the run was resumed.

**API check:** `GET /properties` returned `total 26` (25 fixtures plus the existing T18 listing) as pages of 12, 12 and 2, with page 4 empty. Totals: Boys `10`, Girls `8`, Co-ed `8`.

**Device results (iOS simulator and Android emulator, real API):**

| Requirement | iOS (XCUITest) | Android (`uiautomator`) |
| --- | --- | --- |
| Initial 12 and following pages | "26 stays"; paging to the end collected **26 unique** cards in API order (page 1 = 03, 06, 09…). | Same 26 in the same order. The header read "26 stays · showing 12" before more pages loaded. |
| No duplicate identities | `0` screens with a repeated card; 26 seen = 26 unique. | `0` repeated; 26 = 26. |
| End of list | "You have seen all matching stays." after the last card (Stay 25). | Same. |
| Listing images | Real photos rendered (screenshots `ios-30`, `ios-33`). | Real photos rendered (`android-37` and the page screenshots). |
| Placeholder and failure handling | Stay 23 (no image) and Stay 07 (404) show "Photo not available", while neighbouring photos load (`ios-31`, `ios-33`). | Stay 07 (404) shows "Photo not available" (`android-37`). |
| Open from a later page and return | Stay 23 (page 3) → details → Back: frame `y = 380` before and after (**dy 0**); sort kept. | Stay 23 bounds `[51, 514, 1293, 1262]` before and after Back (identical). |
| Filter preservation | Campus, gender and sort survive details/Back (see also §8.4). | Sort and campus chip survive Back (see also §8.5). |
| Pull-to-refresh after multiple pages | After the pull, the first cards are 03 and 06, and re-paging gives 26 unique in the same order. | After the pull, "26 stays · showing 12" (trimmed to page 1); re-paging gives 26 unique. |
| Rapid filter changes | Girls → Co-ed → Boys: final "10 stays", only the Boys chip. | — |
| Stale-request protection (forced) | A test-only TLS proxy delayed `gender_policy=girls` by 15 s. Girls then Boys applied: Boys completed first and the Girls response arrived about 15 s later. The screen stayed on **Boys, 10 stays**. | Delay 60 s: Boys was applied while Girls was in flight. The app closed the superseded Girls connection before it completed (the proxy logged an SSL EOF on write). The screen stayed on **Boys, 10 stays**. |

**Image and list performance:**

- **iOS:** the XCTest `scrollingAndDecelerationMetric` over 5 fast swipes on the populated list averaged **2.570 s** per scroll, with **0.49%** relative standard deviation. The simulator reports no hitch-ratio metrics.
- **Android (`dumpsys gfxinfo`, 10 swipes on the populated list without `uiautomator`):**
  - Results list: 204 frames, 92% janky, 50th/90th/99th percentile 73/113/150 ms; only 1 slow bitmap upload.
  - The **system Settings app on the same emulator** measured 98% janky with a 105 ms median.
  - The emulator renders through an emulated GPU (`ro.hardware.egl=emulation`), so jank there is environment-bound, not caused by DormioStay.
- **Overall:** images loaded progressively with no blank cards or layout shifts in the screenshots, and virtualization kept about 2 cards in the accessibility tree at a time. Physical-device frame-rate figures remain unmeasured (§8.6).

**Cleanup and restoration evidence:**

- One transaction on the existing direct local login removed the fixtures. The runtime role intentionally has no DELETE on these tables, and no grant was added.
- Before deleting, it verified that every recorded row existed with the fixture tag and that no unrecorded rows depended on them (no audit logs, sessions, profiles, tokens or documents referenced the fixture owner).
- It deleted exactly 114 amenity links, 24 images, 32 rooms, 25 locations, 25 listings, 1 host application and 1 user. Each count was asserted; any mismatch would have rolled back.
- A post-cleanup snapshot is **identical to the baseline for all 23 tables** in both row counts and full-content hashes. No audit records were created, so none had to be kept.
- The API again returns `total 1` (T18 only).

**Harness artifact:** during Android scrolling, fast `input swipe` sequences twice registered as taps and opened a card. A deliberate single pull at the top, starting on a card, refreshes without opening it, so this is not an app defect.

**Source changes in this phase:** none. All findings were harness or environment issues. The candidate payload changes only in this report and the readiness checklist.

### 8.9 Screen-reader status and owner manual checklist

**What was attempted:**

- **iOS:** VoiceOver is not available in the iOS Simulator. Spoken output needs a physical iPhone.
- **Android:** TalkBack is installed on the emulator. It was enabled temporarily, focus was moved with TalkBack keyboard navigation (Alt + Right), and text-to-speech synthesis requests were observed in logcat. The spoken text itself is not logged and the audio could not be heard here, so **no spoken-output result is claimed**. TalkBack was then disabled and the settings restored.

**The iOS "Potentially inaccessible text" warnings are not sheet defects:**

- The sheet's title, every radio (with selected and disabled state) and the Close/Apply/Cancel buttons are all present and labelled in the accessibility tree.
- The warnings come from the audit's text-recognition pass, with no element and a zero frame. They appear only while the dimmed results header is visible above the sheet. That header is intentionally hidden by `accessibilityViewIsModal`.
- The audit finds `0` issues on the results screen without a sheet, and `0` with the sheets at accessibility-extra-large, where they cover more of the screen.

**Manual checklist.** Owner, on a physical iPhone with VoiceOver and an Android phone with TalkBack, using a development build against data with several pages. Expected wording is shown for each step.

1. **Search controls (Explore):**
   - Swipe through the header. Expect "Notifications, button" and "Tenant Profile, button".
   - Expect "Choose area or campus. Current: Sikkim · Choose area or campus, button", then "Search stays: Where do you want to stay?, button", "Filter stays, button" and each quick filter as "Filter: Near Campus, button".
2. **Filter sheet:**
   - Open Filters. Focus should land on the "Filter stays" heading, and swiping must not reach the results behind the sheet.
   - Each group should announce as a radio group with options such as "Girls, radio button, not checked". After selecting, expect "checked". Switches should announce on/off and amenities checked/not checked.
   - An invalid rent should announce the error, and Apply should read as dimmed/disabled.
   - Cancel, Android Back and Apply should each return focus to the toolbar "Filters" button on Search Results (it stays mounted). From the Explore hero, Cancel/Back should return focus to "Filter stays"; Apply opens Search Results and should not move focus back to the hidden Explore screen (§10, finding 6).
   - With 20 amenities chosen, the others should read as dimmed/disabled and the "Limit reached: 20 of 20 amenities selected…" note should be readable (§10, finding 3).
3. **Sort sheet:** expect "Sort stays" as a heading and five radios with the current one "checked". Choosing an option or Close should return focus to "Sort, currently …". Without a campus, Distance should read "Distance (Select Campus First), dimmed". With a campus that has no coordinates: "Distance (Campus Location Unavailable), dimmed".
4. **Selected filter states:** after applying, expect "Filters (1)" and chips read as "Remove filter Girls, button", with "Clear all filters, button".
5. **Property names, rent and availability:**
   - Each card should be one stop, for example "T25M Fixture Stay 07. Near Tadong junction. Boys stay. From 6550 rupees per month. 2 beds left", or "… Rent on request. Currently full".
   - Save should be separate: "Save <name>, button".
6. **Loading announcements:** on a slow network, expect "Loading stays" (results) and "Loading Verified stays" (rails). After loading, the count ("26 stays") should be announced once. "You have seen all matching stays." should be readable at the end, and the offline and disabled messages should be read when they appear.
7. **Navigation and focus restoration:** open a card from page 2 or 3 and return with Back (iOS two-finger scrub; Android Back). Focus should return to, or near, the same card, with the list position unchanged. Note on each platform whether focus lands on the card or on the header.

## 9. Owner-approved functional V6 UI

- The V6 Featured slot shows the organic **Verified stays** rail until T-48 sponsorship. The Handpicked slot shows **Budget-friendly stays**.
- Kind-of-stay cards **Co-ed stays** and **Beds available** replace Co-living and Hostels, which have no supported filter.
- The notification bell no longer shows a dot. The location pill reads "Sikkim · Choose area or campus".
- On-device corrections kept the V6 look at default text size: static pressed-state styles, 44-point hero buttons, slop-based targets, campus-aware distance sort, a single-qualifier distance label, and wrapping labels at large text (§8.4, §10). Quick-filter cards switch to two per row at font scale ≥ 1.3; this is the one visible layout change and applies only to enlarged text.
- The Frontend Specification was not amended. The owner approved these bindings with the functional V6 UI.

## 10. Independent Acceptance Corrections (Astra)

Candidate before this cycle: `28` payload files, payload SHA-256 `4a94bfae2fe31cf68e3d3f9dbb52393db79d96da088759fae2b8304f8a52f12d`, report SHA-256 `45378e7ee6fcb3c811d249f582301872b64e0e3d1ea0f49527c804b21f0812db`. One focused cycle corrected five material findings and the focus-restoration gap. No backend, migration, database, dependency, hosted, Web UI or Welcome-screen change was made. The V6 design is unchanged at default text size.

### 10.1 Findings and corrections

| # | Finding | Correction |
| --- | --- | --- |
| 1 | Distance sort survived a campus change to a campus without coordinates, so FastAPI returned `422`. | New shared `campusSupportsDistanceSort` / `reconcileDistanceSort` (`apps/discovery-search.ts`). `search.tsx` `commit()` applies it to every committed change (filter Apply, chip removal, Clear all, sort). Distance stays only when the selected campus has public coordinates. Otherwise it falls back to Most Relevant, including when the campus is removed. While the campus catalog is still loading the selection is kept and the API stays the authority. Backend validation is unchanged. |
| 2 | After a populated search, a discovery `404` on refetch or next page left cached rows, counts, pagination, end-of-list and availability on screen. | `search.tsx`: a confirmed disabled error (`discoveryErrorKind === 'disabled'`) now overrides cached data. Rows, count, "showing n", footer, end-of-list and the "earlier results" notice are suppressed, and `onEndReached` cannot fetch more. The disabled card with "Return to Explore" is shown. Ordinary failures (offline, 5xx, invalid response) keep the existing stale-results notice. In-flight page responses cannot repopulate the screen: the refresh refetch cancels them, and the override applies to any data present while the error stands. **Homepage rails:** `PropertyRailSection` already renders any error ahead of cached `items`, so the defect does not occur there and the rails were not changed. |
| 3 | The filter sheet allowed 21 amenities; serialisation silently kept 20. | `search-filter-sheet.tsx`: once 20 are selected, unselected amenity checkboxes are `disabled` (shared `Checkbox` exposes `accessibilityState.disabled`). Selected ones stay enabled and removable. A polite live note reads "Choose up to 20 amenities (n selected)." or "Limit reached: 20 of 20 amenities selected. Remove one to choose another." The toggle guards the limit in a functional update, so rapid taps cannot exceed it. Apply now sends exactly the selection. All-of matching and repeated `amenities` UUID serialisation are unchanged. |
| 4 | 119 ASCII characters plus 📍 made native serialisation throw `URIError`, because the 120-unit truncation splits the surrogate pair. | `toWellFormedString` (`apps/discovery-search.ts`, no dependency) replaces every unpaired UTF-16 surrogate with U+FFFD, the same WebIDL USVString conversion `URLSearchParams` applies on Web. It is used in `formEncode` and for the `location_query` route parameter (Expo Router also encodes route URLs). Truncation length and semantics are unchanged (still identical to Web `normalizeSearchParams`). Valid Unicode, including complete emoji and ZWJ sequences, is untouched. |
| 5 | `adjustsFontSizeToFit`/`minimumFontScale` in the quick-filter cards and tab labels shrank accessibility text. | Both props, and the `numberOfLines` caps, were removed. Tab labels now render at the system size; the existing horizontal tab scroller keeps all five destinations reachable. Quick-filter cards use `minHeight: 84` instead of a fixed height. At `fontScale ≥ 1.3` the row wraps into two columns (`flexBasis: '45%'`), so labels wrap at word boundaries and cards grow. Below that the V6 single row is unchanged. |
| 6 | Discovery sheets did not pass the existing overlay `returnFocus`. | `SearchFilterSheet` and `SearchSortSheet` accept an optional `returnFocus` and forward it to the existing `BottomSheet`/`Modal` mechanism (`AccessibilityInfo.setAccessibilityFocus` on close; focus enters through the heading on show; `accessibilityViewIsModal` keeps focus out of the dimmed background). No new modal system. Search Results wires its toolbar Filters and Sort buttons, which stay mounted through Apply, Cancel and Back. Explore wires the hero "Filter stays" button (`HomeHero` gained an optional `filterButtonRef`) for Cancel/Back only. Apply there navigates to `/search`, so `returnFocus` is withdrawn in the same render and focus is never sent to the hidden Explore screen. The overlay also skips restoration when the ref is unmounted (`null`). |

### 10.2 Regression coverage (new)

- **Mobile `search-results.test.tsx` (+8):**
  - Distance to a no-coordinate campus → `sort=relevance`, only one distance request.
  - Distance to another coordinate campus → kept.
  - Removal through "Any campus" and through the chip → relevance.
  - Populated → refresh `404`.
  - Populated → next page `404`.
  - Populated → in-flight page 2 resolving after the `404`. Each asserts no rows, counts, footer, end-of-list, availability or earlier-results notice, and no further page request.
  - Transient offline refresh still keeps earlier results.
  - Focus returns to the surviving Filters trigger after Apply and after Cancel.
  - Verified fail-before: with the override and reconciliation temporarily neutralised, `4` of these tests failed; restored, all pass.
- **Mobile `search-filter-sheet.test.tsx` (+5):**
  - 20th amenity allowed, 21st disabled and inert, all 20 removable, deselect → another selectable, 22nd disabled again, Apply sends exactly 20.
  - A committed 20-amenity set stays intact.
  - Filter and sort sheets return focus to the trigger's own native handle.
  - No restoration to an unmounted trigger.
- **Mobile `discovery-search.test.ts` (+7):**
  - Exact 119 + 📍 reproduction (query and route params).
  - Complete emoji at the boundary.
  - Unpaired high/low, reversed and doubled surrogates byte-identical to `URLSearchParams`.
  - ASCII and Unicode names unchanged.
  - `reconcileDistanceSort` truth table.
- **Mobile `guest-navigation-and-hero.test.tsx` (+4):** no shrink props on quick-filter or tab labels at font scale 1 and 2, all five tabs present, two-column growing cards at scale 2, single-row default at scale 1.
- **Web `native-discovery-parity.test.ts` (+9):** Unicode cases, with neither platform throwing and identical query strings and normalisation:
  - 119 + 📍
  - 118 + 📍
  - 112 + ZWJ family (complete at 120 units)
  - unpaired high
  - unpaired low
  - reversed pair
  - two lone lows
  - ASCII
  - mixed Latin/Devanagari/emoji

### 10.3 Verification runs (this cycle)

| Check | Result |
| --- | --- |
| Mobile `npm test` (complete pass) | **`287` passed across `29` suites** (previous `263`/`29`; `+24`). |
| Mobile `typecheck`, `lint --max-warnings 0` | Pass. |
| Mobile Prettier on `app`, `src`, `../discovery-search.ts`; root `format:check` | Pass. The mobile-local `prettier --check .` still aborts on the git-ignored `.expo/gradle` cache (as in §7). |
| Web `vitest run` (complete pass; shared serialisation changed) | **`282` passed across `34` files** (previous `273`/`34`; `+9`). Parity file **`33`/`33`** (`24` previous + `9` Unicode). |
| Web `typecheck`, `lint`, `build` | Pass. |
| `git diff --check` | Clean. |
| API suites | Not rerun: no backend change. The accepted `16` contract queries remain valid; the only shared-serialisation change affects strings with unpaired surrogates, which previously threw. |

### 10.4 Affected device re-checks

**Infrastructure:**

- Docker containers `dormiostay-postgres-1` and `dormiostay-redis-1` were restarted.
- The repository API ran read-only against `dormiostay_t03_test_t24` on loopback HTTP `:8445`, with the same process-local configuration as §8.3.
- A local TLS proxy on `https://localhost:8443` (same dev CA, verification on) forwarded every request unchanged, except in two labelled deterministic modes:
  - `disabled`: every `/api/v1/properties` request returns `404`.
  - `amenities22`: `/api/v1/amenities` returns 22 synthetic **test** amenities.
- Fresh Metro was started on `8082` with the development variant.
- Devices: iPhone 18 Pro simulator (iOS dev client, XCUITest harness) and Pixel 8 Pro emulator (Android dev client, `uiautomator`).

**Database:** the proxy log shows only `GET` requests (`100`). No database mutation, fixture, migration or grant was made.

| Check | iOS | Android |
| --- | --- | --- |
| Distance → campus without coordinates (real data: "Sikkim Govt College 3d8c1c" has coordinates, "ICFAI University Sikkim" has none) | Pass: Distance selected with Govt College; Apply with ICFAI gave "Sort, currently Most Relevant", no "Some filters were not accepted" | Pass (same labels, no 422 card) |
| Distance → campus chip removed / "Any campus" | Pass / Pass | Pass (chip) |
| Disabled after success (real populated result, then proxy `disabled`, then Refresh) | Pass: "Public search is not enabled yet" + "Return to Explore". No card, "1 stay", end-of-list, "Currently full" or earlier-results notice | Pass (same assertions) |
| 21-amenity limit (deterministic `amenities22` test catalog) | Pass: after 20 selections "Test amenity 21" is not enabled and the limit note is shown. Deselecting 03 enabled 21; after selecting it, 22 was disabled. Apply produced exactly `20` amenity chips. The API then answered `422 INVALID_AMENITY` because the synthetic IDs are not in the catalog (confirmed with `curl`: 1, 20 or 21 synthetic IDs → `422`; the 11 real amenities → `200`). This is expected and is not evidence about the limit. | Not re-run (selection logic is platform-independent and covered by Jest) |
| Default text size: quick filters and tabs | iOS `large`: single row of four 84 pt cards; five tabs, all ≥ 48 pt and on screen; text-clipped audit `0` | Font scale 1.0: single row of four 96×84 dp cards; all five tabs on screen |
| Enlarged text: quick filters and tabs | `accessibility-extra-large` (cold start): cards wrap 2×2 (177 pt wide, 87–124 pt tall) with whole-word labels ("Near / Campus", "Up to / ₹8,000"). Tab labels are full size (tabs 69–75 pt tall). Explore–Notifications are on screen; Profile is reached by the existing horizontal tab scroller. Text-clipped audit `0`. | Font scale 2.0 (cold start): cards wrap 2×2 (200 dp wide, 84–102 dp tall). All five tabs are on screen and ≥ 66 dp tall. No shrunken labels. |
| Sheets | Filter Cancel and Sort Close return to hittable triggers; background controls are not hittable while a sheet is open | Android Back closed the filter sheet without applying; the Filters trigger and results remained |

**Not verified on device:** where accessibility focus actually lands. XCUITest and `uiautomator` cannot read VoiceOver/TalkBack focus. Focus restoration is verified at unit level, against the trigger's native handle, and is added to the §8.9 manual checklist. No spoken output is claimed. Physical-device performance remains unmeasured.

**Restored:** simulator text size `large`; emulator font scale `1.0`; proxy mode `pass`.

**Left running (my processes):** Metro `8082`, the API on `:8445`, the TLS proxy on `:8443`, the simulator, the emulator and the Docker containers. Screenshots and logs are in the session scratchpad. Harness additions (`testR1Home` … `testR6Sheets`) are in git-ignored `apps/mobile/.expo/t25m-runtime/`.

### 10.6 Final search-state corrections (second Astra review)

Candidate before this step: payload `d71060176f2873d085b5fac318a4666aee1b3beb27e0309ac89c55d4e4252aeb`, report `fab2852efe317208f5cd456da8cf21113a245eafcfa27b9aff188d6babc231c1`. Its per-file manifest was preserved before editing, outside the payload, at git-ignored `apps/mobile/.expo/t25m-runtime/manifest-d71060176f28.txt` (SHA-256 `d71060176f2873d085b5fac318a4666aee1b3beb27e0309ac89c55d4e4252aeb`). Only these two state-management corrections were made.

**Finding 7: Distance on direct and restored routes.**

- **Root cause:** `reconcileDistanceSort` ran only inside `commit()`. The screen built its query from `parseSearchRouteParams(route)` directly. A first render, deep link or restored route with `institution_id` + `sort=distance` therefore sent Distance for a campus without coordinates, and FastAPI returned `422`. While the catalog was loading the helper also answered "supported", so Distance was sent before support was known.
- **Correction:** one effective-state boundary in `search.tsx`: `filters = reconcileDistanceSort(parsed.params, institutions.data)`. The query key, outgoing request, visible sort label, chips and sheets all use it.
- **Shared helper:** a new tri-state `distanceSortSupport` (`supported` / `unsupported` / `unknown`, in `apps/discovery-search.ts`) is the single rule. `reconcileDistanceSort` now uses it, and `campusSupportsDistanceSort` was removed (it had no other callers).
- **Route sync:** when the effective state differs from the route, one `router.setParams` writes it back. The reconciled route then matches, so no loop is possible. Catalog loads and refreshes flow through the same memo.
- **Unknown support:** the query is deferred with the new `usePropertySearchResults(…, { enabled })` option, and the "Loading stays" skeleton is shown. Refresh and pull-to-refresh reload the catalog instead, because `refetch()` ignores `enabled`.
- **Catalog failure:** "Campus details could not load" offers "Retry loading campus" and an explicit "Sort by relevance instead". No Distance request is made.

**Finding 8: the disabled state did not survive retries.**

- **Root cause:** the previous correction derived "disabled" from the query's *current* error. Refresh's `setQueryData` (trim to page 1) resets the query to `success` with no error, which revealed the pre-404 rows. A later offline failure then showed them as "earlier results".
- **Correction:** a per-QueryClient discovery gate in `public-discovery-api.ts`, driven only by network outcomes inside the results `queryFn`.
  - Each page request gets an increasing sequence number.
  - A confirmed `404` from a request newer than the last success latches "disabled", and records that sequence. It also marks other filter sets' cached results stale (`invalidateQueries`, `refetchType: 'none'`).
  - Only a success from a request started after the `404` releases the latch.
  - Pages are tagged with their request sequence. A page fetched at or before the latest `404` is never shown, so `setQueryData`, cleared errors, late page responses and other filter sets' cache cannot restore pre-404 content.
  - The results query sets `structuralSharing: false`, so cached pages keep the identity of the fetched objects.
- **Display (`search.tsx`):**
  - Cached rows, count, pagination and footer are shown only when no `404` error is current, the latch is clear and every page is newer than the latest `404`.
  - While latched without an error (for example, a refresh is pending), the disabled card is shown. With a later offline or 5xx failure, the offline or error card is shown, still without rows.
  - The ordinary stale-results behaviour is unchanged when no `404` preceded.
  - Recovery is not blocked: any post-404 success displays only the newly fetched pages.

**Regression coverage (`search-results.test.tsx`, +13, real TanStack Query cache):** the master-data mock is now a reactive store, so the catalog can move from loading to loaded or failed. Every test asserts the actual outgoing `/properties` requests.

- **Distance (+8):**
  - Direct route, campus with coordinates: exactly one Distance request, route untouched.
  - Without coordinates: one relevance request, route corrected once.
  - Campus missing from the catalog: relevance.
  - Catalog loading, then a campus with or without coordinates: no request while unknown, pull-to-refresh reloads only the catalog, then exactly one correct request.
  - Catalog failure: no request; Retry calls the catalog; the fallback sends relevance.
  - Restored route on a mounted screen: never Distance.
  - Catalog refresh that drops coordinates: moves to relevance.
- **Disabled boundary (+5):**
  - Success → 404 → refresh pending.
  - Success → 404 → offline, then Try again.
  - Success → 404 → recovery: only the recovered rows.
  - Late page 2 plus further refreshes.
  - Filter change back to a set cached before the 404: hidden until its fresh response.
- **Fail-before:**
  - Finding 7: with the boundary neutralised (route params used directly, no deferral), `7` of the `8` Distance tests fail. The supported-route test passes either way, as expected.
  - Finding 8: with only the gate neutralised (the previous cycle's error-only rule), `4` of the `5` boundary tests fail. The recovery test passes either way: it guards against a permanent disabled state rather than reproducing the defect. All earlier `404` tests pass in both states.

**Verification:**

| Check | Result |
| --- | --- |
| Mobile `npm test` (complete) | **`300` passed across `29` suites** (previous `287`; `+13`) |
| Mobile `typecheck`, `lint --max-warnings 0`, Prettier | Pass |
| Web parity (shared module changed; query serialisation untouched) | **`33`/`33`**; Web `typecheck` and `lint` pass |
| Root `format:check`, `git diff --check` | Pass, clean |
| API suites, Web build/full suite | Not rerun (unaffected) |

**Targeted device check (iOS simulator, real populated data plus a deterministic local `404`):**

- **Sequence:** a populated result, then a refresh returning `404`, then a second refresh (disabled card, no leak), then the proxy stopped so the refresh fails offline. The offline card was shown with **no** cached card, count, end-of-list, availability or earlier-results notice. Restoring the normal API and pressing Try again showed the fresh result.
- **Stale Metro finding:** the first attempt at this check showed the old leak. Its cause was the long-running local Metro on `8082`, which had stopped delivering edits: a temporary on-screen probe never appeared. The app was therefore running the previous cycle's code. After restarting that Metro with `--clear`, the same sequence passed. The probe and its instrumentation were removed; the restored files are byte-identical to the verified versions. Earlier device evidence was gathered on a Metro started after that cycle's edits and is unaffected.
- **Not checkable on device:** direct-route Distance. `/search` is not in the deep-link allowlist (§8.6), so Jest covers it.

**Runtime after the check:**

- The test proxy and the loopback `:8445` API instance are stopped.
- The repository API again listens directly on `https://localhost:8443`, with the §8.3 configuration.
- Metro (`8082`, restarted), the simulator, the emulator and the containers are still running. They are my processes.

### 10.7 Concurrent responses and Distance request execution

The candidate entering this correction had payload SHA-256 `96142ad21c721e80158e093a4d97f4086773d47ad4821b31d68990606058a46a` and report SHA-256 `f4a4beeab481dcaeb4d757f5e0e3efaf1ea9f68d99364c45fa97fb38eb3ddd5c`. Before editing, the implementation engineer verified each §11 entry and saved the manifest in the ignored runtime directory at `apps/mobile/.expo/t25m-runtime/manifest-96142ad21c72.txt`.

| Invariant | Implementation and observed result |
| --- | --- |
| Discovery recovers only from a validated, live request started after the disabling event. | `public-discovery-api.ts` captures the highest issued sequence when an authoritative 404 arrives. That cutoff controls both recovery and page visibility. Aborted responses cannot update the gate. The ordering rule ignores a 404 older than an authoritative success. A second disabling response advances the cutoff. |
| Page provenance survives cache operations. | The gate lives with the QueryClient. Validated pages keep their request identity through disabled structural sharing. Pages below or at the cutoff count as stale on remount, even after a cache write. Two concurrent filters exercised a late success, a cache rewrite, remount, then validated recovery. Separate tests exercised obsolete 404, second 404, aborted and malformed recovery responses. Earlier transient-error coverage passed. |
| Unknown Distance support suspends the entire results operation. | `search.tsx` hides cached rows, counts and pagination. It checks the committed eligible filter set when an imperative handler runs. The results hook detaches from the Distance query and uses a disabled query without a fetch function while waiting. A forced multi-page refetch was aborted after page 1 started and sent no subsequent page. Catalog retry and relevance fallback remain available. |
| Resolution resumes the correct query. | With a populated Distance cache, queued end-of-list, queued refresh, current end-of-list and retained error retry issued no results requests while pending. Positive resolution resumed Distance pagination. Negative resolution issued relevance page 1 followed by relevance page 2. Tests checked actual outgoing paths and visible rows. |

**Fail-before evidence.** Against the unchanged implementation, five of seven initial regression cases failed. Both cached-Distance resolution cases recorded extra Distance requests while pending. An overlapping success exposed its page after the first 404, a second 404 failed to exclude the other outstanding response, and an aborted success reopened discovery. The final suite includes nine new cases. Test ordering uses controlled promise settlement and real TanStack Query observers and caches.

**Current implementation verification.** Search Results and public discovery API tests passed 45/45. The complete Mobile suite passed 309/309 across 29 suites. Mobile TypeScript, ESLint with zero warnings, source formatting, root formatting and whitespace checks passed. The full Jest run emitted React test scheduling warnings. Shared search code was unchanged. Web/native parity 33/33, the Web build and full suite, and simulator/emulator results are prior evidence. No API, database or device run was performed in this cycle.

**Readiness.** See the T-25M entry in the Operational Readiness Checklist. The 22 mandatory CI invocations and 42 distinct integration identities are preserved. The implementation handoff preceded the decisions recorded below.

### 10.5 Remaining manual release requirements

The owner deferred §8.9 spoken output and actual focus verification on VoiceOver and TalkBack, together with physical-device performance checks, to mandatory pre-release device testing. Each remains OPEN.

### 10.8 Independent acceptance and owner release-gate decision

Claude independently approved the 28-file candidate with payload SHA-256 `9901ade81c9be287475cc9ecaf75afc71fff57bdddb01b7ace832ee297b22c46` and report SHA-256 `c0edfa621fdccded1b4cfcdf7bf973ebac13f438d3965248249d4441a9cd4878`. Both fingerprints were verified before the publication documentation edits.

Accepted evidence includes 309/309 Mobile tests across 29 suites, 45/45 independent focused tests and 33/33 Web/native parity tests from the preceding revision with unchanged shared code. Android and iOS development-build checks covered populated pagination, image handling and scroll restoration. The temporary database fixtures were removed and the database state restored (§8.8). These are pre-publication results. The PR workflow supplies final-revision CI evidence.

The owner approved the functional V6 native UI and deferred major premium UI refinement to separate future work. VoiceOver and TalkBack spoken output, actual screen-reader focus restoration and physical-device performance are **OPEN** and explicitly deferred to mandatory pre-release physical-device verification. The §8.9 checklist remains in force. Controlled PR publication is authorized. Merge, hosted activation and `AUTH-02` still require separate owner authorization.

## 11. Exact Changed-File Manifest & SHA-256 Fingerprints

`28` payload files relative to `cb583ccf02461dfb07f02127ed2047cafe39ea17` (`15` modified, `13` added; excluding `docs/T-25M Verification Report.md` and preserved `Icon\r`), hashed in byte-wise lexicographical path order (`sha256sum` format `<hex>  <path>\n`):

```text
d0ffe205f871e28efdc2495fe4135bc8f8288eb2a7f072df19c28bc873aab548  apps/discovery-search.ts
ffb0f2c256c9631a00e83a8a411c6e292deb05d706112c057351338e49e31537  apps/mobile/app/_layout.tsx
688c0ddf7858ba983cb68c27809d46ba485287e74c5cba8ba2bb71195ad628ff  apps/mobile/app/index.tsx
916bd5af5fd597628e969c2f643668f24892d51adee8a656abb4d18b7fdc4cb3  apps/mobile/app/properties/[slug].tsx
c8db35d427ffcf4a40841f26327111c492ed816fc62943a88ee2dd79de94efce  apps/mobile/app/search.tsx
7656f752cffddf95e0d9a642494de8fb3d1f944607bd5cea3f7a1f8361ea301f  apps/mobile/app/tenant/_layout.tsx
865ab178a4aca1c9be9a9b328ef65fe68fd808c9c861248538773d832f5cd8c4  apps/mobile/app/tenant/index.tsx
defa44db4045842bc171619e404073bb1b6199fa7cf0da2969cf13135f486964  apps/mobile/src/__tests__/discovery-search.test.ts
51bc7287d0560943b4d82a4c150326ce2ea2d98efa34f0be80a847c1e1053094  apps/mobile/src/__tests__/guest-navigation-and-hero.test.tsx
4fd67858701f23de15aa9beb0df92d0fde369aa5725e29be03fedf2e01d4d03b  apps/mobile/src/__tests__/public-discovery-api.test.ts
abafd55a5e8970e9b25dfb6c5cb986b1c0ef1cf21e8a5c1634100315fb44f4ad  apps/mobile/src/__tests__/public-property-card.test.tsx
c9790120b73dd84e45c9a065716dd7cde58efb4f8b40aa4b1cee0b2a2e6c2332  apps/mobile/src/__tests__/search-filter-sheet.test.tsx
f2235ac72b4a8be93147e37a96d78f8b11f83c293f977ad07377bcedf749eb93  apps/mobile/src/__tests__/search-results.test.tsx
41ae778f395ec6f3de4688032980f5c6b2e46d82f65f167169ce1d73116de5d6  apps/mobile/src/components/bottom-tab-bar.tsx
bf42d2d556e2ab09928c471c42011991361e0cab6c9c03d8e6803e24e36fa9f6  apps/mobile/src/components/explore-home.tsx
d97dad6a850fda1ef574b5d7401c211f577380455206ee40cca91698f3ab6ca2  apps/mobile/src/components/handpicked-section.tsx
68d1650795e7dd4789d02f1c3ff267b6678e7b83533d7db121e3dfd514ac50da  apps/mobile/src/components/home-hero.tsx
8622c5a7b939fceefb48a773bed71109883203c72c589de091135c9b93592ab7  apps/mobile/src/components/overlay.tsx
9f4ca43d2cc6edba1a338f6e91c7aeee57959d5503e1ba6fb9a0f2642b0588d4  apps/mobile/src/components/public-property-card.tsx
48e4a8ff84d05ed7c67c998bb85e8dcc824782a43fcf42773eabd6a3d9e04876  apps/mobile/src/components/quick-filter-cards.tsx
119df1e8e72c5afe2d8c011c69f275fc851b144b52f2d7d88a8c4f7a936be979  apps/mobile/src/components/search-filter-sheet.tsx
c328c4b767940d1011d625944cfa70eaf5ddef186f03e2d7fa09fbdde90d7eef  apps/mobile/src/components/search-modal.tsx
6634e776adef3992239f07324fec8492023f83175dcfbcdeeab99e2906cdd841  apps/mobile/src/components/search-sort-sheet.tsx
5b01a47e4bc6a200c5e2ec3e3ef3fcdf7ee3840383480a9fe32fa10ac6e3dff2  apps/mobile/src/components/stay-categories-section.tsx
147b02df9231e22fa09084c209a248039333a9695b7d0204810ee37381086adc  apps/mobile/src/hooks/use-save-attempt.tsx
3a25036ec7e67e6e0c84cfed9d9200f81adbd4e9d6dd76ff15930f60c2e3009a  apps/mobile/src/lib/public-discovery-api.ts
9a576ead859526feaf60dff3243ce2da82f096dcc4551afacbd3d2b87264011f  apps/web/src/lib/native-discovery-parity.test.ts
08ce42d0034ece8d02151c557c7532029a5bea0914503fecb272bdb37ee75d40  docs/Operational Readiness Checklist.md
```

Combined payload SHA-256 (of the block above): `98f66521ed1cabf48b956e3ec15bdeb76c8f73bcc81d03dfa6346ea5e8981d20`.

Earlier candidates:

- `96142ad21c721e80158e093a4d97f4086773d47ad4821b31d68990606058a46a` (after §10.6).

- `d71060176f2873d085b5fac318a4666aee1b3beb27e0309ac89c55d4e4252aeb` (after §10.1–10.5).
- `4a94bfae2fe31cf68e3d3f9dbb52393db79d96da088759fae2b8304f8a52f12d` (before §10).

**Historical delta from `d710…` to `9614…` (§10.6):** exactly these five payload files changed, and no file was added or removed:

- `apps/discovery-search.ts`
- `apps/mobile/app/search.tsx`
- `apps/mobile/src/lib/public-discovery-api.ts`
- `apps/mobile/src/__tests__/search-results.test.tsx`
- `docs/Operational Readiness Checklist.md`

The other `23` hashes are identical to the preserved manifest.

**Implementation delta from `9614…` to the accepted candidate (§10.7).** The path set is identical. Four payload files changed and the other 24 per-file hashes match the saved manifest.

- `apps/mobile/app/search.tsx`
- `apps/mobile/src/__tests__/search-results.test.tsx`
- `apps/mobile/src/lib/public-discovery-api.ts`
- `docs/Operational Readiness Checklist.md`

**Publication delta.** Only this report and `docs/Operational Readiness Checklist.md` changed after independent acceptance. The other 27 payload hashes and all 28 paths match the accepted manifest.

This report is hashed separately; its SHA-256 is given in the handoff.
