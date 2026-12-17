# T-27M Verification Report — Native property details, sharing and app links

**Branch:** `feat/t27m-native-property-details` from verified `main` `f35cae29bacf2abe750f3b98efd74e81807294a3` (local and `origin/main` equal at start).
**State:** implementation complete and independently accepted. Both independently reported defects, native view counting (§16) and the anonymous native CSRF boundary (§18), are closed. The owner approved the native layout and authorized controlled publication (stage, commit, push and PR); merge is not authorized (§19). PR #49 was merged with push, PR and post-merge CI passing (Post-Merge Closure Evidence, below); every production release gate (§13) remains pending.
**Date:** 2026-12-17.

## 1. Scope

| Area | Result |
| --- | --- |
| Native details screen (`app/properties/[slug].tsx`) | Replaces the placeholder: gallery and full-screen viewer, title, genuine badges, locality, rent or range, availability, freshness, description, room cards (rent, deposit, beds), amenities, house rules, location with read-only map and campus distance, similar stays, Report, and a sticky bar with rent and **Request a visit**. |
| Native view counting | Narrow additive extension of the T-27 views endpoint (owner decision D1). The identity is memory-only (D2), and the nonce is a CSPRNG UUIDv4 from `expo-modules-core` (D3). |
| Shared helpers | Pure detail helpers moved to `apps/property-detail.ts`; Web keeps thin re-exports (D4). |
| Mock preview | `/property-preview` and its deep-link entry retired. Sample saved stays show an honest "not available" message instead of inventing slug mappings (D5). |
| Post-login return | A validated property route is restored after sign-in for verified users. Visibility is re-fetched and no action resumes (D6). |
| Out of scope (unchanged) | Native Owner/Admin preview (D7): backend owner exceptions unchanged, native never sends `preview`. Also T-28/T-28M, T-29+ visit requests, T-32 reports, T-54 rich previews and hosted association files (AUTH-04). |

## 2. Owner decisions applied

- **D1/D2 native visitor session (approved wording):** "A native visitor session ends when the app process discards the in-memory view identity or 24 hours after it was issued, whichever comes first. A view counts at most once per listing per visitor session." The wording is recorded in the Feature Ticket List, Frontend Specification, Security document and service docstring.
- **D3:** `expo-modules-core` `57.0.26` was already installed (resolved by `expo` as `~57.0.26`) and is now declared exactly in `apps/mobile/package.json`. `npm install --offline --save-exact --ignore-scripts` changed one line in `package.json` and one in `package-lock.json`, with no other version change. API checked: `uuid.v4()` maps to the native `uuidv4`, which uses `UUID()` on iOS and `UUID.randomUUID()` (SecureRandom) on Android.

## 3. Reuse

- **Backend:**
  - `GET /properties/{slug}` is unchanged.
  - The views route, Redis claim and release, HMAC key, `v3.` format, rate limit and `system` write path are shared with Web.
  - The new code is the transport only: CSRF exemption, header parsing and nonce-based adoption.
- **Mobile:**
  - Map: the T-26M MapLibre configuration (`resolveNativeMapConfiguration`, fixture style, timeout, lazy `require` plus error-boundary pattern).
  - Cards and actions: `PublicPropertyCard`, `TrustBadge`, `AuthGateModal`, `useSaveAttempt`.
  - API and state: the native `apiClient` (expo/fetch, `credentials: 'omit'`), master-data and search hooks.
  - Overlay: the modal mechanics in `overlay.tsx`, extended with a `Lightbox`.
- **Web:** durable denial (T-27 C4) was ported unchanged in behaviour to `useNativePropertyDetail`. Copy strings follow the Web page.

## 4. API contract (native)

- **Details request:** `GET /properties/{slug}[?institution_id=<uuid>]` with `skipAuth`. A malformed slug is answered locally as `PROPERTY_NOT_FOUND` with no request.
- **Validation:** the response is validated with Zod and unknown fields are stripped. `is_preview: true` is rejected, as are a mismatched slug and coordinates out of range.
- **Error classes:**
  - `PROPERTY_NOT_FOUND` → safe unavailable state;
  - bare 404 → "details unavailable", with Retry;
  - network or timeout → offline, with Retry;
  - 422 institution → the campus is dropped with the Web notice ("That campus is no longer listed, so no distance is shown.");
  - anything else → server error, with Retry.
- **Views:** `POST /properties/{slug}/views` with `{}`, `Content-Type: application/json`, `X-Client-Type: native` and `X-Property-View-Nonce`, plus `X-Property-View-Visitor` once known. Guests use no auth; signed-in users send `Authorization: Bearer`. The response is always 204; a newly issued identity is returned in the `X-Property-View-Visitor` response header.

## 5. CSRF exemption and header integrity

- The exemption is in `app/core/csrf.py`, inside the native pre-auth branch only.
- It requires `POST`, no `Authorization`, and a raw ASGI path that fullmatches `/api/v1/properties/<slug>/views` (slug regex identical to the client).
- It also inherits the branch preconditions: HTTPS, `X-Client-Type: native`, JSON content type and no Origin.
- It requires that no `Cookie` header is present at all, whatever its value or count (§18). Before that correction, the native branch rejected only a session cookie, so the exemption accepted requests carrying other cookies.
- It sets only the request marker `property_view_transport="native"`.
- Bearer, mixed-credential and Web paths are unchanged.

Header parsing in `property_view_service.py`:
- `single_native_header` requires exactly one value that is non-empty, ASCII, printable and bounded: identity 128, nonce 36.
- The nonce must be a lowercase UUIDv4, and the adoption fingerprint is `native-nonce:v1|<nonce>`, hashed before it becomes a Redis key.
- Invalid input is treated as absent before any Redis or HMAC work.
- A valid presented identity is kept with no Redis write.
- Without a valid nonce, nothing is issued or counted.
- Web requests read only the cookie; native requests read only the headers, and their responses never set a cookie.

## 6. Counting invariants and honest limits

- At most one count per listing per native visitor session.
- No identity means no count; a failed adoption issues nothing, so it cannot replace a concurrently adopted identity.
- An ambiguous commit keeps the claim, so it may miss a count but never duplicates one.
- Hidden, unknown and preview listings are never counted, and responses are uniform.
- Owner and Admin Bearer views are excluded; `updated_at`, availability and moderation are never touched; a Redis outage never blocks browsing.

