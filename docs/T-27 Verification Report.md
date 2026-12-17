# T-27 Verification Report — Property Details Page (Web)

**Status:** Final independent technical acceptance approved. All C1–C6 findings, including the final ASCII timestamp validation defect, are closed. Owner visual approval for the fixture-verified design was recorded on 2026-12-16. The accepted implementation and publication documentation are on `feat/t27-property-details`; the current publication commit and PR are recorded below after publication. Fixture-based visual approval does not verify hosted production rendering or performance. Optional premium UI/UX refinements are deferred until the complete website and mobile application are finished. T-27 is not merged. Production activation and hosted release requirements in §14 remain open.

**Publication and CI (2026-12-16).** Published as commit `b24773574fc7942662d0a8863701f45b79425c59` (PR #48). Push CI `49770286855` and PR CI `49770373635` **failed** at the mandatory T-18 PostgreSQL step, which ran at `0007`. The T-27 public-detail read needs the `0008` view `public_property_locations`. A CI-only ordering correction is verified locally and **not yet committed or published** (§19). CI has **not** passed on any T-27 revision.

**Evidence labels:** every local browser, PostgreSQL and Redis result below used synthetic fixture data on loopback services. Nothing here verifies a live, hosted or production environment. Results are labelled **prior** (initial candidate, before C1–C6), **resume** (corrected candidate, 2026-12-16) or **final** (final targeted C1/C3/C4/C6 corrections, 2026-12-16).

**Owner-approved criterion amendment (2026-12-16).** The owner explicitly approved this T-27 visitor-session definition: "A visitor session ends when the browser discards the anonymous view cookie or 24 hours after it was issued, whichever comes first. A view counts at most once per listing per visitor session." It is recorded in the Feature Ticket List (T-27 acceptance criteria), the Technical Architecture Document, the Security and Access Document §3.4, the Frontend Specification Part D1 and the Operational Readiness Checklist.

## 1. Scope

| Area | Delivered |
| --- | --- |
| API | Additive `GET /api/v1/properties/{slug}` fields: `category_name`, named `amenities`, `location.location_name`, `location.is_exact_location`, `updated_at`; optional `institution_id` producing `distance_km`, `distance_is_approximate` and `distance_label`; explicit Owner/Admin preview (`?preview=true`, `is_preview`); uniform 404; cache headers. New `POST /api/v1/properties/{slug}/views`. |
| Web | Canonical `/property/:slug` replacing the placeholder; legacy `/properties/:slug` redirect keeping the query; premium desktop and mobile layouts; lightbox; rooms, amenities, rules, location and distance, similar stays; SEO; Share; gated Request visit and Report; best-effort view recording. |
| Links | Search cards, map previews and the featured section use URL-encoded `/property/:slug`; search cards and map previews carry `institution_id`. |
| CI | Two mandatory T-27 gates following the existing checker conventions (§10). |
| Out of scope | T-27M native screens (native routes unchanged), Save (T-28), visit requests (T-29/T-30), reports (T-32), share-preview route (T-54). |

## 2. Reuse

| Reused | How |
| --- | --- |
| Public visibility rule, `public_property_locations` view | Detail reads only through them; the location now comes from the view because `dormiostay_public_location()` lacks `show_exact_location`. |
| T-24 search snapshot session | Detail uses `get_public_search_session` (`REPEATABLE READ, READ ONLY`, guest identity). |
| Geo service Haversine and T-25 distance label | `_institution_distance_fields` is now shared by search and detail, keeping one label format. |
| Integer-rupee pricing, `formatRupees`, `sharingLabel` | Unchanged. |
| T-08 Redis client and rate-limit framework | New rule `property_view_ip`; dedup uses `acquire_redis_client`. |
| T-06/T-07 sessions and CSRF | Preview uses `extract_session_credential`, `get_current_session_and_user`, `require_user`, `require_admin`; views use `verify_csrf`. |
| T-26 MapLibre canvas | `PropertyLocationMap` reuses the lazy `PropertyMapCanvas`, `resolveMapConfiguration`, WebGL detection and the exported `MapChunkBoundary`. The canvas point type was widened to the shared `MapPropertyPoint` (it reads only shared fields). |
| UI kit | `Modal` (new `lightbox` variant), `Skeleton`, `ErrorState`, `EmptyState`, `Badge`, `PublicPropertyCard`, `PropertyCardSkeleton`, `PageHead`, `AuthGateModal` (new optional `description` and `returnTo`). |
| Wizard vocabulary | House-rule options moved to `lib/property-policy-labels.ts` and the amenity icon mapping to `lib/amenity-icons.ts`; the wizard (Steps 4 and 5) now imports both, so wording and icons have one source. |
| Shared discovery helpers | `describeAvailability`, `formatUpdatedAgo` (`apps/discovery-search.ts`, unmodified). |

No dependency was added.

## 3. API contract

See Frontend Specification Part D1 ("Property details", "Owner/Admin preview", "View counting").

- **Backward compatibility.** Every existing field keeps its name and type. New fields have defaults (`amenities` = `[]`, others `null`/`false`).
- **Data rules.** Only active rooms (by rent) and active photos (by display order) are returned. Rents and deposits stay integers. All parts come from one read snapshot.
- **Invalid institution.** An unknown or inactive `institution_id` returns `422 INVALID_INSTITUTION`, and a malformed UUID returns `422 VALIDATION_ERROR`. Both are checked before any listing lookup, so neither reveals listing existence.
- **Distance.** Computed only from public coordinates and returned only when both sides have coordinates. The label (for example `1.4 km from X (straight-line, approximate)`) never implies road distance.
- **Caching.** Public 200 responses: `Cache-Control: no-cache`. Every 404: `Cache-Control: private, no-store`, with an identical body. Preview: `private, no-store` and `Vary: Cookie, Authorization`.

## 4. Authorization and preview

- **Opt-in only.** Preview needs an explicit `?preview=true`. The mandatory T-22 gate asserts that a pending listing returns 404 even to its owner or an admin on a plain GET, so the default GET keeps that behaviour.
- **Who may preview.** The listing's live-approved Owner (own listings only) and MFA-verified Web Admins. Tenants, other owners, suspended or unapproved owners, invalid or expired sessions and guests all receive the uniform 404.
- **Same projection.** Preview reads only public location columns. RLS is unchanged: the Owner preview runs under the Owner's transaction-local identity.
- **Web.** The query key includes the viewer id, and `staleTime` and `gcTime` are 0. The auth provider clears all queries on identity change. The page shows a "Preview — not public" banner and is `noindex`. It renders no JSON-LD, canonical link, Share or Report, and never posts a view.

## 5. Cookie semantics

| Attribute | Value |
| --- | --- |
| Name | `dormiostay_property_view` (fixed, purpose-specific; no environment variable) |
| Value (**final**) | `v3.<issued_at>.<identity>.<tag>`: 10-digit Unix issue time, `secrets.token_urlsafe(32)` (43 characters) and a 43-character base64url HMAC-SHA-256 tag over `property-view-visitor:v3:<issued_at>:<identity>`, matched by `^v3\.([0-9]{10})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$` (ASCII-only classes; §17.2). The tag is compared in constant time (`hmac.compare_digest`) **before** the issue time or identity is used; any altered identity, issue time or tag, any malformed value (including the earlier unauthenticated `v2` form) and any value issued more than 60 s in the future is invalid and treated as absent |
| Integrity key (**final**) | `HMAC-SHA-256(CSRF_SECRET, "dormiostay:t27:property-view-visitor:v1")`, derived on the server exactly like the T-16 upload-token key (`app/core/r2.py::_token_secret`), from the already validated `get_csrf_signing_key`. The label is distinct from the CSRF message prefixes (`anon:`/`sess:`) and from the T-16 label, so the derived key is purpose-separated from both (asserted by unit test). It never reaches a client. Without a valid secret nothing is counted and no cookie is issued; with routes mounted (`AUTH_ENDPOINTS_ENABLED`) the secret is already mandatory. No new variable, secret, dependency or infrastructure |
| Scope | Host-only (no Domain), `Path=/api/v1/properties` |
| Flags | `HttpOnly`, `SameSite=Lax`, `Secure` outside `development` |
| Lifetime | Session cookie (no Max-Age), and valid for at most 24 hours from `issued_at`; an expired, altered or malformed value is replaced through the shared first-contact adoption (owner-approved definition) |
| Storage | Redis keys hold only `sha256(value)[:32]` |

The cookie is not an authentication credential and identifies nothing personal. Web does not rely on `sessionStorage`. No persistent fingerprint exists: the only browser-derived state is the 60-second first-contact key in §6.

**Limits of cookie integrity (final).** The tag stops a client from editing a server-issued identity or its lifetime to manufacture another valid session claim. It is not fraud-proof analytics: an anonymous browser can still discard the cookie, use a private window or another browser, and start a new visitor session, bounded only by the first-contact key and the per-IP limit. Rotating `CSRF_SECRET` invalidates every visitor cookie, so each browser may be counted once more after a rotation.

## 6. Redis behaviour and limits

- **Visitor session (owner-approved).** "A visitor session ends when the browser discards the anonymous view cookie or 24 hours after it was issued, whichever comes first. A view counts at most once per listing per visitor session." Identity validity and the deduplication record share one bound: the record's TTL is `issued_at + 86,400 − now` on the claiming clock, so both end at the same instant. The TTL is deliberately not clamped to 24 hours (§17, C3), so a value issued up to 60 s ahead by a skewed instance cannot outlive its record. Integer-second truncation only ever makes the record outlive the identity, the safe direction.
- **Claim.** A Lua script atomically sets `pv:v2:seen:{property}:{digest}` with `SET NX EX <remaining session>` and a random per-request claim value. An expired or malformed value is never claimed.
- **First contact (C1).** A request without a valid cookie runs `pv:v2:first:{sha256(ip|ua)}` (`SET NX EX 60`, else `GET`): concurrent first-contact requests from one browser adopt one shared value, so every response sets the same cookie and no response order leaves an unclaimed identity. **Final:** adoption succeeds only when the script returns a stored value that passes the integrity check. If the adoption call fails (Redis error, timeout or unknown outcome), returns nothing, or returns a corrupt or forged entry, the request counts nothing and sets **no** cookie, so it can never overwrite the identity another concurrent response adopted. The script no longer returns an unstored candidate. An invalid presented cookie re-enters the same adoption, so within the window the browser gets its adopted identity back rather than a conflicting one.
- **Release (C2).** Compare-and-delete on the request's own claim value, so a release can never remove another request's claim. A claim is released only when the increment certainly did not persist: a failure before the transaction body completed (rolled back), or an UPDATE that matched no row. A failure after the body completed may follow a durable COMMIT whose acknowledgement was lost; the outcome is `write_outcome_unknown` and the claim is kept, preferring a missed count to a duplicate. If Redis fails during a release, the claim stays until its bounded TTL.
- **Outcomes.** `counted`, `duplicate`, `not_public`, `excluded_viewer` (the listing's Owner, or any Admin), `dedup_unavailable`, `lookup_failed`, `write_failed`, `write_outcome_unknown`.
- **What it guarantees.** At most one count per listing per visitor session. Repeats, other tabs, concurrent first loads, retries and ambiguous commits within the session are not counted. A browser that keeps the cookie past 24 hours starts a new visitor session and may be counted once more.
- **What it does not.** Cookieless clients are bounded only by the 60-second first-contact key and the per-IP limit of 60 per minute (20 per minute in-process when Redis is down). If Redis is unavailable, including local development without `REDIS_URL`, nothing is counted and (**final**) no visitor cookie is issued; the next request after recovery establishes an identity. Anonymous users can discard cookies and start new sessions (§5).
- **Responses.** The endpoint always answers `204 private, no-store`, except `429` once the rate limit is exceeded. Web ignores every failure.
- **Native.** Native guests are rejected by the existing CSRF rules for cookie-free writes (401) until T-27M.

## 7. Database write authorization

One raw-SQL conditional update runs under the transaction-local `system` role:

```sql
UPDATE public.properties SET view_count = view_count + 1
WHERE id = :id AND status = 'approved' AND dormiostay_is_eligible_owner(owner_id) IS TRUE
  AND owner_id IS DISTINCT FROM :viewer AND view_count < 2147483647
RETURNING view_count
```

The update relies only on existing permissions:

- the `UPDATE` grant on `properties` that `dormiostay_app` already holds (T-18);
- the `system` branch of the existing `properties_update` RLS policy;
- the existing `dormiostay_protect_property_columns` trigger, which lets `admin` and `system` change `view_count`.

Raw SQL bypasses the ORM `onupdate`, so `updated_at`, status, moderation, verification and availability are never written. The PostgreSQL gate asserts this from an independent transaction. **No migration, grant, policy or privilege change was needed.**

## 8. Privacy and caching

- **Projection.** It excludes the owner id, phone and email, the private address, exact coordinates when the owner chose approximate, moderation fields, `view_count` and inactive rooms, photos and amenities. The PostgreSQL gate asserts the absence of each by key and value.
- **Uniform 404.** Unknown, pending, rejected, suspended-owner, unapproved-owner and unauthorized-preview requests return byte-identical bodies.
- **JSON-LD.** Public pages only. It contains no ratings, offers or availability claims, and includes `geo` only when the owner published the exact location. The existing `<` escaping in `PageHead` is preserved.
- **`noindex`.** Applied to previews, the not-found page, the error page and the loading state.

## 9. Results

### 9.1 Backend

- **Lint and types (final):** `ruff check .` and `ruff format --check .` pass (149 files); CI-equivalent `mypy` reports no issues (149 source files).
- **Complete suite (prior; not rerun on resume):** `pytest` **844 passed, 53 skipped** (897 collected).
- **Corrected skip classification.** The prior wording ("the skips are the opt-in PostgreSQL and Redis modules") was incomplete. Reconciled by collection on resume, the 53 default-run skips are:

  | Skips | Source | Reason |
  | --- | --- | --- |
  | 40 | Earlier `tests/integration/` cases (pre-T-27 modules) | **36** are opt-in PostgreSQL/Redis cases (`T06_POSTGRES_TEST`, `T08_REDIS_TEST`) of modules that each have a mandatory CI identity gate (T-06–T-11, T-14P–T-20, T-22, T-24). **4** are `tests/integration/test_database.py` cases, which skip without `TEST_DATABASE_URL`; this module has **no** mandatory identity gate of its own, and the CI baseline `pytest` step does not set `TEST_DATABASE_URL`, so they are skipped there too (final correction of the earlier "each runs in its own mandatory CI gate" wording; CI was not changed for this documentation fix) |
  | 5 | Earlier T-27 cases: `tests/integration/test_t27_*` (prior identities 3 + 2) | Opt-in; ran for real in §9.2 |
  | 7 | Security PostgreSQL cases: `tests/security/test_postgres_rls_integration.py` (4), `tests/security/test_t13_admin_mfa_postgres.py` (3) | Opt-in PostgreSQL (`T06_POSTGRES_TEST`); not under `tests/integration/` |
  | 1 | Offline catalog case: `tests/unit/test_gate4_grant_guard.py::test_disposable_postgres_oid_and_maintain_real_catalog` | Offline-mode guard (`OFFLINE_ONLY` defaults to `1`) |

  The two conditional skips in `tests/unit/test_t03_security.py` (root user; missing `openssl`) did not apply on this machine. The corrected candidate collects **901** tests (897 plus 2 new unit and 2 new integration identities, 0 duplicate node ids). A default run is therefore expected to skip 55 (47 + 7 + 1); this is derived from collection, not from a rerun of the full suite. **Final:** the candidate collects **903** tests (2 new unit tests; 0 duplicate node ids). A per-test run of `tests/integration/`, `tests/security/` and the offline guard without the opt-in variables (final) skipped exactly 55: 40 earlier integration (4 of them `test_database.py`), 7 T-27 integration (4 + 3), 7 security PostgreSQL and 1 offline catalog case.
- **New unit file:** `tests/unit/test_t27_property_details.py`, **24 collected, 24 passed** after the ASCII validation correction (§17.2, adding `test_t27_non_ascii_adoption_values_are_rejected_through_the_route`); **23 collected, 23 passed (final;** 21 at resume, plus `test_t27_failed_first_contact_counts_nothing_and_sets_no_cookie` and `test_t27_visitor_cookie_integrity_rejects_any_modification`**)**. They cover:
  - route absence when authentication is disabled;
  - additive fields and privacy;
  - distance labels and the 422 cases;
  - uniform 404s;
  - preview headers and role rules;
  - CSRF origin rejection;
  - cookie attributes, reuse and `Secure` in staging;
  - uniform 204 and the 429 threshold;
  - fail-safe paths and the Redis claim with Redis missing or failing;
  - token and key hashing, and the increment SQL;
  - first-contact adoption (C1) and the visitor-session lifetime, including exhaustive identity/record alignment across the skew window and the 24-hour boundary (C3);
  - **final C1:** a failed, nil, corrupt or forged adoption yields no identity and no cookie; only the established identity reaches the counter; no secret means no counting and no cookie;
  - **final C3:** genuine cookie; modified timestamp (±1 s, −1 h, +1 s) with unchanged identity; modified identity with unchanged timestamp; modified tag; another value's tag; `v2` and other malformed forms; another deployment's secret; missing secret; expiry and the ±60 s skew boundary; the derived key differs from the CSRF and T-16 keys;
  - enforcement for both gate checkers, including an AST check that the expected identities exist in the test files.
- **Duplicates:** 0 duplicate collected node ids and 0 same-module redefinitions.

### 9.2 Gate identities (final run; identities unchanged since resume)

| Gate | Identities | Result |
| --- | --- | --- |
| PostgreSQL (`dormiostay_t03_test_t24`, 127.0.0.1:5433, runtime role `dormiostay_app`, Redis DB 15) | `test_t27_01_public_detail_projection_privacy_and_distance`, `test_t27_02_owner_admin_preview_authorization_and_cache_isolation`, `test_t27_03_view_counter_dedup_concurrency_failures_and_isolation`, `test_t27_04_first_contact_identity_and_commit_outcome` | **Final: 4 passed, 0 failures, 0 errors, 0 skips**; `T27_PG_CI_ENFORCEMENT_PASSED: total=4, mandatory=4` |
| Redis (DB 15) | `test_t27_redis_01_view_claim_atomicity_ttl_expiry_release_and_outage`, `test_t27_redis_02_view_rate_limit_threshold_retry_after_and_fallback`, `test_t27_redis_03_first_contact_adoption_and_claim_ownership` | **Final: 3 passed, 0 failures, 0 errors, 0 skips**; `T27_REDIS_CI_ENFORCEMENT_PASSED: total=3, mandatory=3` |

No new gate identity was needed: the final C1 and C3 coverage was added inside the existing mandatory identities (`test_t27_03`, `test_t27_04`, `test_t27_redis_01`, `test_t27_redis_03`).

**What test 03 asserts.** It checks persisted `view_count` and the unchanged remainder of each row (including `updated_at`, moderation and availability) from an independent transaction across these cases:

- first view; repeat with the cookie; second visitor;
- ten and twelve concurrent requests sharing a cookie (exactly one counted);
- unknown, pending and suspended-owner listings (no write, same 204);
- the listing's Owner and an Admin (excluded);
- the visitor-session lifetime on a controlled clock: no recount at +1 h, +12 h or +86,399 s; a new session at +86,400 s counts once;
- **concurrent requests at the expiry boundary (resume):** eight concurrent first views in the session's last 10 seconds count once, with a record TTL of 1–10 s; at the boundary, eight concurrent requests still carrying the ended identity adopt one new session (a single cookie value in every response, whatever the arrival order) and count once; the ended identity can never claim again; repeats in the new session do not count;
- a Redis outage (nothing counted; **final:** the 204 carries no Set-Cookie);
- **Redis recovery (final):** the same browser's next visit establishes an identity and counts once; repeats are duplicates;
- **cookie integrity (final C3):** a genuine first-contact cookie counts once; then its issue time altered (−1 s, −2 h, +30 s), identity altered, tag altered, the `v2` form and a malformed value each get the genuine identity back in Set-Cookie through the shared adoption, create no deduplication record for the altered value, and count nothing (exactly one UPDATE in total);
- a database failure before the UPDATE (claim released, then the retry counts once);
- final persisted totals: `approx` +5 and `second` +7, every other column unchanged.

**What test 04 asserts (C1, C2).**

- C1a: two concurrent first-contact requests count once, and a follow-up carrying **either** response's cookie (both arrival orders) does not count again.
- C1b: five tabs over two listings before any cookie: one count per listing, and every possible final cookie is a duplicate.
- **C1c (final): the first adoption fails while every later Redis operation succeeds.** A wrapper fails exactly the first adoption call (the test asserts it fired once, on an adoption, and counts the adoption calls). Two concurrent first contacts: one UPDATE, the failed response has **no** Set-Cookie and the other sets the shared identity; for both response arrival orders the browser's final stored cookie is that identity and the immediate next request with it is a duplicate. Five tabs over two listings with the first adoption failing: exactly one tab gets no cookie, the rest share one identity, one count per listing, and follow-ups do not count. All adoptions failing: no cookie and nothing counted; after recovery the next request counts once and its repeat does not.
- C2, lost COMMIT acknowledgement: the COMMIT is durable, then the call fails. The test asserts that the injected failure was **reached exactly once**, that exactly one UPDATE ran, and that sequential and concurrent retries never count again.
- C2, confirmed pre-write failure and confirmed rollback after the UPDATE: nothing persisted, the claim was released, and the retry counts once.
- C2, a concurrent retry while the first write is in flight is a duplicate (one UPDATE).
- C2, Redis fails during the release: the claim survives with a bounded TTL; the view is missed, never duplicated.
- Unchanged `updated_at` and unrelated listing state.

**Checker rejections confirmed.** Prior: each checker rejected a run without the opt-in variable and a run with an earlier failed JUnit file; the PostgreSQL checker also rejected a run without `T08_REDIS_TEST`. Resume: invoking both checkers without the Redis opt-in was again rejected (`T27_PG_CI_ENFORCEMENT_FAILED: T-27 view-counter enforcement requires T08_REDIS_TEST=1.`, `T27_REDIS_CI_ENFORCEMENT_FAILED: T08_REDIS_TEST must be set to '1'.`) before passing with it.

**Infrastructure (final).** Docker Desktop was again not running; it was started normally to reach the same existing containers (no reset, prune, volume or configuration change), and the same loopback forwarder was used for the runs and stopped afterwards.

**Infrastructure (resume).** Docker Desktop was not running. Under the owner's authorization it was started normally (no reset, prune or volume change); the existing `dormiostay-postgres-1` and `dormiostay-redis-1` containers became healthy with their existing volumes. The Redis container publishes 127.0.0.1:6380, and the disposable-Redis guard requires port 6379 and DB 15, so the existing loopback-only TCP forwarder (127.0.0.1:6379 → 127.0.0.1:6380, no Docker change) was restarted for the runs and stopped afterwards.

**Disposable-target safety.** Before any writes (prior and resume): the target was verified as loopback 127.0.0.1:5433 with database `dormiostay_t03_test_t24`; the runtime role was verified as `dormiostay_app`; the app and hosted databases were not used; and Docker resources were preserved (existing containers only).

**Restoration.** Fixture rows from all local gate runs were removed in one transaction using only the `t27-` / `T27 ` prefixes. A dry run came first, and the commit required every table count to equal the pre-T-27 baseline. Afterwards, all **23 tables match the baseline by count and content MD5**. Policies, table, column and routine grants, roles, forced RLS and the Alembic head (`0009_public_listing_owner_set`) are unchanged. Redis DB 15 and DB 0 hold 0 keys.

**Restoration (final).** A fresh read-only snapshot before the final runs matched the resume post-cleanup snapshot exactly. Fixture writes were limited to the verified disposable target and Redis DB 15. After the fail-before/pass-after reproductions and both gate runs, the same prefix-scoped cleanup (dry run first, zero count mismatches; 154 properties and 84 users with their children after the first round, 44 and 24 after the final gate rerun) was committed. The final snapshot matches the pre-run baseline for all 23 tables by count and content MD5, plus policies, table, column and routine grants, roles, forced RLS and the Alembic head. Redis DB 15 holds 0 keys.

**Restoration (resume).** Before the resume runs, a fresh read-only snapshot matched the original pre-T-27 baseline exactly. Afterwards, the same prefix-scoped cleanup (dry run first: 88 properties, 48 users and their children; zero count mismatches) was committed, and a new snapshot again matches the original baseline for all 23 tables by count and content MD5, plus policies, grants, roles, RLS and the Alembic head. Redis DB 15 holds 0 keys.

### 9.3 Web

- **Prior (initial candidate):** ESLint, Prettier, `tsc --noEmit` and the production build passed; the full suite had 451 passing tests in 40 files. `PropertyDetailPage` was its own chunk of about 44 kB (13 kB gzip), and MapLibre stayed lazy.
- **Resume (corrected candidate):** `tsc --noEmit` passes; ESLint (`--max-warnings 0`) and Prettier `--check` pass on the changed files. The affected set passed **51/51 in 7 files**. The full Web suite and the production build were not rerun.

  | File | Tests | Covers |
  | --- | --- | --- |
  | `PropertyDetailPage.test.tsx` | 9 | Real data and honest fallbacks, SEO, single view POST with CSRF; uniform not-found; bare 404 and network failure never shown as not-found, with retry; preview isolation; legacy redirect with query; campus change and invalid-campus drop; gated actions; empty states and similar-stays failure and retry; clipboard fallback |
  | `PropertyDetailPage.access.test.tsx` (new, C4/C6) | 11 | Withdrawn listing and revoked preview removed with Share, canonical and JSON-LD; transient failure keeps details; no preview reuse after role or Admin MFA change, or from a delayed response; honest freshness labels |
  | `PropertyGallery.test.tsx` | 5 | Rail, selection and real count; lightbox keyboard, buttons, swipe and focus restoration; zero, one and failed photos; mobile counter and lazy loading |
  | `property-detail.test.ts` | 10 | Paths and encoding; private preview path separate from public paths (C5, hostile slug); not-found classification; Cloudinary transform; `getSafeReturnTo`; summaries and freshness (C6); curfew and locality; photo order; policy labels |
  | `PublicPropertyCard.test.tsx` | 12 | Canonical link carrying the institution; no card link ever carries `preview` (C5) |
  | `OwnerPropertiesPage.test.tsx` (new, C5) | 2 | Preview link per listing (`/property/<slug>?preview=true`) beside the unchanged Resume draft/View summary and Add links; client-side navigation; no write |
  | `AdminPropertiesPage.test.tsx` | 2 | Existing moderation, verification and 409 recovery flow (unchanged); new C5 preview link and navigation, Review listing still opens the modal, no write |

  The placeholder page and its 2 tests were removed with the page.
- **Final:** `tsc --noEmit`, ESLint (`--max-warnings 0`) and Prettier `--check` on the changed files pass. Directly affected suites: **45/45 in 3 files** (`PropertyDetailPage.access.test.tsx` 25, `PropertyDetailPage.test.tsx` 9, `property-detail.test.ts` 11). The access suite adds, for **both** public details and private preview: success → denial; → network failure; → server error; → pending retry then failure; placeholder reuse for another campus after denial and failure; fresh authorized success restoring the listing (and a later transient failure keeping the fresh details); a success requested before the denial but arriving after it; an authorization-context change with a pending request after a denial; and ordinary transient failure without a denial. Each asserts rendered content and the document head (title, description, robots, `og:title`, `og:url`, `og:image`, canonical, JSON-LD). Two C6 rendered-label cases and one strict formatter test were added. Other suites were not rerun.
- **Duplicates:** 0 duplicate `it` titles in the seven files (final: 0 in the changed test files); 0 duplicate backend node ids and 0 same-module `test_` redefinitions in the T-27 Python files.
- **Not run:** the Mobile suites. No native source and no shared module consumed by native (`apps/discovery-search.ts`, `apps/discovery-map.ts`) changed.

## 10. CI enforcement

- **New steps in `.github/workflows/ci.yml`.** Only two steps were added, following the existing T-24 and T-19 patterns; nothing else in CI changed:
  - "Verify mandatory T-27 property details, preview and view-counter operations against PostgreSQL and Redis": the ci database, `T06_POSTGRES_TEST`, `T08_REDIS_TEST`, `REDIS_URL=redis://localhost:6379/15`, then `check_t06_pg_junit.py --suite t27`.
  - "Verify mandatory T-27 view deduplication and rate-limit Redis operations": `check_t08_redis_junit.py --suite t27`.
- **Checker rules.** The checkers require the opt-in, a safe `dormiostay_app` target and a valid disposable Redis URL. They reject missing or duplicate identities, skips, failures and errors. Expected identities: PostgreSQL 4 (`test_t27_04_first_contact_identity_and_commit_outcome` added), Redis 3 (`test_t27_redis_03_first_contact_adoption_and_claim_ownership` added).
- **Status.** **Failed** on published commit `b2477357`: push CI `49770286855` and PR CI `49770373635`. The api job failed at the T-18 step before reaching any T-27 gate; the web and mobile jobs, the API baseline suite and the static checks passed. Passed locally on the corrected candidate (§9.2). The CI ordering correction is in §19; CI on the follow-up revision is **pending**.

## 11. Browser verification

**Setup.** Headless Chrome 159 with SwiftShader WebGL, driven over the DevTools Protocol by a Node script (built-in WebSocket; no new dependency). The app ran on a separate Vite dev server (127.0.0.1:5181) with the T-26 dev-only `VITE_MAP_FIXTURE_STYLE_URL` pointing at a local GeoJSON style. A loopback fixture API supplied synthetic data, with existing site images standing in for listing photos.

**Result: 42/42 checks passed** at 1280, 1600 (wide), 768 and 360 px:

- **Layout:** no horizontal overflow at any width.
- **Desktop gallery and card:** the info card overlaps the gallery without covering the rail or View photos and stays sticky under the header (top 96 px). There are 4 thumbnails, and selecting one changes the featured photo.
- **Section tabs:** clear the sticky header, stay sticky, and focus the heading.
- **Map:** renders with all three required credits and an "approximate location" marker.
- **Campus distance:** chosen through the catalog; shows the straight-line label and updates the URL.
- **Similar stays:** the current listing is excluded.
- **Lightbox:** arrows, Escape and focus restoration work; at 360 px it is full screen (360×780) with controls.
- **Mobile:** the carousel counter shows `1 / 7`, and swiping updates it to `3 / 7`. Touch targets in the main content are at least 44 px. Rooms show as cards below 640 px and as a table at 768 px.
- **Sticky bar:** never hides a focused control and ends before the footer.
- **States and routes:** the uniform not-found page is `noindex`; the sparse listing falls back honestly; the preview has its banner, is `noindex`, and has no JSON-LD, canonical link or Share; the legacy redirect keeps its query; direct load and refresh work.
- **Network:** no request left loopback, and there were no unexpected console errors. The only expected entries were the guest `401` from `/auth/me` and the intentional not-found probe.

**Findings fixed during the checks:**

1. The desktop section tabs were not actually sticky: the sticky element's parent was only as tall as the nav itself.
2. The lightbox photo was cropped, because Tailwind's `object-cover` utility overrode the component CSS.
3. The lightbox title was indigo on the dark backdrop.
4. "From ₹x – ₹y" wording, and "/ month" wrapping in the card and the mobile bar.

**Fonts.** The existing app shell loads Google Fonts from `index.html` (pre-existing, not T-27). An earlier non-strict run fetched those public font files. The final run blocked them, so the evidence screenshots use system fallback fonts instead of Playfair Display and Inter.

**Not covered.** No Lighthouse or LCP run was made for this page (§14). Real Cloudinary photos were not used.

### 11.1 Bounded C4/C5 browser run (resume)

The full visual harness was not repeated. A separate script (`run-c4c5.mjs`) used the same headless Chrome, Vite on 127.0.0.1:5181 (empty `VITE_GEOAPIFY_MAP_KEY`, fixture `VITE_MAP_FIXTURE_STYLE_URL`) and a stateful copy of the loopback fixture (`fixture-api-c4c5.mjs`: guest, Owner or MFA-verified Admin session; withdrawn listing; revoked preview). **Every** non-loopback request was failed at the network layer through the DevTools `Fetch` domain and recorded; the only attempts were 3 to `fonts.googleapis.com`. Refetches used the app's real trigger: the app disables refetch-on-focus, so a genuine Chrome offline→online transition fired React Query's refetch-on-reconnect, after the 30-second public `staleTime` (immediately for previews, `staleTime` 0).

**Result: 20/20 checks passed.**

- **C4a, withdrawn public listing:** once loaded, Share, canonical, JSON-LD and `og:url` were present. After withdrawal and a refetch, the listing name and content, Share, canonical, JSON-LD and `og:url` were all removed, and the page showed "We couldn’t find this stay" with `noindex, nofollow`.
- **C5a, Owner:** the management list links to `/property/fixture-draft-stay?preview=true` next to the unchanged `/owner/properties/p9/edit`. Clicking navigates client-side to the preview: banner shown, `noindex`, no Share, canonical, JSON-LD or `og:url`. The listing was requested only with `?preview=true`, and no view POST was made.
- **C4b, revoked preview:** after server-side revocation and a refetch, the listing content and banner were removed, with no Share or public metadata.
- **C5b, Admin:** the moderation queue links to the same preview path, and Review listing is unchanged. Navigation reaches the preview without Share or public metadata; only GET requests were made.
- **Console:** no unexpected errors. Expected entries were the guest `401`s, the intentional `404`s and the blocked font requests.

**Harness corrections made during the run (not product defects).** (1) A synthetic `visibilitychange` must bubble, as the browser's does, for React Query's window listener to see it; the app in any case disables focus refetch, so reconnect was used instead. (2) Requests cancelled by client-side navigation made `Fetch.continueRequest` reject; the harness now ignores those, and the orphaned headless Chrome it had started was stopped.

### 11.2 Final C4 browser run (durable denial)

Same headless Chrome (CDP, Node built-ins only), a separate Vite dev server on 127.0.0.1:5181 (empty `VITE_GEOAPIFY_MAP_KEY`, fixture `VITE_MAP_FIXTURE_STYLE_URL`) and `fixture-api-final-c4.mjs` (a copy of the C4/C5 fixture with a `down` switch). **Every** non-loopback request was failed at the network layer and recorded: the only attempts were 2 to `fonts.googleapis.com`, both blocked. Refetches used the app's real trigger (offline→online reconnect, after the 30 s public `staleTime`; immediately for previews). For each of public details (guest) and private preview (Owner):

1. success: listing visible;
2. definitive `PROPERTY_NOT_FOUND`: hidden;
3. **transient network failure**: Chrome itself failed the detail request (`Fetch.failRequest`, `ConnectionFailed`) while the fixture would have answered 200, so only the failure stood between the page and a restore. The harness recorded the failed request;
4. server error: the fixture dropped the socket and the same-origin proxy answered 5xx; checked again after settling;
5. a fresh successful, authorized response restores the listing.

At steps 2–4 the page was checked for leaks of: listing name and `h1`; description; rooms and prices; address and landmark; listing photos (identified by their listing alt text); the map; the Share control; canonical; JSON-LD; `og:url`; `og:image`; the title; and the preview banner. It also required `noindex, nofollow` and "We couldn’t find this stay". The only images on the denied page are the site logo and footer panorama (empty alt), recorded in `final-c4-results.json`.

**Fail-before (actual, checkpoint C4 files temporarily restored, then the corrected files restored and hash-verified):** 13 passed, **6 failed**. In both modes, steps 3, 3c and 3d leaked the name, description, rooms, location, photos and map; public mode also leaked Share, canonical, JSON-LD, `og:url`, `og:image` and the title; preview mode also leaked the banner. Visible → hidden → **visible**.
**Pass-after (actual): 19/19 passed.** Visible → hidden → **hidden** through network failure and server error; restored only by the fresh success. No view was ever posted for the preview, and there were no unexpected console errors.

*Harness notes (not product defects):* Vite's dev proxy turns a dropped upstream socket into a 5xx, so the browser network failure is injected in Chrome instead; the first photo detector matched site assets by file name and was replaced by the listing-specific alt text.

## 12. Evidence paths

These files are ignored by Git (`.agents/` in `.gitignore`), outside the scratchpad, and not committed. All of it is synthetic fixture data.

**Screenshots** (`/Users/manish/Desktop/dormiostay/.agents/t27-evidence/shots/`):

1. `01-desktop-gallery-and-card.png`
2. `02-desktop-rooms-amenities-rules.png`
3. `03-desktop-location-and-similar.png`
4. `04-mobile-gallery-and-overview.png`
5. `05-mobile-rooms-with-sticky-bar.png`
6. `06-mobile-lightbox.png`
7. `07-not-found-state.png`

**Browser harness and results:** `.agents/t27-evidence/browser/` (`fixture-api.mjs`, `run-checks.mjs`, `browser-run.log`, `browser-results.json`).

**Database and Redis evidence:** `.agents/t27-evidence/db/`:

- JUnit files: `t27-pg-junit-final.xml`, `t27-redis-junit-final.xml` and the earlier runs;
- snapshots: `baseline-before.json`, `baseline-after-gates.json`, `baseline-after-cleanup.json`.

**Tools:** `.agents/t27-evidence/tools/` (environment wrapper that never prints URLs, read-only snapshot, prefix-scoped cleanup, loopback Redis forwarder).

**Resume evidence (2026-12-16):**

- `.agents/t27-evidence/db/resume/`: `baseline-before.json`, `baseline-after-gates.json`, `baseline-after-cleanup.json`, `cleanup.txt`; `t27-pg-junit-final.xml`, `t27-pg-run.txt`, `t27-pg-checker.txt`; `t27-redis-junit-final.xml`, `t27-redis-run.txt`, `t27-redis-checker.txt`; `failbefore-c1-c2.txt`, `failbefore-c1-c2-junit.xml`, `failbefore-c3-skew.txt`.
- `.agents/t27-evidence/acceptance-fixes/`: `web-fail-before.txt` (C4/C6, prior session), `web-c5-fail-before.txt`, `web-affected-final.txt`, `hold-web/` (pre-correction Web copies).
- `.agents/t27-evidence/browser/`: `fixture-api-c4c5.mjs`, `run-c4c5.mjs`, `c4c5-run.log`, `c4c5-results.json`.
- `.agents/t27-evidence/checkpoint-pre-acceptance-fixes/`: the pre-correction tree and its manifest, used as the fail-before source.
- `.agents/t27-evidence/manifest-resume.txt`: fresh per-path fingerprints (§15).

**Final evidence (2026-12-16):**

- `.agents/t27-evidence/checkpoint-pre-final-corrections/`: recoverable checkpoint of all 48 present candidate paths (hashes verified against `manifest.txt`, the resume manifest) plus `tracked.patch`.
- `.agents/t27-evidence/final-corrections/web-c4-c6-fail-before.txt` (10 failed on the checkpoint code) and `web-affected-final.txt` (45/45).
- `.agents/t27-evidence/final-corrections/db/`: `failbefore-c1-c3.txt` and `passafter-c1-c3.txt` with their scratch reproductions (`test_failbefore_c1_c3.py`, `test_passafter_c1_c3.py`); `t27-pg-junit.xml`, `t27-pg-run.txt`, `t27-pg-checker.txt`; `t27-redis-junit.xml`, `t27-redis-run.txt`, `t27-redis-checker.txt`; `baseline-before.json`, `baseline-before-final.json`, `baseline-after-gates.json`, `baseline-after-cleanup.json`, `cleanup.txt`, `cleanup-final.txt`.
- `.agents/t27-evidence/browser/`: `fixture-api-final-c4.mjs`, `run-final-c4.mjs`, `final-c4-run.log`, `final-c4-results.json`, `run-final-c4-failbefore.mjs`, `final-c4-failbefore-run.log`, `final-c4-failbefore-results.json`.
- `.agents/t27-evidence/manifest-final.txt`: final per-path fingerprints (§15).

## 13. Dependency-blocked and deferred actions

| Item | Owner ticket | Current behaviour |
| --- | --- | --- |
| Request a visit | T-29/T-30 | Guests see the auth gate (with return to this page). Signed-in users see "Visit requests are coming soon". Nothing is sent. |
| Report this listing | T-32 | Auth-gated; honest unavailable notice; nothing submitted. |
| Save | T-28 | No Save control on the details page. Similar-stay cards keep the accepted T-25 heart, which gates guests and shows "coming soon" to signed-in users. |
| Rich share preview | T-54 | Share copies the canonical URL or uses `navigator.share`, with a manual-copy fallback. No preview endpoint. |
| Native details, sharing, app links and native guest view counting | T-27M | Native routes unchanged. A native guest POST is rejected by CSRF (401). |
| Public availability of the endpoints | AUTH-02 | Mounted only when `AUTH_ENDPOINTS_ENABLED`. Until then Web shows "details unavailable" with Retry, never "not found". |

**Observation (pre-existing, outside T-27).** For guests, the auth provider clears the query cache when `/auth/me` returns 401. On a cold load this refetches the detail query once (two GETs). The view ref guard keeps it to one POST.

## 14. Release requirements (open; none verified by local tests)

| Gate | Status |
| --- | --- |
| AUTH-02 public activation | DEFERRED |
| Hosted database readiness, DB-02/DB-06/DB-07 | PENDING. T-27 adds no migration or grant, but its detail read requires the existing T-24 `0008_public_property_locations` view with its `SELECT` grant, and `0009` (corrected 2026-12-16, §19) |
| T-15 hosted catalog blocker | OPEN |
| OPS-05 hosted LCP with real photos | PENDING; not measured for this page |
| OPS-06 per-release deployment verification | Re-verify per release |
| Live OSM Bright Smooth rendering and attribution | PENDING (T-26/T-26M) |
| Hosted MapLibre worker MIME type | PENDING (T-26) |
| Native device and spoken accessibility | PENDING (T-25M/T-26M) |
| T-21M device verification | PENDING |
| Upstash Redis TTL and outage behaviour for `pv:v2:seen:*` (TTL ≤ remaining session, at most 24 h + 60 s) and `pv:v2:first:*` (60 s) | PENDING; staging |
| Visitor-session boundary across multiple hosted API instances (clock skew within the 60 s allowance) | PENDING; staging (local tests use one clock) |
| CI for the two new T-27 gates (4 + 3 identities) and every earlier mandatory gate | FAILED on `b2477357` (T-18 at `0007`; later gates not run); PENDING on the follow-up revision (§19) |

The Operational Readiness Checklist has a new "T-27 Property details page (Web)" section recording these items.

## 15. Changed paths

**Backend (modified):**

- `apps/api/app/api/v1/public_properties.py`
- `apps/api/app/core/rate_limit.py`
- `apps/api/app/db/repositories/property_repo.py`
- `apps/api/app/schemas/property.py`
- `apps/api/app/services/property_service.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/api/scripts/check_t08_redis_junit.py`

**Backend (new):**

- `apps/api/app/services/property_view_service.py`
- `apps/api/tests/unit/test_t27_property_details.py`
- `apps/api/tests/integration/test_t27_property_details_postgres.py`
- `apps/api/tests/integration/test_t27_property_views_redis.py`

**CI:** `.github/workflows/ci.yml`

**Web (modified):**

- `apps/web/src/app/router.tsx`
- `apps/web/src/components/home/FeaturedStaySection.tsx`
- `apps/web/src/components/map/PropertyMapCanvas.tsx`
- `apps/web/src/components/map/SearchMapPanel.tsx`
- `apps/web/src/components/property/AuthGateModal.tsx`
- `apps/web/src/components/property/PublicPropertyCard.tsx`
- `apps/web/src/components/property/PublicPropertyCard.test.tsx`
- `apps/web/src/components/property/wizard/Step4Amenities.tsx`
- `apps/web/src/components/property/wizard/Step5HouseRules.tsx`
- `apps/web/src/components/ui/modal.tsx`
- `apps/web/src/lib/auth-api.ts`
- `apps/web/src/pages/public/SearchResultsPage.tsx`
- `apps/web/src/pages/owner/OwnerPropertiesPage.tsx` (C5)
- `apps/web/src/pages/admin/AdminPropertiesPage.tsx` (C5)
- `apps/web/src/pages/admin/AdminPropertiesPage.test.tsx` (C5)
- `apps/web/src/styles/globals.css`

**Web (new):**

- `apps/web/src/pages/public/PropertyDetailPage.tsx`
- `apps/web/src/pages/public/PropertyDetailPage.test.tsx`
- `apps/web/src/pages/public/PropertyDetailPage.access.test.tsx` (C4/C6)
- `apps/web/src/pages/owner/OwnerPropertiesPage.test.tsx` (C5)
- `apps/web/src/components/property/detail/PropertyGallery.tsx`
- `apps/web/src/components/property/detail/PropertyGallery.test.tsx`
- `apps/web/src/components/property/detail/PropertyDetailSections.tsx`
- `apps/web/src/components/property/detail/PropertyLocationMap.tsx`
- `apps/web/src/lib/property-detail-api.ts`
- `apps/web/src/lib/property-detail-format.ts`
- `apps/web/src/lib/property-detail.test.ts`
- `apps/web/src/lib/property-policy-labels.ts`
- `apps/web/src/lib/amenity-icons.ts`

**Web (deleted):**

- `apps/web/src/pages/public/PropertyDetailPlaceholderPage.tsx`
- `apps/web/src/pages/public/PropertyDetailPlaceholderPage.test.tsx`

**Docs:**

- `docs/Feature Ticket List.md` (T-27 status; T-26M merge status corrected)
- `docs/Frontend Specification Document.md`
- `docs/Technical Architecture Document.md`
- `docs/Security and Access Document.md` (new §3.4)
- `docs/Operational Readiness Checklist.md`
- `docs/T-26M Verification Report.md` (merge status)
- `docs/T-27 Verification Report.md` (this file)

The Product Requirements Document was reviewed and needs no amendment: platform scope and boundaries are unchanged.

**Excluded from the manifest:** the untracked `Icon\r` file, everything under `.agents/`, and all temporary files.

**Final fingerprints.** The final pass changed 14 paths plus this report, all already in the candidate (still **50 paths, 2 deletions**; no new path). SHA-256 relative to the final checkpoint (`checkpoint-pre-final-corrections`, payload `c0b3f5c6…0aca5`):

| Path | Final change | SHA-256 |
| --- | --- | --- |
| `apps/api/app/api/v1/public_properties.py` | C1 (no count, no cookie without an identity) | `8bce563b5dc6391be285058c4e3e7e6e81211a391a913dd2919b4703dab69e58` |
| `apps/api/app/services/property_view_service.py` | C1, C3 | `3cb68c601fd4ec31d0ac818603707f171f76061d9467008a6ca08c59379ee19d` |
| `apps/api/tests/integration/test_t27_property_details_postgres.py` | C1c, C3, recovery | `ab462c9aa6d358adb60fe64b2bb2701adfe3541213646a70ae0ea1b169a9ca77` |
| `apps/api/tests/integration/test_t27_property_views_redis.py` | C1, C3 | `6b1ae53716c23a70e5bda105b2a4ee3a191af6bbe4873dc763b341ecf2de0aed` |
| `apps/api/tests/unit/test_t27_property_details.py` | C1, C3 | `a1f0d585ddfba22911a6de6f73e31585fa7c1ce312639527b8eb9c5424b6dea2` |
| `apps/web/src/lib/property-detail-api.ts` | C4 | `a50fd6b587ec26709fce6a75ec867470437e21829dcaf9ecfa64b703cc92182a` |
| `apps/web/src/lib/property-detail-format.ts` | C6 | `97b8dd8ee30aabdfff8d6519019026ac8aec77e2f4b8573af6413af39924572d` |
| `apps/web/src/lib/property-detail.test.ts` | C6 | `38b9ab96c88548dbbe2bf8889a663ee30833f128aa76bd3255e65642db580595` |
| `apps/web/src/pages/public/PropertyDetailPage.access.test.tsx` | C4, C6 | `02238535576b4c3b86d33f1e0476ed2cd06f7cbd99b8b72c72e3cb2491fe44c9` |
| `apps/web/src/pages/public/PropertyDetailPage.tsx` | C4 (denied state precedence) | `98e7d51340dbeaf3c4c0f15d5fa9ff5a45fadaa0ebb1f7d6c4c5dc2f0bcd1e62` |
| `docs/Frontend Specification Document.md` | cookie format and C1 wording | `29e41103edb91529a4905e39b143353dd11f5f992e591271960e3e46ac13b15b` |
| `docs/Operational Readiness Checklist.md` | `CSRF_SECRET` dependency | `8bfa271e3b1b5ce5996ee900797b34a2ae2d1d330087c124ecaa2929d77dbde4` |
| `docs/Security and Access Document.md` | cookie integrity and C1 | `9911d58e0bc56703ce749dda0b6615871ecfae606765bab49ae727717c304e55` |
| `docs/Technical Architecture Document.md` | cookie integrity and C1 | `f70f9d6ce06de74beb99df6afaeeb1e93cf1170f8c3deb3d318e4b1859fe49c4` |

**Final payload fingerprint** (same method; all 49 changed paths except this report): `6a0940dc3f04f41af84ef64459fdeb8373379b8b6c5ce1ef8a374cbf6e731f72`; superseded by the ASCII correction below.

**ASCII validation correction fingerprints (current).** Two paths changed, plus this report (still 50 paths, 2 deletions):

| Path | Change | SHA-256 |
| --- | --- | --- |
| `apps/api/app/services/property_view_service.py` | timestamp class `\d{10}` → `[0-9]{10}` | `7e8a2c95861f764f575659baf70707f7f221a72a5bf02ba64929ba76db673b5b` |
| `apps/api/tests/unit/test_t27_property_details.py` | route regression test | `ba13bde69409c0f41646037d30b2408dd50f87a72b522f79beb77ad8e4d3a93b` |

**Current payload fingerprint:** `fdcc99a2c2fff13c1e80b74eb2553e6fc483dda77a263939d29a67e4be9a061e`. This report's own hash and the full fingerprint are in `.agents/t27-evidence/manifest-ascii.txt`.

**Fresh fingerprints (resume; superseded by the final table above for the paths it lists).** SHA-256 of every changed path is listed in `.agents/t27-evidence/manifest-resume.txt` (same method as the checkpoint manifest: working tree against `d6db061`). Paths changed by the C1–C6 corrections relative to the pre-correction checkpoint:

| Path | Relative to checkpoint | SHA-256 |
| --- | --- | --- |
| `apps/api/app/api/v1/public_properties.py` | changed since checkpoint | `aed932b9bdbd3c56eaf266637907ae6b116298ad35de699746aaf7203d992023` |
| `apps/api/app/services/property_view_service.py` | changed since checkpoint | `a078672dd1b43f9a96fb0cef2071975727d05d9899a1290bf85aa10ff6dce7e5` |
| `apps/api/scripts/check_t06_pg_junit.py` | changed since checkpoint | `f51ebc861a4498aa9b53f8b238b7c6752836a8120b8c0df2860001441d8509dc` |
| `apps/api/scripts/check_t08_redis_junit.py` | changed since checkpoint | `9590549cf6e1388cc0a7a0c4ba21cb81eab789e1f31011b63ae9ac07fbc5731e` |
| `apps/api/tests/integration/test_t27_property_details_postgres.py` | changed since checkpoint | `97acb701283e6a5503fc021b917a05fc159b9f9364b67cfd55094bd86ef3f4a1` |
| `apps/api/tests/integration/test_t27_property_views_redis.py` | changed since checkpoint | `06ac64d35a5592e11cd30abd1e1a7b8497c30b8c54b0f3ec77788a836cf0c6a3` |
| `apps/api/tests/unit/test_t27_property_details.py` | changed since checkpoint | `b7af462fb800f9e33c08c4d9c589bbba3f3a5d420ad03454acb1e0fa07ed9458` |
| `apps/web/src/components/property/PublicPropertyCard.test.tsx` | changed since checkpoint | `7915b723820e599bb4df684e5f120b1dfa3965b1ffda3286ba495e2de4601cc5` |
| `apps/web/src/components/property/detail/PropertyDetailSections.tsx` | changed since checkpoint | `3c718fb70d6607468f10d4a2e56d73a28b20623d17f46bd41f9fbaf36613259e` |
| `apps/web/src/lib/property-detail-api.ts` | changed since checkpoint | `e398935d005390677ec20b0f0e2b76b3b25521bc0f85ee601b36e3f342b7eb83` |
| `apps/web/src/lib/property-detail-format.ts` | changed since checkpoint | `5e9290376a40cfce3b5a2a9aedf502672900f74b802d0f680eb829f23364b294` |
| `apps/web/src/lib/property-detail.test.ts` | changed since checkpoint | `28160196ea818d4861593a90e571ce32f989a4564c4e74d6ec0a90e9408374be` |
| `apps/web/src/pages/admin/AdminPropertiesPage.test.tsx` | first changed after checkpoint | `771e80c4428fdce9e4f4575ed64466375ee34feba706f11c2662b7e8f3ee2216` |
| `apps/web/src/pages/admin/AdminPropertiesPage.tsx` | first changed after checkpoint | `3b8c0fe6e4095d78335800bf49a2deaac77dadd85e779baa7493f6d0cf11ce4d` |
| `apps/web/src/pages/owner/OwnerPropertiesPage.test.tsx` | first changed after checkpoint | `63d86155886c5be1b5f6d8dcd9c91f8ada61c3d4fe88d940eb0544410156bff3` |
| `apps/web/src/pages/owner/OwnerPropertiesPage.tsx` | first changed after checkpoint | `d21f0aaf4393bb977d05df7a9a56c61579ae23fd618ab63a789496b256afe987` |
| `apps/web/src/pages/public/PropertyDetailPage.access.test.tsx` | first changed after checkpoint | `05233aa5ff66412decc4ff41a14fcc85330e178fccf12a8e81181a434f6353bc` |
| `apps/web/src/pages/public/PropertyDetailPage.tsx` | changed since checkpoint | `f278245a4971580fa82e6e2b11f63790946da81cd095f3f7a69bd5dce2d3f854` |
| `docs/Feature Ticket List.md` | changed since checkpoint | `9ea74391bf20e7f2dfa8fdbb9f53a2f30d66c2b862c16b346e6c781b5cba429f` |
| `docs/Frontend Specification Document.md` | changed since checkpoint | `a5bf44bb1de4e44b2909583ea63478036b9a8e3a4b13e1d8f2342bcbff39b6b1` |
| `docs/Operational Readiness Checklist.md` | changed since checkpoint | `29b3cc29f255f7558e49aa6aa03e19f9d5a6b1625b79c7f5473b2d000d50f730` |
| `docs/Security and Access Document.md` | changed since checkpoint | `aca0bc3cd064063d6eb1c674197758abbd970882f325a27f1bea05192aca758d` |
| `docs/Technical Architecture Document.md` | changed since checkpoint | `c569f950c40c4564f53122af6adaa4e68d071ebca171db7c187698a67b930a0f` |

**Resume payload fingerprint** (SHA-256 over the status, hash and path lines of all 49 changed paths except this report): `c0b3f5c62871a5b68ad94dc41b628ead098241da8dd8512b236f5ede9c80aca5`; resume report and full fingerprints are in `.agents/t27-evidence/manifest-resume.txt`. All three were re-verified before the final pass began.

## 16. Hygiene

- **Git:** the only Git mutation was `git switch -c feat/t27-property-details`. The index is empty. No staging, commit, push or merge was made on resume. Historical branches and both worktree registrations are untouched. Observed on resume: the directory `/Users/manish/Desktop/dormiostay-frontend` is absent from disk, so Git marks that registration (branch `feature/frontend-v6-welcome`, `2d1dbaf`) as prunable. No T-27 step created, moved, deleted or pruned it; it was left as found for the owner.
- **Diff:** `git diff --check` is clean.
- **Credentials:** the pattern scan of every changed and new path found none (`.agents/t27-evidence/manifest.txt`). Environment files were read by variable name only; database URLs were derived in memory and never printed.
- **Services:** the local Vite server and fixture API started for the checks, and the Redis loopback forwarder, were stopped. A Vite server on port 5173 that predates this work was left running and was not used.
- **Resume:** Docker Desktop was started under owner authorization; containers, volumes, databases and configuration were preserved (no reset, prune or deletion). The resume's Vite server (5181), fixture API (8000), headless Chrome (9338) and Redis forwarder (6379) were stopped by their own process ids. The scratch copies used for the fail-before runs live only in the session scratchpad. `Icon\r`, branches and worktrees are untouched.

- **Final pass:** no staging, commit, push, merge or other Git mutation. `git diff --check` is clean. Changed-path set unchanged (50 paths, 2 deletions). The credential-pattern scan of the changed files found only the existing synthetic test values (`pw@localhost` placeholders and per-suite CSRF test secrets): 0 real credentials. Docker Desktop was started normally to reach the existing containers. The Redis forwarder (6379), Vite (5181) and fixture API (8000) started for this pass were stopped by their own process ids, and headless Chrome was stopped by its harness. `Icon\r`, historical branches, both worktree registrations (the frontend registration was not pruned) and Docker resources are untouched. T-27M was not started.

## 17. Acceptance findings C1–C6 and corrections

The correction work resumed from `.agents/t27-evidence/checkpoint-pre-acceptance-fixes/` and reused the completed C1–C6 changes. The resume session only completed the outstanding verification and closed two evidence and alignment gaps it found (marked **resume**).

| # | Finding | Correction | Fail-before (actual) | Pass-after (actual, resume) |
| --- | --- | --- | --- | --- |
| C1 | Concurrent first-contact requests each issued a different cookie value, and only one was claimed. Whichever response arrived last could leave the browser with an unclaimed identity, so its next view counted again. | First-contact adoption: one shared value per browser for 60 s (`pv:v2:first:*`, hashed IP and User-Agent); every response sets the same cookie. | `test_t27_04` on the pre-fix backend (checkpoint service and route, current tests): `AssertionError: a concurrent first-contact response left an unclaimed visitor identity`, `assert 2 == (0 + 1)`. | `test_t27_04` passed (both response orders, five-tab case); `test_t27_redis_03` passed (20 concurrent adoptions, one value, TTL 55–60 s; corrupt entry never handed out). |
| C2 | Any database exception released the claim, including a failure after a durable COMMIT whose acknowledgement was lost, so a retry double counted. The release was also an unconditional delete that could remove another request's claim. | Release only when the increment certainly did not persist; keep the claim when the commit outcome is unknown (`write_outcome_unknown`); compare-and-delete on the request's own random claim value. | C2-only variant of `test_t27_04` on the pre-fix backend: the injected lost acknowledgement was reached (`fired == 1`), then the retry ran a second UPDATE: `assert [UUID(…), UUID(…)] == [UUID(…)]`. | `test_t27_04` passed: one UPDATE, retries (sequential and concurrent) not counted, confirmed failures release, failed release keeps a bounded claim; `test_t27_redis_01/03` passed (stale claim value removes nothing). |
| C2 evidence (**resume**) | The lost-acknowledgement case patched `AsyncSessionTransaction.commit`, which SQLAlchemy 2.0.44 never calls for `async with session.begin()` (it commits through the sync `SessionTransaction.__exit__`). The case never injected a failure, so it **passed on the pre-fix code**: the first resume fail-before run returned `1 failed (C1), 1 passed (C2-only variant)`. That console result is quoted here; its log file was superseded by the corrected run. | The injection was moved to `sqlalchemy.orm.session.SessionTransaction.commit` (durable COMMIT, then `ConnectionResetError`), and the test now asserts that the injection fired exactly once. | As above: the corrected case fails on pre-fix code. | Passes on the corrected code. |
| C3 | Deduplication was a rolling 24-hour window per cookie, not the "once per visitor session" acceptance criterion, and the session itself was undefined. | Owner-approved definition (top of report). The visitor value carries `issued_at`, is valid for 24 h, and the record TTL is the remaining session lifetime. | Not executed: the pre-fix API has no session-bound helpers (`visitor_session_remaining`, `claim_view`), so the new tests cannot run against it. The pre-fix design used a rolling `PROPERTY_VIEW_DEDUP_SECONDS` TTL with no session bound. | Unit and gate boundary tests passed (no recount at +86,399 s; new session at +86,400 s counts once). |
| C3 alignment (**resume**) | `visitor_session_remaining` clamped the TTL to 86,400 s. For a value issued up to 60 s ahead (accepted skew), the identity stayed valid up to 60 s **after** its record expired, allowing a second count. The concurrent-boundary case was also untested. | Clamp removed (`return remaining if remaining > 0 else None`); unit alignment check for every claim instant across the skew window and the boundary; real-Redis TTL check for a value issued 30 s ahead; the concurrent-boundary case in `test_t27_03` (§9.2). | Clamp restored in an isolated copy: `assert 86400 == (86400 + 30)` (unit) and `assert 86420 <= 86400` (real Redis TTL). | Unit 21/21; `test_t27_redis_01` and `test_t27_03` passed. |
| C4 | A listing withdrawn after loading, or a preview whose authorization was revoked, stayed on screen from cached or placeholder data, with Share, canonical and JSON-LD. Previews could be reused after a role or Admin MFA change. | A definitive `PROPERTY_NOT_FOUND` overrides loaded data (`visibleData`), removes every cached copy of the slug, and blocks placeholder reuse; the query key includes the viewer's session status, id, role and Admin MFA state. | `web-fail-before.txt` (prior session, pre-correction Web held in `hold-web/`): 4 C4 cases failed (withdrawn, revoked, role change, MFA loss). | `PropertyDetailPage.access.test.tsx` 11/11; browser C4a/C4b (§11.1). |
| C5 | Owners and Admins had no entry point to the private preview. | A Preview link (`propertyPreviewPath` → `/property/<slug>?preview=true`) on the Owner properties list and the Admin moderation queue; management actions unchanged. Public cards, map previews and featured stays keep `propertyDetailPath`, which cannot carry `preview`. | **Resume:** new C5 tests against `main`'s two pages in an isolated copy: 3 failed (Owner ×2, Admin preview); the existing Admin moderation test passed on `main` too. | Owner 2/2, Admin 2/2, PublicPropertyCard 12/12, property-detail 10/10; browser C5a/C5b; backend ownership and Admin MFA still enforced by `test_t27_02` (anonymous, tenant, other Owner, Admin without MFA and unapproved Owner all receive 404 for `?preview=true`). |
| C6 | "Updated …" mixed two timestamps: a listing edit time was shown as if it were availability freshness. | `describeFreshness`: "Availability updated …", else "Listing updated …", else "Last update not available". | `web-fail-before.txt`: both C6 cases failed. | `PropertyDetailPage.access.test.tsx` and `property-detail.test.ts` passed. |

**Remaining limitations.**

- Local gates use one API process and one clock. Multi-instance skew is bounded by design (60 s allowance, unclamped TTL) but not exercised on hosted infrastructure (§14).
- When a COMMIT acknowledgement is lost, or a Redis release fails, the view is intentionally **missed** (never double counted).
- Clients that refuse cookies are bounded only by the 60-second first-contact key and the per-IP limit.
- The fail-before for C1/C2/C3 replaced only the backend service and route (or only the clamp) in an isolated scratch copy under the session scratchpad; the working tree was not modified for it.
- The full backend and Web suites, the production build and the Mobile suites were not rerun on resume (only the affected suites and static checks).

### 17.1 Final targeted corrections (C1, C3, C4, C6)

Independent review **closed C2 and C5**. Their handling (ambiguous-commit claim retention; Owner/Admin preview navigation) was not modified in this pass. The four remaining findings were corrected at the level of their invariants, and each was reproduced on the checkpoint code before correction.

| # | Remaining defect | Invariant enforced | Correction | Fail-before (actual, checkpoint code) | Pass-after (actual, final code) |
| --- | --- | --- | --- | --- | --- |
| C1 | When the first Redis adoption failed but later Redis operations succeeded, the request proceeded with an unshared fallback value and set it as a cookie, so concurrent first contacts counted twice, and the fallback cookie could overwrite the adopted one. | No anonymous view is counted unless a valid visitor identity with its deduplication guarantees was established; prefer an undercount. | `resolve_visitor_token` returns `VisitorResolution(token, set_cookie)`. A failed, nil, corrupt or forged adoption returns `(None, False)`: the route counts nothing and sets no cookie. The adoption script no longer returns an unstored candidate. Healthy sharing, the 60 s bounded adoption key, and established-cookie behaviour are unchanged. | Scratch reproduction (first adoption fails, two concurrent first contacts through the real route, PostgreSQL + Redis): `C1 REPRO increments=2 distinct_cookies=2` → **FAILED**. | Same reproduction, with the injected failure asserted: `increments=1 cookies_set=1 distinct_set=1 injected=True` → passed. Gate C1c (§9.2): both arrival orders, immediate follow-up, five tabs over two listings, total failure, recovery; `test_t27_redis_03`: 6 concurrent resolutions with the first failing give 1 failed and 5 sharing one stored value; outage gives no identity; recovery adopts. |
| C3 | A client could keep the random identity, change the issue timestamp, and have both values accepted as separate deduplication claims. | A client cannot modify a server-issued identity or its lifetime to create another valid session claim. | `v3.<issued_at>.<identity>.<tag>` with HMAC-SHA-256 under a key derived from `CSRF_SECRET` with a T-27 label (the T-16 pattern; §5). The tag is verified in constant time before either value is used. The 24 h bound, unclamped TTL alignment, 60 s skew and the cookie attributes are unchanged. Invalid values go through the C1 adoption path, so recovery cannot create a conflicting cookie. | Scratch reproduction: `C3 tampered accepted: True`, `C3 REPRO increments=2` → **FAILED**. | Reproduction: tampered value rejected, `increments=1` → passed. Unit integrity matrix; `test_t27_redis_01`: altered values never claimed; `test_t27_03` §7b: altered cookies get the genuine identity back and count nothing. Expiry, boundary concurrency and identity/record TTL alignment (unit across the skew window; `test_t27_03` §6/6b) pass. |
| C4 | Success → definitive `PROPERTY_NOT_FOUND` → transient network failure showed the listing again (React Query keeps the earlier success in `state.data`; `denied` looked only at the latest error). | Once a denial is observed for a listing, previously fetched data never restores access; only a fresh success requested after the denial, under the current authorization context, does. | Per-`QueryClient` request sequence: each details request records its start sequence on its response object, and each observed denial records a newer one for the listing (a reactive store read with `useSyncExternalStore`). Data, placeholders and late responses that predate the latest denial are hidden or converted to the denial. `structuralSharing: false` keeps response identity. Unobserved cached copies are still removed; observed ones are hidden. The page gives `denied` precedence over transient errors. Query keys (role, account and MFA isolation) are unchanged. No provider or cache redesign. | `web-c4-c6-fail-before.txt`: the new C4 cases failed in both modes (network failure, server error, pending retry, placeholder, restore path, late pre-denial response). Browser (§11.2): visible → hidden → **visible**, with every content and metadata leak listed. | `PropertyDetailPage.access.test.tsx` 25/25 (scenarios 1–8 for public and preview, checking rendered content and head metadata); browser 19/19: visible → hidden → **hidden**, restored only by a fresh success. |
| C6 | `Date.parse` normalized impossible dates (`2026-02-30T12:00:00Z` → 2 March), so they could read "Availability updated just now". | An invalid calendar timestamp is never presented as confirmed recent availability. | `strictApiTimestamp` in `property-detail-format.ts`: the API's ISO-8601 form (seconds, optional 1–9 fractional digits, `Z` or `±HH:MM`; both columns are `timestamptz`, serialized with `Z`), with month, days-in-month (Gregorian leap rule), hour, minute, second and offset checks before `Date.parse`. No date library was added. The shared `apps/discovery-search.ts` formatter and the label wording and appearance are unchanged. | `property-detail.test.ts`: `2026-02-30T12:00:00Z: expected { kind: 'availability' } to deeply equal { kind: 'unknown' }`; both rendered-label cases failed. | Formatter test (valid ordinary and leap days; 29 Feb in 2026 and 1900; 30 Feb; 31 Apr and 31 Jun; month 0/13; day 0/32; 24:00, :60 minutes and seconds; offsets +24:00 and +05:60; missing offset; date-only; malformed; fractional seconds and ±05:30 offsets; fallback to a valid listing edit time; missing-information state) and the rendered labels pass. |

**Remaining limitations (final).** Anonymous users can still discard cookies or start new sessions. Undercounts are intentional when an identity cannot be established, a COMMIT acknowledgement is lost, or a release fails. Hosted Upstash TTL and outage behaviour and multi-instance clock skew remain open release gates (§14). The full backend, Web and Mobile suites, the production build and the original visual harness were not rerun in the final pass; only the directly affected suites, the two mandatory gates and the static checks were.

### 17.2 ASCII timestamp validation correction

**Defect.** The visitor-token pattern used `\d{10}` for the issue time. In Python `str` patterns, `\d` matches any Unicode decimal digit (670 non-ASCII code points). A corrupt Redis adoption value with non-ASCII digits therefore matched the pattern, and `_visitor_tag` raised `UnicodeEncodeError` while ASCII-encoding the HMAC message. The views route then returned HTTP 500 instead of the required empty 204.

**Correction.** The timestamp class is now `[0-9]{10}`. Nothing else changed: no change to cookie signing, Redis adoption or session management.

**Other fields entering the ASCII serializer.** Only `_visitor_tag` ASCII-encodes token data, and its two inputs come from the pattern's identity and timestamp groups (the tag group is compared, not encoded). The `v3` prefix is literal. The identity and tag classes are explicit ASCII ranges (`[A-Za-z0-9_-]`), and the pattern has no case-insensitive flag. An exhaustive scan of every Unicode code point found 0 non-ASCII matches for `[0-9]` and for `[A-Za-z0-9_-]`. `fullmatch` rejects a trailing newline. Newly issued values are formatted from an integer (`:010d`) and `secrets.token_urlsafe`, both ASCII. Presented cookies pass through the same validator (`.agents/t27-evidence/final-corrections/ascii-field-audit.txt`).

**Regression test** (`test_t27_non_ascii_adoption_values_are_rejected_through_the_route`, through the real FastAPI route with the app's own error handling):
- Invalid adoption values each return 204, an empty body, no `Set-Cookie` and zero counter calls, and the validator itself never raises. The values: Arabic-Indic digits, full-width digits, mixed ASCII and non-ASCII digits, a malformed value, a missing tag, the unauthenticated `v2` form and an altered tag.
- A valid signed adopted value is issued as the cookie and counted once.

| | Fail-before (checkpoint code, actual) | Pass-after (actual) |
| --- | --- | --- |
| Unit regression test | failed: `UnicodeEncodeError: 'ascii' codec can't encode characters` (`ascii-fail-before.txt`) | unit module 24/24 passed (`ascii-pass-after.txt`) |
| Route (non-ASCII; mixed) | `status=500` for both, no cookie, 0 counter calls (`ascii-fail-before-route.txt`) | `status=204`, `body=b''`, no `Set-Cookie`, 0 counter calls for both (`ascii-pass-after-route.txt`) |

**Static checks:** `ruff check .`, `ruff format --check .` (149 files) and `mypy` (149 source files) pass, and `git diff --check` is clean. As instructed, the existing PostgreSQL, Redis, Web and browser evidence was reused. There were no database writes, no Docker restart and no full-suite rerun. The checkpoint copy is in `.agents/t27-evidence/checkpoint-pre-ascii-correction/`. All outstanding release gates (§14), including hosted Upstash behaviour and multi-instance clock skew, remain open.

## 18. Owner visual approval and controlled publication

- **Owner visual approval (2026-12-16).** The owner approved the current T-27 visual design based on fixture-backed local browser verification. This records visual approval of the reviewed fixture state and does not establish hosted production rendering, live map configuration, production photos, or performance.
- **Independent technical acceptance.** Final independent acceptance closed C1–C6 and the ASCII timestamp validation defect. The 24/24 backend unit result, 4/4 PostgreSQL gate, 3/3 Redis gate, 45/45 affected Web tests, 19/19 browser checks, and clean static checks are previously recorded local results. CI on the published commit and PR revision remains the authority for publication checks.
- **Design scope.** Optional premium UI/UX refinements are deferred until the entire website and mobile application are complete. T-27M had not started at this point (see §20).
- **Publication.** Commit `b24773574fc7942662d0a8863701f45b79425c59` on `feat/t27-property-details`, from `main` `d6db0614b8690bd22c6660c27e6f78ae852550ad`; PR https://github.com/manishkr6/dormiostay/pull/48. Push CI https://github.com/manishkr6/dormiostay/actions/runs/49770286855 and PR CI https://github.com/manishkr6/dormiostay/actions/runs/49770373635 both **failed** (§19). T-27 is not merged.
- **Release gates.** All requirements in §14 remain open, including AUTH-02 activation; DB-06/DB-07 hosted readiness; the T-15 catalog blocker; hosted Upstash TTL and outage behaviour; multi-instance clock skew; OPS-05 production performance; OPS-06 map configuration and key restrictions; live OSM Bright Smooth rendering and attribution; hosted MapLibre worker MIME verification; native physical-device and spoken accessibility; T-21M Owner pin-placement verification; and T-27M native visitor-count integration.

## 19. CI integration failure after publication and correction

### 19.1 Actual CI results on published commit `b2477357`

| Run | Result |
| --- | --- |
| Push CI `49770286855` | **failure**. `web` and `mobile` passed. In `api`, lint and format, types, the baseline suite and the T-06 to T-17 gates passed; "Verify mandatory T-18 property operations against PostgreSQL" failed |
| PR CI `49770373635` | **failure**: same jobs and the same failing step |

The steps after T-18 did not run in either CI run. These are the T-20 and T-22 gates, the 0008 and 0009 upgrades, the 0009 re-verification, T-24, both T-27 gates, and the T-08 and T-19 Redis gates. The failed-step logs are saved in `.agents/t27-evidence/ci-fix/push-ci-failed.log` and `pr-ci-failed.log`.

### 19.2 Exact failure and root cause

- **Failing test:** `tests/integration/test_t18_properties_postgres.py::test_t18_property_lifecycle_rls_privacy_and_suspension[asyncio]`, section 9 ("public projection privacy"), line 687.
- **Call path:**
  1. `property_service.get_public_property_by_slug` (`app/services/property_service.py:678`).
  2. `property_repo.get_public_visible_property_by_slug` (`app/db/repositories/property_repo.py:361`).
  3. `SELECT public_property_locations.location_id, … public_property_locations.show_exact_location, … locations.name … FROM public_property_locations LEFT OUTER JOIN locations … WHERE public_property_locations.property_id = $1::UUID`.
  4. `asyncpg.exceptions.UndefinedTableError: relation "public_property_locations" does not exist`.
- **Migration state at the failure:** CI step 15 runs `alembic upgrade 0007_property_moderation` and applies the T-18 grants. The T-18 gate (step 16 in the published file) then ran at **`0007`**. The view is created by `0008_public_property_locations` (T-24), and before this correction CI applied `0008` and its `SELECT` grant only after the T-22 gate.
- **What T-27 changed:** on `main`, the public detail read used the `0006` function `dormiostay_public_location(uuid)`, which exists and is granted at `0007`. T-27 moved the public and preview detail reads to the `0008` security-barrier view. The reason is that the view returns `show_exact_location`, which the T-27 contract needs (`is_exact_location`, the exact or approximate location display), and the function does not. The function also stays usable by T-18's own privacy assertions.
- **Local database versus CI:** the local T-27 disposable database was at head `0009` with the view's `SELECT` grant. The T-18 test was therefore never run against `0007` with the T-27 application code.
- **Classification:** an outdated CI migration ordering for the current application, the same class as the authorized T-22 correction (T-22 report, "Authorized CI migration-ordering correction appendix"). There, the T-18 step ran on a schema older than the application required, and the fix moved the upgrade earlier.
  - It is not a production backward-compatibility regression: no supported deployment runs the application below the head schema, and hosted `0008` was already a pending prerequisite of T-24 search.
  - It is not missing test-schema setup: the test creates its own fixtures.
  - Fail-before also confirmed that `main`'s code passes the same T-18 test at `0007` (§19.4).

### 19.3 Minimal correction

- **`.github/workflows/ci.yml` only (pure move):** the existing step "Upgrade to T-24 public search location projection and apply runtime grant" now runs directly after the `0007` step and before the T-18 gate. Its content is unchanged: `alembic upgrade 0008_public_property_locations`, a CI-owner identity assertion, and `GRANT SELECT ON TABLE public.public_property_locations TO dormiostay_app`.
  - The diff is 18 lines removed and the same 18 lines inserted; the sorted line multiset of the file is unchanged.
  - The workflow parses (js-yaml) with 28 `api` steps.
  - Every mandatory gate, checker invocation and identity is unchanged.
- **Gate order is now:** 0007 + T-18 grants → 0008 + view grant → T-18, T-20 grants, T-20, T-22 (at 0008) → 0009 + `EXECUTE` grant → re-verify T-17, T-18, T-20 and T-22 (at 0009) → T-24 → T-27 → Redis gates.
- **Boundaries preserved:** `0008` only adds the view. The meaningful earlier boundary, the pre-`0009` Owner-eligibility schema versus the set-based `0009` schema, is still exercised by both T-18 to T-22 passes. The T-22 ordering fix (`0007` before T-18) is intact. A run at exactly `0007` with the current application is no longer possible, because the application itself needs `0008`.
- **Not changed:** no application, migration, test, grant, RLS or dependency change. No test was skipped, weakened or made to ignore undefined relations. No accepted production executable file changed.
- **`docs/Operational Readiness Checklist.md`:** records that the T-27 detail read needs hosted `0008` and its `SELECT` grant (plus `0009`, already required). It also records the CI result. §14 is corrected, because it previously said "T-27 needs no migration or grant".

### 19.4 Fail-before and pass-after (actual, local disposable database)

The database was a fresh `dormiostay_t03_test_t27ci` created for this check on the loopback test cluster (127.0.0.1:5433, PostgreSQL 16.15).
- **Targets:** the migration owner was `dormiostay_local_admin`, and the target was asserted on every connection. The restricted runtime role was `dormiostay_app` (not a superuser, cannot bypass RLS).
- **Setup:** the replay script (`ci-fix/ci_stage.py`) reproduced CI's database setup: the `0002`, `0003`, `0004`, `0005` and `0007` upgrades with their exact runtime grants. It left out the T-13 bootstrap role, which T-18 does not use.

| Run | Schema | Code | Result |
| --- | --- | --- | --- |
| Fail-before | `0007` (published CI order) | candidate `b2477357` | **1 failed**: `UndefinedTableError: relation "public_property_locations" does not exist`, at the same test line and call path as CI (`t18-0007-failbefore.txt`) |
| Control | `0007` | `main` `d6db061` (exported with `git archive`, no worktree) | 1 passed (`t18-0007-main-code.txt`); T-27 introduced the view dependency |
| Pass-after: T-18 | `0008` (corrected order) | candidate | **1 passed**; `T18_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1` |
| T-20 | `0008` | candidate | 1 passed; `T20 … total=1, mandatory=1` |
| T-22 | `0008` | candidate | 3 passed; `T22 … total=3, mandatory=3` |
| 0009 re-verification | `0009` | candidate | T-17 1/1, T-18 1/1, T-20 1/1, T-22 3/3, each with its checker passing |

- **Catalog at `0009`** (`catalog-0009.txt`):
  - The view keeps `security_barrier=true`. It exposes only `property_id, location_id, public_address_text, public_latitude, public_longitude, show_exact_location, landmark`, and never the private address or exact coordinates.
  - `dormiostay_app` has only `SELECT` on it.
  - All 22 application tables have RLS enabled and forced.
- **T-18 assertions still meaningful:** they are unchanged and still exercise the public projection privacy checks: no private address, no `owner_id`, approximate coordinates for an approximate listing, and `None` for drafts. Suspension and reactivation are also still exercised.
- **Not rerun:** T-24 and both T-27 gates, which run after `0009` exactly as before. Their setup is unaffected; they last passed locally at `0009` (§9.2) and have never run in CI.
- **Restoration:** the disposable database was dropped. The cluster's database and role lists are identical to before (`cluster-after-drop.txt`). No existing database, Docker resource or Redis key was touched.

### 19.5 Fingerprints and changed paths

Lines are `<status> <sha256>  <path>` for every path changed relative to `main` `d6db061`, sorted by path, joined with `\n` and with no trailing newline. The payload excludes this report.

| Tree | Paths | Payload | Notes |
| --- | --- | --- | --- |
| Accepted pre-publication candidate (porcelain method, final ASCII correction) | 50 (2 deletions) | `fdcc99a2c2fff13c1e80b74eb2553e6fc483dda77a263939d29a67e4be9a061e` | `.agents/t27-evidence/manifest-ascii.txt` |
| Published commit `b2477357`, same method (`A` → `??`) | 50 (2 deletions) | `639cec1291fda52d601f939e5359387e36ef6daf5c1e4f2d717c9a9f6c553a59` | Differs from the accepted candidate only in two status-only publication edits: `docs/Feature Ticket List.md` (the T-27 status line) and this report. All 48 other paths are byte-identical, including every executable and test file |
| Published commit `b2477357` (git status letters) | 50 (2 deletions) | `99961fd047954bee65b8d284e6b00f408fe8c81e2f487399b9617825a9385684` | full `b8a23e5587d243c76cc769b81ab4f5f67d0a07a3c468a02c308cca6851c18819`; report `01d931838e402f809a578df263402e894a8b0278532fc9285f44c8cf2d266c83` |
| Corrected candidate (working tree, git status letters) | 50 (2 deletions) | `96248b74c0847686c92a66956be6dc4df2b0d1785b18971ed930cde3d5d6aa90` | report and full fingerprints in `.agents/t27-evidence/manifest-cifix.txt` |

Paths changed relative to the published commit:

| Path | Change | SHA-256 (published → corrected) |
| --- | --- | --- |
| `.github/workflows/ci.yml` | `0008` step moved before the T-18 gate | `3fbc67c1…` → `522446c159d543f945f31175dce1b888dd003a7766e52d1f587c99c5980b3c4c` |
| `docs/Operational Readiness Checklist.md` | `0008` prerequisite and CI result | `8bfa271e…` → `2e6424969d8158576a4b041ac4f77ad2c60a1145d49931368b9a02abf6086783` |
| `docs/T-27 Verification Report.md` | publication, CI failure and this section | see manifest |

### 19.6 Remaining requirements

- **CI:** commit and push the correction (owner authorization required), then confirm that every mandatory gate passes on the new PR revision. This includes T-18, T-20 and T-22 at `0008`, the `0009` re-verification, T-24, both T-27 gates and all Redis gates. _(Superseded; see §20: CI passed and PR #48 merged.)_
- **Release:** after merge, post-merge CI must pass. Every §14 release requirement remains open, including:
  - hosted `0008` and `0009` with their grants (DB-02/DB-06/DB-07);
  - AUTH-02;
  - Upstash TTL and outage behaviour;
  - multi-instance clock skew;
  - the T-15 catalog blocker;
  - OPS-05 and OPS-06;
  - the hosted map;
  - native and T-27M items.

## 20. Closure (recorded 2026-12-17)

- **Merge.** PR #48 (`feat/t27-property-details`) merged to `main`. The final feature commit is `f804e04a7b7c86c0df25696cf63d3408f846daaa` (the CI-only correction in §19.3, on top of `b24773574fc7942662d0a8863701f45b79425c59`). The merge commit is `f35cae29bacf2abe750f3b98efd74e81807294a3`.
- **CI, all passed on the recorded revisions:**
  - push CI https://github.com/manishkr6/dormiostay/actions/runs/49773564703 (feature `f804e04`);
  - PR CI https://github.com/manishkr6/dormiostay/actions/runs/49773574607 (PR #48 revision);
  - post-merge CI https://github.com/manishkr6/dormiostay/actions/runs/49775268441 (`main` at `f35cae2`; mobile, API and Web jobs).

  The failed runs in §19.1 apply only to `b2477357`.
- **Status.** T-27 implementation is closed, with independent acceptance, merge and post-merge CI. Every release requirement in §14 remains open; none was verified by local tests or CI.
- **T-27M.** The native companion's guest view transport is recorded in `docs/T-27M Verification Report.md`. It is not part of this closure.
