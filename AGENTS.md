# DormioStay — Engineering Instructions (`AGENTS.md`)

Permanent, project-specific engineering instructions for all AI agents and contributors working in `/Users/manish/Desktop/dormiostay`. Follow these rules on every task unless explicitly overridden by the Project Owner.

---

## A. Project Identity & Architecture Summary

DormioStay is a verified student housing and PG/co-living marketplace monorepo:

- **Backend (`apps/api`)**: FastAPI (Python 3.12), SQLAlchemy 2.0 (async), Alembic, `asyncpg`, Pydantic v2, `pwdlib[argon2]`, Sentry.
- **Web (`apps/web`)**: React, TypeScript, Vite, Tailwind CSS, Vitest / Testing Library.
- **Mobile (`apps/mobile`)**: Expo / React Native, TypeScript, Jest.
- **Database & Hosting**: Neon PostgreSQL (pooled runtime + direct migration endpoints), Render (`dormiostay-web` static site with `/api/*` rewrite proxy to `dormiostay-api` Python web service, configured in `render.yaml`).
- **Shared Platform Contract**: One shared FastAPI backend (`apps/api`) and one shared Neon PostgreSQL database serve both `apps/web` and `apps/mobile`.

---

## B. Authoritative Reference Documents & Precedence

Five authoritative specification documents live in `docs/` and take precedence over ad-hoc assumptions:

1. `docs/Feature Ticket List.md` — ticket scope, acceptance criteria, and execution order
2. `docs/Product Requirements Document (v1 MVP).md` — MVP product scope and user flows
3. `docs/Technical Architecture Document.md` — system architecture, schema, API, and infra contracts
4. `docs/Security and Access Document.md` — auth, CSRF, rate limiting, RBAC, and RLS invariants
5. `docs/Frontend Specification Document.md` — web/mobile UI flows, states, and design tokens

**Rules:**

- Read the relevant sections of all five documents before designing or modifying any feature.
- Never alter, simplify, or overwrite these specification documents unless explicitly instructed by the Project Owner.

---

## C. Current Baseline & Completed Tickets

- **Completed on `main`**: **T-01 through T-07** (monorepo foundation, PostgreSQL schema/Alembic `0001_foundation`, API health/observability, Web/Mobile UI foundations, Render + Neon staging infrastructure, dual-transport authentication, and CSRF/Origin protection).
- Do **not** reopen, redesign, or rewrite T-01..T-07 implementations unless fixing an explicit regression or integrating a downstream requirement.
- **Staging safety posture**: `AUTH_ENDPOINTS_ENABLED` remains `'false'` in `render.yaml` and staging until the remaining security stack (**T-08 through T-12**) is integrated, verified, and approved.

---

## D. Reuse-First & Branch-Aware Workflow (MANDATORY)

Historical implementation branches for upcoming tickets already exist in this repository (`feature/t08-rate-limiting-abuse-prevention`, `feature/t09-implementation`, `feature/t09-outbox-concurrency-fix`, `feature/t10-implementation`, `feature/t11-implementation`, `feature/t12-implementation`, `feature/mobile-auth-owner-portal`, `feature/frontend-v6-welcome`).

Follow this **seven-step reuse-first development workflow** on every ticket:

1. **Read authoritative specs**: Review the relevant ticket, acceptance criteria, and invariants across all five `docs/` specification files.
2. **Inspect `origin/main`**: Verify the current approved baseline on `origin/main` and completed upstream dependencies.
3. **Inventory historical branches**: Inspect existing `feature/*` branches (`git log`, `git diff --stat`, file contents) for reusable modules, migrations, and tests.
4. **Branch cleanly from `origin/main`**: Create a dedicated branch from up-to-date `origin/main` (never commit to `main` and never blindly `git merge` stale pre-T06/T07 branches).
5. **Selectively port and reconcile**: Port verified modules/tests instead of rebuilding from scratch, and reconcile with current `main` (T-06 dual-transport auth, T-07 CSRF/Origin guards, `requirements.txt` + `pyproject.toml` parity, PostgreSQL CI).
6. **Add meaningful regression tests**: Cover new behavior and security edge cases without duplicating existing tests; verify against real PostgreSQL where applicable.
7. **Complete pre-commit closure**: Pass all applicable CI checks, `git diff --check`, focused independent review (when required), and close with an accurate `docs/T-XX Verification Report.md`.

