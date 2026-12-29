#!/usr/bin/env node
// DormioStay environment check (`npm run env:check`). Reads local env files and templates,
// reports readiness and scope problems, and never prints a value. No network, no writes.
// The inventory below is the machine-readable twin of docs/Environment Configuration.md.
//
// Effective values come from the applications' own installed loaders, never from a parser of
// this script: Vite `loadEnv` (Web), `@expo/env` `parseProjectEnv` (Mobile) and python-dotenv
// `dotenv_values`, which pydantic-settings and Alembic use (API and root files). This script only
// scans lines for variable NAMES (commented documentation and repeated assignments).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { debuglog, parseEnv as parseDotenvText } from 'node:util';

/**
 * status:
 *   required  - needed for basic startup of that application (loaded from its file or process)
 *   feature   - needed only when the named feature is used (`feature`)
 *   optional  - has a safe default
 *   dev       - development/diagnostic only; must never be set for hosted builds
 *   planned   - documented in the architecture, not read by the current code
 *   deprecated- read but unsupported; leave unset
 *   process   - read by the API runtime from the process environment only (os.environ); an
 *               application-file entry is not applied at runtime, so export it or set it on the host
 *   test      - read only from the shell environment by opt-in tests (a file entry is ignored)
 *   command   - input of one operator command (`feature` names it), read from the process
 *               environment only; export it for that command, never store it. `guard: true` marks
 *               a migration safety guard: Alembic's load_dotenv() would apply a stored guard to
 *               every migration, so a file entry is an error.
 * alembic: true - read from os.environ on the migration path, so Alembic's load_dotenv() applies
 *               an apps/api/.env entry to every migration even though the API runtime or the
 *               owning command would not; diagnostics say so instead of "no effect".
 * scope: public (compiled into a client bundle) or private (server/infrastructure only).
 * secret: a credential; templates must never carry a value for it.
 * replacedBy: another variable that makes this one unnecessary for its feature when it is set.
 * pattern, expected: the only accepted format of a set value (backend variables), and its
 *               description for the error message.
 */
const v = (app, name, status, scope, extra = {}) => ({ app, name, status, scope, ...extra });

export const APPS = {
  root: { file: '.env', template: '.env.example', label: 'Root (Docker Compose)' },
  api: { file: 'apps/api/.env', template: 'apps/api/.env.example', label: 'Backend API' },
  web: { file: 'apps/web/.env.local', template: 'apps/web/.env.example', label: 'Web' },
  mobile: {
    file: 'apps/mobile/.env.local',
    template: 'apps/mobile/.env.example',
    label: 'Mobile (Expo)',
  },
};