Client rules (`src/lib/property-view.ts`):
- single flight while no identity exists;
- the same nonce for at most 45 s (server window 60 s);
- no automatic retries;
- a 4xx is not counted; an uncertain outcome is remembered and stays remembered until it is resolved. A later rejection, or a later success that issues no identity, settles only that later request (§16);
- once the nonce must rotate, uncertain listings are skipped for the process. An uncertain request that presented an older identity is skipped when a new identity is issued.

**Limits:** this is integrity, not fraud-proofing. Restarting the app (a new process and nonce) starts a new visitor session. The shared per-IP limit bounds both Web and native requests.

## 7. Durable denial and data safety

- **Denial store:** a per-QueryClient request sequence plus a denial store via `useSyncExternalStore`, with `structuralSharing: false` and guarded `placeholderData`.
- **Durable:** a listing denied with `PROPERTY_NOT_FOUND` stays denied through later network or server failures, pending retries, cached or placeholder data, late responses that began before the denial, other mounted consumers and other campuses. Only a fresh success that started after the denial restores it.
- **Viewer key:** `useSettledViewerKey` keys queries by guest, or by account, role and session generation, so logout, account switch and role change never reuse data.
- **Unavailable state:** no content, photos, prices, map, Share, actions or view count.
- **When views count:** only when the details are fresh (not placeholder), not denied, and the auth context is settled.

## 8. Links, sharing and login return

- **Accepted links:**
  - canonical `https://<approved host>/property/:slug`, legacy `/properties/:slug`, and the variant custom schemes;
  - an optional single canonical `institution_id`;
  - everything is mapped to the internal `/properties/:slug` route.
- **Rejected to `/`:** `preview=true`, any other or repeated parameter, encoding, fragments, ports, credentials, foreign or lookalike hosts, `http`, dot segments, uppercase or overlong slugs, and `/property-preview`.
- **Android:** intent filters add `pathPrefix` `/property/` and `/properties/` for each approved host. Verified with `expo config` (production); iOS `associatedDomains` are unchanged (`applinks:dormiostay.com`, `applinks:www.dormiostay.com`). Hosted `assetlinks.json` and AASA were not touched (AUTH-04). **AC2 is not claimed verified on real domains.**
- **Share:** React Native `Share` with `https://<first approved host for the variant>/property/:slug`, taken from the existing `action-hosts.json` with no hardcoded or new origin. It is offered only while the listing is visible. T-54 is deferred.
- **Login return:**
  - `login.tsx` uses `dismissTo(propertyRoute(...))` only for a verified user and a `propertyLinkTarget`-validated destination.
  - Role-home logic is unchanged otherwise, with no open redirect.
  - Gated actions are never auto-submitted.

## 9. Results

### 9.1 Backend (local)

| Check | Result |
| --- | --- |
| New unit file `tests/unit/test_t27m_native_views.py` | 18 passed. It covers ~22 adjacent or malformed paths and PUT/PATCH/DELETE (all 401), every native condition, no Authorization exemption, unchanged Bearer rules, the native header granting nothing elsewhere, issue and reuse, lost-response retry, digest-only keys, concurrency, failed adoption, outage, weak secret, malformed headers refused before Redis, Web/native separation and the shared rate limit. It passes with and without `REDIS_URL` set. |
| Affected unit suites (T-27M + T-27 + T-07 CSRF) | 74 passed |
| Full backend unit suite | 858 passed, 1 skipped. The skip is the existing offline-mode guard `test_gate4_grant_guard.py:1460`, which requires the disposable PostgreSQL fixture. |
| `ruff check`, `ruff format --check`, `mypy app tests` | Clean (150 files formatted; mypy: no issues in 131 source files) |
| T-27 PostgreSQL gate (disposable `dormiostay_t03_test_t24`, runtime role `dormiostay_app`) | `T27_PG_CI_ENFORCEMENT_PASSED: total=6, mandatory=6`, 6 passed, 0 skips |
| T-27 Redis gate (isolated DB 15) | `T27_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`, 4 passed, 0 skips |
| Fail-before (behavioural) | Reverting only `csrf.py`: native gate tests get 401. Reverting only the route: native responses carry the Web `Set-Cookie`. Reverting all three: missing constants. The candidate was restored and hash-verified. |
| Note | This section records the pre-correction runs. The post-correction backend results for the CSRF boundary are in §18.4. |
| Backend candidate stability | SHA-256 of the three backend sources is unchanged between the gate runs and the final candidate, so no rerun was needed. |

New gate identities:
- `test_t27_05_native_visitor_transport_dedup_and_isolation[asyncio]`
- `test_t27_06_native_failures_expiry_and_commit_outcome[asyncio]`
- `test_t27_redis_04_native_nonce_adoption_isolation_and_bounds[asyncio]`

The checkers `check_t06_pg_junit.py` and `check_t08_redis_junit.py` were updated, with no duplicate identities.

**Disposable target restoration.**
- **Before writes:** the baseline was alembic `0009_public_listing_owner_set`, 23 tables, matching the T-27 final post-cleanup baseline.
- **Cleanup:** after a dry run, the cleanup deleted only `t27-`/`T27 ` fixture rows and committed with zero mismatch.
- **After:** identity, tables and counts, policies, table, column and routine grants, roles, RLS and alembic all match the baseline.
- **Redis and processes:** Redis DB 15 had one leftover `pv:v2:seen:*` test key, which was deleted, leaving DB 15 empty. The loopback Redis forwarder was stopped by its pid.

### 9.2 Mobile (local)

| Check | Result |
| --- | --- |
| Jest (all repository suites) | 35 suites, 445 passed. New suites: `property-view` 10, `property-detail-api` 19, `property-links` 35, `property-detail-screen` 21 (85 new tests). Updated: `linking` (retired preview maps to `/`) and `guest-navigation-and-hero` (preview tests replaced by a retirement check). |
| `npm run lint`, `npm run typecheck`, `npm run config:check` | Clean / clean / "All Expo configuration checks passed" |
| Root `npx prettier --check .` | Clean |

This row is the pre-correction run. The focused post-correction results are in §16.4.

Notes on the Jest run:
- It used `--testPathIgnorePatterns '/node_modules/' '/\.expo/'`. A plain `npm test` also picks up a stale, git-ignored T-26M evidence copy at `apps/mobile/.expo/t26m-runtime/fa1-evidence/fa1-checkpoint/native-map.test.tsx`. It fails to resolve `../lib/client` and contains 0 tests. It is absent from CI and was left in place as prior-ticket evidence.
- React Native's Jest preset reports `fontScale: 2`. The layout tests pin the font scale explicitly, so both the pinned and inline bar forms are asserted; an earlier vacuous assertion was found and corrected.

