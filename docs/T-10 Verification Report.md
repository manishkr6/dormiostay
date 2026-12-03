# T-10 verification report

The integration branch `feat/t10-email-verification-integration` (reusing `feature/t10-implementation` at `7ffc59c` onto `1c2f5ad1ee9265a2e8889eba71fd79a6a083f7e5`) was published as PR #20 (`e65e2d217078ace62451511d0b62a5f961044d95`), merged to `main` at `703220f68e38ea6db30b3bccfc204f01d673a9b2`, and verified on live Render staging. Status: **T-10 APPROVED — COMPLETE** (implementation, CI, staging deployment compatibility and documentation closure complete; public authentication and live email worker remain disabled pending subsequent release gates).

## Acceptance

| Ticket requirement                          | Local result and evidence                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Single use, expiry and clear errors         | PASS. Signup writes an unverified account, profile, SHA-256 verification digest and queued email in one transaction. It returns the approved 201 user response without issuing a session. A 32-byte random URL-safe credential expires after 24 hours. Equality at the expiry boundary is rejected. Web and native HTTP tests distinguish invalid, expired and consumed tokens. PG02 and PG03 exercise actual persistence, concurrency and rollback. |
| Rate-limited resend with generic response   | PASS. T-08 defines three requests per normalized email per hour, with two per hour in degraded mode. The fourth normal request or third degraded request returns 429 and Retry-After. PG03 observes identical success responses for absent, verified and eligible accounts and no extra token, queue write or session activity on rejection. There is no constant-time database execution guarantee.                                                 |
| Explainable restricted action denial        | PASS. The existing live session and account dependency precedes `require_verified_user`. The same session receives 403 EMAIL_NOT_VERIFIED before verification and 200 after it on a test-only protected route in PG03. Visit and owner routes are future integrations.                                                                                                                                                                               |
| Both-client links and asynchronous delivery | PASS for the backend contract. The HTTPS URL uses the configured frontend host and an encoded fragment so link navigation omits the credential from the HTTP request. Confirmation uses an explicit POST. No provider call occurs on signup or resend. Client association, navigation and live delivery are recorded under AUTH-04 and EMAIL-05.                                                                                                     |

## Findings and corrections

| Severity | File and symbol                                                                         | Confirmed consequence and correction                                                                                                                                                                                                                                                                                                                      | Regression evidence                                                                                                                                                                                                 |
| -------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | `auth_service.verify_email`, `resend_verification`; `user_repo.get_user_by_email_ci`    | Independent token updates could leave two usable replacements, or queue a fresh link after verification. Both operations now acquire the fresh account row FOR UPDATE before changing tokens. Verify samples the clock after acquiring the lock and conditionally consumes an unused, unexpired row.                                                      | PG02 verifies one winner and persisted timestamps. PG03 exercises competing resends and both verify/resend orderings with PostgreSQL reporting the blocked contender.                                               |
| High     | `core/csrf.py:verify_csrf`                                                              | The pre-auth exemption could ignore a presented Bearer on the new routes. Both routes now validate presented Bearers over resolved HTTPS without refreshing activity. Credential-free native JSON and exact Web Origin/CSRF paths retain their existing handling.                                                                                         | `test_action_transport_boundaries` for both routes and PG03 for rejected Web writes. Disabled route/OpenAPI and both-client error regressions passed.                                                               |
| Medium   | `core/rate_limit.py:rate_limit_resend_verification`; `auth_service.resend_verification` | A new 10/hour IP policy denied independent users on shared IPs. Only ineligible requests did an expensive dummy password check, introducing an observable account-dependent cost. Restored the approved T-08 email budget and removed the asymmetric hash work.                                                                                           | Tests 08–11 cover generic responses, normalized aliases, expiry header, healthy/degraded budgets and independent emails. Actual persisted state inspected in PG03.                                                  |
| High     | `email_service.queue_verification_email`                                                | Direct string interpolation admitted HTTP links and put action credentials in the navigation query, where access logs could record them. Use a bare configured origin, fixed HTTPS action route and encoded fragment. HTML link and name escaping remain in place.                                                                                        | `test_14_action_link_contract_format` exercises the actual queue entry, encoding, unsafe origin rejection and HTML escaping. PG02 matches the emailed token to its stored digest.                                   |
| Medium   | `verification_repo.create_verification_token`; `email_service.queue_email`              | Dynamic optional calls could silently omit persistence and concealed an incorrect asynchronous test double. Use SQLAlchemy's synchronous `session.add` contract and fix the affected T-06 mock.                                                                                                                                                           | T-06 signup, T-10 signup, PG02 actual inserts and rollback.                                                                                                                                                         |
| High     | `.github/workflows/ci.yml`, API PostgreSQL step                                         | T-06 signups now need the outbox and token grants. Earlier signups would leave due mail in T-09's test queue. Migrate and grant before signup, then exercise T-09 on the empty queue.                                                                                                                                                                     | Workflow preserves all 19 identities and finite service deadlines. Final GitHub execution is recorded on the PR.                                                                                                    |
| Medium   | `scripts/check_t06_pg_junit.py:validate_t10_pg_junit` and shared XML parser             | Unsafe test target/role and inconsistent XML wrapper totals could pass. Validate the disposable URL, restricted user, structure, counts and exact identities.                                                                                                                                                                                             | `test_29_t10_pg_junit_enforcement_checker` and exact CLI with PYTHONPATH unset. One positive and 22 negative cases exercised opt-in, target, identities, skips, failures, errors, counts and missing/malformed XML. |
| Medium   | T-10 PostgreSQL tests 01–03 and unit `test_20_exact_boundary_expiration`                | Scheduling two requests did not prove lock contention. Rollback, exact expiry and permission checks did not establish the claimed outcomes. Observe blocked PIDs, actual attempts and independent committed state, including a forced SQL failure after writes. Use a harmless DELETE with permission SQLSTATE 42501 and freeze the exact expiry instant. | All three PostgreSQL identities passed on disposable PostgreSQL 18.6. The exact-boundary unit case passed.                                                                                                          |
| Medium   | Operational checklist, AGENTS.md addition and verification report                       | Earlier documentation overstated the environment evidence and digest-only storage, used nonexistent configuration names and lacked release duties. Corrected evidence scopes, operators, dependencies, approvals, config names and retention guidance.                                                                                                    | 30 unique complete checklist rows, original AGENTS.md preserved with only the maintenance addition, explicit Prettier checks.                                                                                       |