export const INVENTORY = [
  // Root: Docker Compose interpolation only.
  v('root', 'POSTGRES_PASSWORD', 'feature', 'private', { feature: 'Docker Compose', secret: true }),
  v('root', 'POSTGRES_DB', 'optional', 'private'),
  v('root', 'POSTGRES_USER', 'optional', 'private'),

  // Backend: core startup.
  v('api', 'APP_ENV', 'required', 'private'),
  v('api', 'DATABASE_URL', 'required', 'private', { secret: true }),
  v('api', 'FRONTEND_ORIGIN', 'required', 'private'),
  v('api', 'DATABASE_URL_DIRECT', 'feature', 'private', { feature: 'Migrations', secret: true }),
  v('api', 'REQUEST_ID_HEADER', 'optional', 'private'),
  v('api', 'DATABASE_CONNECT_TIMEOUT_SECONDS', 'optional', 'private'),
  v('api', 'PGSSLROOTCERT', 'process', 'private', { alembic: true }),
  v('api', 'SENTRY_DSN', 'feature', 'private', { feature: 'Monitoring' }),
  // Authentication (public activation is a separate owner release, AUTH-02).
  v('api', 'AUTH_ENDPOINTS_ENABLED', 'optional', 'private'),
  v('api', 'CSRF_SECRET', 'feature', 'private', {
    feature: 'Authentication',
    secret: true,
    aliases: ['CSRF_SECRET_KEY'],
  }),
  v('api', 'TOTP_ENCRYPTION_KEY', 'feature', 'private', {
    feature: 'Authentication',
    secret: true,
  }),
  v('api', 'SESSION_COOKIE_NAME', 'optional', 'private'),
  v('api', 'SESSION_IDLE_MINUTES', 'optional', 'private'),
  v('api', 'SESSION_ABSOLUTE_DAYS', 'optional', 'private'),
  v('api', 'ADMIN_SESSION_IDLE_MINUTES', 'optional', 'private'),
  v('api', 'ADMIN_SESSION_ABSOLUTE_HOURS', 'optional', 'private'),
  v('api', 'ADMIN_MFA_CHALLENGE_COOKIE_NAME', 'optional', 'private'),
  v('api', 'ADMIN_MFA_CHALLENGE_TTL_SECONDS', 'optional', 'private'),
  v('api', 'CSRF_PROTECTION_ENABLED', 'optional', 'private'),
  v('api', 'CSRF_TOKEN_EXPIRE_SECONDS', 'optional', 'private'),
  v('api', 'CSRF_ANON_COOKIE_NAME', 'optional', 'private'),
  // Rate limiting.
  v('api', 'REDIS_URL', 'feature', 'private', { feature: 'Redis rate limiting', secret: true }),
  v('api', 'RATE_LIMIT_ENABLED', 'optional', 'private'),
  v('api', 'RATE_LIMIT_CONNECT_TIMEOUT_SECONDS', 'optional', 'private'),
  v('api', 'TRUSTED_PROXIES', 'optional', 'private'),
  v('api', 'UPSTASH_REDIS_REST_URL', 'deprecated', 'private', { secret: true }),
  v('api', 'UPSTASH_REDIS_REST_TOKEN', 'deprecated', 'private', { secret: true }),
  // Email.
  v('api', 'BREVO_API_KEY', 'feature', 'private', { feature: 'Email (Brevo)', secret: true }),
  v('api', 'EMAIL_FROM_ADDRESS', 'feature', 'private', { feature: 'Email (Brevo)' }),
  v('api', 'EMAIL_FROM_NAME', 'optional', 'private'),
  v('api', 'BREVO_API_URL', 'optional', 'private'),
  v('api', 'BREVO_WEBHOOK_SECRET', 'feature', 'private', {
    feature: 'Email delivery webhook',
    secret: true,
  }),
  v('api', 'EMAIL_WORKER_BATCH_SIZE', 'optional', 'private'),
  v('api', 'EMAIL_WORKER_IN_PROCESS_ENABLED', 'optional', 'private'),
  v('api', 'EMAIL_WORKER_POLL_INTERVAL_SECONDS', 'optional', 'private'),
  v('api', 'EMAIL_DEV_MODE', 'optional', 'private'),
  // Geocoding.
  v('api', 'GEOAPIFY_API_KEY', 'feature', 'private', { feature: 'Geocoding', secret: true }),
  v('api', 'GEOAPIFY_TIMEOUT_SECONDS', 'optional', 'private'),
  v('api', 'GEOAPIFY_COUNTRY_FILTER', 'optional', 'private'),
  v('api', 'GEOAPIFY_PROXIMITY_BIAS', 'optional', 'private'),
  v('api', 'GEOAPIFY_LANG', 'optional', 'private'),
  v('api', 'GEOAPIFY_AUTOCOMPLETE_LIMIT', 'optional', 'private'),
  v('api', 'GEOAPIFY_CACHE_TTL_SECONDS', 'optional', 'private'),
  // Images.
  v('api', 'CLOUDINARY_CLOUD_NAME', 'feature', 'private', { feature: 'Images (Cloudinary)' }),
  v('api', 'CLOUDINARY_API_KEY', 'feature', 'private', {
    feature: 'Images (Cloudinary)',
    secret: true,
  }),
  v('api', 'CLOUDINARY_API_SECRET', 'feature', 'private', {
    feature: 'Images (Cloudinary)',
    secret: true,
  }),
  v('api', 'CLOUDINARY_TIMEOUT_SECONDS', 'optional', 'private'),
  v('api', 'CLOUDINARY_SIGN_TTL_SECONDS', 'optional', 'private'),
  // Private documents.
  v('api', 'R2_ACCOUNT_ID', 'feature', 'private', {
    feature: 'Private documents (R2)',
    replacedBy: 'R2_ENDPOINT_HOST',
  }),
  // Backblaze B2 instead of Cloudflare R2; the API refuses to start with any other value.
  v('api', 'R2_ENDPOINT_HOST', 'optional', 'private', {
    pattern: /^s3\.[a-z]+-[a-z]+-[0-9]{3}\.backblazeb2\.com$/,
    expected: 'an exact lowercase host s3.<region>.backblazeb2.com, without scheme, port or path',
  }),
  v('api', 'R2_ACCESS_KEY_ID', 'feature', 'private', {
    feature: 'Private documents (R2)',
    secret: true,
  }),
  v('api', 'R2_SECRET_ACCESS_KEY', 'feature', 'private', {
    feature: 'Private documents (R2)',
    secret: true,
  }),
  v('api', 'R2_BUCKET_PRIVATE', 'feature', 'private', { feature: 'Private documents (R2)' }),
  v('api', 'R2_PRESIGN_EXPIRY_SECONDS', 'optional', 'private'),
  // Planned in the Technical Architecture; no code reads these yet.
  v('api', 'AI_PROVIDER', 'planned', 'private'),
  v('api', 'AI_MODEL', 'planned', 'private'),
  v('api', 'GEMINI_API_KEY', 'planned', 'private', { secret: true }),
  v('api', 'AI_DEFAULT_DAILY_LIMIT_PER_USER', 'planned', 'private'),
  v('api', 'AI_GLOBAL_DAILY_LIMIT', 'planned', 'private'),
  v('api', 'PUBLIC_CONTACT_EMAIL', 'planned', 'private'),
  // Opt-in integration tests read these from the shell only.
  v('api', 'TEST_DATABASE_URL', 'test', 'private', { secret: true }),
  v('api', 'TEST_DATABASE_NAME', 'test', 'private', { alembic: true }),
  v('api', 'TEST_APP_DATABASE_URL', 'test', 'private', { secret: true }),
  v('api', 'T06_POSTGRES_TEST', 'test', 'private'),
  v('api', 'T08_REDIS_TEST', 'test', 'private'),
  v('api', 'OFFLINE_ONLY', 'test', 'private'),
  // Operator commands: read from the process environment only; export for the single command.
  v('api', 'INITIAL_ADMIN_EMAIL', 'command', 'private', { feature: 'Admin bootstrap' }),
  v('api', 'ADMIN_BOOTSTRAP_DATABASE_URL', 'command', 'private', {
    feature: 'Admin bootstrap',
    secret: true,
  }),
  v('api', 'MIGRATION_ACTION', 'command', 'private', { feature: 'Migrations', guard: true }),
  v('api', 'MIGRATION_CONFIRMATION', 'command', 'private', { feature: 'Migrations', guard: true }),
  v('api', 'MIGRATION_ENVIRONMENT', 'command', 'private', { feature: 'Migrations', guard: true }),
  v('api', 'MIGRATION_MODE', 'command', 'private', { feature: 'Migrations', guard: true }),
  v('api', 'MIGRATION_OFFLINE', 'command', 'private', { feature: 'Migrations', guard: true }),
  v('api', 'ALEMBIC_OFFLINE', 'command', 'private', { feature: 'Migrations', guard: true }),
  v('api', 'NEON_API_KEY', 'command', 'private', {
    feature: 'Neon verification',
    secret: true,
    alembic: true,
  }),
  v('api', 'NEON_ADMIN_PASSWORD', 'command', 'private', {
    feature: 'Neon staging provisioning',
    secret: true,
  }),

  // Web: every VITE_ value is public and compiled into the bundle.
  v('web', 'VITE_GEOAPIFY_MAP_KEY', 'feature', 'public', { feature: 'Interactive map' }),
  v('web', 'VITE_SUPPORTED_AREA_RADIUS_KM', 'optional', 'public'),
  v('web', 'VITE_MAP_FIXTURE_STYLE_URL', 'dev', 'public'),
  v('web', 'VITE_DIAGNOSTIC_PREVIEW', 'dev', 'public'),
  v('web', 'VITE_SITE_URL', 'planned', 'public'),
  v('web', 'VITE_SENTRY_DSN', 'planned', 'public'),
  v('web', 'VITE_CLOUDINARY_CLOUD_NAME', 'planned', 'public'),

  // Mobile: every EXPO_PUBLIC_ value is public and compiled into the app.
  v('mobile', 'APP_VARIANT', 'optional', 'public'),
  v('mobile', 'EXPO_PUBLIC_APP_VARIANT', 'optional', 'public'),
  v('mobile', 'EXPO_PUBLIC_API_BASE_URL', 'feature', 'public', { feature: 'API connectivity' }),
  v('mobile', 'EXPO_PUBLIC_R2_UPLOAD_ORIGIN', 'feature', 'public', {
    feature: 'Host document upload',
  }),
  v('mobile', 'EXPO_PUBLIC_SENTRY_DSN', 'feature', 'public', { feature: 'Monitoring' }),
  v('mobile', 'EXPO_PUBLIC_GEOAPIFY_MAP_KEY', 'feature', 'public', { feature: 'Native map' }),
  v('mobile', 'EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM', 'optional', 'public'),
];

const BY_NAME = new Map();
for (const entry of INVENTORY) {
  BY_NAME.set(entry.name, entry);
  for (const alias of entry.aliases ?? []) BY_NAME.set(alias, entry);
}

