# T-13 independent Admin MFA security review

**T-13 IMPLEMENTATION MERGED — CI AND STAGING SMOKE VERIFIED**

The integration branch is `feat/t13-admin-mfa-integration`. Remote main and the local base were independently verified at `08b409da4e47979681f7bf351d35690c99534ec2`. The supplied staging deployment record names `a2b8435ae3ca7407b215df956a85f613f01e9e16`, with migration 0001 and disabled public authentication and worker. This review used the local workspace and GitHub's branch refs. The existing frontend worktree remains at `2d1dbaf`. The preliminary manifest contained 18 modified and nine new paths, excluding the Finder Icon.

## Original acceptance

| T-13 requirement                                                      | Review outcome and evidence                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| An Admin without completed MFA cannot call privileged Admin endpoints | The Web primary login issues only a hashed, purpose-bound challenge. The privileged session check depends on persisted Web-session MFA and current account state. The offline HTTP test denies access before enable and permits it afterward. Real RLS and native-denial evidence is gated by T13_PG.                                                  |
| Recovery codes work once                                              | Enable returns ten unique 80-bit codes. The store holds normalized SHA-256 digests, a uniqueness constraint and a consumed timestamp. The conditional write, challenge consumption and session insert share a transaction. T13_PG 02 retries the same code under a fresh challenge. T13_PG 03 checks contention and rollback. Real executions pending. |
| Tenant or Owner login cannot produce an Admin session                 | Public signup accepts Tenant/Owner, ordinary login refuses Admin, and dedicated login checks active verified Admin after locking. Public auth and permission regressions passed offline.                                                                                                                                                               |
| Bootstrap, QR setup, stricter limits and shorter sessions             | CLI requires an explicit address and hidden interactive password, uses existing strength checks and Argon2id, creates the verified active account and appends an audit event atomically. Setup returns the authenticator provisioning URI and manual secret. Limits and lifetimes are detailed below. QR rendering belongs to the Web client.          |

## Mandatory review findings

| Severity and location                               | Consequence in preliminary patch                                                                                                                                                                                     | Correction and verification                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High · `admin_login`                                | SQLAlchemy refreshed both aliases to the same user after password verification. A reset during login could leave the old proof accepted.                                                                             | Capture the verified hash before locking. Check fresh hash, state, verified email and lockout after locking. A focused test mutates the same instance during refresh and verifies zero issued challenges.                                                                                                                        |
| High · challenge and credential services            | Opposite account/challenge lock orders could deadlock with reset or supersession. Sampling time before waiting could accept expired challenges. A pending secret was reusable outside the originating setup context. | Resolve owner, lock account, lock challenge, then check purpose, consumption and expiry. Pending enrollment is bound to the originating challenge or authenticated session digest. Enrolled accounts require a live MFA session and password to start rotation. CI tests exercise reset, ban, suspension, rotation and rollback. |
| High · `get_session`, `require_admin`, MFA rotation | Detached request objects and earlier authentication transactions could outlive revocation or supply an unrelated identity to RLS.                                                                                    | Lock and verify the account and cookie-backed MFA session inside the privileged transaction. Derive the RLS UUID from the database. Revalidate regeneration and rotation in their write transaction. Forged-object and native-denial tests passed offline.                                                                       |
| High · bootstrap CLI and audit insert               | A different bootstrap email could create a second Admin. The permanent runtime login was used for provisioning. ORM audit inserts requested returned columns that the system RLS policy cannot read.                 | Dedicated temporary bootstrap login, effective identity check, serialized one-time check and separate append-only audit INSERT without RETURNING. The restricted-role CI fixture tests concurrent distinct addresses and SQL failure before commit.                                                                              |
| High · CSRF, cookie selection and rate limiting     | Authenticated rejected writes could slide idle expiry. Mixed session/challenge cookies could overwrite an unrelated session. Replacing a challenge renewed its entire verification budget.                           | Reject mixed credentials and native Admin writes early, suppress pre-handler activity, and share the login verification budget across challenges for an account. HTTP tests cover all five POSTs with absent token, wrong Origin and duplicate Origin.                                                                           |
| High · `totp.py`, deployment configuration          | Text length and character variety substituted for key decoding. Non-ASCII digits reached the constant-time comparator. A missing key permitted partial deployed auth activation.                                     | Require canonical base64url encoding of 32 key bytes, validate before deployed activation, reject non-ASCII TOTP. RFC vector, tamper, cross-user AAD, nonce variation, replay and missing-key tests passed offline.                                                                                                              |
| High · 0004 policy and migration order              | A missing UUID GUC satisfied the system predicate. Ordinary sessions and password resets referenced new objects during mandatory 0002/0003 suites.                                                                   | Explicit empty system UUID with system role, deferred MFA field, ordinary inserts omit the field and ordinary lifecycle calls avoid the challenge table. Earlier migration stages still run their original tests. The pre-0004 SQLite reset regression passed.                                                                   |
| High · integration fixtures and checker             | Empty tables could satisfy isolation tests. Unchecked fixture targets, synthetic rollback, unbounded scheduling and contradictory outer JUnit totals weakened the gate.                                              | Guard both URLs and effective connections, seed rows, check SQLSTATE, use observed PostgreSQL lock waits, force a SQL error, inspect independently, and validate aggregate counts and role-specific URLs. Checker CLI positive and negative tests passed with PYTHONPATH unset.                                                  |
| Medium · schema evidence                            | A lower bound on the table count allowed missing or unexpected tables to pass.                                                                                                                                       | Assert exact table identities. Preserve 0001–0003 unchanged and a single Alembic head.                                                                                                                                                                                                                                           |

