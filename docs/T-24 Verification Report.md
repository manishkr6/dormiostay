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

## 12. Final CI Performance Diagnosis (after published correction `7303edb`): blocked on owner authorization

### 12.1 Checkpoint and CI evidence

- Local and live `main` resolve to `073b4881d71d04a199dd84df2c08b9a55c038e46`. Local and live `feat/t24-property-search` and open, unmerged PR #43 resolve to `7303edba2c8b672f283a8ee54cbbe8059c5bf72d`. The approved payload `f0b51182…bf7` and report `ceef68e5…6ade` reproduce from that commit's blobs.
- Push CI `49060459052` (API job `150910567196`) passed: `T24_PG_CI_ENFORCEMENT_PASSED: total=2, mandatory=2`. PR CI `49060462437` (API job `150910578144`) failed at step 24. `amenities_all_of took 672.0 ms (>= 500 ms)`. Reported first requests: default 309.71, exact_location 378.20, alias_match 379.12, fuzzy_match 371.55, combined_rooms 408.60, amenities_all_of 672.01 ms (10 statements, 167 matches). The remaining three scenarios did not run. Web and Mobile passed in both runs.
- **Log access limitation:** `gh` is not installed, the GitHub connector failed to connect, and the public API returns `403` for job logs. Run, job and step metadata were read from the public API. Failure text and timings come from the owner's report.
- **Runner variability (public metadata):** both runs tested the same SHA and started within 2 s of each other on `ubuntu-latest`. The PR API job was slower on every comparable step: mypy 16 s vs 10 s, baseline suite 98 s vs 78 s, T-06–T-10 gate 26 s vs 19 s, T-24 gate 7 s vs 5 s (×1.3–1.6). The PR CI timings run at about 4.3–5.1× the local main-statement times measured below. The push CI passed all nine, so its factor was below ~3.2×. The failure is not classified as a flaky test: the margin was systematically thin, and runner speed decided the outcome.

### 12.2 Confirmed root cause (restricted-role plans, `dormiostay_t03_test_t24`, exact 1,050-listing fixture, owner `ANALYZE`)

Baseline `7303edb`, 3 fresh app/engine rounds × (first request + 10 warm), full ASGI request ms (first median / warm median / max observed), all 12-item pages:

| Scenario | First | Warm median | Max | Main SQL median | Statements | Matches |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| default | 162.16 | 61.14 | 167.89 | 45.59 | 9 | 1,001 |
| exact_location | 108.00 | 100.90 | 112.72 | 81.27 | 10 | 1,000 |
| alias_match | 101.27 | 100.52 | 104.08 | 80.97 | 10 | 1,000 |
| fuzzy_match | 102.08 | 100.96 | 103.60 | 80.95 | 10 | 1,000 |
| combined_rooms | 111.57 | 113.95 | 138.77 | 95.40 | 9 | 100 |
| amenities_all_of | 155.57 | 151.60 | 167.60 | 132.34 | 10 | 167 |
| price_asc | 135.22 | 133.30 | 155.84 | 113.71 | 9 | 1,001 |
| price_desc | 157.09 | 153.07 | 158.46 | 135.20 | 9 | 1,001 |
| distance | 119.76 | 112.94 | 120.80 | 94.47 | 9 | 1,001 |

- The main statement is 75–90% of every request. All enrichment statements together take about 6 ms, and setup plus the role guard take about 1 ms. Enrichment, connection and request overhead are not the bottleneck.
- `EXPLAIN (ANALYZE, BUFFERS)` as `dormiostay_app` in the guest `REPEATABLE READ, READ ONLY` transaction shows that owner eligibility is evaluated per row in up to three places per listing:
  - `properties` forced RLS: 1,001 rows, about 37 ms;
  - the security-barrier view's internal `properties p` lookup for each candidate (`loops=1001`, 0.037 ms each);
  - each child row read under `room_configurations` or `property_amenities` RLS, whose `EXISTS (properties p …)` calls eligibility twice: once in the policy and once through `properties` RLS on `p` (`loops=667` for amenities, `loops=1001` for price; 0.074 ms each).
- Measured directly as guest: one `dormiostay_is_eligible_owner` call costs **44.6 µs**. It nests two non-inlinable functions with four `SET` clauses and a `users ⋈ host_applications` probe. 1,001 calls take 44.6 ms and 3,003 calls take 128.6 ms, which matches the amenity and price main statements. Only 6 distinct owners are visible.
- Approximate eligibility calls per request: default 1,001; location and distance 2,002; price 3,003; amenities 3,336. Request time is linear in this count. All buffers are shared hits, no plan uses JIT, and the indexes used by the eligibility lookup exist (`uq_host_applications_owner_id`, `pk_users`).

### 12.3 Query-only options evaluated

