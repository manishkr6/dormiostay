# T-07 Verification Report — Selective CSRF & Origin Protection Integration

**Date:** 2026-12-02 (Asia/Kolkata)
**Ticket:** T-07 · CSRF and origin protection
**Integration Branch:** `feat/t07-csrf-integration` (PR #12, commit `75f6dc136ac2cca997c643ad1f3f5aaa00735ce0`)
**Integration Baseline (`origin/main`):** `d63fac30c2df02f96e8b6bc415bdd02941f21443` (PR #10: `4fa52d9cae3e7793f07291df4cdc6ea40f5f6c5d`, PR #11)
**Implementation Merge SHA:** `afbe0f80343d31ebf89c43f0e008994ba3b142b7`
**Reused Source Revision:** `feature/t07-csrf-origin-protection` (`4bb99f6`)
**Overall Status:** **T-07 COMPLETE — MANDATORY CI, RECOVERY DEPLOYMENT, AND STAGING VERIFIED (PUBLIC AUTH DISABLED)**

> [!CAUTION]
> **Public Authentication Activation Notice:**
> `AUTH_ENDPOINTS_ENABLED` remains `false` in staging (`render.yaml`, `.env.example`) and defaults to `False` in `Settings`.
> Public activation requires a separate approved release gate covering all applicable controls:
> 1. HTTPS and trusted proxy handling.
> 2. CSRF and exact Origin protection (T-07 — implemented, PostgreSQL CI passed, staging deployed).
> 3. Native pre-authentication protections (T-07 — implemented, PostgreSQL CI passed, staging deployed).
> 4. Effective rate limiting and degraded Redis behaviour (T-08).
> 5. Least-privilege database grants for `dormiostay_app`.
> 6. Applicable RLS and role isolation (T-12).
> 7. Durable account lifecycle revocation.
> 8. Native credential storage lifecycle (T-14M).
> 9. Credential-safe logs and telemetry.
> 10. Email verification and password-reset contracts wherever offered (T-10/T-11).
> 11. Separate Web Admin MFA boundary (T-13).

---

## 1. Mandatory Reference Documents & Verified Sections

1. **Feature Ticket List** ([Feature Ticket List.md](file:///Users/manish/Desktop/dormiostay/docs/Feature%20Ticket%20List.md)): Global Context block and complete T-07 ticket (`### T-07 · CSRF and origin protection`).
2. **Security and Access Document** ([Security and Access Document.md](file:///Users/manish/Desktop/dormiostay/docs/Security%20and%20Access%20Document.md)): Sections 2.2, 2.2.1, 2.2.2, and Section 2.6 CSRF defense row.
3. **Frontend Specification Document** ([Frontend Specification Document.md](file:///Users/manish/Desktop/dormiostay/docs/Frontend%20Specification%20Document.md)): Part D, Section D1 (`Internal API conventions`).
4. **Technical Architecture Document** ([Technical Architecture Document.md](file:///Users/manish/Desktop/dormiostay/docs/Technical%20Architecture%20Document.md)): Sections 3, 4.1, 6.1, and 7.
5. **Product Requirements Document (v1 MVP)** ([Product Requirements Document (v1 MVP).md](file:///Users/manish/Desktop/dormiostay/docs/Product%20Requirements%20Document%20%28v1%20MVP%29.md)): Sections 1.1, 5.2, and 6.1.

No material conflicts were found across the repository reference documents; all five reference documents remain unmodified.

---

## 2. CSRF Wire Format, Signing Inputs, Response Schema & Cookie Contract

- **Response Schema (`CsrfResponse` in [auth.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/schemas/auth.py)):**
  - `GET /api/v1/auth/csrf` returns `{"token": "<csrf_token>"}` with `Cache-Control: no-store, no-cache, must-revalidate` and `Pragma: no-cache`.
- **Token Wire Formats & Domains ([csrf.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/csrf.py)):**
  - **Anonymous Bootstrap Token:** `anon.<issued_at>.<nonce>.<signature>`
    - Signing input: `anon:<anon_context>:<issued_at>:<nonce>` (HMAC-SHA-256)
    - Field rules: canonical decimal UTC epoch `<issued_at>` (`1 <= len <= 15`, ASCII digits, no sign/leading zeros/underscores), 16-char lowercase hex `<nonce>`, 64-char lowercase hex `<signature>`, bound to 32-char lowercase hex `<anon_context>`.
  - **Session-Bound Token:** `sess.<issued_at>.<nonce>.<signature>`
    - Signing input: `sess:<session_token_hash>:<issued_at>:<nonce>` (HMAC-SHA-256)
    - Field rules: canonical `<issued_at>` (`1 <= len <= 15`), 16-char lowercase hex `<nonce>`, 64-char lowercase hex `<signature>`, bound to server `user_sessions.token_hash`.
  - **Expiry / Future Tolerance:** Rejects `now - issued_at > csrf_token_expire_seconds` (`CSRF_TOKEN_EXPIRED`) and `issued_at - now > 60` (`CSRF_TOKEN_INVALID`).
- **Cookie Attributes & Stale-Cookie Recovery Policy:**
  - `dormiostay_csrf_anon` (`csrf_anon_cookie_name`, distinct from `session_cookie_name`): `HttpOnly=True`, `SameSite=Lax`, `Path=/`, `Max-Age=csrf_token_expire_seconds` (default `3600`), `Secure=True` when `is_production` or `app_env != "development"` (host-only, no `Domain` attribute).
  - **Stale-cookie recovery:** `STALE_SESSION_ERROR_CODES` is strictly restricted to `{"SESSION_INVALID", "SESSION_REVOKED", "SESSION_EXPIRED"}`. `ACCOUNT_DISABLED`, `FORBIDDEN_ROLE`, and infrastructure/`verify_runtime_role` errors propagate cleanly without anonymous recovery.
  - Stale-cookie `GET /api/v1/auth/csrf` and `POST /api/v1/auth/signup` responses intentionally emit **no** `Set-Cookie` deletion header for `dormiostay_session`, preventing delayed responses from deleting a newer login's session cookie; a fresh `POST /auth/login` overwrites the stale cookie, and explicit `POST /auth/logout` deletes it.
- **Startup Configuration Contract ([config.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/config.py)):**
  - `csrf_anon_cookie_name` must be distinct from `session_cookie_name`.
  - When `AUTH_ENDPOINTS_ENABLED=true`: `csrf_protection_enabled` must be `True`, and `CSRF_SECRET` (`csrf_secret_key`) must be explicitly provided with `>= 32` characters and `>= 8` distinct characters (no `DATABASE_URL` fallback).
  - When `AUTH_ENDPOINTS_ENABLED=false` (staging default): startup succeeds with blank `CSRF_SECRET`, and `/api/v1/auth/*` (including `/api/v1/auth/csrf`) is omitted from OpenAPI and returns `404`.

---

## 3. Original T-07 Acceptance Traceability Matrix

| Acceptance Requirement | Implementation | Verified Test Evidence |
| :--- | :--- | :--- |
| Cookie-authenticated writes require session-bound `X-CSRF-Token` + exact `FRONTEND_ORIGIN` (`403` otherwise) | `verify_csrf`, `verify_web_origin`, `verify_session_csrf_token` ([csrf.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/csrf.py)) | `test_t07_authenticated_browser_csrf_and_rotation_isolation`, `test_t07_rejected_csrf_does_not_extend_session_or_touch_state`, `test_t07_origin_boundaries` (12 cases), `test_t07_multiple_origin_headers_and_rotated_session_csrf_rejected` |
| Anonymous CSRF bootstrap for Web signup/login/anonymous writes before session exists | `get_csrf` ([auth.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/api/v1/auth.py)), `generate_anonymous_csrf_token` ([csrf.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/csrf.py)) | `test_t07_anonymous_bootstrap_signup_login_and_context_binding`, `test_t07_anonymous_token_missing_malformed_tampered_expired`, `test_t07_stale_responses_cannot_delete_newer_session_cookie` |
| Only successfully validated, cookie-free native Bearer requests exempt from browser CSRF | `verify_csrf` ([csrf.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/csrf.py)), `extract_session_credential` ([deps.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/api/deps.py)) | `test_t07_native_bearer_exemption_and_denials`, `test_t07_native_bearer_requires_https_on_me_and_logout` |
| Native pre-auth uses explicit native mode, exact JSON, non-safelisted header, HTTPS, no cookie, no browser `Origin` | `verify_csrf` ([csrf.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/csrf.py)), `login`/`signup` ([auth.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/api/v1/auth.py)) | `test_t07_native_preauth_and_browser_spoofing_protection`, `test_t07_unambiguous_native_transport_and_media_type` |
| Exact Web CORS allowlist preserved with CSRF/client headers | `CORSMiddleware` ([main.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/main.py)) | `test_t07_cookie_attributes_and_cors_preflight` |
| `GET` requests unaffected by browser CSRF | `SAFE_METHODS` in `verify_csrf` ([csrf.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/csrf.py)) | `test_web_cookie_me_success_path` ([test_t06_auth.py](file:///Users/manish/Desktop/dormiostay/apps/api/tests/unit/test_t06_auth.py)) |
| Web API client CSRF integration, generation isolation & waiter cancellation | `bootstrapCsrf`, `clearCsrfToken`, `request` ([api-client.ts](file:///Users/manish/Desktop/dormiostay/apps/web/src/lib/api-client.ts)) | `api-client.test.tsx` (43 tests) |

---

## 4. Resolution of Astra's Seven Remaining Mandatory Correction Groups

1. **Prevent stale responses deleting newer session cookies:** Removed `response.delete_cookie` from stale-cookie recovery in `get_csrf()` and `signup()`, and removed `clear_stale_session_cookie` from `verify_csrf()` ([auth.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/api/v1/auth.py), [csrf.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/csrf.py)). Verified in `test_t07_stale_responses_cannot_delete_newer_session_cookie` (both completion orders against a shared `httpx.Cookies` jar).
2. **Narrow stale-session recovery classifications:** Restricted `STALE_SESSION_ERROR_CODES` to `{"SESSION_INVALID", "SESSION_REVOKED", "SESSION_EXPIRED"}` ([csrf.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/csrf.py)). Verified in `test_t07_narrow_stale_recovery_and_runtime_role_failure` (including `ACCOUNT_DISABLED`, `FORBIDDEN_ROLE`, and actual `verify_runtime_role` failure inside `verified_transaction`).
3. **Bound malformed timestamp parsing:** Bounded `_is_canonical_timestamp()` to `1 <= len(value) <= 15` before `int()` conversion ([csrf.py](file:///Users/manish/Desktop/dormiostay/apps/api/app/core/csrf.py)). Verified in `test_t07_bounded_timestamp_and_exact_clock_boundaries` (5000-digit/16-digit timestamps and deterministic fixed-clock lifetime/skew boundaries).
4. **Complete Web bootstrap concurrency safety (Races A, B, C & Unscoped 403s):**
   - *Race A:* `request()` re-checks `acquired.generation === csrfGeneration` immediately before `fetch` dispatch and throws `CSRF_STALE` without dispatching or replaying. Covered in both old-first (`blocks Race A final mutation dispatch generation guard across normal CSRF-enabled transitions`, negative-verified) and fresh-first (`blocks Race A fresh-first completion order across normal CSRF-enabled transition with waiting protected mutation`) completion orders.
   - *Race B & Unscoped 403s:* Every `request()` initializes `let requestCsrfGeneration = csrfGeneration` at invocation (even when `csrf=false` or `GET`), and `403 CSRF_TOKEN_*` cache invalidation requires `requestCsrfGeneration === csrfGeneration`. Covered separately for ordinary CSRF-enabled protected mutations (`prevents delayed 403 from ordinary CSRF-enabled protected mutation from invalidating newer session token`) and `csrf=false` requests (`preserves Race B and prevents delayed unscoped csrf=false 403 from invalidating newer context`).
   - *Race C:* `InflightBootstrap` tracks `detached` and checks `isBootstrapEntryActive(entry, myGeneration)` (`inflightBootstrap === entry && csrfGeneration === generation && !entry.detached && !entry.controller.signal.aborted`) before publishing. Verified with complete response-processing synchronization in `blocks Race C detached bootstrap publication after replacement with complete response processing` (and negative-verified by temporarily disabling the guard).
5. **Mandatory T-07 PostgreSQL CI enforcement:** Extended [check_t06_pg_junit.py](file:///Users/manish/Desktop/dormiostay/apps/api/scripts/check_t06_pg_junit.py) with `EXPECTED_T07_POSTGRES_TESTS`, `validate_t07_pg_junit()`, duplicate-case rejection, and `--suite t07` CLI mode, wired into [.github/workflows/ci.yml](file:///Users/manish/Desktop/dormiostay/.github/workflows/ci.yml) alongside the preserved 7 T-06 identities. Verified in `test_t07_pg_junit_ci_enforcement` (expected success output: `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`).
6. **Verify runtime role before PostgreSQL fixture writes:** Updated [test_t07_csrf_postgres.py](file:///Users/manish/Desktop/dormiostay/apps/api/tests/integration/test_t07_csrf_postgres.py) seed inserts to execute inside `verified_transaction(factory)` (running `verify_runtime_role` before the first `INSERT`). Verified in `test_t07_pg_fixture_rejects_unsafe_role_before_seed_writes`.
7. **Accurate documentation and test traceability:** Replaced all nonexistent test names, updated counts, stale-cookie policy, Web concurrency guarantees, and PostgreSQL CI enforcement details in this report.

---

## 5. Observed Verification Results

| Check / Suite | Scope | Result | Notes |
| :--- | :--- | :--- | :--- |
| Backend Lint (`ruff check .`) | `apps/api` | **PASS** | 0 errors |
| Backend Format (`ruff format --check .`) | `apps/api` | **PASS** | 54 files already formatted |
| Backend Types (`mypy`) | `apps/api` | **PASS** | 0 issues across 49 source files |
| Backend Targeted Auth + CSRF (`pytest tests/unit/test_t07_csrf.py tests/unit/test_t06_auth.py -q`) | T-06 + T-07 | **PASS** | **104 passed** (72 T-06 + 32 T-07), 0 failed |
| Backend PostgreSQL Collection (`pytest --collect-only -q tests/integration/test_t06_auth_postgres.py tests/integration/test_t07_csrf_postgres.py`) | T-06 + T-07 PG | **PASS** | **8 collected** (7 T-06 + `test_pg_t07_rejected_csrf_preserves_activity_and_expired_revokes[asyncio]`) |
| Backend Full Suite (`pytest -q`) | `apps/api` | **PASS** | **595 passed, 13 skipped** (0 failed); skipped = 4 `test_database.py` + 7 `test_t06_auth_postgres.py` + 1 `test_t07_csrf_postgres.py` + 1 `test_gate4_grant_guard.py` |
| Web Lint (`npm run lint`) | `apps/web` | **PASS** | 0 warnings |
| Web Format (`npm run format:check`) | Repo | **PASS** | Clean |
| Web Types (`npm run typecheck`) | `apps/web` | **PASS** | Clean |
| Web Tests (`npm test`) | `apps/web` | **PASS** | **13 files, 132 tests passed** (43 in `api-client.test.tsx`) |
| Web Build (`npm run build`) | `apps/web` | **PASS** | `tsc --noEmit` + `vite build` succeeded |
| Mobile Compatibility (`apps/mobile`, unchanged) | `apps/mobile` | **PRESERVED** | 132 tests + Expo config checks previously verified; no mobile source changes |
| PostgreSQL Integration (`test_t06_auth_postgres.py`, `test_t07_csrf_postgres.py`) | Disposable Postgres 16 (`dormiostay_app`) | **PASS (CI)** | PR #12 CI (`46908457822`, job `143557011960`) & Post-Merge CI (`46909141314`, job `143559480336`): 7/7 T-06 (`T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`) + 1/1 T-07 (`T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`) |
| Native Device Auth/CSRF Flows | Physical/EAS / SecureStore | **NOT RUN / DEFERRED** | Deferred to T-14M |

---

## 6. Publication, CI, Render Recovery & Staging Verification

### GitHub Publication & CI
- **Implementation Commit:** `75f6dc136ac2cca997c643ad1f3f5aaa00735ce0` (`feat/t07-csrf-integration`, 17 paths)
- **PR #12:** https://github.com/manishkr6/dormiostay/pull/12 — merged to `main` at `afbe0f80343d31ebf89c43f0e008994ba3b142b7`
- **PR CI (`46908457822`):** `api` (`143557011960`), `web` (`143557011171`), `mobile` (`143557011852`) — all **success**
- **Branch Push CI (`46908169496`):** `api` (`143555982390`), `web` (`143555982785`), `mobile` (`143555981972`) — all **success**
- **Post-Merge CI (`46909141314` on `afbe0f80343d31ebf89c43f0e008994ba3b142b7`):** `api` (`143559480336`), `web` (`143559480591`), `mobile` (`143559479650`) — all **success**
- **Mandatory PostgreSQL 16 Tests Passed in CI:**
  - T-06 (7/7): `test_pg_01_04_concurrent_signup_and_23505_diagnostics[asyncio]`, `test_pg_05_08_fk_23503_rollback_and_unrelated_constraint[asyncio]`, `test_pg_09_10_types_digest_and_pinned_connection[asyncio]`, `test_pg_11_real_commit_failure_at_http_boundary[asyncio]`, `test_pg_12_13_durable_failures_and_expiry_boundaries[asyncio]`, `test_pg_14_16_18_rotation_concurrency_and_non_revival[asyncio]`, `test_pg_17_pooled_connection_identity_no_leak_before_reinit[asyncio]` → `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`
  - T-07 (1/1): `test_pg_t07_rejected_csrf_preserves_activity_and_expired_revokes[asyncio]` → `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`

### Render Deployment & Recovery Evidence
- **Render Web (`srv-dc7en2rm8hqs738083mg`):** `dep-dc834mk0916s739vr9og` — **`live`** at `afbe0f80343d31ebf89c43f0e008994ba3b142b7` (`2026-12-02T14:59:38Z` → `15:00:24Z`).
- **Original Failed Render API Deploy (`srv-dc7enprm8hqs73809tlg`):** `dep-dc834mk0916s739vr9r0` (`update_failed`, `2026-12-02T14:59:38Z` → `15:00:50Z`). Startup timed out after `5.008s` (`15:00:42.338Z` → `15:00:47.346Z`) and `5.007s` (`15:01:08.644Z` → `15:01:13.651Z`) in `lifespan()` against `DATABASE_CONNECT_TIMEOUT_SECONDS=5.0` (exiting with status `3`; likely Neon serverless cold-start latency, though not conclusively proven by upstream DB telemetry). Healthy T-06 fallback `dep-dc7sfuijnfac73apbqo0` (`4fa52d9`) remained live.
- **Controlled Recovery Render API Deploy (`srv-dc7enprm8hqs73809tlg`):** `dep-dc839ggm7kps73fhanb0` at `afbe0f80343d31ebf89c43f0e008994ba3b142b7` (`2026-12-02T15:09:55Z` → `15:11:03Z`) — **`live`** (`Your service is live` at `15:11:04Z`), with no source or timeout changes.

### Non-Mutating Staging Smoke Tests (Observed Live at `afbe0f80343d31ebf89c43f0e008994ba3b142b7`)
- **Web Root (`https://dormiostay-web.onrender.com/`):** `200`, welcome HTML served, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.
- **Direct & Proxied Health/Readiness:** `/healthz`, `/readyz`, `/api/v1/healthz`, `/api/v1/readyz` (direct) and `/api/v1/healthz`, `/api/v1/readyz` (proxied) all `200` (`{"status":"ok"}` / `{"status":"ready"}`).
- **Unknown API Route:** Direct and proxied `/api/v1/does-not-exist` → `404` `NOT_FOUND`.
- **Disabled Authentication & OpenAPI:** `/openapi.json` → `200` (`auth_paths=[]`); direct & proxied `GET /api/v1/auth/csrf`, `GET /api/v1/auth/me`, `POST /api/v1/auth/signup`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout` all `404` `NOT_FOUND`.
- **CORS:** Trusted `https://dormiostay-web.onrender.com` `OPTIONS` with `X-CSRF-Token, X-Client-Type, Content-Type` → `200` (`Access-Control-Allow-Origin: https://dormiostay-web.onrender.com`, `Access-Control-Allow-Headers` includes `X-CSRF-Token` and `X-Client-Type`); untrusted `https://evil.example.com` → `400` (`Access-Control-Allow-Origin: None`).

---

## 7. Implementation Manifest & Future Obligations

**Implementation Commit (`75f6dc136ac2cca997c643ad1f3f5aaa00735ce0`, merged at `afbe0f80343d31ebf89c43f0e008994ba3b142b7`):**
- `.env.example`
- `.github/workflows/ci.yml`
- `apps/api/app/api/deps.py`
- `apps/api/app/api/v1/auth.py`
- `apps/api/app/core/config.py`
- `apps/api/app/core/csrf.py` (new)
- `apps/api/app/main.py`
- `apps/api/app/schemas/auth.py`
- `apps/api/app/services/auth_service.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/api/tests/integration/test_t06_auth_postgres.py`
- `apps/api/tests/integration/test_t07_csrf_postgres.py` (new)
- `apps/api/tests/unit/test_t06_auth.py`
- `apps/api/tests/unit/test_t07_csrf.py` (new)
- `apps/web/src/lib/api-client.ts`
- `apps/web/src/lib/api-client.test.tsx`
- `docs/T-07 Verification Report.md` (new)

**Future-Route Obligations:**
1. All future mutating routes handling browser cookie sessions MUST enforce `verify_csrf`.
2. Future provider webhooks (e.g., Brevo in T-09) must enforce explicit provider signature/secret verification rather than path-prefix exemptions.
3. Native device auth/CSRF flows remain deferred to T-14M; `AUTH_ENDPOINTS_ENABLED` must remain `false` until T-08 through T-13/T-14M release-gate prerequisites are satisfied.
