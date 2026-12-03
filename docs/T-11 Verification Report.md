# T-11 verification report

The integration branch `feat/t11-password-reset-integration` (reusing `feature/t11-implementation` at `0509dbc9e0cafb4e53b5e397bf5291677e39c704` onto `45bf91541f7a01f305321ba9bfa4d6d60829aaca`) was published as PR #22 (final approved head `52d1f3838cfbc4796a985a469042478d611363d2`), merged into `main` at `aae80c4a007439c3cc27064d1041a3def1e77ac8`, and verified on live Render staging. Status: **T-11 APPROVED — COMPLETE** (implementation, CI, staging deployment compatibility and documentation closure complete; public authentication and live email worker remain disabled pending subsequent release gates).

## Acceptance matrix

| Ticket requirement | Local result and evidence |
| --- | --- |
| `POST /api/v1/auth/forgot-password` generic response & timing parity | Normalized email lookup (`get_user_by_email_ci(..., for_update=True)`) returns `200 {"status":"ok","message":"If that email exists, we sent a link."}` for eligible, absent, suspended, and banned accounts with a shared 250 ms response floor covering lookup, writes and commit. The connection is released before waiting. PG02 compares seven interleaved pairs of complete eligible and absent HTTP requests on disposable PostgreSQL, requires both classes to reach the floor, and limits their median difference to 25 ms. Operations exceeding the floor can take longer. |
| Rate-limited forgot-password | PASS. Reuses T-08 `RULE_PASSWORD_RESET_EMAIL` (3/hr per normalized email; degraded fallback 2/hr) via `enforce_scoped_rate_limit`. Rejected requests return `429` with `Retry-After`, create zero tokens/outbox rows, and preserve session activity (`test_03`, `PG02`). |
| Single-use hashed token, 30-minute expiry & supersession | PASS. 32-byte random URL-safe token (`generate_action_token`); only SHA-256 hex digest (`hash_action_token`) stored in `password_reset_tokens` with 30-minute expiry sampled after acquiring `FOR UPDATE`. Prior unused reset tokens are invalidated on new issuance (`test_01`, `test_04`, `test_06`, `PG02`). |
| `POST /api/v1/auth/reset-password` validation & global session revocation | PASS. Validates password strength (`WEAK_PASSWORD` 422), token format/hash, dead-token state before lock (`TOKEN_INVALID`, `TOKEN_EXPIRED`, `TOKEN_ALREADY_USED` 400), and `active` account status (`ACCOUNT_DISABLED` 403). Atomically marks token used, invalidates other unused reset tokens, updates Argon2id hash, revokes all `user_sessions` (`revocation_reason="password_reset"`), preserves unrelated accounts/sessions, and clears only same-user or stale ambient Web cookies (`test_05`–`test_09`, `PG02`, `PG03`). |
| Both-client link contract & asynchronous delivery | PASS for backend contract. `_build_action_link` enforces a bare frontend origin, fixed `https://<host>/reset-password#token=<url_encoded_raw_token>` fragment, HTML escaping, and non-committing transactional outbox enqueue (`test_01`, `PG02`). `GET` returns `405` without consuming tokens; disabled auth returns `404` JSON `NOT_FOUND` and omits routes from OpenAPI (`test_08`). Frontend `/reset-password` UI and native Universal/App Link extraction remain under `AUTH-04`. |

## Historical reuse & reconciliation summary

