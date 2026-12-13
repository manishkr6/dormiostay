# DormioStay T-24 Verification Report

**Ticket:** T-24 — Property Search API (`GET /api/v1/properties`)  
**Branch:** `feat/t24-property-search`  
**Base `main`:** `073b4881d71d04a199dd84df2c08b9a55c038e46` (PR `#42` merged; post-merge CI `48968002220`)  
**Date:** December 12, 2026  
**Status:** `T-24 INDEPENDENT ACCEPTANCE APPROVED — READY FOR PUBLICATION AUTHORIZATION` (see §9; §1–§8 are the original implementation evidence, superseded where §9 differs)

---

## 1. Recovered Implementation Checkpoint & Database Preparation

- **Recovered working tree on branch `feat/t24-property-search` (`073b4881`):**
  - Found partial uncommitted edits in `apps/api/app/schemas/property.py` and `apps/api/app/db/repositories/property_repo.py`, plus untracked migration `apps/api/alembic/versions/0008_public_property_locations.py` and preserved unrelated `Icon\r`.
  - Located prior setup script `/Users/manish/.gemini/antigravity-cli/brain/1ed2319f-b0a9-474f-9b94-1d9814b4fcdd/scratch/setup_t24_db.py` (outside repository candidate manifest).
- **Inspected disposable PostgreSQL target (`dormiostay_t03_test_t24` on `dormiostay-postgres-1`, `127.0.0.1:5433`):**
  - Confirmed `setup_t24_db.py` had already succeeded: `dormiostay_t03_test_t24` existed (owned by `dormiostay_local_admin`), Alembic revision was `0007_property_moderation`, `pg_trgm` `1.6` was installed, forced RLS was enabled on all 22 application tables, exact CI-baseline grants were applied to `dormiostay_app`, and 0 synthetic fixture rows existed.
  - Preserved `dormiostay`, `dormiostay_t03_test_t18` (`12` original properties intact), and all existing Docker resources untouched.
- **Database preparation corrections & migration justification (`0008_public_property_locations`):**
  - Existing `property_locations` forced RLS (`property_locations_select`) denies `SELECT` to `guest`, `tenant`, and unrelated `owner` callers to protect `private_full_address`, `latitude`, and `longitude`.
  - Existing `dormiostay_public_location(uuid)` omits `show_exact_location` (required for `is_exact_location` and `distance_is_approximate`) and is a per-row `SECURITY DEFINER` function that cannot be inlined by PostgreSQL for set-based `location_id` filtering or `distance` sorting over 1,000+ properties.
  - Retained and applied `0008_public_property_locations` (`CREATE VIEW public.public_property_locations WITH (security_barrier=true) ...` exposing only `(property_id, location_id, public_address_text, public_latitude, public_longitude, show_exact_location, landmark)` where `p.status = 'approved'`, `_PUBLIC_READER`, and `public.dormiostay_is_eligible_owner(p.owner_id)`, with `REVOKE ALL ... FROM PUBLIC`), verified `upgrade -> downgrade -> upgrade` round-trip, and granted **only** `GRANT SELECT ON TABLE public.public_property_locations TO dormiostay_app;` on `dormiostay_t03_test_t24`.
- **SQL & query-plan defects resolved during recovery:**
  1. Cast `match_score` to `double precision` in both terms of the `expanded` recursive CTE in `resolve_location_query_subtree_scores` to satisfy PostgreSQL `real` vs `double precision` type matching.
  2. Set transaction-local `pg_trgm.word_similarity_threshold = '0.35'` inside `resolve_location_query_subtree_scores` so multi-word aliases (e.g. `'Upper Tadong'`, `'5th Mile'`) match small typos via `ix_locations_aliases_trgm` (`<%` defaults to `0.6` in PostgreSQL).
  3. Used `.table_valued("loc_id", "score", name="lscore").render_derived()` for `unnest` score joins and `literal(None, Float)` instead of raw `text("NULL::double precision")` when no institution is selected.
  4. Avoided multi-second stale-statistic nested loops (`46.2s` / `7.9s` before `autoanalyze`) by structuring `search_public_properties` with a `MATERIALIZED` `candidates` CTE, `NOT EXISTS (SELECT 1 FROM unnest(...) WHERE NOT EXISTS (...))` for all-of amenities against `uq_property_amenities_property_id_amenity_id`, `LATERAL` room pricing (`ix_room_configurations_search`) only when room filters or price sorts apply, post-`LIMIT` 12-row enrichment for room stats/cover/amenities/location, and single-query `COUNT(*) OVER()`.

---

## 2. Reuse-First Findings

- **Reused unchanged:** `pg_trgm` (`1.6`), `dormiostay_alias_text(text[])`, `ix_locations_name_trgm`, `ix_locations_aliases_trgm`, `ix_properties_status_published_at`, `ix_properties_owner_id`, `uq_properties_slug`, `ix_room_configurations_search`, `ix_property_locations_location_id`, `ix_property_locations_public_coords`, `uq_property_amenities_property_id_amenity_id`, forced RLS policies, `dormiostay_is_eligible_owner(uuid)`, `dormiostay_public_location(uuid)`, `public_visibility_clause()`, `get_public_visible_property_by_slug()`, `public_properties_router` activation boundary (`auth_endpoints_enabled`), and `haversine_distance_km` (`EARTH_RADIUS_KM = 6371.0088`).
- **Adapted:**
  - `apps/api/app/schemas/property.py`: added T-24 search query/response schemas (`PublicPropertySearchQuery`, `PublicPropertySearchResponse`, `PublicPropertySearchItem`, `PublicPropertySearchLocation`, `PublicPropertySearchCoverImage`, `PublicPropertySearchAmenity`, `FIXED_PUBLIC_SEARCH_PAGE_SIZE = 12`).
  - `apps/api/app/db/repositories/property_repo.py`: added `get_active_institution`, `count_active_amenities_by_ids`, `resolve_active_location_subtree_ids`, `resolve_location_query_subtree_scores`, and `search_public_properties`.
  - `apps/api/app/services/property_service.py`: added `search_public_properties` orchestrating catalog validation, location intersection, distance labeling, and public serialization.
  - `apps/api/app/api/v1/public_properties.py`: added `GET /api/v1/properties` (`""` before `"/{slug}"`).
  - `apps/api/scripts/check_t06_pg_junit.py` & `.github/workflows/ci.yml`: added `--suite t24` mandatory PostgreSQL gate and `0008_public_property_locations` upgrade + `SELECT` grant step.

---

## 3. Final API Contract & Approved Search Policies

- **Endpoint:** `GET /api/v1/properties` (mounted under `if resolved_settings.auth_endpoints_enabled:`; returns `404` and is absent from OpenAPI when `AUTH_ENDPOINTS_ENABLED=false`).
- **Validated Query Parameters (`PublicPropertySearchQuery`):**
  - `location_id: UUID | None` — active location ID; expands all active descendants (`depth < 16`). Invalid/inactive `location_id` -> `422 INVALID_LOCATION`.
  - `location_query: str | None` (`max_length=120`, whitespace-normalized) — case-insensitive substring (`ILIKE`) and `pg_trgm` (`%`, `<%`) matching on active location names and aliases, expanding active descendants (`0.9x` decay per depth). Combined `location_id` + `location_query` intersects the active `location_id` subtree with `location_query` matches.
  - `institution_id: UUID | None` — active institution reference for straight-line Haversine distance (`EARTH_RADIUS_KM = 6371.0088`) using **permitted public coordinates** (`public_latitude`, `public_longitude`), with **no radius cutoff**. Invalid/inactive `institution_id` -> `422 INVALID_INSTITUTION`. Missing institution coordinates -> `422 INSTITUTION_COORDINATES_MISSING` when `sort=distance`, or `200` with `distance_km=None` / `distance_is_approximate=None` / `distance_label=None` for non-distance sorts.
  - `min_rent`, `max_rent: int | None` (`0 <= rent <= 2_147_483_647`, `max_rent >= min_rent`).
  - `sharing_type: single | double | triple | four | None`.
  - `gender_policy: boys | girls | coed | None`.
  - `amenities: list[UUID] | None` (`max_length=20` validated pre-deduplication; all-of semantics across active amenities; inactive/missing amenity -> `422 INVALID_AMENITY`).
  - `available_only: bool = False`, `verified_only: bool = False`.
  - `sort: relevance | price_asc | price_desc | recent | distance` (`distance` requires `institution_id`).
  - `page: int` (`1..500`, default `1`), `page_size: int` (fixed `12`).