## Authentication contract

All paths below use `/api/v1/auth/admin`. POST `/login` issues a five-minute challenge. POST `/mfa/setup` stages the pending secret. POST `/mfa/enable` or `/mfa/verify` issues the authenticated cookie after database commit and clears the challenge. POST `/mfa/recovery-codes/regenerate` requires the current password and live MFA session. GET `/session` checks privileged access. Sensitive success responses carry no-store. Session and challenge cookies are host-only, HttpOnly, SameSite=Lax, Path=/ and Secure in deployed environments. Admin idle and absolute limits are 15 minutes and eight hours.

The challenge and session use independent 32-byte opaque random credentials with SHA-256 persistence. Existing enrolled accounts receive login-purpose challenges. Setup returns a 160-bit TOTP secret. AES-256-GCM uses a fresh 96-bit nonce, authenticated user-ID binding and a versioned envelope. Verification accepts six ASCII digits at the 30-second step or either adjacent step. The persisted last accepted step must increase. Regeneration invalidates outstanding codes, challenges and sessions. The application JSON logger discards arbitrary message text, SQL parameters are hidden, and Sentry discards request bodies, locals and exception details.

| Limit per 15 minutes                                  | Redis | Degraded process-local |
| ----------------------------------------------------- | ----: | ---------------------: |
| Login, normalized email                               |     3 |                      2 |
| Login, trusted client IP                              |    10 |                      5 |
| MFA, challenge/session and login verification account |     5 |                      3 |
| MFA, trusted client IP                                |    15 |                      5 |

The existing T-08 Redis evaluation, atomic increment/expiry and 429 Retry-After handling are reused. The four Redis identities include real thresholds, TTL and outage/recovery. The account budget prevents a new password-authenticated challenge from resetting verification attempts. Exact Web Origin and applicable anonymous or session CSRF are checked before writes. No new native CSRF exemption was added.

## Database and execution evidence

The single chain is `0001_foundation → 0002_email_outbox → 0003_row_level_security → 0004_admin_mfa`. Nullable `user_sessions.mfa_verified_at` preserves existing rows. The three new tables have forced RLS with command-specific system SELECT, INSERT and UPDATE predicates. Session-bound Admin context derives from the live cookie, account and persisted MFA in a verified transaction. The T-12 shared-runtime custom-GUC limitation continues to apply. A compromised database login with arbitrary SQL remains outside that isolation guarantee.

T13_PG 01 exercises schema, grants, populated-denial checks, bootstrap rollback and duplicate refusal, downgrade and re-upgrade. T13_PG 02 drives the HTTP contract, outbox projection, native denial, repeated TOTP and recovery-code reuse. T13_PG 03 checks SQL rollback of challenge, session, TOTP and recovery state, a same-challenge race, overlapping rotations, and invalidation during password change, suspension, ban and credential rotation. Contention tests observe PostgreSQL blockers before commit and assert independently persisted counts. These are registered CI obligations until an actual service run succeeds.

Gemini reported 737 passes and 34 skips before corrections. Independent final backend run produced **739 passed, 34 skipped, 70 warnings**. All 773 collected node IDs were unique. Static inspection found no duplicate test definitions. Ruff lint, explicit Ruff formatting and strict Mypy passed over the 89-file backend. All 12 runtime dependency pins match across manifests and the installed environment, including `cryptography==51.0.0`. No tracked API lockfile exists. Disabled-auth route and OpenAPI tests passed. No disposable PostgreSQL binary or running Docker socket was available for a local service run.

