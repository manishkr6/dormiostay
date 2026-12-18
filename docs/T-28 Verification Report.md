# T-28 Verification Report — Saved Properties (Shared Backend + Web)

**Branch:** `feat/t28-saved-properties`, created from verified `main` `469db937800bd2ee58a6c08d58cd919f7d03a541` (local `main` and `origin/main` agreed; the working tree held only the preserved `Icon\r`).
**State (2026-12-17):** implementation complete; the authorization-transition and concurrency corrections (§14) are applied and verified; **independently accepted, owner visually approved and authorized for controlled publication** (§15). Merge is not authorized. CI on the published revision, merge, post-merge CI, hosted migration and grant, and every production release gate remain outstanding.

## 1. Scope and approved decisions

| Decision | Applied as |
| --- | --- |
| **D1** Any active tenant may save, verified or not | API: `require_role("tenant")` with no verification check. Web: `/tenant/saved` is the only tenant route without `requireVerified`; every other tenant route keeps it (tested). Visits, owner applications and contacting owners are untouched. Owners, Admins, suspended and banned accounts cannot save (tested at API and RLS level). |
| **D3** No property snapshots for unavailable entries | Only `property_id`, `saved_at`, `available: false` and `property: null` are returned. The Web shows "No longer available", the saved date and a Remove action; the id is never rendered (tested in unit, integration and browser checks). |
| **D4** 200 per tenant, server-side, concurrency-safe | Per-tenant transaction-scoped advisory lock (no new privilege), then idempotent existing-save check, then count. `409 SAVED_LIMIT_REACHED`: "You can save up to 200 properties. Remove a saved property to save another." An existing save at the limit stays `204`. The list is never truncated. |
| **D5** Map previews and native deferred | Save on property cards (home, search, similar listings), the details page and the Saved page only. No map-preview Save. No native work (T-28M). |

Outside scope and not changed: T-27/T-27M view counting and its CSRF exemption, native clients, Redis, hosted environments.

## 2. Existing functionality reused

- Identity, sessions, CSRF, exact-Origin checks, native Bearer exemption and mixed-credential rejection (`reject_ambiguous_credentials`, `verify_csrf`, `require_role`, `verified_transaction`).
- The public visibility predicate (`public_visibility_clause`, `dormiostay_is_eligible_owner`) and the public search card projection: `search_public_properties` gained an internal `property_ids` mode, and the card mapping was extracted unchanged into `_to_public_search_item`. Public search SQL is byte-for-byte unchanged (unit test compiles both).
- Web: `PublicPropertyCard`, `AuthGateModal`, `apiClient` (CSRF bootstrap, no write retries), TanStack Query, toasts, `EmptyState`/`ErrorState`, `PropertyCardSkeleton`, `RequireAuth`, `TenantLayout`, design tokens. No new dependency.

## 3. Database: migration `0010_saved_properties` and grants

- Table `public.saved_properties`: `user_id uuid NOT NULL`, `property_id uuid NOT NULL`, `saved_at timestamptz NOT NULL DEFAULT now()`. Primary key `pk_saved_properties (user_id, property_id)`. Foreign keys to `users` and `properties`, both `ON DELETE CASCADE`. Index `ix_saved_properties_property_id`.
- `REVOKE ALL … FROM PUBLIC`, `ENABLE` and `FORCE ROW LEVEL SECURITY`.
- Policies (no `UPDATE` policy, no Admin bypass; a missing or malformed identity yields NULL and denies):
  - `saved_properties_select` and `saved_properties_delete`: role is `tenant`, user id present, `user_id` equals it.
  - `saved_properties_insert`: the same, plus an `EXISTS` for a live active tenant and an `EXISTS` for an approved property with an eligible owner.
- Runtime grant, applied separately after the migration (CI step and readiness checklist): `GRANT SELECT, DELETE ON TABLE public.saved_properties TO dormiostay_app;` and `GRANT INSERT (user_id, property_id) ON TABLE public.saved_properties TO dormiostay_app;`.
- **Downgrade is destructive:** `DROP TABLE public.saved_properties` permanently deletes every saved list.
- Single Alembic head (unit test). Hosted migration and grant execution require separate owner authorization.

## 4. API contract

All routes are mounted under `/api/v1` only when `AUTH_ENDPOINTS_ENABLED`; otherwise `404` and absent from OpenAPI (tested). All responses, including dependency, authentication, CSRF and validation errors, carry `Cache-Control: private, no-store` (enforced in `RequestIdMiddleware` for `/api/v1/saved` and `/api/v1/saved/*`).