- **Same-Room Pricing Policy:**
  - `starting_monthly_rent` (integer rupees) is `MIN(monthly_rent)` across active rooms on the property that simultaneously satisfy `min_rent`, `max_rent`, `sharing_type`, and `available_only` (or all active rooms when no room filters are active).
  - `price_asc` and `price_desc` sort by this exact matching-room `starting_monthly_rent`.
  - Response distinguishes `matching_available_beds` vs `total_available_beds`.
- **Public Response Privacy (`PublicPropertySearchItem`):**
  - Includes `id`, `name`, `slug`, `category_id`, `category_name`, `gender_policy`, `verification_status`, `published_at`, `updated_at`, `last_availability_update_at`, `starting_monthly_rent`, `matching_available_beds`, `total_available_beds`, `sharing_types`, `location` (`location_id`, `location_name`, `public_address_text`, `public_latitude`, `public_longitude`, `landmark`, `is_exact_location`), `cover_image` (`url`, `alt_text`), `amenities` (`id`, `name`, `icon`), `distance_km`, `distance_is_approximate`, `distance_label`.
  - Excludes `owner_id`, `private_full_address`, hidden exact `latitude`/`longitude`, phone numbers, owner email, `review_notes`, `rejection_reason`, `suspension_reason`, `verified_by`, `reviewed_by`, ratings, reviews, saved states, and sponsored flags.
  - Verified in PostgreSQL integration tests: when `show_exact_location = false`, `distance_km` and `sort=distance` use only `public_latitude`/`public_longitude`, `distance_is_approximate = true`, `is_exact_location = false`, and `distance_label` includes `(straight-line, approximate)`.

---

## 4. Runtime Privileges, RLS & Privacy Evidence

- **Exact `dormiostay_app` privileges added in T-24:** `GRANT SELECT ON TABLE public.public_property_locations TO dormiostay_app;` (with `PUBLIC` revoked).
- **Verified denials on `dormiostay_t03_test_t24` under `dormiostay_app`:**
  - `has_table_privilege('dormiostay_app', 'public.public_property_locations', 'SELECT') == True`; `INSERT`, `UPDATE`, `DELETE` all `False` (SQL `DELETE` raises `DBAPIError`).
  - Missing RLS context (`app.role` / `app.user_id` unset) and malformed context (`app.role='tenant'`, `app.user_id='not-a-uuid'`) both return `0` rows from `public.public_property_locations` and `public.properties`.
  - Direct `SELECT` on `public.property_locations` as `guest` and `tenant` returns `0` rows.
  - Non-approved properties (`draft`, `pending_review`, `changes_requested`, `rejected`, `suspended`, `archived`) and approved properties owned by suspended or rejected-host Owners return `0` rows across Guest, Tenant, unrelated Owner, owning Owner, and Admin HTTP callers.

---

## 5. Performance Measurements & Query Plans (`dormiostay_t03_test_t24`)

Measured real database-backed ASGI HTTP requests (`GET /api/v1/properties?...`, `dormiostay_app` runtime role, after `ANALYZE` on `1,073` seeded properties including `1,017` approved listings; `1` cold request on a fresh engine/pool + `20` warm requests per scenario; page size `12`):

