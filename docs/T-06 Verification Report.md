# T-06 Verification Report — Selective Authentication Integration & Security Hardening

**Date:** 2026-12-02 (Asia/Kolkata)
**Ticket:** T-06 · Signup, login, logout and current user
**Integration Branch:** `feat/t06-auth-integration` (PR #10, head `2df49c2`)
**Integration Baseline (`origin/main`):** `f6f428edd39c9307cc2b245ede7deb916e8123fa`
**Merged `main` SHA (PR #10):** `4fa52d9cae3e7793f07291df4cdc6ea40f5f6c5d`
**Reused Source Revision:** `feature/t06-authentication` (`b345b98`)
**Overall Status:** **T-06 COMPLETE — MANDATORY POSTGRESQL CI, MERGE, AND LIVE STAGING VERIFIED (PUBLIC AUTH DISABLED)**

> [!CAUTION]
> **Public Authentication Activation Notice:**
> `AUTH_ENDPOINTS_ENABLED` remains `false` in staging (`render.yaml`, `.env.example`) and defaults to `False` in `Settings`.
> Public activation requires a separate approved release gate covering all applicable controls:
> 1. HTTPS and trusted proxy handling.
> 2. CSRF and exact Origin protection (T-07).
> 3. Native pre-authentication protections (T-07).
> 4. Effective rate limiting and degraded Redis behaviour (T-08).
> 5. Least-privilege database grants for `dormiostay_app`.
> 6. Applicable RLS and role isolation (T-12).
> 7. Durable account lifecycle revocation.
> 8. Native credential storage lifecycle (T-14M).
> 9. Credential-safe logs and telemetry.
> 10. Email verification and password-reset contracts wherever offered (T-10/T-11).
> 11. Separate Web Admin MFA boundary (T-13).

---

## 1. Astra Mandatory Corrections & Exact Source Evidence

1. **Stale User State Under Concurrent Authentication:**
   - `user_repo.get_user_by_id_for_update()` uses `.with_for_update().execution_options(populate_existing=True)` so SQLAlchemy refreshes locked attributes from PostgreSQL instead of serving stale identity-map state.
   - `auth_service.login()` compares `locked_user.password_hash == verified_hash` and validates fresh `status` and `role` under the lock.
2. **Reject All Admin Bearer Authentication:**
   - `deps.extract_session_credential()` returns `(raw_token, transport)` (`"web"` or `"native"`).
   - `auth_service.validate_session()` rejects `user.role == "admin" and transport == "native"` (`403 ADMIN_NATIVE_ACCESS_DISALLOWED`) **before** `session_repo.update_session_activity()` or any protected work.
3. **Ownership, Expiry & Atomic Session Rotation:**
   - Web re-login retires an ambient cookie session **only** when `old_row[1].id == user.id` (foreign Web cookies are never revoked).
   - Native replacement invokes `session_repo.rotate_owned_session_atomically()` (`UPDATE user_sessions ... WHERE token_hash = :h AND user_id = :uid AND revoked_at IS NULL AND expires_at > :now AND absolute_expires_at > :now RETURNING id`), failing safely (`401 INVALID_ROTATION_CREDENTIAL`) on expired, revoked, cross-account, or concurrently logged-out tokens.
4. **Auxiliary Transactions Use `verified_transaction()`:**
   - Failed-password accounting (`update_login_failure`) and both expiry-revocation paths (`idle_expiry`, `absolute_expiry`) execute inside `verified_transaction(session_factory)` (preserving `verify_runtime_role()` and transaction-local identity).
5. **Disabled Auth (`404`), Trusted Scheme & Commit-Before-Response:**
   - `main.py` registers `auth_router` only when `resolved_settings.auth_endpoints_enabled` is `True` (`404` and omitted from OpenAPI when disabled).
   - `auth.py` uses `request.url.scheme == "https"` only (ignoring raw `X-Forwarded-Proto`) and commits `verified_transaction()` before setting cookies, returning tokens, or acknowledging signup/logout.
6. **Environment Example & CI Fixture Enforcement:**
   - `.env.example` documents valid non-empty T-06 defaults (`AUTH_ENDPOINTS_ENABLED=false`, `SESSION_COOKIE_NAME=dormiostay_session`, `SESSION_IDLE_MINUTES=30`, `SESSION_ABSOLUTE_DAYS=14`, `ADMIN_SESSION_IDLE_MINUTES=15`, `ADMIN_SESSION_ABSOLUTE_HOURS=8`) and `config.py` adds `ADMIN_SESSION_ABSOLUTE_HOURS` alias.
   - `.github/workflows/ci.yml` preserves baseline `pytest` discovery (`tests/integration/test_database.py` intact), grants minimal fixture privileges (`SELECT, INSERT, UPDATE` on `users, user_sessions`; `SELECT, INSERT` on `user_profiles`), and runs `apps/api/scripts/check_t06_pg_junit.py` to enforce all 7 exact `[asyncio]` pytest identities (`test_pg_01_04_concurrent_signup_and_23505_diagnostics[asyncio]` through `test_pg_17_pooled_connection_identity_no_leak_before_reinit[asyncio]`), reject unexpected parameter variants, require `T06_POSTGRES_TEST=1`, and forbid any skipped/failed/errored test.
7. **PostgreSQL Test Suite Corrections (`tests/integration/test_t06_auth_postgres.py`):**
   - Replaced global `get_user_by_id_for_update` patch with task-scoped synchronization (`asyncio.current_task() is login_task`) and structured `_run_bounded_race()` cleanup (cancelling and awaiting all unfinished participants before returning) across both transaction orderings (transition wins & login wins) for `password_reset`, `banned`, and `suspended` on fresh accounts.
   - `_validate_shared_disposable_urls()` validates both runtime and owner URLs against `TEST_DATABASE_NAME`, host, and effective port **before** opening any connection; `test_pg_11_real_commit_failure_at_http_boundary` positively confirms the shared fixture (owner observes runtime-created user) before installing a fixture-only `DEFERRABLE INITIALLY DEFERRED` trigger on `user_sessions`, captures the outer `verified_transaction` exception to assert SQLSTATE `23514` + unique trigger marker, verifies HTTP `500` sanitized error + zero `Set-Cookie` + zero `token` + unchanged pre-login state, and cleans up only when `fixture_installed` is `True`.
   - Added real PostgreSQL replacement-login rotation (ordinary login, native replacement, unrelated device preservation, concurrent logout race) and deterministic-clock (`_FixedDateTime`) exact idle/absolute expiry boundary and sliding-cap tests across both transports.

---

## 2. Verification Results & Exact Counts

- **Local Static & Hygiene Checks:**
  - `ruff check .`: **PASS**
  - `ruff format --check .`: **PASS** (51 files)
  - `mypy`: **PASS** (46 source files)
  - `npx prettier --check "docs/T-06 Verification Report.md"`: **PASS**
  - `git diff --check`: **PASS**
- **Local Automated Backend Suite (`pytest -q`):**
  - `tests/unit/test_t06_auth.py`: **72 passed, 0 failed** (includes literal `[asyncio]` + real-pytest JUnit CI enforcement tests, different-port disposable URL rejection, and bounded race participant cleanup on failure)
  - `tests/unit/test_t03_security.py` + `tests/unit/test_deployment_config.py`: **89 passed, 0 failed**
  - `tests/integration/test_t06_auth_postgres.py`: **7 collected (`[asyncio]`), 7 skipped locally** (no local PostgreSQL/Docker); **7 passed in 3.07s** in GitHub Actions CI (`postgres:16-alpine`).
- **GitHub Actions CI & Mandatory PostgreSQL Verification (PR #10 `2df49c2` & Post-Merge `4fa52d9`):**
  - Pre-merge CI (`https://github.com/manishkr6/dormiostay/actions/runs/46832204577`): `api`, `web`, and `mobile` all **PASS** (`563 passed, 12 skipped` baseline; `7 passed in 3.07s` mandatory T-06 PostgreSQL suite across all 7 `[asyncio]` identities; `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`).
  - Post-merge CI (`https://github.com/manishkr6/dormiostay/actions/runs/46832567066`): `api`, `web`, and `mobile` all **PASS**.
- **Live Render Staging Verification (`4fa52d9cae3e7793f07291df4cdc6ea40f5f6c5d`):**
  - `dormiostay-web` (`dep-dc7sfuijnfac73apbqm0`, `live`) and `dormiostay-api` (`dep-dc7sfuijnfac73apbqo0`, `live`).
  - Web root `/` (`200` with HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`), direct & proxied `/healthz` (`200`), `/readyz` (`200`), `/api/v1/healthz` (`200`), `/api/v1/readyz` (`200`).
  - Disabled auth endpoints (`/signup`, `/login` including malformed `{"bad":1}`, `/logout`, `/me`) return `404 NOT_FOUND` on both direct API and web proxy; `/openapi.json` omits all `/auth` paths; trusted/untrusted CORS preflights (`200` vs `400`) preserved.
- **Native Mobile:** Backend issuance/Bearer validation unit-tested and PostgreSQL-verified; Expo SecureStore wiring, restore-time `/auth/me`, failed-save revocation, and physical device testing remain **NOT RUN / DEFERRED** to T-14M.

---

## 3. Final Acceptance Matrix

| Requirement | Status | Notes |
|---|---|---|
| Disabled auth `404` & OpenAPI omission + health probes intact | `PASS` | Verified in unit tests and live staging (`4fa52d9`) |
| Web `HttpOnly` cookie & native HTTPS-only `no-store` Bearer | `PASS` | `auth.py`, `auth_service.py`, `test_t06_auth.py`, `test_t06_auth_postgres.py` |
| Admin Bearer rejection & pre-established Web Admin 15m/8h expiry | `PASS` | `deps.py`, `auth_service.py`, `test_t06_auth.py` |
| Scoped Web rotation, atomic native replacement & durable revocation | `PASS` | Unit + CI PostgreSQL `7 passed` (`test_t06_auth_postgres.py`) |
| Commit-before-response & auxiliary `verified_transaction()` | `PASS` | Unit + CI PostgreSQL deferred-trigger HTTP commit failure `PASS` |
| All 18 PostgreSQL concurrency, constraint, and pooling scenarios | `PASS` | `7 passed in 3.07s` + `T06_PG_CI_ENFORCEMENT_PASSED` in CI (`143291810844`) |
| Native app SecureStore lifecycle & physical device execution | `NOT RUN` | Deferred to T-14M |
| Public staging authentication activation | `DEFERRED` | `AUTH_ENDPOINTS_ENABLED=false`; gated on T-07, T-08, T-10–T-13, and staging grants |