### 9.3 Web regression (local)

| Check | Result |
| --- | --- |
| `npx vitest run` | 42 files, 483 passed |
| `npm run typecheck`, `npm run lint` | Clean |

### 9.4 Simulator and emulator runtime (local fixture only)

- **Devices:**
  - iOS: iPhone 18 Pro simulator (iOS 27.2);
  - Android: Pixel_8_Pro AVD (`sdk_gphone16k_arm64`);
  - both on the existing development clients, with no native rebuild needed.
- **Metro:** port 8082, with `EXPO_PUBLIC_API_BASE_URL=https://localhost:8443/api/v1` injected through the process environment; no env file was read or changed.
- **Fixture:** a deterministic local HTTPS API using the existing local T-25M CA. It serves details, search, campuses, local PNG photos and the views endpoint, and logs header presence and format only, never values. On Android it was reached through `adb reverse` on 8082 and 8443.
- **No external requests by design:**
  - API and photos came from the local fixture;
  - maps used the development fixture style (`map_fixture=1`);
  - the missing-key fallback was asserted in Jest.

  Device-level egress blocking was not separately instrumented.

| Check | iOS | Android |
| --- | --- | --- |
| Overview (gallery, badges, range, availability, freshness, sticky bar) | Pass | Pass |
| Gallery count, viewer, next photo, caption, close | Pass | Pass, and the hardware Back key closes the viewer |
| Rooms, amenities, rules, approximate map pin with attribution, campus picker, similar stays (current listing excluded), Report | Pass | Pass |
| Guest Request a visit → sign-in gate with return copy | Pass | Pass |
| Empty listing (no photos, rooms or location, rent and availability not listed) | Pass | Pass |
| Unknown listing → one safe unavailable state, no Share or content | Pass | Pass |
| Custom-scheme property deep link opens details; the `preview=true` link goes to the safe home | n/a (not run) | Pass |
| Largest text size (iOS AX5; Android font scale 2.0): bar moves into the page flow, content wraps | Pass | Pass |

View-request log across all runs: 30 native POSTs.
- None carried Authorization, a cookie or Origin.
- All were native, JSON, with a valid nonce.
- 20 identities were issued, one per fresh app process, and 10 later visits presented the in-process identity.
- The earlier figures here (24 POSTs, 16 issued, 8 presented) were counted before the final device passes. The figures above were recounted from the complete local fixture log during the §18 review.
- No view was recorded for the unavailable listing.
- No detail request carried `preview` or credentials.

**Defects found at runtime and fixed (all in this candidate):**
1. Function-form `Pressable` styles rendered without their backgrounds on device, which made the floating Back/Share, the "View photos" pill and the viewer close button illegible over photos. Static style arrays with pressed state fixed all three.
2. When scrolled, the floating Back/Share covered section text. A solid header with the title (capped, hidden from screen readers) now appears once the gallery scrolls away.
3. At the largest text size the pinned bar covered most of the screen. At `fontScale ≥ 1.3` it now sits in the page flow after the summary, following the existing app convention.
4. A similar-stays request failure showed "No other stays are listed". It now says "Nearby stays couldn’t load right now."

Each fix has a Jest regression test, except the style-function rendering, which shows only on device.

**Anomaly (not reproduced):** during the first Android run, the details screen once appeared pre-scrolled, and once a sign-in gate appeared with no recorded press. The harness then turned out to act on the first matching fiber, which can be a hidden screen lower in the stack after repeated pushes. It was corrected to target the topmost screen. Five later controlled runs, with a positive-control UI dump, showed neither effect. This is recorded as a harness artifact with an unconfirmed root cause, not as a pass.

**Not verified:** spoken VoiceOver/TalkBack output, physical devices, live map tiles and attribution, production Cloudinary photos, the native share sheet on device (the share call was asserted in Jest), and app links on real domains.

Screenshots (31) were saved to the git-ignored folder `apps/mobile/.expo/t27m-runtime/shots/` and are not committed. They cover overview, viewer, rooms and bar, amenities and location, similar stays, gate, empty, unavailable, deep links and enlarged text on both platforms. The harness and logs are in the same folder; the backend evidence is in the git-ignored `.agents/t27m-evidence/`. A truncated test-generated cookie value in one log was redacted.

## 10. Acceptance criteria mapping

| Criterion | Source | Tests | Observed |
| --- | --- | --- | --- |
| AC1: unapproved or hidden listings expose nothing; safe unavailable state; owner exceptions unchanged | `property-detail-api.ts`, `[slug].tsx`, `public_properties.py` | detail-api 19, screen 21, PG `t27_05` (hidden or unknown: uniform, no writes) | iOS and Android unavailable state |
| AC2: sharing without T-54; known, unknown and malformed links; Web fallback | `property-share.ts`, `linking.ts`, `app.config.ts`, `login.tsx` | links 35 | Android custom-scheme link and preview rejection. **Hosted app-not-installed fallback and verified domains: not verified (AUTH-04).** |
| AC3: gallery, enlarged text, screen readers, Back, sticky actions on Android and iOS | `property-gallery.tsx`, `overlay.tsx`, `property-detail-sections.tsx`, `[slug].tsx` | screen 21 (viewer, bar forms, header) | Both platforms, including the Back key and largest text. Spoken screen-reader output not verified. |
| Native view counting invariants | `csrf.py`, `property_view_service.py`, `public_properties.py`, `property-view.ts` | unit 18, PG 6, Redis 4, property-view 10 | Request log in §9.4 |

## 11. Documentation updated

- **Feature Ticket List:** T-27 closure and T-27M status, plus the native session definition.
- **Frontend Specification:** D1 native view counting, and C5 property links and sharing.
- **Security and Access Document §3.4:** native exemption and identity.
- **Technical Architecture Document:** native transport, gate identity counts and app-link prefixes.
- **Operational Readiness Checklist:** T-27 CI verified, a new T-27M section and the AUTH-04 note.
- **T-27 Verification Report:** stale CI and status lines superseded, plus a new §20 closure.

`docs/Environment Configuration.md` and `scripts/env-check.mjs` are unchanged because no variable was added.

## 12. T-27 closure (corrected from the stale docs)

