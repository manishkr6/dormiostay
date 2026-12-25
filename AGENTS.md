# DormioStay engineering instructions

DormioStay serves Web (`apps/web`, React/Vite) and native Android/iOS (`apps/mobile`, Expo/React Native) through one FastAPI service (`apps/api`) and one PostgreSQL database. Keep business logic in services, SQL in repositories, and client integrations on the shared `/api/v1` contract. Preserve the same-origin Web proxy, verified TLS, health/readiness endpoints and runtime dependency parity between `apps/api/pyproject.toml` (CI) and `apps/api/requirements.txt` (Render).

## Sources of authority

Read the Feature Ticket List’s **Global Context** and the entire assigned ticket, including dependencies and acceptance criteria. Consult the relevant sections of all five specifications in `docs/`:

- `Feature Ticket List.md` defines ticket scope, order and acceptance.
- `Product Requirements Document (v1 MVP).md` defines platform scope and product boundaries.
- `Technical Architecture Document.md` defines service boundaries, configuration and testing.
- `Security and Access Document.md` defines authentication, authorization and data isolation.
- `Frontend Specification Document.md` defines client behavior, including the API contract in Part D.

Preserve the specifications unless the owner explicitly requests an amendment. Establish current ticket status from verified remote main history, the ticket verification report and CI for the recorded revision.

## Brand identity and UI standards

All future DormioStay Web and native Mobile implementations must follow the authoritative two-colour brand-wordmark standard in `docs/Frontend Specification Document.md`. Reuse the centralized semantic wordmark tokens and existing `BrandWordmark` components. Use Navy `#1E1B4B` `Dormio` and Royal Violet `#6D4AFF` `Stay` on light backgrounds (native Mobile keeps `#312E81` until its redesign pass), and White `#FFFFFF` `Dormio` and Light Lavender `#C4B5FD` `Stay` on dark or photographic backgrounds. Preserve the original logo (`dormiostay-logo.png`) and do not introduce independent branding colours or duplicated wordmark implementations.

## Seven-step development workflow

1. **Existing code and requirement analysis.** Verify `origin/main`, inspect the working tree and relevant historical branches, and map acceptance criteria to existing code and tests. Classify each item as complete, reusable with changes, missing or outside scope before editing.
2. **Selective reuse plan.** Identify the source revision, files, dependencies, fixes and tests worth carrying forward. Verify historical paths and dependency versions against current main. Explain what to retain, adapt or omit.
3. **Implementation and early testing.** Work on a dedicated branch from verified main. Port only the approved scope. Exercise normal entry points, failure paths and affected callers as each change lands.
4. **Complete self-review and documentation.** Inspect the entire patch, collection and commit manifest. Map every criterion to source, test and observed result in the ticket report. Record prior evidence, new runs, skips, pending CI and deferred work separately. Check formatting and whitespace.
5. **Focused independent review.** Review the changed behavior and its evidence against the criteria. Consolidate mandatory findings. After correction, verify the affected paths and regressions without repeating unchanged audits or full suites.
6. **Controlled publication and CI.** Apply the owner approval boundaries below. Stage the explicit path allowlist, inspect the staged diff, and publish one scoped PR. Verify applicable checks from `.github/workflows/ci.yml` on the final PR revision before merging.
7. **Ticket closure.** Implementation-ready work may still await mandatory CI. Treat a ticket as closed only after acceptance evidence, independent review, merge, successful post-merge CI and any applicable staging verification. Report the PR, merge SHA, CI result and outstanding release gates to the owner. Start another ticket only with explicit owner authorization.

**One PR per ticket, including documentation.** Update all ticket verification, status, checklist and specification documents on the feature branch before pushing, opening the PR and merging. Record CI, merge and deployment as pending until they happen. Do not open a separate post-merge closure PR just to record merge SHAs or CI and deployment IDs: leave them in GitHub history, or fold them into the next ticket's PR if needed.

**Docker for local PostgreSQL tests.** If Docker is not running during local PostgreSQL or DB-07 test runs, you may run `open -a Docker` on macOS and poll `docker ps` for up to 45 seconds; if blocked by permissions, sandboxing, or a GUI prompt, stop and ask the owner, and remove only disposable containers created for that run.

## Authentication and public release

