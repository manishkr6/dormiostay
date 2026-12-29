# DormioStay — Environment Configuration Reference

This is the authoritative reference for where each DormioStay environment variable lives, who reads it, and how it reaches each deployment. The machine-readable twin is the inventory in `scripts/env-check.mjs`; `npm run env:check` verifies the local files against it. Technical Architecture §6 remains the authority for what each integration is for; this document covers placement, precedence and operations.

**Never put a real value in this document, in a template, in a commit, in a log or in an agent transcript.**

## 1. File layout

| Application | Local file (Git-ignored, mode 0600) | Template (tracked) | Loaded by |
| --- | --- | --- | --- |
| Docker Compose (root) | `.env` | `.env.example` | Docker Compose interpolation, from the repository root |
| Backend API | `apps/api/.env` | `apps/api/.env.example` | pydantic-settings when the API runs from `apps/api` (README, CI, Render `rootDir`); `alembic/env.py` (`load_dotenv` resolves to the same file) |
| Web | `apps/web/.env.local` | `apps/web/.env.example` | Vite (`envDir` = `apps/web`) for `npm run dev:web`, `npm run build` and preview. Vitest never loads env files |
| Mobile | `apps/mobile/.env.local` | `apps/mobile/.env.example` | Expo CLI (`@expo/env`) for `npm run dev:mobile` and local Expo commands |

The root `.env` serves Docker Compose only. Application settings never belong there: the API started from `apps/api` does not read it, and Vite does not read it.

Compatibility note: `Settings.model_config.env_file` is `(".env", "apps/api/.env")`, resolved against the working directory. Started from `apps/api` (the supported way), only `apps/api/.env` applies. Started from the repository root, the root `.env` is read first and `apps/api/.env` overrides it. The root `.env` therefore must not hold backend values.

## 2. Precedence

From highest to lowest:

1. **Process environment.** Values exported in the shell or injected by Render, GitHub Actions, EAS or Vercel always win over files. This holds for pydantic-settings, Vite (`VITE_*` already in the environment) and `@expo/env`. Hosted builds never need a local file.
2. **Application files.** `apps/api/.env` for the API. For Web and Mobile, Vite (`loadEnv`) and Expo (`@expo/env`) read the same files from the application directory, highest precedence first: `.env.[mode].local`, `.env.[mode]`, `.env.local`, `.env`. Supported commands use the `development` mode (`npm run dev:web`, `expo start`) and the `production` mode (`npm run build`, preview, `expo export`). `.env.local` is the canonical file. The other supported files are optional per-mode overrides, and `env:check` validates them with the same rules. Any other `.env.*` file in a client directory is rejected as unsupported.
3. **Built-in defaults** in `apps/api/app/core/config.py`, `app.config.ts` and Web code.

**Loaded from files versus the process environment.**

- **Loaded automatically from the application file:**
  - every `Settings` field (API);
  - every `VITE_*` value (Web);
  - every `EXPO_PUBLIC_*` value, plus `APP_VARIANT` (Mobile).
- **Read from the process environment only.** The API runtime reads `PGSSLROOTCERT` directly from `os.environ` (`app/db/session.py`). An entry in `apps/api/.env` is therefore not applied when the API runs. Only Alembic, whose `load_dotenv()` loads that file, would apply it, which would give migrations and the runtime different TLS trust. Export it in the shell that starts the API, or set it on the host.
- **Command-specific (process environment only, never stored).** These are exported for a single command:
  - the admin bootstrap inputs;
  - the migration guards;
  - the Neon operator credentials.

  See §5 for the procedure. `env:check` lists them as "not assessed" and never reports them as configured from files.
- **Hosted only (staging/production).** These are enforced by `Settings` validators at startup:
  - `CSRF_SECRET` and `TOTP_ENCRYPTION_KEY` once `AUTH_ENDPOINTS_ENABLED=true` outside development;
  - `BREVO_API_KEY` and `EMAIL_FROM_ADDRESS` unless `EMAIL_DEV_MODE` is enabled;
  - `rediss://` for a remote `REDIS_URL`.

  They are set on the platform, never in local files.
- **Optional development values.** `VITE_MAP_FIXTURE_STYLE_URL` and `VITE_DIAGNOSTIC_PREVIEW` are for development only and must never be set for hosted builds.