| Route | Behaviour |
| --- | --- |
| `POST /saved/{property_id}` | `204`, idempotent. Requires the listing to be public now; hidden, unknown, malformed or no-longer-public ids get the uniform `404 PROPERTY_NOT_FOUND`, even if saved before (the visibility check runs before the "already saved" check). At the limit, `409 SAVED_LIMIT_REACHED` unless already saved. An RLS refusal (`42501`) maps to the same `404`. |
| `DELETE /saved/{property_id}` | `204`, idempotent, own rows only; works for unavailable entries. |
| `GET /saved` | `{items, total, limit}` from one `REPEATABLE READ, READ ONLY` snapshot, ordered `saved_at DESC, property_id ASC`. Available entries carry the public search card; unavailable ones carry no detail. |

Writes are Web writes (exact Origin plus `sess.` CSRF token) or native HTTPS Bearer requests. Mixed credentials: `400 AMBIGUOUS_CREDENTIALS`. Owners and Admins: `403 FORBIDDEN_ROLE`. Suspended or banned: `ACCOUNT_DISABLED`.

## 5. Web behaviour

- `SavedPropertiesProvider` (mounted around all routes when an auth context exists) owns the saved list query and per-property intents `{desired, confirmed, inflight, settledSeq}`.
- Optimistic toggle; one serialized request loop per property; rollback of that property only to the last confirmed state; honest messages for 401/session, `ACCOUNT_DISABLED`, `FORBIDDEN_ROLE`, `CSRF_*`, `PROPERTY_NOT_FOUND` (also refreshes the list), `SAVED_LIMIT_REACHED`, 429 and other failures; no automatic write retry.
- Auth scope: the query key includes the tenant id; logout or account switch starts a new generation that drops intents, ignores late responses and rollbacks, and removes other scopes' cached lists. A session-changing write in this tab (observed as it begins) and a session change reported by another tab also start a new generation immediately, so sign-out followed by sign-in to the **same** account never lets the old session's callbacks or queued requests act (§14.1). A same-session focus check keeps in-flight changes.
- A list started before a property settled never overrides it; a list started after it is authoritative again.
- Controls are disabled until the list is known and hidden for Owners, Admins, auth errors and disabled sign-in.
- Guests: the sign-in prompt names the property and returns to the same page; `/search` (with its safe query string) and `/tenant/saved` were added to the post-login return allowlist. No replay after sign-in.
- Saved page `/tenant/saved`: loading skeleton, error with Retry, empty state with "Browse stays", cards, "No longer available" entries with Remove, count, limit note, polite live announcement and heading focus after removal; `noindex`.
- Navigation: tenant-only "Saved" link in the discovery header and mobile drawer and in the tenant workspace header.

## 6. Defects found and fixed during verification

| Defect | Cause | Fix | Fail-before evidence |
| --- | --- | --- | --- |
| Search page stuck on "Searching…" for guests | The auth provider clears the query cache when the guest check settles; removing the page's old auth subscription meant it never re-rendered onto a new query. | `SearchResultsPage` and `HomePage` keep a `useOptionalAuth()` subscription, with a comment. | Without it, the existing T-26 test "hides the map and all markers when discovery is disabled" fails (passes on `main` CI). |
| Remote changes never shown after a local change | Pruning used `settledSeq < startedSeq`; a list fetched right after settling has an equal number. | `<=`. | M1 below. |
| Guest returned to `/` after sign-in from search or Saved | Return allowlist lacked those paths. | Narrow allowlist entries. | M3 below. |
| Old-session callbacks and queued requests acted after a same-account session change (§14.1) | The generation advanced only when the account scope changed outside `loading`; sign-out and another tab's sign-out/sign-in pass through `loading`, so the old generation stayed current until (or, cross-tab, even after) the same account returned. | `observeSessionWrites` `begin` and the `dormiostay-session-changed` event end the generation at once and clear the scope key. | Real-`AuthProvider` tests: in-tab sign-out sent the queued un-save (3 writes, expected 2); another tab's sign-out/sign-in did the same. |
| Isolated renders without a QueryClient crashed | Provider required a QueryClient even without auth. | Outer provider renders children only when no auth context exists. | Three route-preload tests failed before the split. |

## 7. Evidence: backend

