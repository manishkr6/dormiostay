# T-26 Verification Report — Interactive Web Map and Viewport Discovery

_Branch `feat/t26-interactive-web-map` from verified `main` `3ecf9b4f35df583ba6da7ccaa5dfcc538dfa53e1`. Working tree only: nothing staged, committed or pushed._

**Status: local implementation complete, including the owner-authorized `bbox` search extension (§3, §13).** Not yet complete as a ticket. Outstanding: live Geoapify style, tile, attribution and hosted worker verification (§5); independent review; CI on the PR revision; owner visual approval; and hosted `OPS-05` LCP (§9).

## 1. Starting checkpoint

| Check | Result |
| --- | --- |
| `origin/main` and local `main` | Both `3ecf9b4f35df583ba6da7ccaa5dfcc538dfa53e1` (PR #45 merge), after `git fetch` |
| Working tree at start | Clean except the preserved untracked `Icon\r` |
| Worktrees | `dormiostay` (main) and `dormiostay-frontend` (`feature/frontend-v6-welcome`, prunable) both preserved; no worktree created |
| Branch | `feat/t26-interactive-web-map` created from verified `main` (owner-authorized) |
| Historical branches, Docker resources | Untouched |
| Post-merge CI baseline (owner-supplied) | API 817 passed / 47 skipped; Web 282/34 files; Mobile 309/29 suites; Alembic head `0009_public_listing_owner_set` |

## 2. Reuse classification

| Existing asset | Classification | Use in T-26 |
| --- | --- | --- |
| `maplibre-gl` 6.22.0 (already a Web dependency) | Reuse | Only map library. No dependency added or changed |
| T-21 `PropertyLocationMap` (owner wizard) | Reuse pattern; loader fixed | Dynamic import and `VITE_GEOAPIFY_MAP_KEY` handling reused. Its bare `import('maplibre-gl')` could not load MapLibre's worker; reproduced and fixed by reusing `loadMapLibre()` (§6.4, §13.5) |
| Geoapify `osm-bright` browser style URL | Reuse | Same documented style URL and browser-only key |
| T-21 attribution "© Geoapify · © OpenStreetMap contributors" | Adapt | Missing "Powered by Geoapify" and OpenMapTiles. T-26 shows all three required credits, non-compact, on every layout |
| T-24 `GET /api/v1/properties` and `PublicPropertySearchLocation` | Reuse | Only source of map data: `location.public_latitude`, `public_longitude` and `is_exact_location` |
| T-24 search endpoint, service and repository | Extended (owner-authorized) | Optional `bbox` on the same endpoint, service and repository query; no new endpoint or service (§3) |
| `apps/discovery-search.ts` (T-25M shared module) | Reuse, unchanged | `distanceSortSupport`, `reconcileDistanceSort` and `describeAvailability` are now imported by Web |
| T-25 `SearchResultsPage`, filters, URL state and pagination | Adapt | Same banner, search panel, filters, chips, sort and pagination. Adds the split layout, map, sync and area state |
| T-25 `PublicPropertyCard` | Reuse, unchanged | Wrapped by `MapSyncCard`. Availability rules are unchanged |
| T-25 `usePublicPropertySearch` | Superseded on `/search` only | Replaced by `useGuardedPropertySearch` (§7). Homepage rails still use the original hook |
| `SearchFilterBottomSheet` | Reuse | Mobile filters as before. Desktop split mode uses it in place of the 280 px sidebar ("filters top", Frontend Spec B2) |
| Design tokens and brand | Reuse | `primary-900` `#312E81`, `primary-600` `#6D4AFF`, canvas and surface tokens. No new colours. Wordmark untouched |

## 3. Viewport-search contract (owner-authorized extension)

**Original finding (earlier in this session).** The accepted T-24 API had no geographic filter, and FastAPI ignores unknown query parameters. A client-only "Search this area" would therefore have shown unconstrained results as an area search. The Web client shipped behind `VIEWPORT_SEARCH_API_SUPPORTED = false` and the owner was asked to authorize the extension. The owner then authorized it on the existing endpoint, with no new endpoint, service, migration or grant.

**Implemented contract:** `GET /api/v1/properties?…&bbox=west,south,east,north`.

| Layer | Change |
| --- | --- |
| Route `public_properties.py` | Optional `bbox: str` (`max_length=100`, documented in OpenAPI), passed into the existing `PublicPropertySearchQuery`; the existing `ValidationError` → `422 VALIDATION_ERROR` mapping applies |
| Schema `property.py` | `SearchBoundingBox.parse`: exactly 4 comma-separated decimals (`^-?\d{1,3}(\.\d{1,10})?$`, which rules out exponents, hex, `nan` and `inf`), all finite. Requires `-90 ≤ south < north ≤ 90`, longitudes within `[-180, 180]` and `west ≠ east`. Rejects `west > east` (antimeridian) and spans over `MAX_SEARCH_BBOX_SPAN_DEGREES = 5` on either axis. Never clamps or repairs. These are the same rules as Web `parseBbox` / `validateBounds` |
| Service | Passes `(west, south, east, north)` to the existing repository call |
| Repository `search_public_properties` | `bbox` forces the existing inner `ppl_lat` lateral over the security-barrier view `public_property_locations`. It adds inclusive `public_latitude BETWEEN south AND north` and `public_longitude BETWEEN west AND east` inside the candidates CTE, so before `count(*)`, sorting and `OFFSET/LIMIT`. Private `property_locations` coordinates are never read |

**Semantics:**

- The area intersects every existing filter: location, location query, institution, rent, sharing, availability (same room), gender, all-of amenities and verified.
- Sorts, the `prop_id` tie-breaker, distance (from public coordinates) and `page_size = 12` are unchanged.
- Listings without a public location appear in ordinary search but never match an area.
- Without `bbox` the generated query is unchanged.
- The response shape is unchanged, so native clients (which never send `bbox`) are unaffected.

**Differences from the earlier proposal:**

- The optional `applied_bbox` echo was **not** added. The owner required unchanged API behaviour, and the response shape is shared with native.
- Mixed-deployment risk: if a new Web build reached users before the API, an old API would ignore `bbox`. Deploy the API first, or together with the Web build (Render deploys both from `main`). The client kill switch is `VIEWPORT_SEARCH_API_SUPPORTED`.
- No index change was needed: the measured cost is within the T-24 budget (§13.2).

**Web.**

- `VIEWPORT_SEARCH_API_SUPPORTED = true`. Setting it to `false` hides the action and ignores URL areas.
- With the flag on, an unparseable URL `bbox` produces the explicit `invalid-bounds` state ("Remove map area") and **no request**. It no longer silently runs an unrestricted search.

## 4. Map architecture

| Module | Role |
| --- | --- |
| `lib/map/map-bounds.ts` | Bounds validation, viewport normalization (wrapped longitudes, outward 5-decimal rounding, antimeridian and oversize rejection), `bbox` URL serialization, API capability flag |
| `lib/map/map-features.ts` | Public-coordinate projection; price labels and accessible labels; deterministic screen-space grouping into `property`, `cluster` or `stack` (coincident) with keys derived from property ids and a merge pass so group centroids never overlap; coverage text |
| `lib/map/map-selection.ts` | One committed `selectedId` and a separate transient `hover` (source-scoped); `reconcile` clears ineligible ids |
| `lib/map/guarded-search.ts` | Single request-eligibility boundary and the discovery-disabled latch (§7) |
| `lib/map/map-config.ts` | Browser key and style URL, required attribution, WebGL detection, reduced-motion check, development-only fixture style override (ignored when `import.meta.env.PROD`) |
| `lib/map/load-maplibre.ts` | Lazy `import('maplibre-gl')` plus `setWorkerUrl()` for the hashed worker asset (§6.4) |
| `components/map/SearchMapPanel.tsx` | Eager, small. Missing key, no WebGL, chunk/style/timeout failure (with user-triggered retry only) and degraded tiles; "Search this area"; coincident-stay chooser; accessible preview |
| `components/map/PropertyMapCanvas.tsx` (+ CSS) | **Lazy chunk** that owns the MapLibre instance |
| `pages/public/SearchResultsPage.tsx` | Desktop List / List-and-map toggle; mobile floating "Show map" and "Show list"; `MapSyncCard` wrapper |

`PropertyMapCanvas` details:

- One map per mount. It starts only once its container has a non-zero size (`ResizeObserver`) and resizes on later size changes.
- 20 s style-load timeout.
- Markers are diffed by stable key and never recreated on hover or selection.
- It refits only when a new committed result set arrives (`fitKey`), never on selection or movement.
- Cleanup removes markers, listeners, timers and the map (Strict Mode safe).

**Lazy loading.**

- MapLibre JS (304 kB gzip), its CSS (10 kB gzip) and its worker (151 kB gzip) are separate chunks that load only when a map is displayed. The mobile default list view never requests them; the Lighthouse network logs in §9 show no map requests during load.
- The canvas chunk is 2.3 kB gzip.
- The `/search` route chunk is 16.2 kB gzip. No main-branch baseline build was made, to avoid creating another project copy.

**Coverage honesty.** Markers represent only the loaded result page. A persistent line on the map states, for example: "Map shows 11 stays from page 1 of 2 (14 stays match in total). 1 without a public map location is listed only."

## 5. Provider configuration and limitations

- Only the restricted browser key `VITE_GEOAPIFY_MAP_KEY` is read. The bundle was scanned for `GEOAPIFY_API_KEY`, `DATABASE_URL` and `CSRF_SECRET`: none present.
- If the key is missing, the panel shows "Map unavailable … not configured in this environment" and MapLibre is never loaded (test-verified).
- **No live provider call was made.** Every map rendering used a local fixture style (blank background plus a coordinate grid, attribution "Local fixture style — not provider tiles"). The screenshots therefore are **not** evidence of Geoapify integration.
- The dev-only `VITE_MAP_FIXTURE_STYLE_URL` is now read through an explicit `DEV`-guarded map environment. A production build with it set contains no fixture path, only `VITE_MAP_FIXTURE_STYLE_URL: void 0`, and the `PROD` guard also returns `null`. Previously the whole `import.meta.env` object, including that value, was inlined (inert, but present).
- **Render:** `render.yaml` rewrites `/*` to `/index.html`. A request for a worker file that was never emitted therefore returns `200 text/html`, which is exactly the wizard failure reproduced locally (§13.5). The hashed worker is a real static file and should be served directly. Its hosted MIME type (`.mjs` as JavaScript, with `nosniff`) remains a post-deploy check.
- **Remaining:** hosted domain-restricted browser key, live style and tile load, attribution rendering with real Geoapify sources, hosted `.mjs` worker delivery and MIME type, and quota/401/429 behaviour. No live Geoapify call, key, dashboard or hosted change was made.

## 6. Privacy and map data

1. Markers are built solely from the public search response's `location.public_latitude` / `public_longitude`. No owner, private-address, exact-coordinate or moderation endpoint is called.
2. Items with missing, non-numeric, non-finite or out-of-range public coordinates stay in the list ("No public map location") and receive no marker. A test injects private-looking fields and verifies they are ignored.
3. Approximate locations (`is_exact_location: false`) say so in the marker label ("approximate location") and the preview ("Approximate location shown").
4. **MapLibre worker defect (fixed in T-26 and the T-21 wizard).** MapLibre 6 builds its worker URL at runtime (`new URL(\`./${name}\`, import.meta.url)`), which Vite cannot detect.
   - In real Chrome the T-26 map first failed with "Worker failed to load" (dev `node_modules/.vite/deps/maplibre-gl-worker.mjs` 404), and the production build emitted no worker file at all. The T-26 fallback notice was shown correctly.
   - `loadMapLibre()` imports `maplibre-gl/dist/maplibre-gl-worker.mjs?url` (self-contained, emitted as a hashed asset) and calls `setWorkerUrl`. The map then rendered in both dev and production builds.
   - **The owner wizard defect was reproduced and fixed** (§13.5). It now calls `loadMapLibre()`: a one-line import change, with the manual pin fallback and owner privacy behaviour unchanged.
5. Distance text is the server's straight-line label. The client performs no distance calculation.

## 7. Request lifecycle invariants

Every entry point — initial route, filters, chips, sort, pagination, "Search this area", Back/Forward, refresh, retry — only changes the URL.

- The URL is parsed once.
- `deriveSearchRequest` decides eligibility.
- `useGuardedPropertySearch` alone issues the request.
- The list and the map render from the same returned view.

| Invariant | Mechanism | Evidence |
| --- | --- | --- |
| Distance waits while campus support is unknown | `pending-campus`: the query is disabled. If the catalogue fails: error with retry, still no request | Unit test; page test proves 0 `/properties` requests until institutions resolve |
| Unsupported campus distance | Reconciled to relevance and the URL replaced (shared T-25M rule) | Unit test |
| Invalid or incomplete bounds never sent | Invalid URL `bbox` → `invalid-bounds` (no request, "Remove map area"); capability kill switch; API also rejects with 422 | Unit and page tests; real browser: 4 invalid URLs issued 0 requests (§13.3) |
| Old viewport or page responses cannot overwrite newer ones | Per-key queries; abandoned fetches are aborted | Hook test: page 1 aborted, then resolved late with no effect |
| Repeated clicks | Identical commits produce an identical URL and key; "Search this area" disappears once committed and is disabled while fetching; retry deduplicated | Hook and page tests |
| Discovery-disabled `404` cannot be bypassed | A per-QueryClient latch records the **issue sequence** of the newest `404`. Only data from a request issued later is displayable. Cached pages are invalidated (`refetchType: 'none'`), so revisits re-request. A later transient failure keeps "disabled". Markers derive only from displayable data | Hook tests: cached revisit, 503 after 404, older request succeeding after the 404, newer success restoring; page test: no map or markers when disabled |
| Ordinary errors | Existing T-25 `ErrorState` with retry. Map failures never become page errors | Page tests |

## 8. Map and list synchronization

- Card hover or focus produces a transient marker highlight; it never opens the preview.
- A marker click, the "Show on map" button or a stay chosen from a coincident stack commits **one** `selectedId`. That raises the marker (`aria-pressed`), rings the card, scrolls the card into view in split mode and opens a non-modal preview.
- The preview shows the name, area, approximate flag, server distance label, real rent, the accepted availability badge and a "View details" link. Full details remain T-27.
- On marker activation focus moves to the preview. Escape or Close returns focus to the marker.
- Map movement keeps the selection. New authoritative results clear it if the property is gone; disabled and error states clear it.
- Coincident public coordinates form a stack whose count is the number of listings. Activating it opens a list of those stays.
- Separable clusters zoom to their members.
- **Alternatives to gestures:** every card's "Show on map" button, keyboard-focusable marker buttons, zoom buttons and MapLibre keyboard pan/zoom. List and map controls are hidden when the map is unavailable.

## 9. Accessibility, performance and test results

**Automated (final candidate before the acceptance corrections; current totals are in §14.6):**

- Web: **320 passed in 37 files**. That is 282/34 baseline plus 38 new: `map-core` 17, `guarded-search` 5, `SearchResultsMap` 16. The wizard map test was extended (worker registered before map construction). ESLint `--max-warnings 0`, `tsc --noEmit`, the production build and root Prettier `format:check` all pass; `git diff --check` is clean.
- API (complete): `ruff check`, `ruff format --check` and `mypy app` (73 files) pass. `pytest`: **819 passed, 48 skipped**. The skips are the opt-in PostgreSQL/Redis modules (`T06_POSTGRES_TEST` unset); the T-24 module ran for real in §13.2. New unit file `tests/unit/test_t26_viewport_bbox.py` has 2 tests: a 20-case invalid matrix (schema and HTTP), proof that invalid input never reaches the repository, valid edges, the no-`bbox` path and OpenAPI.
- Mobile was not run: no Mobile or shared-module (`apps/discovery-search.ts`) source changed. Native builds its own query strings without `bbox`, so the optional parameter is compatible.

**Real-browser checks** (Chrome 158 headless with SwiftShader WebGL, deterministic fixture API, local fixture style):

| Check | Result |
| --- | --- |
| Lighthouse 13.8.0 snapshot, desktop split with preview open (6 pins, 2 clusters rendered) | Accessibility 100. Only non-passing informative audit: `label-content-name-mismatch` on the pre-existing header logo link |
| Lighthouse snapshot, mobile map with preview open | Accessibility 100, none non-passing |
| Keyboard only | Tab reaches a marker ("Rhododendron Residency, from ₹6,500 per month, exact location"); Enter focuses the preview dialog; Escape closes it and refocuses the marker; Tab leaves the map region (no trap) |
| `prefers-reduced-motion: reduce` | Marker transitions `0s`; fits use `animate: false` |
| 200% root text at 320 and 390 px, list and map | Horizontal overflow `0 px`; "Show list" and attribution fully visible |

**Mobile Lighthouse, first candidate** (established T-25 method: Lighthouse 13.8.0, Chrome 158, simulated 4G, `vite preview` production build, 12-item page through `preview.proxy` to a local fixture API; all runs reported):

| Fixture content | Run | Perf | A11y | LCP (sim) | FCP | CLS | TBT | LCP element |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| No cover photos (T-25 equivalent) | 1 | 100 | 100 | 1,729 ms | 904 ms | 0.0015 | 7 ms | Hero `<img>` |
| No cover photos | 2 | 100 | 100 | 1,729 ms | 904 ms | 0.0015 | 7 ms | Hero `<img>` |
| Real fixture photos | 1 | 91 | 100 | 3,463 ms | 905 ms | 0.0015 | 15 ms | First card photo |
| Real fixture photos | 2 | 91 | 100 | 3,462 ms | 906 ms | 0.0015 | 12 ms | First card photo |

- With T-25-equivalent content, `/search` matches the accepted T-25 figures (1,729–1,803 ms), so **T-26 adds no measurable LCP regression**. No map, MapLibre or provider request occurs during load.
- **Risk (pre-existing, outside T-26):** with photos, the eager first-card photo becomes LCP. Lantern then bills everything that starts before the observed LCP (~150 ms), including the 190 kB `dormiostay-logo.png`. The ≥ 85 Performance target holds, but the < 2.5 s LCP target does not under that content. Recorded for `OPS-05` hosted verification.
- Local fixture performance is not hosted provider performance.

**Mobile Lighthouse, final candidate with photographs (§8 recheck; same method, 3 runs, nothing removed from the benchmark):**

| Run | Perf | A11y | LCP | FCP | CLS | TBT | Map requests at load |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 91 | 100 | 3,461 ms | 904 ms | 0.0015 | 17 ms | 0 |
| 2 | 91 | 100 | 3,439 ms | 903 ms | 0.0015 | 7 ms | 0 |
| 3 | 91 | 100 | 3,439 ms | 903 ms | 0.0015 | 7 ms | 0 |

**Asset investigation:**

- The first search card already uses `loading="eager"`, `fetchPriority="high"` and `decoding="sync"`; the other cards are lazy.
- The header logo already uses `fetchPriority="low"` and `decoding="async"`; the footer logo is `lazy`.
- A **diagnostic-only** run with the 190 kB, 508 × 508 px logo blocked gave Performance 92 and LCP 3,394 ms (−45 ms). The logo is therefore not the bottleneck; the LCP is the JS → API → photo chain.
- No small asset-loading change is demonstrably effective, so nothing was changed. Re-encoding the brand PNG is excluded by the owner.
- These are local simulated results, **not** hosted `OPS-05` evidence.

## 10. Visual evidence

All screenshots are of the actual implementation, taken with Chrome against **deterministic development fixtures**: a local stub API on `127.0.0.1:8000` serving 14 synthetic listings (12 per page, one without coordinates, two coincident), the T-25 dev photos from `src/fixtures/dev-assets`, and a local fixture map style. They do **not** show Geoapify tiles. No backend, database or provider was used. Path prefix: `/private/tmp/claude-501/s/823868054173/scratchpad/t26/shots/`.

| File | Shows |
| --- | --- |
| `01-desktop-split.png` | 1440 px desktop: about 60/40 list and map, two-column cards, price pills, clusters, coverage line, attribution |
| `02-desktop-selected-preview.png` | Selected marker, ringed card with "Shown on map" pressed, preview |
| `03-mobile-list.png`, `03b-mobile-list-cards.png` | 390 px list-first with the floating "Show map" button |
| `04-mobile-map.png`, `04b-mobile-map-preview.png` | Map filling the viewport below the header, compact preview, "Show list" |
| `05-map-unavailable-list-works.png` | Style failure (503): map notice with "Retry map" while 12 cards stay usable |
| `06-mobile-320-200pct-map.png`, `06-mobile-390-200pct-map.png` | 200% text at narrow widths |

Raw Lighthouse JSON is under `…/t26/lh/` (first candidate) and `…/t26/lh2/` (final candidate and diagnostic). Real-integration and wizard screenshots are listed in §13. The fixture servers were stopped after capture; the pre-existing process on port 5173 was not touched.

## 11. Acceptance mapping

| Criterion | Status |
| --- | --- |
| MapLibre with Geoapify style, restricted browser key | Implemented; **live key and tiles unverified** (§5) |
| Violet pins, clusters, selected highlight, popup mini-card | Verified (tests and screenshots) |
| "Search this area" | Verified locally end to end: real browser → API → disposable PostgreSQL (§13.3); backend tests on real PostgreSQL (§13.2). CI on the PR revision pending |
| Mobile List/Map toggle; desktop 60/40 split | Verified |
| Required attribution | Verified in all layouts with the fixture style; live Geoapify sources unverified |
| Lazy-loaded map | Verified (separate chunks, no load-time requests) |
| Tile failure keeps the list and shows a notice | Verified (tests and screenshot 05) |
| Hover/tap card ↔ pin highlight | Verified |
| Only public (possibly approximate) coordinates | Verified |
| Page works without the map | Verified |

Independent review (AGENTS step 5) has not been performed. Owner visual approval is pending. T-25M manual accessibility and physical-device release blockers are unchanged.

## 12. Changed-file manifest

| Path | Change |
| --- | --- |
| `.env.example` | Documents the dev-only `VITE_MAP_FIXTURE_STYLE_URL` |
| `apps/api/app/api/v1/public_properties.py` | Optional `bbox` query parameter |
| `apps/api/app/schemas/property.py` | `SearchBoundingBox` (decimal-safe parse, `canonical`), `MAX_SEARCH_BBOX_SPAN_DEGREES`, `bbox` field and validator, optional `applied_bbox` response field |
| `apps/api/app/services/property_service.py` | Passes `bbox` to the repository; returns `applied_bbox` on every area response |
| `apps/api/app/db/repositories/property_repo.py` | Public-coordinate `bbox` predicate in the candidates CTE |
| `apps/api/scripts/check_t06_pg_junit.py` | Adds the 4th mandatory T-24 identity |
| `apps/api/tests/integration/test_t24_property_search_postgres.py` | `test_t24_04_…`; two `bbox` scenarios in the T-24 performance test; `applied_bbox` equivalence assertion |
| `apps/api/tests/unit/test_t26_viewport_bbox.py` | New tests |
| `apps/mobile/src/__tests__/public-discovery-api.test.ts` | One native `applied_bbox` compatibility test (test only) |
| `apps/web/src/components/property/wizard/PropertyLocationMap.tsx` | Loads MapLibre through `loadMapLibre()` |
| `apps/web/src/components/property/wizard/PropertyLocationMap.test.tsx` | Asserts worker registration before map construction |
| `docs/Frontend Specification Document.md` | Part D map-area search amendment |
| `apps/web/src/lib/search-params.ts` | Explicit `SearchAreaState` (`absent`/`valid`/`rejected`/`ignored`); area-preserving serialize and `buildSearchPath` |
| `apps/web/src/pages/public/SearchResultsPage.tsx` | Guarded search, split and mobile map layouts, sync, area chip |
| `apps/web/src/lib/map/map-bounds.ts` | New |
| `apps/web/src/lib/map/map-features.ts` | New |
| `apps/web/src/lib/map/map-selection.ts` | New |
| `apps/web/src/lib/map/guarded-search.ts` | New |
| `apps/web/src/lib/map/map-config.ts` | New |
| `apps/web/src/lib/map/load-maplibre.ts` | New |
| `apps/web/src/lib/use-media-query.ts` | New |
| `apps/web/src/components/map/SearchMapPanel.tsx` | New |
| `apps/web/src/lib/distance-text.ts` | New (§17: shared card/preview distance text) |
| `apps/web/src/components/property/PublicPropertyCard.tsx` | Uses `formatStraightLineDistance` (§17) |
| `apps/web/src/components/map/SearchMapPanel.chunk-failure.test.tsx` | New test (lazy canvas chunk rejection) |
| `apps/web/src/components/map/PropertyMapCanvas.tsx` | New (lazy) |
| `apps/web/src/components/map/property-map.css` | New (lazy) |
| `apps/web/src/test-utils/fake-maplibre.ts` | New (test-only, not imported by production code) |
| `apps/web/src/lib/map/map-core.test.ts` | New tests |
| `apps/web/src/lib/map/guarded-search.test.tsx` | New tests |
| `apps/web/src/pages/public/SearchResultsMap.test.tsx` | New tests |
| `docs/Operational Readiness Checklist.md` | T-26 section (updated from evidence) |
| `docs/T-26 Verification Report.md` | This report |

No dependency, lockfile, migration, grant, role, policy, Mobile source, shared-module or workflow change (the only Mobile path is one test, §14). `apps/web/src/lib/map/map-bounds.ts` (flag `true`), `map-config.ts` (`DEV`-guarded env), `guarded-search.ts` (`boundsRejected`), `PropertyMapCanvas.tsx` (padded area fit) and `SearchResultsPage.tsx` changed within the already-new files listed above. The SHA-256 fingerprints are computed after this report is finalized and are delivered in the handoff, so the report does not fingerprint itself.

## 13. Authorized backend integration evidence (this pass)

Evidence path prefix: `/private/tmp/claude-501/s/823868054173/scratchpad/t26/db/`.

### 13.1 Target and baseline

- **Target.** Only `dormiostay_t03_test_t24`, on the existing local Docker PostgreSQL (`dormiostay-postgres-1`, `127.0.0.1:5433`). Docker Desktop was not running; it was started for this work and quit afterwards. No container, volume or image was created or removed.
- **Untouched.** The main local `dormiostay` database, the T-18 database and hosted Neon were not modified.
- **Baseline** (`baseline.json`, `baseline-ids.json`). Taken read-only, in a `REPEATABLE READ, READ ONLY` transaction on the existing direct local login:
  - 23 tables: row count and full-content MD5 of each;
  - `pg_policies`, table and routine grants, roles, and RLS/forced-RLS flags;
  - Alembic `0009_public_listing_owner_set`.
- Key counts matched the T-25M record: `properties` 11, `users` 31, `audit_logs` 74.

### 13.2 Real PostgreSQL tests and CI gate

`T06_POSTGRES_TEST=1` was run on the restricted runtime role `dormiostay_app`. `DATABASE_URL_DIRECT` was used only for the established `ANALYZE` step. Result: `pytest tests/integration/test_t24_property_search_postgres.py --junitxml …`, **4 passed**.

**New `test_t24_04_viewport_bbox_privacy_filters_and_pagination`.** It runs through the full ASGI app in a per-run isolated area and asserts:

- **Coverage and pagination:**
  - 18 in-area matches, more than 12, so 12 + 6 across two pages;
  - stable and disjoint under relevance, price ascending, price descending and recent;
  - page 3 is empty.
- **Excluded listings:**
  - outside the area;
  - the five non-approved statuses;
  - a suspended owner;
  - no public location.
- **Private-coordinate regression:**
  - hidden private point inside the area, public point outside: **excluded**;
  - the reverse: included, with only `public_*` coordinates and `is_exact_location: false` in the response;
  - a box around only the private point: total 0.
- **Edges and absence:**
  - inclusive edges, including the exact south-west corner;
  - an empty viewport;
  - a listing without public coordinates: found by ordinary search, never by an area.
- **Filters intersected with the area** (exact expected sets):
  - location;
  - gender;
  - all-of amenities;
  - verified;
  - same-room matching: `single` + `available_only` excludes a listing whose single room has 0 beds; `double` + `min_rent=8500` matches that room at ₹9,000 with 2 beds;
  - distance sort: ordered, with each distance equal to the haversine from the campus to the **public** point.
- **Unchanged ordinary search:**
  - without `bbox` the city search returns the area set plus the two outside listings;
  - with an all-covering box, pages 1 and 2 are byte-identical to the same search without `bbox`.
- **Invalid bounds:** 5 invalid values return `422`, field `bbox`.
- **Projection used:** the captured SQL references `public_property_locations` and the runtime-role guard (`rolbypassrls`), and never the `property_locations` table or `private_full_address`.

**Performance** (existing T-24 test: 1,050 seeded listings, < 500 ms and ≤ 15 statements per request):

| Scenario | Time | Statements | Matches |
| --- | --- | --- | --- |
| `bbox_viewport` | 17.6 ms | 8 | 1,001 |
| `bbox_combined` (`bbox`, location, double, available, institution distance) | 23.5 ms | 10 | 200 |

The existing scenarios stayed between 13.9 and 51.0 ms.

**Gate:**

- `scripts/check_t06_pg_junit.py --suite t24` on this JUnit: `T24_PG_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`.
- A JUnit without the new identity is rejected (exit 1).
- The unit checker test confirms the registered names equal the module's test definitions.
- The workflow is unchanged: the existing T-24 step now enforces 4 identities. Overall **22 mandatory invocations (unchanged) and 43 identities (was 42)**: 38 PostgreSQL + 5 Redis.

### 13.3 Real frontend-to-backend integration

**Setup.**

- The repository FastAPI app ran on loopback `:8001` with a process-local configuration:
  - the runtime-role URL of the disposable database;
  - `AUTH_ENDPOINTS_ENABLED=true` (required for the discovery routes, as in T-25M; this is not AUTH-02 activation);
  - a random per-process CSRF secret;
  - rate limits off;
  - no Geoapify key.
- A loopback forwarder on `:8000` passed every `/api/v1` request through unchanged and logged it. It served only the local fixture map style.
- The Vite dev server (`/api` proxy) ran on `:5180`.
- Headless Chrome aborted every non-loopback request (fonts and the synthetic Cloudinary demo URLs), so nothing left the machine.
- The data was the synthetic T-24 fixtures.

**Result (`integ.mjs`, `integ-result.txt`): 15/15 passed.**

| Check | Result |
| --- | --- |
| Markers equal the current page's cards (public coordinates) | Pass |
| Real drag/zoom issued no search; "Search this area" committed `bbox`, `page=1`, location, `verified_only` and `available_only` intact | Pass |
| All 12 API items on the area page lie inside the sent `bbox` (total 90); list order = API order; markers match | Pass |
| URL carries `bbox` and drops `page`; refresh restores and re-requests it | Pass |
| Back restores the pre-area URL; Forward restores the area (cached page, chip, same cards) | Pass |
| Removing the "Map area" chip restores the ordinary search with filters | Pass |
| URL areas `179,0,-179,1`, `80,20,86,21`, `88.6,27.4,88.7,27.3`, `abc`: **0 requests**, "Remove map area" shown | Pass |
| Valid empty area: API total 0 | Pass |

- The API log shows 11 `bbox` requests answered 200. The single 422 was a manual `curl` antimeridian probe, not the browser.
- **Fixed during this check.** The committed area was fitted edge-to-edge, so listings on its boundary were clipped by the map edge and overlays. The area fit now uses the same overlay-aware padding as result fits (`integ-area.png`).

**Not repeated against the real API:** stale-response ordering and the disabled-discovery latch. They are deterministic hook tests (§7) and are unaffected by `bbox`.

### 13.4 Cleanup and baseline restoration

- `inserted-identities.json`, from the diff of primary-key sets, recorded **5,403 rows in 12 tables**: the four PG tests and the §13.5 wizard seed. No baseline row was missing, and no audit log, profile, token or outbox row was created.
- **Before deleting**, one transaction on the direct login verified that:
  - every user carries a fixture e-mail tag;
  - every property belongs to a recorded user;
  - every child row belongs to a recorded property or user;
  - no unrecorded row references a recorded identity (26 foreign keys checked).
- **Deleted, each count asserted:**
  - 921 amenity links;
  - 1,081 images;
  - 1,111 rooms;
  - 1,107 locations;
  - 1,109 properties;
  - 4 sessions;
  - 17 host applications;
  - 23 users;
  - 5 institutions;
  - 9 amenities;
  - 12 locations (master data);
  - 4 categories.
- **Post-cleanup snapshot: identical to the baseline** for all 23 tables (counts and content hashes), policies, grants, roles, RLS flags and Alembic.
- The synthetic session secret file was deleted.

### 13.5 Owner wizard worker (T-21): reproduced, then fixed

**Method.**

- Production builds were made with a dummy, non-functional `VITE_GEOAPIFY_MAP_KEY` and served by `vite preview`.
- A synthetic verified owner with an approved host application, a session and a location-less draft opened the real wizard, which resumed at Step 2.
- Chrome answered the wizard's Geoapify style request with the local fixture style via request interception. No provider call was made.

| Build | Worker request | Outcome |
| --- | --- | --- |
| Before (bare `import('maplibre-gl')`) | `/assets/maplibre-gl-worker.mjs` → **200 `text/html`** (SPA fallback) | `Error: Worker failed to load`; "Manual pin placement active" (`wizard-before.png`) |
| After (`loadMapLibre()`) | `/assets/maplibre-gl-worker-Cz3vIE41.mjs` → 200 `text/javascript` | Canvas and draggable violet pin render, no fallback banner (`wizard-after.png`) |

The manual fallback for real map errors, coordinate handling and the "show exact pin" privacy option are unchanged. The existing tile-error test still passes.

### 13.6 Processes and boundaries

- Every server I started was stopped: API, forwarder, Vite dev/preview and the stub.
- The pre-existing process on port 5173 was not touched.
- No staging, commit, push, hosted change, provider call, migration, grant or AUTH-02 activation.
- T-26M was not started.

## 14. Independent acceptance corrections (Astra, six findings)

Starting checkpoint: branch `feat/t26-interactive-web-map` on base `3ecf9b4f35df583ba6da7ccaa5dfcc538dfa53e1`. The payload was 28 files, payload SHA-256 `3d8739a70379a4f1b6f19d934f9d814540146a93816c22a690a32061065649d0` and report SHA-256 `6300ee548b29ac5228abeeaf51aeab51977429c8b57e4ee5d37153d09ddef598`, both re-verified before editing. The per-file pre-edit manifest was saved to the git-ignored `apps/api/.pytest_cache/t26-precorrection-manifest.txt` (NUL-delimited path collection; `Icon\r` excluded and preserved).

### 14.1 Findings, reproduction and corrections

Each defect was first reproduced by a regression test failing on the unmodified candidate (§14.2), then corrected.

| # | Finding (reproduced) | Correction |
| --- | --- | --- |
| 1 | **Mixed-version API.** An API without T-26 ignores `bbox`. With `bbox=88,27,89,28` it returned an ordinary success (a listing at 0,0; `total=61`), and Web showed it as an area search. | The owner authorized a backward-compatible response field, `applied_bbox` (§14.3). Web accepts an area response only if `applied_bbox` is present, well formed and equal to the canonical area sent. The check runs in the request path, before the response can count as a success, and again at display time for cached data. Otherwise the view is `area-unconfirmed`: no rows, counts, markers, pagination or empty-state claims; a "Map area search is not available" state with **Retry** (resends the same `bbox`) and **Remove map area**. There is no unrestricted fallback and no deployment-order dependency. |
| 2 | **Mobile map failure lost the list.** With no browser key, "Show list" (rendered as a map overlay) disappeared with the cards. | "Show list" is now rendered by the page as a sibling of `SearchMapPanel`, outside every map failure path (unavailable configuration or WebGL, `failed` status, lazy-chunk error boundary). The panel's `overlay` prop was removed, so navigation can't be put back inside the boundary. If a failure leaves focus on `<body>` in map mode, focus moves to "Show list". Filters, page, cached results and the URL are preserved. |
| 3 | **Discovery-disabled concurrency.** A was issued, then B; A returned 404; B then succeeded and reopened discovery. The Web latch only recorded the 404's own sequence. | Replaced with the accepted T-25M gate from `apps/mobile/src/lib/public-discovery-api.ts`, in the same structure (module-level `fetchGuardedPage` ≙ `fetchGatedResultsPage`): an increasing request sequence; a non-aborted 404 newer than the last success sets `recoveryCutoff` to the **highest sequence already issued**; a success releases the latch only if it is validated (well formed and area-confirmed), non-aborted and issued after the cutoff. Responses are identified by object identity (`WeakMap`, `structuralSharing: false`), so `setQueryData` copies are never current. `staleTime` is `0` for pre-cutoff data (re-request on remount), and cached pages are invalidated with `refetchType: 'none'`. One Web-specific addition: a still-mounted, pre-cutoff page is re-requested once after recovery, and a failure of that re-request surfaces as an error with Retry rather than looping. Rows, counts, markers and previews all derive from the single guarded view. |
| 4 | **Invalid viewport lost on unrelated changes.** `?bbox=abc` blocked the first search, but changing sort dropped `bbox` and an unrestricted search followed. | The area is an explicit `SearchAreaState`: `absent`, `valid`, `rejected` (raw text kept verbatim) or `ignored` (kill switch). Every URL writer goes through `commitFilters(next, area = committedArea)` and serializes `rejected` back unchanged: sort, location/campus, rent, gender, sharing, amenities, verification/availability, pagination, nearby-area links, distance-sort reconciliation and the hero search panel. The rejected state is cleared only by **Remove map area** (button or the "Map area (invalid)" chip), **Clear all** (an explicit removal of every constraint) or a valid **Search this area**. Browser history keeps the URL as the source of truth. |
| 5 | **Coordinate precision.** Web rounded `88.600001,27,88.600002,28` to `88.6,27,88.6,28` (zero width). The API rejected the exact 5° span `3.05,20,8.05,21` (`8.05 − 3.05 = 5.000000000000001`). | **API:** `SearchBoundingBox.parse` now validates range, order and span in `Decimal` on the submitted text (≤ 10 decimals). Floats are produced only for the unchanged SQL predicate. **Web:** the URL, query key and request use the documented 10-decimal canonical form. `validateBounds` compares integers scaled by 10¹⁰ (exact for \|v\| ≤ 180). `wireBbox` re-parses the serialized text and refuses to send anything that would not itself validate, and `buildGuardedQueryString` throws rather than send it. The 5-decimal rounding is confined to gesture capture (`normalizeViewportBounds`) and rounds outward, so it can't collapse a viewport. If outward rounding exceeds 5°, "Zoom in to search this area" is shown instead. |
| 6 | **Retained markers stale.** Same-id markers were moved but kept the old price text and accessible name. | `paintMarker` writes every presentation field (price or "Rent on request", accessible name with exact/approximate precision, `data-exact-location`, group count and description). It runs for new and retained markers alike, together with `setLngLat`. Highlight and selection still go through `applyHighlight`, ineligible markers are still removed by key diff, and the map instance is reused. |

### 14.2 Fail-before / pass-after evidence

| Suite | Before correction | After |
| --- | --- | --- |
| `guarded-search.test.tsx` | 12 failed: concurrent filter sets, late pagination/viewports, repeated disabling, obsolete/aborted 404, malformed/unconfirmed/cache-write/failed-refresh, 6 × invalid `applied_bbox`, cached/later area pages. Two tests whose 404 came from the *latest* request passed and were reordered to Astra's ordering before the fix. | 22/22 |
| `map-core.test.ts` | 2 failed (10-decimal serialization; exact 5° span) | 22/22 |
| `SearchResultsMap.test.tsx` | 11 failed (compatibility state, `88.600001` wire value, `bbox=abc` persistence, marker refresh, 7 mobile failure scenarios) | 28/28 |
| `SearchMapPanel.chunk-failure.test.tsx` | 1 failed ("Show list" missing after chunk rejection) | 1/1 |
| `test_t26_viewport_bbox.py` | 3 failed (decimal span, canonical form, `applied_bbox`) | 5/5 |
| Post-review guard (refetch loop) | The new test fails when `!query.isError` is removed | passes |

Two earlier assertions encoded the superseded behaviour and were deliberately updated: 5-decimal `boundsEqual`, and the old `parseSearchAreaParam` return shape (map-core); the exact pre-`applied_bbox` body for a `bbox` request (API unit). The T-24 PostgreSQL test's `plain == covered` comparison now removes and checks `applied_bbox` first.

### 14.3 Backward-compatible `applied_bbox` contract

- Present only when the request's `bbox` was validated and applied, including the empty early returns (for example, an unmatched `location_query` with `bbox`). Omitted, not `null`, otherwise: `Field(exclude_if=…)` on Pydantic 2.13.5, so no other nullable field is affected. OpenAPI lists it as optional (`string | null`).
- Canonical text is documented in the Frontend Specification, Part D. Example: `88.60,27.30,88.70,27.40` → `88.6,27.3,88.7,27.4`, and `-0` → `0`. Web canonicalization and API canonicalization agree on every case tested, including the 10-decimal values.
- **Compatibility matrix (tests):**

| Web | API | Outcome | Evidence |
| --- | --- | --- | --- |
| New | New | Area results shown | Page and hook tests; API unit test |
| New | Old (ignores `bbox`) | Compatibility state, no data, Retry/Remove | Page test (`total=61`, listing at 0,0) and 6 hook cases |
| New | Old | Ordinary search unchanged | Hook test |
| Old (main: shared `searchPublicProperties`, no `bbox`) | New | Unchanged response; extra field tolerated | `guarded-search.test.tsx` |
| Native | New | zod `z.object` strips the field; native never sends `bbox` | `apps/mobile/src/__tests__/public-discovery-api.test.ts` |

### 14.4 Regression coverage added

- **Gate:** concurrent filter sets; requests already running at the 404; late pagination; concurrent viewports; repeated disabling; obsolete and aborted 404s (transport delivers after abort); malformed and unconfirmed successes; `setQueriesData` writes; remount; failed refresh after disabling; legitimate recovery; one re-request after recovery with no loop; ordinary transient failures (existing). All use a real `QueryClient`.
- **Area confirmation:** absent, `null`, malformed, wrong type, mismatched and zero-area confirmations; equivalent spelling accepted; Retry resends the area; page 2 served by an old instance; cached confirmed page 1.
- **Rejected area:** sort, min-rent chip, campus chip, live filter switch, Back and Forward. The actual outgoing request count stays `0` until **Remove map area**. Replacement by a valid **Search this area** sends the canonical `bbox`.
- **Precision (Web and API):** narrow areas; ten-decimal round trip; exact 5° spans (positive, negative and at the ±180/±90 edges); spans just above 5°; zero area; antimeridian; out of range; non-finite and malformed values; canonical spelling; gesture capture that does not collapse; outward rounding beyond 5° refused.
- **Markers:** the same instance across cached result swaps (Back/Forward), with changed rent, rent-on-request, precision and coordinates. Card, marker and preview agree; the ineligible marker is removed; the map is not recreated.
- **Mobile failures:** missing browser key, missing WebGL, MapLibre lazy-load rejection, constructor failure (WebGL context), style failure, worker failure, fatal tile failure before first render, and canvas chunk rejection. In each case "Show list" is the same element, keeps focus and works by keyboard. URL and page are unchanged, and no new search is issued. The style-load timeout reaches the same `failed` branch and was not separately timed.

### 14.5 Observations (not changed)

- Every Web page load issues the initial search twice. `auth-context.tsx` calls `queryClient.clear()` during auth bootstrap, which removes the first query (traced: the second `Query.fetch` comes from `QueryObserver.setOptions` with a new `Query` for an identical key). This is pre-existing and outside T-26. It does not weaken the gate, whose state is per client and survives a cache clear. Tests count requests from the moment the action begins.

### 14.6 Actual results (this cycle)

- **API (complete):** `ruff check .`, `ruff format --check .` (144 files) and `mypy` (144 files) pass. `pytest`: **822 passed, 48 skipped**: 819 + 3 new, with the same opt-in PostgreSQL/Redis skips.
- **Web (complete):** ESLint `--max-warnings 0` exits 0; root Prettier `format:check`, `tsc --noEmit` and the production build pass. Vitest: **355 passed in 38 files** (320 + 35 new: guarded-search 17, map-core 5, SearchResultsMap 12, chunk-failure 1).
- **Mobile (focused only):** `public-discovery-api.test.ts` **7/7**, `typecheck:mobile` passes, and ESLint on the changed test passes. The full Mobile suite was not rerun: no Mobile source changed.
- No duplicate test titles in any changed test file.
- **Not rerun:** PostgreSQL T-24 integration (4 tests). Its assertion changed, and the SQL and repository are unchanged in this cycle. No database mutation was authorized, so it must pass in CI on the PR revision. Prior evidence is preserved: PostgreSQL T-24 4/4; browser/API viewport checks 15/15; database restoration of 23 tables and security metadata; CI 22 mandatory invocations and 43 identities; independent API 3/3 and Web 39/39. The browser/API viewport checks predate `applied_bbox` and were not repeated (no hosted or browser run in this cycle).

### 14.7 Scope and remaining requirements

- No change to Vite `envDir`/`loadEnv` or environment loading. No Geoapify key was inspected or changed, and no provider call or hosted change was made. No dependency, migration, grant, database change, redesign or native map.
- Remaining: CI on the PR revision, including the T-24 PostgreSQL integration with the updated assertion; the hosted browser-key/provider verification, MapLibre worker check and `OPS-05` LCP (Readiness Checklist T-26 section); and the T-25M manual accessibility and physical-device release blockers, unchanged.
- Changed-file delta in this cycle (§12): 2 new files (`SearchMapPanel.chunk-failure.test.tsx`, Mobile test `public-discovery-api.test.ts`), giving a 30-file payload. Modified within the payload: API schema, service, unit and integration tests; Web `map-bounds.ts`, `guarded-search.ts`, `search-params.ts`, `SearchResultsPage.tsx`, `SearchMapPanel.tsx`, `PropertyMapCanvas.tsx` and their tests; the Frontend Specification, Readiness Checklist and this report. Fingerprints are computed after this report was finalized and are delivered in the handoff.


## 15. Environment configuration standardization (owner-authorized, separate cycle)

The owner separately authorized a permanent environment layout. It supersedes §14's "no change to environment loading" restriction for this cycle only. The six §14 corrections are unchanged. The authoritative reference is `docs/Environment Configuration.md`.

- **Root cause.** The interactive map's `VITE_GEOAPIFY_MAP_KEY` lived in the root `.env`. Vite's `envDir` is `apps/web`, so the dev server never received it without a manual export. The server `GEOAPIFY_API_KEY` and `BREVO_API_KEY` sat in the same root file, which the API started from `apps/api` (README/CI/Render) never reads. There were no name collisions between the root `.env` and `apps/api/.env`, and no conflicting values.
- **Layout.**
  - Root `.env` and `.env.example`: Docker Compose only.
  - `apps/api/.env` with `apps/api/.env.example`: every Settings field, test and command variable.
  - `apps/web/.env.local` with `apps/web/.env.example`.
  - `apps/mobile/.env.local` with `apps/mobile/.env.example`.
  - Loading uses the standard pydantic-settings, Vite and Expo mechanisms. There is no custom loader and no dependency.
- **Migration.** A programmatic, value-silent migration moved the three keys and re-verified them by SHA-256 against the original raw text. Only then were they removed from the root `.env`. All four local files are Git-ignored, untracked, mode 0600. No credential was rotated, generated or printed.
- **Hermetic tests.**
  - Vitest uses `envDir: false` in test mode. Default test-mode loading was shown to expose the key.
  - `apps/api/tests/conftest.py` disables `env_file`. `test_test_suite_never_reads_local_env_files` fails without the guard.
  - The T-06 template test is retargeted to `apps/api/.env.example`.
- **Verification.** All runs used a clean `env -i` shell. Only presence, booleans and digests were shown.
  - **Vite.** Dev and production resolve `VITE_GEOAPIFY_MAP_KEY` from `apps/web/.env.local` and match the original. Test mode does not. A platform value takes precedence. The only client-exposed env name is `VITE_GEOAPIFY_MAP_KEY`.
  - **API.** Settings load both server keys from `apps/api` and from the repository root, matching the originals. Process env takes precedence. Auth remains disabled.
  - **Expo.** `@expo/env` loads `apps/mobile/.env.local`, and process env takes precedence (synthetic fixture). `npm run config:mobile` passes.
  - **Compose.** `docker compose config --quiet` exits 0 and still fails closed without `POSTGRES_PASSWORD`.
  - **Production build.** A scan of `apps/web/dist` found no private value; the public map key is present as intended.
  - **`npm run env:check`.** Exit 0, 0 errors, 0 warnings. `npm run test:env` passes 6/6 (configured, missing, scope, duplicate/conflict, Git/template/guard/placeholder, and argument cases on temporary repositories with synthetic values).
  - **Suites.** API: 825 passed, 48 skipped (822 + 3 environment tests); ruff, format and mypy (145 files) clean. Web: 355/355, with lint, typecheck and build passing.
- **Unchanged.** No hosted (Render/Vercel/EAS/GitHub) configuration, provider dashboard, provider call, database, migration, grant or dependency was changed. `render.yaml` and `eas.json` are unchanged; hosted provider keys remain pending in the Readiness Checklist.

## 16. Final targeted acceptance corrections (Astra, six findings)

Checkpoint confirmed before editing:
- HEAD `3ecf9b4`.
- 46 payload files plus the report.
- Payload `03aafd28…a1a3`, report `5f21fa70…a75`, full `87773fce…384e`.
- Index empty.

Previously accepted behaviour is unchanged: area confirmation, mobile List control, cutoff/provenance, rejected-area preservation, marker reconciliation, the environment layout and the credential placement.

1. **Stale PostgreSQL assertion.**
   - The private-point-only area assertion in `test_t24_04` now expects the canonical `applied_bbox`. Empty items, zero total, page 1 and page size 12 are unchanged, as are the private-coordinate and public-projection assertions.
   - The test's shared `get` helper now checks every response: an area request must carry the matching canonical `applied_bbox`, and a non-area request must omit it. That covers every other area call in the test.
   - The other response-shape uses were inspected: the `plain == covered` comparison already handled it, and the performance scenarios read fields only.
   - ruff, format and mypy are clean. Execution needs a disposable PostgreSQL database with fixture writes, which was not authorized, so locally it is 4 skipped. **Mandatory final-revision CI must run it.**
2. **Malformed responses before recovery.**
   - New `apps/web/src/lib/map/search-response.ts` mirrors the backend `PublicPropertySearchResponse` and `PublicPropertySearchItem` schemas. No compatible validator existed; the shared `searchPublicProperties` checks only `Array.isArray(items)`.
   - Cards must be non-null records with typed required fields. Nullable fields accept null, and the defaulted distance fields may be absent. Enums are checked as strings, and additive fields are allowed.
   - The response needs a nonnegative integer total, a page equal to the requested page and the fixed page size of 12. It must hold at most 12 unique items, and a non-empty page satisfies `offset + length ≤ total`.
   - "A short page ends the total" was deliberately not required: it depends on the repository's single-statement count, not on the contract.
   - `fetchGuardedPage` validates before any success is recorded. The cutoff and provenance logic is unchanged. A malformed 200 throws `INVALID_RESPONSE`, so it cannot reopen discovery, render or cache, and an ordinary search shows the normal error with Retry.
   - Fixtures now use schema-valid cards, and one area fixture echoes the requested page as the API does.
   - 39 new regressions: the exact reported body, 18 malformed shapes both after a 404 and on an ordinary search, a malformed confirmed-area body, legitimate post-cutoff recovery, and valid nullable, omitted and additive fields across later and beyond-last pages. With the previous check, 28 fail; the other 11 were already rejected or are valid-response controls.
3. **Decimal-safe gesture normalization.**
   - `normalizeViewportBounds` now rounds outward in the exact ten-decimal scaled-integer domain (`toGestureGrid`, step 10^5 of 10^10) instead of `ceil(value × 1e5)` in binary.
   - Reported case `{west:0.00006,east:5.00006,south:0,north:1}`: now ok and unchanged (was `too-large`).
   - 3 new tests:
     - negative and other on-grid values on every side;
     - genuine off-grid outward rounding, narrow viewports and ten-decimal input;
     - an exact 5° span accepted, while one ten-decimal unit of outward expansion is rejected; the 90° latitude clamp and antimeridian rejection still hold.
   - The on-grid test fails with the previous arithmetic.
4. **Environment checker credential exposure.** Checked against the actual `vite` `getEnvFilesForMode`/`loadEnv` and the `@expo/env` file order.
   - **Effective configuration.** The checker validates every supported client file (`.env`, `.env.local`, `.env.[mode]`, `.env.[mode].local` for `development` and `production`) in precedence order. It rejects other `.env.*` client files, and it includes process-injected `VITE_*`/`EXPO_PUBLIC_*` values.
   - **Credential reuse.** It compares each effective public value in memory with the configured private credentials from `apps/api/.env`, `.env` and the process environment. An equal value, or one that contains a credential of 16 or more characters, is an error. It also rejects public values that expand a non-public variable.
   - **Diagnostics** name only the variable, the location and the affected modes.
   - **Reproductions.** With the previous checker, scenarios A (`.env.production.local` override) and B (a copied server key) produced no finding. With the corrected one, each is an error.
   - **Documented limits:** no hosted settings are verified, and the check is not proof that nothing leaks.
5. **Process-only and command contracts.**
   - `PGSSLROOTCERT` is process-only: `session.py` reads `os.environ`, and a file entry warns that the runtime does not apply it.
   - `INITIAL_ADMIN_EMAIL` and `ADMIN_BOOTSTRAP_DATABASE_URL` (`create_admin.py` reads `os.environ`), `NEON_API_KEY`, `NEON_ADMIN_PASSWORD` (provisioner `--admin-password-env`) and `ALEMBIC_OFFLINE` (`migration_guard.py`) are command-specific: they are never reported ready and are listed as "not assessed".
   - Stored guards are errors, because Alembic's `load_dotenv()` loads `apps/api/.env`. Other stored inputs give no-effect warnings.
   - `OFFLINE_ONLY` is reclassified as a test variable, since only a unit test reads it.
   - The template, inventory and reference document §2, §3, §4.2 and §5 are updated. The scoped subshell procedure uses a hidden prompt and never sources env files.
   - No bootstrap, migration or provisioning command was run, and no runtime, guard or TLS code changed.
6. **Placeholder readiness.**
   - Recognised placeholders are excluded from readiness: such an optional feature is "not configured" (exit 0), and a placeholder required value fails startup (exit 1).
   - "Configured" now states that it means presence only. The recognised list is documented and kept narrow.

**Verification (actual, this cycle).**

| Check | Result |
| --- | --- |
| Web | 397/397 tests in 38 files (355 + 42 new); lint, format, typecheck and build pass |
| API | 825 passed, 48 skipped, unchanged; ruff, format and mypy (145 files) clean |
| T-24 PostgreSQL integration | Lint and type checks only; skipped (no DB authorized) |
| `npm run test:env` | 15/15 (was 6) |
| `npm run env:check` on the workspace | Exit 0, 0 errors, 0 warnings |
| Mobile | Not rerun: no Mobile runtime change |

The owner's actual env files were not modified. They remain ignored, untracked and mode 600.

**Remaining gates (unchanged):**
- mandatory PostgreSQL integration and final-revision CI;
- post-correction browser/API verification;
- owner visual approval;
- live Geoapify verification and attribution;
- hosted worker MIME verification;
- OPS-05 photo-inclusive LCP;
- T-25M physical-device and spoken accessibility;
- AUTH-02 authorization.

## 17. Root-cause acceptance corrections (Astra, four findings)

Checkpoint confirmed before editing: HEAD `3ecf9b4`, branch `feat/t26-interactive-web-map`, empty index, 47 payload files plus this report, every manifest hash matching, payload `fbb3a86a…9adc`, report `8ca938e6…f617f3`, full `c8d13992…1773`. Each finding was first reproduced through the actual consumer or loader. Fail-before runs used the exact checkpoint sources (the untracked `map-bounds.ts` and `SearchMapPanel.tsx` were rebuilt and matched their manifest hashes `0aa595e6…`/`3abd0b05…`; `PublicPropertyCard.tsx` is the `HEAD` version) and were restored byte-for-byte afterwards.

### 17.1 Omitted distance fields crashed the real card and preview

- **Root cause.** The validator (correctly) accepts the three defaulted distance fields as absent, but `PublicPropertyCard` and `MapPropertyPreview` each tested only `distance_km !== null` and called `distance_km.toFixed(1)`, so `undefined` crashed rendering.
- **Correction.** One rendering boundary, `apps/web/src/lib/distance-text.ts` (`formatStraightLineDistance`), used by both components. Distance text is shown only for a finite number; omitted, null, non-finite or mistyped distances behave exactly like null. Zero stays displayable (`0.0 km, straight-line`). The accepted T-25 format (`<label or n.n km>, straight-line[ (approximate)]`, pinned by `SearchResultsPage.test.tsx`) is unchanged, and an empty label falls back to the numeric text. The validator and discovery-recovery invariants are untouched, and legitimate omitted fields are still accepted.
- **Shared formatter not reused.** `apps/discovery-search.ts` `formatDistance` (used by Mobile) returns the API label alone. Reusing it would change the accepted Web T-25 text and the shared module, so Web uses its own boundary with the same finite-number guard.
- **Consumer review.** In the card, marker and preview, every other field the components read is required by the validator (rent, counts, arrays, strings), and markers use `projectPublicMapPoints`, which already rejects non-finite coordinates.
- **Regression (real components).** `SearchResultsMap.test.tsx` sends an accepted response (omitted distance fields, zero, numeric, labelled, an additive `future_field`, a listing without location) through `isValidSearchResponse` and the real `SearchResultsPage`. It asserts the cards, markers and three selected previews. A direct `PublicPropertyCard` render with `NaN`, `Infinity`, `'1.5'`, `undefined` and `null` must not throw or show a stale label.
- **Fail-before / pass-after.** On the checkpoint components: 2 failed, `TypeError: Cannot read properties of undefined (reading 'toFixed')` at `PublicPropertyCard.tsx:125`. After: 2 passed.
- **Observation (not changed).** The backend's `distance_label` is already qualified (`… km from <campus> (straight-line…)`), so on Web the T-25 format repeats ", straight-line". Mobile shows the label alone. This is pre-existing T-25 display text, recorded for owner decision.

### 17.2 Outward gesture rounding lost genuine expansion

- **Root cause.** `toGestureGrid` rounded the raw coordinate to ten decimals (`Math.round(v × 10^10)`) before the outward `floor`/`ceil`. Excess beyond the tenth decimal (e.g. east `5.00006000004`) was discarded, so the committed area (`0.00006..5.00006`) did not contain the viewport.
- **Correction.** Each raw coordinate is read at its exact decimal identity: its ECMAScript shortest round-trip text (`String(x)`), the unique shortest decimal whose nearest double is `x`. The unwrap by whole 360° turns, the comparisons and the `floor`/`ceil` to the five-decimal grid all use exact `BigInt` decimal arithmetic. On-grid coordinates (whose double is the nearest to a grid decimal) stay exactly on the grid, with no epsilon. Any genuine excess at any precision moves the bound outward. Rounding a decimal to a double is monotonic, so each wire bound also contains the raw double itself.
- **Documented invariant.** Every accepted wire bound contains the raw viewport, except that latitudes beyond ±90 are clamped to the poles. An outward span over 5° is rejected as `too-large`, never clipped, and the antimeridian and world-width rejections are unchanged. The API contract and the ten-decimal canonical wire format are unchanged.
- **Reported case.** `{west:0.00006, east:5.00006000004, south:0, north:1}` is a genuine 5.00000000004° span and is now `too-large` (previously accepted without containing the east edge). `east:4.00006000004` expands to `4.00007`. The exact-five-degree on-grid case is unchanged.
- **Tests.** 5 new tests:
  - the reported case on each axis and sign;
  - excess beyond ten decimals (one ulp above/below grid values, exponent-form tiny values);
  - geographic boundaries, one-ulp-over maximum span and far-unwrapped longitudes;
  - a deterministic table of up to 540 viewports across representative boundaries that asserts containment with an independent exact decimal comparator and on raw doubles, and that every rejection is genuine;
  - on-grid preservation on both signs.
- **Fail-before / pass-after.** Against the checkpoint: 4 failed / 26 passed. After: 30/30.
- **Fuzz (evidence only).** 300,000 random viewports, biased to grid values, grid ± ulp and ± 10⁻¹⁰: 0 containment violations and 0 spurious rejections. The checkpoint had 45,091 containment violations on the same sample.

### 17.3 Environment checker: parser divergence (root cause) and placeholder readiness

- **Root cause.** The checker parsed every file with its own regex: whole-value quote stripping, a separate inline-comment rule and no expansion. Then it judged reuse, references and readiness on those raw strings. Differential probes on synthetic fixtures showed it disagreed with every real loader:
  - `"…" # comment` kept its quotes;
  - `has#hash` is truncated by Node's parser but kept by python-dotenv;
  - `'lit$HOME'`, `$UNSET` and `${A}` are expanded by both client loaders;
  - `\$` is literal;
  - `${X:-d}` takes the default.
- **Loader inspection.**
  - Vite 8.3.8 `loadEnv` and `@expo/env` 2.4.4 both parse with Node's `util.parseEnv`, but expand differently: Vite uses a dotenv-expand 12 variant (process value wins for the same key, `:+`/`+` operators); Expo uses a dotenv-expand 11 port (`[\w.]+` names, different default and escape handling).
  - The API uses python-dotenv 1.2.4 `dotenv_values`, through pydantic-settings, and Alembic `load_dotenv()`. Its semantics differ from both client loaders (no bare `$VAR`, single quotes literal, `#` without a preceding space is part of the value, `\$` kept).
  - A single parser can therefore not match all three, so no new parser was written.
- **Correction (reuse of the installed loaders).**
  - **Web:** Vite's own `loadEnv(mode, apps/web, '')`.
  - **Mobile:** Expo's own `parseProjectEnv(apps/mobile, { mode, systemEnv })`, with process values never overridden, as `loadEnvFiles` does.
  - **API and root files:** python-dotenv `dotenv_values`, run by the API's interpreter (`apps/api/.venv`, `python -I`); process values win as in pydantic-settings.
  - Loaders are resolved from the checker's own repository and run in memory against a copy of the assessed process environment, with debug loggers (`DEBUG`, `NODE_DEBUG`, `EXPO_DEBUG`) removed and console output suppressed. Python values return through a pipe and are never printed.
  - The checker's only text processing is a line scan for names (commented documentation and repeated assignments). A scanned name the parser did not produce is ignored.
  - Without the API interpreter, the checker warns and falls back to Node's parser. A missing client loader is an error, because the effective configuration cannot be assessed.
- **What is judged on effective values.**
  - Credential reuse: an effective public value equal to, or containing (≥16 characters), a private credential. Private credentials are taken as python-dotenv and as Node read them, conservatively, because Compose's parser is not run.
  - Readiness of every feature and startup value.
  - A new warning for a public value that resolves to empty.
- **References.** A conservative policy check applies to file-sourced public values (process values are never expanded by either loader). Any reference matched by the union of both loaders' syntaxes (`(?<!\\)\$\{?[\w.]+`), other than a same-client public variable, is an error.
- **Diagnostics.** They name only the public variable, an inventory name (or "a non-public variable (name not shown)"), the file or "process environment", the mode and the category. The previous `expands <text after $>` message could print a fragment of a value; that is removed.
- **Placeholder readiness (§7 finding).** `"changeme" # replace locally` and a public reference to an unset variable are now not configured: an optional feature is nonfatal and a required startup value is an error. "Configured" still means local presence only.
- **Differential regression.** `scripts/env-check.test.mjs` has 13 loader-differential cases. Each computes ground truth independently in the test through the loaders' own load paths: Vite `loadEnv`; Expo `loadProjectEnv(force)` writing to a copied system environment; python-dotenv with process precedence. It asserts that the checker's reuse verdicts (as a set of names), map readiness per mode and geocoding readiness agree, and also pins the expected leak set. Cases:
  - quoted private credential with an inline comment;
  - quoted public copy;
  - direct Mobile reuse;
  - production-override reuse;
  - process-override reuse;
  - public reference resolving to a private credential (process and file, Web and Mobile);
  - public→public→private reference;
  - public reference resolving to empty;
  - quoted placeholders with comments;
  - escaped and unescaped `$`, where the text after `$` must never appear;
  - valid independent quoted public credentials;
  - legitimate public expansion (Web and Mobile);
  - python-dotenv `#` semantics.

  Further tests cover effective placeholder readiness, loader debug switches (`DEBUG=*`, `EXPO_DEBUG`) and the migration-path diagnostics (§17.4). Every run asserts that no synthetic value, 8-character fragment or digest prefix appears in stdout or stderr.
- **Fail-before / pass-after.** Against the checkpoint checker: 9 failed / 22 passed. After: 31/31. Neither evidence log contains any synthetic fragment.
- **Additional probes (synthetic, not committed):**
  - a root `POSTGRES_PASSWORD='…' # pw` reused in `apps/mobile/.env.development.local` is an error;
  - `${GEOAPIFY_API_KEY:-default}` with a process value is an error (reuse and reference);
  - a process value containing `$` is literal and passes;
  - with `EXPO_NO_DOTENV=1`, Expo ignores files, and the checker agrees (the assessment is of the environment it runs in);
  - `NODE_DEBUG=*` printed 1.5 MB of Node module tracing with no synthetic value.
- **Compatibility.** Same command, read-only, network-free and provider-independent. On the owner's actual workspace, `npm run env:check` output is identical to the checkpoint checker (exit 0, 0 errors, 0 warnings). The environment-file architecture, credential placement and the 87-variable inventory are unchanged; the only inventory change is the attribute `alembic: true` on three existing entries. The check is not a proof that no secret can reach a client.

### 17.4 Process-only command documentation

- **A.** `docs/Environment Configuration.md` §5 now runs `uv run --no-sync python -m scripts.create_admin` from `apps/api`, the established invocation (T-13 report). The `apps/api/.env.example` comment names it too.
- **B.**
  - Alembic's `load_dotenv()` places every `apps/api/.env` entry in `os.environ` for migrations.
  - `migration_guard.verify_neon_control_plane` reads `NEON_API_KEY` from `os.environ` on the migration path, so the "has no effect" diagnostic was wrong.
  - The same false assumption applied to `TEST_DATABASE_NAME` (read by `alembic/env.py` as the approved disposable database) and `PGSSLROOTCERT` (asyncpg on the migration connection).
  - These three now carry `alembic: true`, and their warnings state that Alembic would apply a stored value to migrations. Levels are unchanged (warnings): the guards still validate the target.
  - `create_admin.py` and `provision_neon_staging_role.py` never load the file, so their inputs keep the accurate no-effect warning.
  - The command-only policy, guard errors and all migration safeguards are unchanged.
  - No administrative, migration or provisioning command was run.

### 17.5 Actual results (this cycle)

| Check | Result |
| --- | --- |
| Web | 404/404 tests in 38 files (397 + 2 rendering + 5 normalization); lint (0 warnings), typecheck, Prettier and production build pass; no duplicate test identities |
| `npm run test:env` | 31/31 (15 retained + 16 new) |
| `npm run env:check` on the workspace | Exit 0, 0 errors, 0 warnings (identical to the checkpoint) |
| API | `tests/unit/test_env_configuration.py` 3 passed (template comment change). No API runtime source changed; the prior 825 passed / 48 skipped evidence stands |
| Mobile | Not rerun: no Mobile source or shared-module change |
| T-24 PostgreSQL integration | Unchanged; still requires the mandatory PostgreSQL run |
| `git diff --check`, trailing whitespace | Clean |

No dependency, lockfile, migration, grant, role, policy, hosted, provider, database or credential change. No live provider call. The owner's env files were read only by the loaders and never modified.

**Remaining gates (unchanged):**
- mandatory PostgreSQL integration and final-revision CI;
- post-correction browser/API verification;
- owner visual approval;
- live Geoapify verification, attribution and fallback checks;
- hosted worker MIME verification;
- OPS-05 photo-inclusive LCP;
- T-25M physical-device and spoken accessibility;
- AUTH-02 authorization.

## 18. Environment checker security closure (Astra C1 and C2)

Checkpoint confirmed before editing: HEAD `3ecf9b4`, empty index, 49 payload files plus this report, all manifest hashes matching (`t26-root-cause-manifest.txt`), payload `b0581729…3762`, report `9f9fdfdf…9e2b`, full `75f8a206…4598`. Only `scripts/env-check.mjs`, its tests and the affected documents changed. No Web, API or Mobile runtime code changed.

### 18.1 C1: credential separation reported as passing when it could not be verified

- **Root cause.** When the API interpreter was missing or the Python subprocess failed, `readBackendValues` returned `null`. The checker then read the backend files with Node's parser, which differs from python-dotenv (for example, no `${VAR}` interpolation), and produced verdicts from that reading. Only `root`/`api` got a warning; `--app web` and `--app mobile` showed nothing. A credential that python-dotenv resolves was therefore missed with exit 0.
- **Reproduced on the checkpoint.** Synthetic fixture: `GEOAPIFY_API_KEY=${GEO_SOURCE_SYN}` in `apps/api/.env`, with the process value reused in the Web and Mobile files.

  | Mode | Checkpoint, venv present | Checkpoint, venv missing | Corrected, venv present | Corrected, venv missing |
  | --- | --- | --- | --- | --- |
  | all apps | exit 1, 2 reuse errors | **exit 0**, 0 errors, 1 warning | exit 1, 2 reuse errors | exit 3, 3 incomplete |
  | `--app web` | exit 1 | **exit 0**, 0 errors, 0 warnings | exit 1 | exit 3, 1 incomplete |
  | `--app mobile` | exit 1 | **exit 0**, 0 errors, 0 warnings | exit 1 | exit 3, 1 incomplete |

- **Correction (fail closed; no fallback parser).**
  - `readBackendValues` returns `{ ok, values }` or `{ ok: false, reason }`, with reasons `missing-interpreter`, `subprocess-failed`, `invalid-output` (non-JSON, a missing file entry or a non-string value) and `tracing-enabled` (§18.2).
  - Without the backend parser, backend files are used only for name checks (placement, templates, Git); no verdict depends on another parser.
  - The backend parser runs for every app filter. Every affected app reports `INCOMPLETE`:
    - Web and Mobile: "private/public credential separation … cannot be verified";
    - API and root: "readiness was not assessed", with startup and features "NOT ASSESSED".
  - A missing or failing client loader (Vite, Expo), or a loader result that is not an object, is also `INCOMPLETE` (previously an error, or silent for a failure).
  - Each message gives the category and the supported recovery: README "Install from a fresh clone", or `npm ci`. Raw loader output is never shown.
  - Exit status: `1` configuration errors; otherwise `3` when any verification is incomplete; `0` only when everything assessed completed; `2` usage. The summary line counts incomplete verifications and states "this result is not a pass".
  - Missing optional providers remain nonfatal when assessable. Without backend files, separation needs no backend parser, and process-injected private credentials are still compared.
- **Additional fail-open found and fixed.** The main-module guard compared `process.argv[1]` with the module path without resolving symlinks. Started through a symlinked path (for example macOS `/var` → `/private/var`), the checker did nothing and exited 0. The guard now compares real paths, and the tests assert that every run prints a report.

### 18.2 C2: subprocess debug disclosure

- **Root cause.** Git was spawned with the inherited `process.env`, before any debug handling. Node reads `NODE_DEBUG` once at startup, and child-process tracing prints each spawn's options, including `envPairs` and stdin `input`.
  - Verified with canaries: deleting `NODE_DEBUG` at runtime leaves `debuglog('child_process').enabled === true`, and both a child environment value and an `input` value were printed.
  - The checkpoint printed the synthetic `GEOAPIFY_API_KEY` 6 times on stderr under `NODE_DEBUG=child_process`.
- **Correction at the subprocess boundary.** `runSubprocess` is now the only spawn site. It uses `shell: false`, captured stdio that is never forwarded, a timeout and a buffer limit.
  - **Git:** an explicit environment of `PATH`, `HOME`, `XDG_CONFIG_HOME` and the Windows system variables, plus `LC_ALL=C`. No application, provider or `GIT_*` variable is passed.
  - **Python:** an empty environment, run with `-I -X utf8`. Only the process variables that the backend files reference as `${NAME}` (python-dotenv's interpolation syntax) are sent on stdin and installed as `os.environ` in the child. This preserves interpolation and process precedence. Arguments are file paths only.
  - **Tracing:** a call that carries values is refused while Node's cached child-process tracing is enabled (`tracing-enabled`, exit 3, "Rerun without NODE_DEBUG"). Calls without values (Git, or Python when nothing is referenced) still run, and their trace shows no credential.
  - **In-process loaders:** Vite and Expo start no subprocess. Their debug switches remain removed before import, and their console output is suppressed.
- **After.** Same scenario: 0 occurrences on stdout and stderr, while the trace is demonstrably active (5 `CHILD_PROCESS` lines).

### 18.3 Regression evidence

`scripts/env-check.test.mjs` gains 12 tests. The C1/C2 tests run a copy of the checker under test from a temporary checker repository, with the real `node_modules` linked and a chosen `apps/api/.venv`: absent, a failing interpreter, invalid JSON, an empty object, non-string values, or a link to the real venv. There is no test hook in the checker. The fake interpreters echo the synthetic credential on both streams, and every run asserts that stdout and stderr contain no synthetic value, 8-character fragment or digest prefix.

- **C1:**
  - parser available with distinct credentials: exit 0 for all, Web, Mobile and API;
  - parser available with reuse: exit 1 for all, Web and Mobile;
  - five failure modes × four filters: never 0, with the reason and the not-a-pass line; exit 3 with no configuration error;
  - recovery by linking the real venv: exact verdicts restored (0 or 1);
  - no backend files: optional providers nonfatal, and a process reuse is still detected;
  - client loaders missing: exit 3, while the API check passes.
- **C2,** under `NODE_DEBUG=child_process`, `DEBUG=*` and `EXPO_DEBUG=1`, with the credential in the process and the files:
  - a successful run (trace present, no disclosure) and reuse detection;
  - a refused value-carrying Python call (exit 3), which passes without tracing;
  - failing and garbage interpreters;
  - Git missing from `PATH`;
  - a root outside a Git repository.

| Run | Result |
| --- | --- |
| New suite against the checkpoint checker | 31 passed, 12 failed (all new C1/C2 tests) |
| `npm run test:env` (corrected) | **43/43** (31 retained, including all loader-differential tests, + 12 new) |
| `npm run env:check` on the workspace | Exit 0, 0 errors, 0 warnings, 0 incomplete; report body identical to the previous cycle |
| `node --check`, Prettier, `git diff --check` | Clean |

Neither suite log contains any synthetic fragment. The Web (404/404), API (825 passed / 48 skipped) and §17 evidence is reused: no application source changed.

### 18.4 Self-review (subprocess and failure exit paths)

- **Spawn sites.** Only `runSubprocess` remains: Git (`rev-parse`, `check-ignore`, `ls-files`) and one Python call.
- **Arguments.** Repository-relative paths, the root and Python's fixed program; no value.
- **Environments.** Explicit, as above.
- **Outputs.** Python stdout is parsed in memory and validated; stderr is discarded. Git output is unused beyond the exit status.
- **Failure mapping.**
  - Git unavailable or failing: `null`, then "Not a Git work tree" or ignore/tracking errors (exit 1).
  - Python: each failure maps to a fixed category (exit 3).
  - Client loader: missing, throwing or invalid result maps to incomplete (exit 3).
  - Unexpected exceptions terminate nonzero.
- **Limits.** The check still does not verify hosted settings and is not a proof that no secret can leak.

**Remaining gates (unchanged):**
- mandatory PostgreSQL integration and final-revision CI;
- post-correction browser/API verification;
- owner visual approval;
- live Geoapify verification, attribution and fallback checks;
- hosted worker MIME verification;
- OPS-05 photo-inclusive LCP;
- T-25M physical-device and spoken accessibility;
- AUTH-02 authorization.

## 19. Environment checker final boundary corrections (Astra C1, C2, missing-loader isolation)

Checkpoint confirmed before editing: HEAD `3ecf9b4`, empty index, 49 payload files plus this report, all hashes matching `t26-env-security-manifest.txt`, payload `02c2e775…044c`, report `e406e0de…9ef2`, full `a781d359…6a69`. Only `scripts/env-check.mjs`, its tests, `docs/Environment Configuration.md` and this report changed. There is no application runtime change.

### 19.1 C1: loader output completeness

- **Root cause.** The backend result was validated only structurally (one map of strings per file). The checker had no inventory of what python-dotenv should have returned, so a response missing a key was accepted.
- **Correction (no new parser).** The backend loader protocol has two python-dotenv stages.
  - **`meta`** uses python-dotenv's own `parse_stream` and `parse_variables` and returns each binding: key, line, extent in UTF-16 units, error flag, has-value, needed names. Node checks it structurally:
    - the bindings must tile the (newline-normalized) file exactly, with consistent line numbers;
    - a keyed binding must begin with its key (after whitespace, `export` or a quote);
    - a keyless valid binding may contain only blank or comment lines.
  - **`values`** must return exactly the inventoried keys, with python-dotenv's last-wins duplicate semantics. Values must be strings, except null for a final valueless declaration.
  - Any omission, extra key, type mismatch, missing file map or untiled text gives `invalid-output`: INCOMPLETE, with exit 3 unless a configuration error gives exit 1.
  - A statement python-dotenv cannot parse is a configuration error, reported by line number only ("the API ignores it").
  - The Node reading of private credentials, a conservative addition, is now applied only to the root Compose file. `apps/api/.env` is judged exactly as python-dotenv reads it, so a later valueless declaration correctly supersedes an earlier value.
- **Reproduced.** An interpreter that runs the real one but removes only `GEOAPIFY_API_KEY` from its output, with the key reused in the Web and Mobile files:

  | Mode | Checkpoint | Corrected |
  | --- | --- | --- |
  | all apps | **exit 0**, reuse missed | exit 3, 3 incomplete |
  | `--app web` | **exit 0**, reuse missed | exit 3, 1 incomplete |
  | `--app mobile` | **exit 0**, reuse missed | exit 3, 1 incomplete |

### 19.2 C2: subprocess input minimization

- **Root cause.** The values sent to Python were chosen by scanning raw file text for `${NAME}`, so a reference inside a comment sent its process value. Under tracing it also refused the run, giving a false INCOMPLETE.
- **Correction.**
  - The needed names come from the `meta` stage, which receives no process value: python-dotenv's tokenizer runs on parsed values only. A name is needed only when no earlier binding in the same file defines it, matching `dotenv_values` (override=True).
  - The `values` stage then receives only needed names that exist in the process environment. Comments, inline comments, names bound earlier and unset names send nothing.
  - Interpolation, process precedence, quoting, fail-closed behaviour and the tracing refusal are unchanged. The `values` stage is refused under tracing only when it would carry a value.
- **Reproduced.** Comment-only `${PROBE_INPUT}` (full-line and inline) with `NODE_DEBUG=child_process`. The checkpoint gave **exit 3 (false INCOMPLETE)**. The corrected checker gives exit 0 with the trace active (6 lines), the probe value absent from both streams, and empty stdin input in the trace.

### 19.3 Missing-loader test isolation

- **Defect.** The negative fixture relied on its temporary directory having no ancestor `node_modules`. Node searches every ancestor, so in another layout (for example a temporary directory inside a workspace) the installed loaders were resolved and the missing condition was not exercised.
- **Checker correction.** Vite and `@expo/env` are resolved only from the checker repository's own installation (`apps/<app>/node_modules`, then `node_modules` at the workspace root). An unrelated ancestor installation can no longer stand in for a missing loader.
- **Test correction.** The negative checker repository is now placed under a directory whose `node_modules` does provide Vite and `@expo/env`. The test asserts that:
  - plain Node resolution reaches them from outside the checker repository;
  - the checker repository contains no installation;
  - `--app web`, `--app mobile` and all apps return INCOMPLETE with exit 3, and `--app api` exits 0;
  - the healthy layout exits 0.

  The result is therefore deterministic regardless of where the temporary directory lives (macOS, Linux, CI). Against the checkpoint checker this test fails, because the ancestor installation is used.

### 19.4 Results

| Run | Result |
| --- | --- |
| New suite against the checkpoint checker | 42 passed, 10 failed (all new tests and the isolated missing-loader test) |
| `npm run test:env` (corrected) | **52/52**: the 43 previous tests (the missing-loader test now isolated) plus 9 new |
| `npm run env:check` on the workspace | Exit 0; 0 errors, 0 warnings, 0 incomplete |
| `node --check`, Prettier, `git diff --check` | Clean |

**New tests:**
- six tampering interpreters (dropped private key, dropped ordinary key, extra key, null value, dropped binding, relabelled binding) × four filters, with recovery;
- valid empty value, valueless declaration, duplicates (last wins; a later valueless declaration supersedes) and an invalid statement;
- comment-only references under tracing, × four filters;
- quoted `#` (a real reference), a legitimate reference with process precedence, file-bound and unset references.

All runs assert that no synthetic value or fragment appears on stdout or stderr. Web (404/404), API (825 passed / 48 skipped), Mobile and the §17/§18 evidence are reused unchanged.

### 19.5 Loader protocol review (bounded)

- **Input selection.** `meta` gets nothing. `values` gets only needed names that exist in the process. Arguments are a stage name and file paths only.
- **Output completeness.** Exact tiling, then the key inventory, then the exact value-key set and types. There is no partial acceptance.
- **Failure handling.** Missing interpreter, non-zero exit, unparsable or incomplete output, and tracing refusal all map to fixed categories and INCOMPLETE. Invalid statements are configuration errors. Client loader missing, throwing or invalid gives INCOMPLETE.
- **Subprocess isolation.** `runSubprocess` is unchanged. Python gets an empty environment and Git a minimal one. No shell is used, and output is captured, never forwarded.
- **Diagnostic safety.** Diagnostics show only names, file names, line numbers, modes and categories.
- **Limitations (fail closed, recorded).**
  - The checker trusts the repository's own interpreter to report needed names; a tampered interpreter could request a referenced process value, which goes only to that interpreter.
  - A UTF-8 byte-order mark before the first key, or a single-quoted key containing spaces, gives INCOMPLETE rather than a guessed verdict.
  - The check does not verify hosted settings and is not a proof that no secret can leak.

**Remaining gates (unchanged):**
- mandatory PostgreSQL integration and final-revision CI;
- post-correction browser/API verification;
- owner visual approval;
- live Geoapify verification, attribution and fallback checks;
- hosted worker MIME verification;
- OPS-05 photo-inclusive LCP;
- T-25M physical-device and spoken accessibility;
- AUTH-02 authorization.

## 20. Single remaining C1 correction: quoted backend keys

Checkpoint confirmed before editing: HEAD `3ecf9b4`, empty index, all 50 hashes matching `t26-final-boundary-manifest.txt`, payload `0c8f9ddc…d0eb`, full `d35a6854…d9a3`. Only `scripts/env-check.mjs`, its tests, `docs/Environment Configuration.md` and this report changed.

- **Root cause.** After python-dotenv's output had been validated (§19.1), the checker passed the values through `parseEnv`, a Node line scan for assignment names. That scan does not recognise `'GEOAPIFY_API_KEY'=…`, which python-dotenv accepts, so the credential was dropped before comparison.
- **Correction (no new regex or quoted-key case).** A file's assignments now come only from its loader's output:
  - backend files use `readBackendValues`, which now also returns the validated key inventory, with values taken from `dotenv_values`;
  - client files use the Node `util.parseEnv` result.

  The redundant scan was removed from every decision path that consumes assignments: credential reuse, per-file checks and readiness, cross-application duplicates and effective-value attribution.
- **Effective-value attribution.** A client value that is in neither the process nor an inventoried file is now kept and checked as a loader-derived value instead of being skipped silently. Example: `VITE_USER_NODE_ENV`.
- **Remaining scan.** The client "assigned more than once" diagnostic still uses the name scan, because Node's parser collapses repeats. It is a diagnostic only and does not decide credential comparison. Backend repeats come from the python-dotenv inventory.
- **No backend parser.** Backend names then come from Node's parser with unknown values, and the result is INCOMPLETE as before (§18).

**Reproduction** (`'GEOAPIFY_API_KEY'=${PROBE_INPUT}`, synthetic process value reused by Web and Mobile):

| Mode | Checkpoint | Corrected |
| --- | --- | --- |
| all apps | **exit 0**, reuse missed | exit 1, 2 reuse errors |
| `--app web` | **exit 0**, reuse missed | exit 1, reuse error |
| `--app mobile` | **exit 0**, reuse missed | exit 1, reuse error |

**Results:**

| Run | Result |
| --- | --- |
| New test against the checkpoint checker | Fails on the single-quoted form (`0 !== 1`) |
| `npm run test:env` (corrected) | **53/53**: the 52 tests from §19 plus 1 new |
| `npm run env:check` on the workspace | Exit 0; 0 errors, 0 warnings, 0 incomplete |
| `node --check`, Prettier, `git diff --check` | Clean |

The new test covers four key forms: unquoted, single-quoted, and both of those interpolated from a process value.
- With the value reused in Web and Mobile, all apps, `--app web` and `--app mobile` exit 1, report reuse and are never INCOMPLETE.
- With distinct, legitimate browser keys, every filter exits 0.
- A quoted key also configures the API's Geocoding feature.

No value appears in any output. The protections in §17–§19 are preserved, as the unchanged tests show: completeness, input minimization, tracing refusal, missing-loader isolation, process precedence, duplicate and valueless semantics, placeholder readiness and value-silent diagnostics. API, Web and Mobile application suites were not rerun; their evidence is unchanged.

**Remaining gates (unchanged):**
- PostgreSQL integration and final-revision CI;
- browser/API verification;
- owner visual approval;
- live Geoapify attribution and fallback checks;
- hosted worker MIME verification;
- OPS-05;
- T-25M physical-device accessibility;
- AUTH-02.

## 21. Premium map visual refinement (visual-only delta after independent technical acceptance)

**Accepted checkpoint (independently accepted, verified before editing):** HEAD `3ecf9b4`, empty index, 49 payload files plus this report, all hashes matching `t26-quoted-key-manifest.txt`, payload `3a381778…f4b4`, report `d65160c1…80f7`, full `0b9bea3f…88f3`.

Frozen and unchanged: backend API, geographic privacy, bbox validation and serialization, `applied_bbox` confirmation, discovery concurrency and cache provenance, rejected-area handling, the environment checker and its tests, environment loading, credentials, authentication, schemas, the MapLibre worker loader and native code. No new dependency.

### 21.1 Visual changes

- **Base map.** The public discovery style changed from `osm-bright` to Geoapify **Positron** (`https://maps.geoapify.com/v1/styles/positron/style.json`).
  - The existing `buildGeoapifyStyleUrl` and the origin-restricted browser key are reused. No style JSON is maintained locally and no layer is modified.
  - The owner wizard keeps `osm-bright`.
- **Attribution: one area, no duplicates.**
  - The duplication came from the application always adding all three credits as `customAttribution` while the live style also contributes its own source attribution. MapLibre removes only identical or substring entries, so differing HTML was shown twice.
  - The single `AttributionControl` (non-compact, bottom-right) is now added when the style has loaded, behind the existing loading overlay. It shows the style's own source credits plus only the required credits that no style source already carries with both their wording and their link (`missingMapCredits`).
  - "© Geoapify" does not satisfy "Powered by Geoapify", and wording without a link does not satisfy a credit, so required links are never lost.
  - The live Positron attribution text has not been inspected, because no provider request was authorized. Whichever credits it carries, each required credit appears once.
- **Markers** (CSS only; marker logic unchanged):

  | State | Appearance |
  | --- | --- |
  | Default | White pill, Deep Indigo `#312E81` price, hairline indigo border, restrained two-layer shadow, 13 px bold, 30 px high |
  | Hovered (or card hovered) | Lavender fill, indigo outline, 1.06 lift |
  | Selected | Royal Violet `#6D4AFF` with white price, 1.1 lift, violet shadow, wrapper z-index 3 (unchanged logic) |
  | Keyboard focus | 2 px violet outline with a 3 px gap; indigo on the selected pin |
  | Cluster | Deep Indigo disc with the actual count and a soft halo; violet when highlighted |

- **Controls.**
  - Zoom: 12 px radius, border and card shadow; 40 px buttons, 44 px on coarse pointers.
  - "Search this area": white pill with indigo text, border and card shadow.
  - Coverage note and "Zoom in" hint: border and card shadow.
  - Show list / Show map: hover state only.
  - Attribution: ivory background, 11 px, readable link underline.
- **Preview.**
  - The card is slightly tighter (352 px on desktop) with a border.
  - The photo is 104 px; without a photo there is a neutral bed-icon fallback (previously no image).
  - Name in Deep Indigo; location, approximation and distance in muted text; rent in bold indigo.
  - Availability badge and "View details" are unchanged. Close remains 44 px.
  - The stack chooser uses the same width and border.
- **Distance wording.** `formatStraightLineDistance` appended ", straight-line (approximate)" to the API's full label, which already states it. On the checkpoint, the API label `2.3 km from Sikkim Manipal Institute (straight-line, approximate)` rendered as `… (straight-line, approximate), straight-line (approximate)`. A label that already says "straight-line" is now shown as is. The short-label format accepted in T-25 (`1.4 km, straight-line (approximate)`) is unchanged. The fix applies to both the preview and the card, with no card layout change.

### 21.2 Verification

| Check | Result |
| --- | --- |
| Affected Web tests (map, search page, property card, map panel) | 153/153 |
| Complete Web suite (final candidate) | **408 passed in 38 files** (404 previous + 4 new) |
| ESLint `--max-warnings 0`, `tsc --noEmit`, production build, Prettier | Pass |
| Build output | `maplibre-gl-worker-<hash>.mjs` still emitted; no `osm-bright` in the search chunk; MapLibre still a lazy chunk |

**New tests:**
- Positron URL and configuration with the browser key only.
- `missingMapCredits`: none, all, partial, wording without a link, "© Geoapify" versus "Powered by Geoapify".
- Distance wording.
- Page-level single-attribution behaviour with a provider-like style: only missing credits are added, or none when the style carries all three.
- The accepted attribution assertion is tightened to exactly one control, with each credit once and with its link.

Existing tests for marker states and logic, cluster and same-ID reconciliation, card/map synchronization, preview rendering, mobile return-to-list, map-failure fallback, area search, list-first loading without map requests and worker registration pass unchanged. API, Mobile and environment-checker suites were not rerun (frozen).

### 21.3 Visual evidence (fixture evidence, not live Geoapify)

**Fixture setup:**
- Chrome headless (SwiftShader WebGL) against a scratchpad-only stub API on `127.0.0.1:8000`, serving 11 synthetic listings (one without coordinates, two coincident) with the T-25 dev photos.
- A local fixture style (plain light background and coordinate grid, attribution "Local fixture style — not provider tiles") through the dev-only `VITE_MAP_FIXTURE_STYLE_URL`.
- Vite dev on port 5199; the pre-existing process on 5173 was untouched.
- Every non-local host was unresolvable. The only external attempt was the existing Google Fonts link in `index.html`, which was blocked, so the screenshots use fallback fonts.
- **No Geoapify request was made, so the screenshots do not show Positron tiles.**

Path prefix: `/private/tmp/claude-501/s/732865923710/scratchpad/t26vis/shots/`.

| File | Shows |
| --- | --- |
| `01-desktop-list-map.png` | 1440 px desktop, 60/40 list and map, white price pills, indigo clusters, controls, coverage note |
| `02-desktop-selected-preview.png` | Selected Royal Violet pin (computed `rgb(109,74,255)`, white text, z-index 3), synchronized card, compact preview with single distance wording |
| `03-mobile-map.png` | 390 px map view: pills, clusters, zoom, Show list and one attribution line with all three credits |
| `04-mobile-selected-preview.png` | Mobile preview; no overlap among preview, Show list and attribution (measured) |
| `05-mobile-list.png` | List-first mobile with the floating Show map |
| `06-narrow-320-map-controls-attribution.png` | 320 px: attribution fully visible, no overlap with Show list or zoom, horizontal overflow 0, 44 px zoom buttons |

**Measured in the browser:**
- One `.maplibregl-ctrl-attrib`, with links to openmaptiles.org, geoapify.com and openstreetmap.org/copyright, each once.
- Default pin: white background, `rgb(49,46,129)` text.

### 21.4 Scope requiring separate owner authorization (live visual verification)

Load `/search` with the origin-restricted browser key against:
- `GET https://maps.geoapify.com/v1/styles/positron/style.json?apiKey=<browser key>`;
- the style's TileJSON, vector tiles, sprites and glyphs requested by MapLibre.

This means one desktop and one mobile session, to confirm:
- Positron rendering and readability under the markers;
- the live attribution text, with each credit once and linked;
- tile-failure notices.

No key value is to be printed.

**Remaining gates:**
- final-candidate PostgreSQL integration;
- final-revision CI;
- browser/API verification;
- **owner visual approval**;
- live Geoapify style, tile, attribution and fallback checks;
- hosted MapLibre worker `.mjs` MIME verification;
- OPS-05 photo-inclusive LCP under 2.5 s;
- T-25M physical-device and spoken accessibility;
- separate AUTH-02 authorization.

## 22. Controlled live Geoapify verification and duplicate-attribution correction

**Authorization:** owner-authorized, bounded live verification with the existing origin-restricted browser key. Checkpoint before verification: payload `f79ced5e…29dc`, report `ce845f77…da3d`, full `aaadff2a…9957` (`t26-visual-refinement-manifest.txt`), all hashes matching, empty index.

### 22.1 Method

- **Map:** real Geoapify Positron (style, tiles, sprites and fonts). **Listings: synthetic**, from a scratchpad-only stub API on `127.0.0.1:8000` (11 listings, T-25 dev photos). No database was used.
- **Page:** the owner's existing Vite dev server on `127.0.0.1:5173`, used read-only and left running. No fixture style override; the browser key comes from `apps/web/.env.local`, checked by name only.
- **Browser:** Chrome headless (SwiftShader WebGL). Every host except `127.0.0.1` and `*.geoapify.com` was unresolvable. Worker network traffic was captured through auto-attached worker sessions (desktop session excepted, see §22.5).
- **Sessions:** one desktop (1440 × 900), one mobile (390 × 844), and two failure runs using browser-side request blocking (no quota exhaustion).
- **Key safety:** request URLs were recorded as origin + path only; console text was redacted. A scan of all 18 output files found the key value in none. Screenshots contain no URLs.

### 22.2 Observed provider results

| Request (path only) | Result |
| --- | --- |
| `/v1/styles/positron/style.json` | 200 `application/json` |
| `/v1/styles/positron/data.json` (TileJSON) | 200 `application/json` |
| `/v1/styles/positron/sprite@2x.json` / `sprite@2x.png` | 200 JSON / 200 `image/webp` |
| `/v1/styles/positron/fonts/Metropolis Regular,Noto Sans Regular/{range}.pbf` | 200 `application/x-protobuf` |
| `/v1/tile/vector/{z}/{x}/{y}.pbf` (from the MapLibre worker) | 200 `application/x-protobuf` (6 in the mobile session) |
| MapLibre worker (dev server, `/@fs/…/maplibre-gl-worker.mjs`) | 200 `text/javascript`; tiles fetched and rendered in the worker |

No console errors. The only other external origin attempted was the existing Google Fonts link, which was blocked.

### 22.3 Observed behaviour

| Check | Result |
| --- | --- |
| Roads, terrain, water | Clearly readable under the pins |
| Place labels | Sparse at the fitted zoom (e.g. "PENLONG", "RANIPOOL"; no "Gangtok" label). Owner visual decision |
| Price pins | White pills clearly distinguishable on Positron |
| Selected pin | Computed `rgb(109,74,255)` with white text, z-index 3 |
| Preview | Usable on desktop and mobile |
| Mobile overlap | None among preview, zoom, Show list and attribution; attribution fully in viewport; overflow 0 |
| Desktop overlap | None among preview, zoom and attribution |
| Mobile list-first | 0 map or provider requests before "Show map" |
| Return to list | "Show list" returns to the list (normal and failure runs) |
| Style blocked (mobile) | Request blocked in the browser (nothing sent). "The map could not be loaded… list, filters and pagination still work" with Retry map; Show list works |
| All tiles blocked from the start (desktop) | Style assets loaded and 16 tile requests were blocked. Because this happens before load, the full map-failure notice appears (accepted design); all 11 cards keep working |

### 22.4 Defect found and corrected: duplicate "Powered by Geoapify"

- **Observed live:** one attribution area, but `Powered by Geoapify | Powered by Geoapify | © OpenMapTiles © OpenStreetMap contributors`. The first copy was the application's (`rel="noopener noreferrer"`).
- **Live style credits:** `Powered by <a href="https://www.geoapify.com/" target="_blank">Geoapify</a>`, `<a href="https://openmaptiles.org/" target="_blank">© OpenMapTiles</a>` and `<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a> contributors`.
- **Cause (introduced in §21):** `missingMapCredits` matched the wording "Powered by Geoapify" against raw HTML, which the style splits across markup.
- **Correction (`map-config.ts` only):** wording is matched on the tag-stripped visible text; the link requirement is still checked on the HTML. With the live style the application now adds no credit, and every required credit and link is shown exactly once, from the style itself. A style lacking any credit or its link still gets the application's copy.
- **Regression (`map-core.test.ts`):** the exact live wording, both as one source string and as two sources. It asserts that nothing is added, that each credit's text appears once, and that each required link appears once. It also asserts that the split wording without its link still counts as missing.
- **Fail-before / pass-after:** against the previous `missingMapCredits` the regression fails (`expected [ Array(1) ] to deeply equal []`: the application's duplicate). It passes after the correction.

### 22.5 Verification of the correction

| Check | Result |
| --- | --- |
| Affected Web tests (map, search page, property card, map panel) | 154/154 (153 + 1 new) |
| `tsc --noEmit`, ESLint, Prettier | Pass |

The full Web, API, Mobile and environment-checker suites were not rerun, as instructed. No additional provider request was made after the correction, so the corrected attribution is verified by the regression against the observed live wording, **not** by a second live render.

### 22.6 Limitations

- The worker was verified on the dev server (`/@fs/…mjs`); the hosted production `.mjs` MIME check is still pending.
- Verified from a local origin (`127.0.0.1:5173`), not the hosted domain.
- The post-load "Some map tiles could not be loaded" notice was not triggered live; unit tests cover it.
- Desktop attribution: present, one area, no overlap with zoom or preview. Its in-viewport position after the sticky map settles was not measured live (the capture scroll stopped before the sticky point, and the tile-blocked run had no map).
- In the desktop session, worker tile requests were not captured (capture was added for later sessions); tiles visibly rendered.
- In the tile-blocked run, the style assets were requested twice; the cause was not determined.
- Google Fonts were blocked, so screenshots use fallback fonts.

**Screenshots (real Positron, synthetic listings):** `/private/tmp/claude-501/s/732865923710/scratchpad/t26live/shots/` — `desktop-1-map.png`, `desktop-2-selected-preview.png`, `mobile-1-map.png`, `mobile-2-selected-preview.png`, `mobile-3-returned-to-list.png`, `fail-style.png`, `fail-tiles.png`. They were taken before the correction, so they show the duplicate credit.

**Remaining gates (unchanged):**
- final-candidate PostgreSQL integration;
- final-revision CI;
- browser/API verification;
- owner visual approval;
- hosted live Geoapify verification on the production domain (style, tiles, attribution, fallback);
- hosted MapLibre worker `.mjs` MIME verification;
- OPS-05 photo-inclusive LCP under 2.5 s;
- T-25M physical-device and spoken accessibility;
- separate AUTH-02 authorization.

## 23. Final attribution correction: structured credit validation

**Checkpoint (verified before editing):** HEAD `3ecf9b4`, empty index, all hashes matching `t26-live-attribution-manifest.txt`, payload `b30541ad…0ede`, report `f2c99753…4773`, full `c3dd56bc…a349`. Changed: `apps/web/src/lib/map/map-config.ts`, `apps/web/src/lib/map/map-core.test.ts` and this report. No backend, environment-checker, worker, Mobile or other UI change, and no dependency.

**Defect.** `missingMapCredits` accepted:
- "OpenStreetMap" without the mandatory "contributors" wording;
- any link whose `href` text began with an approved host, so for example `www.geoapify.com.attacker.example` passed;
- a correct link anywhere in the attribution, so wording and link were not associated with each other.

**Correction.** Each style attribution is parsed with the browser's inert `DOMParser` (no custom parser). A credit is recognised only through one `<a href>` element that meets all of these:

| Requirement | Detail |
| --- | --- |
| Destination | Parsed with `URL`: `https:`, an exact approved hostname (`www.geoapify.com` / `geoapify.com`; `openmaptiles.org` / `www.openmaptiles.org`; `www.openstreetmap.org` / `openstreetmap.org`), no explicit port. OpenStreetMap also requires the path `/copyright` |
| Link text | Names the source |
| Wording | The complete required wording ("Powered by Geoapify", "© OpenMapTiles", "© OpenStreetMap contributors") appears in the link's segment: its own text plus the adjacent sibling text up to the nearest `\|` separator. So the live Positron markup `Powered by <a …>Geoapify</a>` and `<a …>© OpenStreetMap</a> contributors` is recognised |

When a credit is not confidently recognised, or no `DOMParser` exists, the application keeps its own canonical credit, so no mandatory credit or link can be lost. The exact live Positron attribution (§22.4) still adds nothing, so each credit appears once.

**Regression.** A table-driven test of 15 cases, alongside all existing attribution regressions (§21–§22), which are unchanged and pass:
- exact live Positron attribution;
- valid wording split across markup;
- OpenStreetMap without "contributors";
- OpenStreetMap link to the wrong path;
- Geoapify hostname-suffix impersonation, a lookalike host and plain `http`;
- correct wording with no link, or with an unparsable link;
- correct link with missing wording, or with other wording ("© Geoapify");
- an unrelated correct link elsewhere;
- wording separated from its link by a `|` separator;
- an OpenMapTiles link used for the OpenStreetMap wording;
- nothing provided.

| Run | Result |
| --- | --- |
| Table against the checkpoint `map-config.ts` | **5 failed** / 44 passed in `map-core.test.ts`: OSM without "contributors", OSM wrong path, hostname-suffix impersonation, plain `http`, unrelated correct link elsewhere |
| Corrected | All pass. Affected tests (`lib/map`, `SearchResultsMap`, `components/map`): **142/142** |
| ESLint, `tsc --noEmit`, Prettier, `git diff --check` | Pass |

Full application suites were not rerun, and no provider call was made.

**Remaining gates (unchanged):**
- final-candidate PostgreSQL integration;
- final-revision CI;
- browser/API verification;
- owner visual approval;
- hosted live Geoapify verification on the production domain (style, tiles, attribution, fallback);
- hosted MapLibre worker `.mjs` MIME verification;
- OPS-05 photo-inclusive LCP under 2.5 s;
- T-25M physical-device and spoken accessibility;
- separate AUTH-02 authorization.

## 24. Attribution matcher: phrase must overlap the source name inside its link

**Checkpoint (verified before editing):** HEAD `3ecf9b4`, empty index, all hashes matching `t26-attribution-final-manifest.txt`, payload `99e01127…edb9`, full `4951b2f4…2f2c`. Changed: `apps/web/src/lib/map/map-config.ts`, `apps/web/src/lib/map/map-core.test.ts` and this report.

**Defect (Astra).** `Powered by Geoapify. For help see <a href="https://www.geoapify.com/docs/">Geoapify documentation</a>` suppressed the canonical Geoapify credit. The required phrase only had to appear somewhere in the link's segment, not in association with the link itself.

**Correction (narrow; same segment: link text plus adjacent text up to the nearest `|`).** A link now satisfies a credit only if one occurrence of the complete required phrase meets both conditions:
- it contains the link's whole visible text;
- its source name ("Geoapify", "OpenMapTiles", "OpenStreetMap") lies inside the link.

The destination checks of §23 are unchanged. Anything else, including a link whose text extends beyond the phrase, is treated as unrecognised, and the canonical credit is kept. The recorded Positron markup (`Powered by <a …>Geoapify</a>`, `<a …>© OpenMapTiles</a>`, `<a …>© OpenStreetMap</a> contributors`) still adds nothing.

**Regression** (added to the §23 table; all earlier attribution regressions unchanged):

| Case | Expected |
| --- | --- |
| Astra probe (exact markup) | Adds the Geoapify credit |
| `© OpenMapTiles. Schema: <a …/schema/>OpenMapTiles schema</a>` | Adds the OpenMapTiles credit |
| `© OpenStreetMap contributors, see <a …/copyright>OpenStreetMap licence</a>` | Adds the OpenStreetMap credit |
| `Powered by <a …>Geoapify documentation</a>` (ambiguous) | Adds the Geoapify credit |
| `<a …>© OpenStreetMap contributors</a>` (link covers the phrase) | Adds nothing |
| `© <a …>OpenStreetMap</a> contributors` (phrase split around the link) | Adds nothing |

| Run | Result |
| --- | --- |
| Table against the checkpoint `map-config.ts` | **4 failed** / 51 passed: the probe, the OpenMapTiles and OpenStreetMap equivalents, and the ambiguous case |
| Corrected, affected tests (`lib/map`, `SearchResultsMap`, `components/map`) | **148/148** |
| ESLint, `tsc --noEmit`, Prettier, `git diff --check` | Pass |

No full application suite rerun and no provider call.

**Remaining gates (unchanged):**
- final-candidate PostgreSQL integration;
- final-revision CI;
- browser/API verification;
- owner visual approval;
- hosted live Geoapify verification on the production domain;
- hosted MapLibre worker `.mjs` MIME verification;
- OPS-05 photo-inclusive LCP under 2.5 s;
- T-25M physical-device and spoken accessibility;
- separate AUTH-02 authorization.

## 25. Final-candidate integration verification (owner-authorized)

**Accepted checkpoint (verified before testing; implementation frozen):** HEAD `3ecf9b4`, empty index, all 50 hashes matching `t26-attribution-overlap-manifest.txt`, payload `f86432bd…932d`, report `ecb261ec…f65e`, full `692d1235…6dcd`. No source file changed during this verification; only this report changed. The payload fingerprint is preserved.

Evidence path prefix: `/private/tmp/claude-501/s/732865923710/scratchpad/t26integ/`. The §13 evidence scripts no longer existed, so equivalent scratchpad-only tools were rebuilt (`dbtool.py`, `runpg.py`, `rungate.py`, `runapi.py`, `forwarder.mjs`, `integ.mjs`, `cleanup.py`). The repository's mandatory test module and CI gate were used unchanged.

### 25.1 Target, identity and baseline

- **Docker.** Docker Desktop was not running. It was started; the existing `dormiostay-postgres-1` (`127.0.0.1:5433`) and `dormiostay-redis-1` containers started themselves. It was quit afterwards. No container, volume or image was created or removed.
- **Target.** Only `dormiostay_t03_test_t24`. Connection URLs were derived in memory from `apps/api/.env` after asserting a local `127.0.0.1:5433` host; they were never printed (outputs were checked for them).
- **Identity verified before any write:**
  - runtime connection: database `dormiostay_t03_test_t24`, role `dormiostay_app`, not superuser, no `BYPASSRLS`;
  - direct connection: the same database, local administrative role.
- **Untouched:** the main local `dormiostay` database and hosted Neon.
- **Baseline** (`baseline.json`, taken in a `REPEATABLE READ, READ ONLY` transaction): 23 tables with row counts, full-content MD5s and primary-key sets; policies; table, column and routine grants; `dormiostay%` roles; RLS/forced-RLS flags; Alembic `0009_public_listing_owner_set`. Key counts `properties` 11, `users` 31, `audit_logs` 74 match the §13.4 post-cleanup state.

### 25.2 Mandatory PostgreSQL integration

Run: `T06_POSTGRES_TEST=1`, runtime role `dormiostay_app`, `DATABASE_URL_DIRECT` for the established `ANALYZE` step. Command: `pytest tests/integration/test_t24_property_search_postgres.py --junitxml …` (`t24-junit.xml`).

| Executed identity | Result |
| --- | --- |
| `test_t24_01_search_filters_sorting_privacy_and_rls[asyncio]` | passed |
| `test_t24_02_thousand_listing_search_performance[asyncio]` | passed |
| `test_t24_03_public_listing_owner_set_security_and_equivalence[asyncio]` | passed |
| `test_t24_04_viewport_bbox_privacy_filters_and_pagination[asyncio]` | passed |

- **JUnit:** tests 4, failures 0, errors 0, **skipped 0**, 2.95 s.
- **Gate:** `scripts/check_t06_pg_junit.py --suite t24`, run with the CI opt-in and disposable target: **`T24_PG_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`**. Run without them it is correctly refused.
- **Coverage.** `test_t24_04` (§13.2) asserts:
  - public-coordinate-only filtering and the private-coordinate regression;
  - inclusive edges;
  - exact counts and stable, disjoint pagination under four sorts;
  - filters intersected with the area;
  - canonical `applied_bbox` on area responses and its absence on ordinary ones;
  - byte-identical non-`bbox` compatibility;
  - `422` for invalid bounds;
  - use of the public projection only.

**Performance** (1,050 listings; all under the 500 ms and ≤ 15-statement limits):

| Scenario | Time | Statements |
| --- | --- | --- |
| `bbox_viewport` | 21.2 ms | 8 |
| `bbox_combined` | 51.5 ms | 10 |
| Other scenarios | 13.4–66.9 ms | 9–10 |

### 25.3 Real browser/API verification

**Setup:**
- The repository FastAPI app ran from a scratchpad working directory, so no `.env` file was read. It ran on loopback `:8001` with explicit process settings only: the runtime-role URL of the disposable database, `AUTH_ENDPOINTS_ENABLED=true` (required for discovery routes, as in §13.3; not AUTH-02 activation), a random per-process CSRF secret, rate limits off, and no provider keys.
- A loopback forwarder on `:8000` relayed `/api/v1` unchanged, logged method, path and status, and served only the local fixture map style.
- The Vite dev server ran on `:5180` with `VITE_MAP_FIXTURE_STYLE_URL`.
- Headless Chrome resolved only `127.0.0.1`. The existing Google Fonts link was blocked, and **no provider request was possible**.

**Data:** the synthetic T-24 fixtures written by §25.2, centred on the isolated `T26City` area (20 listings, two pages). The fixture style's grid does not cover that area, so the map background is plain; the markers are real.

**Result (`integ.mjs`, `integ-result.json`): 29/29 passed, on two consecutive runs.**

| Area | Checks (all pass) |
| --- | --- |
| Initial list | Ordinary request without `bbox` (200); cards equal API page-1 order; "20 properties found"; markers represent exactly the page items with public coordinates; plain response has no `applied_bbox` |
| Selection | Marker opens the preview for that property; card shows "Shown on map"; Escape closes the preview |
| Pagination | Page 2 request and its 8 cards; markers follow the page |
| Search this area | A real mouse drag offers "Search this area" and issues **no** request. The click sends `bbox` with location kept and page 1 (200). `applied_bbox` equals the canonical sent area. Cards equal API order and all lie inside the area; count text and markers match. The URL carries `bbox` without `page`; no compatibility state |
| Filter sync | Sort change keeps the area, resets the page and stays confirmed; cards equal API order |
| Failure recovery (API) | A blocked search shows "Could not load properties" with Retry and no stale cards; Retry restores the same confirmed area search |
| Remove map area | Ordinary request, location and sort kept, `bbox` gone; cards equal the API |
| Mobile | List-first with no map code or style requested; Show map shows map and markers; preview opens; Show list returns with focus on Show map |
| Failure recovery (map, mobile) | Blocked fixture style shows "The map could not be loaded" with Show list available; Retry map recovers; return to list works |
| Network | No non-loopback request reached the network (Google Fonts blocked by the resolver) |

- **API log:** 298 requests, all `GET`: 14 `bbox` searches (all 200) and 63 ordinary searches (all 200). The browser wrote nothing.
- **Driver corrections:** three driver defects were found and corrected in the scratchpad script; none was an application defect.
  - a drag starting on a marker;
  - a DOM element returned by value from `evaluate`;
  - a drag started during the result refit animation.
- **Screenshots:** `shots/d1-initial-list-map.png`, `d2-selected-preview.png`, `d3-search-this-area.png`, `d4-area-results.png`, `d5-api-failure.png`, `m1-list.png`, `m2-map.png`, `m3-preview.png`, `m4-map-failure.png`.

### 25.4 Cleanup and restoration

- **Recorded identities** (`inserted-identities.json`, the primary-key diff of the post-test snapshot against the baseline): **5,399 rows in 12 tables**. No baseline row was missing, and policies, grants, roles, RLS and Alembic were already unchanged.
- **Fixture users:** all 22 recorded users are T-24/T-26 fixtures (`t24-…@example.com`, `t26-…@example.com`).
- **Guarded deletion (one transaction).** Before deleting, 26 foreign keys were checked:
  - no unrecorded row references a recorded identity;
  - every recorded row that references a user references a recorded fixture user.

  Rows were then deleted children-first, each count asserted:

  | Table | Deleted |
  | --- | --- |
  | `host_applications` | 16 |
  | `institutions` | 5 |
  | `property_amenities` | 921 |
  | `property_images` | 1,081 |
  | `property_locations` | 1,107 |
  | `room_configurations` | 1,111 |
  | `user_sessions` | 3 |
  | `amenities` | 9 |
  | `locations` | 12 |
  | `properties` | 1,108 |
  | `property_categories` | 4 |
  | `users` | 22 |

- **Post-cleanup snapshot: identical to the baseline** for all 23 tables (counts and full-content hashes), policies, table, column and routine grants, roles, RLS flags and Alembic `0009`.
- **Processes:** the API, forwarder, Vite dev server and Chrome I started were stopped, and Docker Desktop was quit. The pre-existing process on port 5173 was untouched.
- **Not done:** staging, commit, push, hosted change, migration, grant, provider call or AUTH-02 activation.

### 25.5 Limitations

- Browser checks used the local fixture style, not Geoapify. Live Positron behaviour is recorded in §22.
- The worker was exercised only in dev mode.
- The full API, Web, Mobile and environment-checker suites were not rerun, as instructed. Their accepted results stand.
- CI has not run on the final revision.

**Remaining gates:**
- owner visual approval;
- final-revision CI;
- hosted Geoapify style, tile, attribution and fallback verification;
- hosted MapLibre worker JavaScript MIME verification;
- OPS-05 photo-inclusive LCP under 2.5 s;
- T-25M physical-device and spoken accessibility;
- separate AUTH-02 authorization.

## 26. Owner visual approval and publication authorization

- **Owner visual approval: granted.** The owner approved the final map appearance (Positron base map, §21 markers, controls and preview, §22–§24 attribution).
- **Publication authorization:** staging, one commit, pushing `feat/t26-interactive-web-map` and opening its pull request to `main`. **Merge is not authorized.**
- **Pre-publication verification:**
  - branch `feat/t26-interactive-web-map` at `3ecf9b4`, equal to local and remote `main`;
  - all 50 candidate hashes matching; payload `f86432bd…932d` unchanged;
  - empty index; `git diff --check` clean;
  - the only other working-tree path is the preserved, untracked `Icon\r`;
  - `.env`, `apps/api/.env`, `apps/web/.env.local` and `apps/mobile/.env.local` are ignored and untracked;
  - a value scan of all 50 files against the local env files found no password, API key or connection URL. The only matches were non-secret names already in the specifications: database name, role names, `APP_ENV`, cookie name, frontend origin.
- **Evidence reused, not rerun:**
  - PostgreSQL 4 passed, 0 skipped; gate `total=4, mandatory=4`;
  - browser/API 29/29 on two consecutive runs;
  - database scenarios under 67 ms;
  - exact fixture cleanup with all 23 tables restored;
  - independent technical and visual-delta acceptance.
- **Remaining release gates (not satisfied by local integration):**
  - final-revision mandatory CI;
  - hosted Geoapify style, tile, attribution and fallback verification;
  - hosted MapLibre worker JavaScript MIME verification;
  - OPS-05 photo-inclusive LCP under 2.5 s;
  - T-25M physical-device and spoken accessibility;
  - separate AUTH-02 authorization.