Tests are deterministic and never read local files: `apps/api/tests/conftest.py` sets `Settings.model_config["env_file"] = None`, and `apps/web/vite.config.ts` sets `envDir: false` in test mode. Opt-in integration tests read their variables (`TEST_DATABASE_URL`, `T06_POSTGRES_TEST`, …) from the shell only.

## 3. Rules

- **Public versus private.** Every `VITE_*` and `EXPO_PUBLIC_*` value is compiled into a client and is public. Only values that are safe for anyone to read may use those prefixes. Database URLs, session/CSRF/TOTP secrets, Brevo, Cloudinary secret, R2 secret, Redis, Gemini and the server `GEOAPIFY_API_KEY` stay in `apps/api/.env` and the Render API service.
- **Comment out what you do not use.** In `apps/api/.env`, an empty assignment (`NAME=`) is a value: it overrides the default and can fail validation (for example `SENTRY_DSN=`). Keep unused settings as `# NAME=`.
- **Keys are separate.** The public Geoapify browser key (`VITE_GEOAPIFY_MAP_KEY`, restricted to site origins in the Geoapify dashboard), the native map key (`EXPO_PUBLIC_GEOAPIFY_MAP_KEY`, T-26M) and the server key (`GEOAPIFY_API_KEY`) are different credentials. `npm run env:check` reports a public variable that reuses the server key.
- **Command-scoped variables are never stored.** The following are exported for a single operation:
  - `INITIAL_ADMIN_EMAIL` and `ADMIN_BOOTSTRAP_DATABASE_URL`;
  - `MIGRATION_*` and `ALEMBIC_OFFLINE`;
  - `NEON_API_KEY` and `NEON_ADMIN_PASSWORD`.

  Alembic loads `apps/api/.env` (`load_dotenv()`), so every entry stored there reaches `os.environ` during migrations. A stored migration guard would apply to every migration; `env:check` rejects it. A stored `NEON_API_KEY` is not inert either: the migration guard's Neon control-plane verification (`app/db/migration_guard.py`) would use it on every migration, and `env:check` warns about it. The same applies to a stored `TEST_DATABASE_NAME` (read by `alembic/env.py` as the approved disposable database) and `PGSSLROOTCERT`. The admin bootstrap and the Neon provisioner never load the file, so their other stored inputs have no effect; `env:check` warns about them.

## 4. Variable inventory

Status: **R** required for basic startup · **F** required only for the named feature · **O** optional with a safe default · **D** development only (never set for hosted builds) · **T** testing only, shell-exported · **PE** process environment only (not applied from the file by the API runtime) · **C** command-specific input, guard or operator credential (process environment only; export for one command, never store) · **P** planned, not read by current code · **X** deprecated/unsupported, leave unset.

### 4.1 Root — Docker Compose (`.env`)

| Variable | Purpose | Status | Scope | Example |
| --- | --- | --- | --- | --- |
| `POSTGRES_PASSWORD` | Local PostgreSQL bootstrap password (Compose fails without it) | F (Compose) | private, secret | `openssl rand -hex 24` |
| `POSTGRES_DB` | Local database name | O | private | `dormiostay` (default) |
| `POSTGRES_USER` | Local bootstrap administrator | O | private | `dormiostay_local_admin` (default) |

### 4.2 Backend (`apps/api/.env`; hosted: Render `dormiostay-api` service environment)