The following manifest records exact mandatory checker identities. Each has the `[asyncio]` suffix. All 29 matched actual pytest collection. PR #26 (`bda4f594791ab14247a116be22f697db6a6fe218`) PR CI (`47146583034`, jobs `api` `144396141719`, `web` `144396141447`, `mobile` `144396141393`) and push CI (`47146453710`) passed **739 passed, 34 expected skips** and all nine integration enforcement markers (`T06_PG: 7/7`, `T07_PG: 1/1`, `T08_PG: 1/1`, `T08_REDIS: 4/4`, `T09_PG: 3/3`, `T10_PG: 3/3`, `T11_PG: 3/3`, `T12_PG: 4/4`, `T13_PG: 3/3` executed after `alembic upgrade 0004_admin_mfa` = 29/29 mandatory executions). PR #26 merged into `main` at `3b16acd5748b99f90245792e1f9328d63f1c0292`, and post-merge CI (`47148247391`, jobs `api` `144402176066`, `web` `144402176069`, `mobile` `144402175304`) passed **739 passed, 34 expected skips** and all nine enforcement markers (29/29 mandatory executions).

Render staging automatically deployed `3b16acd5748b99f90245792e1f9328d63f1c0292` to `dormiostay-api` (`8261806406`) and `dormiostay-web` (`8261806345`). Non-mutating smoke tests verified: Web root `200` with security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`); direct `/healthz` & `/readyz` `200` and Web-proxied `/api/v1/healthz` & `/api/v1/readyz` `200`; unknown API route JSON `404`; trusted Origin `https://dormiostay-web.onrender.com` CORS `200` vs untrusted Origin `https://evil.example` `400` without `Access-Control-Allow-Origin`; 5-path `/openapi.json` (`auth_or_admin_paths=[]`); all previously disabled T-06/T-10/T-11 auth endpoints and all six new T-13 Admin endpoints (`POST /api/v1/auth/admin/login`, `/admin/mfa/setup`, `/admin/mfa/enable`, `/admin/mfa/verify`, `/admin/mfa/recovery-codes/regenerate`, `GET /api/v1/auth/admin/session`) returning `404` JSON `NOT_FOUND`; live email worker disabled; and startup compatibility with existing `0001_foundation` without newly provisioned migrations `0002`–`0004`, runtime grants, `TOTP_ENCRYPTION_KEY`, admin bootstrap role/account, Brevo, or Redis credentials. Ordinary health/readiness responses do not verify live MFA or RLS enforcement.

**T06_PG** · `tests.integration.test_t06_auth_postgres`

- `test_pg_01_04_concurrent_signup_and_23505_diagnostics[asyncio]`
- `test_pg_05_08_fk_23503_rollback_and_unrelated_constraint[asyncio]`
- `test_pg_09_10_types_digest_and_pinned_connection[asyncio]`
- `test_pg_11_real_commit_failure_at_http_boundary[asyncio]`
- `test_pg_12_13_durable_failures_and_expiry_boundaries[asyncio]`
- `test_pg_14_16_18_rotation_concurrency_and_non_revival[asyncio]`
- `test_pg_17_pooled_connection_identity_no_leak_before_reinit[asyncio]`

**T07_PG** · `tests.integration.test_t07_csrf_postgres`

- `test_pg_t07_rejected_csrf_preserves_activity_and_expired_revokes[asyncio]`

**T08_PG** · `tests.integration.test_t08_rate_limit_postgres`

- `test_pg_t08_rate_limited_requests_preserve_session_activity_and_writes[asyncio]`

**T08_REDIS** · `tests.integration.test_t08_rate_limit_redis`

- `test_redis_01_atomic_thresholds_and_retry_after[asyncio]`
- `test_redis_02_ttl_preserved_and_window_expiry[asyncio]`
- `test_redis_03_concurrent_atomic_increments[asyncio]`
- `test_redis_04_unavailability_fallback_and_same_endpoint_recovery[asyncio]`

**T09_PG** · `tests.integration.test_t09_email_outbox_postgres`

- `test_pg_t09_01_schema_and_least_privilege_grants[asyncio]`
- `test_pg_t09_02_transactional_enqueue_and_rollback[asyncio]`
- `test_pg_t09_03_concurrent_skip_locked_dispatch_and_webhook_update[asyncio]`

**T10_PG** · `tests.integration.test_t10_email_verification_postgres`

- `test_pg_t10_01_schema_and_least_privilege_grants[asyncio]`
- `test_pg_t10_02_signup_token_persistence_verify_and_concurrent_race[asyncio]`
- `test_pg_t10_03_resend_supersession_and_verified_guard[asyncio]`