/**
 * Client loaders. Vite (`loadEnv`) and Expo (`@expo/env`) read the same files from the
 * application directory, lowest to highest precedence: `.env`, `.env.local`, `.env.[mode]`,
 * `.env.[mode].local`; variables already in the process environment win over every file. Both
 * parse with Node's `util.parseEnv` but expand references differently (Vite: a dotenv-expand 12
 * variant; Expo: a dotenv-expand 11 port), so each client is assessed with its own installed
 * loader. The supported commands use `development` (dev server, `expo start`) and `production`
 * (`vite build`, preview, `expo export`) modes. Vitest is configured never to read env files.
 */
export const CLIENTS = {
  web: { dir: 'apps/web', prefix: 'VITE_', loader: 'Vite', pkg: 'vite' },
  mobile: { dir: 'apps/mobile', prefix: 'EXPO_PUBLIC_', loader: 'Expo', pkg: '@expo/env' },
};
export const MODES = ['development', 'production'];
const modeFiles = (mode) => ['.env', '.env.local', `.env.${mode}`, `.env.${mode}.local`];
const SUPPORTED_CLIENT_FILES = new Set(MODES.flatMap(modeFiles));

/** The repository this script belongs to: its installed loaders and API interpreter are used. */
const CHECKER_REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PRIVATE_NAME_RE =
  /(SECRET|PASSWORD|PASSWD|TOKEN|PRIVATE|DATABASE|DB_URL|CSRF|TOTP|BREVO|REDIS|SERVICE_ROLE|ACCESS_KEY|GEMINI)/i;
/**
 * Recognised template placeholders. Such a value is never treated as configured. Any other
 * non-empty value counts as present; it is not validated against the provider. Applied only to
 * effective (parsed and expanded) values.
 */
export const PLACEHOLDER_RE =
  /^(?:change[-_ ]?me|todo|tbd|placeholder|example|xxx+|\*+|<[^>]*>|\{\{[^}]*\}\}|your[-_ ].*|replace[-_ ].*|insert[-_ ].*|\.\.\.)$/i;
/**
 * References either client loader may expand in a parsed file value: the union of Vite's
 * (`$NAME`, `${NAME…}`) and Expo's (`$name.x`, `${name…}`) reference syntax, so it can only
 * over-report. An escaped `\$` is literal in both. Used for a conservative policy check (a public
 * value may reference public variables only); effective values always come from the loaders.
 */
const REFERENCE_RE = /(?<!\\)\$\{?([\w.]+)/g;
/** Credentials shorter than this are not used for substring (embedded-value) matching. */
const MIN_EMBEDDED_CREDENTIAL_LENGTH = 16;

/**
 * Splits dotenv text into assignments and commented-out (documented, unset) names. Values are
 * `values[name]`, by default Node's `util.parseEnv`, the parser both client loaders use; backend
 * files pass python-dotenv's values. The line scan only finds names (a parser collapses repeated
 * assignments and drops commented ones), and a scanned name the parser did not produce (such as a
 * line inside a quoted multi-line value) is ignored.
 */
export function parseEnv(text, values = parseDotenvText(text)) {
  const assigned = [];
  const commented = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const off = /^#\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (off) {
      commented.add(off[1]);
      continue;
    }
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=/.exec(line);
    if (!m || !Object.hasOwn(values, m[1])) continue;
    const value = values[m[1]];
    // null: the name is known but its value could not be established (names-only checks).
    if (value !== null && typeof value !== 'string') continue;
    assigned.push({ name: m[1], value });
  }
  return { assigned, commented };
}

/** Names whose value a loader-side debug logger could print; removed while loaders run. */
const LOGGER_ENV = ['DEBUG', 'NODE_DEBUG', 'EXPO_DEBUG', 'VITE_DEBUG_FILTER'];
const stringEnv = (env) =>
  Object.fromEntries(Object.entries(env).filter(([, value]) => typeof value === 'string'));

/**
 * Runs `fn` with `process.env` replaced by a copy of the assessed environment (loaders read and
 * may write `process.env`) and console output suppressed, then restores both. Debug-logger
 * switches are removed so no loader can log a value.
 */
function withLoaderEnvironment(env, fn) {
  const savedEnv = process.env;
  const methods = ['log', 'info', 'warn', 'error', 'debug'];
  const savedConsole = methods.map((m) => console[m]);
  const isolated = stringEnv(env);
  for (const name of LOGGER_ENV) delete isolated[name];
  process.env = isolated;
  for (const m of methods) console[m] = () => undefined;
  try {
    return fn(isolated);
  } finally {
    process.env = savedEnv;
    methods.forEach((m, i) => (console[m] = savedConsole[i]));
  }
}

/** Imports the installed client loaders (resolved from this repository's applications). */
async function importClientLoaders(env) {
  const loaders = {};
  const savedEnv = process.env;
  process.env = stringEnv(env);
  for (const name of LOGGER_ENV) delete process.env[name];
  try {
    for (const [app, client] of Object.entries(CLIENTS)) {
      try {
        // Bounded resolution: only this repository's own installations (the application's
        // node_modules, then the workspace root's). Node would otherwise also search every
        // ancestor directory, so an unrelated installation could stand in for a missing loader.
        const base = [path.join(CHECKER_REPO, client.dir), CHECKER_REPO].find((dir) =>
          existsSync(path.join(dir, 'node_modules', ...client.pkg.split('/'), 'package.json')),
        );
        if (!base) throw new Error('loader not installed in this repository');
        const require = createRequire(path.join(base, 'package.json'));
        if (app === 'web') {
          const vite = await import(pathToFileURL(require.resolve(client.pkg)).href);
          loaders.web = (dir, mode) => vite.loadEnv(mode, dir, '');
        } else {
          const expo = require(client.pkg);
          // Expo never overrides a variable already in the process environment.
          loaders.mobile = (dir, mode, isolated) => ({
            ...expo.parseProjectEnv(dir, { mode, silent: true, systemEnv: { ...isolated } }).env,
            ...isolated,
          });
        }
      } catch {
        loaders[app] = null;
      }
    }
  } finally {
    process.env = savedEnv;
  }
  return loaders;
}

// ---------------------------------------------------------------------------------------------
// Subprocess boundary. Every subprocess of this checker is started by `runSubprocess`, with an
// explicitly constructed environment (never `process.env`), no shell, captured stdout/stderr that
// are never forwarded, and no configuration value in its arguments.
//
// Node's child-process tracing (`NODE_DEBUG=child_process`, `*`, …) prints each subprocess's
// options, including its environment and stdin input, to stderr. Node reads NODE_DEBUG once at
// startup, so removing it later does not disable the trace. `childProcessTracing` therefore asks
// Node for the cached state, and a subprocess that would carry configuration values is never
// started while tracing is active.
// ---------------------------------------------------------------------------------------------
const childProcessTracing = () => debuglog('child_process').enabled === true;

/** Host variables a subprocess may need to start; none is a credential. */
const HOST_ENV = ['PATH', 'HOME', 'XDG_CONFIG_HOME', 'SYSTEMROOT', 'SystemRoot', 'USERPROFILE'];