| Variable | Purpose | Status | Scope |
| --- | --- | --- | --- |
| `APP_ENV` | `development` / `staging` / `production` | R | private |
| `DATABASE_URL` | Pooled URL for the restricted `dormiostay_app` role | R | secret |
| `FRONTEND_ORIGIN` | Exact allowed browser origin (CORS, Origin checks) | R | private |
| `DATABASE_URL_DIRECT` | Direct URL for the migration owner role | F (migrations) | secret |
| `PGSSLROOTCERT` | CA bundle path for verified database TLS; read from `os.environ` by the runtime | PE (optional) | private |
| `DATABASE_CONNECT_TIMEOUT_SECONDS`, `REQUEST_ID_HEADER` | Connection timeout; request-ID header | O | private |
| `SENTRY_DSN` | Backend error tracking | F (monitoring) | private |
| `AUTH_ENDPOINTS_ENABLED` | Authentication activation guard; `false` until AUTH-02 is authorized | O | private |
| `CSRF_SECRET` (alias `CSRF_SECRET_KEY`) | CSRF signing secret, ≥ 32 characters | F (authentication) | secret |
| `TOTP_ENCRYPTION_KEY` | Admin TOTP encryption key (base64url, 32 bytes) | F (authentication) | secret |
| `SESSION_COOKIE_NAME`, `SESSION_IDLE_MINUTES`, `SESSION_ABSOLUTE_DAYS`, `ADMIN_SESSION_IDLE_MINUTES`, `ADMIN_SESSION_ABSOLUTE_HOURS` | Session cookie and lifetimes | O | private |
| `ADMIN_MFA_CHALLENGE_COOKIE_NAME`, `ADMIN_MFA_CHALLENGE_TTL_SECONDS`, `CSRF_PROTECTION_ENABLED`, `CSRF_TOKEN_EXPIRE_SECONDS`, `CSRF_ANON_COOKIE_NAME` | Auth tuning | O | private |
| `REDIS_URL` | Redis rate limiting (`rediss://` when hosted) | F (Redis rate limiting) | secret |
| `RATE_LIMIT_ENABLED`, `RATE_LIMIT_CONNECT_TIMEOUT_SECONDS`, `TRUSTED_PROXIES` | Rate-limit and proxy tuning | O | private |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | REST-only Upstash; unsupported | X | secret |
| `BREVO_API_KEY` | Transactional email | F (email) | secret |
| `EMAIL_FROM_ADDRESS` | Verified sender | F (email) | private |
| `EMAIL_FROM_NAME`, `BREVO_API_URL`, `EMAIL_WORKER_BATCH_SIZE`, `EMAIL_DEV_MODE` | Email tuning | O | private |
| `EMAIL_WORKER_IN_PROCESS_ENABLED`, `EMAIL_WORKER_POLL_INTERVAL_SECONDS` | Email worker inside the API process; single-instance staging only, refused in production (deployment guide, section 3.3) | O | private |
| `BREVO_WEBHOOK_SECRET` | Delivery-webhook shared secret | F (email webhook) | secret |
| `GEOAPIFY_API_KEY` | Server-side geocoding | F (geocoding) | secret |
| `GEOAPIFY_TIMEOUT_SECONDS`, `GEOAPIFY_COUNTRY_FILTER`, `GEOAPIFY_PROXIMITY_BIAS`, `GEOAPIFY_LANG`, `GEOAPIFY_AUTOCOMPLETE_LIMIT`, `GEOAPIFY_CACHE_TTL_SECONDS` | Geocoding tuning | O | private |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary account | F (images) | private |
| `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Signed uploads | F (images) | secret |
| `CLOUDINARY_TIMEOUT_SECONDS`, `CLOUDINARY_SIGN_TTL_SECONDS` | Image tuning | O | private |
| `R2_ACCOUNT_ID`, `R2_BUCKET_PRIVATE` | Private document storage | F (private documents) | private |
| `R2_ENDPOINT_HOST` | Backblaze B2 instead of Cloudflare R2: the exact lowercase host `s3.<region>.backblazeb2.com`, without scheme, port or path. The API refuses to start with any other value. The other `R2_*` variables then hold the B2 key and bucket, and `R2_ACCOUNT_ID` is not used. Unset or empty: R2 | O | private |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | R2 (or B2) credentials | F (private documents) | secret |
| `R2_PRESIGN_EXPIRY_SECONDS` | Presigned URL lifetime (default 300) | O | private |
| `AI_PROVIDER`, `AI_MODEL`, `GEMINI_API_KEY`, `AI_DEFAULT_DAILY_LIMIT_PER_USER`, `AI_GLOBAL_DAILY_LIMIT`, `PUBLIC_CONTACT_EMAIL` | Architecture §6.1 settings; no AI integration exists yet | P | private (`GEMINI_API_KEY` secret) |
| `TEST_DATABASE_URL`, `TEST_DATABASE_NAME`, `TEST_APP_DATABASE_URL`, `T06_POSTGRES_TEST`, `T08_REDIS_TEST`, `OFFLINE_ONLY` | Opt-in disposable-database, Redis and grant-guard tests | T | secret/private |
| `INITIAL_ADMIN_EMAIL`, `ADMIN_BOOTSTRAP_DATABASE_URL` | Inputs of `scripts/create_admin.py` (reads `os.environ` only; prompts for the password) | C (admin bootstrap) | private / secret |
| `MIGRATION_ACTION`, `MIGRATION_CONFIRMATION`, `MIGRATION_ENVIRONMENT`, `MIGRATION_MODE`, `MIGRATION_OFFLINE`, `ALEMBIC_OFFLINE` | Migration guards (`app/db/migration_guard.py`). `MIGRATION_MODE=incremental` selects one-revision staging upgrades (`app/db/incremental_migration.py`); unset keeps the empty-schema foundation mode; any other value is rejected | C (migrations) | private |
| `NEON_API_KEY` | Neon control-plane verification (migration guard, provisioner) | C | secret |
| `NEON_ADMIN_PASSWORD` | `neondb_owner` password for `scripts/provision_neon_staging_role.py` (name configurable with `--admin-password-env`) | C | secret |

### 4.3 Web (`apps/web/.env.local`; hosted: Render `dormiostay-web` build environment) — all public

| Variable | Purpose | Status |
| --- | --- | --- |
| `VITE_GEOAPIFY_MAP_KEY` | Browser map tiles; origin-restricted key, separate from the server key. Without it the map shows "Map unavailable" and the list works | F (interactive map) |
| `VITE_SUPPORTED_AREA_RADIUS_KM` | Owner pin service-area warning radius | O |
| `VITE_MAP_FIXTURE_STYLE_URL` | Local fixture map style; compiled out of production builds | D |
| `VITE_DIAGNOSTIC_PREVIEW` | `true` loads diagnostic homepage fixtures | D |
| `VITE_SITE_URL`, `VITE_SENTRY_DSN`, `VITE_CLOUDINARY_CLOUD_NAME` | Architecture §6.2; not read yet | P |

The Web app has no API-URL variable: it calls same-origin `/api` (Vite proxy locally, Render rewrite when hosted).

### 4.4 Mobile (`apps/mobile/.env.local`; hosted: `eas.json` profile `env` / EAS environment variables) — all public

| Variable | Purpose | Status |
| --- | --- | --- |
| `APP_VARIANT`, `EXPO_PUBLIC_APP_VARIANT` | `development` (default) / `preview` / `production` identity and scheme | O |
| `EXPO_PUBLIC_API_BASE_URL` | HTTPS API base ending in `/api/v1`; unset runs the offline showcase | F (API connectivity) |
| `EXPO_PUBLIC_R2_UPLOAD_ORIGIN` | Exact HTTPS origin for presigned host-document uploads: the R2 account origin, or `https://` plus `R2_ENDPOINT_HOST`. Fixed at build time, so a change of provider needs a new build | F (host document upload) |
| `EXPO_PUBLIC_SENTRY_DSN` | Native error tracking (DSN only) | F (monitoring) |
| `EXPO_PUBLIC_GEOAPIFY_MAP_KEY` | Native map style (Geoapify OSM Bright Smooth, T-26M); a separate native-only key, never the server or Web key. Without it the map shows "The map is not available here" and the list works | F (native map) |
| `EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM` | Owner pin non-blocking service-area warning radius in km (e.g., `20` for Gangtok MVP) | O |

