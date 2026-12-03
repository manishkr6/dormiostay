# T-09 Verification Report — Email Outbox and Brevo Worker

**Ticket:** T-09 · Email outbox and Brevo worker

**Implementation PR:** [#18](https://github.com/manishkr6/dormiostay/pull/18) (`feat/t09-email-outbox-integration` head `9bfc0290fc77bbba9a5a1e161dfa96e0cdf79b7f`)

**Merge SHA:** `9d631b7efc2d310116ca822464569059356b2b50` (onto `47f8a596b49cb6c8b9b6453728449f5844ffedec`)

**Historical Sources:** `feature/t09-implementation` (`caa23ad`) + `feature/t09-outbox-concurrency-fix` (`7faaa89`)

**Status:** `APPROVED — COMPLETE`

---

## 1. Original Acceptance Criteria & Evidence

1. **Durable PostgreSQL `email_outbox` (`0002_email_outbox`)**: Statuses `('queued', 'sending', 'accepted_by_provider', 'delivered', 'failed')`, `attempts >= 0`, `max_attempts > 0`, `last_error`, `send_after`, `provider_message_id`, indexes `ix_email_outbox_status_send_after` and `ix_email_outbox_provider_message_id`. Verified in `apps/api/alembic/versions/0002_email_outbox.py` and `apps/api/app/db/models/email_outbox.py`.
2. **`services/email_service.py` (Brevo `POST /v3/smtp/email`)**: Transactional `queue_email` (no premature commit) and `send_outbox_email` with configurable verified sender, bounded `10.0s` timeout, dev-mode simulation (`is_email_dev_mode`), and explicit distinction between `'accepted_by_provider'` and webhook-confirmed `'delivered'`.
3. **`scripts/worker.py` + `services/email_worker.py`**: Increasing retry delays (`RETRY_DELAYS_SECONDS = [60, 300, 900, 1800, 3600]`), `5` attempts max before terminal `'failed'`, `401` auth error preserves attempt budget and halts batch.
4. **`POST /api/v1/webhooks/brevo`**: Secret-protected (`hmac.compare_digest` via `verify_webhook_secret`), transitions `'accepted_by_provider'`/`'sending'` to `'delivered'` or `'failed'`, idempotent against duplicates and out-of-order replays.
5. **Admin-visible dev mode & failing provider safety**: Failing Brevo never fails the user's business transaction; dev mode records `[DEV MODE] Simulated dispatch - no verified sender or API key configured` in `last_error` and never marks `'delivered'` without provider confirmation.

---

## 2. Historical Implementation Reuse Matrix

| Artifact (`caa23ad` / `7faaa89`) | Classification | Action Taken |
| :--- | :--- | :--- |
| `apps/api/alembic/versions/0002_email_outbox.py` | Reusable unchanged | Ported linear migration (`down_revision = "0001_foundation"`). |
| `apps/api/app/db/models/email_outbox.py` & `app/schemas/email.py` | Reusable unchanged | Ported `EmailOutbox` (`EmailBase` preserving T-03 `Base.metadata` table count = 11) and Pydantic schemas. |
| `apps/api/app/services/email_service.py` | Reusable with corrections | Ported `queue_email`, `send_outbox_email`, `BrevoPermanentError`, `BrevoAuthError`, `BrevoTransientError`. |
| `apps/api/app/services/email_worker.py` (`7faaa89`) | Reusable with corrections | Ported AUDIT-01 per-item transaction + `FOR UPDATE SKIP LOCKED LIMIT 1` + `attempted_ids` fix immediately. |
| `apps/api/app/api/v1/webhooks.py` | Reusable with adaptation | Hardened terminal-state idempotency with a row lock, fail-closed secret check, case-insensitive `Bearer`, UTC timestamp normalization, and removed dev token-prefix logging. |
| `apps/api/app/api/v1/router.py` & `app/main.py` | Reusable with adaptation | Mounted `webhooks_router` ONLY at `/api/v1/webhooks` in `router.py`; omitted duplicate `/webhooks` mount in `main.py`. |
| `apps/api/scripts/worker.py` | Reusable with adaptation | Added `sys.path` bootstrap so both `python -m scripts.worker` and `python scripts/worker.py` work. |
| `apps/api/app/core/config.py` | Reusable with adaptation | Added T-09 Brevo settings, redacted `brevo_api_key` and `brevo_webhook_secret` in `_redact_secret_fields`, and added `validate_email_credentials_for_production`. |
| `apps/api/pyproject.toml` & `requirements.txt` | New parity fix | Promoted `httpx==0.28.1` to runtime `dependencies` in `pyproject.toml` and added `httpx==0.28.1` to `requirements.txt`. |
| `apps/api/tests/unit/test_t09_email_worker.py` | Reusable with adaptation | Ported all 35 tests from `7faaa89`, updated `test_webhook_dual_mount_and_idempotency` -> `test_webhook_canonical_route_and_out_of_order_idempotency`, and added `test_t09_pg_junit_checker_enforcement` (36 total, 0 duplicates). |
| `apps/api/tests/integration/test_t09_email_outbox_postgres.py`, `scripts/check_t06_pg_junit.py`, `.github/workflows/ci.yml` | New | Added 3 mandatory real PostgreSQL T-09 tests, `--suite t09` strict JUnit enforcement, and CI `0002_email_outbox` migration + grants. |

---

## 3. Database Migration, Concurrency & Known Delivery Limitations

- **Alembic chain**: `0001_foundation` -> `0002_email_outbox` (single head).
- **Concurrency (`7faaa89` AUDIT-01)**: Each item is claimed in its own discrete transaction using `SELECT ... FOR UPDATE SKIP LOCKED LIMIT 1` (`EmailOutbox.status == 'queued'`, `send_after <= now()`), preventing multi-row lock release races across concurrent workers. `attempted_ids` prevents in-batch reselection of retried/auth-failed items.
- **Known at-least-once delivery window**: Because `send_outbox_email` posts to Brevo (`201 Created`) before `await session.commit()`, a worker crash or DB commit failure after Brevo acceptance rolls back the row to `'queued'`, causing a subsequent worker run to re-dispatch (at-least-once delivery, not exactly-once).
- **Webhook security**: Canonical route `/api/v1/webhooks/brevo` authenticates via `verify_webhook_secret` (`hmac.compare_digest`), fails closed (`503`) in every environment if `BREVO_WEBHOOK_SECRET` is unset, and ignores duplicate or out-of-order events once `'delivered'` or `'failed'`.

---

## 4. Verification Results

### Local Checks at the Previous Checkpoint

- `cd apps/api && uv run --no-sync ruff check .` — **Passed** (`All checks passed!`)
- `cd apps/api && uv run --no-sync ruff format --check .` — **Passed** (`69 files already formatted`)
- `cd apps/api && uv run --no-sync mypy` — **Passed** (`Success: no issues found in 62 source files`)
- `cd apps/api && uv run --no-sync pytest -ra` — **Passed** (`680 passed, 21 skipped`, 0 failed):
  - `tests/unit/test_t09_email_worker.py`: `36 passed` (0 duplicates)
  - Local skips (`21`): `4` `test_database.py`, `7` `test_t06_auth_postgres.py`, `1` `test_t07_csrf_postgres.py`, `1` `test_t08_rate_limit_postgres.py`, `4` `test_t08_rate_limit_redis.py`, `3` `test_t09_email_outbox_postgres.py`, `1` offline `test_gate4_grant_guard.py`.
- `env -u PYTHONPATH ... uv run --no-sync python scripts/check_t06_pg_junit.py --suite t09` — **Passed** (`T09_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`) and **Failed** on `errors=1`/wrong-module synthetic XML.

### Resumed verification and independent review

Remote main matched the recorded base. Independent review identified and rechecked the following corrections:

- Live dispatch requires a 201 with a provider-issued message ID. Rejected and malformed responses cannot fabricate acceptance. Dispatch logs omit recipients, subjects and provider response bodies.
- Webhooks require a configured secret in every environment. A row lock serializes terminal transitions. The request dependency owns the commit.
- PostgreSQL workers check the runtime role before claiming work. Database exceptions roll back and propagate. A one-shot worker reports a failed batch through its exit code.
- The real database tests verify the effective target and restricted role before fixture writes. They flush and observe the insert before rollback, keep the independent commit fixture out of the due queue, and hold the first dispatch open until the second worker finishes. The webhook uses the verified test engine.
- After correction, Ruff lint and format checks passed (69 files), mypy passed (62 source files), and the focused worker suite passed (36 tests). The earlier baseline and its skips are recorded above. No live Brevo calls or staging operations were performed.

### Mandatory Integration & CI Enforcement (PR #18 & Post-Merge CI Passed)

- **PR #18 CI (`9bfc0290fc77bbba9a5a1e161dfa96e0cdf79b7f`)**:
  - `api` (`144072628555`), `web` (`144072628378`), `mobile` (`144072628648`): `completed` / `success` (`680 passed, 21 skipped` baseline + all 16 mandatory integration tests)
  - `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`
  - `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T09_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T08_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`
- **Post-Merge `main` CI (`9d631b7efc2d310116ca822464569059356b2b50`)**:
  - `api` (`144076514152`), `web` (`144076513821`), `mobile` (`144076514217`): `completed` / `success` (`680 passed, 21 skipped` baseline + all 16 mandatory integration tests)
  - `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`
  - `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T09_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T08_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`

### Live Render Staging Verification (`9d631b7efc2d310116ca822464569059356b2b50`)

- **Web root (`https://dormiostay-web.onrender.com/`)**: `200`, security headers verified (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`).
- **Direct API health & readiness**: `GET /healthz` -> `200 {"status":"ok"}`, `GET /readyz` -> `200 {"status":"ready"}` (started cleanly without Brevo credentials, without a running worker, and compatible with existing staging DB migration state).
- **Web-proxied API health & readiness**: `GET /api/v1/healthz` -> `200 {"status":"ok"}`, `GET /api/v1/readyz` -> `200 {"status":"ready"}`.
- **Unknown API routes**: Direct `/api/v1/nonexistent-t09` and proxied `/api/v1/nonexistent-t09` -> `404` JSON `{"error":{"code":"NOT_FOUND",...}}`.
- **Disabled authentication**: `GET /api/v1/auth/csrf` -> `404` (`NOT_FOUND`); `GET /openapi.json` -> `200` (`5` paths including `/api/v1/webhooks/brevo`, `auth_paths=[]`).
- **CORS**: `OPTIONS /healthz` with `Origin: https://dormiostay-web.onrender.com` -> `200` (`Access-Control-Allow-Origin: https://dormiostay-web.onrender.com`); untrusted `Origin: https://evil.example` -> `400` (no `Access-Control-Allow-Origin`).

---

## 5. Deployment Compatibility & Deferred Operational Requirements

- `httpx==0.28.1` is pinned in both `apps/api/pyproject.toml` and `apps/api/requirements.txt`.
- `AUTH_ENDPOINTS_ENABLED` remains `false`; live email worker in `render.yaml` remains disabled; no live Brevo requests or email delivery occur.
- **Deferred operational requirements (NOT yet executed on staging/production)**:
  1. Authorized staging Alembic migration `0002_email_outbox` on Neon.
  2. Required least-privilege runtime grants (`SELECT, INSERT, UPDATE ON TABLE email_outbox TO dormiostay_app`).
  3. Verified Brevo sender identity (`EMAIL_FROM_ADDRESS`) and `BREVO_API_KEY`.
  4. Secure `BREVO_WEBHOOK_SECRET` configuration.
  5. Authorized background email worker activation.
  6. Existing Redis (`rediss://...`) and `TRUSTED_PROXIES` / Render ingress verification prerequisites.
  7. Remaining security release gates (T-10 email verification, T-11 password reset, T-12 permissions/RLS, T-13 Admin MFA, T-14M native SecureStore).

---

## 6. Exact Implementation Commit Manifest (PR #18)

- `.github/workflows/ci.yml`
- `apps/api/alembic/versions/0002_email_outbox.py`
- `apps/api/app/api/v1/router.py`
- `apps/api/app/api/v1/webhooks.py`
- `apps/api/app/core/config.py`
- `apps/api/app/db/models/email_outbox.py`
- `apps/api/app/schemas/email.py`
- `apps/api/app/services/email_service.py`
- `apps/api/app/services/email_worker.py`
- `apps/api/pyproject.toml`
- `apps/api/requirements.txt`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/api/scripts/worker.py`
- `apps/api/tests/integration/test_t09_email_outbox_postgres.py`
- `apps/api/tests/unit/test_t09_email_worker.py`
- `docs/T-09 Verification Report.md`
