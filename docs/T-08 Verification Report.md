# T-08 Verification Report — Rate Limiting & Abuse Prevention

**Ticket:** T-08 · Rate limiting with Redis and safe fallback

**Implementation PR:** [#16](https://github.com/manishkr6/dormiostay/pull/16) (`feat/t08-rate-limit-integration` head `f4acbe391a327e05e70aa25a58c0128167a25af8`)

**Merge SHA:** `b79d8f510792541af0860e89916278eac69e1585` (onto `8a8361c0acb65bbff4f206713983476d29fde50a`)

**Historical Source:** `feature/t08-rate-limiting-abuse-prevention` (`789019f`)

**Status:** `APPROVED — COMPLETE`

---

## 1. Original T-08 Acceptance Criteria

1. Build `core/rate_limit.py` using Redis (`INCR` + `PEXPIRE` / `PTTL` atomic Lua window).
2. Apply authoritative limits:
   - Login: `5` per `15 min` per normalized email and `20` per `15 min` per IP
   - Signup: `5` per `1 hour` per IP
   - Password reset: `3` per `1 hour` per email (prepared policy for T-11)
   - Resend verification: `3` per `1 hour` per email (prepared policy for T-10)
   - Visit requests: `10` per `24 hours` per user (prepared policy for future visit route)
   - AI search: `20` per `24 hours` per signed-in user and `5` per `24 hours` per guest (UTC-dated daily quotas per Frontend Spec D7)
   - Anonymous CSRF bootstrap (`GET /api/v1/auth/csrf`): `60` per `1 minute` per IP
3. Return `HTTP 429` (`RATE_LIMIT_EXCEEDED`) with positive ceiling `Retry-After` and standard `X-RateLimit-*` headers.
4. If Redis is unreachable, apply stricter in-process fallback limits to sensitive endpoints and log a credential-free warning; never silently disable limits.
5. Responses never reveal whether an email exists (preserving approved T-06 signup `EMAIL_ALREADY_EXISTS` contract).
6. Preserve T-06 session/transaction guarantees, T-07 CSRF/Origin boundaries, and disabled public auth (`AUTH_ENDPOINTS_ENABLED=false`).

---

## 2. Authoritative References

- `docs/Feature Ticket List.md` — Global Context & T-08
- `docs/Security and Access Document.md` — Section 2.2 (Pre-auth) & Section 2.6 (Rate limits & fallback)
- `docs/Technical Architecture Document.md` — Redis configuration (`REDIS_URL`) & API boundaries
- `docs/Product Requirements Document (v1 MVP).md` — Shared backend & abuse prevention scope
- `docs/Frontend Specification Document.md` — Part D7 (Upstash Redis `ai:user:{id}:{date}` daily counter) & `/api/v1` error contract

---

## 3. Historical Implementation Reuse Matrix

| Artifact (`789019f`)                                                                                                                                                                                                                                                                              | Classification             | Action Taken                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/app/core/rate_limit.py`                                                                                                                                                                                                                                                                 | Reusable with adaptation   | Ported Lua script, rules, `InMemoryRateLimiter`, `rate_limit_*`. Hardened with bounded fallback capacity/per-rule expiry, ASGI `TrustedProxyMiddleware` + IPv4/IPv6 canonicalization (no `X-Real-IP`), `PTTL` ceiling `Retry-After`, UTC-dated AI daily quotas with fixed-deadline fallback, `validate_disposable_redis_url` (`localhost`/`127.0.0.1`/`::1`, port `6379`, DB `/15`), `rediss://` TLS enforcement, atomic pool selection/reservation and deferred retirement, and credential-free `event_code` warnings. |
| `apps/api/app/core/config.py`                                                                                                                                                                                                                                                                     | Reusable with adaptation   | Ported T-08 settings onto `main`; added `NoDecode` CSV/JSON `TRUSTED_PROXIES` parsing with `[]` default, wildcard rejection, `redis_url` `repr=False` + `@field_serializer` redaction, REST-only rejection, remote `rediss://` + TLS query enforcement, and deployed auth rate-limit guard.                                                                                                                                                                                                                             |
| `apps/api/app/core/errors.py`                                                                                                                                                                                                                                                                     | Reusable unchanged         | Ported `AppError.headers` and `app_error_handler` header emission.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `apps/api/app/core/logging.py`                                                                                                                                                                                                                                                                    | New adaptation             | Allowlisted safe `event_code` (`^[A-Z0-9_]{3,64}$`) in `JsonFormatter` so degraded-mode warnings are identifiable in JSON logs without leaking credentials.                                                                                                                                                                                                                                                                                                                                                             |
| `apps/api/app/main.py`                                                                                                                                                                                                                                                                            | Reusable with adaptation   | Added `TrustedProxyMiddleware` outermost and `await close_redis_client()` on shutdown.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `apps/api/app/api/v1/auth.py`                                                                                                                                                                                                                                                                     | Reusable with adaptation   | Wired `rate_limit_csrf`, `rate_limit_signup`, and `rate_limit_login`.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `apps/api/app/core/csrf.py` & `apps/api/app/services/auth_service.py`                                                                                                                                                                                                                             | New adaptation             | Added `update_activity: bool = True` to `validate_session`; `verify_csrf` passes `update_activity=not is_pre_auth` so rate-limited pre-auth writes never extend session idle expiry.                                                                                                                                                                                                                                                                                                                                    |
| `apps/api/pyproject.toml` & `apps/api/requirements.txt`                                                                                                                                                                                                                                           | Reusable unchanged         | Pinned `redis==8.2.0` in both files.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `apps/api/tests/unit/test_t08_rate_limit.py`                                                                                                                                                                                                                                                      | Reusable with adaptation   | Reused `test_t06_auth` `InMemoryAuthDb`/`setup_auth_test_app`, enabled T-07 CSRF, updated `test_22` to `404`, and added regressions `test_25`–`test_33` (34 tests total, 0 duplicates).                                                                                                                                                                                                                                                                                                                                 |
| `apps/api/tests/unit/test_t08_redis_junit_checker.py`, `apps/api/tests/integration/test_t08_rate_limit_redis.py`, `apps/api/tests/integration/test_t08_rate_limit_postgres.py`, `apps/api/scripts/check_t08_redis_junit.py`, `apps/api/scripts/check_t06_pg_junit.py`, `.github/workflows/ci.yml` | New (missing in `789019f`) | Added fail-closed Redis & PG JUnit checkers (`(classname, name)` + testsuite totals), 15 checker/guard unit regressions, 4 mandatory real Redis integration tests (including TCP relay outage/recovery & `PTTL` ceiling), 1 mandatory T-08 PG test, and CI enforcement.                                                                                                                                                                                                                                                 |

---

## 4. Consolidated Security Correction Mapping

| Finding                               | Correction & Primary Symbols                                                                                                                                                                                                                                                                                  | Regression Identity                                                                                                                                           | Observed Result                 |
| :------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------ |
| A. Bounded fallback storage           | `InMemoryRateLimiter.check`, `_cleanup_expired` (`max_keys=10_000`, per-rule expiry, conservative reject when full)                                                                                                                                                                                           | `test_26_in_memory_limiter_bounded_capacity_and_per_rule_expiry`                                                                                              | Passed locally                  |
| B. Trusted client-IP boundary         | `TrustedProxyMiddleware`, `_resolve_client_ip_from_headers`, `Settings.trusted_proxies` (`NoDecode` CSV/JSON, `[]` default, no `X-Real-IP`, explicit `--no-proxy-headers` in the Render startup command)                                                                                                      | `test_11`, `test_12`, `test_27_trusted_proxy_asgi_middleware_boundary_and_canonical_ipv6`                                                                     | Passed locally                  |
| C. Session activity on 429            | `auth_service.validate_session(update_activity=...)`, `csrf.verify_csrf` (`update_activity=not is_pre_auth`), `test_t08_rate_limit_postgres.py` (schema-aligned without `client_type`)                                                                                                                        | `test_28_rate_limited_session_write_does_not_update_activity` (unit) + `test_pg_t08_rate_limited_requests_preserve_session_activity_and_writes[asyncio]` (PG) | Unit passed; PG `PENDING CI`    |
| D. Redis TLS & credential protection  | `Settings.validate_rate_limit_configuration` (Redis URL query options rejected, structured startup errors sanitized by `get_settings`), `_redact_secret_fields` (`model_dump`/`model_dump_json`), `_build_redis_client` (`ssl_cert_reqs="required"`, `ssl_check_hostname=True`), `JsonFormatter` `event_code` | `test_29_settings_fail_closed_and_redacted_logging`                                                                                                           | Passed locally                  |
| E. `Retry-After` `PTTL` ceiling       | `ATOMIC_RATE_LIMIT_LUA` (`PEXPIRE` + `PTTL` + `math.ceil(pttl / 1000)`), `rate_limit_login` `max(retry_after)`                                                                                                                                                                                                | `test_30_login_retry_after_uses_longest_blocking_dimension` (unit) + `test_redis_01_atomic_thresholds_and_retry_after[asyncio]` (Redis)                       | Unit passed; Redis `PENDING CI` |
| F. AI daily quota fallback            | `InMemoryRateLimiter.check_fixed_deadline`, `evaluate_ai_daily_quota` (UTC midnight rollover, fixed daily count in fallback)                                                                                                                                                                                  | `test_31_ai_daily_quotas_utc_midnight_rollover`                                                                                                               | Passed locally                  |
| G. Disposable Redis safety            | `validate_disposable_redis_url` (`localhost`/`127.0.0.1`/`::1`, port `6379`, DB `/15`, no query/fragment, no `FLUSHDB`), full `uuid4().hex` keys                                                                                                                                                              | `test_disposable_redis_url_guard_blocks_unsafe_targets`                                                                                                       | Passed locally                  |
| H & PG. Fail-closed CI JUnit checkers | `scripts/check_t08_redis_junit.py` (`sys.path` bootstrap + `(classname, name)` + suite totals), `scripts/check_t06_pg_junit.py` (`(classname, name)` + suite totals + `--suite t08`)                                                                                                                          | `tests/unit/test_t08_redis_junit_checker.py` (15 tests) + CLI runs with `PYTHONPATH` unset                                                                    | Passed locally                  |
| I. Redis lifecycle & real recovery    | `_acquire_redis_client` (`_in_flight_ops`, `_retired_clients`), `close_redis_client`, `test_redis_04` (real TCP relay outage & same-endpoint recovery)                                                                                                                                                        | `test_33_in_flight_redis_pool_not_closed_prematurely` (unit) + `test_redis_01`..`test_redis_04` (Redis)                                                       | Unit passed; Redis `PENDING CI` |
| J. Acceptance coverage & docs         | `test_32_outage_acceptance_and_csrf_threshold` (10 distinct emails -> 11th IP-429, 60 CSRF -> 61st 429, no cookie/token/DB write on 429)                                                                                                                                                                      | `test_32_outage_acceptance_and_csrf_threshold`                                                                                                                | Passed locally                  |

---

## 5. Rate-Limit Policies, Proxy Assumptions & Fallback Limitations

| Rule                             | Scope                                | Primary Limit (Redis) | Fallback Limit (In-Memory) | Window   |
| :------------------------------- | :----------------------------------- | :-------------------- | :------------------------- | :------- |
| `RULE_LOGIN_EMAIL`               | Normalized email (`strip().lower()`) | 5                     | 3                          | 15 min   |
| `RULE_LOGIN_IP`                  | Trusted client IP                    | 20                    | 10                         | 15 min   |
| `RULE_SIGNUP_IP`                 | Trusted client IP                    | 5                     | 2                          | 1 hour   |
| `RULE_CSRF_IP`                   | Trusted client IP                    | 60                    | 20                         | 1 min    |
| `RULE_PASSWORD_RESET_EMAIL`      | Normalized email (T-11)              | 3                     | 2                          | 1 hour   |
| `RULE_RESEND_VERIFICATION_EMAIL` | Normalized email (T-10)              | 3                     | 2                          | 1 hour   |
| `RULE_VISIT_REQUESTS`            | User ID (future)                     | 10                    | 5                          | 24 hours |
| `RULE_AI_SEARCH_USER`            | User ID (`ai:user:{hash}:{date}`)    | 20                    | 10                         | UTC EOD  |
| `RULE_AI_SEARCH_GUEST`           | Guest IP (`ai:guest:{hash}:{date}`)  | 5                     | 2                          | UTC EOD  |

- **Render Ingress & Web Proxy Verification Gate**: `render.yaml` does not publish static Render ingress proxy IPs, so `TRUSTED_PROXIES` defaults to `[]` (forwarding headers ignored). Before `AUTH_ENDPOINTS_ENABLED=true` in staging/production, operators must verify actual Render edge/proxy forwarding headers and configure `TRUSTED_PROXIES` explicitly for verified proxy peers, then confirm distinct Web client quotas and native HTTPS.
- **In-Memory Fallback Limitations**: Counters are process-local, reset on worker/process restart, apply per-worker in multi-worker deployments, and are not automatically reconciled into Redis upon recovery.

---

## 6. Verification Results

### Final local verification

- `cd apps/api && uv run --no-sync ruff check .` — **Passed** (`All checks passed!`)
- `cd apps/api && uv run --no-sync ruff format --check .` — **Passed** (`60 files already formatted`)
- `cd apps/api && uv run --no-sync mypy` — **Passed** (`Success: no issues found in 54 source files`)
- `cd apps/api && env -u PYTHONPATH ... uv run --no-sync python scripts/check_t08_redis_junit.py ...` — **Passed** on valid XML and failed on `errors=1` / wrong module with `PYTHONPATH` unset
- `cd apps/api && env -u PYTHONPATH ... uv run --no-sync python scripts/check_t06_pg_junit.py --suite t08 ...` — **Passed** on valid XML and rejected wrong module and contradictory suite totals with `PYTHONPATH` unset
- `cd apps/api && uv run --no-sync pytest -ra` — **Passed** (`644 passed, 18 skipped`, 0 failed, 0 errors):
  - `tests/unit/test_t08_rate_limit.py`: `34 passed` (0 duplicates)
  - `tests/unit/test_t08_redis_junit_checker.py`: `15 passed` (0 duplicates)
  - `tests/unit/test_t06_auth.py`: `72 passed`
  - `tests/unit/test_t07_csrf.py`: `32 passed`

The targeted correction run passed six cases, including both shared fallback cleanup policies. Test 26 covers cross-store capacity reclamation. Test 27 loads Uvicorn with the proxy setting parsed from the Render command; it exercises distinct clients and trusted native HTTPS. Test 33 holds a retired pool close at a barrier while the replacement is reserved. A separate loopback echo check exercised relay teardown with an open stream and rebinding the same port. Real Redis recovery requires the CI integration run.

All 13 mandatory integration identities collected once. The 18 local skips comprise four database tests, nine mandatory PostgreSQL tests, four mandatory Redis tests, and one offline grant guard test. The Prettier check explicitly includes both changed documents using `--ignore-path /dev/null` because the repository default ignores `docs/`.

### Mandatory Integration & CI Enforcement (PR #16 & Post-Merge CI Passed)

- **PR #16 CI (`f4acbe391a327e05e70aa25a58c0128167a25af8`)**:
  - `api` (`144055122697`), `web` (`144055122448`), `mobile` (`144055123543`): `completed` / `success` (`644 passed, 18 skipped` baseline + mandatory integration suites below)
  - `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`
  - `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`
- **Post-Merge `main` CI (`b79d8f510792541af0860e89916278eac69e1585`)**:
  - `api` (`144057703679`), `web` (`144057704227`), `mobile` (`144057704121`): `completed` / `success`

### Live Render Staging Verification (`b79d8f510792541af0860e89916278eac69e1585`)

- **Web root (`https://dormiostay-web.onrender.com/`)**: `200`, security headers verified (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`).
- **Direct API health & readiness**: `GET /healthz` -> `200 {"status":"ok"}`, `GET /readyz` -> `200 {"status":"ready"}` (started cleanly without live `REDIS_URL`, with `render.yaml` Uvicorn startup omitting `--proxy-headers` in favor of `TrustedProxyMiddleware`).
- **Web-proxied API health & readiness**: `GET /api/v1/healthz` -> `200 {"status":"ok"}`, `GET /api/v1/readyz` -> `200 {"status":"ready"}`.
- **Unknown API routes**: Direct `/api/v1/nonexistent-t08` and proxied `/api/v1/nonexistent-t08` -> `404` JSON `{"error":{"code":"NOT_FOUND",...}}`.
- **Disabled authentication**: `GET /api/v1/auth/csrf` -> `404` (`NOT_FOUND`); `GET /openapi.json` -> `200` (`4` paths, `auth_paths=[]`).
- **CORS**: `OPTIONS /healthz` with `Origin: https://dormiostay-web.onrender.com` -> `200` (`Access-Control-Allow-Origin: https://dormiostay-web.onrender.com`); untrusted `Origin: https://evil.example` -> `400` (no `Access-Control-Allow-Origin`).

### Deferred Public-Authentication Release Prerequisites

Before enabling `AUTH_ENDPOINTS_ENABLED=true` in staging/production:

1. Verify actual Render edge ingress and Web `/api/*` rewrite forwarding behavior.
2. Configure `TRUSTED_PROXIES` explicitly to match verified ingress proxies and confirm distinct client quota identities.
3. Verify resolved native HTTPS (`X-Forwarded-Proto: https`) through the trusted proxy boundary.
4. Configure verified TLS `REDIS_URL` (`rediss://...`).
5. Complete remaining security release gates (T-09 outbox/worker, T-10 email verification, T-11 password reset, T-12 permissions/RLS, T-13 Admin MFA, T-14M native SecureStore).

---

## 7. Exact Implementation Commit Manifest (PR #16)

- `.env.example`
- `README.md`
- `render.yaml`
- `.github/workflows/ci.yml`
- `apps/api/app/api/v1/auth.py`
- `apps/api/app/core/config.py`
- `apps/api/app/core/csrf.py`
- `apps/api/app/core/errors.py`
- `apps/api/app/core/logging.py`
- `apps/api/app/core/rate_limit.py`
- `apps/api/app/main.py`
- `apps/api/app/services/auth_service.py`
- `apps/api/pyproject.toml`
- `apps/api/requirements.txt`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/api/scripts/check_t08_redis_junit.py`
- `apps/api/tests/conftest.py`
- `apps/api/tests/integration/test_t08_rate_limit_postgres.py`
- `apps/api/tests/integration/test_t08_rate_limit_redis.py`
- `apps/api/tests/unit/test_t06_auth.py`
- `apps/api/tests/unit/test_t08_rate_limit.py`
- `apps/api/tests/unit/test_t08_redis_junit_checker.py`
- `docs/T-08 Verification Report.md`
- `docs/deployment-and-environments.md`