| Run | Result |
| --- | --- |
| T-28 PostgreSQL gate at `0009` (fail-before) | 6 failed; checker rejected the JUnit as non-passing. |
| T-28 PostgreSQL gate at `0010` + grant, first run | 6 passed (2.73 s); `T28_PG_CI_ENFORCEMENT_PASSED: total=6, mandatory=6`. |
| Mutation fail-before (scratch plugin, not committed) | `no_lock` → test_05 failed; `saved_before_visibility` → test_03; `no_snapshot` → test_06 (total 4 vs 3); `no_cache_middleware` → test_04. Each 1 failed, 5 passed. |
| Migration reversibility | At `0010`: 3 policies, ACL `dormiostay_app=rd`. Downgrade to `0009`: table and data gone. Re-upgrade and grant: restored. |
| Search-caller compatibility on `0010` | Copies of the T-18 (1), T-24 (4, including the 1,000-listing performance case) and T-27 (6) integration tests: 11 passed. |
| Final T-28 gate on the pre-correction candidate | 6 passed (2.91 s); checker `total=6, mandatory=6`. |
| **Final T-28 gate on the corrected candidate (§14.2)** | **9 passed (4.71 s); checker `total=9, mandatory=9`.** |
| API offline suite (pre-correction) | 899 passed, 64 skipped (offline integration gates, including the 6 T-28 cases), 963 collected, 0 duplicate ids. T-28 unit tests: 19. |
| API after corrections | 966 collected (963 + 3 new integration identities), 0 duplicate ids; 302 passed in the 15 unit/security files that drive the shared JUnit checker; full offline suite: see §14.4. |
| Static (final) | `ruff check .` passed; `ruff format --check .` 157 files formatted; `mypy` no issues in 157 source files. |

The original six integration identities (`tests/integration/test_t28_saved_properties_postgres.py`) cover: schema, forced RLS, policies and least-privilege grants (no `UPDATE`); direct RLS cross-account reads, inserts and deletes, missing and malformed context, role and account status; save, list, remove, idempotency, unavailable entries without details, removal of unavailable entries, saved-list and details visibility parity, the unverified tenant; roles, status, Web CSRF, native Bearer, mixed credentials, private cache headers on success and error, and the auth-disabled 404; concurrent duplicates and concurrent limit enforcement with deterministic ordering (`[204, 204, 409, 409, 409]`); snapshot consistency, ordering and totals. Identities 07–09 are described in §14.2.

## 8. Evidence: Web

| Run | Result |
| --- | --- |
| New `src/lib/saved-properties.test.tsx` | 29 tests, stable across 3 consecutive runs. |
| Mutation fail-before | M1 (`<=`→`<`): "never lets a list fetched before a change settled override it" failed. M2 (no scope-generation guard after a response): "ignores late responses and rollbacks after logout or an account switch" failed. M3 (no T-28 return paths): 2 tests failed. M4 (no auth subscription on search): the T-26 disabled-discovery test failed. Sources were restored byte-for-byte (`cmp`). |
| Full suite (pre-correction) | 43 files, 512 tests passed. |
| Full suite (corrected candidate) | 43 files, **516** tests passed (4 new real-`AuthProvider` tests); `saved-properties.test.tsx` 33/33 in 3 consecutive runs. |
| Static (corrected candidate) | `tsc --noEmit` passed; `eslint src --max-warnings 0` passed; root `prettier --check .` passed; `vite build` succeeded into a scratch directory with an empty map key (the existing large-chunk warning is unchanged; 0 key occurrences in the output). |

The new tests cover:

- consistent hearts on home, similar-listing and details controls;
- optimistic success and rollback;
- concurrent mutations on different properties;
- rapid taps, including strictly serialized POST → DELETE → POST;
- delayed and out-of-order refetches;
- logout and account switch during in-flight requests;
- 401, `ACCOUNT_DISABLED`, `FORBIDDEN_ROLE`, `CSRF_*`, 404, 409 limit, 429 and 5xx, with no retry;
- the guest prompt with safe return and no replay;
- no control for Owners, Admins, auth errors or disabled sign-in;
- Saved page loading, error and Retry, empty, newest-first, unavailable entries without ids, failed removal restored, and the 200 limit note with no truncation;
- route protection: guest to sign-in, an unverified tenant allowed on Saved but still redirected from other tenant pages, and an Owner redirected home.

Existing tests were updated to mount the provider: the HomePage guest-save test, and the PropertyDetailPage test, which now expects a working Save that prompts guests.

## 9. Evidence: local browser (bounded)

Headless Chrome 159 over CDP against Vite dev and a loopback fixture API (synthetic data only), at 360, 768 and 1280 px.

- **Result: 40/40 checks passed.**
  - guest prompt and no writes;
  - saved state on search cards and the details page;
  - immediate fill;
  - exactly one POST carrying the session CSRF token;
  - no horizontal overflow on search, details or Saved;
  - Saved page order with the unavailable entry and no id;
  - unavailable removal sent as a DELETE with the token;
  - un-saving from the Saved page;
  - persistence across reload;
  - the tenant Saved link at 1280 px;
  - guest redirect from Saved to sign-in;
  - no request beyond loopback;
  - no console errors.