**Separate worktrees**: Do not touch `/Users/manish/Desktop/dormiostay-frontend` (`feature/frontend-v6-welcome`) unless the task explicitly targets it.

---

## E. Repository Layout & Service Boundaries

- `apps/api/` — FastAPI service (`app/api/`, `app/core/`, `app/db/`, `app/schemas/`, `app/services/`), Alembic migrations (`alembic/versions/`), operational scripts (`scripts/`), unit/integration/security tests (`tests/`).
- `apps/web/` — React/Vite SPA (`src/`), Render route config (`config/`), Vitest suites.
- `apps/mobile/` — Expo/React Native app (`app/`, `src/`), Jest suites.
- `docs/` — Authoritative specs, architecture/deployment guides, and `T-* Verification Report.md` closure records.
- `.github/workflows/ci.yml` — Mandatory CI gates (`api`, `web`, `mobile`).
- `render.yaml` — Render staging blueprint (`dormiostay-web`, `dormiostay-api`, future T-09 worker).

Keep backend, web, and mobile concerns within their respective packages; share contracts via documented API schemas rather than cross-app imports, and preserve compatibility across both `apps/web` and `apps/mobile`.

---

## F. Security & Architecture Invariants (Non-Negotiable)

1. **Dual-Transport Authentication (T-06) & CSRF/Origin Protection (T-07)**:
   - **Web**: HttpOnly cookies (`dormiostay_access`, `dormiostay_refresh`) + double-submit CSRF cookie/header (`dormiostay_csrf` / `X-CSRF-Token`) + strict Origin/Referer validation on cookie-authenticated unsafe requests.
   - **Mobile**: `Authorization: Bearer <token>` + `X-Client-Platform: mobile` (no cookie fallback).
   - **Fail-closed**: Reject ambiguous or mixed cookie+bearer/mobile signals; never relax CSRF, Origin, or cookie flags (`HttpOnly`, `SameSite`, `Secure` in staging/prod).
2. **Auth Kill-Switch**: Respect `AUTH_ENDPOINTS_ENABLED` (`false` in staging until T-08..T-12 are complete).
3. **Least-Privilege Runtime DB Role & RLS**:
   - Runtime app traffic must connect as `dormiostay_app` (`NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`), never `neondb_owner`.
   - RLS policies must use transaction-local settings (`current_setting('app.user_id', true)`, `current_setting('app.role', true)`) with `NULLIF(..., '')::uuid` so missing context fails closed (zero rows), never errors or leaks.
4. **API Dependency Parity & Deployment Startup Compatibility (CRITICAL)**:
   - Render builds `apps/api` using `pip install -r requirements.txt` and starts `uvicorn app.main:app` with `/healthz` (`render.yaml`).
   - CI builds `apps/api` using `uv pip install -r pyproject.toml --group dev` (`.github/workflows/ci.yml`).
   - Every runtime dependency change in `apps/api/pyproject.toml` **must** be mirrored identically in `apps/api/requirements.txt` in the same commit, and startup/healthcheck compatibility must be preserved.
5. **Secrets & PII**: Never commit `.env` files, API keys, tokens, DB credentials, or raw PII; never log secrets, raw tokens, or password hashes.

---

## G. Database & Migration Rules

