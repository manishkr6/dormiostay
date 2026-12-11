# T-19 Verification Report — Geoapify Service and Address Autocomplete

## 1. Baseline & Branch
- **Verified `main` SHA:** `18bc092871897b75d94796eeb2a0083ea2d5f1fc` (T-18 PR #38 merged, CI #150/#151/#152 passed).
- **Feature branch:** `feat/t19-geoapify-service`
- **Alembic head:** `0006_properties` (no database migration required or added in T-19).
- **Dependencies:** No new runtime dependencies added (`httpx==0.28.1` and `redis==8.2.0` already pinned in both `apps/api/pyproject.toml` and `apps/api/requirements.txt`).

## 2. Reuse-First Analysis
- **COMPLETE (reused unchanged):** `app.core.errors.AppError`, `app.core.sentry.sanitize_event`, `app.api.deps.reject_ambiguous_credentials`, `app.core.permissions.require_user`, `httpx` (`0.28.1`), and `.env.example` (`GEOAPIFY_API_KEY`).
- **ADAPT:**
  - `apps/api/app/core/config.py`: added optional `geoapify_api_key` (`repr=False`, included in `_redact_secret_fields`), `geoapify_timeout_seconds`, `geoapify_country_filter`, `geoapify_proximity_bias`, `geoapify_lang`, `geoapify_autocomplete_limit`, and `geoapify_cache_ttl_seconds` (`86400`). Missing `GEOAPIFY_API_KEY` preserves API startup and `/healthz`/`/readyz`.
  - `apps/api/app/core/rate_limit.py`: added `RULE_GEO_AUTOCOMPLETE_USER` (`60/min` per authenticated user; stricter fallback `20/min`), `check_geo_autocomplete_rate_limit`, and `acquire_redis_client` delegating to `_acquire_redis_client`.
  - `apps/api/app/core/logging.py`: suppressed `httpx`/`httpcore` `INFO`/`DEBUG` request-URL logging so `?apiKey=` never appears in logs.
  - `apps/api/app/core/request_id.py`: forced `Cache-Control: no-store` on `/api/v1/geo/autocomplete` responses (including error paths).
  - `apps/api/app/main.py`: mounted `geo_router` under `/api/v1` inside `if resolved_settings.auth_endpoints_enabled:`.
  - `apps/api/scripts/check_t08_redis_junit.py` & `.github/workflows/ci.yml`: added `--suite t19` Redis cache + rate-limit mandatory CI gate (`15` total gates, `35` distinct identities).
  - `docs/Operational Readiness Checklist.md`: added T-19 hosted prerequisites while preserving all existing IDs and blockers.
- **MISSING (implemented):** `apps/api/app/schemas/geo.py`, `apps/api/app/services/geo_service.py`, `apps/api/app/api/v1/geo.py`, `apps/api/tests/unit/test_t19_geo_service.py`, `apps/api/tests/integration/test_t19_geo_redis.py`.
- **OUT OF SCOPE (preserved):** T-20 Cloudinary, T-21/T-21M property wizard UI, T-24 search, T-26/T-26M maps, road-distance routing.

## 3. Provider Contract & Official Documentation (Verified Dec 11, 2026)
- **Sources consulted (without live API calls):** Geoapify Geocoding, Address Autocomplete, Reverse Geocoding, and Attribution documentation (`apidocs.geoapify.com` / `geoapify.com`, verified Dec 11, 2026).
- **Endpoints & parameters reconciled with Frontend Spec Part D3:**
  - Autocomplete: `GET https://api.geoapify.com/v1/geocode/autocomplete` (`text`, `filter=countrycode:in`, `bias=proximity:88.61,27.33`, `limit=5`, `lang=en`, `apiKey`)
  - Forward geocode: `GET https://api.geoapify.com/v1/geocode/search` (`text`, `filter=countrycode:in`, `bias=proximity:88.61,27.33`, `limit=1`, `lang=en`, `apiKey`)
  - Reverse geocode: `GET https://api.geoapify.com/v1/geocode/reverse` (`lat`, `lon`, `limit=1`, `lang=en`, `apiKey`)
  - GeoJSON `FeatureCollection` `Point` coordinates are ordered `[longitude, latitude]`.
  - Caching is permitted to optimize performance; Free plan requires visible `Powered by Geoapify` and `© OpenStreetMap contributors` attribution in downstream UIs (T-21/T-26/T-26M).

## 4. API, Cache, Secret Protection & Distance Semantics
- **Shared endpoint:** `GET /api/v1/geo/autocomplete?text=` (authenticated via `require_user` supporting Web cookie & Native Bearer, rate-limited via `check_geo_autocomplete_rate_limit`, `Cache-Control: no-store`). Returns `404` and is absent from OpenAPI when `AUTH_ENDPOINTS_ENABLED=false`.
- **Typed manual-pin fallback errors:** `422 INVALID_GEO_QUERY` (`< 3` meaningful chars or `> 200`), `503 GEO_UNAVAILABLE` (missing key), `503 GEO_PROVIDER_AUTH_FAILED` (`401`/`403`), `503 GEO_QUOTA_EXCEEDED` (`429`), `502 GEO_PROVIDER_ERROR` (other `4xx`/`5xx`), `504 GEO_TIMEOUT`, `502 GEO_NETWORK_ERROR`, `502 GEO_INVALID_RESPONSE`.
- **24-hour Redis cache (`TTL = 86400s`):** Keys use `geo:v1:<op>:<sha256>` over normalized query/coordinates + `filter` + `bias` + `lang` + `limit` (no raw private addresses or `apiKey` in keys/logs). Malformed entries act as cache misses; Redis outages fall back to provider while rate limiting bounds requests; provider errors are never cached; empty results are cached to avoid repeated quota burn on unmatched queries.
- **Straight-line Haversine distance (`haversine_distance_km`):** Validates finite WGS84 coordinates, uses `EARTH_RADIUS_KM = 6371.0088`, clamps numerical boundaries, and is strictly straight-line distance in kilometres (never walking/road distance or travel time).

## 5. Verification Results & Astra Independent Corrections
- **Astra corrections preserved:**
  1. `_call_geoapify` raises sanitized `AppError` outside the `except` block (`__context__ is None`) and rejects upstream payloads containing `apiKey`, preventing credential-bearing URLs from leaking via exception chaining.
  2. `_call_geoapify` enforces an overall `asyncio.timeout(settings.geoapify_timeout_seconds)` around `client.stream(...)` + `aiter_bytes()` + `_MAX_RESULT_BYTES` so slow streaming responses cannot exceed the configured deadline.
  3. `check_geo_autocomplete_rate_limit` fails closed with `503 GEO_UNAVAILABLE` if `rate_limit_enabled=False`; `RequestIdMiddleware` enforces `Cache-Control: no-store` on `/api/v1/geo/autocomplete`.
  4. `tests/integration/test_t19_geo_redis.py` uses unique `uuid4()`-scoped keys, verifies stored JSON values and TTLs (`86385 <= ttl <= 86400`), and deletes only `owned_keys` (no `FLUSHDB`/`FLUSHALL`).
- `cd apps/api && uv run --no-sync ruff check .` → `All checks passed!`
- `cd apps/api && uv run --no-sync ruff format --check .` → `124 files already formatted`
- `cd apps/api && uv run --no-sync mypy` → `Success: no issues found in 124 source files`
- `cd apps/api && uv run --no-sync alembic heads` → `0006_properties (head)`
- Runtime dependency parity (`pyproject.toml` vs `requirements.txt`): `12/12` pins matched (`PIN_PARITY_MISSING: []`).
- `cd apps/api && uv run --no-sync pytest -q` → `799 passed, 40 skipped, 79 warnings` (`839` collected unique node IDs; `tests/unit/test_t19_geo_service.py`: `5 passed`).
- **Authorized Temporary Real Redis Integration (`dormiostay-t19-review`, `redis://127.0.0.1:6379/15`):**
  - `T08_REDIS_TEST=1 REDIS_URL=redis://127.0.0.1:6379/15 uv run --no-sync pytest tests/integration/test_t19_geo_redis.py -v --junitxml=/tmp/t19-redis-junit.xml` → `1 passed in 0.27s`
  - `T08_REDIS_TEST=1 REDIS_URL=redis://127.0.0.1:6379/15 uv run --no-sync python scripts/check_t08_redis_junit.py --suite t19 /tmp/t19-redis-junit.xml` → `T19_REDIS_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - Sentinel key `t19:review:sentinel` (`preserve-me`) survived T-19 integration execution with all test-owned keys deleted (`KEYS '*'` returned only `t19:review:sentinel`).
  - `T08_REDIS_TEST=1 REDIS_URL=redis://127.0.0.1:6379/15 uv run --no-sync pytest tests/integration/test_t08_rate_limit_redis.py -v --junitxml=/tmp/t08-redis-junit.xml` → `4 passed in 3.55s` (`T08_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`)
  - Temporary container stopped and removed (`docker stop dormiostay-t19-review`); pre-existing `dormiostay-postgres-1`, `dormiostay-redis-1` (port 6380), images, and volumes preserved.
- `npm run format:check` & `git diff --check` → passed; Git index empty.
- **Retained Unaffected Platforms (from `18bc092871897b75d94796eeb2a0083ea2d5f1fc`):** Web `184 passed` (`19` files), Mobile `228 passed` (`25` suites).
- **Mandatory CI Gates & Identities:** `15` mandatory enforcement gates, `35` distinct mandatory integration identities.

## 6. Candidate File Manifest (14 files: 8 modified, 6 added)
- **Modified (8):** `.github/workflows/ci.yml`, `apps/api/app/core/config.py`, `apps/api/app/core/logging.py`, `apps/api/app/core/rate_limit.py`, `apps/api/app/core/request_id.py`, `apps/api/app/main.py`, `apps/api/scripts/check_t08_redis_junit.py`, `docs/Operational Readiness Checklist.md`.
- **Added (6):** `apps/api/app/api/v1/geo.py`, `apps/api/app/schemas/geo.py`, `apps/api/app/services/geo_service.py`, `apps/api/tests/integration/test_t19_geo_redis.py`, `apps/api/tests/unit/test_t19_geo_service.py`, `docs/T-19 Verification Report.md`.

## 7. Final independent acceptance

**T-19 INDEPENDENT ACCEPTANCE APPROVED — READY FOR PUBLICATION AUTHORIZATION**

Remote main, local origin/main and the feature branch HEAD all resolved to `18bc092871897b75d94796eeb2a0083ea2d5f1fc`. The reviewed candidate is the unpublished working-tree delta listed in §6. The index is empty and the unrelated untracked Finder Icon artifact is outside the manifest.

- **Provider and privacy.** The shared route authenticates and rate-limits before lookup. The service uses HTTPS, disallows redirects, projects allowlisted suggestion fields and raises sanitized transport errors outside the provider exception handler. Tests cover Web and native credentials, denied credentials, typed manual-pin errors, the provider deadline, safe log/Sentry output and no-store headers. Neither the route nor the service reads stored property locations. T-18 projection, RLS and exact-pin opt-in paths are untouched.
- **Final corrections.** The previous size check ran after HTTPX content decoding. The service now requests identity encoding and rejects an encoded success response before reading its body. Tests cover that early rejection and an otherwise valid identity response above 256 KiB. A nested provider field named `apiKey` now also triggers rejection even in discarded metadata. The existing projected-string check still rejects an echoed secret. Rejected results bypass cache writes.
- **Cache and distance.** Mock requests verify the India filter, Gangtok bias, forward search, reverse coordinate order and a single autocomplete provider call across equivalent queries. The Haversine helper documents straight-line kilometres and has numeric coverage including antimeridian and antipodal cases. T-19 introduces no client distance display.
- **Redis.** The completed disposable run in §5 establishes three independently read cache values and installed expirations of 86,385–86,400 seconds. Request 61 returned 429, its Redis counter was 61 with a positive TTL of at most 60 seconds, and a second user's counter was 1. UUID-scoped cleanup preserved the sentinel. T-08 separately exercised actual rate-window expiry and recovery. The 24-hour cache expiry was inspected through Redis TTL. The final provider guards do not change Redis operations or the integration fixture's valid unencoded payload.
- **Startup.** The ASGI lifespan test starts the app without a Geoapify key and verifies health, readiness, a 404 for autocomplete and its absence from a successful OpenAPI document containing the health route. Startup and readiness database probes are stubbed in this test. Authenticated requests with rate limiting disabled receive a typed 503 with no-store.
- **Collection and CI registration.** Collection yielded 839 node IDs and 839 distinct values. A source scan found no repeated test definitions in a module or class. The 15 CI pytest/checker pairs select the expected modules and matching XML paths, and all 35 mandatory identities occur in collection. T-19 registers `tests.integration.test_t19_geo_redis.test_t19_redis_01_geo_cache_ttl_and_rate_limit[asyncio]` with Redis opt-in and disposable database 15. Checker tests include missing and duplicate identities, skips, failures, errors, malformed XML, inconsistent totals and nested evidence.
- **Final runs.** The T-19 unit module and T-08 Redis checker module passed together (20 passed, 4 deprecation warnings). Configured mypy passed for 124 files. Ruff lint and formatting passed. The full API, Web, Mobile and real Redis counts in §5 are retained earlier evidence. Final review used focused checks.
- **Publication and release.** Owner authorization, CI on the final PR revision, merge and post-merge CI remain pending. OPS-06 hosted key configuration, controlled provider smoke, hosted TLS Redis checks and applicable staging evidence remain open. The operational checklist retains the T-15 catalog HTTP 500, hosted Neon migrations and grants, T-18 location privacy checks, T-31 notifications, six spoken accessibility blockers, R2 privacy, retention and DPDP work, disabled hosted authentication and live email, and deferred premium UI refinement.