PR #48 merged: feature `f804e04a7b7c86c0df25696cf63d3408f846daaa`, merge `f35cae29bacf2abe750f3b98efd74e81807294a3`. Push CI `49773564703`, PR CI `49773574607` and post-merge CI `49775268441` passed. This evidence was checked during the T-27M assessment.

## 13. Open release gates (unchanged, none verified here)

- **Activation and hosted data:** AUTH-02 activation; AUTH-04 hosted `assetlinks.json`/AASA and the Web fallback; hosted `0008`/`0009` with grants (DB-02, DB-06, DB-07); the T-15 catalog blocker.
- **Redis and timing:** Upstash TTL and outage behaviour for Web and native; multi-instance clock skew.
- **Operations and maps:** OPS-05 performance and OPS-06 map keys; live OSM Bright Smooth rendering and attribution; hosted MapLibre worker MIME.
- **Devices and later work:** physical-device and spoken accessibility; T-21M; CI on the T-27M PR revision, merge and post-merge CI. Independent acceptance is no longer open (§19).

## 14. Repository safety

- **Branches and worktrees:** branch `feat/t27m-native-property-details` only. At handoff the index was empty, and there were no commits, pushes, PRs or merges (publication is recorded in §19). Both worktree registrations are preserved, including the prunable `/Users/manish/Desktop/dormiostay-frontend`.
- **Untouched:** `Icon\r` and Docker resources (only already-existing containers were started).
- **Nothing added:** no migration, privilege, secret, environment variable, infrastructure, hosted change or provider call.
- **Processes:** all processes started for verification (fixture, Metro, emulator, Redis forwarder, adb reverse mappings) were stopped. The iOS simulator was left booted, as it was before; its text size was restored to `large` and the Android font scale to `1.0`.

## 15. Changed paths and fingerprints

Changed paths are listed with their SHA-256 below. Each fingerprint is the SHA-256 of the sorted `sha256  path` lines of the files it covers. `apps/mobile/app/property-preview.tsx` is a deletion and is listed without a hash. The full-candidate fingerprint, covering this report too, is given in the handoff message, because the report cannot contain its own hash.

The manifest below is the publication candidate: the accepted post-CSRF-correction candidate (§18), with only the §19 documentation updates applied to `docs/Feature Ticket List.md`, `docs/Operational Readiness Checklist.md` and this report. The independently accepted pre-publication fingerprints were payload `ae6be2b75cb64a7d42e9129e28478c5d779f38c87a224326528766de56e2e15c`, report `4b9dd8419cdf5edacbe41a1dbc0281b71a6fa9e4b435316181887e01217877e9`, full `a8ee680d0a94f40e395902bc4f39820769abe05cd7dbdc52ae94755d5a8a9ae3`. It supersedes those and two earlier checkpoints:
- the pre-counting-correction checkpoint: payload `b94f43433648a1c8cf7a9e8c7e5a8dc614d67de6413379fa9c8804e42a150167`, report `c4a63fcc1232d52db6f0eb5382a7f0edc27391c43b0b59a39f2a5b519a3bb513`, full `505d028f441faa0f8bef83516fe2a97f03ce31bb3517d96c336b41c67975114d`;
- the counting-accepted checkpoint: payload `cde81b0d62d88a6283f2789c67979dbbc6ba8dca23eb5b0cecc7b6696384a02c`, report `68fbfd970c116c4e5a2e4f47079f9d05a445f55208ba1914ae21a0446f4eb2e7`, full `45d1998ee0798f646ae662a9db6a2e73c2bc50096f2544bcd1d57fa0f5d08ac4`.

Compared with the counting-accepted checkpoint, only `apps/api/app/core/csrf.py`, `apps/api/tests/unit/test_t27m_native_views.py`, the two documents above and this report differ. Compared with the accepted candidate, the 35 code files are byte-identical.