- **Provider request incident (disclosed).** An earlier attempt in this session ran Vite without the map fixture override. The local `apps/web/.env.local` browser map key was therefore loaded, and the search map requested the Geoapify style once per viewport, an external provider call the brief excludes. The key value appeared in that run's output. It was redacted from the stored evidence files, but it remains in the session transcript. The passing run set `VITE_MAP_FIXTURE_STYLE_URL` (dev-only) and an empty `VITE_GEOAPIFY_MAP_KEY`, and blocked `*geoapify.com*`. The key is the restricted public browser key (`OPS-06`); rotating it is the owner's decision. The completed local artifact scan is in §14.3.
- **Observation (not changed).** At 360 px the existing generic workspace header wraps its links ("My workspace / Saved / Profile / Sign out") beside the logo, as it already does for Owners. There is no overflow; a header redesign is out of scope.

## 10. Database safety and cleanup

- Only `dormiostay_t03_test_t28`, created fresh on the existing local container (127.0.0.1:5433), was used. The target, runtime role (`dormiostay_app`, `NOSUPERUSER NOBYPASSRLS`) and grants were verified before writes. Credentials were derived in memory and never printed.
- The disposable database was dropped. The cluster snapshot (databases, roles, runtime-role attributes) is identical to the pre-work snapshot. The same holds for the correction runs (§14.5).
- Redis was used only for the T-27 compatibility run (isolated DB 15 through a temporary loopback forwarder). DB 15 holds 0 keys and the forwarder is stopped.
- Docker resources, historical branches, both worktree registrations and `Icon\r` are preserved. No hosted system was contacted, apart from read-only GitHub queries for ticket evidence and the disclosed map-style request.

## 11. Documentation updates