`EXPO_PUBLIC_GEOAPIFY_MAP_KEY` is compiled into the app and, unlike the Web key, cannot be restricted to site origins. Give it a quota cap and usage monitoring; production restriction is an open release requirement (Operational Readiness Checklist, OPS-06). Development builds can show a fully local fixture map instead (route parameter `map_fixture=1`, ignored in release builds), so verification needs no provider requests.

## 5. Local setup

**First time.**

```sh
cp .env.example .env                              # only if you use Docker Compose
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
cp apps/mobile/.env.example apps/mobile/.env.local
chmod 600 .env apps/api/.env apps/web/.env.local apps/mobile/.env.local
npm run env:check
```

Fill `POSTGRES_PASSWORD` (root) and `DATABASE_URL` (API), then uncomment and fill provider keys only for features you use. Copying a template never enables a hosted service.

**Existing developers.** Run `npm run env:check`. It reports misplaced variables (for example a provider key left in the root `.env`) and duplicates, compared by digest without showing values. Move each reported variable to its owning file, then restart the affected application.

**Start the applications.**

| What | Command (from the repository root) | Reads |
| --- | --- | --- |
| Infrastructure | `docker compose --project-name dormiostay up -d --wait` | `.env` |
| Backend | `cd apps/api && uv run --no-sync uvicorn app.main:app --no-proxy-headers --reload --host 127.0.0.1 --port 8000` | `apps/api/.env` |
| Web | `npm run dev:web` | `apps/web/.env.local` |
| Mobile | `npm run dev:mobile` | `apps/mobile/.env.local` |