- **Linear Alembic chain**: Maintain a single linear migration history (`0001_foundation` -> `0002_email_outbox` -> `0003_row_level_security` -> ...). Verify `alembic heads` has exactly one head.
- **Direct vs Runtime URLs**: Run migrations with `DATABASE_URL_DIRECT` (owner role); run application queries and integration/RLS tests with `DATABASE_URL` / `TEST_DATABASE_URL` (`dormiostay_app` role).
- **Explicit Grants**: Any new table or sequence added in a migration must have explicit least-privilege `GRANT` statements for `dormiostay_app` documented and tested in CI.
- **Disposable Test Targets**: PostgreSQL integration/RLS tests must enforce disposable test databases (via `app/db/test_target.py` / `migration_guard.py`) and never target staging/production.

---

## H. CI, Local Verification & Tooling Commands

All changes must pass the exact checks enforced by `.github/workflows/ci.yml`:

### Backend (`cd apps/api`)

```bash
uv run --no-sync ruff check .
uv run --no-sync ruff format --check .
uv run --no-sync mypy
uv run --no-sync pytest
```

When PostgreSQL is running locally or in CI (`T06_POSTGRES_TEST=1` with `DATABASE_URL_DIRECT` and `TEST_DATABASE_URL` pointing to `dormiostay_app`):

```bash
uv run --no-sync pytest tests/integration/test_t06_auth_postgres.py -v --junitxml=/tmp/t06-pg-junit.xml
uv run --no-sync python scripts/check_t06_pg_junit.py /tmp/t06-pg-junit.xml
uv run --no-sync pytest tests/integration/test_t07_csrf_postgres.py -v --junitxml=/tmp/t07-pg-junit.xml
uv run --no-sync python scripts/check_t06_pg_junit.py --suite t07 /tmp/t07-pg-junit.xml
```

### Web & Root (repo root)

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

### Mobile (repo root)

```bash
npm run lint:mobile
npm run typecheck:mobile
npm run test:mobile
npm run config:mobile
```

### Git Hygiene

```bash
git diff --check
```

---

## I. Git, Branching, PR & Worktree Hygiene

- **Branching**: Always branch from up-to-date `origin/main` (`feat/<ticket>-<slug>`, `fix/<scope>`, `docs/<ticket>-<slug>`). Never commit directly to `main`.
- **Single-purpose PRs**: Keep each PR scoped to one ticket, one fix, or one documentation closure pass.
- **Branch & Worktree Preservation**: Never delete branches, force-push, or rewrite shared history; do not modify `/Users/manish/Desktop/dormiostay-frontend` unless explicitly instructed.
- **Clean pre-commit state**: Verify `git status --short --branch` and `git diff --check` before every commit; never leave stray untracked files, scratch scripts, or unrelated formatting diffs.
- **Owner Approval Boundaries**: Never push, merge, deploy, mutate Neon/Render, enable `AUTH_ENDPOINTS_ENABLED=true`, or start the next ticket without explicit Project Owner authorization.

---

## J. Ticket Execution & Verification Discipline

- Execute **one ticket at a time** in ticket order unless the Project Owner explicitly authorizes parallel or selective integration.
- Security-sensitive tickets (T-08..T-12) require full regression coverage (unit + mandatory real PostgreSQL integration/security tests where applicable) and **focused independent security review** before merge; do not repeat already-approved audits unnecessarily.
- **Duplicate-test prevention**: Verify every new test case is registered once without duplicate test definitions.
- **Accurate documentation & test counts**: Close each completed ticket with a concise `docs/T-XX Verification Report.md` reporting only directly observed file paths, symbol names, exact test counts (passed/failed/skipped), and live/CI results.
- **Evidence-based blocker reporting**: Report any blocker with the exact failing command, error output, and pending gate; never guess, skip tests, weaken assertions, or mask failures.

---

## K. Anti-Patterns to Avoid

