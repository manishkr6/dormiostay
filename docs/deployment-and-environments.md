# DormioStay — Deployment and Environments Guide

**Document Version:** 1.2.0
**Associated Ticket:** T-05 (Render Deployment & Environments)
**Target Environments:** Development, Staging, Production
**Platforms:** Web Frontend (Render Static Site), API Backend (Render Python Web Service), Native Mobile (EAS Build / Local Toolchain)

---

## 1. System Architecture & Hosting Overview

DormioStay follows a cloud-native, decoupled monorepo architecture designed for cost efficiency, strong security isolation, and rapid deployment.

```text
[ Web Client ] --------> Render Static Site (dormiostay-web)
                           │  - Source: apps/web, Branch: main
                           │  - Rewrites: /* -> /index.html (React Router SPA fallback)
                           │  - Proxy: /api/* -> https://dormiostay-api.onrender.com/api/*
                           ▼
[ Mobile Client ] ------> Hosted FastAPI Web Service (dormiostay-api)
                           │  - Python 3.12, Uvicorn ASGI, Plan: free, Branch: main
                           │  - Liveness: /healthz | Web Probe: /api/v1/healthz | Readiness: /readyz
                           ├──> Neon PostgreSQL (Serverless / Branching / PgBouncer)
                           ├──> Upstash Redis (Serverless / Rate Limiting / Cache)
                           ├──> Cloudflare R2 (Private Verification Documents)
                           ├──> Cloudinary (Public Listing Photos)
                           └──> Brevo (Transactional Email Outbox)
```

| Layer                | Hosting Provider             | Deployment Unit                        | Monorepo Source                                                                          |
| -------------------- | ---------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Web Frontend**     | Render Static Site           | Global CDN Static Site                 | `apps/web` (build: `npm ci && npm run build`, publish: `apps/web/dist`, branch: `main`)  |
| **API Backend**      | Render Web Service           | Python 3.12 Web Service (`plan: free`) | `apps/api` (`pip install -r requirements.txt`, `uvicorn app.main:app`, branch: `main`)   |
| **Email Worker**     | Render Cron Job _(Deferred)_ | Python Scheduled Job                   | `apps/api` (`scripts/worker.py` scheduled after T-09 delivery)                           |
| **Database**         | Neon Serverless PostgreSQL   | Managed PostgreSQL 18                  | Connection pooled for runtime, direct for migrations                                     |
| **Cache & Limiting** | Upstash Redis                | Serverless Redis                       | Redis protocol (`REDIS_URL` with `rediss://` TLS in staging/prod; REST-only unsupported) |
| **Native Mobile**    | EAS Build / Local CLI        | Android AAB / iOS IPA                  | `apps/mobile` (Expo SDK 57 / React Native 0.86.3)                                        |

> [!CAUTION]
> The Blueprint targets the verified staging API origin. Confirm both the service identity and HTTPS health before changing the destination.

---

## 2. Environment Matrix & Isolation Strategy

DormioStay strictly isolates development, staging, and production environments across client applications, compute services, and data layers.