- Generate an opaque session credential from at least 32 random bytes. Store only its SHA-256 hash in `user_sessions`. Validate live account state, role, revocation, idle and absolute expiry on the server. Preserve atomic owned rotation, durable revocation and commit-before-issuance.
- Web uses one host-only session cookie (default `dormiostay_session`). The anonymous CSRF context cookie defaults to `dormiostay_csrf_anon`. Both use HttpOnly, SameSite=Lax, Path=/ and Secure in staging/production. Web login returns user data and sets the session cookie.
- For anonymous and session-authenticated Web writes, require exactly one Origin matching `FRONTEND_ORIGIN` and a valid `X-CSRF-Token`. Bootstrap through non-cacheable `GET /api/v1/auth/csrf`. Tokens have the form `anon.<issued_at>.<nonce>.<signature>` or `sess.<issued_at>.<nonce>.<signature>`. HMAC-SHA-256 signs the colon-separated type prefix, anonymous cookie context or session hash, timestamp and nonce. Preserve expiry, constant-time verification and rejection before session activity updates. Enabled auth requires CSRF protection and a strong, explicit server-side `CSRF_SECRET`.
- Native signup/login pre-auth uses resolved HTTPS, `Content-Type: application/json`, `X-Client-Type: native`, no browser Origin and no session cookie. Native login also requires `client_type: "native"` and password verification. A replacement Bearer must satisfy the same-user rotation checks. On authenticated native requests, only a validated, cookie-free HTTPS request with `Authorization: Bearer <session_token>` qualifies for the browser CSRF exemption. Reject mixed credentials and invalid Bearers without cookie fallback. Admin access is Web-only. Native credential storage and device lifecycle follow the T-14M SecureStore contract.
- Keep public authentication disabled (`AUTH_ENDPOINTS_ENABLED=false`, auth routes return 404 and are absent from OpenAPI) until the owner explicitly authorizes activation as a separate release. Verify all applicable gates in the T-06/T-07 reports: HTTPS/trusted proxy, Web CSRF/exact Origin, native pre-auth, rate limits and degraded Redis behavior, least-privilege grants, role isolation/RLS (T-12), durable lifecycle revocation, safe telemetry, offered verification/reset flows (T-10/T-11) and their delivery dependencies, separate Web Admin MFA (T-13), and native credential/device lifecycle (T-14M).

## Environment configuration

- Read `docs/Environment Configuration.md` before adding or diagnosing variables, and run `npm run env:check` before diagnosing an application failure. Report missing configuration separately from implementation defects.
- Place each variable in its owning scope: `apps/api/.env` (backend, private), `apps/web/.env.local` (`VITE_*`, public), `apps/mobile/.env.local` (`EXPO_PUBLIC_*`, public). The root `.env` is for Docker Compose only. Never put private backend credentials in client configuration.
- Never print, log, commit or otherwise expose credential values. Inspect env files programmatically by name only.
- A new supported variable needs, in the same change: the application `.env.example` entry, the `scripts/env-check.mjs` inventory and the reference document.
- Platform-managed variables (Render, EAS, GitHub Actions, Vercel) take precedence over files and stay authoritative for hosted builds. Tests stay deterministic: they never read local env files or call live providers unless the owner explicitly authorizes it.

## Database and verification

- Preserve applied migrations and a single Alembic head. Plan object-specific grants from the required operations. Test allowed and denied access on a disposable database. Migration planning and CI grants confer no authority to grant staging privileges.
- Separate the direct migration owner connection from the restricted pooled runtime role `dormiostay_app`. Preserve target guards, TLS, runtime-role verification and transaction-local user/role identity. RLS must fail closed on missing context. Check the effective disposable target and runtime role before fixture writes. Keep secrets, session credentials and private data out of source, test evidence, logs and telemetry.
- Assert the intended operation was reached. Check persisted side effects from an independent transaction, including rollback, activity, expiry and revocation where applicable. For concurrency, control ordering and completion deterministically, bound waits and cleanup, and assert final state and actual operation counts. Detect duplicate test definitions and registrations before reporting totals.
- Use real disposable PostgreSQL for database guarantees. For Redis-dependent behavior, exercise the actual Redis operations on an isolated service, including thresholds, expiry and outage fallback where applicable. Mandatory CI integration gates must reject missing configuration or opt-in, missing or duplicate identities, skips, failures, errors and invalid execution evidence.

## Owner approval and repository safety

Obtain explicit owner authorization before staging, committing, pushing, creating a PR, merging, performing destructive operations, creating a worktree, mutating a remote database, changing infrastructure or deploying manually. An authorization may cover several named steps. Preserve historical branches, shared history, existing user changes and the frontend worktree at `/Users/manish/Desktop/dormiostay-frontend`. Keep credentials and unrelated paths outside the commit allowlist.

## Operational readiness maintenance

Inspect `docs/Operational Readiness Checklist.md` for each ticket. Before publication, record any new or changed migration, grant, configuration, secret, integration or activation prerequisite. Update statuses only from actual evidence, keep unresolved and deferred items visible, and reference applicable task IDs from the verification report. Before release activation, verify the applicable readiness gates and obtain the required owner approval.