No manual `export` is needed for any of them.

**Command-specific variables (scoped invocation).** These commands read only the process environment. Supply the inputs to the one command in a subshell, so they disappear when it ends. Type credentials at a hidden prompt instead of on the command line, which would put them in shell history. Never `source` an application env file to obtain them. For the authorized one-time admin bootstrap (T-13; never against a database without owner approval):

```sh
(
  cd apps/api
  printf 'Bootstrap database URL: '; read -rs ADMIN_BOOTSTRAP_DATABASE_URL; echo
  export ADMIN_BOOTSTRAP_DATABASE_URL INITIAL_ADMIN_EMAIL='<administrator email>'
  uv run --no-sync python -m scripts.create_admin   # module invocation from apps/api; prompts for the password
)
```

Migration guards (`MIGRATION_ACTION`, `MIGRATION_CONFIRMATION`, `MIGRATION_ENVIRONMENT`, `MIGRATION_MODE`, `MIGRATION_OFFLINE`, `ALEMBIC_OFFLINE`) follow the same pattern, as do the Neon credentials (`NEON_API_KEY`, `NEON_ADMIN_PASSWORD`). Set them only for the single approved migration or provisioning command described in its runbook. `PGSSLROOTCERT` is exported (or set on the host) for the process that runs the API.

**When changes apply.** Backend: restart the API. Web dev server: restart `npm run dev:web`; hosted Web: rebuild and redeploy, because `VITE_*` values are compiled in. Mobile: restart Metro with `expo start --clear`; distributed apps need a new build. Compose: recreate the containers, although an existing volume keeps its original database password.

**Diagnosing a failure.** Run `npm run env:check` first, then distinguish missing configuration from defects:

- "Invalid API settings" at startup means a required or malformed backend value.
- "Map unavailable" means `VITE_GEOAPIFY_MAP_KEY` is missing in the Web environment.
- A geocoding `503 GEO_UNAVAILABLE` with the manual-pin message means `GEOAPIFY_API_KEY` is missing on the API.
- Missing optional providers degrade gracefully and do not block unrelated development.

## 6. `npm run env:check`

Read-only and offline. It never prints values, substrings or fingerprints. It makes no network request and changes no file or database. Diagnostics name only inventory variable names, the location (file or "process environment"), the mode and the problem category; text that follows a `$` in a value is never shown unless it is an inventory name. It assesses the **effective** configuration:
- the application files;
- every supported Web/Mobile override file, in the precedence order of §2, for the `development` and `production` modes;
- the variables in the process environment it runs in.