## Execution evidence

Gemini reported 710 passes, 24 local skips, 30 T-10 unit identities, successful Ruff/mypy and 23 checklist rows before review. Those counts precede the corrections.

- Final backend suite: **714 passed, 24 skipped**. The skips are 19 opt-in mandatory service identities, four foundation database tests and one optional grant-guard fixture. The offline suite did not execute these real-service cases. The T-10 unit module contributed 34 passes.
- Ruff lint and formatting passed (72 formatted files). Strict mypy passed over `app tests scripts alembic` (72 source files). Project and Render dependencies have 11 identical pins. No Alembic revision or hosting configuration changed.
- Local restricted-role PostgreSQL 18.6: **3 passed**. The exact checker emitted `T10_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`. A private disposable cluster was removed after verification. No external service was exercised.
- Controlled PostgreSQL negative: removing the resend account lock only in a test subprocess left two active links after concurrent resends and failed PG03. The intact implementation passed the same case.
- All 19 mandatory identities collected once. No duplicate test definitions. The final PR requires six actual enforcement markers plus successful API, Web and mobile jobs.

### Mandatory integration identities

The module is shown above each group. Every listed pytest case has the `[asyncio]` parameter.

`tests.integration.test_t06_auth_postgres`

- `test_pg_01_04_concurrent_signup_and_23505_diagnostics[asyncio]`
- `test_pg_05_08_fk_23503_rollback_and_unrelated_constraint[asyncio]`
- `test_pg_09_10_types_digest_and_pinned_connection[asyncio]`
- `test_pg_11_real_commit_failure_at_http_boundary[asyncio]`
- `test_pg_12_13_durable_failures_and_expiry_boundaries[asyncio]`
- `test_pg_14_16_18_rotation_concurrency_and_non_revival[asyncio]`
- `test_pg_17_pooled_connection_identity_no_leak_before_reinit[asyncio]`

`tests.integration.test_t07_csrf_postgres`

- `test_pg_t07_rejected_csrf_preserves_activity_and_expired_revokes[asyncio]`

`tests.integration.test_t08_rate_limit_postgres`

- `test_pg_t08_rate_limited_requests_preserve_session_activity_and_writes[asyncio]`

`tests.integration.test_t09_email_outbox_postgres`

- `test_pg_t09_01_schema_and_least_privilege_grants[asyncio]`
- `test_pg_t09_02_transactional_enqueue_and_rollback[asyncio]`
- `test_pg_t09_03_concurrent_skip_locked_dispatch_and_webhook_update[asyncio]`

`tests.integration.test_t10_email_verification_postgres`

- `test_pg_t10_01_schema_and_least_privilege_grants[asyncio]`
- `test_pg_t10_02_signup_token_persistence_verify_and_concurrent_race[asyncio]`
- `test_pg_t10_03_resend_supersession_and_verified_guard[asyncio]`

`tests.integration.test_t08_rate_limit_redis`

- `test_redis_01_atomic_thresholds_and_retry_after[asyncio]`
- `test_redis_02_ttl_preserved_and_window_expiry[asyncio]`
- `test_redis_03_concurrent_atomic_increments[asyncio]`
- `test_redis_04_unavailability_fallback_and_same_endpoint_recovery[asyncio]`

## Operational readiness

