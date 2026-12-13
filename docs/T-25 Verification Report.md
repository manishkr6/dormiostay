# T-25 Verification Report — Homepage and Search Results UI

**Branch:** `feat/t25-homepage-search-ui`  
**Base `main`:** `756dff04d6b8919247596563423526ebfccd1617` (T-24 PR #43 merged)  
**Owner Visual Approval:** Approved and FROZEN by Manish Kumar Baitha (homepage + Explore Stays).  
**Status:** T-25 FINAL AVAILABILITY CORRECTION COMPLETE — READY FOR TARGETED RE-ACCEPTANCE (unpublished; index empty; re-acceptance, PR, CI and hosted verification pending)

## 1. Starting Checkpoint & Scope

- T-24 formally closed at `756dff04d6b8919247596563423526ebfccd1617`; historical closure preserved in `docs/T-24 Verification Report.md`.
- Baseline before T-25: API `814 passed / 47 skipped`, Web `210 passed across 24 files`, Mobile `228 passed across 25 suites`, `22` mandatory CI gate invocations, `42` distinct integration identities (`37` PostgreSQL, `5` Redis), Alembic head `0009_public_listing_owner_set`, runtime dependency parity `12/12`.
- T-25 delivers the owner-approved Web public discovery homepage (`/`), Explore Stays search results page (`/search`), T-27 placeholder route (`/properties/:slug`), and the read-only `GET /api/v1/homepage` backend endpoint without database migrations, new privileges, maps (`T-26`), property details (`T-27`), saved properties (`T-28`), or AI search (`T-36+`).

## 2. Owner-Approved Homepage & Explore Stays Architecture

- **Homepage (`HomePage.tsx`):**
  1. `PublicDiscoveryHeader` (transparent overlay on `/`, sticky `#18133A/95` on `/search` and other routes, responsive `flex-wrap` at 200% zoom).
  2. `DiscoveryHero` (`100svh` Himalayan Sikkim hero with `hero-sikkim-desktop.webp` / `hero-sikkim-mobile.webp`, target location/campus + budget search bar, and `BrowseByLocationSection` continuous marquee backed by real T-15 `location_id` links, accessible pause/resume, and `prefers-reduced-motion`).
  3. `FeaturedStaySection` (development diagnostic preview only until T-48; hidden when `[]`).
  4. `OffersSection` (development diagnostic preview only until T-49; hidden when `[]`).
  5. `AllPgsSection` (genuine backend filtering via `/api/v1/properties`, integrated `All Stays`, `Boys`, `Girls`, `Co-ed`, `Verified`, and `Under ₹8,000` budget pills, sort selector, and `PublicPropertyCard`).
  6. `DormioStayStandardSection` (dark cinematic 6-card Bento Grid).
  7. `TestimonialsSection` (development diagnostic preview only until genuine reviews exist; hidden when `[]`).
  8. `DiscoveryCategoriesAndSteps` (curved landscape + 3-step How DormioStay Works + `Explore Student Stays` CTA).
  9. `OwnerCtaSection` (dark cinematic Owner CTA banner).
  10. `PublicFooter` (`footer-sikkim-panorama.webp`, 4 navigation columns, Back to Top, 200%-zoom safe wrapping).
- **Homepage Component Cleanup (`apps/web/src/components/home/`):**
  - Inspected all `17` files; retained `15` (`8` active on `HomePage.tsx`, `3` diagnostic-gated sections, `5` shared components + `FeaturedResidencesSection.test.tsx` required by `/prototype` and `PrototypeShowcase.test.tsx`).
  - Deleted `2` superseded files with zero remaining imports or references: `apps/web/src/components/home/BudgetFriendlySection.tsx` and `apps/web/src/components/home/VerifiedStaysSection.tsx` (superseded by `AllPgsSection.tsx`).
- **Explore Stays (`SearchResultsPage.tsx`):**
  - Compact Himalayan hero banner (`EXPLORE STAYS`, `Explore student stays`, `Find your next home in Sikkim.`) + overlapping `ExploreSearchPanel` (`Search by area or institution...`, keyboard-accessible `role="combobox"` location/institution listbox, `Search Stays`).
  - Sticky `280px` desktop filter sidebar (`SearchFiltersPanel`) + mobile `SearchFilterBottomSheet` (Draft/Apply/Clear, Escape dismissal + focus restoration).
  - Results toolbar (`aria-live="polite"` count, removable active filter capsules, `Clear all`, sort dropdown with `Distance` gated on `institution_id`), 3-column desktop `PublicPropertyCard` grid, and numbered server-side pagination (`Previous`, page numbers, `Next`).

## 3. Homepage API Dependency Resolution (`GET /api/v1/homepage`)

- **Boundary:** Read-only `GET /api/v1/homepage` (`apps/api/app/api/v1/homepage.py`, `apps/api/app/services/homepage_service.py`, `apps/api/app/schemas/homepage.py`) mounted in `apps/api/app/main.py` inside `if resolved_settings.auth_endpoints_enabled:` (`404` and absent from OpenAPI while `AUTH_ENDPOINTS_ENABLED=false`).
- **Database authorization:** No migration (`0010_homepage_sections` is deferred to T-34) and no new database privileges are required for T-25. Returns validated `PublicHomepageResponse` (`hero_title`, `hero_subtitle`, `budget_threshold: 8000`, and `sections` list) with `extra="forbid"`, zero `draft_data`, zero fabricated sponsored/coupon/testimonial data, and zero private location/phone fields.
- **Frontend compatibility:** `DiscoveryHero` renders the frozen JSX headline (`Find a place that / feels like home.`) when `hero_title` matches the default string or is absent, while supporting custom `hero_title`, `hero_subtitle`, and `budget_threshold` from `/api/v1/homepage` (verified in `HomePage.test.tsx`).

## 4. Diagnostic Fixture Isolation

- `VITE_DIAGNOSTIC_PREVIEW === 'true'` dynamically imports `apps/web/src/fixtures/diagnostic-homepage.ts` and `apps/web/src/fixtures/dev-assets/*` inside `HomePage.tsx`.
- Verified normal production build (`npm run build --workspace=@dormiostay/web` with `VITE_DIAGNOSTIC_PREVIEW` unset):
  - `apps/web/public/assets/` contains only editorial/brand assets (no PG room, offer, or testimonial fixtures).
  - `apps/web/dist/` contains zero diagnostic asset chunks and zero diagnostic strings (`WELCOME10`, `Ananya S.`, `Himalayan View PG`, `DIAGNOSTIC_FEATURED_STAYS`).

## 5. Search Contract, Card Correctness & Error States

- Outgoing requests use only T-24 parameters (`location_id`, `location_query`, `institution_id`, `min_rent`, `max_rent`, `sharing_type`, `gender_policy`, repeated `amenities`, `available_only`, `verified_only`, `sort`, `page`), omitting `page_size` (fixed at `12` by backend).
- `PublicPropertyCard` preserves `starting_monthly_rent`, `matching_available_beds` vs `total_available_beds`, `Verified` badge only for `verification_status === 'verified'`, straight-line approximate distance labels (`1.4 km, straight-line (approximate)`), and guest `AuthGateModal` / T-28 toast without fake saves or ratings.
- Loading skeletons, empty state with nearby catalog suggestions, 404 feature-disabled state, and 500 retry state are preserved and tested.

## 6. Accessibility Consolidation

- Resolved 200% enlarged root-text overflow on mobile (`PublicDiscoveryHeader.tsx` + `PublicFooter.tsx` wrapping/min-width fixes):
  - `320px`: `320px` (`0` offenders)
  - `360px`: `360px` (`0` offenders)
  - `390px`: `390px` (down from `519px`, `0` offenders)
  - `1440px`: `1440px` (`0` offenders)
- Standard zoom viewports (`320px`, `360px`, `390px`, `430px`, `768px`, `1024px`, `1440px`, `1920px`): `0` horizontal overflow, `0` console errors, `0` page errors, `0` HTTP 5xx responses.
- Fixed `PublicFooter` `label-content-name-mismatch` (`aria-hidden="true"` on decorative tagline inside brand `<Link>` + `<span className="sr-only"> home</span>`) and `AllPgsSection` pagination dot `target-size` (`h-6 min-w-6` hit target).
- Verified keyboard navigation, `ExploreSearchPanel` combobox ARIA attributes, `SearchFilterBottomSheet` Escape dismissal and focus restoration, marquee pause mechanism, and `prefers-reduced-motion`.
- Existing native TalkBack and VoiceOver records from T-14P and T-16M remain untouched and release-blocking.

## 7. Performance Investigation & Final Multi-Run Mobile Lighthouse

- **Optimizations applied:**
  - Non-render-blocking Google Fonts in `apps/web/index.html` (`media="print" onload="this.media='all'"`).
  - Responsive `<link rel="preload" as="image" fetchpriority="high">` for `hero-sikkim-mobile.webp` (`max-width: 639px`) and `hero-sikkim-desktop.webp` (`min-width: 640px`) in `apps/web/index.html`, aligned with `DiscoveryHero.tsx` and `SearchResultsPage.tsx` (`fetchPriority="high"`, `decoding="sync"`, `width={1024} height={576}`).
  - Eagerly loaded `PublicDiscoveryLayout` in `router.tsx` (eliminating sequential double-Suspense before `/` and `/search`) and deferred 7 below-the-fold sections in `HomePage.tsx` via `React.lazy` + `Suspense`.
  - Fixed `target-size` on `AllPgsSection.tsx` pagination dots and added `preview.proxy` (`127.0.0.1:8000`) in `apps/web/vite.config.ts`.
- **Final Multi-Run Mobile Lighthouse (`lighthouse 13.8.0`, Chrome `158.0.0.0`, Moto G Power 2022 simulated 4G throttling, `vite preview` production build with `200 OK` 12-property API):**
  - **`/search` (Explore Stays):** Performance **`96–97`** (post-final-edit: `97`, `>= 85` target met), Accessibility **`100`**, LCP **`2,681–2,814 ms`** (`2.7–2.8 s`; post-final-edit: `2,681 ms`; `timeToFirstByte: 5 ms`, `resourceLoadDelay: 11 ms`, `resourceLoadDuration: 4 ms`, `elementRenderDelay: 127 ms`), FCP `904–905 ms`, CLS `0.0015`, TBT `0 ms`, Speed Index `1,886–2,011 ms`. Actual LCP element: hero `<img src="/assets/hero-sikkim-mobile.webp">`.
  - **`/` (Homepage regression check):** Performance **`86–87`** (post-final-edit: `87`, up from `79`), Accessibility **`100`** (up from `97`), LCP **`3,879–4,027 ms`** (`3.9–4.0 s`; post-final-edit: `3,879 ms`, down from `5,204 ms`; `timeToFirstByte: 1 ms`, `elementRenderDelay: 117 ms` on `<h1 id="hero-heading">`), FCP `903–904 ms`, CLS `0.0716`, TBT `0 ms`, Speed Index `1,353–1,390 ms`.
  - **Superseded:** the SSR/pre-rendered-shell conclusion above was withdrawn after the final targeted correction below. (The retained `/tmp/lh-search-final.json` trace actually records simulated LCP `2,904 ms`, Performance `95`.)

### 7.1 Final Targeted Correction — Route-Fallback Reveal Throttle

- **Metric interpretation:** Lighthouse's LCP subparts (`lcp-breakdown-insight`) are taken from the *observed*, unthrottled trace; the reported LCP is the *simulated* (Lantern) estimate. They don't reconcile and aren't meant to. In `/tmp/lh-search-final.json` the observed LCP is `433 ms` (TTFB `4`, load delay `20`, load duration `6`, **render delay `404 ms`**) against a simulated `2,904 ms`. Lantern bills every request that starts before the observed LCP. Those requests included Google Fonts CSS/WOFF2, `dormiostay-logo.png` (`190 kB`), auth/health and master-data/search API calls. Shared `1.6 Mbps` bandwidth made them costly.
- **Root cause of the 404 ms render delay:** the top-level route `<Suspense>` in `router.tsx` committed `RouteFallback` ("Loading DormioStay…", observed FCP `82 ms`). The `SearchResultsPage` chunk had arrived by `~84 ms`, but React 19's suspense fallback reveal throttle (`~300 ms`) held the page back. The main thread sat idle until the content committed at `~362 ms`, and the master-data fetches started at `386 ms`. SSR is not needed.
- **Correction (frontend only, no new dependencies):**
  - New `apps/web/src/app/route-preload.ts`: `preloadableRoute()` wraps `React.lazy`. Once the chunk is loaded it returns a synchronously resolving thenable, so React renders the route without suspending. `preloadInitialRoute(pathname)` fetches the `/` or `/search` chunk and never rejects; on failure the normal lazy path and fallback apply.
  - `apps/web/src/main.tsx` renders after `preloadInitialRoute(window.location.pathname)` settles. `router.tsx` takes `HomePage` and `SearchResultsPage` from `initialRoutes`. Other routes are unchanged.
  - `apps/web/src/pages/public/HomePage.tsx`: `DeferredHashScroll`, mounted inside the deferred-sections `Suspense`, re-applies `location.hash` once lazy sections exist. This fixes direct and cross-page loads of `/#how-it-works`, `/#offers` and `/#dormiostay-standard`, whose targets are absent at the browser's initial fragment scroll.
- **Tests:** `apps/web/src/app/route-preload.test.tsx` (`2` tests). One asserts the preloaded `/search` renders in the first synchronous commit without the fallback; it was confirmed to fail when the preload is removed. `HomePage.test.tsx` gains `1` test: scroll to `#how-it-works` after deferred sections mount.
- **Final measurements** (all runs reported; same `lighthouse 13.8.0`, mobile simulated 4G, `cpuSlowdownMultiplier 4`, `vite preview` production build, `200 OK` 12-property diagnostic API via `preview.proxy`). Three runs per route on the final source:

| Run | `/search` Perf | A11y | LCP (sim) | LCP (obs) | FCP | CLS | TBT | `/` Perf | A11y | LCP (sim) | CLS |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 100 | 100 | 1,729 ms | 155 ms | 904 ms | 0.0015 | 19 ms | 99 | 100 | 903 ms | 0.0686 |
| 2 | 100 | 100 | 1,803 ms | 111 ms | 903 ms | 0.0015 | 8 ms | 99 | 100 | 903 ms | 0.0716 |
| 3 | 100 | 100 | 1,803 ms | 109 ms | 903 ms | 0.0015 | 7 ms | 99 | 100 | 903 ms | 0.0716 |

  - A pre-refactor run of the same behavior, before the helper moved out of `router.tsx` for `react-refresh/only-export-components`, gave the same ranges: `/search` LCP `1,729–1,803 ms`, `/` LCP `903 ms`.
  - `/search` LCP is `697–771 ms` under the `< 2,500 ms` target in every run. The LCP element is still the hero `<img>`; observed render delay is now `97–127 ms`.
  - **Lazy-section layout shift:** homepage CLS `0.0686–0.0716` is unchanged from before the correction and below `0.1`. Its dominant shift (`0.0686`) is the hero search `form.mt-8` during the web-font swap, not a deferred section.
- **Remaining:** hosted CDN/TTFB/LCP verification (`OPS-05`) is still pending.

### 7.2 Independent Acceptance Corrections (Astra review of the 56-file candidate)

The Astra review verified candidate payload `3524f9b7…5a74` and report `ff797c91…f3df`, then confirmed four blockers. All four were corrected in one cycle. The frozen visual design is unchanged, and there were no backend, migration, database or dependency changes.

1. **Stalled or failed initial route import.** Finding: a stalled entry route import kept `createRoot` from ever running, leaving a blank app.
   - `route-preload.ts`: `waitForInitialRoute(pathname, INITIAL_ROUTE_WAIT_MS = 1500)` resolves when the preload settles or the bound passes, clears its timer, and never rejects. `main.tsx` creates the root once, in that single `.then`. A prompt load keeps the fast first-render path. A stalled load mounts the app with the existing accessible `RouteFallback` (`role="status"`, "Loading DormioStay…"). The lazy route reuses the pending preload promise, so the chunk is not requested twice.
   - `router.tsx` adds `RouteLoadError`: `role="alert"`, "This page couldn’t load", and a **Reload page** button that calls `window.location.reload()`. It is registered as the root route's `errorElement` in `App.tsx`. A full reload fetches a fresh `index.html` and chunk names; nothing retries the same failed in-memory import.
2. **Malformed URL encoding.**
   - `HomePage.tsx`: `DeferredHashScroll` wraps `decodeURIComponent` in `try/catch` and ignores malformed fragments, so `/#%` no longer throws `URIError`.
   - `PropertyDetailPlaceholderPage.tsx`: uses the router-decoded `slug` directly, so `/properties/%25` renders `"%"` instead of throwing. T-27 is not implemented.
3. **Property availability.** `PublicPropertyCard.tsx` `describeAvailability()` decides the badge:
   - `total_available_beds === 0` → "Currently full".
   - With active room filters: `matching_available_beds === 0` and total `> 0` → "No matching beds available"; matching `> 0` → "N matching bed(s) left".
   - Without room filters: total `> 0` → "N bed(s) left".
   - Unknown counts (non-integer, negative, missing) are never treated as zero. With active room filters, an unknown matching count shows no badge and never falls back to the total; without filters, an unknown total shows no badge. *(Final availability correction: Astra re-acceptance found the earlier fallback to `total_available_beds` under active filters implied matching availability. The known-zero-total check stays first, so a known `0` total still reads "Currently full".)*
   - Both callers use it: Explore Stays (`hasActiveRoomFilters` from rent, sharing and `available_only`) and homepage All PGs (budget capsule).
4. **Role-aware owner CTA.**
   - Existing contracts: `/owner/*` requires `allowedRoles={['owner']}` with verified email, `RequireAuth` redirects other roles to their role home, and the Security and Access Document §6.1 recommends one role per account in v1. Owners register through signup with role `owner`.
   - New shared helper `ownerEntryPath(role)` in `lib/auth-api.ts`: Owner → `/owner/properties`; guest → `/login` (unchanged); tenant or admin → `null`.
   - `PublicDiscoveryHeader`, `OwnerCtaSection` and `PublicFooter` all use the helper and omit owner links when it returns `null`. Signed-in tenants instead see `OWNER_ACCOUNT_NOTICE`: "Listing a property needs a separate owner account. Sign out, then register as a property owner with a different email address." It appears in the CTA and the footer owner column. There is no role switching or conversion, and the guards are unchanged.

**New regression coverage** (`+24` tests including the final correction, `+5` files):
- `src/app/route-preload.test.tsx` (`4`): preloaded route renders in the first synchronous commit without the fallback; lazy navigation from preloaded `/search` to `/`; one chunk request across preload and lazy render; non-preloadable route.
- `src/app/route-preload-stall.test.tsx` (`1`): a never-resolving import holds the wait only until `1,500 ms` (fake timers, unresolved at `1,499 ms`), then the app renders the loading status.
- `src/app/route-preload-failure.test.tsx` (`1`): a persistently failing import settles the wait without rejecting, renders the `RouteLoadError` alert, and **Reload page** invokes reload. There are no unhandled rejections; Vitest fails on them.
- `src/components/property/PublicPropertyCard.test.tsx` (`10` after the final correction): full, no matching beds, matching and unfiltered counts with singular forms, unknown values, an unknown matching count under filters (no badge), and a known zero total with an unknown matching count ("Currently full").
- `src/pages/public/PropertyDetailPlaceholderPage.test.tsx` (`2`): `/properties/%25` and a normal slug.
- `src/components/home/OwnerEntryPoints.test.tsx` (`5`): helper mapping, plus header, CTA and footer for guest, Owner, tenant and admin.
- `HomePage.test.tsx` (`+2`): `/#%` is ignored (the valid `#how-it-works` anchor test is kept); budget-filtered card shows "No matching beds available".
- `SearchResultsPage.test.tsx` (`+1`): a `sharing_type`-filtered card shows "No matching beds available", not "Currently full".

**Fresh mobile Lighthouse on the corrected production build** (2 runs per route, all reported; `lighthouse 13.8.0`, Chrome `158.0.0.0`, mobile simulated 4G, `cpuSlowdownMultiplier 4`, `vite preview` + `preview.proxy` to the populated 12-property diagnostic API):

| Run | `/search` Perf | A11y | LCP | FCP | CLS | TBT | `/` Perf | A11y | LCP | CLS |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 100 | 100 | 1,729 ms | 904 ms | 0.0015 | 21 ms | 99 | 100 | 903 ms | 0.0716 |
| 2 | 100 | 100 | 1,803 ms | 903 ms | 0.0015 | 7 ms | 99 | 100 | 904 ms | 0.0716 |

- Mandatory `/search` targets were met in both runs (Performance `>= 85`, LCP `< 2,500 ms`). LCP elements: `/search` hero `<img>`; `/` `h1#hero-heading`.
- These requests return errors in both runs, and also in the earlier `/tmp/lh-search-final.json` trace, so they are not caused by these corrections:
  - `/api/v1/healthz` → `404`, from the existing `startup-probe.tsx`.
  - `/api/v1/auth/me` → `401` (guest).
  - `/api/v1/homepage` → `404` on this diagnostic API instance; the homepage uses its documented fallback.

**Final availability correction verification** (focused runs only, as authorized):
- `PublicPropertyCard.test.tsx` passed `10/10`.
- `PublicPropertyCard`, `HomePage` and `SearchResultsPage` together passed `22/22`.
- Web `typecheck` and `lint` passed, as did the production build (`2476` modules, entry `index-DFKG8jpR.js`), `npm run format:check` and `git diff --check`.
- The complete Web suite was not rerun. The last full run is the `248/248` (`33` files) result in §8; adding the one new card test gives an expected total of `249`.
- Lighthouse was not rerun: the change is one badge condition with no performance-affecting change. The Lighthouse results, raw JSON and build identity below belong to the **preceding** candidate build (`index-DA135Cu8.js`, payload `305a9905…e73e2d`) and were not measured on the new build.

**Retained evidence** (local scratch, outside the publication payload; session scratch storage may be cleared by cleanup or a reboot):
- Raw Lighthouse JSON: `/private/tmp/claude-501/s/279744424148/scratchpad/t25-acceptance-evidence/lighthouse/lh-search-1.json`, `lh-search-2.json`, `lh-home-1.json`, `lh-home-2.json`.
- API responses (public endpoints only; checked for no emails, phone numbers, tokens or cookies): `/private/tmp/claude-501/s/279744424148/scratchpad/t25-acceptance-evidence/api/` — `properties_sort_relevance_page_1.json` (`total 12`), `locations.json`, `institutions.json`, `amenities.json`, `homepage.json` (`404`), each with a `.headers` file.
- Production build identity: `/private/tmp/claude-501/s/279744424148/scratchpad/t25-acceptance-evidence/build-identity.txt`. It records the base HEAD, Node/Vite versions, build and preview commands, and the SHA-256 of every `apps/web/dist` file; entry `index-DA135Cu8.js`; combined dist SHA-256 `91a7b022d9b7072ea4be63c6488cccb3907686272f08c8c4351d417f120dfa4c`.

## 8. Final Consolidated Verification

- **API (`apps/api`, unchanged since T-25 `/homepage` verification):**
  - `uv run --no-sync ruff check`: passed (`0` errors).
  - `uv run --no-sync ruff format --check`: `143` files formatted.
  - `uv run --no-sync mypy`: `143` source files, `0` issues.
  - `uv run --no-sync pytest tests/unit`: **`808` passed, `1` skipped** (offline gate4 guard), `79` warnings (includes 3 new tests in `tests/unit/test_t25_homepage.py`; mandatory PostgreSQL/Redis integration gates run in CI).
- **Web (`apps/web`, after the §7.2 acceptance corrections; final availability correction verified by the focused runs in §7.2):**
  - `npm run lint --workspace=@dormiostay/web`: passed (`0` errors, `0` warnings).
  - `npm run typecheck --workspace=@dormiostay/web`: passed (`0` errors).
  - `npm run test --workspace=@dormiostay/web`: **`33` test files, `248/248` tests passed** (§7.1: `28` files, `225/225`; before §7.1: `27` files, `222/222`).
  - `npm run build --workspace=@dormiostay/web`: `2476` modules transformed, built cleanly (entry `index-DA135Cu8.js`, `174.12 kB` gzip).
- **Root:** `npm run format:check` (`prettier --check .`) and `git diff --check` passed after §7.2. API and Mobile suites were not rerun: no API or mobile files changed, and their earlier results above stand. Mandatory PostgreSQL/Redis integration gates and CI remain pending on a PR revision.
- **Remaining release blockers:** targeted independent re-acceptance; PR creation and all applicable `.github/workflows/ci.yml` checks on the final PR revision; post-merge CI; hosted production CDN/TTFB/LCP verification (`OPS-05`).

## 9. Exact Changed-File Manifest & SHA-256 Fingerprints

`63` payload files relative to `756dff04d6b8919247596563423526ebfccd1617` (`11` modified, `52` added; excluding `docs/T-25 Verification Report.md` and preserved `Icon\r`; supersedes the 63-file candidate `305a9905…e73e2d`, whose only source changes here are `PublicPropertyCard.tsx` and `PublicPropertyCard.test.tsx`), hashed in byte-wise lexicographical path order (`sha256sum` format `<hex>  <path>\n`):

```text
284f8398ff8ec14f95788f93a66b0d30059f22444e7871b1beb701a7534e4209  apps/api/app/api/v1/homepage.py
8a7a00d935ab87ad0ce6dac12540ea8b76591556c0bda1587db91fb89199a208  apps/api/app/main.py
b89834c2833abfece57317636079cc5a23af46dafbe1803112fee7b066d389ac  apps/api/app/schemas/homepage.py
eda858422b79252430cedd2154d69df5e8ad0773ded4f7231a36b64bf70570a8  apps/api/app/services/homepage_service.py
910573781120bd2e688cdfad5f1b5633423c351a2641d0da2c49bb5b9b7d221d  apps/api/tests/unit/test_t25_homepage.py
88e73938473528e9920a1d370998fb9a75452547e33ddf52f48e1921daa92098  apps/web/index.html
67da66db1bc3a69095e48d4c98ce48c5ed8887e7418936c4332a511737d141fa  apps/web/public/assets/footer-sikkim-panorama.webp
95f3ee85810de642f635d817cdea0ae8baee35a252f90659052e12c074219d83  apps/web/public/assets/hero-sikkim-desktop.webp
721962c8b534a742f9eacb6907a5bdb897b7f3152e872790076842e99e9d777d  apps/web/public/assets/hero-sikkim-mobile.webp
2e0666b215f640852a95f61cb91cc7281b73bacb8f46aada5030d74dfe18891f  apps/web/public/assets/how-it-works-sikkim.webp
8642507c1cf4e6006c5e21f1202215170cfabe885fe70f5e02eb28ad8fdce785  apps/web/public/assets/trust-books.webp
9a2b51beea63155b90a8ac104b51aa82a4e3c069bb53652768613b35a83da0bc  apps/web/public/assets/trust-coins.webp
56a27133bf0a973b96e72784c13aa3c98d8b0086cfb65d185e316f1e2bf0cf93  apps/web/public/assets/trust-map.webp
0265a91c8faea2f0832866fa9fab6e5a473dec0e063c537229dc52b0ec0ee64d  apps/web/public/assets/trust-mountains.webp
796c2614757dd1cc216698be7fe2d3534075dd7a242d8b97a982390d5fbc7303  apps/web/src/app/App.test.tsx
b237760b8baa5f1c36e638c7c22dc935d468f5806a108d6edace656490a852d3  apps/web/src/app/App.tsx
de58887cac6a30212481a86703f7f8104c3c4d3cc9bb7fe1c88510ef7c7dcce8  apps/web/src/app/route-preload-failure.test.tsx
3d731a08bb73c123f423c3926e35a68ded59aef7edd6b05776745c7672a561a2  apps/web/src/app/route-preload-stall.test.tsx
4ae4ed117a1cc2cccabc92bb03fbabb8a8020916585b54a8da9c00164b3e222e  apps/web/src/app/route-preload.test.tsx
072d4625724c382ed57d525c6d3137181195cfd4a0c92c165e3be2666636a562  apps/web/src/app/route-preload.ts
b6c8a58b38467de61ed88f29542242d893d96c1e009e44a84ee1156f5a62d015  apps/web/src/app/router.tsx
d97df92a49bf199e1991e39e8157931ea0e849bd04ddab0f4ad66ae468da5803  apps/web/src/components/home/AllPgsSection.tsx
1012b570bda6615bd5e3519d671069bc9e401aa403ba395661c985b780ca554f  apps/web/src/components/home/BrowseByLocationSection.tsx
9ba855049a2c5832da6efcd0ab38ca40470a01321707e90652ec9b85312f38bf  apps/web/src/components/home/DiscoveryCategoriesAndSteps.tsx
fa1ccf65ce1192a429105dc39a26f5bef3ca41cdc2dfb64ccae3587c0d56eb5c  apps/web/src/components/home/DiscoveryHero.tsx
06c6389dd70e0435c96fc436198fdd4ef2d9bbeb8b1ae7dab5ae48c754206e71  apps/web/src/components/home/DormioStayStandardSection.tsx
15c7fc590cb71de637436a456e63450f3cdce69ada7066f51361a81f6cf72418  apps/web/src/components/home/FeaturedStaySection.tsx
23262dbf00443443bad5bd17d77276f4c874192532c3e362943ec7c823e46792  apps/web/src/components/home/OffersSection.tsx
a256bb6f387ff5c3dd2e1a5f734e3a71ac11ba9a94ac2dbb8d209b1bd3183034  apps/web/src/components/home/OwnerCtaSection.tsx
e204a41b1cd0eab450781aeb737fa73a993b4c913594d7e0f35bf25a3c730e59  apps/web/src/components/home/OwnerEntryPoints.test.tsx
1a74c1307fe9d7d1a63cc5f87560f7302ce2783ae48fcc5c58ee46fa479a7a85  apps/web/src/components/home/TestimonialsSection.tsx
3552cd2baef5522695bcca17bf4ec4e2d4520076ccaa4b22f1b3e98c2c3ee66f  apps/web/src/components/navigation/PublicDiscoveryHeader.tsx
c08d8e65bf68a705f5aba4d344da3cfd865c575158f4ec878c0299b93a91c4db  apps/web/src/components/navigation/PublicFooter.tsx
06c4ecf32d790e889deae9a304cd9b5e65fa22a94f3d4565ede599840b88b865  apps/web/src/components/property/AuthGateModal.tsx
a42924d63efa24fa25fb53f96eea7080065e146a577d6325d429c2ba14ef92e6  apps/web/src/components/property/PublicPropertyCard.test.tsx
970ac1198b79e765df88294c93f5fd59f5aa2cc7fa7f82b0d767f01db1e4684e  apps/web/src/components/property/PublicPropertyCard.tsx
75a4ce29fb5a4c58f70079185bd4088dbcb4956c4640a845755a4c6bbc9bdbde  apps/web/src/components/search/ExploreSearchPanel.tsx
f5228b0dd7a84e80a18c7647d808995b03de39275c6eb836d4ec82d71d5e7010  apps/web/src/components/search/SearchFilterBottomSheet.tsx
ebfce06d401c73817510b24d077e5b5172e4f1ff6fa75c3d350c885642e1b66e  apps/web/src/components/search/SearchFiltersPanel.tsx
aec37f075db9c275fe55618668f686b7785d9ffedd441af7836ea8da15fd38c5  apps/web/src/fixtures/dev-assets/offer-christmas.webp
7f2eec18485e7b569b155b6a1359b679d0a30f8a113e15d1bc61395c5d688956  apps/web/src/fixtures/dev-assets/offer-himalayan.webp
b3b58b341679b2edf2dabc0f031ba29ac367060759d4b944aeb314033d21bf92  apps/web/src/fixtures/dev-assets/offer-newyear.webp
26eb1f2a9ca74b532326a3284e47c26187504d8dddc81c0311c558ff78af1a31  apps/web/src/fixtures/dev-assets/offer-referral.webp
0bb354787cee3a5cdcd868e414c17aa48d056fbbd853f152728279a090abfaac  apps/web/src/fixtures/dev-assets/pg-room-1.webp
051dec0ce554bcae628cfcfb0d4a9dc9413051480eb48266f2d6ebaa16615d00  apps/web/src/fixtures/dev-assets/pg-room-2.webp
317d886e8188a3ed4d401ebc367f9b2da699469289b04e07386660e0fb8c9299  apps/web/src/fixtures/dev-assets/pg-room-3.webp
88d98e5dcf61798d94a8acfb758a2a9e0ee9b8dd7567dacec7140017afc149dc  apps/web/src/fixtures/diagnostic-homepage.ts
09525eac24765e51a93f76ddf01faa719004a70cd0afa6a0d2a5acc80d3f9e75  apps/web/src/layouts/PublicDiscoveryLayout.tsx
8c2078f95d4999aeb66219366c9fe551092fd285e11f6581ead712a8b2193c6b  apps/web/src/lib/auth-api.ts
f909f911246864d96f25aab450be1cf9fdecdd71be3b9809028a827856e0f9f1  apps/web/src/lib/public-discovery-api.ts
100882207d1dfa0b6b563d9b8121b38f6d01d07dfaf01b17166ab48477493c85  apps/web/src/lib/search-params.test.ts
169cc903b923e4f82f4fe52ca99182ea34b3fa4e2e3769ad8464d4549ac569f2  apps/web/src/lib/search-params.ts
66fe2e117f24ee21b1d0c796c36997318ac94065a8a2698714f32a1dd37486b0  apps/web/src/main.tsx
054b7553b3b512d0c0b9b55b9fe791c8c5eeb6e3bb03dffb2ce8214cb36608af  apps/web/src/pages/public/HomePage.test.tsx
ee825ee179103a4d774378827a6182aa05756d413130049cabceec6a265bfc05  apps/web/src/pages/public/HomePage.tsx
8648e3426c31dc3c81e85ee4f1d91272d712cdfdf7c53bed18b31775696b56f2  apps/web/src/pages/public/PropertyDetailPlaceholderPage.test.tsx
da80fc222bdf742074e3a1540fd26a850d8c62a765e42a323362bff4a2ba2ee2  apps/web/src/pages/public/PropertyDetailPlaceholderPage.tsx
a2287834ee4302b67d1faf3c9261149980ba3f50d79c29219210e1609ac67e03  apps/web/src/pages/public/SearchResultsPage.test.tsx
a081b0d481956b8661efd2e4b26b49e671a985ec119d1ae343f744a887249914  apps/web/src/pages/public/SearchResultsPage.tsx
d43a8c8808c05022380bfd3df42ce7b63771ca0f498fabd417e19785a46d7802  apps/web/src/styles/globals.css
be86df22673f551a5cfe76bead28a91c4d422ad9e57c066a8a03ab4963c74163  apps/web/vite.config.ts
1c005f77fc7ff7f7335459b7f0bb7956e5018531f49ae971f2fea9f01b803509  docs/Operational Readiness Checklist.md
b27d3ad28f89a6058eb5d64fcac77fa31fa9271d0ea0fe71096035b8711bd1d8  docs/T-24 Verification Report.md
```

**Combined payload SHA-256:** `1c0ea51a585913337c3d5f8f904f6dbed7055ed9436c046b41d3132a61404c61`