```text
893e12201e05f3a8fce0334ba9f313d91a8ca75af1c8640f5605146d6723aa97  apps/api/app/api/v1/public_properties.py
a1fd1b2b9d34e37fcbd883bdaf9bb4f6b19aaef3a9b8c2c647b5dc64c802cd11  apps/api/app/core/csrf.py
9f29322731c10ddfca9efa59159f5ffe9137177a4feb09c032f46d855d6e5ae6  apps/api/app/services/property_view_service.py
18025a7390627d48048d2494a5c5eb6525713c5c4e69eb36258495275f7263c8  apps/api/scripts/check_t06_pg_junit.py
dc33b53e6981128ea44deffd47bf351d9eeab3d22e0e5e7e4a73c63fe6bed507  apps/api/scripts/check_t08_redis_junit.py
39aacbc2d4eb8d5af4446cac30517c48944af1b70329f8f73360fe22c25c1fc8  apps/api/tests/integration/test_t27_property_details_postgres.py
3b330b4c694fde8fc89395422c4376a22d9c956e7b31e9ea0b224340ec85b855  apps/api/tests/integration/test_t27_property_views_redis.py
93d20e366aa0e5e0c2d614e7ecf02673d9ac84c6164721e1078595f4aabc6c6f  apps/api/tests/unit/test_t27m_native_views.py
c1faa0dfa972ffef11bc0f7203d43e2e6413caf07e81b0531d625907dfb7df57  apps/mobile/app.config.ts
e07cb82183a447f3ae1553402bd8f5b4c57f71b0bb1a09c264f48fc2a7c78f55  apps/mobile/app/_layout.tsx
ef77fb83d9e773be311a8e8d9ee3f0dccd52125b9df676badc60d93a3bb41518  apps/mobile/app/auth/login.tsx
6b3d0d1a1e489e44a15ae81278b86420c2715ee3ffb8e5cb86123cc26e5c25e2  apps/mobile/app/properties/[slug].tsx
03f4c550f9607dd82200afab7c2315f81ff2e7810d95ca75dc631c2682502bd1  apps/mobile/app/search.tsx
0db65312f9f466d511aaf1ca9a48c5c2ca23756c375e91bb1fc503d1ba1be229  apps/mobile/app/tenant/saved.tsx
ae8df6e26b9ddf37dbbde7a45240498822d3163beaf4a93ef75b449542c06071  apps/mobile/package.json
cc688abf651fdfde6175b8830b5d7a825b247eacb35b04652138f6875dc2faa5  apps/mobile/src/__tests__/guest-navigation-and-hero.test.tsx
c5c40360e220023cf922a778a81465c209f66143447c12cfa01fee318433cffc  apps/mobile/src/__tests__/linking.test.ts
32f1f5b8d890a7181a40a3b61ee778e8691a33b30a2f60a0ac22dde390027fe3  apps/mobile/src/__tests__/property-detail-api.test.tsx
466538b4d2ac9f24d220d9a564505a719d4d3f06051c1fd02e440df550fc6978  apps/mobile/src/__tests__/property-detail-screen.test.tsx
14afb31bd568d81841a2b55b3a9b4e51571cb452640b041d546d297112751f14  apps/mobile/src/__tests__/property-links.test.tsx
8fe3001d95b1ab0f8df118efa05819c45972adc9b7dded8fc357d66fe3d15fc9  apps/mobile/src/__tests__/property-view.test.ts
351268d3cf817a0c3c2713f76ee4ab1581646c51892e1eef418d32f530286771  apps/mobile/src/components/overlay.tsx
a042c058320453e1bf7a0e4cbfef19d621d03f23b97138a8b36d9355e97ab3e2  apps/mobile/src/components/property-detail/location-map-canvas.tsx
91777d09e73846d6379f7587eafe96a96a23c01b7ce54655d3d4e2b645e5e58f  apps/mobile/src/components/property-detail/property-detail-sections.tsx
dc555b94bd6438fd08dfdc3b5d18aea0bce8ced21d3e178f6509893523bf3ebb  apps/mobile/src/components/property-detail/property-gallery.tsx
01b029d5d397a75007657079f02082662f922d6d2dacea8771559945cedd852a  apps/mobile/src/lib/api-client.ts
81010e38d282591cb3db3e51e8e66784a858c0c16428ab8dd52ef3f7f9cb90e6  apps/mobile/src/lib/linking.ts
d96f08741e48ba193ecb34bb15bf9478af8c10bf2944f518da64edf246038d78  apps/mobile/src/lib/property-detail-api.ts
2c0c94df24b82862475c326e1410ccf096a00a461288b878286fb02832ef3ac8  apps/mobile/src/lib/property-share.ts
e71a48d19599d2834c2cbf4a876498e598babd9e8f18d53b0434b7212f56d2cb  apps/mobile/src/lib/property-view.ts
f521184619d099e902ca8c4b4ee18aba6d7de7c48f1bb4d64d9de2092e776cce  apps/property-detail.ts
4e83d7d5b950084d9ca914c74904cfe079fa2a603864ee666f40feec83449b00  apps/web/src/lib/property-detail-api.ts
f72f01af4f30d5b9d3c7a6817013421a5aefc7c93f091489c021428ad0cee651  apps/web/src/lib/property-detail-format.ts
3cbd89a6e28cdc0d3ec180a1e8a71c4626d639d4b87a222ebc373d4090b0d60e  apps/web/src/lib/property-policy-labels.ts
f17c4a270ab4ed280543e914c29b5d3993e3057a3cdcdada520b0199a864609d  docs/Feature Ticket List.md
30f0b6bc58b070fc435596014132fa9f1980ed5d66a4ebdea402a0d4d4206329  docs/Frontend Specification Document.md
86bf7eeaaeac3ed38307b06aaf62bd65ce234f6c94b5cca52ff297d0774936e7  docs/Operational Readiness Checklist.md
999c329eccaacbd07cf514871b7d27beef67dcb77d7c78c7d1b9c7e18d321fd2  docs/Security and Access Document.md
09d61cda7d8338baa27c3b8f7a02eee0129be78a36b33368f2b5bd94058e57c5  docs/T-27 Verification Report.md
23c3524b166a479bf73a6e7b8b95743ecba0fc15cb3078bf3cb03ab20db49ca5  docs/Technical Architecture Document.md
5203afba2fbb523970c29b8e8c1d3ff2bdf96c76f5c7b999a4122237437e277d  package-lock.json
(deleted)  apps/mobile/app/property-preview.tsx
```

- Paths: 42 changed or added (including this report) and 1 deleted.
- Code payload fingerprint (35 non-documentation files): `c7ee24fc3e63bb11e9e4472a01d247432b9c5a145b79ac56629ac2f1a17b26d2`
- Documentation payload fingerprint (6 documents, excluding this report): `a098c85d5f531031ab8ff1df83cde5f764329fa9ad82643d1c0c72d4ad879899`
- Payload fingerprint (all 41 files except this report): `5052a65420927f311bd3a812aacad520c8619dbc3a9182f6fef885132d42c9bf`


## 16. Independent finding: native view-counting uncertainty (targeted correction)

### 16.1 Finding

The independent reviewer reproduced a duplicate count in `apps/mobile/src/lib/property-view.ts` (pre-correction line 125):

1. A native view request loses its response after the server may have committed the count. The client records the listing as uncertain.
2. A later request for the same listing receives HTTP 429.
3. The client deletes the earlier uncertainty.
4. After the 60-second adoption window, the next visit uses a replacement nonce. The listing was no longer recorded as uncertain, so it was not skipped.
5. The server adopts a new identity, and the listing is counted a second time in the same app process.

**Root cause:** a definitive answer was treated as resolving the listing's earlier ambiguous attempt. A rejection shows only that the later request did not count, and says nothing about the earlier one. The same deletion ran for every success (pre-correction line 128), including a 204 that issues no visitor identity. The server returns such a 204 in two cases, and neither shows anything about an earlier attempt:
- first-contact adoption was not established (Redis unavailable or an unknown adoption outcome), so this request counted nothing;
- the request presented an identity that was still valid, which the server kept. The view write is also best effort.

So the defect affected 401 and 429 rejections and successes without an identity alike.

### 16.2 Correction

Only `property-view.ts` changed in source: the two deletions were removed and an explanatory comment added.

- A `not-counted` outcome (any 4xx) now returns without touching the uncertainty record.
- A success no longer clears the listing's record unconditionally. A record is resolved only by the existing rule: an issued identity that proves the shared first contact.
  - `adopt` attempts under the same nonce share that identity.
  - `presented` attempts under an older identity are moved to `skipped`.
- A nonce replacement still moves every unresolved listing to `skipped` for the rest of the process.

Unchanged:
- legitimate recovery: a rejection with no earlier ambiguity still leaves the listing free to count later;
- the approved 24-hour session definition, memory-only identity and the platform's secure random UUIDv4 nonce;
- the 45-second nonce reuse, single flight and no automatic retries;
- the backend and the protocol.