**T11_PG** · `tests.integration.test_t11_password_reset_postgres`

- `test_pg_t11_01_schema_and_least_privilege_grants[asyncio]`
- `test_pg_t11_02_forgot_reset_atomic_revocation_and_rollback[asyncio]`
- `test_pg_t11_03_concurrent_reset_race_and_login_serialization[asyncio]`

**T12_PG** · `tests.security.test_postgres_rls_integration`

- `test_pg_t12_01_rls_catalog_role_and_migration_reversibility[asyncio]`
- `test_pg_t12_02_cross_user_isolation_missing_malformed_and_trigger[asyncio]`
- `test_pg_t12_03_pooled_connection_isolation_and_auth_bootstrap[asyncio]`
- `test_pg_t12_04_migrated_reset_and_rotation[asyncio]`

**T13_PG** · `tests.security.test_t13_admin_mfa_postgres`

- `test_pg_t13_01_schema_rls_grants_and_migration_reversibility[asyncio]`
- `test_pg_t13_02_admin_mfa_lifecycle_replay_and_rls_context[asyncio]`
- `test_pg_t13_03_concurrent_mfa_verification_and_rollback[asyncio]`

## Operational readiness and publication

DB-06 and DB-07 require a recoverable snapshot, separate authorization and owner-run 0002, 0003 and 0004 migrations in order. Verify the restricted pooled runtime role, inherited access to the session MFA timestamp, system-only policies, grants on MFA tables, missing-context denials, the status-only outbox view and rollback/reuse. No migration conveys staging grants.

AUTH-06 requires an independently backed-up random encryption key and a controlled recovery drill. After explicit staging approval, use a temporary direct `dormiostay_bootstrap` login without elevated attributes, role memberships, object ownership or schema CREATE. Limit grants to schema USAGE and the user/audit columns listed in the CI bootstrap fixture. Supply the connection through `ADMIN_BOOTSTRAP_DATABASE_URL` and the authorized address through `INITIAL_ADMIN_EMAIL`. From `apps/api`, run `python -m scripts.create_admin` in the activated environment with a private interactive terminal. Verify one account and one audit event, retire the bootstrap credential, enroll on the controlled Web origin and store the ten recovery codes offline. Record only redacted evidence. AUTH-02, AUTH-08, AUTH-09, client lifecycle and delivery gates remain open. Public authentication and the live email worker remain disabled.

Prepublication checkpoint: local integration branch based on the verified main SHA above, with the exact working-tree allowlist below. Publication requires staging only this manifest, inspecting the staged patch, using the owner-specified commit message, pushing the integration branch and opening one PR to main. Require API, Web and Mobile on the same final head, all nine actual enforcement markers and all 29 passing mandatory identities. The PR and CI records supersede this prepublication snapshot. Merge, remote database changes, deployment and activation require separate owner action.

## Exact changed-file manifest

31 scoped paths. The pre-existing Finder Icon is excluded.

- `.github/workflows/ci.yml`
- `apps/api/alembic/versions/0004_admin_mfa.py`
- `apps/api/app/api/deps.py`
- `apps/api/app/api/v1/auth.py`
- `apps/api/app/core/config.py`
- `apps/api/app/core/csrf.py`
- `apps/api/app/core/permissions.py`
- `apps/api/app/core/rate_limit.py`
- `apps/api/app/core/totp.py`
- `apps/api/app/db/models/__init__.py`
- `apps/api/app/db/models/admin_mfa.py`
- `apps/api/app/db/repositories/admin_mfa_repo.py`
- `apps/api/app/db/repositories/session_repo.py`
- `apps/api/app/db/session.py`
- `apps/api/app/schemas/auth.py`
- `apps/api/app/services/admin_mfa_service.py`
- `apps/api/app/services/auth_service.py`
- `apps/api/pyproject.toml`
- `apps/api/requirements.txt`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/api/scripts/create_admin.py`
- `apps/api/tests/integration/test_t08_rate_limit_redis.py`
- `apps/api/tests/security/test_permissions.py`
- `apps/api/tests/security/test_t13_admin_mfa_postgres.py`
- `apps/api/tests/security/test_transaction_and_migration.py`
- `apps/api/tests/unit/test_models.py`
- `apps/api/tests/unit/test_t09_email_worker.py`
- `apps/api/tests/unit/test_t11_password_reset.py`
- `apps/api/tests/unit/test_t13_admin_mfa.py`
- `docs/Operational Readiness Checklist.md`
- `docs/T-13 Verification Report.md`