| Scenario | Matching Total | Page Items | SQL Queries (excl. GUC/role check) | Cold (ms) | Warm Median (ms) | Warm p95 (ms) | Warm Max (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `default` | 1,015 | 12 | 6 | 145.67 | 62.75 | 66.17 | 117.48 |
| `exact_location` | 1,000 | 12 | 6 | 217.73 | 198.86 | 202.73 | 225.15 |
| `alias_match` | 1,013 | 12 | 6 | 188.80 | 202.35 | 205.50 | 211.00 |
| `fuzzy_match` | 1,000 | 12 | 6 | 198.43 | 201.43 | 203.53 | 203.82 |
| `combined_rooms` | 100 | 12 | 6 | 208.53 | 206.34 | 211.38 | 215.82 |
| `amenities_all_of` | 167 | 12 | 7 | 257.12 | 264.67 | 268.25 | 268.76 |
| `price_asc` | 1,015 | 12 | 6 | 230.52 | 131.31 | 137.64 | 138.19 |
| `price_desc` | 1,015 | 12 | 6 | 233.13 | 159.30 | 162.80 | 202.04 |
| `distance` | 1,015 | 12 | 6 | 209.02 | 185.30 | 188.89 | 189.55 |

- **Cold un-analyzed CI parity check:** In `test_t24_02_thousand_listing_search_performance[asyncio]`, immediately after bulk-inserting `1,050` listings into a freshly cleared database without running `ANALYZE`, all 8 search scenarios completed well under `500 ms` (entire 2-test integration suite finished in `2.18s`).
- **`EXPLAIN (ANALYZE, BUFFERS)` highlights:**
  - `amenities_all_of + location_id`: `Execution Time: 156.612 ms`, `Bitmap Index Scan on ix_properties_status_submitted_at` + `Bitmap Index Scan on ix_properties_category_id`, `Hash Join` on `public_property_locations`, `Index Only Scan using uq_property_amenities_property_id_amenity_id`, `WindowAgg` (`COUNT(*) OVER()`), `Sort Method: top-N heapsort` (`12` rows).
  - `distance sort`: `Execution Time: 91.475 ms`, `Bitmap Index Scan on ix_properties_status_submitted_at`, `Hash Left Join` on `public_property_locations`, `WindowAgg`, `top-N heapsort` (`12` rows).
  - `pg_trgm location match`: `Execution Time: 0.055 ms` on 9 active location rows (`shared hit=1`).

---

## 6. Verification Results & Mandatory CI Registration

- **Ruff lint & formatting (`apps/api`):** `uv run --no-sync ruff check .` -> `All checks passed!`; `uv run --no-sync ruff format --check .` -> `138 files already formatted`.
- **Typecheck (`apps/api`):** `uv run --no-sync mypy` -> `Success: no issues found in 138 source files`.
- **Alembic & dependency parity:** `uv run --no-sync alembic heads` -> `0008_public_property_locations (head)`; `pyproject.toml` vs `requirements.txt` -> `12/12` pins matched.
- **Full offline API pytest (`apps/api`):** `uv run --no-sync pytest -q` -> `814 passed, 46 skipped, 83 warnings in 52.81s` (`860` collected node IDs, `860` distinct, `0` duplicate definitions).
- **Mandatory PostgreSQL suites & JUnit enforcement on `dormiostay_t03_test_t24` (`0008_public_property_locations`, `dormiostay_app`):**
  - `T-24` (`test_t24_property_search_postgres.py`): `2 passed in 2.18s`, `T24_PG_CI_ENFORCEMENT_PASSED: total=2, mandatory=2` (0 warnings).
  - `T-14P`: `1 passed`, `T14P_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`.
  - `T-15`: `1 passed`, `T15_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`.
  - `T-16`: `1 passed`, `T16_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`.
  - `T-17`: `1 passed`, `T17_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`.
  - `T-18`: `1 passed`, `T18_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`.
  - `T-20`: `1 passed`, `T20_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`.
  - `T-22`: `3 passed`, `T22_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`.
- **CI Registration (`.github/workflows/ci.yml` + `scripts/check_t06_pg_junit.py`):**
  - `18` mandatory enforcement gates (`16` PostgreSQL + `2` Redis) and `41` distinct mandatory integration identities (`36` PostgreSQL + `5` Redis), all `41` verified present in `pytest --collect-only`.
- **Formatting & whitespace:** `npm run format:check` -> passed; `git diff --check` -> passed; Git index empty.
- **Retained unchanged platforms (from `073b4881`):** Web `210 passed` (`24` files), Mobile `228 passed` (`25` suites), Redis `5/5` (`T-08` + `T-19`).

---

## 7. Complete Candidate Manifest

12 candidate paths including this added verification report. Payload SHA-256 over the 11 paths below (sorted lexicographically by UTF-8 bytes, `path\0<32-byte sha256>`): `8c5022473660112979f7e66fc3345e62ccc1db5aad5249df9be01e8d76b48e68`.

| Change | Repository path | SHA-256 |
| --- | --- | --- |
| Modified | `.github/workflows/ci.yml` | `b5bce4bc5d38674108e711cbaadf48b4d79f18a2907117ffdcbe185087cb08b3` |
| Added | `apps/api/alembic/versions/0008_public_property_locations.py` | `23bfa0f22a627b3c94432c1e6ca6da4ce70f191cec66656092d2b20c019df30b` |
| Modified | `apps/api/app/api/v1/public_properties.py` | `5268c30fdf59b32b5fc95548ecb485f481c3fc3e95bdda4f88eb4f930727015e` |
| Modified | `apps/api/app/db/repositories/property_repo.py` | `b0203f7aee22a8bfb97aa8a57301e6090742bdda01aba4ff0d1fe3cfd5ec1780` |
| Modified | `apps/api/app/schemas/property.py` | `ee3c215ffbccfdc2048bcdf7040802e61322b4398a0682171991030ae630250c` |
| Modified | `apps/api/app/services/property_service.py` | `bee7f47409ecb694705c6014c2325b92b752ec40d88175ff51007482e0c41417` |
| Modified | `apps/api/scripts/check_t06_pg_junit.py` | `fb0d0d055d0157461f739d8041c3fe8a8750b1ad4bc39f3933a5b998e7e15dbd` |
| Added | `apps/api/tests/integration/test_t24_property_search_postgres.py` | `d8a63a077910efc464a12a3845fe2a4577dca330db08928d49c853104f82f505` |
| Added | `apps/api/tests/unit/test_t24_property_search.py` | `30d254d91bd844cbea4d9953adb928ad9d370f223b8d1ba4f01bea5c3f02a120` |
| Modified | `docs/Operational Readiness Checklist.md` | `5fd4fffde5a355811f88e2fc4e1c4e95257143a5ed6a9a9a00307e44750e7dba` |
| Modified | `docs/T-22 Verification Report.md` | `7d90cad236cc0018792c8fa725486a37494234058143f1db9f466796b7422929` |
| Added | `docs/T-24 Verification Report.md` | _(this report)_ |

---

## 8. Remaining Limitations & Outstanding Gates

- **Web / Mobile UI:** Intentionally excluded from T-24 (`T-25` / `T-25M` consume `GET /api/v1/properties`).
- **T-06..T-13 CI gates:** Not re-run locally on `dormiostay_t03_test_t24` (their CI workflow steps run on earlier schema stages `0002`–`0004`; full CI verification awaits PR publication on `.github/workflows/ci.yml`).
- **Hosted & Pre-Launch Gates Preserved:** Hosted Neon migrations `0005`–`0008` and restricted grants (`public_property_locations` `SELECT`), T-15 hosted catalog reconciliation, T-17/T-22 recipient-scoped in-app notifications deferred to **T-31** (`PENDING / NOT IMPLEMENTED`), six deferred spoken accessibility records (`T-14P` + `T-16M`), R2/Cloudinary/Geoapify/Brevo activation gates, DPDP review, and `AUTH_ENDPOINTS_ENABLED=false` remain preserved.

---

## 9. Independent Acceptance Review (takeover after the interrupted Codex Astra review)

Reviewer: Claude Code (Opus 5.5), December 12, 2026. Scope: the interrupted independent review only. Nothing was staged, committed, pushed or published.

### 9.1 Recovered baseline and Astra progress

- Live baseline re-verified: branch `feat/t24-property-search`; `HEAD`, local `main` and `git ls-remote origin refs/heads/main` all equal `073b4881d71d04a199dd84df2c08b9a55c038e46`. The Git index is empty. `Icon\r` is preserved and untracked.
- The candidate grew from 12 to 13 files during Astra's review. Astra added `apps/api/app/db/session.py` (`get_public_search_session`) and rewired the search route to it. Astra also edited `property_repo.py` (18:41), the T-24 integration test (18:44) and `ci.yml`. The hashes of `ci.yml`, `public_properties.py`, `property_repo.py` and both T-24 tests differ from §7. §9.8 is authoritative.
- Astra's helper `apps/api/.pytest_cache/t24-review.py` (ignored cache, not in the candidate) has modes `before`, `after` and `cleanup`. Any other argument runs the PostgreSQL gate. Recovered evidence:
  - `before` wrote `.pytest_cache/t24-original.json` at 18:39 with 2,157 properties and 71 audit rows.
  - The gate at 18:44 wrote `.pytest_cache/t24-independent.xml` with `tests=2 failures=0 errors=0 skipped=0`.
  - The offline log at 18:45 records `814 passed, 46 skipped`.
  - After the run, the database ID-set counts matched the `before` snapshot exactly. Astra's `cleanup` therefore committed: its in-transaction assertion `snapshot == old` must have passed, and it removed the latest run's fixtures.
- Astra's two security observations were confirmed independently (§9.2 and §9.3).

### 9.2 Public view security decision: retain migration `0008` unchanged

- Installed definition, checked with `pg_get_viewdef`: the view selects only `property_id`, `location_id`, `public_address_text`, `public_latitude`, `public_longitude`, `show_exact_location` and `landmark`. It never selects `private_full_address`, `latitude` or `longitude`. Options are `{security_barrier=true}`. Its predicates are `p.status = 'approved'`, the T-18 `_PUBLIC_READER` context and `dormiostay_is_eligible_owner(p.owner_id)`.
- Owner: `dormiostay_local_admin`, which locally is `SUPERUSER`/`BYPASSRLS`. The view therefore bypasses RLS on the disposable host, so its explicit predicates are the security boundary. These predicates repeat, term for term, the T-18 `SECURITY DEFINER` projection `dormiostay_public_location(uuid)` (migration `0006`).
- Under a non-bypass migration owner (CI `neondb_owner`, hosted Neon), the existing `location_projection_reader` policy (`0006`, `TO CURRENT_USER USING (true)`) lets the owner read `property_locations`. The forced `properties_select` policy also applies to the joined `properties`, and its public branch is the same approved, public-reader and eligible-Owner predicate. Visibility is therefore identical under both ownership models. Changing to `security_invoker` would break guest reads, because `property_locations_select` denies guests, so it was correctly not adopted.
- Missing context (`app.role` unset) fails closed. So do a malformed user id (`dormiostay_current_user_id()` returns `NULL`), the `system` role and guest with a non-empty user id.
- Privileges on `dormiostay_t03_test_t24`: the ACL is `{dormiostay_local_admin=arwdDxt, dormiostay_app=r}`. For `dormiostay_app`, `SELECT` is true, and `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES` and `TRIGGER` are all false. `PUBLIC` has zero grants. Runtime role `dormiostay_app` has `rolsuper=f, rolbypassrls=f`. No grant, role or role attribute was changed in this review.
- Authorization record: Gemini applied `GRANT SELECT ON TABLE public.public_property_locations TO dormiostay_app` before obtaining separate authorization. The owner then authorized keeping exactly that grant for independent verification, and it remains the only T-24 grant.
- Direct restricted-role SELECT on the view is exercised in `test_t24_01` for guest, tenant, owning Owner, unrelated (rejected) Owner, admin, missing context and malformed context. The test asserts the same public projection for all identities, and excludes draft, pending_review, changes_requested, rejected, suspended and archived listings and approved listings of suspended or rejected Owners. A restricted `DELETE` on the view fails.
- Non-blocking design note: the search candidate predicate `status = 'approved' AND (app.role = 'guest' OR dormiostay_is_eligible_owner(owner_id))` short-circuits the Owner-eligibility term for guests. Because the search session is always guest, Owner eligibility for search rows comes from the forced `properties_select` RLS policy on the restricted runtime role, plus the view predicate for location rows. Both are mandatory, so this is safe. The suspended-Owner exclusion is asserted end to end.

### 9.3 Search/moderation race: corrected root cause, now proven deterministically

- Defect (Astra): catalog validation, page selection (`COUNT(*) OVER()` plus `LIMIT 12`) and post-`LIMIT` enrichment (`load_only` properties, room stats, covers, amenities, locations) ran as separate statements under READ COMMITTED. A moderation commit between them could cause a `props_by_id[...]` `KeyError` (HTTP 500), a page whose `total` disagreed with its cards, or cards mixing pre- and post-commit availability.
- Correction (Astra, retained): `get_public_search_session` opens a single transaction and runs `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY` as its first statement. It then sets guest identity transaction-locally and verifies the runtime role. Consistency semantics: each search request is answered entirely from one MVCC snapshot, taken at the request's first query. Commits after that point are visible to the next request. There is no locking and no write capability, and the public detail endpoint is unchanged.
- Added proof (this review), in `test_t24_01`, with deterministic ordering and no sleeps. A wrapper asserts `transaction_isolation = 'repeatable read'` and `transaction_read_only = 'on'` inside the live request. It intercepts the first `session.scalars` call, which happens after page selection and before enrichment. There, an independent system transaction commits the Owner suspension and sets the first listed property's `available_beds` to 0. The in-flight response equals the pre-race response exactly (ids, order, total and bed counts) with HTTP 200. The interception fires exactly once. The next request returns `total=0`. An independent transaction confirms that both writes persisted. The pre-existing case (property suspension committed after catalog validation) still passes.

### 9.4 Fixture recovery and cleanup

- State found: 2,157 properties, 71 audit rows and 22 `t24-*` users. These came from two retained Gemini runs (batch ids `8d537b06`, `7a4c4b7b`, `65c5ad97` and `717fd5c8`, created 12:26 and 12:30 UTC), with 2,146 properties. They were not from Astra, whose fixtures were already removed.
- Mapping, all read-only: no audit row references any T-24 actor, Owner or property (`actor_id` and `target_id` both checked). Catalog rows were tied to their batch by the creation transaction's `now()` matching the batch-tagged category. No non-T-24 row depends on them.
- Cleanup used a guarded script outside the repository. It runs one transaction with `lock_timeout = 3s` and asserts the database identity and revision `0008`. It deletes by explicit ID lists only, with no blanket DELETE or TRUNCATE, and leaves triggers enabled. It asserts the audit ID set is unchanged and that only deletions occurred. A rolled-back dry run came first. Removed: 2,146 properties, 22 users, 4 categories, 18 locations, 8 institutions, 10 amenities, 6 sessions and 16 host applications.
- Reviewer incident, recorded for transparency: I invoked Astra's helper with an unsupported argument, which started its gate run. A broken pipe aborted reporting after `test_t24_01`, which left one batch (`39661556`: 23 properties, 5 users) and added no audit rows. That batch was removed with the same guarded script.
- Each gate run afterwards cleaned its own fixtures (§9.6). Final retained state: 11 properties (the original T-22 records), 71 immutable audit rows, the seed catalog and referenced synthetic actors. `dormiostay`, `dormiostay_t03_test_t18` and all Docker resources were not touched. The disposable database is retained.

### 9.5 Contract, correctness and privacy review

- Route: `page` is limited to 1–500, `page_size` is fixed at 12 (only 12 is accepted), `location_query` is at most 120 characters and `amenities` at most 20 (deduplicated). Validation rejects `max_rent < min_rent` and `sort=distance` without `institution_id`. Inactive or unknown location, institution or amenity values return 422. `sort=distance` with an institution that has no coordinates returns 422. All values are bound parameters. LIKE input is escaped, and the trigram threshold is applied through `set_config(..., true)`, so it is transaction-local and cannot persist on pooled connections.
- Room policy: one `LATERAL` subquery applies all room conditions (active, min/max rent inclusive, sharing type, availability) to the same room. `starting_monthly_rent` and price sorting use that same minimum. Without room filters they use the minimum active-room rent. Amenities use all-of semantics (`NOT EXISTS ... NOT EXISTS`).
- Pagination: a `MATERIALIZED` candidate CTE, `COUNT(*) OVER()` and every sort ending in `prop_id ASC`. A page past the end runs a separate count, so `total` stays correct while `items=[]`.
- Distance: Haversine with `EARTH_RADIUS_KM = 6371.0088`, computed only from public coordinates, with nulls sorted last. Hidden-location listings share their public representation, so neither distance nor tie order reveals the private position.
- Privacy: the response models carry no private address, exact hidden coordinates, phone, Owner email, moderation notes or audit metadata. This is asserted by the unit and PostgreSQL serialization tests. Auth-disabled behavior: the route is absent from OpenAPI and returns 404 (unit test).
- No external provider calls.

### 9.6 Final evidence from this review (final candidate)

- Mandatory PostgreSQL gate on `dormiostay_t03_test_t24` as `dormiostay_app` with `T06_POSTGRES_TEST=1`: `2 passed in 4.01s`, and the JUnit checker reported `T24_PG_CI_ENFORCEMENT_PASSED: total=2, mandatory=2`. Fixtures were removed afterwards: 1,073 properties across batches `0b93695f` and `e723992c`, leaving 11 properties and 71 audit rows.
- Performance: 1,050 synthetic listings were seeded and searched through ASGI requests, with real serialization and no mocks. Each figure is wall-clock time for one request per scenario, and every scenario returned a full page of 12:

  | Scenario | Time (ms) | Statements | Matches |
  | --- | --- | --- | --- |
  | default | 133.93 | 9 | 1,001 |
  | exact_location | 203.05 | 10 | 1,000 |
  | alias_match | 180.57 | 10 | 1,000 |
  | fuzzy_match | 142.12 | 10 | 1,000 |
  | combined_rooms | 217.41 | 9 | 100 |
  | amenities_all_of | 244.79 | 10 | 167 |
  | price_asc | 217.52 | 9 | 1,001 |
  | price_desc | 269.34 | 9 | 1,001 |
  | distance | 160.78 | 9 | 1,001 |

  All are under the 500 ms assertion, which was not weakened. The constant statement count of 9–10 shows there is no N+1 query pattern.
- API, run after the session, route and test changes:
  - Ruff check: all passed. Ruff format: 138 files already formatted. Full mypy: 138 source files, no issues.
  - Offline pytest: `814 passed, 46 skipped, 83 warnings`.
  - Collection: 860 node IDs, 860 distinct, with zero duplicate top-level test definitions.
- CI: 18 mandatory enforcement gates (16 PostgreSQL plus 2 Redis) and 41 distinct registered identities (36 plus 5), all present in collection. The T-24 step runs `alembic upgrade 0008_public_property_locations` after the T-22 gate at `0007`, then grants `SELECT` only. This keeps the T-22 ordering fix intact. The checker change is covered by `test_t24_pg_junit_enforcement_checker`.
- Migration: single head `0008_public_property_locations` (parent `0007_property_moderation`). The downgrade SQL was run inside a rolled-back transaction: the view was dropped while properties (11), property locations (3) and audit logs (71) were preserved, and the rollback restored the view with its ACL. The `pg_trgm` indexes (`ix_locations_name_trgm`, `ix_locations_aliases_trgm`), the T-22 moderation and protection triggers, and forced RLS are intact.
- Dependency parity: 12/12. Prettier check passed on the changed docs and `ci.yml`. `git diff --check` is clean.
- Inherited PostgreSQL regressions (T-14P, T-15, T-16, T-17, T-18, T-20 1/1 each; T-22 3/3) are carried from the implementation run and were not re-run. The review changed only `test_t24_01`, and the `property_repo.py` diff adds T-24 functions without modifying existing ones. Re-running T-22 would also add immutable audit rows to the retained database. Web (210 passed across 24 files), Mobile (228 passed across 25 suites) and Redis (5/5) are unchanged and were not re-run.

### 9.7 Remaining limitations

- Benchmark scope: the mandatory test records one timed request per scenario. The earlier cold plus 20-warm series (§5) was not repeated. Query plans were not re-captured after cleanup, because the remaining 11 rows cannot produce representative plans.
- Hosted deployment is still pending: migration `0008`, the view `SELECT` grant, search, privacy, performance, pooled REPEATABLE READ behavior and activation. GitHub CI on the final PR revision is still mandatory.
- T-17 and T-22 recipient-scoped in-app notifications remain deferred to T-31, **PENDING / NOT IMPLEMENTED** and release-blocking. `AUTH_ENDPOINTS_ENABLED=false` remains in force.

### 9.8 Final candidate manifest and fingerprints

Candidate: 13 paths. They are the 12 payload paths below plus this report. `Icon\r`, `.pytest_cache/*`, scratch scripts and credentials are excluded. The Git index is empty.

Payload fingerprint algorithm: list the 12 paths sorted by UTF-8 bytes. Write one line per path in the form `<lowercase hex sha256>  <path>\n` (two spaces, LF). Take the SHA-256 of the concatenated lines. This report is excluded to avoid self-reference.

**Combined payload SHA-256:** `864a8f126cc62e86c977d311ba1a70c751fe57b5f527902af1cda97e5e3a1449`

| Change | Path | SHA-256 |
| --- | --- | --- |
| Modified | `.github/workflows/ci.yml` | `92561863415793d1f84711c5d805044acd359958ba9af57b45e676a5f88ee664` |
| Added | `apps/api/alembic/versions/0008_public_property_locations.py` | `23bfa0f22a627b3c94432c1e6ca6da4ce70f191cec66656092d2b20c019df30b` |
| Modified | `apps/api/app/api/v1/public_properties.py` | `9f56acfca89481551b5f0813f93d123efe7b70d55815a1dfb0a4af334b85cbb4` |
| Modified | `apps/api/app/db/repositories/property_repo.py` | `1cfe404b070a1bc15c29c7b84df215b82076e3d66093341d748ae5c928892f8a` |
| Modified | `apps/api/app/db/session.py` | `0bcc8da4e27ab1f5f0c682f3ad2bdcef8e815f0d760e165221be6e9cb4f94ff7` |
| Modified | `apps/api/app/schemas/property.py` | `ee3c215ffbccfdc2048bcdf7040802e61322b4398a0682171991030ae630250c` |
| Modified | `apps/api/app/services/property_service.py` | `bee7f47409ecb694705c6014c2325b92b752ec40d88175ff51007482e0c41417` |
| Modified | `apps/api/scripts/check_t06_pg_junit.py` | `fb0d0d055d0157461f739d8041c3fe8a8750b1ad4bc39f3933a5b998e7e15dbd` |
| Added | `apps/api/tests/integration/test_t24_property_search_postgres.py` | `4e3b57a0ade45b21a85f47281208dadc1810a0590843b2722f3f6aa49a0d4410` |
| Added | `apps/api/tests/unit/test_t24_property_search.py` | `90e32a0abdde6d55de0a8071e6c71f6b831b4554b4a6904c00ec076502aa9efd` |
| Modified | `docs/Operational Readiness Checklist.md` | `827cca216e09049da27673666cdbe6dfcf68d9e2da50fd3813ba2e07f6ee6cf6` |
| Modified | `docs/T-22 Verification Report.md` | `7d90cad236cc0018792c8fa725486a37494234058143f1db9f466796b7422929` |
| Added | `docs/T-24 Verification Report.md` | Report fingerprint below (computed separately) |

The report's own SHA-256 is recorded outside this file, in the handoff, because a file cannot contain its own hash.

## 10. CI Performance Correction (Option A, owner-approved)

### 10.1 Baseline and CI failure

- Original independently accepted implementation: `c093ed518a547d4e8ab875f6450494c0f4b21a08` (PR #43, open and unmerged; main `073b4881d71d04a199dd84df2c08b9a55c038e46`). Its historical fingerprints (payload `864a8f12…1449`, report `cecc5134…6691`) still reproduce from the commit's blobs. Section 9 is unchanged.
- Failed runs on that SHA: Push `48984678523` (API job `150665310649`) and PR `48984727564` (API job `150665467542`). Both failed only at step 24 (`Verify mandatory T-24 property search operations against PostgreSQL`), each in about 4 s. Web and Mobile passed.
- Reported failure: `T24 default: 856.45 ms, 9 statements, 1001 matches` (`default took 856.4 ms (>= 500 ms)`). `test_t24_01` passed.
- **Raw CI log access limitation:** `gh` is not installed locally and the GitHub API returns `403` for job logs without authentication. Run, job, step and annotation metadata were read from the public API. The failure text comes from the owner's report. Because the default scenario runs first and the test stops at the first failed assertion, the CI logs cannot show the later scenarios.

### 10.2 Confirmed root cause (local query plans, restricted role)

Measured on `dormiostay_t03_test_t24` (`postgres:16-alpine`, the same image as CI) with the test's exact 1,050-listing seed (1,000 approved, 50 drafts). Plans were captured as `dormiostay_app` in the guest `REPEATABLE READ, READ ONLY` search transaction. **Stale statistics** means planner statistics that still describe the 11-property baseline. That is CI's condition: the test bulk-seeds and searches about a second later, and nothing refreshes statistics in between. Before each stale run, a bounded scratch-only gate waited until autovacuum had re-analyzed the post-cleanup baseline. The earlier local acceptance benchmark (section 5) ran `ANALYZE` first, and other local runs reused statistics left from preceding runs. That is why local runs passed and CI failed.

- Every public RLS path calls `public.dormiostay_is_eligible_owner`, a `SECURITY DEFINER` SQL function with `SET` clauses, so PostgreSQL cannot inline it. It costs about 45 µs per call locally: about 45 ms per 1,001 approved rows.
- With stale statistics the planner estimates about 1 approved property (`rows=1`):
  - **Child-table enrichment:** the forced-RLS `EXISTS (… dormiostay_is_eligible_owner(p.owner_id))` on `room_configurations`, `property_images` and `property_amenities` was planned as a hashed SubPlan over every approved property (`Bitmap Heap Scan on properties p_1 … rows=1001 loops=1`). Each statement cost 73–91 ms even though it fetches only 12 IDs. The page lookup in `public_property_locations` (`property_id = ANY(...)`) scanned all approved properties the same way (74–86 ms).
  - **Location filter:** the security-barrier view was flattened into a nested loop that re-ran the view's eligibility scan for every candidate (`rows=1001 loops=1001`, 1,002,001 inner rows, 5,047,077 shared-buffer hits). Execution time was 36,461.965 ms.
- No plan contained `JIT:`. All buffers were shared hits (no reads), so cold disk buffers were not a factor.
- Original code, stale statistics, per statement (default request, 417.27 ms in total): main query 47.13 ms, location page 85.76 ms, rooms 76.12 ms, images 72.96 ms, amenities 76.87 ms.
- With refreshed statistics the same child statements choose a plain per-row SubPlan (`Index Scan using pk_properties … loops=12`) and take about 1–2 ms each.
- The child-table hashed SubPlan choice cannot be changed from query text alone: while the planner believes about one property is approved, the hashed plan is always cheapest in its cost model. That finding led to the owner's decision.

### 10.3 Owner decision

Manish Kumar Baitha authorized **Option A**:
- implement the experimentally verified query corrections;
- refresh planner statistics after the benchmark fixtures are seeded and committed, using the existing migration-owner connection solely for `ANALYZE`;
- update the T-24 performance test and its CI preparation.

Option B (new views, RLS policies or migrations) was not authorized, and none was introduced. No grant, role, policy, function, view or migration changed.

### 10.4 Exact query corrections (`apps/api/app/db/repositories/property_repo.py`, `search_public_properties` only)

1. **Location filter and in-query location columns:** the candidate CTE no longer joins `public_property_locations` directly. Each candidate's public location row now comes from a per-property lateral lookup, `JOIN LATERAL (SELECT … FROM public_property_locations AS ppl WHERE ppl.property_id = properties.id LIMIT ALL OFFSET $n) AS ppl_lat ON true`. It is a `LEFT OUTER JOIN LATERAL` when locations are only needed for distance or relevance. The `OFFSET` fence stops PostgreSQL from flattening the subquery into a free join. At most one row can match (`uq_property_locations_property_id`), so join semantics are unchanged. The location-ID filter (`ppl_lat.location_id = any(...)`) and the `locations` join are unchanged.
2. **Page location enrichment (when locations are not in the main query):** `SELECT … FROM unnest($page_location_pids::uuid[]) AS page_ids(pid) JOIN LATERAL (SELECT … FROM public_property_locations AS ppl WHERE ppl.property_id = page_ids.pid LIMIT ALL OFFSET $n) AS page_ppl ON true LEFT OUTER JOIN locations …`. The Haversine expression (`EARTH_RADIUS_KM = 6371.0088`, public coordinates only) now reads `page_ppl` columns.

What did not change: the view and its `security_barrier`, approved-only and eligible-Owner predicates; RLS; the explicit eligibility guard (`current_setting('app.role') = 'guest' OR dormiostay_is_eligible_owner(...)`); the room/image/amenity statements; ordering, tie-breakers, pagination, totals and out-of-range counting; the response schema; and `get_public_search_session` (one `REPEATABLE READ, READ ONLY` guest transaction per request, so page selection and card loading still share one snapshot). The transaction-local `pg_trgm.word_similarity_threshold` is unchanged. Statement counts are unchanged (9–10 per request).

### 10.5 Benchmark preparation method (`apps/api/tests/integration/test_t24_property_search_postgres.py`, `.github/workflows/ci.yml`)

- New helper `_refresh_search_planner_statistics`. After `test_t24_02` seeds and commits its fixtures as `dormiostay_app` (system identity, unchanged), the helper:
  - reads `DATABASE_URL_DIRECT` and fails, rather than skips, if it is missing;
  - validates it with `validate_test_url` against `TEST_DATABASE_NAME`;
  - checks `current_database()` with `verify_test_connection` and asserts `current_user <> 'dormiostay_app'`;
  - runs exactly `ANALYZE public.properties, public.property_locations, public.room_configurations, public.property_images, public.property_amenities`. These are the five bulk-seeded tables named in the observed plans. Other touched tables gain only a few rows;
  - commits, then disposes the engine (`hide_parameters=True`; no credential is printed).
- A non-owner `ANALYZE` only warns and skips, so the helper asserts that `pg_class.reltuples` for every table is at least the number of rows just seeded.
- The connection is closed before the app is created. The app receives only the restricted engine (`app.state.database_engine = engine`), and the app's `Settings` never read `DATABASE_URL_DIRECT`.
- `ANALYZE` is not an API request and is not timed. No warm-up request was added, so the first measured request is still the first API request. The nine scenarios, 1,050 seeded listings (1,000 approved), nonempty and 12-item assertions, `len(queries) <= 15` and the strict `elapsed_ms < 500.0` limit are unchanged.
- New per-request assertion: every measured request's statements include the application's runtime-role guard (`current_user <> 'dormiostay_app' … OR r.rolsuper OR r.rolbypassrls`).
- After the measured loop (so the first request keeps its original pool and cache conditions), the test asserts on the restricted connection:
  - `current_user = session_user = dormiostay_app`, with `rolsuper=false` and `rolbypassrls=false`;
  - `relrowsecurity` and `relforcerowsecurity` are true on all five tables;
  - `dormiostay_app` holds only `SELECT` on `public.public_property_locations`;
  - `PUBLIC` has zero grants on that view.
- CI: step 24 gains only `DATABASE_URL_DIRECT`. It is the same disposable-CI migration-owner URL that step 23 already uses for `alembic upgrade 0008_public_property_locations` and the exact `GRANT SELECT … TO dormiostay_app` (`neondb_owner@localhost:5432/dormiostay_t03_test_ci`), so no new secret or credential is added. Migration ordering (T-22 gate at `0007`, then `0008` plus its grant, then the T-24 gate) is unchanged. `TEST_DATABASE_URL` (`dormiostay_app`) still drives every measured search.
- No autovacuum waiting was added to the mandatory test; the wait gate exists only in the scratch diagnostic harness.

### 10.6 Measurements

All figures are full HTTP/ASGI request times (`httpx.ASGITransport`, restricted role) unless labelled SQL. The dataset is identical in every run: 1,050 seeded properties, 1,000 approved plus 1,001 visible in total. Matches per scenario: default and price/distance 1,001; location scenarios 1,000; combined rooms 100; amenities 167. Every page holds 12 items. Local machine: Apple Silicon, Docker Desktop, PostgreSQL 16.15. Each scenario's first request is listed first; warm figures follow.

**Stale-statistics diagnostics (no statistics refresh; not the acceptance method):**

| Scenario | Original first request | Corrected first request | Corrected warm (n=5) median / max |
| --- | --- | --- | --- |
| default | 412.38 ms | 345.71 ms | 310.94 / 334.03 ms |
| exact_location | **37,561.04 ms** | 349.77 ms | 336.91 / 349.36 ms |
| alias_match | **37,557.29 ms** | 346.84 ms | 335.84 / 337.17 ms |
| fuzzy_match | 204.77 ms¹ | 344.44 ms | 339.88 / 343.27 ms |
| combined_rooms | 221.84 ms¹ | 431.52 ms | 417.49 / 438.58 ms |
| amenities_all_of | 257.95 ms¹ | 461.01 ms | 455.39 / 459.40 ms |
| price_asc | 141.91 ms¹ | 403.34 ms | 137.05 / 300.50 ms² |
| price_desc | 145.62 ms¹ | 369.84 ms | 133.80 / 135.96 ms² |
| distance | 202.34 ms¹ | 386.66 ms | 99.58 / 102.98 ms² |

¹ Autovacuum re-analyzed the tables during the original run's two ~37 s requests, so the original's later rows reflect refreshed statistics; they are not comparable stale-statistics figures. ² Autovacuum re-analyzed mid-run.

- Corrected stale-statistics per-statement SQL, default request (333.38 ms in total): main 49.52 ms, page properties 6.80 ms, `page_ppl` **1.87 ms** (was 85.76 ms), rooms 77.39 ms, images 79.32 ms, amenities 72.25 ms.
- Exact location (338.49 ms in total): main query **102.33 ms** (was about 36,460 ms), with the child statements at 72–74 ms each.
- An earlier run of the unchanged test with stale statistics measured `default` 417.27 ms and `exact_location` 36,359.63 ms.

**Refreshed-statistics benchmark (acceptance method; test helper `ANALYZE`):**

| Scenario | Original first request | Corrected first request | Corrected SQL | Corrected warm (n=20) median / max | Original warm (n=20) median / max |
| --- | --- | --- | --- | --- | --- |
| default | 107.25 | 101.76 | 63.94 | 60.34 / 63.67 | 60.16 / 65.51 |
| exact_location | 207.56 | 110.54 | 103.86 | 100.91 / 104.35 | 203.02 / 217.67 |
| alias_match | 202.20 | 108.03 | 98.69 | 100.46 / 104.32 | 201.89 / 214.78 |
| fuzzy_match | 208.76 | 110.79 | 100.12 | 100.95 / 104.79 | 203.93 / 220.15 |
| combined_rooms | 236.27 | 122.38 | 106.28 | 106.04 / 108.98 | 206.89 / 216.81 |
| amenities_all_of | 253.41 | 157.33 | 142.03 | 150.95 / 154.84 | 252.81 / 256.48 |
| price_asc | 130.23 | 137.51 | 123.93 | 132.80 / 134.32 | 130.16 / 149.24 |
| price_desc | 137.39 | 168.67 | 155.25 | 130.98 / 135.21 | 128.90 / 133.40 |
| distance | 201.07 | 121.59 | 104.80 | 99.43 / 103.04 | 184.71 / 188.92 |

(All times in ms.) Highest corrected first request: **168.67 ms**, against 253.41 ms for the original. With refreshed statistics, the lateral location lookup also replaces the original hash join over the view's full eligibility scan, roughly halving the location and distance scenarios.

**Mandatory gate (final candidate, `pytest tests/integration/test_t24_property_search_postgres.py -v`, `dormiostay_app`, `T06_POSTGRES_TEST=1`, started from stale baseline statistics):** `2 passed in 2.70s`.

| Scenario | First request | Statements | Matches |
| --- | --- | --- | --- |
| default | 131.09 ms | 9 | 1,001 |
| exact_location | 114.24 ms | 10 | 1,000 |
| alias_match | 112.68 ms | 10 | 1,000 |
| fuzzy_match | 114.27 ms | 10 | 1,000 |
| combined_rooms | 124.08 ms | 9 | 100 |
| amenities_all_of | 159.87 ms | 10 | 167 |
| price_asc | 140.03 ms | 9 | 1,001 |
| price_desc | 169.80 ms | 9 | 1,001 |
| distance | 122.01 ms | 9 | 1,001 |

`check_t06_pg_junit.py --suite t24` printed `T24_PG_CI_ENFORCEMENT_PASSED: total=2, mandatory=2`.

### 10.7 Plan evidence after the correction

- **Stale statistics, exact location:** `Subquery Scan on ppl_lat … (actual time=0.056..0.056 rows=1 loops=1001)` → `Index Scan using uq_property_locations_property_id` plus a per-candidate `properties p` lookup. The 1,002,001-row nested loop is gone. Main query execution time is 101.861–104.794 ms.
- **Stale statistics, remaining cost:** the room, image and amenity statements still show `SubPlan 4 → Bitmap Heap Scan on properties p_1 … rows=1001 loops=1`, at 71.6–92.9 ms each. This is the documented residual.
- **Refreshed statistics:** room, image and amenity statements take 1.02–1.54 ms (`Index Scan using pk_properties on properties p … loops=16` for amenities). The default main query takes 47.24 ms, which is the single eligibility pass over all approved rows that RLS requires.

### 10.8 Security, semantics and snapshot regressions

- `test_t24_01_search_filters_sorting_privacy_and_rls` passed against the corrected queries. It covers approved-only visibility; suspended- and rejected-Owner exclusion; the private-location projection and hidden exact coordinates; direct restricted-role view behavior, including SQL `DELETE` denial; same-room filters; all-of amenities; all five sort modes with tie-breakers; pagination metadata and out-of-range totals; and the deterministic concurrent moderation/availability snapshot regression. The page-selection and card-loading race stays closed because both statements still run in the same `REPEATABLE READ, READ ONLY` request transaction.
- **Original-vs-corrected equivalence:** on one seeded, analyzed dataset, each request ran through both the original `c093ed5` `search_public_properties` and the corrected one inside the same app. That covered 13 scenarios (the nine above plus `recent`, gender + verified-only, location + institution relevance, and location ID + text + distance) at pages 1, 2, 9, 84 and 500: **65 requests, 48 nonempty pages, 0 JSON mismatches**, including totals on empty pages.
- **Restricted role:** every measured request executed the app's runtime-role guard. The post-measurement assertions in 10.5 passed: no superuser, no `BYPASSRLS`, forced RLS, `SELECT`-only view access and no `PUBLIC` grant.
- **No N+1 pattern:** statement counts are fixed per request (9–10).

### 10.9 Final API verification (final candidate)

- `uv run --no-sync ruff check .` → `All checks passed!`. `ruff format --check .` → `138 files already formatted`. Full `uv run --no-sync mypy` → `Success: no issues found in 138 source files`.
- Offline `uv run --no-sync pytest -q` (no PostgreSQL opt-in) → `814 passed, 46 skipped, 83 warnings`. Collection: 860 node IDs, 860 distinct, and no duplicate test definitions within any file.
- `alembic heads` → `0008_public_property_locations (head)`. Dependency parity: 12/12 pins. CI: 18 mandatory enforcement gates (16 PostgreSQL plus 2 Redis) and 41 distinct registered identities (36 plus 5), all present in collection. Both checker scripts are unchanged.
- `npx prettier --check` on `ci.yml`, the Operational Readiness Checklist and this report → passed. `git diff --check` → clean. Git index empty.
- Web, Mobile, Redis and browser suites were not rerun because nothing in their scope changed. The historical evidence in sections 6 and 9 still applies: Web 210/24 files, Mobile 228/25 suites.

### 10.10 Correction manifest and fingerprints

Correction candidate: 5 paths. They are the 4 payload paths below plus this report. Every other path is byte-identical to `c093ed518a547d4e8ab875f6450494c0f4b21a08`. `Icon\r`, scratch scripts and credentials are excluded.

The payload fingerprint uses the algorithm from section 9.8: the 4 paths sorted by UTF-8 bytes, one `<sha256>  <path>\n` line each, then the SHA-256 of the concatenated lines. This report is excluded, and its own hash is recorded in the handoff.

**Correction payload SHA-256:** `daa891c26e1fe4a57436cef5bb3dde8f01946ac2fc84673ab29e9be4596167dc`

| Change vs `c093ed5` | Path | SHA-256 |
| --- | --- | --- |
| Modified | `.github/workflows/ci.yml` | `2716af3747f478c17ab3aa42fa8b16eb4b2c63c91bc32ae53aca6201e50f703d` |
| Modified | `apps/api/app/db/repositories/property_repo.py` | `81a2663e9c694f48dc18fc98a3fcfe914fe87b1646c81ceafc879541039469b8` |
| Modified | `apps/api/tests/integration/test_t24_property_search_postgres.py` | `c68b5bc4935601f3613e01557fe72c015a409ab8a9eb8c183453af9dc0d227e6` |
| Modified | `docs/Operational Readiness Checklist.md` | `7a780ea154bd3b955500ade25d46f9efbdd3949dcbd17f5b0abd6c3a12bfcac0` |
| Modified | `docs/T-24 Verification Report.md` | Report fingerprint recorded in the handoff |

### 10.11 Remaining limitations

- **GitHub CI is not yet verified.** Locally the corrected first requests stay under 170 ms with refreshed statistics. At the CI/local ratio seen in the failure (about 2×), that projects to roughly 350 ms or less, but only a CI run on the final revision can confirm it.
- **Stale statistics still cost too much:** immediately after a bulk load, first requests measured 344–461 ms locally. That would probably exceed 500 ms on CI-class hardware. The remaining cost is the three child-table hashed RLS SubPlans (about 72–93 ms each), which cannot be fixed in query text without the unauthorized Option B. The mandatory test therefore measures a database with refreshed statistics, as the owner approved. The readiness checklist now requires an authorized `ANALYZE` after significant hosted bulk imports, plus hosted latency verification.
- Local measurements come from one Apple Silicon machine under Docker Desktop; no resource-limited reproduction of the CI runner was made, because the existing container may not be modified.
- Hosted performance verification, the hosted `0008` migration and grant, public activation (`AUTH-02`) and the T-17/T-22 notification deferrals to T-31 all remain pending, as before.
- **Local fixture cleanup:** neither `test_t24_01` nor `test_t24_02` removes its fixtures. After the local gate, both batches (`9b77cc29`, `b8588ae3`) and every diagnostic batch were removed with batch-scoped, guarded transactions that left original records and the 71 immutable audit rows untouched. The database was verified at 11 properties, 71 audit rows, 27 users, 19 locations, 10 categories and 0 T-24 users.

## 11. Focused independent Option A acceptance

Local and live main resolved to `073b4881d71d04a199dd84df2c08b9a55c038e46`. Local HEAD on `feat/t24-property-search`, the live feature ref and open, unmerged PR #43 resolved to `c093ed518a547d4e8ab875f6450494c0f4b21a08`. The published payload and report fingerprints reproduced from Git blobs. All five incoming hashes and the combined payload matched section 10.10. The incoming report SHA-256 was `c75741f3040fe0723ff78fbc10f6b33bd40b4ded0ac19eff998c7dcef1756732`.

**Query decision.** Read-only capture of emitted asyncpg SQL confirmed inner and left lateral joins on `ppl.property_id = properties.id`. The page statement used `FROM unnest($2::UUID[]) AS anon_2(pid)` and `ppl.property_id = anon_2.pid`. Each lateral subquery had a bound zero offset. The generated page alias differs from the descriptive alias in section 10.4. A location filter requires a matching public row. Distance and relevance retain candidates with missing locations, and a missing page lookup yields nullable card fields. The unique property key preserves cardinality. The view supplies the public coordinates for Haversine distance. Hierarchy expansion, text scoring, tie-breakers, count and page selection retain their approved implementations. Section 10.7 records the elimination of the repeated eligibility scan and the residual stale child-table cost. Section 10.8 supplies prior equivalence evidence across 13 scenarios and five pages each, with 48 nonempty responses and zero JSON mismatches in 65 comparisons.

**Test correction.** The incoming non-runtime-role assertion admitted other privileged logins, and old row estimates alone could satisfy the statistics check. The T-24 test now pairs the local and CI database names with their loopback ports (5433 and 5432), runtime login and respective migration logins (`dormiostay_local_admin` and `neondb_owner`). It applies the shared URL and effective database guards and verifies both session and current user for the owner. Committed fixtures precede one manual ANALYZE restricted to the five tables in section 10.5. Verification requires a fresh manual-analysis timestamp on every table and the seeded row estimates. Only catalog reads are polled. The helper disposes the privileged engine before app construction. The app receives the restricted URL and engine.

**Mandatory results.** Both PostgreSQL tests passed in 2.80 s. The performance fixture committed 1,000 approved and 50 draft listings, with locations, rooms, images and amenity assignments. The following are all first observations through the database-backed ASGI endpoint, including response serialization. Each scenario returned 12 items. The test timed one request per scenario with a strict 500 ms upper bound.

| Scenario | Elapsed (ms) | Statements | Matches |
| --- | ---: | ---: | ---: |
| default | 129.86 | 9 | 1,001 |
| exact_location | 121.70 | 10 | 1,000 |
| alias_match | 109.22 | 10 | 1,000 |
| fuzzy_match | 111.25 | 10 | 1,000 |
| combined_rooms | 127.09 | 9 | 100 |
| amenities_all_of | 158.48 | 10 | 167 |
| price_asc | 144.72 | 9 | 1,001 |
| price_desc | 173.50 | 9 | 1,001 |
| distance | 122.72 | 9 | 1,001 |

Every measured request executed the application role guard on its own guest session. It checks current and session user, elevated privileges, memberships, ownership and schema CREATE. The gate confirmed forced RLS on all five tables, runtime SELECT-only access to the public location view and zero PUBLIC grants. Privacy, public-coordinate distance ordering, hierarchy, matching, sorting and pagination assertions passed. The deterministic writer committed owner suspension and zero availability between page selection and enrichment. The in-flight response matched the earlier snapshot, the next request saw zero results and an independent transaction confirmed both writes. The guest transaction remains `REPEATABLE READ, READ ONLY`.

`T24_PG_CI_ENFORCEMENT_PASSED: total=2, mandatory=2`. An auxiliary SQL check initially expected a literal page alias. A separate read-only capture verified the generated alias and correlation on the restored baseline. The benchmark ran once.

**Preservation and CI.** Before writes, the review verified the effective database, both roles, revision 0008 and original row identities and contents across 13 fixture-related and audit tables. Cleanup checked new IDs against UUIDs allocated by these tests and deleted only those IDs. An independent post-commit snapshot matched the original, including 11 properties, 71 audit rows, 27 users, 19 locations and zero T-24 users. The remaining tracked files match the published feature commit. The index is empty, the original worktree registrations and Finder icon are preserved, and PR #43 awaits publication authorization.

The workflow diff exposes only the pre-existing synthetic owner DSN to this gate. Migration order, view grant, runtime DSN, selectors and checker scripts match the published commit. The workflow retains 16 PostgreSQL and two Redis gates with 36 and five distinct mandatory identities respectively. Fresh focused unit tests passed (5), full API Ruff and formatting passed (138 files formatted), full mypy passed (138 files), and Alembic reported the single 0008 head. Section 10.9 supplies the prior full API, dependency and client evidence. Raw historical CI logs were not independently inspected. Fresh GitHub CI on the published correction, hosted OPS-05 statistics maintenance and latency verification, hosted migration/grant and release activation remain pending. T-17/T-22 notification delivery stays deferred to T-31.

**Final manifest.** Five modified tracked paths relative to `c093ed5`. For the four payload paths below in UTF-8 byte order, hash each complete file with SHA-256, concatenate one lowercase `<hex>  <path>\n` line per path (two ASCII spaces and LF), and SHA-256 those bytes. The fifth path, `docs/T-24 Verification Report.md`, is hashed separately over its complete bytes in the handoff to avoid self-reference. Sections 1–10 retain the exact incoming bytes.

| Payload path | SHA-256 |
| --- | --- |
| `.github/workflows/ci.yml` | `2716af3747f478c17ab3aa42fa8b16eb4b2c63c91bc32ae53aca6201e50f703d` |
| `apps/api/app/db/repositories/property_repo.py` | `81a2663e9c694f48dc18fc98a3fcfe914fe87b1646c81ceafc879541039469b8` |
| `apps/api/tests/integration/test_t24_property_search_postgres.py` | `2c1d2cd27d4a47adf2e44aeb22e49a822cb9c1f190f7a9aa3f75845395207ef8` |
| `docs/Operational Readiness Checklist.md` | `7a780ea154bd3b955500ade25d46f9efbdd3949dcbd17f5b0abd6c3a12bfcac0` |

Final payload SHA-256 `f0b511820aa24ed2132925281da045d6e026eb8d96b15d653927a8aed6c99bf7`.

**T-24 PERFORMANCE CORRECTION INDEPENDENTLY APPROVED — READY FOR PUBLICATION AUTHORIZATION**