One side effect: a listing whose own request receives a new identity, while an older `presented` attempt for it is unresolved, is now added to `skipped`. Its view has just been counted or deduplicated under the new identity, so the skip only avoids a redundant request.

### 16.3 Regression tests (fail before, pass after)

The new describe block in `apps/mobile/src/__tests__/property-view.test.ts` uses a deterministic in-test model of the T-27 server:
- 60-second first-contact adoption keyed by the nonce;
- at most one count per identity and listing;
- the visitor header only on a newly adopted first contact;
- a lost response that still commits its count;
- a 204 with no identity when adoption fails.

The clock is the existing injected test clock. The tests assert the server-side count per listing, the number of requests per listing, the nonces sent and the skipped and uncertain state.

| Regression | Before (checkpoint code) | After |
| --- | --- | --- |
| Lost response → 429 → window expires → revisit | Failed: counted twice (`Expected 1, Received 2`) | Passed: revisit skipped; 2 requests; count 1 |
| Lost response → 401 → window expires → revisit | Failed: counted twice | Passed |
| Lost response → success without an identity → window expires → revisit | Failed: counted twice | Passed |
| Repeated rejections (429, 401, no identity, 429) after a lost response | Failed: counted twice | Passed: one nonce throughout; 5 requests; count 1 |
| Rejection with no earlier ambiguity (429, 401, no identity) → later visits | Passed | Passed: each listing counted once later; no skips |
| Established identity: normal counting and deduplicated revisit | Passed | Passed: 3 requests, identity presented, counts 1/1 |
| Presented-identity ambiguity → 429 → identity replaced → revisit | Failed: counted twice (the existing conservative skip was bypassed) | Passed: skipped; count 1 |
| Concurrent requests for the affected and other listings | Failed: counted twice | Passed: only the affected listing skipped; each counted once |
| Ambiguity later resolved by an identity issued for the same first contact | Passed | Passed: revisit presents the shared identity; server deduplicates; count 1 |

The suite has 19 tests: 10 existing and 9 new (the first row is a three-case `it.each` counted with the 429 and 401 rows). Before the correction, 6 failed and 13 passed. After it, all 19 pass. All 6 failures were the server-side count assertion receiving 2. The redacted logs are in the git-ignored `.agents/t27m-evidence/gates/` (`counting-fail-before.txt`, `counting-pass-after.txt`).

### 16.4 Focused verification (post-correction, local)

| Check | Result |
| --- | --- |
| `property-view.test.ts` (native visitor counting) | 19 passed |
| `property-detail-screen.test.tsx` (screen integration; view recording mocked at the module boundary) | 21 passed |
| `property-detail-api.test.tsx` (detail cache and durable denial) | 19 passed |
| `property-links.test.tsx` and `linking.test.ts` | 35 and 11 passed |
| Total focused run | 5 suites, 105 passed |
| `npm run typecheck`, `npm run lint` (mobile) | Clean, clean |
| Prettier (`property-view.ts`, `property-view.test.ts`, this report) and `git diff --check` (including new files) | Clean |

**Reused, not rerun:** the evidence in §9.1 (backend, PostgreSQL and Redis gates), §9.3 (Web) and §9.4 (devices). Backend and Web sources are byte-identical to the checkpoint, as shown by the unchanged hashes in §15.
- The device runs exercised the pre-correction `property-view.ts` and saw no lost responses or rejections, so they never reached the corrected path.
- The corrected path is verified only by the deterministic Jest model. No native rebuild, device run, provider call, hosted change or database write was made for this correction.
- The full mobile Jest suite was not rerun. Only `property-view.ts` changed among the sources, and the screen tests mock that module.

### 16.5 Independent acceptance of the counting correction

The independent reviewer confirmed closure of the native counting defect on the counting-accepted checkpoint (§15). Its source and tests are byte-identical in the current candidate.

### 16.6 Remaining limitations

- This remains best-effort integrity, not fraud-proofing.
- An undercount is preferred to a duplicate: a listing with an unresolved outcome is skipped for the rest of the process.
- The model assumes, like the protocol, that a request whose response was lost is processed within the server's 60-second first-contact window. A request delayed beyond that window is outside what the client can detect.
- At the time of the counting correction, the reviewer reported that the device, integration and historical-change evidence had not yet been fully reviewed. Final independent acceptance was later recorded (§19).
- AUTH-02, AUTH-04, OPS-05, OPS-06 and every other release gate in §13 remain open and unchanged.

## 17. Clarification: files reported as changed on disk during implementation

The implementation handoff said that some files changed on disk during the session and that those versions were taken as current. The tool notices behind that statement were:

| File | Cause | Final version verified by |
| --- | --- | --- |
| `apps/api/app/core/csrf.py` | Python edit (scope-path matching) | Backend unit, PostgreSQL and Redis gate runs (§9.1), which came after the edit; hash unchanged since |
| `apps/api/app/services/property_view_service.py` | Python edit (native nonce pattern) | Same as above |
| `apps/api/tests/unit/test_t27m_native_views.py`, `apps/api/tests/integration/test_t27_property_details_postgres.py` | Python edits | Same as above |
| `apps/mobile/src/lib/property-detail-api.ts` | Python edit and `prettier --write` | Final mobile Jest, lint and typecheck runs (§9.2) |
| `apps/mobile/app/properties/[slug].tsx`, `apps/mobile/src/components/property-detail/property-detail-sections.tsx` | Python edits during device fixes (inline bar, header title cap) | The final full Jest, lint and typecheck runs and the final Android and iOS device passes (§9.4) all came after the last edit to these files; hashes unchanged since |
| `apps/mobile/src/__tests__/property-detail-screen.test.tsx`, `property-detail-api.test.tsx`, `property-links.test.tsx`, `property-view.test.ts` | Python edits | The final full Jest run (§9.2) came after them. The last screen-test edit came after the final pre-handoff lint and typecheck; the post-correction lint and typecheck (§16.4) cover it |
| `docs/T-27M Verification Report.md` | Manifest insertion and Prettier | Fingerprinted at handoff |

Every notice was caused by this session's own shell-based writes (Python and `prettier --write`), which the editor tooling reports as changes on disk. Notices repeated at context-compaction boundaries re-flagged the same writes. No other process or person is known to have changed a file. At the start of this correction, the working tree matched the handed-off payload, report and full fingerprints exactly, before any edit.