| Dimension               | Development                                            | Staging (T-05 Baseline)                                                   | Production (Future Launch)                         |
| ----------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------- | -------------------------------------------------- |
| **Web Frontend URL**    | `http://localhost:5173`                                | `https://dormiostay-web.onrender.com`                                     | `https://dormiostay.com`                           |
| **Backend API URL**     | `http://localhost:8000`                                | `https://dormiostay-api.onrender.com`                                     | `https://api.dormiostay.com`                       |
| **Web Proxy / Routing** | Vite dev server proxy (`/api` -> `localhost:8000`)     | Render Static Site rewrite (verified API origin first, then SPA fallback) | Render Static Site rewrite / Custom domain routing |
| **Render Service Plan** | N/A (Local)                                            | `plan: free` (stateless compute)                                          | `plan: starter` ($7/mo Always-On)                  |
| **Render Branch**       | Local working branch                                   | `main`                                                                    | `main`                                             |
| **`APP_ENV` Value**     | `development`                                          | `staging`                                                                 | `production`                                       |
| **Database Target**     | Local PostgreSQL (Docker `5433`) or disposable test DB | Neon `staging` branch (isolated test data)                                | Neon `production` primary branch                   |
| **Database Pooling**    | Direct connection or local pool                        | Neon Pooled Connection (`-pooler`)                                        | Neon Pooled Connection (`-pooler`)                 |
| **Database Migrations** | Guarded disposable test DB (`TEST_DATABASE_NAME`)      | One approved revision at a time through the DB-07 guard                   | ALL remote migrations DISABLED in T-05             |
| **Redis Cache Target**  | Local Redis (Docker `6380`) or Upstash dev DB          | Dedicated Upstash staging DB                                              | Dedicated Upstash production DB                    |
| **Mobile App Variant**  | `development` (`app.dormiostay.mobile.development`)    | `preview` (`app.dormiostay.mobile.preview`)                               | `production` (`app.dormiostay.mobile`)             |
| **Mobile API Target**   | Local HTTPS tunnel / dev server                        | `https://dormiostay-api.onrender.com/api/v1`                              | `https://api.dormiostay.com/api/v1`                |
| **Document Storage**    | Local stub / dev R2 bucket                             | Staging R2 bucket (`dormiostay-docs-staging`)                             | Production R2 bucket (`dormiostay-docs-prod`)      |
| **Email Delivery**      | Development mock (console status)                      | Staging Brevo sender (test accounts only)                                 | Verified domain production sender                  |
| **Telemetry (Sentry)**  | Disabled / local mock                                  | Staging Sentry DSN (redacted PII)                                         | Production Sentry DSN (redacted PII)               |

---

## 3. Render Infrastructure as Code (`render.yaml`)

DormioStay's Render infrastructure is managed via `render.yaml` at the repository root.

### 3.1 Web Application (`dormiostay-web`)

- **Runtime:** `static`
- **Branch:** `main`
- **Build Command:** `npm ci && npm run build`
- **Publish Directory:** `./apps/web/dist`
- **Routing Rules:**
  1. `/api/*`: rewrite to `https://dormiostay-api.onrender.com/api/*`.
  2. `/*` -> `/index.html` (Type: `rewrite`): Single Page Application (SPA) client-side routing fallback.
- **Security Headers:**
  - `X-Frame-Options: DENY` (prevents clickjacking)
  - `X-Content-Type-Options: nosniff` (prevents MIME sniffing)
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(self), payment=()`. Our own pages may ask for the visitor's position, for "Use current location" on the host application; embedded pages may not. The browser still asks the visitor first.

### 3.2 FastAPI Backend (`dormiostay-api`)

- **Runtime:** `python` (Python 3.12.9 pinned)
- **Plan:** `free` (explicitly declared; 512 MB RAM, 0.1 CPU, spun down after 15m inactivity)
- **Branch:** `main`
- **Root Directory:** `apps/api`
- **Build Command:** `pip install -r requirements.txt`
  The application alone resolves client IP and HTTPS from explicitly trusted peers. Before public auth activation, verify the actual Render ingress and same-origin Web rewrite, confirm distinct clients and native HTTPS, and configure the verified peer IPs/CIDRs through `TRUSTED_PROXIES` (CSV or JSON list). The empty default ignores forwarding headers. Redis protocol URLs use the deployment trust store and accept no query options.

- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT --no-proxy-headers`
- **Health Check Path:** `/healthz` (liveness check with zero database dependency)
- **Readiness Check Path:** `/readyz` (verifies database connectivity)
- **Environment Variables:**
  - `PYTHON_VERSION`: `3.12.9`
  - `APP_ENV`: `staging`
  - `DATABASE_URL`: `sync: false` (pooled runtime connection configured via dashboard)
  - `FRONTEND_ORIGIN`: `fromService` -> `dormiostay-web` `RENDER_EXTERNAL_URL` (exact assigned CORS origin)
  - `SENTRY_DSN`: `sync: false` (backend telemetry)
  - `REQUEST_ID_HEADER`: `X-Request-ID`
  - `DATABASE_CONNECT_TIMEOUT_SECONDS`: `5.0`
- **Disk:** Stateless (no persistent disk attachment; all uploads use presigned Cloudinary/R2 links)

### 3.3 Email Worker (Cron Job — T-09 Dependency)