DB-01–07 cover the recorded staging baseline, pending 0002 migration and object grants, T-12 RLS, backup and recovery. EMAIL-01–05 cover sender, secrets, worker hosting, retries, monitoring, controlled delivery and retention. NET-01–03 cover TLS Redis, real ingress and Web forwarding, trusted peers and resolved HTTPS. AUTH-01–09 and OPS-01–06 cover sessions, CSRF, release dependencies, end-to-end checks, limits, cost, telemetry, deployment and owner approval.

Verification-token rows store only digests. Outbox HTML and text necessarily contain the raw action link. Restrict access to those payloads, keep them out of diagnostics, and establish retention and purge evidence under EMAIL-05 before activation. Expiry prevents use after 24 hours. It does not erase the email body. The worker retains T-09's at-least-once delivery window after provider acceptance and before database commit.

Public auth remains disabled and the live worker unprovisioned. No new secret, table grant or migration is needed for disabled staging startup. T-11, T-12, T-13, T-14/T-14M, real sender and webhook configuration, association files, operational tests and explicit activation approval remain release dependencies.

## Publication, CI and live staging verification

- **PR #20:** `https://github.com/manishkr6/dormiostay/pull/20` (head `e65e2d217078ace62451511d0b62a5f961044d95`, merged into `main` at `703220f68e38ea6db30b3bccfc204f01d673a9b2`).
- **PR CI (`47062307934` on `e65e2d217078ace62451511d0b62a5f961044d95`):** `api`, `web` and `mobile` jobs all passed. `api` reported `714 passed, 24 skipped` and all six enforcement markers:
  - `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`
  - `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`
  - `T09_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T10_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
- **Post-merge CI (`47063655362` on `703220f68e38ea6db30b3bccfc204f01d673a9b2`):** `api`, `web` and `mobile` jobs all passed. `api` reported `714 passed, 24 skipped` and all six enforcement markers:
  - `T06_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`
  - `T07_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`
  - `T08_REDIS_CI_ENFORCEMENT_PASSED: total=4, mandatory=4`
  - `T09_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
  - `T10_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`
- **Live Render Staging (`703220f68e38ea6db30b3bccfc204f01d673a9b2`, `dormiostay-api` & `dormiostay-web`):**
  - Web root (`https://dormiostay-web.onrender.com/`): `200`, security headers verified (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`).
  - Direct API health/readiness (`GET /healthz`, `GET /readyz`): `200 {"status":"ok"}`, `200 {"status":"ready"}` (compatible with existing staging DB migration state, without Brevo/Redis credentials and with live email worker disabled).
  - Web-proxied API health/readiness (`GET /api/v1/healthz`, `GET /api/v1/readyz`): `200 {"status":"ok"}`, `200 {"status":"ready"}`.
  - Unknown routes (direct and proxied `/api/v1/nonexistent-t10`): `404` JSON `NOT_FOUND`.
  - Disabled auth & new T-10 routes: `GET /api/v1/auth/csrf`, `POST /api/v1/auth/verify-email` and `POST /api/v1/auth/resend-verification` return `404 NOT_FOUND`; `GET /openapi.json` returns `200` with `5` paths and `auth_paths=[]`.
  - CORS: `OPTIONS /healthz` with `Origin: https://dormiostay-web.onrender.com` returns `200` with `Access-Control-Allow-Origin`; untrusted `Origin: https://evil.example` returns `400` without `Access-Control-Allow-Origin`.

## Verification-link contract for Web and Mobile UI

Subsequent Web (`T-14` / frontend) and Mobile (`T-14M`) implementations must consume verification links using the approved fragment contract:

- **Action link format:** `https://<frontend_origin>/verify-email#token=<url_encoded_raw_token>`
- **Fragment extraction:** Clients read `token` from the URL fragment (`window.location.hash` / deep-link URI fragment) rather than query parameters so the credential is never sent in HTTP `GET` request paths or referrer/access logs.
- **Explicit confirmation:** Navigating to `/verify-email` (`GET`) must **never** consume the token; the client must extract the token from the fragment and submit an explicit `POST /api/v1/auth/verify-email` with `{"token": "..."}` (using Web `Origin` + `X-CSRF-Token`, or native HTTPS `X-Client-Type: native` + `Content-Type: application/json`).

## Commit manifest

- `.github/workflows/ci.yml`
- `AGENTS.md`
- `apps/api/app/api/deps.py`
- `apps/api/app/api/v1/auth.py`
- `apps/api/app/core/csrf.py`
- `apps/api/app/core/rate_limit.py`
- `apps/api/app/core/security.py`
- `apps/api/app/db/repositories/user_repo.py`
- `apps/api/app/db/repositories/verification_repo.py`
- `apps/api/app/schemas/auth.py`
- `apps/api/app/services/auth_service.py`
- `apps/api/app/services/email_service.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/api/tests/integration/test_t10_email_verification_postgres.py`
- `apps/api/tests/unit/test_t06_auth.py`
- `apps/api/tests/unit/test_t10_email_verification.py`
- `docs/Operational Readiness Checklist.md`
- `docs/T-10 Verification Report.md`