- **Amenity match before the location lookup** (a correlated, fenced `LATERAL` that the public-location lookup depends on). The view probes fell from 1,001 to 167, but the anti-join was re-planned to 1,501 RLS-checked probes. Main statement 133.59 → 120.26 ms (−10%). A first draft compiled an uncorrelated `FROM properties` inside the lateral (a 1,000 × 1,000 join); it was caught from the compiled SQL and fixed with `correlate(Property)` before any measurement. The change was reverted because it cannot provide the required headroom.
- **Price sorting:** every candidate's minimum active rent must be read through `room_configurations` RLS (2 calls per row). Early termination would need a rent-leading index, which is a new index. Hashed-subplan variants evaluate the same number of calls.
- **Location scenarios:** properties RLS plus the view's own check sets a floor of 2 calls per candidate.
- **Conclusion:** with query-only changes, the best achievable local main statements remain about 80–120 ms for six of the nine scenarios. At the observed PR-runner factor of 4.3–5.1×, that projects to about 400–690 ms. Reliable headroom below 500 ms is not achievable without changing how RLS evaluates owner eligibility.

### 12.4 Evidence for the database-level alternative (read-only emulation)

In a migration-owner `REPEATABLE READ, READ ONLY` transaction with `app.role=system`, the price workload was run as a count of approved properties with their minimum active rent. The same eligibility rule, the same rows and the same snapshot were used in both variants:

- per-row `dormiostay_is_eligible_owner` (today's call pattern): **139.02 ms**;
- eligibility evaluated once per statement as a hashed owner set: **2.02 ms**.

That is about a 70× reduction in the dominant cost. Nothing was created or altered. The proposal awaiting authorization is recorded in the handoff.

### 12.5 State, preservation and pending gates

- No repository source change is proposed in this cycle. All tracked files except this report are byte-identical to `7303edb`. The workflow, test, checker scripts, migrations, grants and readiness checklist are unchanged. The configuration still has 18 mandatory enforcement gates (16 PostgreSQL, 2 Redis) with 41 identities (36 + 5). `alembic heads` → `0008_public_property_locations (head)`. Full API verification was not rerun because no API file changed; §10.9 still applies.
- Diagnostic batch `90a5d2ec` (1,050 properties, 6 users, 5 host applications, 4 locations, 2 amenities, 1 institution and 1 category) was removed by ID with the guarded method from §9.4: a dry run first, then one transaction with a 3 s lock timeout, the audit ID set asserted unchanged and triggers left enabled. Post-cleanup content hashes of `properties`, `audit_logs` and `users` match the pre-work snapshot: 11 properties, 71 audit rows, 27 users, 19 locations, 10 categories, 11 amenities, 2 institutions, 0 T-24 users. `dormiostay` and `dormiostay_t03_test_t18` were not touched.
- Still pending: GitHub CI acceptance for T-24, hosted OPS-05 statistics maintenance and latency verification, the hosted `0008` migration and grant, public activation (`AUTH-02`), and the T-17/T-22 notification deferrals to T-31.

**T-24 FINAL PERFORMANCE CORRECTION BLOCKED** pending owner authorization for the database-level eligibility change described in the handoff.

## 13. Database-Level Eligibility Correction (migration `0009`, owner-authorized)

### 13.1 Authorization and checkpoint

Manish Kumar Baitha authorized:

- migration `0009`, with the necessary SELECT-policy and public-view adjustments;
- one helper function and its minimum `EXECUTE` grant to `dormiostay_app`;
- focused tests, CI sequencing, verification on `dormiostay_t03_test_t24`, and documentation;
- separately, the Node.js 24 GitHub Actions upgrades.

Staging, commits, pushes and merging were not authorized. The verified start state was main `073b488`, branch and open PR #43 at `7303edb`, the §12 report at `49a0676c…8cc`, and the database matching the §12.5 baseline.

### 13.2 Design (`apps/api/alembic/versions/0009_public_listing_owner_set.py`, `down_revision = "0008_public_property_locations"`)

- **New function `public.dormiostay_public_listing_owner_ids()`:** `RETURNS SETOF uuid`, `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog`, fully qualified references and no dynamic SQL. It returns active `owner` users with an approved host application who own at least one approved listing. That is the same rule as `dormiostay_lookup_owner_eligibility` under the same context gate as `dormiostay_is_eligible_owner` (`_PUBLIC_READER OR _SYSTEM`), evaluated as one join. `EXECUTE` is revoked from `PUBLIC`; the CI step and readiness checklist grant only `EXECUTE … TO dormiostay_app`.
- **Read-path edits:** `ALTER POLICY … USING` replaces only the public-branch term `dormiostay_is_eligible_owner(<owner>)` with `((<owner> IN (SELECT public.dormiostay_public_listing_owner_ids())) IS TRUE)`. This covers `properties_select`, `room_configurations_select`, `property_images_select`, `property_amenities_select`, and `public_property_locations` via `CREATE OR REPLACE VIEW … WITH (security_barrier=true)`. The view keeps the same seven columns, its owner and its ACL.
  - `IS TRUE` keeps the membership test a hashed SubPlan. Inside the view, a bare `IN` was flattened into a per-candidate semi-join (measured at about 65 ms SQL).
  - `owner_id` is `NOT NULL` and the set contains only `properties.owner_id` values, so `IN` never yields NULL.
  - Owner, admin and system branches, write policies (`properties_update`, child insert/update/delete), triggers, both scalar functions and all grants are unchanged.
- **Owner-only reader policies:** `listing_owner_set_reader … FOR SELECT TO CURRENT_USER USING (true)` on `properties`, `users` and `host_applications`, following the 0006 `location_projection_reader` precedent. On a host whose migration owner is subject to FORCE RLS, these keep the function's reads independent of the caller's context and prevent `properties_select` from recursing into the function. They apply only to the migration owner. The runtime role is not a member, and this is verified.
- **Downgrade:** restores the exact 0006/0008 predicates through the same helper builders, then drops the reader policies, then the function.
- **Design iteration (all measured):**
  - A first per-Owner version, which called the scalar function once per distinct Owner, cut calls on the benchmark (5 Owners) but grew to 5,094–6,226 calls (250–350 ms SQL) with about 566 listing Owners.
  - Replacing those calls with the single join removed the dependence on Owner count.
  - The query-only amenity change evaluated in §12.3 remains reverted; `property_repo.py` is byte-identical to `7303edb`.

### 13.3 Owner-ID enumeration decision

`dormiostay_app` already holds `SELECT` on every `properties` column, including `owner_id`. Per context:

- **guest, tenant, account, owner, admin with a valid identity:** the context can already read `owner_id` for every approved listing of an eligible Owner. The function returns exactly that set.
- **system context:** the context already reads all properties and users.
- **missing, malformed, unknown-role, guest-with-identity and system-with-identity contexts:** the context sees no properties, and the function returns no rows.
- **Owners without an approved listing (including eligible Owners with only drafts):** excluded.

`test_t24_03` asserts both properties in every context: the set never exceeds the Owner IDs that context can read, and listing-less eligible Owners are excluded. **No additional enumeration capability was introduced**, so no exposure approval was needed.

### 13.4 Execution-count evidence (actual installed migration)

Each request's exact captured SQL was replayed as `SET LOCAL ROLE dormiostay_app` (guest context) with `SET LOCAL track_functions='all'`, using in-transaction deltas of `pg_stat_xact_user_functions`. The fixture was the exact 1,050-listing benchmark seed with owner `ANALYZE`.

| Scenario | 0008 `is_eligible_owner` calls | 0009 scalar calls | 0009 owner-set builds |
| --- | ---: | ---: | ---: |
| default | 1,105 | 0 | 9 |
| exact / alias / fuzzy location | 2,110 | 0 | 9 |
| combined_rooms | 2,270 | 0 | 11 |
| amenities_all_of | 3,444 | 0 | 11 |
| price_asc / price_desc | 3,105 / 3,081 | 0 | 11 |
| distance | 2,090 | 0 | 9 |

The trivial context helper `dormiostay_current_user_id` showed identical counts at 0008 and 0009 (1–30). The rejected intermediate per-Owner design made 54–66 scalar calls on the same seed. `test_t24_03` asserts that every owner-set plan node has `loops ≤ 1`.

Main statements, `EXPLAIN (ANALYZE, BUFFERS)` as `dormiostay_app` in the guest `REPEATABLE READ, READ ONLY` transaction (0008 captured this cycle before the upgrade; 0009 re-captured on the final design):

| Scenario | 0008 | 0009 |
| --- | ---: | ---: |
| amenities_all_of | 132.24 ms | 11.10 ms |
| price_desc | 112.99 ms | 3.80 ms |
| exact_location | 82.22 ms | 12.23 ms |

### 13.5 Performance

Mandatory gate (`test_t24_02`, clean fixture, first measured request through the database-backed ASGI app, strict `< 500 ms`):

| Scenario | §11 baseline | 0009 first request | Statements | Matches |
| --- | ---: | ---: | ---: | ---: |
| default | 129.86 | 83.83 | 9 | 1,001 |
| exact_location | 121.70 | 26.65 | 10 | 1,000 |
| alias_match | 109.22 | 19.23 | 10 | 1,000 |
| fuzzy_match | 111.25 | 18.39 | 10 | 1,000 |
| combined_rooms | 127.09 | 20.84 | 9 | 100 |
| amenities_all_of | 158.48 | 20.69 | 10 | 167 |
| price_asc | 144.72 | 14.02 | 9 | 1,001 |
| price_desc | 173.50 | 13.27 | 9 | 1,001 |
| distance | 122.72 | 19.90 | 9 | 1,001 |

(All times in ms.) Every page held 12 items.

- **Diagnostic harness, final design, same seed:** 3 fresh-process rounds of a first request plus 5 warm requests. First request is the median over the 3 rounds.

  | Scenario | First | Warm median | Max | SQL median | Statements |
  | --- | ---: | ---: | ---: | ---: | ---: |
  | default (cold process) | 92.37 | 11.13 | 97.56 | 7.76 | 9 |
  | exact_location | 21.87 | 16.18 | 29.49 | 12.77 | 10 |
  | alias_match | 15.81 | 17.25 | 18.94 | 12.04 | 10 |
  | fuzzy_match | 18.24 | 20.04 | 25.11 | 12.14 | 10 |
  | combined_rooms | 29.02 | 22.57 | 74.40 | 13.70 | 9 |
  | amenities_all_of | 28.60 | 23.26 | 28.95 | 14.79 | 10 |
  | price_asc | 19.07 | 17.24 | 20.39 | 8.76 | 9 |
  | price_desc | 18.31 | 17.94 | 19.91 | 9.04 | 9 |
  | distance | 26.45 | 21.13 | 56.78 | 12.82 | 9 |

  All times are in ms. Totals and page sizes matched the gate. SQL medians are 7.8–14.8 ms, against 45.6–135.2 ms in §12.2.
- **Higher Owner diversity:** an extra 1,160 listings over 600 Owners: 400 with one listing, 100 with five, 30 suspended and 30 rejected Owners with approved listings, and 40 eligible Owners with drafts only. Together with the benchmark seed, that is about 1,900 public listings across about 566 listing Owners. Results: 0 scalar calls; SQL medians 15.6–21.7 ms; first requests 17.7–38.7 ms, plus 107.9 ms for the cold-process `default`. That is about 2,210 listings in total; owner-set builds stayed at 9 or 11 per request. `default` returned 1,901 = 1,001 + 900 eligible diverse listings, so ineligible and draft-only Owners were excluded.
- **Limits:** this is one Apple Silicon machine under Docker Desktop. No resource-limited runner was reproduced. At the §12.1 PR-runner factor of 4.3–5.1×, the largest non-cold first request would project to about 150 ms; this is a projection, not a guarantee. Fresh GitHub CI on the published revision is still required.

### 13.6 Security, equivalence and snapshot regressions

New mandatory identity `test_t24_03_public_listing_owner_set_security_and_equivalence` checks the following:

- **Catalog, read as `dormiostay_app`:**
  - the function's owner, `SECURITY DEFINER`, `STABLE`, `search_path`, `SETOF` and empty argument list;
  - `EXECUTE` held exactly by the owner and `dormiostay_app`, with no `PUBLIC` grant;
  - the three reader policies scoped `TO` the owner with `true`, and the runtime role not a member;
  - all four public SELECT policies and the view using the set and not the scalar function;
  - `security_barrier=true` and the seven view columns.
- **Old/new equivalence:** the preserved scalar function, evaluated in system context, is the oracle. Visibility through `properties`, `room_configurations`, `property_images`, `property_amenities` and the view matched the 0008 semantics for:
  - guest, tenant, owning Owner, unrelated Owner, rejected Owner, suspended Owner, admin and system (the view stays empty in system context, as in 0008);
  - missing, malformed, unknown-role, guest-with-identity and system-with-identity contexts, which all returned nothing.
- **Direct SQL:** the view exposes no `private_full_address`, `latitude` or `longitude`, and `property_locations` stays hidden from guests.
- **Snapshot:** an open `REPEATABLE READ, READ ONLY` guest transaction kept its snapshot across a committed Owner suspension, and the next transaction excluded the suspended Owner.
- **Lifecycle:** each transition matched the oracle and the guest view: reactivation, host-application rejection and re-approval, listing approval (which adds a previously listing-less Owner), listing suspension, and an availability change.
- **Plan:** owner-set nodes at `loops ≤ 1`, and no `dormiostay_is_eligible_owner` in the public read plan.

`test_t24_01`, covering privacy, sorting, pagination and the moderation/enrichment race, passed unchanged.

### 13.7 Migration round trip and preservation

- Downgrade to 0008 reproduced the full 0008 security catalog snapshot exactly: 67 policies, view definition and options, function definitions and ACLs, RLS/FORCE flags, indexes, trigger definitions and column grants. Re-upgrade reproduced the 0009 snapshot exactly.
- The final round trip ran with test fixtures present. It showed zero added or removed IDs in any table and byte-identical `properties` content.
- `alembic heads` → `0009_public_listing_owner_set (head)`. The database is retained at 0009 for review.

### 13.8 Inherited gates and CI registration (`.github/workflows/ci.yml`)

- **Migration-related edits:**
  - After the 0008 view grant, a new step runs `alembic upgrade 0009_public_listing_owner_set` and grants only `EXECUTE` on the new function, after asserting the CI owner identity.
  - A new step re-runs the T-17, T-18, T-20 and T-22 suites against 0009, each with its own fail-closed checker. Their staged 0007 runs are preserved.
  - The T-24 gate then runs at 0009.
- **Registration:** 22 mandatory enforcement gates (20 PostgreSQL, 2 Redis) and 42 distinct identities (37 + 5), all present in the 861-test collection. `T24_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`.
- **Locally against 0009:** `T18_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1` and `T20_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`.
- **T-17 and T-22 were not run locally.** They append immutable audit rows, and their 0009 evidence is pending CI.

### 13.9 Final API verification

- `ruff check .` → All checks passed. `ruff format --check .` → 139 files formatted. `mypy` → no issues in 139 files.
- `pytest -q` (offline) → `814 passed, 47 skipped, 83 warnings`. The extra skip is `test_t24_03` without PostgreSQL opt-in. 861 collected and 861 distinct.
- Runtime dependency parity 12/12; dependency files unchanged. Prettier passes on the workflow and the four edited documents. `git diff --check` is clean and the index is empty.
- Web and Mobile code is unchanged and was not rerun (retained: Web 210/24, Mobile 228/25).

### 13.10 Database residue (transparency)

Running T-18/T-20 locally invoked their admin Owner suspend/reactivate flows. That appended **3 immutable audit rows** (`owner.suspended` ×2, `owner.reactivated` ×1). The pre-run check had searched only for direct audit and submission usage, so it missed these flows. Under audit immutability those rows cannot be removed. Their 2 synthetic admin actors (FK-pinned) and the 2 synthetic target Owners were retained.

Every other row the test runs created (2,340 parent rows plus 8,341 cascaded child rows), and every diagnostic batch including the final re-measurement batch `2e1f6b9b`, was deleted by exact ID diff against a pre-run snapshot, in guarded transactions after dry runs. Final state:

- 11 properties, content hash `11d05dec…`, identical;
- all original 71 audit rows and 27 users byte-identical;
- 19 locations, 10 categories, 11 amenities, 2 institutions and 0 T-24 users;
- 74 audit rows and 31 users in total.

`dormiostay` and `dormiostay_t03_test_t18` were never connected to.

### 13.11 GitHub Actions compatibility (separate change in the same file)

Exactly six `uses:` lines changed: `actions/checkout@v4 → @v5` (api, web, mobile), `actions/setup-python@v5 → @v6` (api) and `actions/setup-node@v4 → @v5` (web, mobile). `astral-sh/setup-uv@v7` and all inputs, versions, cache settings, permissions, triggers and concurrency are unchanged. This is runtime compatibility only, not a performance fix.

### 13.12 Manifest and fingerprints (relative to `7303edb`)

8 paths: 7 payload paths below plus this report. `apps/api/app/` is byte-identical to `7303edb`. The fingerprint algorithm is the §9.8 one, with the report excluded.

| Change | Path | SHA-256 |
| --- | --- | --- |
| Modified | `.github/workflows/ci.yml` | `c7818a0582c8bbecf4da56fdbea134f03b3e5601530635b396ae629e7d5faafa` |
| Added | `apps/api/alembic/versions/0009_public_listing_owner_set.py` | `6c6b3a305c69d155ecd671e239751cbb7f91b20e0e8d3970366dced14a638ed4` |
| Modified | `apps/api/scripts/check_t06_pg_junit.py` | `b45d368c1824967260cd7a9131fddc56f36b9947424e0ce3475b2939069837da` |
| Modified | `apps/api/tests/integration/test_t24_property_search_postgres.py` | `4b4fb94b0cfab77494157c923d3fd4de2f47a4afc84be2236d03afb96cade3a7` |
| Modified | `docs/Operational Readiness Checklist.md` | `cc7de6007733a464f3af3e8097f59e7913ce34f7a1043cb114d5c402ef9ff72b` |
| Modified | `docs/Security and Access Document.md` | `f81314e88dc32b3dedaf02d2fc90e67360e0183225b00fd89f93dc68c15285c7` |
| Modified | `docs/Technical Architecture Document.md` | `ff1aa01f253bfc4c9c7f374f80063840a325f5f50bf7f9b25027cb7e02a9532c` |

**Correction payload SHA-256:** `271506f395537cd6765024dc33d35eb05a9c69674a6f2a17b09c46691fbf6e8b`

### 13.13 Remaining limitations and gates

- **FORCE RLS owner path:** the owner-only reader policies have not yet been exercised on a migration owner subject to FORCE RLS. Local and CI owners are superusers. Hosted verification under `DB-02`/`DB-06`/`DB-07` is mandatory.
- **GitHub CI:** fresh CI is required for all platforms on the published revision, including the new 0009 re-verification step and T-17/T-22 at 0009.
- **Hosted readiness:** the hosted `0008` and `0009` migrations and grants, OPS-05 (`ANALYZE` after bulk imports and hosted latency verification), and `AUTH-02` activation remain pending.
- **Notifications:** T-17/T-22 recipient notifications remain PENDING / NOT IMPLEMENTED, deferred to T-31 as release-blocking.

**T-24 DATABASE PERFORMANCE CORRECTION COMPLETE — READY FOR INDEPENDENT SECURITY REVIEW**

## 14. Independent migration review — acceptance blocked

### Checkpoint and decision

Live main was `073b4881d71d04a199dd84df2c08b9a55c038e46`. Local HEAD, the live feature branch and open, unmerged PR #43 were at `7303edba2c8b672f283a8ee54cbbe8059c5bf72d`. Migration 0009 is in the local candidate. All seven incoming payload hashes and the two supplied fingerprints reproduced.

The installed helper is a static, read-only SQL join with a fixed catalog search path. Its context check precedes disclosure logically. Active Owner, approved application and existence of an approved property are all required. The property Owner FK is non-null, the user PK is non-null and host applications are unique per Owner. Membership on this path is two-valued. The helper changes no identity settings and stores no results. Only the public eligibility expressions in the four existing SELECT policies and the seven-column barrier view changed. Owner management, admin and system branches, write policies, moderation triggers, audit protections and both scalar functions remain in place. The view uses the public coordinate columns governed by the existing opt-in constraint.

**Effective local access.** The helper and view belong to `dormiostay_local_admin`. The function ACL gives only its owner and `dormiostay_app` EXECUTE on the zero-argument signature. The runtime has only SELECT on the view. Neither ACL includes PUBLIC. The reader policies name only the migration owner. A catalog check over every role found no runtime membership in any other role. The runtime login has neither SUPERUSER nor BYPASSRLS. All seven affected base tables have FORCE RLS. Migration 0009 adds no table or schema grants.

**Owner enumeration.** In a fresh read-only transaction logged in directly as the runtime, the retained data supplied one distinct approved, scalar-eligible listing Owner. The helper matched that independent system-context scalar oracle for guest, tenant, account, owner, admin and system. Missing context, empty owner/account identity, malformed tenant identity, guest/system with identity, unknown role and worker returned the empty set. Every returned ID was also visible on a property in that caller context. Section 13.6 supplies the broader seeded listing and moderation cases. The SQL excludes a listing-less Owner through EXISTS. Section 13's test fixture B owns a draft, so its result alone does not demonstrate the zero-listing case. No private enumeration was found in the local owner model.

**Blocking owner rehearsal.** The only application-specific roles in the actual cluster are the superuser/BYPASSRLS migration owner and the restricted runtime. Neither can represent a distinct non-bypass migration owner under the current authorization. For SELECT, PostgreSQL combines the owner reader and the existing PUBLIC permissive policy with OR. There are no restrictive policies on the three sources. Under a forced owner the properties policy is still applicable and references the same helper that reads properties. A true reader predicate permits rows, but its presence alone does not demonstrate the nested plan and view complete successfully. The view checks base permissions as view owner and includes an explicit caller-context/eligibility filter. The existing scalar lookup uses function-local system context. Its evidence cannot establish the new join's behavior. Hosted owner attributes and memberships remain unverified.

**Minimum approval requested.** One rollback-only rehearsal on the existing T-24 database with a temporary NOLOGIN, NOSUPERUSER, NOBYPASSRLS role, temporary ownership of the affected relations, view and routines, corresponding owner-reader policy targets, and only schema rights needed for ownership. Exercise the helper, scalar, properties, children and view as runtime under bounded execution and confirm restoration after rollback. No new database or runtime membership is required.

### Performance, CI and preservation

- Fresh restricted-role EXPLAIN ANALYZE on the retained fixture exercised a combined properties, rooms, images, amenities and public-location read. Of ten owner-set ProjectSet nodes, four ran once and six ran zero times. The plan contained no scalar eligibility call. Section 13.4 records nine or eleven builds across the statements of the captured API requests. The higher-diversity diagnostic and the snapshot/lifecycle runs in sections 13.5–13.6 remain applicable. Search retains one REPEATABLE READ, READ ONLY transaction per request.
- The once-only final mandatory gate is pending the owner rehearsal and final candidate selection. There is no new benchmark or three-test PostgreSQL JUnit result in this review. The prior actual first-request timings, in ms, were default 83.83, exact location 26.65, alias 19.23, fuzzy 18.39, rooms 20.84, amenities 20.69, ascending price 14.02, descending price 13.27 and distance 19.90. All returned 12 items from the 1,050-listing benchmark. Section 13 records the earlier three-identity JUnit pass.
- Fresh collection had 861 distinct identities. The focused JUnit checker unit test passed, including missing/duplicate identity, skip, failure, error and invalid configuration cases. CI has 20 PostgreSQL and two Redis checker invocations for the previously recorded 37 + 5 distinct mandatory identities. T-17 historically runs at 0005. T-18, T-20 and T-22 run at 0007. CI then applies 0008 and the view SELECT grant, applies 0009 and the exact helper EXECUTE grant, and runs all four inherited suites with restricted credentials and separate checkers before T-24. The grant steps verify the disposable database, migration owner and session identity. T-17/T-22 at 0009 still require actual CI. Previous failed PR API job 150910578144 took 226 seconds, including 16 seconds for the four inherited suites. The 600-second API timeout has reasonable measured headroom.
- GitHub's release notes for [checkout v5](https://github.com/actions/checkout/releases/tag/v5.0.0), [setup-python v6](https://github.com/actions/setup-python/releases/tag/v6.0.0) and [setup-node v5](https://github.com/actions/setup-node/releases/tag/v5.0.0) require runner 2.327.1+ for Node 24. The workflow uses GitHub-hosted Ubuntu. Three checkout, one Python and two Node action references changed. Python 3.12, Node 24.21.0, explicit npm caching, setup-uv v7, workflow controls and dependency files are preserved. Actual candidate CI and warning resolution remain pending.
- Alembic reports a single 0009 head. Downgrade restores dependent policies and the view before dropping the reader policies and helper. Section 13.7 records the exact 67-policy round trip, catalog and data comparisons. No migration was replayed during review.
- The authorized container was healthy on 127.0.0.1:5433 after starting Docker Desktop. Read-only catalog and content checks covered every public table at 0009, including 11 properties, 74 audit rows, 31 users and 19 locations. Review database transactions were read-only and rolled back. No review fixtures were created. The retained immutable records and both worktree registrations were preserved. The frontend worktree registration was already marked prunable.
- Focused corrections qualify the migration commentary and security documentation about owner policies and describe execution per plan instance in Architecture §5.9. Executable migration SQL is unchanged. Hosted 0008/0009, DB-02/06/07, OPS-05, AUTH-02, and the T-31 notification deferrals remain pending as recorded in §13.13.

### Working manifest

Eight paths relative to the published feature head, comprising this report and the following seven payload paths. Section 9.8 defines the fingerprint format. The incoming report fingerprint was `2068112ab5b3ba38e94d0e6942984636464049be1d929e5110e502df988caa96`. The outgoing report fingerprint is computed separately in the handoff.

```text
c7818a0582c8bbecf4da56fdbea134f03b3e5601530635b396ae629e7d5faafa  .github/workflows/ci.yml
7ce74c2cc55f1e3249dff0624307bf40777c8fbb66ce2dc6d5a0e387608a890a  apps/api/alembic/versions/0009_public_listing_owner_set.py
b45d368c1824967260cd7a9131fddc56f36b9947424e0ce3475b2939069837da  apps/api/scripts/check_t06_pg_junit.py
4b4fb94b0cfab77494157c923d3fd4de2f47a4afc84be2236d03afb96cade3a7  apps/api/tests/integration/test_t24_property_search_postgres.py
cc7de6007733a464f3af3e8097f59e7913ce34f7a1043cb114d5c402ef9ff72b  docs/Operational Readiness Checklist.md
f85c5a4fbf4a70e37674a5c4689fc4ab44493fcc2a3d9023a01daf30f7030e8c  docs/Security and Access Document.md
25b3ace717e29f3138ef37f570ec7e7a464c0dab232fc77b65f258ef033642ac  docs/Technical Architecture Document.md
```

**Reviewed payload SHA-256** `7dfe63e6359c1438e97b721279854cc00d51eba9a449bb57d6934ff94a9d5dc9`

## 15. Final independent acceptance

**T-24 DATABASE PERFORMANCE CORRECTION INDEPENDENTLY APPROVED — READY FOR PUBLICATION AUTHORIZATION**

### Rollback-only rehearsal

Verified the eight incoming paths and the §14 payload and report hashes. The rehearsal used one connection to `127.0.0.1:5433/dormiostay_t03_test_t24` at revision `0009_public_listing_owner_set`. A read-only preflight assumption about a guest-visible room failed before temporary DDL. Inspection established that the guest sees zero rooms on the retained fixture. The subsequent ownership rehearsal used that baseline and exercised the positive system-visible rooms as well.

One transaction created `t24_review_2e078a9729fd` with NOLOGIN, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE and NOREPLICATION. Existing public schema USAGE sufficed. Ownership was transferred for four base tables (`properties`, `users`, `host_applications`, `property_locations`), the `public_property_locations` view and three functions (`dormiostay_public_listing_owner_ids()`, `dormiostay_is_eligible_owner(uuid)`, `dormiostay_lookup_owner_eligibility(uuid)`). The three `listing_owner_set_reader` policies and `location_projection_reader` were retargeted to the temporary owner. The runtime retained its original memberships and grants. All write-policy definitions matched the baseline during the rehearsal.

- Both owner and runtime reads used transaction-local session authorization, with `current_user = session_user` verified for each identity. The temporary owner had all six requested attributes and `row_security_active` returned true for each of the four tables. Under guest application context, the reader policies let the owner see 11 properties, 31 users and 10 host applications. The runtime saw zero base users and host applications in that context. It could execute the installed SECURITY DEFINER helper owned by the temporary role, had no membership in that role, and lacked schema CREATE.
- The runtime helper returned the one independently identified active, approved listing Owner. Six active, approved applicants had no approved listing and were excluded. The helper, properties, rooms, images, amenities, projected location rows and direct location rows matched all seven pre-transfer result sets in twelve contexts. Those covered guest, tenant, owning Owner, Admin, account and system, plus malformed tenant, guest/system with identity, worker, unknown role and Owner without identity. All invalid or unsupported listing contexts returned empty results. The scalar eligibility call also succeeded. The guest saw the public projection and zero private location rows. The view omitted private address and exact base-coordinate columns. Nested calls completed without recursion errors.
- The transaction ended with explicit ROLLBACK. The temporary role disappeared. Role attributes and memberships, schema and object privileges, relation owners, column grants, function definitions, policies, RLS/FORCE flags, view definitions and triggers matched the pre-run snapshot. All 23 public table identity/content maps also matched. Catalog snapshot SHA-256 was `4295ab6638817787dd56633e6427ff2d00528d1a5fa9a0dae7fee9577ca60c97`. The baseline row-map SHA-256 was `8f126a30ec9057a90000ab57ab9885dfa85496634d78ea70f302d5f07218a376`. Each map keys the SHA-256 of a row's JSONB representation by its primary key.

### Final mandatory gate

One independent run passed all three registered PostgreSQL identities for search/privacy/RLS, thousand-listing performance and owner-set security/equivalence. The actual JUnit checker returned `T24_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`. Pytest reported 3 passed in 2.22 s. The JUnit file SHA-256 was `78179e9a29d7c368b3b4c4a8fd811c1499a8ba05b0e1193c6ad0974fbd3cde27`.

The gate used the restricted runtime login, the separate guarded ANALYZE preparation, 1,050 benchmark listings and database-backed ASGI responses. Each scenario measured its first request and returned 12 items. All nine passed the strict 500 ms limit. There was no API warm-up or retry.

| Scenario | First request (ms) | SQL statements | Matches |
| --- | ---: | ---: | ---: |
| default | 56.07 | 9 | 1,001 |
| exact_location | 24.99 | 10 | 1,000 |
| alias_match | 18.97 | 10 | 1,000 |
| fuzzy_match | 19.02 | 10 | 1,000 |
| combined_rooms | 21.34 | 9 | 100 |
| amenities_all_of | 22.10 | 10 | 167 |
| price_asc | 14.63 | 9 | 1,001 |
| price_desc | 14.55 | 9 | 1,001 |
| distance | 19.79 | 9 | 1,001 |

Cleanup verified unchanged original rows and matched the new primary keys to test-specific names or parent identities before removing 5,286 test-owned rows. A fresh connection confirmed the identical catalog and complete original row maps, including all 74 audit rows, 31 users, 11 properties and 19 locations. The database remains at 0009.

Only Security §4.2 and Operational Readiness required updated rehearsal status. The §14 architecture and plan-instance evidence remain applicable. The 22 mandatory enforcement invocations and 42 distinct identities are preserved. Publication requires owner authorization. Fresh GitHub CI, including final-schema T-17 and T-22, remains outstanding. Hosted 0008/0009 migrations, exact grants and owner/role checks, OPS-05, AUTH-02 and the T-31 notification deferrals remain open.

### Final manifest

Relative to `7303edba2c8b672f283a8ee54cbbe8059c5bf72d`, seven payload files and this report comprise the eight-path candidate. The §9.8 algorithm excludes the report. Its separate SHA-256 is recorded in the handoff.

```text
c7818a0582c8bbecf4da56fdbea134f03b3e5601530635b396ae629e7d5faafa  .github/workflows/ci.yml
7ce74c2cc55f1e3249dff0624307bf40777c8fbb66ce2dc6d5a0e387608a890a  apps/api/alembic/versions/0009_public_listing_owner_set.py
b45d368c1824967260cd7a9131fddc56f36b9947424e0ce3475b2939069837da  apps/api/scripts/check_t06_pg_junit.py
4b4fb94b0cfab77494157c923d3fd4de2f47a4afc84be2236d03afb96cade3a7  apps/api/tests/integration/test_t24_property_search_postgres.py
9bc52ed72746215d687cca3d619a22505c51b44f3767b5dd447b3143afc67e97  docs/Operational Readiness Checklist.md
52dc2857057cdea6df7d1f9935da5674f4852e9a9f8422a77b9eea7b14749271  docs/Security and Access Document.md
25b3ace717e29f3138ef37f570ec7e7a464c0dab232fc77b65f258ef033642ac  docs/Technical Architecture Document.md
```

**Final payload SHA-256** `83b687379f1df60101e3b88625547b53eb815fa6b24b81ed01f82de0a5286fc9`


## 16. Historical post-publication closure

- **PR & merge:** T-24 merged via PR #43. Final correction commit `fae894f679737ceee19a0bb822114ed72acd37d5`, merge commit `756dff04d6b8919247596563423526ebfccd1617`.
- **GitHub Actions CI:** Push CI `49075136456`, PR CI `49075140652`, and Post-merge CI `49079057249` all passed across API, Web, and Mobile.
- **Mandatory gates:** All 22 mandatory enforcement gates and 42 distinct integration identities passed, including final-schema T-17, T-18, T-20, T-22, and T-24 PostgreSQL `3/3`. All nine strict performance assertions passed; zero Node.js 20 deprecation warnings were observed.
- **Historical published candidate fingerprints:** Payload SHA-256 `83b687379f1df60101e3b88625547b53eb815fa6b24b81ed01f82de0a5286fc9`; report SHA-256 `1fc27b1ec1826791505d19a96e90c518198752725bf03dae2eecea71f815623d` (belonging to the published `fae894f` candidate).
- **Hosted Render & readiness:** Health and readiness passed; public discovery remained correctly disabled (`404` / absent from OpenAPI); exact deployed SHA was unverified from read-only HTTP checks; static response CSP was absent. All hosted readiness blockers and T-31 notification deferrals remain preserved.