- **Status:** Unprovisioned / commented out in `render.yaml`.
- **Reason:** T-09 delivered `scripts/worker.py`. The cron job (`* * * * *`) stays off until the owner approves its hosting and cost (`EMAIL-04`). Until a worker runs, emails stay `queued`.
- **Staging without a cron job (opt-in):** set `EMAIL_WORKER_IN_PROCESS_ENABLED=true` on the API service. The API then polls the outbox itself, every `EMAIL_WORKER_POLL_INTERVAL_SECONDS` (default 30, at least 5).
  - It is for **single-instance staging only**. It is off by default, and the API refuses to start with it when `APP_ENV=production`. Keep it off, or turn it off, wherever a cron job or dedicated worker runs. An overlap is still safe, because each email is claimed with `FOR UPDATE SKIP LOCKED`.
  - Set `BREVO_API_KEY` and `EMAIL_FROM_ADDRESS` first. In email development mode the loop marks queued emails as accepted **without sending them**, and logs `EMAIL_WORKER_SIMULATED_SENDS`.
  - The free API service sleeps when idle, and the loop sleeps with it. Emails then wait for the next request. While the API is awake, polling keeps the Neon compute awake too.
  - A shutdown lets the current email finish, for at most 15 seconds. A process killed during a send can send that email twice, as with `scripts/worker.py`.
  - Log codes: `EMAIL_WORKER_STARTED`, `EMAIL_WORKER_BATCH_PROCESSED`, `EMAIL_WORKER_BATCH_FAILED`, `EMAIL_WORKER_STOPPED`. The hosted log format omits message text, so the error class appears only in local tools.

---

## 4. Web API Routing & Reverse Proxy Verification Procedure

DormioStay's security specification mandates same-origin cookie authentication for the Web client.

### 4.1 The `onrender.com` Public Suffix List (PSL) Boundary

Under Render's default domain structure, services receive subdomains such as:

- Frontend: `https://dormiostay-web.onrender.com`
- Backend: `https://dormiostay-api.onrender.com`

**Critical Browser Constraint:** `onrender.com` is listed in the Mozilla Public Suffix List (PSL). Browsers treat distinct subdomains under a public suffix as separate eTLD+1 sites (cross-site). Therefore, direct cross-subdomain `fetch` calls cannot set or send `SameSite=Lax` cookies.

### 4.2 Staging API rewrite

The first rule forwards `/api/*` to `https://dormiostay-api.onrender.com/api/*`. Render substitutes the matched suffix for the destination wildcard. The second rule serves React Router deep links from `/index.html`. After deployment, check that versioned health and readiness return JSON through the web origin and that an unknown API path returns an API 404.

---

## 5. Database Strategy & Migration Management (Neon PostgreSQL)

DormioStay uses Neon Serverless PostgreSQL with pgvector and connection pooling.

### 5.1 Connection Strings

Two separate connection strings are used:

1. **Pooled Runtime Application String (`DATABASE_URL`):**
   - Format: `postgresql+asyncpg://dormiostay_app:<password>@ep-<id>-pooler.<region>.aws.neon.tech/neondb?sslmode=verify-full` (`session.create_engine()` uses the system CA trust store via `ssl.create_default_context()` with `CERT_REQUIRED` and `check_hostname=True` when no explicit PostgreSQL TLS policy applies, preserves explicit CA trust via `PGSSLROOTCERT`/`~/.postgresql/root.crt`, and fails closed before transport on unsupported client-cert/key/CRL/protocol policies, invalid `HOME`/`~/.postgresql` paths, or dangling symlinks).
   - Uses Neon's built-in PgBouncer pooler (`-pooler`).
   - Connects as the restricted `dormiostay_app` role (`NOSUPERUSER`, `NOBYPASSRLS`).
2. **Direct Unpooled Migration String (`DATABASE_URL_DIRECT`):**
   - Format: `postgresql://neondb_owner:<password>@ep-<id>.<region>.aws.neon.tech/neondb?sslmode=require`
   - Bypasses PgBouncer (pooler mode interferes with DDL locks and transactional schema modifications).
   - Connects as the administrative migration role.

### 5.2 Controlled Alembic Migration Execution & Strict Migration Safety Policy

Migrations are **never** executed automatically during web service startup (`uvicorn app.main:app`). Running migrations at startup can cause race conditions during horizontal scaling or deployment rollouts.

To prevent accidental data loss or target misconfiguration, `app.db.migration_guard` enforces an executable, fail-closed policy:

1. **Local Disposable Test Migrations: PERMITTED under existing T-03 safeguards:**
   - If `TEST_DATABASE_NAME` is set, the target database must match `dormiostay_t03_test_[a-z0-9_]+` on `127.0.0.1`, `localhost`, or `::1`.
   - Accepted `localhost` targets are canonicalized to a literal loopback IP (`127.0.0.1`) before connection, preventing DNS resolution from redirecting to remote destinations. IPv6 loopback (`::1`) is supported safely.
   - Both upgrades and downgrades are permitted for local integration test suites.
   - Safe TLS configuration via `sslmode=require` (or `ssl=require`) is preserved and supported. Target parameter overrides (e.g. `host=`, `port=`, `database=`, `dsn=`, `service=`, `server_settings=`) and conflicting/duplicate TLS parameters (e.g. `ssl=disable&ssl=require`, `sslmode=require&ssl=require`) are strictly rejected.
2. **Remote Alembic Migrations: staging only, through the guard:**
   - Staging moves one reviewed revision at a time with `MIGRATION_MODE=incremental`, as described in `docs/DB-07 Incremental Staging Migration Guard.md`. Each step needs its own Owner approval and a new snapshot. The original mode accepts only an empty staging schema.
   - Production upgrades, all remote downgrades, and offline SQL generation for remote databases stay **disabled**.
   - Any other remote target is rejected before any SQL, DDL, or migration output is generated.
3. **No Caller-Controlled Authorization Override:**
   - Self-declared `APPROVED_STAGING_*` environment variables cannot authorize remote execution.
   - `MIGRATION_ACTION=upgrade` cannot bypass downgrade protection; programmatic `command.downgrade()` and CLI downgrade arguments are detected fail-safe.
4. **Current Infrastructure & Review Status:**
   - Local disposable test database migrations: **PERMITTED** under existing safeguards.
   - Remote Alembic migrations: staging only, through the DB-07 guard. Production: **DISABLED**.
   - Neon staging database provisioning: **VERIFIED** (`br-weathered-dust-bim5fibs` / `ep-cold-smoke-bir1s74t`, now at `0018_property_reviews`).
   - Independent Neon identity verification: **VERIFIED** (Gate 4 read-only audit passed; production `br-holy-lake-bi0hc1lu` untouched).
   - Staging migrations and grants: `0002` to `0016` were applied one at a time on 26 December 2026, followed the same day by all 19 reviewed grants. `0017` and `0018` and their grants were verified on 31 December 2026. `dormiostay_app` holds exactly the 167 privileges in the allowlist. Runtime checks beyond catalog reads and an empty listing search are **PENDING** (`docs/DB-07 Incremental Staging Migration Guard.md`, sections 8 and 9).
   - Production migrations and grants: **PENDING**. None has been applied, and the guard rejects production.
   - Render API destination and live `/api/v1/*` proxy routing: **VERIFIED** (direct & proxied `/healthz`, `/readyz`, 404 JSON, CORS, security headers, and live cold-start `WakingBanner` flow verified).
   - Both staging services deployed from `main` (`dormiostay-web` at `17594a74495a979a34ac973b13dd7f16fa11729f` / auto-deploying on doc merge; `dormiostay-api` at `5c1add50ce1349df7bea673b1a065afb6fcd6fd0`).

---

## 6. Health & Readiness Probes, Cold Starts & Waking Banner

### 6.1 Probe Endpoints

- **Platform Liveness Probe (`GET /healthz`):**
  - Returns `{"status": "ok"}` with HTTP 200.
  - Zero external dependencies (does not touch PostgreSQL or Redis).
  - Used by Render's health check runner to determine container health.
- **Web Startup Probe (`GET /api/v1/healthz`):**
  - Mounted under `api_router` (`/api/v1`) for consumption by the Web frontend.
  - Returns `{"status": "ok"}` with HTTP 200.
- **Readiness Probe (`GET /readyz` and `GET /api/v1/readyz`):**
  - Executes a database connectivity check with a 5-second timeout (`database_connect_timeout_seconds`).
  - Returns `{"status": "ready"}` with HTTP 200 if database is reachable.
  - Returns `{"status": "unavailable"}` with HTTP 503 if database check fails.

### 6.2 Render Free-Tier Sleeping Behavior & Frontend Defense