- `docs/Feature Ticket List.md`: T-28 status. Corrected T-14M (PR #30), T-25M (PR #45) and T-27M (PR #49) statuses from read-only verified evidence (merge commits are ancestors of `origin/main`; all push, PR and post-merge runs `completed/success`).
- `docs/T-27M Verification Report.md`: post-merge closure evidence.
- `docs/Operational Readiness Checklist.md`: T-28 migration, grant, cache, CI, activation and deferral items; the T-27M CI line marked verified.
- `docs/Frontend Specification Document.md` (Part D contract and Web behaviour), `docs/Security and Access Document.md` (policies as implemented), `docs/Technical Architecture Document.md` (data model).
- `docs/Environment Configuration.md`: no change; no variable was added.
- Corrections (§14): `docs/Frontend Specification Document.md` (session-scoped Save state), `docs/Operational Readiness Checklist.md` (T-28 gate: 9 identities, 9/9 locally) and `docs/Feature Ticket List.md` (T-28 status).

## 12. Remaining release requirements

- Independent acceptance of this candidate, then owner-authorized publication; CI on the PR revision (the new T-28 PostgreSQL gate must report 9/9 with zero skips), merge and post-merge CI.
- Hosted `0010_saved_properties` and its runtime grant, each with separate owner authorization (DB-02, DB-06, DB-07). The downgrade is destructive.
- Public activation with AUTH-02; AUTH-04, OPS-05, OPS-06, T-15 catalog content, hosted Redis and trusted-proxy requirements unchanged.
- Hosted verification that `/api/v1/saved` is never cached by the proxy or CDN.
- Spoken screen-reader and physical-device accessibility checks (existing pre-release gates).
- Native saved properties (T-28M) and map-preview Save remain deferred.

## 13. Changed paths and fingerprints

SHA-256 of the working-tree bytes of the corrected candidate (this report excluded); recomputed after the §14 corrections. `Icon\r` is untracked and not part of the change.

| Status | Path | SHA-256 |
| --- | --- | --- |
| modified | `.github/workflows/ci.yml` | `8e28a37ebf3307daa8d53af3e3c98f071bb63cc466865915717ce780dabb77b4` |
| new | `apps/api/alembic/versions/0010_saved_properties.py` | `2685afbc15ebdff2359aa9feb19a2fa01d77469562eb47d381cab11acf463f2b` |
| new | `apps/api/app/api/v1/saved.py` | `699b46e2bc7e7c64e983cfad629ba135284d614768db5748e82b738badbc0be8` |
| modified | `apps/api/app/core/request_id.py` | `5e62ea152dbf9fd8a3de337dbc7ddf38058d787610ac59dc752f0228de7c0659` |
| modified | `apps/api/app/db/repositories/property_repo.py` | `c401d2ff6ac0f4589ebed120d12ae3e1c5cf922f9de5e0f9680a7358d51ad559` |
| new | `apps/api/app/db/repositories/saved_property_repo.py` | `ea5aeaefe6963aeb2614259cc9760a837080723851adc11d7482604262f27ad8` |
| modified | `apps/api/app/db/session.py` | `e6a1d2078f6d938956dcc283013f9c5582ac4c6a3cca8019d87a433bf99f0c21` |
| modified | `apps/api/app/main.py` | `5b2bc2b2042aec39ab5cbce28f33abcb58d8d868bbbfc12919100000e5ea1c88` |
| new | `apps/api/app/schemas/saved_property.py` | `9c2003958b5a8cc22e372b898a9f9d4271f16c9dc3c6093912f42d6275d8220f` |
| modified | `apps/api/app/services/property_service.py` | `6c026b5b16c78344b9ece9fd575c977620b5829224bd3e40004adc2c10ce354d` |
| new | `apps/api/app/services/saved_property_service.py` | `09796ab0d1c82e20fbd3c51d9a22c876c2cb3e888ebe195d7c867f8e5a754892` |
| modified | `apps/api/scripts/check_t06_pg_junit.py` | `4b57c65acc7c5ca2b63e913a3ebf568617797e813d309ccf225e0fcaca6349d4` |
| new | `apps/api/tests/integration/test_t28_saved_properties_postgres.py` | `96a558eda36352385b1b3407833519e5086b3ab4e1e75f54865818a7064da473` |
| new | `apps/api/tests/unit/test_t28_saved_properties.py` | `9ab1f75854fdb1fba556203e92c17bd91095087cbbf6dff244e0517e121019ca` |
| modified | `apps/web/src/app/router.tsx` | `a5df85469602b7078e9e7f0463cbcdd8433feb87ade2d5017bb76da91270035c` |
| modified | `apps/web/src/components/navigation/PublicDiscoveryHeader.tsx` | `c283eb8e3946719e1bd60de934299d9038656f6c5dae1512c4b95b3ef8fbea51` |
| modified | `apps/web/src/components/property/AuthGateModal.tsx` | `44bc43da0466a0bfd72a322d8b35f49b6bbb927f3209afcd6daed42baa3cd90f` |
| modified | `apps/web/src/components/property/PublicPropertyCard.tsx` | `d05869faaa7d248cf82350322047dc657c96ec92c5f513a30e406feca3fab6c3` |
| new | `apps/web/src/components/property/SaveHeartButton.tsx` | `a872fc968f35db54e37aaa59b06f7d66d85df2f2933a9ca7673f50071ab673ab` |
| modified | `apps/web/src/components/property/detail/PropertyDetailSections.tsx` | `0af520b9071af0be95ab64045360f598770362c27a64138dd9a1fb9f38c33014` |
| modified | `apps/web/src/layouts/LayoutFrame.tsx` | `6b90a104dd9fd49c0032c454ad627dbbd9f16e5d12a79d933d1963c452436f96` |
| modified | `apps/web/src/lib/auth-api.ts` | `7c6ba6a5b4766c1b717cc6c053852d1ab93551956a85e5588f61a1aabd1fca77` |
| new | `apps/web/src/lib/saved-properties-api.ts` | `76b4c666b26615e2cb1d355286669c39018bc992d3314bcb447b77fbb84db33f` |
| new | `apps/web/src/lib/saved-properties-context.tsx` | `e429a7b6b7b836a572417da710f6c8bfbc92aee51de7f82450dae543cb2452b4` |
| new | `apps/web/src/lib/saved-properties-store.ts` | `2eaeaa45d1dde1a00da56fd3dcdf50aa2ea8acfebe26fb29d27afcec9700b67b` |
| new | `apps/web/src/lib/saved-properties.test.tsx` | `982d17f3461469ae8f94006edf97a9e22f9e4376189bd72b2d87b5033182cc6a` |
| modified | `apps/web/src/pages/public/HomePage.test.tsx` | `594a0a4dea58dd95a025bb02f7aa4eb516ffef74b4635cb2aaa2dd3953aaeb42` |
| modified | `apps/web/src/pages/public/HomePage.tsx` | `947c759ce3df7701be834e7e03766c979a2cac60ece2d638063bb4331c4eb265` |
| modified | `apps/web/src/pages/public/PropertyDetailPage.test.tsx` | `529938604b17a809aad8367090c2b5b6bb72eba3c973af2dc6f55af6a8d62288` |
| modified | `apps/web/src/pages/public/PropertyDetailPage.tsx` | `2e99ecb8b2eaf21eff87110e6e9785766638a71b77844b1d7aed0f9037190359` |
| modified | `apps/web/src/pages/public/SearchResultsPage.tsx` | `5a134763141515423ded5e3cb029f7e30884901352a090092b2561496b1d4fdf` |
| new | `apps/web/src/pages/tenant/SavedPropertiesPage.tsx` | `aeb6c96b2c8852da5c16c233021d722221341bfe5771c809fb9684c803d0f5de` |
| modified | `docs/Feature Ticket List.md` | `70ccd2af4268a2abaafeaee8c76a4993d05524c90cdb01aad96a08c953e06020` |
| modified | `docs/Frontend Specification Document.md` | `0378023771b3185bd537b807ee35d156c66d8d0c9f90ff224ee7f16383e0607c` |
| modified | `docs/Operational Readiness Checklist.md` | `aa5a34c109d3e972e72d73d2d9049c7bc3d1ebdfbc84b1e32fd541916d2844a6` |
| modified | `docs/Security and Access Document.md` | `863422195308b736505fd47ba8fd48da9c018b194f3e2daead2b05fc0ca9648d` |
| modified | `docs/T-27M Verification Report.md` | `9c4c0b8f4e2a55c8b11e7149a51bfe479e745e4b7af3812bc6e404a5fac8ff7d` |
| modified | `docs/Technical Architecture Document.md` | `ee4ce682a693e3fd8ac1272c93d2088f4cee1521489aeb3f221821a07ad5ec12` |

38 paths (25 modified, 13 new), plus this report.

## 14. Authorized corrections (resumed 2026-12-17)

The checkpoint in §1–§13 was confirmed unchanged before work resumed: all 38 recorded SHA-256 fingerprints matched the working tree. The previous correction authorization applied. Nothing was staged, committed, pushed or merged, and T-28M was not started.

### 14.1 Authorization transition with the real `AuthProvider`

**Reproduction (fail-before).** Four new tests in `apps/web/src/lib/saved-properties.test.tsx` (group "authorization transitions with the real auth provider") mount the real `AuthProvider`, `loginApi` and `logout` over the controllable fetch server. They use synthetic users only. The fixture tenant has A saved. It then saves B (held), un-saves B (queued behind the POST) and un-saves A (held).

| Test | Before the fix | After |
| --- | --- | --- |
| Delayed success (POST B `204`) and failure (DELETE A `401 SESSION_REVOKED`) arrive while sign-out is in progress, then sign-in to the same account | **Failed:** 3 Save writes (expected 2). The queued un-save of B was sent after sign-out began. | Passed. No further write, no toast; after sign-in, the hearts show the server's list (A and B saved). |
| Delayed success and failure arrive after sign-out and sign-in to the same account | Passed. The guest state in between already ended the generation. Kept as a regression test. | Passed. |
| Another tab signs out and back in to the same account (real `BroadcastChannel('dormiostay-session')`), then delayed success and `401` arrive | **Failed:** 3 writes. The queued un-save went out under the new session. | Passed. |
| A same-session focus check while a save is in flight (prevents over-correction) | Passed. | Passed. The save completes and stays saved, with no extra write. |

**Cause.** The generation advanced only when the account scope changed while the auth status was not `loading`. Sign-out (in-tab) and another tab's session change both pass through `loading`. Until `guest` rendered, or for a cross-tab return to the same account never, the old generation stayed current. Late callbacks could then continue the request loop.

**Fix** (`apps/web/src/lib/saved-properties-context.tsx` only):
- An effect ends the generation immediately on two signals: `observeSessionWrites` `begin` (sign-in, sign-out, verify, reset and Admin MFA writes in this tab), and the existing `dormiostay-session-changed` window event (dispatched by `AuthProvider`'s `BroadcastChannel` handler).
- Ending a generation drops intents and sets the scope key to `null`, so the next signed-in render, even for the same account, is a new scope.
- The render-time generation now increments from `genRef` so the two paths cannot reuse a number.
- `AuthProvider`, the API client and other callers are unchanged.

**Mutation evidence** (source restored byte-for-byte; `cmp` identical):

| Mutation | Failing test |
| --- | --- |
| N1: no in-tab write signal | sign-out test |
| N2: no cross-tab signal | other-tab test |
| N3: over-correction, ending the generation on any `loading` | focus test |
| N4: no generation guards after a response | all three delayed-callback tests |

### 14.2 PostgreSQL concurrency identities (production database code unchanged)

New mandatory identities in `tests/integration/test_t28_saved_properties_postgres.py`, registered in `scripts/check_t06_pg_junit.py` (the unit checker test now expects 9):
- **`test_t28_07_concurrent_saves_starting_at_exactly_199`.** 199 saved. Five new saves and one re-save of an existing bookmark are all queued on the tenant lock at once (`_contend`). Result: the re-save is `204`, the new saves are exactly `[204, 409, 409, 409, 409]` with `SAVED_LIMIT_REACHED` and `private, no-store`. An independent read shows exactly 200 distinct rows: the original 199 plus the single winner. No waiter is left.
- **`test_t28_08_overlapping_delete_and_save_at_the_limit`**, at 200 saved:
  1. A save is queued behind the held tenant lock. A removal completes during that wait (removals do not take the lock). The save then sees the freed slot and returns `204`.
  2. A removal is left uncommitted while a save is evaluated. The save gets `409`, because an uncommitted removal never frees a slot. Rolling back the removal leaves exactly 200. After a committed removal, the save succeeds.
  3. Same listing: a save holds the lock with its insert uncommitted while a removal of that listing runs. Neither blocks or fails, and the committed save stands. A later removal deletes it.
  - No duplicates; no lock holder or waiter remains.
- **`test_t28_09_tenant_progress_is_independent_of_another_tenants_lock`.** The lock keys of the two tenants are asserted distinct. While tenant 1's lock is held and its save is queued, tenant 2 saves twice, lists and removes, each bounded at 10 s. Tenant 1's own removal is not blocked. Tenant 1's save completes after release. Final rows are checked independently for both tenants.

All waits are bounded, tasks are cancelled on failure, and every queued operation is verified via `pg_locks` before release.

| Run (disposable `dormiostay_t03_test_t28`, `0010` + grant) | Result |
| --- | --- |
| First run of 9 identities | 8 passed; `test_t28_08` errored in the test itself (it passed a `Property` object where the service takes its id). Fixed in the test; no production change. |
| Rerun | 9 passed (4.33 s); `T28_PG_CI_ENFORCEMENT_PASSED: total=9, mandatory=9`. |
| **Final, on the final file bytes after `ruff format`** | **9 passed (4.71 s); `total=9, mandatory=9`.** |

Mutation fail-before (scratch pytest plugin `t28_mut.py`, never in the tree; production files untouched):

| Mutation | 07 | 08 | 09 |
| --- | --- | --- | --- |
| `no_lock` | fail | fail | fail |
| `global_lock` | fail | fail | fail |
| `count_before_lock` | fail: `[204, 204, 204, 204, 204]` | fail: `409 ≠ 204` | pass |
| `delete_takes_lock` | pass | fail: bounded timeout | fail: bounded timeout |
| `global_plus_tenant_lock` | — | — | fail: tenant 2 hit the bounded 10 s wait |

The `no_lock` and `global_lock` failures came from the queue harness. `global_plus_tenant_lock` shows that test 09's own independence assertion detects cross-tenant blocking.

Because all three identities passed without production changes, `saved_property_repo.py`, `saved_property_service.py`, the migration and the grants are preserved unchanged (fingerprints in §13 identical).

### 14.3 Geoapify artifact scan and browser-fixture isolation

- **Scan.** The key was read in memory from `apps/web/.env.local`; only paths and counts were printed. Scope: the repository working tree including ignored files (`.git` excluded) and every local Claude scratchpad, 225,178 files.
  - The key occurs only in two gitignored `vite build` outputs, `apps/web/dist/assets/PropertyLocationMap-*.js` (2) and `use-media-query-*.js` (1). They date from the checkpoint's 12:56 build, which inlined `VITE_GEOAPIFY_MAP_KEY` from `.env.local` as Vite does for every `VITE_*` value.
  - `apps/web/dist` is ignored (`.gitignore:39`), has 0 tracked files and is not in the change. It was **not deleted** (a destructive operation outside this authorization); removing or rebuilding it is the owner's choice.
  - No occurrence in `.agents/t28-evidence` (including the redacted browser logs), scratchpads, sources, docs or test output.
  - The frontend worktree directory `/Users/manish/Desktop/dormiostay-frontend` is absent on disk (its registration is `prunable`), so there was nothing to scan; registration and branch are untouched.
  - The key also remains in the earlier session transcript (§9).
- **Browser-fixture isolation.**
  - The stored passing browser run recorded `external: []`: no request of any kind left loopback, so no Geoapify request was even attempted. `*geoapify.com*` was additionally on the CDP block list. There were 0 console errors.
  - A temporary scratch vitest (created and removed; `git status` identical before and after) confirmed two things. In test mode, `import.meta.env` has no map key and no fixture URL (`envDir: false`), and `resolveMapConfiguration()` yields `missing-key`. A dev fixture style wins over any key, and production ignores the fixture or any non-local URL.
  - No provider was contacted and no value was printed in this work.

### 14.4 Focused tests and static checks (corrected candidate)

- Web:
  - `saved-properties.test.tsx` 33/33 in 3 consecutive runs; full suite 43 files, 516 passed.
  - `tsc --noEmit`, `eslint src --max-warnings 0` and root `prettier --check .` passed; `vite build` (scratch output, empty key) succeeded.
- API:
  - `ruff check .` passed; `ruff format --check .`: 157 files formatted; `mypy`: no issues in 157 source files.
  - 302 passed in the 15 files that drive the shared JUnit checker; collection 966, 0 duplicate ids.
  - Full offline suite: **899 passed, 67 skipped** (the 64 earlier opt-in skips plus the 3 new T-28 integration identities), 966 collected.

### 14.5 Database and environment safety

- **Docker.** The Docker daemon was not running when work resumed. Docker Desktop was started locally; the existing `dormiostay-postgres-1` (127.0.0.1:5433) and `dormiostay-redis-1` containers came up under their restart policy. Redis was not used.
- **Disposable database.** `dormiostay_t03_test_t28` was created fresh twice with the checkpoint's harness (`.agents/t28-evidence/tools`).
  - The target, logins and runtime role were asserted before writes; credentials were derived in memory and never printed.
  - Migrations and grants were replayed to `0010`. The database was dropped after each use.
  - The cluster snapshot after the work is identical to the pre-work snapshot (`.agents/t28-evidence/corrections/`).
- **Evidence.** Stored under `.agents/t28-evidence/corrections/`.

## 15. Independent acceptance, owner approval and publication (2026-12-17)

- **Final independent technical acceptance** of the corrected candidate, from `main` `469db937800bd2ee58a6c08d58cd919f7d03a541`. The accepted fingerprints were reproduced before publication.
- **Authorization-transition defect closed** (§14.1): reproduced with the real `AuthProvider`, fixed, covered by four regressions, with mutation evidence.
- **Nine mandatory PostgreSQL integration cases** (`test_t28_01`–`test_t28_09`) passed 9/9 locally with zero skips; checker `total=9, mandatory=9` (§14.2).
- **Five concurrency mutation checks** were all detected by the new identities: `no_lock`, `global_lock`, `count_before_lock`, `delete_takes_lock` and `global_plus_tenant_lock` (§14.2).
- **Final isolated browser verification: 40/40 passed** (Chrome 159, 360/768/1280 px, synthetic loopback fixture API, fixture map style, empty map key, `*geoapify.com*` blocked).
  - Zero external request attempts, zero blocked font requests and zero console errors.
  - A further 9 state screenshots (loading, error with Retry verified, empty at three widths) made zero external requests.
  - No credential value appears in its evidence (key scan of the evidence: 0 occurrences). Evidence: `.agents/t28-evidence/isolated/` (local, not committed).
- **The earlier Geoapify incident (§9, §14.3) stands as disclosed.** The final isolated run did not repeat it, but it does not eliminate the earlier exposure: the key value remains in an earlier session transcript and in gitignored local build output. Provider-side restriction and usage verification, and any key rotation, remain separately authorized owner actions (OPS-06).
- **Owner visual approval** of the current Saved Properties implementation was given.
- **Closure update (2026-12-17):** PR #50 (`96c436327dc785f33e92aa14b62bdbf30be1c411`) merged into `main` at `197d636cddb925043cf2526e57dee0e0499254ba`. Push CI `50041902054`, PR CI `50041960368`, and post-merge CI `50043482150` all passed (Backend 899 passed / 67 expected skips; Web 516 passed; Mobile 454 passed; T-28 PostgreSQL gate 9/9 passed). Native saved properties are implemented in `T-28M`.
- **Deferred:** optional premium design refinements, until the complete Web and Mobile application is implemented. Map-preview Save (D5) remains deferred.
- **Outstanding production release requirements:**
  - hosted `0010_saved_properties` and its narrow runtime grant (DB-02, DB-06, DB-07), each separately authorized; the downgrade is destructive;
  - AUTH-02 public activation and AUTH-04;
  - OPS-05 and OPS-06, including Geoapify provider verification;
  - the remaining DB prerequisites;
  - T-15 catalog content;
  - hosted verification that `/api/v1/saved` is never cached by the proxy or CDN;
  - spoken screen-reader and physical-device accessibility checks.
- **Publication fingerprints.** Method: SHA-256 of a manifest of `<sha256 of file>  <path>` lines (two spaces, one line per path, sorted by path, newline-terminated), equivalent to sorted `shasum -a 256` output.
  - The **payload** covers the 38 paths in §13: `7a54e9c003511d01958964a98d8619a11ba34a4dd0ca66f241ab47e776ec177a`.
  - The **report** fingerprint (this file) and the **full** fingerprint (all 39 paths) cannot be embedded here without changing them. They are recorded in the commit message and PR description.