**Evidential status:** these explanations are plausible but were not fully independently established. They rest on this session's own transcript and tool notices. No file-system audit trail exists, and the reviewer did not reproduce the history. What is established independently of the explanation:
- the files' final contents match the fingerprinted candidate;
- the final verification runs postdate the last recorded edit to each file.

## 18. Independent finding: anonymous native CSRF boundary (final correction)

### 18.1 Finding

Independent ASGI probes sent an HTTPS native JSON `POST` to `/api/v1/properties/pine-ridge-2/views` with no `Authorization` and no Origin, but with one of:
- `Cookie: unrelated=value`;
- `Cookie: dormiostay_csrf_anon=context`.

Both requests received the anonymous native exemption, returned 204 and reached the native visitor resolver. The Security specification (§3.4) requires the complete absence of cookies for this exemption.

**Root cause:** the native pre-auth branch of `verify_csrf` rejected only a present session cookie (`request.cookies.get(session_cookie_name)`). It never checked for a `Cookie` header as such. An empty, unrelated, anonymous-CSRF, visitor, malformed or repeated `Cookie` header therefore passed into the guest-view exemption.

### 18.2 Correction (`apps/api/app/core/csrf.py` only)

- A new helper, `_has_cookie_header(request)`, checks for the presence of any `cookie` entry in the raw ASGI header list. It does not parse cookies or test whether the value is truthy, so an empty, malformed or repeated header counts.
- The anonymous native guest-view exemption now requires `not _has_cookie_header(request)`, in addition to `POST`, no `Authorization` and the exact raw path. The existing HTTPS, native client type, JSON content type and no-Origin checks still run first, unchanged.
- A request that fails the condition falls through to the branch's existing refusal: 401 `UNAUTHORIZED`. A session cookie is still rejected earlier with 400 `AMBIGUOUS_CREDENTIALS`, as before.

Unchanged:
- the Web Origin and CSRF path, the authenticated native Bearer path (a stray non-session cookie with a valid Bearer is still accepted, as before), native signup/login pre-auth and every other exemption;
- the route, the counting protocol, the native UI, migrations, grants and dependencies.

### 18.3 Regression tests (ASGI, fail before, pass after)

The new tests are in `apps/api/tests/unit/test_t27m_native_views.py`. They go through the real application: middleware, `verify_csrf` and the views route.
- The native visitor resolver and the view write are replaced by spies, and rate-limit Redis by an in-memory fake.
- No database, Redis service or provider is used.
- Each negative case asserts the status, the error code, that the resolver was never awaited, that nothing was recorded, and that no visitor header or cookie was returned.

| Case | Before (counting-accepted checkpoint) | After |
| --- | --- | --- |
| `Cookie: unrelated=value` | Failed: 204, resolver reached (`assert (204, 1) == (401, 0)`) | 401 `UNAUTHORIZED`, resolver not reached |
| `Cookie: dormiostay_csrf_anon=context` | Failed: 204, resolver reached | 401, not reached |
| Visitor cookie `dormiostay_property_view=v3…` | Failed: 204, resolver reached | 401, not reached |
| Session cookie `dormiostay_session=abc` | Passed: 400 `AMBIGUOUS_CREDENTIALS` (already rejected) | 400, not reached |
| Empty `Cookie:` header | Failed: 204, resolver reached | 401, not reached |
| Malformed `Cookie: =;;=garbage; ;` | Failed: 204, resolver reached | 401, not reached |
| Two headers, empty first (`""`, `unrelated=value`) | Failed: 204, resolver reached | 401, not reached |
| Two headers (`a=1`, `b=2`) | Failed: 204, resolver reached | 401, not reached |
| Two empty headers | Failed: 204, resolver reached | 401, not reached |
| Legitimate anonymous native view with no Cookie header | Passed | Passed: 204, resolver awaited once with `(None, nonce)` |
| Origin present (with and without a cookie); similar routes (trailing slash 307 not followed, `viewsx` 404, detail path 405, logout 401); PUT/PATCH/DELETE 405 | Passed | Passed: resolver never reached |
| Web view with anonymous CSRF cookie, Origin and a valid `X-CSRF-Token` | Passed | Passed: 204, Web visitor cookie issued and recorded; missing token is 403 `CSRF_TOKEN_MISSING`; native resolver never used |
| Authenticated native Bearer (plain, with a stray non-session cookie, with a session cookie) | Passed | Passed: 204, 204, 400 `AMBIGUOUS_CREDENTIALS`; native resolver used for the two accepted requests, as before |

There are 13 new test cases: one 9-case parametrized test and 4 tests. Before the correction, the selected run gave 8 failed and 6 passed (the 13 new cases plus one existing Bearer test). All 8 failures were the exemption granted with the resolver reached. After the correction, all pass. The logs are in the git-ignored `.agents/t27m-evidence/gates/` (`csrf-fail-before.txt`, `csrf-pass-after.txt`).

### 18.4 Focused verification (post-correction, local)

| Check | Result |
| --- | --- |
| `tests/unit/test_t27m_native_views.py` | 31 passed (18 existing + 13 new) |
| `tests/unit/test_t07_csrf.py` (existing CSRF suite) | 32 passed. The 29 warnings are the existing `starlette.testclient` and `httpx` deprecation warnings |
| `tests/unit/test_t27_property_details.py` | 24 passed |
| Combined run of the three | 87 passed, 0 skipped |
| `ruff check`, `ruff format --check`, `mypy` (project configuration) | Clean; 150 files formatted; no issues in 150 source files |
| `git diff --check` (including new files) | Clean |

**PostgreSQL and Redis gate evidence (reviewed, not rerun):**
- The T-27M identities `test_t27_05` and `test_t27_06` send native guest views through `_native_post`, which clears the client's cookie jar before every request. They therefore send no `Cookie` header and still qualify after the correction.
- The bearer-plus-session-cookie case is rejected with 400 before the exemption, as before.
- `test_t27_redis_04` calls the service functions directly and never passes through `verify_csrf`.
- The recorded results (PostgreSQL total=6, mandatory=6; Redis total=4, mandatory=4; zero skips) remain applicable. They were not rerun, because no database writes are authorized for this correction.

**Mobile, Web and device evidence (reused):**
- Mobile and Web sources and tests are byte-identical to the counting-accepted checkpoint.
- The native client sends every request with `credentials: 'omit'`.
- The complete local fixture request log (147 requests, 30 view POSTs) records zero `Cookie` headers. Legitimate app views therefore satisfy the corrected boundary.
- No native build, device run or full suite was rerun.
- A focused Mobile Jest rerun (5 suites, 105 passed) was made only to characterise the warning below.