- On Render's Free tier, the web service automatically spins down (sleeps) after **15 minutes of inactivity**.
- The next incoming request triggers a cold start, which takes approximately **40–70 seconds**.
- **Frontend Startup Probe & Waking Banner:**
  - Upon web application mount, `<StartupProbe />` (`apps/web/src/components/ui/startup-probe.tsx`) issues a lightweight, unauthenticated `GET /api/v1/healthz` with a 65-second timeout.
  - If the backend is sleeping, the request exceeds 4 seconds, triggering the `WakingBanner` (`apps/web/src/components/ui/waking-banner.tsx`):
    > _"Waking things up… this can take up to a minute."_
  - As soon as the API wakes up and responds, the banner automatically dismisses.
  - If the request times out or network is offline, the error is handled gracefully without crashing the UI, throwing uncaught rejections, or entering infinite request loops.
- **Always-On Upgrade Checklist (Pre-Launch):**
  1. Navigate to the Render Dashboard -> `dormiostay-api` -> **Settings**.
  2. Change Instance Type from **Free** to **Starter** ($7/month).
  3. Verify the service remains continuously running (`Always On` active, 0ms wake-up latency).

---

## 7. Native Mobile Environment Strategy & Link Handling

DormioStay Native Mobile (`apps/mobile`) supports three distinct build profiles configured in `eas.json` and `app.config.ts`.

### 7.1 Mobile Profile Matrix

| Configuration                    | Development                         | Preview (Staging)                            | Production                          |
| -------------------------------- | ----------------------------------- | -------------------------------------------- | ----------------------------------- |
| **EAS Profile**                  | `development`                       | `preview`                                    | `production`                        |
| **Android Package**              | `app.dormiostay.mobile.development` | `app.dormiostay.mobile.preview`              | `app.dormiostay.mobile`             |
| **iOS Bundle ID**                | `app.dormiostay.mobile.development` | `app.dormiostay.mobile.preview`              | `app.dormiostay.mobile`             |
| **Custom URL Scheme**            | `dormiostay-development://`         | `dormiostay-preview://`                      | `dormiostay://`                     |
| **`EXPO_PUBLIC_API_BASE_URL`**   | Local tunnel / dev API              | `https://dormiostay-api.onrender.com/api/v1` | `https://api.dormiostay.com/api/v1` |
| **Showcase Route (`/showcase`)** | Accessible                          | Blocked (`<Redirect href="/" />`)            | Blocked (`<Redirect href="/" />`)   |
| **Distribution Channel**         | Internal dev client / simulator     | Internal testing (TestFlight / APK)          | App Store / Google Play             |

### 7.2 Session & SecureStore Key Isolation

To prevent staging authentication credentials from leaking into production (or vice-versa), `createSessionStore(apiBase)` dynamically hashes the target API base URL into the hardware-backed SecureStore key:

```text
key = "dormiostay.session." + hex(apiBase)
```

Switching environments automatically targets an independent SecureStore storage partition, guaranteeing zero credential crossover.

### 7.3 Mobile HTTPS Deep Link Handling & Association Deferral

- **Deferred Native Association Declarations:**
  - Active native declarations (`associatedDomains` in iOS and `intentFilters` with `autoVerify: true` in Android) in `app.config.ts` are **intentionally deferred to T-10 / T-14M**.
  - **Prerequisites for Live Activation:**
    1. Production domain DNS configuration (`dormiostay.com`).
    2. Apple Developer Team ID and hosted `https://dormiostay.com/.well-known/apple-app-site-association`.
    3. Google Play Console app registration and hosted `https://dormiostay.com/.well-known/assetlinks.json` containing the release keystore SHA-256 fingerprint.
- **Safe Link Handling (`safeIncomingPath`):**
  - Even while native association declarations are deferred, `safeIncomingPath` in `apps/mobile/src/lib/linking.ts` is fully equipped to handle allowlisted HTTPS links:
    - Allowlisted hosts: `dormiostay.com`, `www.dormiostay.com`, `staging.dormiostay.com`, `preview.dormiostay.com`, `development.dormiostay.com`.
    - Any foreign host (e.g. `https://evil.com/phishing`) is safely rejected and routed to `/`.
    - URLs containing credentials, query parameters, or hash fragments are stripped and routed to `/`.
    - Only approved public and authenticated shell routes are navigable; admin routes (`/admin`) and unauthorized routes fall back to `/`.
    - Component Showcase (`/showcase`) remains strictly blocked in production and preview modes.

---

## 8. Secrets Ownership & Configuration Storage