| Component | Source (`0509dbc`) & classification | Reconciliation on `feat/t11-password-reset-integration` |
| --- | --- | --- |
| `apps/api/app/db/repositories/password_reset_repo.py` | Reusable with adaptation | Removed coroutine-closing `AsyncMock` workaround in `create_reset_token`; uses synchronous `session.add` and `synchronize_session=False` on conditional updates. |
| `apps/api/app/schemas/auth.py` | Reusable unchanged | Ported `ForgotPasswordRequest` and `ResetPasswordRequest` (`extra="forbid"`, email validation, token stripping). |
| `apps/api/app/core/csrf.py` | Reusable with adaptation | Added `/api/v1/auth/forgot-password` and `/api/v1/auth/reset-password` to `ACTION_PATHS` (inheriting `main`'s corrected Bearer + pre-auth handling). |
| `apps/api/app/core/rate_limit.py` | Reusable with adaptation | Removed unapproved `RULE_PASSWORD_RESET_IP` and `RULE_RESET_PASSWORD_IP`; implemented `rate_limit_forgot_password` using `RULE_PASSWORD_RESET_EMAIL` via `enforce_scoped_rate_limit`. |
| `apps/api/app/services/email_service.py` | Reusable with adaptation | Extracted shared `_build_action_link` helper; uses HTTPS `#token=` fragment contract and `html.escape` in `build_password_reset_email` / `queue_password_reset_email`. |
| `apps/api/app/services/auth_service.py` | Reusable with adaptation | Kept `main`'s `FOR UPDATE` `login` serialization (omitted `expected_password_hash` rewrite); `forgot_password` locks `user` `FOR UPDATE` without dummy hashing; `reset_password` checks dead tokens pre-lock, locks `user` `FOR UPDATE`, re-checks clock before `mark_token_used`, invalidates other tokens, updates hash, revokes all sessions, and scopes ambient cookie clearing via `should_clear_ambient_cookie_after_reset`. |
| `apps/api/app/api/v1/auth.py` | Reusable with adaptation | Uses `verified_transaction(session_factory)` and `reject_ambiguous_credentials`; clears ambient Web session cookie only when `should_clear_ambient_cookie_after_reset` returns `True`. |
| `apps/api/tests/unit/test_t11_password_reset.py` | Rewritten for current contracts | 10 unit & SQLAlchemy tests aligned with `main` (CSRF-enabled defaults, HTTPS native pre-auth, unrelated-user cookie preservation, `populate_existing` race, `404` disabled auth, `--suite t11` positive/negative CLI checks). |

## Defects identified & corrected

1. **Historical integration reconciliation (Pass 1):** Replaced `?token=` query link and unescaped HTML with `_build_action_link` (`#token=`) + `html.escape`, removed unapproved IP rate limits, reconciled `404` disabled-auth behavior and `ACTION_PATHS` Bearer handling, added `FOR UPDATE` lock ordering, and scoped SQLite test DDL (`test_09`).
2. **Dead-token account-status probe (`auth_service.reset_password`, High):** Independent review caught `reset_password` acquiring `FOR UPDATE` and raising `403 ACCOUNT_DISABLED` before checking `token_row.used_at` and initial `expires_at`, leaking post-expiry/post-use account suspension. Moved `used_at` and initial expiry checks before lock acquisition while retaining post-lock clock re-sampling (`test_06`).
3. **Unrelated-user ambient Web cookie clearing (`auth.py:reset_password`, `auth_service.should_clear_ambient_cookie_after_reset`, High):** Independent review caught unconditional `response.delete_cookie` clearing a valid unrelated active user's session cookie if present during another user's password reset. Scoped cookie deletion to the reset user's own session or stale/revoked/missing cookies (`test_07`, `PG02`).
4. **Real PostgreSQL contention & multi-table rollback assertions (`test_t11_password_reset_postgres.py`, High):** Initial PG tests lacked `pg_blocking_pids` lock-contention proofs, `SELECT 1/0` rollback assertions across all three tables (`password_reset_tokens`, `users.password_hash`, `user_sessions`), session activity preservation checks, and concurrent `forgot`/`reset`/`login`/`rotation`/distinct-token races. Rebuilt `PG02` and `PG03` around deterministic `_compete` lock proofs.
5. **CLI JUnit negative & transport matrix depth (`test_t11_password_reset.py`, `scripts/check_t06_pg_junit.py`, Medium):** Extended `test_08`, `test_09`, and `test_10` to assert error-body credential non-leakage, mixed/insecure/Origin-spoofed native rejections, SQLAlchemy `populate_existing=True` stale-cache bypass, all `--suite t11` negative JUnit failure modes, and caught/fixed `EXPECTED_T11_POSTGRES_TESTS` identity parity (`test_pg_t11_03_concurrent_reset_race_and_login_serialization[asyncio]`) verified on CI run `47072399747`.

## Final focused security review corrections

- Medium, `auth_service.reset_password`. A contender could see `ACCOUNT_DISABLED` for a superseded token after waiting for the account lock. The service now refreshes token state after locking and before reading account status. Unit 09 covers stale ORM state plus suspension. PG03 uses a blocked reset contender and commits supersession plus suspension before releasing the lock.
- Medium, `auth.forgot_password`. The previous timing assertion had no measurements and omitted eligible-only writes and commit. The shared deadline and PG02 latency checks above cover ordinary successful requests. This evidence is specific to the CI service environment.
- PG03 now holds an actual successful native rotation transaction while reset waits, then checks all three persisted session rows and revocation reasons from an independent transaction. The existing reverse-order stale-password login contention and revoked-Bearer checks remain. Unit 07 also exercises reset with a revoked cookie and anonymous CSRF.
- The original pull-request run `47073070330` succeeded on `62085e4935ee314bfbd412a5d2f666264e7a50f6`. The ten focused T-11 unit tests passed after these corrections, as did Ruff and mypy on the four affected Python files. Revised real-service evidence is gated by the PR workflow on the corrective commit. The prior baseline totals below describe the previous revision.

## Execution evidence

- **Initial Pass 1 run (prior to independent review corrections):** 724 passed, 27 skipped (10 T-11 unit tests).
- **Revised Independent Verification (after all corrections):**
  - **Backend Suite (`uv run --no-sync pytest -ra`):** `724 passed, 27 skipped, 0 failed` (27 expected offline skips: 19 opt-in mandatory service identities, 4 foundation database tests, 3 new T-11 PG identities, and 1 optional grant-guard fixture; 10 T-11 unit tests passed).
  - **Ruff & Mypy (`ruff check .`, `ruff format --check .`, `mypy app tests scripts alembic`):** Passed with zero issues.
  - **Duplicate Definitions & Identities:** `NO_DUPLICATE_TESTS`; all 22 mandatory integration identities collect once.
  - **CLI Checker (`env -u PYTHONPATH uv run --no-sync python scripts/check_t06_pg_junit.py --suite t11 ...`):** Executed from `apps/api`; positive and negative XML validation verified in `test_10_t11_pg_junit_enforcement_checker` and direct CLI invocation.
  - **Mandatory Real PostgreSQL Execution (`T11_PG`):** **PENDING CI** (no local PostgreSQL server available; configured in `.github/workflows/ci.yml` with `GRANT SELECT, INSERT, UPDATE ON TABLE password_reset_tokens TO dormiostay_app`).

### Mandatory integration identities (`T11_PG` — 3 new, 22 total)

`tests.integration.test_t11_password_reset_postgres`:
- `test_pg_t11_01_schema_and_least_privilege_grants[asyncio]`
- `test_pg_t11_02_forgot_reset_atomic_revocation_and_rollback[asyncio]`
- `test_pg_t11_03_concurrent_reset_race_and_login_serialization[asyncio]`

Preserved existing 19 mandatory identities: `T06_PG` (7), `T07_PG` (1), `T08_PG` (1), `T08_REDIS` (4), `T09_PG` (3), `T10_PG` (3).

## Operational readiness, security & deployment compatibility

- **Checklist updates (`docs/Operational Readiness Checklist.md`, 31 entries):** Added `DB-08` (`PENDING CONFIGURATION` for Neon `password_reset_tokens` `SELECT/INSERT/UPDATE` grants, `DELETE` denied, no T-11 migration required) and updated `AUTH-05` to `PENDING VERIFICATION`. Preserved all 30 existing entries (`DB-01`–`DB-07`, `EMAIL-01`–`EMAIL-05`, `NET-01`–`NET-03`, `AUTH-01`–`AUTH-09`, `OPS-01`–`OPS-06`).
- **Sensitive payload retention:** `password_reset_tokens` stores only SHA-256 hex digests (`ck_password_reset_tokens_token_hash`), while `email_outbox` necessarily stores the rendered `#token=` reset link until retention/purge (`EMAIL-05`) is enforced. Worker crash after Brevo acceptance retains T-09's at-least-once dispatch window.
- **Deployment compatibility:** `AUTH_ENDPOINTS_ENABLED` remains `false` (routes return `404` JSON `NOT_FOUND` and are absent from OpenAPI); live Brevo worker remains disabled; `pyproject.toml` and `requirements.txt` remain unchanged and synchronized; no new Alembic migration is needed (`password_reset_tokens` exists in `0001_foundation`).

## Publication, CI and live staging verification

- **PR #22:** `https://github.com/manishkr6/dormiostay/pull/22` (final approved head `52d1f3838cfbc4796a985a469042478d611363d2`, merged into `main` at `aae80c4a007439c3cc27064d1041a3def1e77ac8`).
- **PR CI (`47103298847` on `52d1f3838cfbc4796a985a469042478d611363d2`):** `api`, `web` and `mobile` jobs all passed. `api` reported `724 passed, 27 skipped` and all seven enforcement markers:
  - `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`
  - `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`
  - `T09_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T10_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T11_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
- **Post-merge CI (`47104818891` on `aae80c4a007439c3cc27064d1041a3def1e77ac8`):** `api`, `web` and `mobile` jobs all passed. `api` reported `724 passed, 27 skipped` and all seven enforcement markers:
  - `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`
  - `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`
  - `T09_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T10_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T11_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
- **Live Render Staging (`aae80c4a007439c3cc27064d1041a3def1e77ac8`, `dormiostay-api` `8255724016` & `dormiostay-web` `8255724008`):**
  - Web root (`https://dormiostay-web.onrender.com/`): `200`, security headers verified (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`).
  - Direct API health/readiness (`GET /healthz`, `GET /readyz`): `200 {"status":"ok"}`, `200 {"status":"ready"}` (compatible with existing staging DB migration state, without Brevo/Redis credentials and with live email worker disabled).
  - Web-proxied API health/readiness (`GET /api/v1/healthz`, `GET /api/v1/readyz`): `200 {"status":"ok"}`, `200 {"status":"ready"}`.
  - Unknown routes (direct and proxied `/api/v1/nonexistent-t11`): `404` JSON `NOT_FOUND`.
  - Disabled auth & T-10/T-11 routes (`GET /api/v1/auth/csrf`, `POST /api/v1/auth/verify-email`, `POST /api/v1/auth/resend-verification`, `POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password`): `404` JSON `NOT_FOUND`; `GET /openapi.json` returns `200` with `5` paths and `auth_paths=[]`.
  - CORS: `OPTIONS /healthz` with `Origin: https://dormiostay-web.onrender.com` returns `200` with `Access-Control-Allow-Origin`; untrusted `Origin: https://evil.example` returns `400` without `Access-Control-Allow-Origin`.

## Changed-file manifest

- `.github/workflows/ci.yml`
- `apps/api/app/api/v1/auth.py`
- `apps/api/app/core/csrf.py`
- `apps/api/app/core/rate_limit.py`
- `apps/api/app/db/repositories/password_reset_repo.py`
- `apps/api/app/schemas/auth.py`
- `apps/api/app/services/auth_service.py`
- `apps/api/app/services/email_service.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/api/tests/integration/test_t11_password_reset_postgres.py`
- `apps/api/tests/unit/test_t11_password_reset.py`
- `docs/Operational Readiness Checklist.md`
- `docs/T-11 Verification Report.md`