**React `act(...)` warning (documented, unchanged):** one `console.error` appears in `src/__tests__/property-detail-screen.test.tsx`: "An update to PropertyDetailScreen inside a test was not wrapped in act(...)". The stack shows a TanStack Query store notification, batched by `notifyManager` through `setTimeout`, re-rendering the screen through `useSyncExternalStore` after the test's last awaited step. All assertions pass and the warning does not affect any asserted outcome. It was left unchanged, because this correction does not authorize Mobile changes.

### 18.5 Remaining limitations

- The correction and its regressions are verified locally only. CI has not run on this candidate.
- Hosted behaviour behind the production proxy (its `Cookie` header handling) is not verified.
- The PostgreSQL and Redis gates were reviewed, not rerun, after this middleware change. Final CI on the PR revision must run them.
- Independent acceptance was later recorded (§19). CI on the published revision is still required.
- AUTH-02 activation, AUTH-04 hosted app links and Web fallback, OPS-05, OPS-06, the hosted database prerequisites (`0008`/`0009` with grants: DB-02, DB-06, DB-07) and final CI remain open. So does every other gate in §13.

## 19. Final acceptance, owner approval and controlled publication

### 19.1 Accepted candidate (verified before any edit, 2026-12-17)

- Local `main`, `origin/main` and `HEAD` were all `f35cae29bacf2abe750f3b98efd74e81807294a3` on `feat/t27m-native-property-details`. The index was empty and the branch was not on the remote.
- The working tree held 42 changed or added paths and 1 deletion (`apps/mobile/app/property-preview.tsx`), plus the untracked, excluded `Icon\r`.
- Recomputing with the §15 convention reproduced the accepted fingerprints exactly: payload `ae6be2b75cb64a7d42e9129e28478c5d779f38c87a224326528766de56e2e15c`, report `4b9dd8419cdf5edacbe41a1dbc0281b71a6fa9e4b435316181887e01217877e9`, full `a8ee680d0a94f40e395902bc4f39820769abe05cd7dbdc52ae94755d5a8a9ae3`, code `c7ee24fc3e63bb11e9e4472a01d247432b9c5a145b79ac56629ac2f1a17b26d2` and documentation `44904703856b7ca56007cbba752b3c44ef5afff352e031910dab2c00a912c98a`.

### 19.2 Final independent technical acceptance

- The owner's publication instruction records final independent technical acceptance of that candidate.
- **Closed defects:**
  - native view-counting uncertainty after a lost response (§16);
  - anonymous native CSRF boundary accepting a `Cookie` header (§18).
- **Supporting evidence (previously recorded, local, not rerun for this section):**
  - backend unit: 31 T-27M, 32 CSRF and 24 T-27 tests, 87 combined (§18.4); full backend unit suite 858 passed, 1 skipped (§9.1, pre-correction);
  - PostgreSQL gate 6/6 and Redis gate 4/4 mandatory identities, zero skips (§9.1, recorded before the CSRF correction and reviewed, not rerun, after it, §18.4);
  - mobile: 35 suites, 445 passed (§9.2), focused post-correction run 5 suites, 105 passed (§16.4);
  - Web: 42 files, 483 passed (§9.3);
  - simulator and emulator runtime against the local fixture (§9.4).
- The known React `act(...)` test warning (§18.4) is unchanged.

### 19.3 Owner visual approval

The owner approved the current native property-details layout on 2026-12-17. The approval covers the layout reviewed on the iOS simulator and Android emulator against the local fixture (§9.4). It does not establish physical-device rendering, spoken screen-reader output, live map tiles, production photos, hosted behaviour or performance.

### 19.4 Deferred design improvements

Optional premium UI/UX refinements are deferred until the complete Web and Mobile application is implemented, matching the T-27 Web decision. No design change was made for publication.

### 19.5 Controlled publication authorization

- **Authorized:** staging, committing, pushing the feature branch and creating one PR to `main`.
- **Not authorized:** merge, force push, rebase, branch deletion, hosted changes, database writes, provider calls, AUTH-02 activation and starting T-28.
- **Documentation only:** this section and the status lines in the Feature Ticket List and the Operational Readiness Checklist were updated. No production code or test changed. The §15 manifest and payload fingerprints were recalculated afterwards.
- **No new prerequisite:** publication adds no migration, grant, configuration, secret, integration or activation prerequisite.
- **Final fingerprints:** this report cannot contain its own hash. The report and full-candidate fingerprints are recorded in the commit body and the PR description.

### 19.6 Outstanding release requirements (all open, none verified here)

- **Pending for this PR:** CI on the published revision, including the T-27 PostgreSQL gate (6 identities) and the Redis gate (4 identities). Owner merge authorization, merge and post-merge CI follow.
- **Activation and hosted data:** AUTH-02 public authentication activation; AUTH-04 hosted `assetlinks.json` and AASA covering `/property/` and `/properties/`, signing, and the app-not-installed Web fallback on real domains; hosted `0008`/`0009` with grants (DB-02, DB-06, DB-07); the T-15 catalog blocker.
- **Redis, proxy and timing:** Upstash TTL and outage behaviour for Web and native; the native CSRF exemption and `Cookie` handling behind the production proxy; multi-instance clock skew.
- **Operations and maps:** OPS-05 performance; OPS-06 map keys and restrictions; live OSM Bright Smooth rendering and attribution; hosted MapLibre worker MIME; production Cloudinary photos.
- **Devices and later work:** physical-device verification; spoken VoiceOver and TalkBack passes; T-21M.

**Not claimed:** physical-device, live-provider, hosted, staging or production acceptance.

## Post-Merge Closure Evidence

Recorded during T-28 from a read-only check of GitHub (2026-12-17). No T-27M implementation was changed.

- **PR #49:** `feat/t27m-native-property-details` → `main`, head `83a0c3558d569999b992fc13cf9cd8497964bd48`, merged 2026-12-17T06:36:47Z.
- **Merge commit (`main`):** `469db937800bd2ee58a6c08d58cd919f7d03a541`.
- **CI:** push `49992160859` and PR `49992222167` on the head, and post-merge push `49993468320` on the merge commit, all `completed` / `success`.
- **Still open:** the hosted production readiness gates in §13 and §19, including AUTH-02 and AUTH-04, and the physical-device accessibility checks.