- **Do not** start greenfield rewrites when a historical `feature/tXX-*` branch already implements the core logic.
- **Do not** merge historical pre-T06/T07 branches directly into `main`.
- **Do not** add a Python package to `apps/api/pyproject.toml` without updating `apps/api/requirements.txt`.
- **Do not** claim PostgreSQL, RLS, or cookie/CORS behavior is verified using only mocked/SQLite unit tests.
- **Do not** enable `AUTH_ENDPOINTS_ENABLED=true` on staging before T-08..T-12 are complete and approved.
- **Do not** embed transient commit SHAs, ephemeral URLs, or ticket progress logs inside `AGENTS.md`.

---

## L. T-08..T-12 Selective Integration Guidance

Integrate **one ticket at a time** onto a fresh branch from `origin/main`:

- **T-08 (Rate Limiting & Abuse Prevention)**: Port `app/core/rate_limit.py`, config/error hooks, `redis==8.2.0` (both `pyproject.toml` and `requirements.txt`), and `tests/unit/test_t08_rate_limit.py` from `feature/t08-rate-limiting-abuse-prevention`. Reconcile `auth.py` and `test_t06_auth.py` with `main` (preserving T-07 CSRF/Origin guards).
- **T-09 (Email Outbox & Brevo Delivery Worker)**: Port `0002_email_outbox.py`, `app/db/models/email_outbox.py`, `app/schemas/email.py`, `app/services/email_service.py`, `app/api/v1/webhooks.py`, `scripts/worker.py`, and `tests/unit/test_t09_email_worker.py` from `feature/t09-implementation`, **AND** immediately fold in the concurrency/batch-lock fix (`app/services/email_worker.py` + regression tests) from `feature/t09-outbox-concurrency-fix` (AUDIT-01). Ensure `dormiostay_app` grants cover `email_outbox`, check `pyproject.toml`/`requirements.txt` for any HTTP client dependency, and coordinate `render.yaml` worker activation only when ready.
- **T-10 (Email Verification & Resend)**: Port `verification_repo.py`, verification endpoints/schemas/service/email methods, and `test_t10_email_verification.py` from `feature/t10-implementation`, reconciling CSRF (`core/csrf.py`) and rate-limit (`core/rate_limit.py`) additions with `main` + T-08.
- **T-11 (Password Reset & Global Token Invalidation)**: Port `password_reset_repo.py`, reset endpoints/schemas/service/email methods, and `test_t11_password_reset.py` from `feature/t11-implementation`, reconciling `core/csrf.py`, `core/rate_limit.py`, `user_repo.py`, and `auth_service.py` with `main` + T-08..T-10.
- **T-12 (Role Permissions, RLS & DB Security Hardening)**: Selectively integrate `app/core/permissions.py`, `0003_row_level_security.py` (chain `down_revision` cleanly after `0002_email_outbox`), `app/db/session.py` fail-closed identity guards, `tests/security/*`, Gate 3b/catalog/recovery modules (`gate3b.py`, `security_catalog.py`, `recovery.py`, `release_contract.py`), and CI PostgreSQL RLS enforcement from `feature/t12-implementation` / `origin/feature/t12-implementation`. **Warning**: `feature/t12-implementation` also contains unrelated frontend/mobile V6/V7 and docs commits — extract **only** T-12 API/DB/CI files.

---

## M. Definition of Done for Every Ticket

A ticket is complete only when all of the following are true:

1. Implementation and tests satisfy all 5 authoritative docs in `docs/` without weakening security invariants.
2. All applicable CI checks (`api` lint/format/mypy/pytest + mandatory PostgreSQL suites, `web` lint/format/typecheck/test/build, `mobile` lint/typecheck/test/config) pass after the final edit.
3. `apps/api/pyproject.toml` and `apps/api/requirements.txt` are in sync (if Python deps changed).
4. `git diff --check` is clean and no unintended files (or `../dormiostay-frontend` changes) are present.
5. `docs/T-XX Verification Report.md` accurately records verified scope and test/CI results.
6. PR is reviewed, merged to `main`, and post-merge CI (plus staging verification if deployed) is green.