**Zero-Secret Policy:** No real passwords, API tokens, provider secrets, or connection strings are ever committed to version control.

Local files, precedence and the complete variable inventory are in [Environment Configuration](Environment%20Configuration.md). Hosted values below always come from the platform; no local `.env` file is deployed. Provider keys that are not yet configured on Render (`GEOAPIFY_API_KEY`, `BREVO_API_KEY` and the Web build's `VITE_GEOAPIFY_MAP_KEY`) are added in the dashboard when their features are activated.

| Environment Variable               | Where it Lives                                                          | Exposure                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `APP_ENV`                          | `render.yaml` (`staging` for Blueprint)                                 | Non-sensitive server configuration                                         |
| `DATABASE_URL`                     | Render Dashboard (`sync: false`)                                        | **Server Secret** (Pooled Neon connection)                                 |
| `DATABASE_URL_DIRECT`              | CI / Migration Terminal                                                 | **Server Secret** (Direct migration connection)                            |
| `APPROVED_STAGING_HOST`            | Deferred (Future Staging)                                               | Authoritative independently configured host (cannot override remote block) |
| `APPROVED_STAGING_DATABASE`        | Deferred (Future Staging)                                               | Authoritative independently configured db (cannot override remote block)   |
| `APPROVED_STAGING_MIGRATION_ROLE`  | Deferred (Future Staging)                                               | Authoritative migration role (`neondb_owner`)                              |
| `MIGRATION_ENVIRONMENT`            | CI / Migration Terminal                                                 | Non-sensitive environment flag (`staging`)                                 |
| `MIGRATION_CONFIRMATION`           | CI / Migration Terminal                                                 | Non-sensitive explicit confirmation flag                                   |
| `MIGRATION_MODE`                   | Migration Terminal                                                      | Non-sensitive; `incremental` selects one-revision staging upgrades         |
| `FRONTEND_ORIGIN`                  | `render.yaml` (`fromService` -> `dormiostay-web` `RENDER_EXTERNAL_URL`) | Non-secret exact Render static-site CORS origin                            |
| `SENTRY_DSN`                       | Render Dashboard (`sync: false`)                                        | **Server Secret** (Backend Sentry DSN)                                     |
| `REQUEST_ID_HEADER`                | `render.yaml` (`X-Request-ID`)                                          | Non-sensitive server configuration                                         |
| `DATABASE_CONNECT_TIMEOUT_SECONDS` | `render.yaml` (`5.0`)                                                   | Non-sensitive server configuration                                         |
| `R2_ENDPOINT_HOST`                 | Render Dashboard (optional; not in `render.yaml`)                       | Non-secret server configuration (exact Backblaze B2 host; unset uses R2)   |
| `EXPO_PUBLIC_API_BASE_URL`         | `eas.json` / EAS Secrets                                                | **Public Mobile Config** (HTTPS API base)                                  |
| `EXPO_PUBLIC_SENTRY_DSN`           | EAS Secrets                                                             | **Public Mobile Config** (Redacted native DSN)                             |
| Android Signing Keystore           | EAS Secret Files                                                        | **CI/Build Secret** (Never in repository)                                  |
| iOS Distribution Certificate       | Apple Developer Portal / EAS Credentials                                | **CI/Build Secret** (Never in repository)                                  |

**Backblaze B2 for private documents.** To use B2 instead of Cloudflare R2, set `R2_ENDPOINT_HOST` and put the B2 key and bucket in the other `R2_*` variables. To go back, restore the R2 values and remove `R2_ENDPOINT_HOST`. Objects are not copied between providers, and Mobile needs a build with the matching `EXPO_PUBLIC_R2_UPLOAD_ORIGIN`. First read the B2 points in the [Operational Readiness Checklist](Operational%20Readiness%20Checklist.md) (T-16): CORS, upload replay without `If-None-Match`, and the report-only policy in `render.yaml`.

---

## 9. Rollback, Troubleshooting & Monitoring

### 9.1 Render Web Service Rollback

1. Open the Render Dashboard -> Service -> **Events**.
2. Identify the last known successful deploy.
3. Click the kebab menu (`...`) and select **Rollback to this deploy**.
4. Render immediately switches traffic back to the prior release container.

### 9.2 Database Schema Rollback & Remote Migration Policy

- **Remote downgrades are disabled.** On staging, a snapshot restore is the only way back, and a forward fix is a new reviewed revision applied through the DB-07 guard.
- **All production migrations are disabled until a separately reviewed enabling change is explicitly authorized.**
- In local development and test environments, schema rollbacks are tested against authorized disposable databases (`TEST_DATABASE_NAME=dormiostay_t03_test_*`).

### 9.3 Web Security Headers and Blueprint Sync

The Web headers live in `render.yaml`. A normal commit deployment builds the site but **may not apply changed `headers`**; that may need a **Blueprint sync** in the Render Dashboard, which requires owner approval. After the merge, check what is really sent:

```bash
curl -sI https://dormiostay-web.onrender.com/ | grep -i '^content-security-policy'
```

Two lines must appear: `content-security-policy` with four directives, and `content-security-policy-report-only` with the full policy. If they do not, ask for the sync.

- The report-only policy blocks nothing. Open each main page with the browser console visible, including a map and both kinds of upload, and look for reports.
- Move the full policy to `Content-Security-Policy` in a later change, once there are none.
- `apps/web/config/web-security.test.ts` fixes both policies. Add a new external origin there and in `render.yaml` together.

### 9.4 Rate Limits, Trusted Proxies and Redis Usage

- **`TRUSTED_PROXIES` (`NET-02`) must be configured and proven before `AUTH-02`.** With the empty default, the API counts every website visitor under Render's proxy address, so the whole site shares 300 searches a minute. Staging is configured (section 9.5); production is not.
- **Upstash usage.** Every rate-limited request uses at least one Redis command, including each public search. The free tier lists 10,000 commands a day, which is an average of about seven a minute. When it runs out, the stricter in-memory limits apply (120 searches a minute for each address).
- Set usage alerts at 70% and 90% of the daily limit and decide on a paid plan before launch.
- What to do in an outage is in [Operations runbooks](operations-runbooks.md), section 4.2.

### 9.5 Staging Proxy Trust (`NET-02`)

Observed on 2026-12-27 with a temporary diagnostic route, since removed. Results are in the [Operational Readiness Checklist](Operational%20Readiness%20Checklist.md), under `NET-02`.

**What the API receives.** The socket peer is always `127.0.0.1`. `X-Forwarded-For` ends with these hops:

| Path | Hops, left to right |
| --- | --- |
| Direct API | client, Cloudflare, Render internal (`10.x`) |
| Website `/api/*` rewrite | client, Cloudflare (twice), `74.220.48.245`, Cloudflare, Render internal (`10.x`) |

The API reads the list from right to left and takes the first address it does not trust. Anything a client puts in the header lands to the left of its real address and is ignored.

**Why not `CF-Connecting-IP`.** On the rewrite path, Cloudflare sets both `CF-Connecting-IP` and `True-Client-IP` to `74.220.48.245`. Every website visitor would share one address.

**Staging value of `TRUSTED_PROXIES`.** Commas only, on one line; spaces alone or line breaks stop the API from starting.

```text
127.0.0.1/32,10.0.0.0/8,74.220.48.245/32,173.245.48.0/20,103.21.244.0/22,103.22.200.0/22,103.31.4.0/22,141.101.64.0/18,108.162.192.0/18,190.93.240.0/20,188.114.96.0/20,197.234.240.0/22,198.41.128.0/17,162.158.0.0/15,104.16.0.0/13,104.24.0.0/14,172.64.0.0/13,131.0.72.0/22,2400:cb00::/32,2606:4700::/32,2803:f800::/32,2405:b500::/32,2405:8100::/32,2a06:98c0::/29,2c0f:f248::/32
```

- `127.0.0.1/32` and `10.0.0.0/8`: Render's local proxy and internal network.
- `74.220.48.245/32`: the egress address of the website rewrite. Its reverse DNS is `ip-74-220-48-245.oregon-egress.render.com`.
- The other 22 entries: Cloudflare's published [IPv4](https://www.cloudflare.com/ips-v4) and [IPv6](https://www.cloudflare.com/ips-v6) ranges on 2026-12-27.

**Accepted risk, staging only.** Render [shares outbound addresses](https://render.com/docs/outbound-ip-addresses) between customers. Another customer using `74.220.48.245` could call the API directly with an invented client address; a local run of the middleware confirmed that it would be believed. Cloudflare Workers, which send from a trusted Cloudflare range, may allow the same; this was not tested on staging. The effect is limited to per-IP limits and the IP in audit logs. Passwords, sessions and per-email limits are unaffected. Signup is limited only by IP, so it is the most exposed. Do not widen the entry to `74.220.48.0/24`.

**Drift check.** Render does not promise to keep this egress address. If website visitors start to share one `74.220.x.x` address (in `audit_logs.ip`, or as unexpected 429 responses for everyone), Render has changed it. Confirm the new address before replacing the old entry. Compare the Cloudflare ranges with the published lists at the same time.

**Production requirement.** Do not copy this list. Move the website and API to custom `app.` and `api.` domains, so that the browser calls the API directly and the shared egress address is not needed. Both names belong to one site, so `SameSite=Lax` cookies still work. The Web client, CORS and the same-origin rule in the specifications must change first, under an approved ticket. Then observe the new chain and verify it again before `AUTH-02`. The Cloudflare Workers risk remains and needs its own decision.

---

## 10. Estimated Service Cost Matrix (Official Source Verification)

All tiers verified against current provider documentation as of November 2026.

| Provider                  | Service Tier                    | Quota / Allocation                                          | Estimated Cost   |
| ------------------------- | ------------------------------- | ----------------------------------------------------------- | ---------------- |
| **Render**                | Free Web Service (`plan: free`) | 512 MB RAM, 0.1 CPU, 750 free hours/mo (spins down)         | **$0 / month**   |
| **Render**                | Starter Web Service             | 512 MB RAM, 0.5 CPU, Always-On (recommended for launch)     | **$7 / month**   |
| **Render**                | Static Site                     | Unlimited bandwidth, global CDN                             | **$0 / month**   |
| **Neon**                  | Free Tier                       | 0.5 GB storage, 10 branches, shared compute                 | **$0 / month**   |
| **Neon**                  | Launch Plan                     | Point-in-time restore, higher compute, no scale-to-zero     | **$19 / month**  |
| **Upstash Redis**         | Free Tier                       | 10,000 commands/day, 256 MB storage                         | **$0 / month**   |
| **Cloudflare R2**         | Free Tier                       | 10 GB storage/mo, 1M Class A, 10M Class B ops, zero egress  | **$0 / month**   |
| **Cloudinary**            | Free Tier                       | 25 monthly credits (~25,000 transformations / 25 GB)        | **$0 / month**   |
| **Brevo**                 | Free Tier                       | 300 transactional emails/day                                | **$0 / month**   |
| **Geoapify**              | Free Tier                       | 3,000 credits/day (evaluation / non-commercial)             | **$0 / month**   |
| **Apple Developer**       | Individual / Org                | TestFlight, Universal Links Team ID, App Store distribution | **$99 / year**   |
| **Google Play**           | Developer Account               | Play Console app distribution, Android App Links            | **$25 one-time** |
| **Expo (EAS)**            | Free Tier                       | 30 Android builds/mo, 15 iOS builds/mo                      | **$0 / month**   |
| **Total MVP Run Rate**    | **Development / Staging**       | Full free-tier stack                                        | **$0 / month**   |
| **Total Launch Run Rate** | **Production**                  | Always-On Render API ($7) + Neon backup-capable plan ($19)  | **~$26 / month** |

**Launch estimate.** Render Starter ($7) and Neon ($19) come to about **$26 a month** at the prices listed above. These are documented estimates, not quotes: check both before buying. Not included: Apple ($99 a year), Google Play ($25 once), a paid Upstash plan if usage needs one, hosting for the email worker (`EMAIL-04`), and the domain. `render.yaml` still describes staging on the free plan.

---

## 11. Infrastructure Actions Requiring Explicit User Approval

The following operations must **never** be performed automatically by an AI agent without explicit user approval:

1. Creating or provisioning live Render services, Blueprints, or environment groups.
2. Creating Neon database branches or running schema migrations against staging or production.
3. Submitting builds to EAS (`eas build`) or uploading native credentials.
4. Purchasing domains or setting up live DNS records.
5. Staging, committing, or pushing changes to the Git repository.

---

## 12. Tracked Cross-Platform Mobile UI Issue

- **Identified Defect:** On the Android Create Account screen, typography is slightly larger and section layout differs from iOS.
- **Classification:** Deferred cross-platform UI consistency issue.
- **Status:** Documented and tracked for a dedicated post-foundation mobile UI polish ticket. Does not block deployment configuration or environment separation.