Effective values come from the applications' own installed loaders, not from a parser of the checker, because the loaders differ (quotes, inline comments, escapes and `$` expansion):
- **Web:** Vite `loadEnv(mode, apps/web)` (Node `util.parseEnv` plus Vite's dotenv-expand variant; process values win).
- **Mobile:** `@expo/env` `parseProjectEnv(apps/mobile, { mode })` (Node `util.parseEnv` plus Expo's dotenv-expand port; process values are never overridden).
- **API and root files:** python-dotenv `dotenv_values`, the parser of pydantic-settings and Alembic, run by `apps/api/.venv` in isolated mode (`python -I`); process values win, as in pydantic-settings. There is no fallback parser: if that interpreter is missing, fails or returns an invalid result, the verification is incomplete (see exit status below). Docker Compose's own parser is not run; for credential-reuse detection each private credential stored in the root `.env` is compared as both python-dotenv and Node read it, while `apps/api/.env` is read by python-dotenv alone, as the API reads it.

The client loaders run in memory against a copy of the process environment, with their debug loggers disabled and console output suppressed. A missing or failing client loader makes the verification incomplete.

**Subprocesses.** The check starts only Git (ignore and tracking checks) and the API's Python interpreter, both through one boundary. Neither inherits the process environment:
- Git receives only `PATH`, `HOME`, `XDG_CONFIG_HOME` (and the Windows system variables) plus `LC_ALL=C`.
- Python starts with an empty environment (`-I -X utf8`) and runs in two stages:
  1. **Metadata stage.** It receives no process value. python-dotenv's own parser (`parse_stream`) and interpolation tokenizer (`parse_variables`) list every binding of each file: key, line, extent, whether it is valid and has a value, and the names it needs from the process. A name is needed only when a `${NAME}` in a parsed value refers to a key not bound earlier in the same file, which is when `dotenv_values` consults `os.environ`. References in comments are therefore never needed.
  2. **Values stage.** Only those needed process values are sent on stdin and installed as `os.environ`; `dotenv_values` then returns the values.

  No value is ever passed as a command-line argument.
- **Completeness.**
  - The metadata must account for every character of each file.
  - Each keyed binding must begin with its key, and keyless bindings must be blank or comment text.
  - The values must contain exactly the inventoried keys (python-dotenv keeps the last of duplicate definitions). Null is allowed only for a final valueless declaration (`NAME` without `=`).
  - Any omission, extra key, type mismatch or untiled text makes the verification incomplete.
  - A statement python-dotenv cannot parse is a configuration error ("the API ignores it"), reported by line number only.
  - Known fail-closed cases (reported as incomplete, not guessed): a UTF-8 byte-order mark before the first key, and single-quoted keys containing spaces.
- **Single source of assignments.** Every decision uses the loader's own output, never a second scan of the file text:
  - backend files use the validated python-dotenv inventory and values, so quoted keys such as `'NAME'=value` count;
  - client files use the Node parser output that both client loaders use.

  This covers credential reuse, the per-file and readiness checks, cross-application duplicates and effective-value attribution. Only the client "assigned more than once" diagnostic still scans names, because Node's parser collapses repeats.
- Vite and `@expo/env` are resolved only from this repository's own `node_modules` (the application's, then the workspace root's), never from an ancestor directory.
- Subprocess output and errors are captured and never shown; failures are reported by category only.
- Node's child-process tracing (`NODE_DEBUG=child_process` or `*`) prints every subprocess's environment and input. Node reads that switch when it starts, so it cannot be turned off later. While it is active, a subprocess that would carry configuration values is not started, and the verification is incomplete.

**Prerequisites and exit status.**
- Prerequisites: workspace dependencies (`npm ci` at the repository root, for Vite and `@expo/env`) and the API environment (README "Install from a fresh clone": in `apps/api`, `uv venv --python 3.12` and `uv pip install -r pyproject.toml --group dev`).
- `0`: every assessed check completed, and no configuration error was found. Unconfigured optional providers do not affect it.
- `1`: at least one configuration error was found.
- `2`: usage error.
- `3`: security verification incomplete. A prerequisite is missing, a loader failed or returned an invalid result, or child-process tracing is active. Private/public credential separation is then not verified for every affected application, including under `--app web` or `--app mobile`, and the backend readiness shows "NOT ASSESSED". This is never a pass; restore the named prerequisite and rerun.
- If the root `.env` and `apps/api/.env` are both absent, the separation check needs no backend parser (private credentials can then only come from the process environment).

It reports:

- file presence;
- basic-startup readiness versus per-feature readiness, per mode for Web and Mobile;
- missing, empty and placeholder values;
- duplicate and conflicting definitions across applications, compared by SHA-256 digest in memory;
- public/private scope violations, including private or credential-like names in client files or process variables;
- **credential reuse**: any effective public `VITE_*`/`EXPO_PUBLIC_*` value that equals or contains a configured private credential (from `apps/api/.env`, `.env` or the process environment);
- public file values that reference (`$NAME`, `${NAME}`) anything other than a public variable of the same client (a conservative superset of both loaders' reference syntax; `\$` is literal), and public values that resolve to empty after expansion;
- unsupported client env files;
- command-specific variables stored in files: guards are errors; `NEON_API_KEY`, `TEST_DATABASE_NAME` and `PGSSLROOTCERT` warn that Alembic would apply them to migrations; other inputs are no-effect warnings;
- process-only variables stored in files;
- Git protection: every local env file ignored and untracked, templates not ignored;
- template parity with the inventory.

**Readiness.** A feature counts as configured only when a usable **effective** value is present (after the loader has parsed quotes and comments and expanded references). Empty values, references to unset variables and recognised placeholders are not usable; for example `"changeme" # replace locally` and `${UNSET}` are not configured:
- `changeme`, `change-me`, `todo`, `tbd`, `placeholder`, `example`;
- `xxx…`, `***…`, `...`;
- `<…>` and `{{…}}`;
- `your-…`, `replace-…`, `insert-…`.

A placeholder in a required startup value fails the check. Missing optional providers only report "not configured" and never fail the check. "Configured" means present, not that the provider accepts the value. Command-specific variables are listed as "process environment only, not assessed".

The check detects the configurations above; it is not a proof that no secret can reach a client. Its regression suite (`npm run test:env`) compares its verdicts with the installed Vite, Expo and python-dotenv loaders on synthetic fixtures.

**Limitations.** The checker is a local safety net, not proof that nothing leaks.
- It does not read or verify hosted settings: Render, Vercel, GitHub Actions or EAS dashboards and secrets.
- It does not contact providers or check key restrictions.
- It recognises a leaked private credential only when that credential is configured where it looks (local server files or its own process environment).
- It cannot detect a credential that was transformed, split or never configured locally.
- It does not inspect built bundles. Hosted values must be reviewed on the platform.

Exit codes: `0` = no errors (warnings allowed), `1` = errors, `2` = invalid arguments. Use `npm run env:check -- --app web` to check one application. `npm run test:env` runs its tests on isolated temporary repositories.

## 7. Adding a variable or provider

1. Check this document and the inventory for an existing name.
2. Decide the owner: backend (private) or client (public, `VITE_` or `EXPO_PUBLIC_` and safe to publish).
3. Read it through the standard mechanism: a `Settings` field for the API, `import.meta.env` for Web, `process.env.EXPO_PUBLIC_*` for Mobile. Give it a safe fallback when optional.
4. Add it to the application's `.env.example` (commented out unless it is a non-secret default), to the inventory in `scripts/env-check.mjs` and to §4 here.
5. Add the hosted value in the platform (Render/EAS/GitHub), never in a file. Run `npm run env:check` and `npm run test:env`.

## 8. Deployment

- **Render API (`dormiostay-api`).** `rootDir: apps/api`. Runtime values come from the Render environment: the Blueprint `envVars`, with `sync: false` for secrets entered in the dashboard. No `.env` file is deployed (untracked files are not in the repository). Add provider keys such as `GEOAPIFY_API_KEY` and `BREVO_API_KEY` in the dashboard when those features are activated. Restart or redeploy after changes.
- **Render Web (`dormiostay-web`).** Static build `npm ci && npm run build`. `VITE_*` values must be set in the static site's environment before the build; they are build-time only. `VITE_GEOAPIFY_MAP_KEY` (origin-restricted) is still pending (Operational Readiness Checklist, T-26). Rebuild after any change.
- **Vercel.** The repository has no Vercel configuration. Any Vercel project keeps its own dashboard variables, which take precedence as process environment. Untracked local files are never part of a Git-based deployment.
- **GitHub Actions.** CI defines its own deterministic test values (`.github/workflows/ci.yml`). No local file or developer credential is used, and Web/API tests ignore env files by design.
- **Expo EAS.** `eas.json` profiles set `APP_VARIANT`, `EXPO_PUBLIC_APP_VARIANT` and, for preview/production, `EXPO_PUBLIC_API_BASE_URL`. EAS uploads respect `.gitignore`, so `apps/mobile/.env.local` is not uploaded. Secrets never go into `EXPO_PUBLIC_*`, `extra` or `eas.json`; signing credentials stay in EAS credential storage. `npm run config:mobile` rejects secret-like names in the public config.