/**
 * Runs one subprocess. `env` is the complete child environment. `carriesValues` marks a call
 * whose environment or input contains configuration values: it is refused while child-process
 * tracing is active. Returns `{ refused: true }`, or the spawnSync result (never printed).
 */
function runSubprocess(command, args, { env, input, carriesValues = false, timeout = 20000 }) {
  if (carriesValues && childProcessTracing()) return { refused: true };
  return spawnSync(command, args, {
    env,
    input,
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
}

/**
 * Git environment: only the host variables Git needs to find itself and the user's ignore
 * configuration (`HOME`/`XDG_CONFIG_HOME`), a fixed locale, and no inherited Git overrides
 * (`GIT_DIR`, `GIT_CONFIG_*`, …), application or provider variables.
 */
function gitEnv() {
  const env = { LC_ALL: 'C' };
  for (const name of HOST_ENV) {
    if (typeof process.env[name] === 'string') env[name] = process.env[name];
  }
  return env;
}

function git(root, args) {
  const result = runSubprocess('git', ['-C', root, ...args], { env: gitEnv() });
  if (result.error || typeof result.status !== 'number') return null;
  return result.status;
}

/**
 * The backend loader protocol: python-dotenv run by the API's interpreter, in two stages. Both
 * stages start with an empty environment (`-I` also ignores PYTHON* switches) and receive file
 * paths only as arguments.
 *
 * Stage `meta` uses python-dotenv's own parser (`parse_stream`) and interpolation tokenizer
 * (`parse_variables`) and returns, per file, every binding in order: its key (null for blank,
 * comment and invalid text), source line, length in UTF-16 units, the error flag, whether it has
 * a value, and the names it needs from the process environment. A name is needed only when a
 * `${NAME}` atom of a parsed value refers to a key not bound earlier in the same file, which is
 * exactly when `dotenv_values` (override=True) consults `os.environ`. No value is returned and
 * no process value is sent, so this stage may run under child-process tracing.
 *
 * Stage `values` receives on stdin only the needed process values, installs them as `os.environ`
 * and returns `dotenv_values` for each file (null for a valueless declaration).
 */
const PYTHON_DOTENV = [
  'import json, os, sys',
  'from dotenv import dotenv_values',
  'from dotenv.parser import parse_stream',
  'from dotenv.variables import Variable, parse_variables',
  'mode, files = sys.argv[1], sys.argv[2:]',
  'if mode == "meta":',
  '    out = {}',
  '    for p in files:',
  '        items, bound = [], set()',
  '        with open(p, encoding="utf-8") as stream:',
  '            for b in parse_stream(stream):',
  '                needs = []',
  '                if b.key is not None and b.value is not None:',
  '                    needs = sorted({a.name for a in parse_variables(b.value) if isinstance(a, Variable) and a.name not in bound})',
  '                if b.key is not None:',
  '                    bound.add(b.key)',
  '                items.append({"key": b.key, "line": b.original.line, "units": len(b.original.string.encode("utf-16-le")) // 2, "error": b.error, "valued": b.value is not None, "needs": needs})',
  '        out[p] = items',
  'else:',
  '    referenced = json.load(sys.stdin)',
  '    os.environ.clear()',
  '    os.environ.update(referenced)',
  '    out = {p: dict(dotenv_values(p)) for p in files}',
  'sys.stdout.write(json.dumps(out))',
].join('\n');

function runPython(python, mode, files, input, carriesValues) {
  const childEnv = {};
  for (const name of ['SYSTEMROOT', 'SystemRoot']) {
    if (typeof process.env[name] === 'string') childEnv[name] = process.env[name];
  }
  const result = runSubprocess(python, ['-I', '-X', 'utf8', '-c', PYTHON_DOTENV, mode, ...files], {
    env: childEnv,
    input: JSON.stringify(input),
    carriesValues,
  });
  if (result.refused) return { ok: false, reason: 'tracing-enabled' };
  if (result.error || result.status !== 0) return { ok: false, reason: 'subprocess-failed' };
  try {
    return { ok: true, data: JSON.parse(result.stdout) };
  } catch {
    return { ok: false, reason: 'invalid-output' };
  }
}

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const NAME_TEXT_RE = /^[^\s=#'"$]+$/;

/**
 * Structural completeness of the `meta` stage for one file (no dotenv parsing here): the
 * bindings must tile the file exactly (every character accounted for, lines consistent), a
 * key binding must begin with its key, and a keyless, valid binding may contain only blank or
 * comment lines. Returns the bindings, or null when completeness cannot be established.
 */
function verifyBindings(text, items) {
  if (!Array.isArray(items)) return null;
  let offset = 0;
  let line = 1;
  for (const item of items) {
    if (
      !isRecord(item) ||
      !Number.isInteger(item.units) ||
      item.units < 0 ||
      item.line !== line ||
      typeof item.error !== 'boolean' ||
      typeof item.valued !== 'boolean' ||
      !Array.isArray(item.needs) ||
      !item.needs.every((n) => typeof n === 'string')
    ) {
      return null;
    }
    const slice = text.slice(offset, offset + item.units);
    if (slice.length !== item.units) return null;
    if (item.key === null) {
      if (item.valued || item.needs.length) return null;
      const commentOnly = slice.split('\n').every((l) => /^\s*(#.*)?$/.test(l));
      if (!item.error && !commentOnly) return null;
    } else {
      if (typeof item.key !== 'string' || !NAME_TEXT_RE.test(item.key) || item.error) return null;
      const head = slice
        .replace(/^\s+/, '')
        .replace(/^export\s+/, '')
        .replace(/^'/, '');
      if (!head.startsWith(item.key)) return null;
    }
    offset += item.units;
    line += (slice.match(/\n/g) ?? []).length;
  }
  return offset === text.length ? items : null;
}

/**
 * Backend file values exactly as pydantic-settings and Alembic read them (python-dotenv). Returns
 * `{ ok: true, values, invalidLines, keys }` (`keys`: every key binding in file order), or
 * `{ ok: false, reason }` when complete values cannot be
 * established. There is deliberately no fallback parser.
 *   reason: 'missing-interpreter' | 'tracing-enabled' | 'subprocess-failed' | 'invalid-output'
 */
function readBackendValues(root, rels, env) {
  const present = rels.filter((rel) => existsSync(path.join(root, rel)));
  if (present.length === 0) return { ok: true, values: {}, invalidLines: {}, keys: {} };
  const python = [
    path.join(CHECKER_REPO, 'apps/api/.venv/bin/python'),
    path.join(CHECKER_REPO, 'apps/api/.venv/Scripts/python.exe'),
  ].find((candidate) => existsSync(candidate));
  if (!python) return { ok: false, reason: 'missing-interpreter' };
  const files = present.map((rel) => path.join(root, rel));
  // Python reads with universal newlines; compare against the same text.
  const texts = files.map((file) => readFileSync(file, 'utf8').replace(/\r\n?/g, '\n'));

  // Stage 1: binding inventory, without any process value.
  const meta = runPython(python, 'meta', files, {}, false);
  if (!meta.ok) return meta;
  if (!isRecord(meta.data)) return { ok: false, reason: 'invalid-output' };
  const inventories = files.map((file, i) => verifyBindings(texts[i], meta.data[file]));
  if (inventories.some((items) => items === null)) return { ok: false, reason: 'invalid-output' };

  // Stage 2: only the process values a parsed assignment actually needs.
  const referenced = {};
  for (const items of inventories) {
    for (const item of items) {
      for (const name of item.needs) {
        if (typeof env[name] === 'string') referenced[name] = env[name];
      }
    }
  }
  const result = runPython(python, 'values', files, referenced, Object.keys(referenced).length > 0);
  if (!result.ok) return result;
  if (!isRecord(result.data)) return { ok: false, reason: 'invalid-output' };

  // Completeness: exactly the inventoried keys; null only where the last binding of a key is a
  // valueless declaration (python-dotenv keeps the last of duplicate definitions).
  const values = {};
  const invalidLines = {};
  const keyCounts = {}; // every key binding, in file order (repeats included)
  for (let i = 0; i < files.length; i += 1) {
    const expected = new Map();
    for (const item of inventories[i]) if (item.key !== null) expected.set(item.key, item.valued);
    const output = result.data[files[i]];
    if (!isRecord(output)) return { ok: false, reason: 'invalid-output' };
    const keys = Object.keys(output);
    if (keys.length !== expected.size) return { ok: false, reason: 'invalid-output' };
    for (const key of keys) {
      if (!expected.has(key)) return { ok: false, reason: 'invalid-output' };
      const value = output[key];
      if (expected.get(key) ? typeof value !== 'string' : value !== null) {
        return { ok: false, reason: 'invalid-output' };
      }
    }
    values[present[i]] = output;
    invalidLines[present[i]] = inventories[i].filter((item) => item.error).map((item) => item.line);
    keyCounts[present[i]] = inventories[i]
      .filter((item) => item.key !== null)
      .map((item) => item.key);
  }
  return { ok: true, values, invalidLines, keys: keyCounts };
}

/** Why the backend values are unavailable, and how to recover (never a raw error or value). */
const API_INSTALL =
  'install it as in README "Install from a fresh clone" (in apps/api: `uv venv --python 3.12`, then `uv pip install -r pyproject.toml --group dev`) and rerun';
const BACKEND_UNAVAILABLE = {
  'missing-interpreter': `the API virtual environment (apps/api/.venv) is missing; ${API_INSTALL}`,
  'subprocess-failed': `the API interpreter could not run python-dotenv (output not shown); reinstall: ${API_INSTALL}`,
  'invalid-output': `the API interpreter returned an invalid or incomplete result; reinstall: ${API_INSTALL}`,
  'tracing-enabled':
    'Node child-process tracing is enabled (NODE_DEBUG, read when Node starts), which would print the values sent to the backend parser. Rerun without NODE_DEBUG',
};

const digest = (value) => createHash('sha256').update(value).digest('hex');
/** A value that can actually be used: non-empty and not a recognised placeholder. */
const usable = (value) =>
  typeof value === 'string' && value.trim() !== '' && !PLACEHOLDER_RE.test(value.trim());

/** Env files a client loader would read from its directory (templates excluded). */
function clientEnvFiles(root, app) {
  const dir = path.join(root, CLIENTS[app].dir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\.env(?:\..+)?$/.test(f) && f !== '.env.example')
    .sort()
    .map((f) => `${CLIENTS[app].dir}/${f}`);
}

/**
 * Runs every check and returns a structured report (names, locations and states only; never a
 * value, substring or fingerprint). `env` is the process environment to assess (default:
 * `process.env`). Effective values come from the installed loaders (see the header).
 */
export async function checkEnvironment({ root, apps = Object.keys(APPS), env = process.env } = {}) {
  const report = { apps: {}, errors: 0, warnings: 0, incomplete: 0 };
  const insideRepo = git(root, ['rev-parse', '--is-inside-work-tree']) === 0;
  const PROCESS = 'process environment';
  const processEnv = stringEnv(env);

  // Backend files are read with the backend's own parser (python-dotenv), client files with
  // Node's util.parseEnv (the parser of both client loaders). Without the backend parser, backend
  // files are used for name-only checks; no verdict depends on another parser's reading.
  const backend = readBackendValues(root, [APPS.root.file, APPS.api.file], processEnv);
  /**
   * A file's assignments come only from its loader's own parser output, never from a line scan:
   * backend files from python-dotenv's validated binding inventory and values (quoted keys
   * included), client files from Node's util.parseEnv (the parser of both client loaders).
   * `repeated` lists keys defined more than once (the client parser collapses repeats, so only
   * that diagnostic uses the name scan). Without the backend parser, backend names come from
   * Node's parser with unknown (null) values; the verification is then incomplete anyway.
   */
  const fileAssignments = (app, rel, text, nodeValues) => {
    const unique = (names) => [...new Set(names)];
    const repeatedIn = (names) => unique(names.filter((n, i) => names.indexOf(n) !== i));
    if (CLIENTS[app]) {
      return {
        assigned: Object.entries(nodeValues).map(([name, value]) => ({ name, value })),
        repeated: repeatedIn(parseEnv(text).assigned.map((a) => a.name)),
      };
    }
    if (backend.ok) {
      const keys = backend.keys[rel] ?? [];
      const values = backend.values[rel] ?? {};
      return {
        assigned: unique(keys).map((name) => ({ name, value: values[name] })),
        repeated: repeatedIn(keys),
      };
    }
    return {
      assigned: Object.keys(nodeValues).map((name) => ({ name, value: null })),
      repeated: [],
    };
  };
  const files = {};
  for (const app of Object.keys(APPS)) {
    const rels = CLIENTS[app] ? clientEnvFiles(root, app) : [];
    if (!rels.includes(APPS[app].file)) rels.unshift(APPS[app].file);
    files[app] = rels.map((rel) => {
      const full = path.join(root, rel);
      if (!existsSync(full)) return { rel, parsed: null, alternative: {} };
      const text = readFileSync(full, 'utf8');
      const nodeValues = parseDotenvText(text);
      return { rel, parsed: fileAssignments(app, rel, text, nodeValues), alternative: nodeValues };
    });
  }

  // Private credentials configured for the server side (in memory only, for reuse detection).
  // Each stored credential as python-dotenv reads it (root: also as Node reads it, because
  // Docker Compose's own parser is not run), plus process values.
  const privateCredentials = [];
  const addCredential = (name, value) => {
    if (usable(value)) privateCredentials.push({ name, value: value.trim() });
  };
  for (const app of ['root', 'api']) {
    for (const { parsed, alternative } of files[app]) {
      for (const { name, value } of parsed?.assigned ?? []) {
        const entry = BY_NAME.get(name);
        if (entry?.app !== app || !entry.secret) continue;
        addCredential(name, value);
        // Compose's parser is not run for the root file, so its Node reading is also compared.
        // The API file is read by python-dotenv alone, exactly as the API reads it.
        if (app === 'root') addCredential(name, alternative[name]);
      }
    }
    for (const [name, value] of Object.entries(processEnv)) {
      const entry = BY_NAME.get(name);
      if (entry?.app === app && entry.secret) addCredential(name, value);
    }
  }
  const reusedCredential = (value) => {
    const v = value.trim();
    if (!v) return null;
    const hit = privateCredentials.find(
      (c) =>
        c.value === v || (c.value.length >= MIN_EMBEDDED_CREDENTIAL_LENGTH && v.includes(c.value)),
    );
    return hit?.name ?? null;
  };
  const loaders = apps.some((app) => CLIENTS[app]) ? await importClientLoaders(processEnv) : {};

  // Cross-application duplicates, by digest, from the canonical files.
  const values = new Map();
  for (const app of Object.keys(APPS)) {
    const canonical = files[app].find((f) => f.rel === APPS[app].file);
    for (const { name, value } of canonical?.parsed?.assigned ?? []) {
      if (!value) continue;
      if (!values.has(name)) values.set(name, new Map());
      values.get(name).set(app, digest(value));
    }
  }

  for (const app of apps) {
    const spec = APPS[app];
    const client = CLIENTS[app];
    const issues = [];
    const seenMessages = new Set();
    const add = (level, message) => {
      if (seenMessages.has(message)) return;
      seenMessages.add(message);
      issues.push({ level, message });
      if (level === 'error') report.errors += 1;
      else if (level === 'warn') report.warnings += 1;
      else if (level === 'incomplete') report.incomplete += 1;
    };
    // Verification that could not be completed (missing or failed loader): never a pass.
    const backendAssessable = backend.ok || !files[app].some((f) => f.parsed);
    const failedModes = new Set();

    // Template parity and template hygiene.
    const templatePath = path.join(root, spec.template);
    if (!existsSync(templatePath)) {
      add('error', `Template ${spec.template} is missing.`);
    } else {
      const template = parseEnv(readFileSync(templatePath, 'utf8'));
      const documented = new Set([...template.commented, ...template.assigned.map((a) => a.name)]);
      for (const entry of INVENTORY.filter((e) => e.app === app)) {
        if (!documented.has(entry.name)) add('error', `${spec.template} lacks ${entry.name}.`);
      }
      for (const { name, value } of template.assigned) {
        const entry = BY_NAME.get(name);
        if (!entry || entry.app !== app) {
          add('error', `${spec.template} assigns ${name}, which is not a ${app} variable.`);
        } else if (value && entry.secret) {
          add('error', `${spec.template} carries a value for credential ${name}.`);
        } else if (['command', 'test', 'process'].includes(entry.status)) {
          add('error', `${spec.template} assigns ${name}; it must stay commented out.`);
        }
      }
      for (const name of template.commented) {
        const entry = BY_NAME.get(name);
        if (!entry || entry.app !== app) {
          add('error', `${spec.template} documents ${name}, which is not a ${app} variable.`);
        }
      }
      if (
        insideRepo &&
        git(root, ['check-ignore', '-q', '--no-index', '--', spec.template]) === 0
      ) {
        add('error', `${spec.template} is ignored by Git but must be tracked.`);
      }
    }
    if (!insideRepo) {
      add('error', 'Not a Git work tree: cannot verify that local env files are ignored.');
    }
    if (backend.ok && !client) {
      for (const line of backend.invalidLines[spec.file] ?? []) {
        add(
          'error',
          `${spec.file} line ${line}: python-dotenv cannot parse this statement, so the API ` +
            'ignores it (content not shown).',
        );
      }
    }
    if (!backend.ok) {
      const why = BACKEND_UNAVAILABLE[backend.reason];
      if (!client && !backendAssessable) {
        add(
          'incomplete',
          `Security verification incomplete: ${spec.file} cannot be read with the backend parser ` +
            `(python-dotenv): ${why}. Its readiness was not assessed.`,
        );
      } else if (client) {
        add(
          'incomplete',
          `Security verification incomplete: private/public credential separation for ` +
            `${spec.label} cannot be verified, because the private backend files cannot be read ` +
            `with the backend parser (python-dotenv): ${why}.`,
        );
      }
    }

    // Every file the application (or its client loader) reads.
    for (const { rel, parsed } of files[app]) {
      const name0 = path.basename(rel);
      const canonical = rel === spec.file;
      if (!parsed) {
        if (canonical) {
          add(
            INVENTORY.some((e) => e.app === app && e.status === 'required') ? 'error' : 'info',
            `${spec.file} not found. Copy ${spec.template} to create it.`,
          );
        }
        continue;
      }
      if (insideRepo) {
        if (git(root, ['check-ignore', '-q', '--no-index', '--', rel]) !== 0) {
          add('error', `${rel} is not ignored by Git.`);
        }
        if (git(root, ['ls-files', '--error-unmatch', '--', rel]) === 0) {
          add('error', `${rel} is tracked by Git; remove it from the index.`);
        }
      }
      if (client && !SUPPORTED_CLIENT_FILES.has(name0)) {
        add(
          'error',
          `${rel} is not a supported env file (${client.loader} would load it for a non-standard ` +
            `mode, and it is not validated). Remove it or use ${spec.file}.`,
        );
        continue;
      }
      if (client && !canonical) {
        const modes = MODES.filter((m) => modeFiles(m).includes(name0));
        add(
          'info',
          `${rel} overrides ${spec.file} for ${modes.join(' and ')} builds; it is validated.`,
        );
      }
      for (const name of parsed.repeated) {
        add('error', `${name} is assigned more than once in ${rel}.`);
      }
      for (const { name, value } of parsed.assigned) {
        checkAssignment({ app, name, value, location: rel, add });
      }
    }

    // Process-injected client values are part of the effective configuration.
    if (client) {
      for (const [name, value] of Object.entries(processEnv)) {
        if (name.startsWith(client.prefix) || BY_NAME.get(name)?.app === app) {
          checkAssignment({
            app,
            name,
            value: value ?? '',
            location: PROCESS,
            add,
            inProcess: true,
          });
        }
      }
    }

    // Effective configuration: per client mode (from the installed loader), or the single
    // server configuration (backend file values, then the process environment).
    const contexts = client ? MODES : [null];
    const fileFor = (rel) => files[app].find((f) => f.rel === rel)?.parsed;
    const effective = contexts.map((mode) => {
      const merged = new Map();
      if (!client) {
        for (const { name, value } of fileFor(spec.file)?.assigned ?? []) {
          merged.set(name, { value, location: spec.file });
        }
        for (const [name, value] of Object.entries(processEnv)) {
          const entry = BY_NAME.get(name);
          if (entry?.app === app && !['command', 'test'].includes(entry.status)) {
            merged.set(name, { value, location: PROCESS });
          }
        }
        return { mode, merged };
      }
      const load = loaders[app];
      if (!load) {
        failedModes.add(mode);
        add(
          'incomplete',
          `Security verification incomplete: the installed ${client.loader} loader ` +
            `(${client.pkg}) is unavailable, so the effective ${spec.label} configuration and its ` +
            'credential separation cannot be verified. Install the workspace dependencies with ' +
            '`npm ci` at the repository root and rerun.',
        );
        return { mode, merged };
      }
      let values;
      try {
        const dir = path.join(root, client.dir);
        values = withLoaderEnvironment(processEnv, (isolated) => load(dir, mode, isolated));
        if (values === null || typeof values !== 'object') throw new TypeError('invalid');
      } catch {
        failedModes.add(mode);
        add(
          'incomplete',
          `Security verification incomplete: ${client.loader} failed to load the ${mode} ` +
            'configuration (loader error; details not shown), so its credential separation cannot ' +
            `be verified. Run the ${client.loader} command locally to see the rejected file.`,
        );
        return { mode, merged };
      }
      // Attribute each effective value to its source: the process wins over every file, then
      // the highest-precedence file that assigns it. A value from neither is derived by the
      // loader itself (for example Vite's VITE_USER_NODE_ENV); it is kept and checked, never
      // skipped.
      const order = modeFiles(mode)
        .map((f) => `${client.dir}/${f}`)
        .reverse();
      for (const [name, value] of Object.entries(values)) {
        if (typeof value !== 'string') continue;
        const location = Object.hasOwn(processEnv, name)
          ? PROCESS
          : (order.find((rel) => fileFor(rel)?.assigned.some((a) => a.name === name)) ??
            `${client.loader}-derived value`);
        merged.set(name, { value, location });
      }
      return { mode, merged };
    });

    // Public values: credential reuse in the effective value, references to non-public
    // variables, and references that resolve to nothing.
    if (client) {
      const reuse = new Map(); // "name|location|credential" -> modes in which it is effective
      const references = new Map(); // "name|location|shown reference" -> modes
      const emptied = new Map(); // "name|location" -> modes
      const note = (map, key, mode) => map.set(key, [...(map.get(key) ?? []), mode]);
      for (const { mode, merged } of effective) {
        for (const [name, { value, location }] of merged) {
          if (!name.startsWith(client.prefix)) continue;
          const reused = reusedCredential(value);
          if (reused) note(reuse, `${name}|${location}|${reused}`, mode);
          // Neither loader expands a value taken from the process environment.
          if (location === PROCESS) continue;
          const raw = fileFor(location)?.assigned.find((a) => a.name === name)?.value ?? '';
          for (const [, ref] of raw.matchAll(REFERENCE_RE)) {
            if (ref.startsWith(client.prefix)) continue;
            // Only inventory names are shown; any other text after `$` may be part of a value.
            const shown = BY_NAME.has(ref) ? ref : 'a non-public variable (name not shown)';
            note(references, `${name}|${location}|${shown}`, mode);
          }
          if (raw.trim() !== '' && value.trim() === '') note(emptied, `${name}|${location}`, mode);
        }
      }
      for (const [key, modes] of reuse) {
        const [name, location, credential] = key.split('|');
        add(
          'error',
          `${name} (${location}; effective for ${modes.join(' and ')}) reuses the private ` +
            `credential ${credential}. Public values are compiled into the client; use a separate ` +
            'public key.',
        );
      }
      for (const key of references.keys()) {
        const [name, location, shown] = key.split('|');
        add(
          'error',
          `${name} (${location}) expands ${shown}; ${client.loader} would compile a non-public ` +
            'value into the client. Reference public variables only, or use a literal public value.',
        );
      }
      for (const [key, modes] of emptied) {
        const [name, location] = key.split('|');
        add(
          'warn',
          `${name} (${location}) resolves to an empty value for ${modes.join(' and ')} (it ` +
            'references an unset or empty variable); it is treated as not configured.',
        );
      }
    }

    // Readiness, on effective (parsed and expanded) values. Placeholders and empty values are not
    // configured; "configured" means a usable value is present, not that the provider accepts it.
    const startup = INVENTORY.filter((e) => e.app === app && e.status === 'required');
    const serverMerged = effective[0].merged;
    const missingStartup = [];
    const readinessAssessable = client ? failedModes.size === 0 : backendAssessable;
    for (const entry of readinessAssessable ? startup : []) {
      const value = serverMerged.get(entry.name)?.value;
      if (!usable(value)) {
        missingStartup.push(entry);
        add(
          'error',
          value && value.trim()
            ? `Required for startup: ${entry.name} holds a placeholder value.`
            : `Required for startup: ${entry.name} is not set.`,
        );
      }
    }
    if (!client && readinessAssessable) {
      for (const entry of INVENTORY.filter((e) => e.app === app && e.pattern)) {
        const found = serverMerged.get(entry.name);
        if (found?.value && !entry.pattern.test(found.value)) {
          add('error', `${entry.name} (${found.location}) is invalid: expected ${entry.expected}.`);
        }
      }
    }
    const features = new Map();
    for (const entry of INVENTORY.filter((e) => e.app === app && e.status === 'feature')) {
      if (!features.has(entry.feature)) features.set(entry.feature, []);
      features.get(entry.feature).push(entry);
    }
    const featureState = [...features].map(([feature, entries]) => {
      const perMode = effective.map(({ mode, merged }) => {
        const missing = entries.filter(
          (e) =>
            ![e.name, ...(e.aliases ?? []), ...(e.replacedBy ? [e.replacedBy] : [])].some((n) =>
              usable(merged.get(n)?.value),
            ),
        );
        return { mode, missing: missing.map((e) => e.name) };
      });
      const readyModes = perMode.filter((m) => m.missing.length === 0).map((m) => m.mode);
      const missing = [...new Set(perMode.flatMap((m) => m.missing))];
      return {
        feature,
        ready: readinessAssessable && readyModes.length === perMode.length,
        notAssessed: !readinessAssessable,
        readyModes: client ? readyModes : undefined,
        missing,
      };
    });
    const commandScoped = new Map();
    for (const entry of INVENTORY.filter((e) => e.app === app && e.status === 'command')) {
      if (!commandScoped.has(entry.feature)) commandScoped.set(entry.feature, []);
      commandScoped.get(entry.feature).push(entry.name);
    }

    report.apps[app] = {
      label: spec.label,
      file: spec.file,
      filePresent: Boolean(files[app].find((f) => f.rel === spec.file)?.parsed),
      startupReady:
        startup.length === 0
          ? null
          : readinessAssessable
            ? missingStartup.length === 0
            : 'not-assessed',
      features: featureState,
      commandScoped: [...commandScoped].map(([feature, names]) => ({ feature, names })),
      issues,
    };
  }

  // Cross-application duplicates (compared by digest only; values never leave memory).
  for (const [name, holders] of values) {
    if (holders.size < 2) continue;
    const owner = BY_NAME.get(name)?.app;
    const scope = [...holders.keys()].map((a) => APPS[a].file).join(', ');
    const same = new Set(holders.values()).size === 1;
    const target = report.apps[owner] ?? Object.values(report.apps)[0];
    if (!target) continue;
    target.issues.push({
      level: same ? 'warn' : 'error',
      message: same
        ? `${name} is duplicated with identical values in ${scope}; keep it only in ${APPS[owner]?.file ?? 'its owning file'}.`
        : `${name} has CONFLICTING values in ${scope}; resolve manually (values not shown).`,
    });
    if (same) report.warnings += 1;
    else report.errors += 1;
  }
  return report;
}

/** Per-assignment scope and placement checks (file entries and process-injected client values). */
function checkAssignment({ app, name, value, location, add, inProcess = false }) {
  const entry = BY_NAME.get(name);
  const where = `${name} (${location})`;
  if (entry && entry.app !== app) {
    const level =
      entry.scope === 'private' && (app === 'web' || app === 'mobile') ? 'error' : 'warn';
    add(level, `${where} belongs in ${APPS[entry.app].file}.`);
  } else if (!entry) {
    const exposed =
      (app === 'web' && name.startsWith('VITE_')) ||
      (app === 'mobile' && name.startsWith('EXPO_PUBLIC_'));
    if (exposed && PRIVATE_NAME_RE.test(name)) {
      add('error', `${where} looks like a credential in a public client variable.`);
    } else if ((app === 'web' || app === 'mobile') && PRIVATE_NAME_RE.test(name) && !inProcess) {
      add('error', `${where} looks private; client env files must hold public values only.`);
    } else if (!inProcess) {
      add('warn', `${where} is not in the environment inventory.`);
    }
  } else if (entry.status === 'command' && !inProcess) {
    let message;
    if (entry.guard) {
      message = `${where} is a per-command migration guard; Alembic would apply a stored guard to every migration. Remove it and export it for one command.`;
    } else if (entry.alembic && location === APPS.api.file) {
      message = `${where} is command-scoped (${entry.feature}), but Alembic loads this file, so the migration guard would use the stored value on every migration. Remove it and export it only for the approved command.`;
    } else {
      message = `${where} has no effect: ${entry.feature} reads it from the process environment only. Remove it and export it for that command.`;
    }
    add(entry.guard ? 'error' : 'warn', message);
  } else if (entry.status === 'process' && !inProcess) {
    add(
      'warn',
      `${where} is not applied by the API runtime, which reads it from the process environment only${
        entry.alembic && location === APPS.api.file
          ? ', but Alembic loads this file and would apply it to migrations'
          : ''
      }. Export it (or set it on the host) instead.`,
    );
  } else if (entry.status === 'test' && !inProcess) {
    add(
      'warn',
      entry.alembic && location === APPS.api.file
        ? `${where} is read by the tests from the shell only, but Alembic loads this file and would apply it to every migration as the approved disposable database. Remove it and export it for the test command.`
        : `${where} is read from the shell only; this file entry has no effect.`,
    );
  } else if (entry.status === 'deprecated' && value) {
    add('warn', `${where} is unsupported; leave it unset.`);
  } else if (entry.status === 'dev' && value) {
    add('info', `${where} is development-only; never set it for hosted builds.`);
  }
  if (
    value === '' &&
    !inProcess &&
    entry?.app === app &&
    app === 'api' &&
    entry.status !== 'required'
  ) {
    add('warn', `${where} is empty; an empty value overrides the default. Comment it out.`);
  }
  if (value && PLACEHOLDER_RE.test(value.trim())) {
    add('warn', `${where} holds a placeholder value; it is treated as not configured.`);
  }
}

function format(report) {
  const lines = [];
  for (const app of Object.values(report.apps)) {
    const startup =
      app.startupReady === null
        ? 'n/a'
        : app.startupReady === 'not-assessed'
          ? 'NOT ASSESSED (verification incomplete)'
          : app.startupReady
            ? 'ready'
            : 'NOT READY';
    lines.push(`\n${app.label}  [${app.file}: ${app.filePresent ? 'present' : 'missing'}]`);
    lines.push(`  Basic startup: ${startup}`);
    for (const f of app.features) {
      let state;
      if (f.notAssessed) state = 'NOT ASSESSED (verification incomplete)';
      else if (f.ready) state = 'configured';
      else if (f.readyModes?.length) {
        state = `configured for ${f.readyModes.join(', ')} only (missing elsewhere: ${f.missing.join(', ')})`;
      } else state = `not configured (${f.missing.join(', ')})`;
      lines.push(`  Feature ${f.feature}: ${state}`);
    }
    for (const c of app.commandScoped) {
      lines.push(
        `  Command ${c.feature}: process environment only, not assessed (${c.names.join(', ')})`,
      );
    }
    for (const issue of app.issues) lines.push(`  ${issue.level.toUpperCase()}: ${issue.message}`);
  }
  lines.push(
    `\n${report.errors} error(s), ${report.warnings} warning(s), ${report.incomplete} incomplete ` +
      'verification(s). "configured" means a usable value is present; connectivity, provider ' +
      'restrictions and hosted settings are not verified.',
  );
  if (report.incomplete > 0) {
    lines.push(
      'Security verification is INCOMPLETE: this result is not a pass. Restore the prerequisite ' +
        'named above and rerun.',
    );
  }
  lines.push('Values are never displayed; no network or file changes were made.');
  return lines.join('\n');
}

async function main(argv) {
  const args = { root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), apps: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root') args.root = path.resolve(argv[++i] ?? '');
    else if (argv[i] === '--app') args.apps.push(argv[++i]);
    else if (argv[i] === '--help') {
      console.log('Usage: npm run env:check [-- --app root|api|web|mobile] [--root <dir>]');
      return 0;
    } else {
      console.error(`Unknown argument: ${argv[i]}`);
      return 2;
    }
  }
  const unknown = args.apps.filter((a) => !(a in APPS));
  if (unknown.length) {
    console.error(`Unknown app: ${unknown.join(', ')}`);
    return 2;
  }
  const report = await checkEnvironment({
    root: args.root,
    apps: args.apps.length ? args.apps : Object.keys(APPS),
  });
  console.log(format(report));
  // 1: configuration errors; 3: verification incomplete (a prerequisite or loader is unavailable).
  if (report.errors > 0) return 1;
  return report.incomplete > 0 ? 3 : 0;
}

// Real paths: a script started through a symlinked path must still run (never a silent exit 0).
const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};
if (process.argv[1] && isMain()) {
  process.exitCode = await main(process.argv.slice(2));
}
