// Tests for scripts/env-check.mjs on isolated temporary Git repositories with synthetic values.
// No real credential is used. Each run gets a clean process environment plus explicit synthetic
// variables. Run: npm run test:env
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PLACEHOLDER_RE } from './env-check.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(REPO, 'scripts', 'env-check.mjs');
// Synthetic, distinctive values: none of them, nor any 8-character piece or digest prefix of
// them, may ever appear in the output.
const SERVER_KEY = 'Sx7Qp2Lm9Vt4Rk8Wn3Hd6Jc1Fb5Gy0Za';
const BROWSER_KEY = 'Bk4Tn8Qs1Wm6Pz3Lx9Rv2Hc7Jd5Gf0Ya';
const DB_URL = 'postgresql+asyncpg://Uq3Me8Ko1Ri6:Pw7Nd2Xt5Lc9@db.invalid/Zk4Fh0';
// Text after a `$` in a public value: it may be part of a credential and must never be shown.
const DOLLAR_FRAGMENT = 'Qz8Hy3Kv6Mn1PcWt';
const SYNTHETIC = [SERVER_KEY, BROWSER_KEY, DB_URL, DOLLAR_FRAGMENT];
const fixtures = [];
after(() => fixtures.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function fixture(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'env-check-'));
  fixtures.push(dir);
  spawnSync('git', ['init', '-q', dir]);
  cpSync(path.join(REPO, '.gitignore'), path.join(dir, '.gitignore'));
  for (const rel of [
    '.env.example',
    'apps/api/.env.example',
    'apps/web/.env.example',
    'apps/mobile/.env.example',
  ]) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    cpSync(path.join(REPO, rel), path.join(dir, rel));
  }
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

function assertNothingLeaked(text) {
  for (const value of SYNTHETIC) {
    const hex = createHash('sha256').update(value).digest('hex');
    assert.ok(!text.includes(hex.slice(0, 12)), 'a value fingerprint was printed');
    for (let i = 0; i + 8 <= value.length; i += 1) {
      assert.ok(!text.includes(value.slice(i, i + 8)), 'a value or part of one was printed');
    }
  }
}

function run(dir, args = [], env = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, '--root', dir, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
  });
  assertNothingLeaked(r.stdout + r.stderr);
  return r;
}

const API_OK = `APP_ENV=development\nDATABASE_URL=${DB_URL}\nFRONTEND_ORIGIN=http://localhost:5173\n`;
const API_WITH_KEY = `${API_OK}GEOAPIFY_API_KEY=${SERVER_KEY}\n`;

test('a configured workspace passes; "configured" is presence only', () => {
  const dir = fixture({
    '.env': 'POSTGRES_PASSWORD=Cp5Vb9Nm2Xz7\n',
    'apps/api/.env': API_WITH_KEY,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
    'apps/mobile/.env.local': '# EXPO_PUBLIC_API_BASE_URL=\n',
  });
  const r = run(dir);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /Basic startup: ready/);
  assert.match(r.stdout, /Feature Geocoding: configured/);
  assert.match(r.stdout, /Feature Interactive map: configured/);
  assert.match(r.stdout, /Feature Email \(Brevo\): not configured \(BREVO_API_KEY/);
  assert.match(
    r.stdout,
    /connectivity, provider restrictions and hosted settings are not verified/,
  );
});

test('missing required startup values fail; missing optional providers do not', () => {
  const dir = fixture({ 'apps/api/.env': 'APP_ENV=development\n' });
  const api = run(dir, ['--app', 'api']);
  assert.equal(api.status, 1);
  assert.match(api.stdout, /Required for startup: DATABASE_URL is not set/);
  const web = run(dir, ['--app', 'web']);
  assert.equal(web.status, 0, web.stdout);
  assert.match(web.stdout, /Feature Interactive map: not configured \(VITE_GEOAPIFY_MAP_KEY\)/);
});

test('placeholders never count as configured; a placeholder required value fails startup', () => {
  const dir = fixture({
    'apps/api/.env': `APP_ENV=development\nDATABASE_URL=<your-database-url>\nFRONTEND_ORIGIN=http://localhost:5173\nGEOAPIFY_API_KEY=your-key-here\n`,
    'apps/web/.env.local': 'VITE_GEOAPIFY_MAP_KEY=changeme\n',
  });
  const web = run(dir, ['--app', 'web']);
  assert.equal(web.status, 0, web.stdout); // an optional feature never blocks development
  assert.match(web.stdout, /Feature Interactive map: not configured \(VITE_GEOAPIFY_MAP_KEY\)/);
  assert.match(web.stdout, /VITE_GEOAPIFY_MAP_KEY \(apps\/web\/\.env\.local\) holds a placeholder/);
  const api = run(dir, ['--app', 'api']);
  assert.equal(api.status, 1);
  assert.match(api.stdout, /Required for startup: DATABASE_URL holds a placeholder value/);
  assert.match(api.stdout, /Feature Geocoding: not configured \(GEOAPIFY_API_KEY\)/);
  // An ordinary non-placeholder value counts as present.
  const ok = fixture({ 'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n` });
  assert.match(run(ok, ['--app', 'web']).stdout, /Feature Interactive map: configured/);
});

test('canonical browser/server key separation passes; distinct public credentials pass', () => {
  const dir = fixture({
    'apps/api/.env': API_WITH_KEY,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
    'apps/mobile/.env.local': 'EXPO_PUBLIC_API_BASE_URL=https://api.invalid/api/v1\n',
  });
  const r = run(dir);
  assert.equal(r.status, 0, r.stdout);
  assert.doesNotMatch(r.stdout, /reuses the private credential/);
});

test('a private key copied into the canonical public variable is an error', () => {
  const dir = fixture({
    'apps/api/.env': API_WITH_KEY,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${SERVER_KEY}\n`,
  });
  const r = run(dir, ['--app', 'web']);
  assert.equal(r.status, 1);
  assert.match(
    r.stdout,
    /VITE_GEOAPIFY_MAP_KEY \(apps\/web\/\.env\.local; effective for development and production\) reuses the private credential GEOAPIFY_API_KEY/,
  );
});

test('the native map key is a public feature and must not reuse the server key (T-26M)', () => {
  const missing = run(fixture({ 'apps/mobile/.env.local': '' }), ['--app', 'mobile']);
  assert.match(
    missing.stdout,
    /Feature Native map: not configured \(EXPO_PUBLIC_GEOAPIFY_MAP_KEY\)/,
  );
  const distinct = fixture({
    'apps/api/.env': API_WITH_KEY,
    'apps/mobile/.env.local': `EXPO_PUBLIC_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
  });
  const ok = run(distinct, ['--app', 'mobile']);
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /Feature Native map: configured/);
  const reused = fixture({
    'apps/api/.env': API_WITH_KEY,
    'apps/mobile/.env.local': `EXPO_PUBLIC_GEOAPIFY_MAP_KEY=${SERVER_KEY}\n`,
  });
  const bad = run(reused, ['--app', 'mobile']);
  assert.equal(bad.status, 1);
  assert.match(
    bad.stdout,
    /EXPO_PUBLIC_GEOAPIFY_MAP_KEY \(apps\/mobile\/\.env\.local[^)]*\) reuses the private credential GEOAPIFY_API_KEY/,
  );
  assert.doesNotMatch(bad.stdout + bad.stderr, new RegExp(SERVER_KEY));
});

test('a private key supplied through a production override file is an error', () => {
  const dir = fixture({
    'apps/api/.env': API_WITH_KEY,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
    'apps/web/.env.production.local': `VITE_GEOAPIFY_MAP_KEY=${SERVER_KEY}\n`,
  });
  const r = run(dir, ['--app', 'web']);
  assert.equal(r.status, 1);
  assert.match(
    r.stdout,
    /VITE_GEOAPIFY_MAP_KEY \(apps\/web\/\.env\.production\.local; effective for production\) reuses the private credential GEOAPIFY_API_KEY/,
  );
  assert.match(r.stdout, /apps\/web\/\.env\.production\.local overrides apps\/web\/\.env\.local/);
});

test('a private key embedded in a public value or expanded from a private variable is an error', () => {
  const dir = fixture({
    'apps/api/.env': API_WITH_KEY,
    'apps/web/.env.local': `VITE_MAP_FIXTURE_STYLE_URL=/style.json?apiKey=${SERVER_KEY}\nVITE_SUPPORTED_AREA_RADIUS_KM=\${GEOAPIFY_API_KEY}\n`,
  });
  const r = run(dir, ['--app', 'web']);
  assert.equal(r.status, 1);
  assert.match(
    r.stdout,
    /VITE_MAP_FIXTURE_STYLE_URL .* reuses the private credential GEOAPIFY_API_KEY/,
  );
  assert.match(
    r.stdout,
    /VITE_SUPPORTED_AREA_RADIUS_KM \(apps\/web\/\.env\.local\) expands GEOAPIFY_API_KEY/,
  );
});

test('process-injected public values are part of the effective configuration', () => {
  const dir = fixture({
    'apps/api/.env': API_WITH_KEY,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
  });
  const leaked = run(dir, ['--app', 'web'], { VITE_GEOAPIFY_MAP_KEY: SERVER_KEY });
  assert.equal(leaked.status, 1);
  assert.match(
    leaked.stdout,
    /VITE_GEOAPIFY_MAP_KEY \(process environment; effective for development and production\) reuses the private credential GEOAPIFY_API_KEY/,
  );
  // A private credential supplied only through the process (as on a host) is detected too.
  const hosted = fixture({ 'apps/mobile/.env.local': '' });
  const r2 = run(hosted, ['--app', 'mobile'], {
    GEOAPIFY_API_KEY: SERVER_KEY,
    EXPO_PUBLIC_SENTRY_DSN: SERVER_KEY,
  });
  assert.equal(r2.status, 1);
  assert.match(
    r2.stdout,
    /EXPO_PUBLIC_SENTRY_DSN \(process environment; .*\) reuses the private credential GEOAPIFY_API_KEY/,
  );
  const named = run(dir, ['--app', 'web'], { VITE_STRIPE_SECRET: 'x' });
  assert.match(named.stdout, /VITE_STRIPE_SECRET \(process environment\) looks like a credential/);
});

test('safe override precedence: per-mode readiness and a safe process override', () => {
  const dir = fixture({
    'apps/api/.env': API_WITH_KEY,
    'apps/web/.env.development.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
  });
  const r = run(dir, ['--app', 'web']);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /Interactive map: configured for development only/);
  // A placeholder in a higher-precedence file disables the feature for that mode.
  const shadowed = fixture({
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
    'apps/web/.env.production': 'VITE_GEOAPIFY_MAP_KEY=changeme\n',
  });
  assert.match(run(shadowed, ['--app', 'web']).stdout, /configured for development only/);
  // A distinct public value injected by the platform is accepted for every mode.
  const injected = run(fixture({}), ['--app', 'web'], { VITE_GEOAPIFY_MAP_KEY: BROWSER_KEY });
  assert.equal(injected.status, 0, injected.stdout);
  assert.match(injected.stdout, /Feature Interactive map: configured/);
});

test('unsupported client env files are rejected, not ignored', () => {
  const dir = fixture({ 'apps/web/.env.staging': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n` });
  const r = run(dir, ['--app', 'web']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /apps\/web\/\.env\.staging is not a supported env file/);
});

test('private or credential-like variables in client env files are errors', () => {
  const dir = fixture({
    'apps/api/.env': API_OK,
    'apps/web/.env.local': `GEOAPIFY_API_KEY=${SERVER_KEY}\nVITE_STRIPE_SECRET=${BROWSER_KEY}\n`,
    'apps/mobile/.env.local': `EXPO_PUBLIC_DATABASE_URL=${DB_URL}\n`,
  });
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(
    r.stdout,
    /GEOAPIFY_API_KEY \(apps\/web\/\.env\.local\) belongs in apps\/api\/\.env/,
  );
  assert.match(r.stdout, /VITE_STRIPE_SECRET \(apps\/web\/\.env\.local\) looks like a credential/);
  assert.match(r.stdout, /EXPO_PUBLIC_DATABASE_URL \(apps\/mobile\/\.env\.local\) looks like/);
});

test('process-only and command variables are never reported ready from files', () => {
  const dir = fixture({
    'apps/api/.env': `${API_OK}INITIAL_ADMIN_EMAIL=admin@example.invalid\nADMIN_BOOTSTRAP_DATABASE_URL=${DB_URL}x\nPGSSLROOTCERT=/etc/ssl/ca.pem\nNEON_ADMIN_PASSWORD=Kd8Wq3Mz6Tp1\nALEMBIC_OFFLINE=1\n`,
  });
  const r = run(dir, ['--app', 'api']);
  assert.equal(r.status, 1); // the stored migration guard
  assert.match(r.stdout, /Command Admin bootstrap: process environment only, not assessed/);
  assert.doesNotMatch(r.stdout, /Admin bootstrap[^\n]*: configured/);
  assert.match(
    r.stdout,
    /INITIAL_ADMIN_EMAIL \(apps\/api\/\.env\) has no effect: Admin bootstrap reads it from the process environment only/,
  );
  assert.match(r.stdout, /ADMIN_BOOTSTRAP_DATABASE_URL \(apps\/api\/\.env\) has no effect/);
  assert.match(r.stdout, /NEON_ADMIN_PASSWORD \(apps\/api\/\.env\) has no effect/);
  assert.match(r.stdout, /PGSSLROOTCERT \(apps\/api\/\.env\) is not applied by the API runtime/);
  assert.match(r.stdout, /ALEMBIC_OFFLINE \(apps\/api\/\.env\) is a per-command migration guard/);
});

test('duplicates are compared without values: identical warns, conflicting fails', () => {
  const same = fixture({
    '.env': `GEOAPIFY_API_KEY=${SERVER_KEY}\n`,
    'apps/api/.env': API_WITH_KEY,
  });
  assert.match(
    run(same, ['--app', 'api']).stdout,
    /GEOAPIFY_API_KEY is duplicated with identical values/,
  );
  const diff = fixture({
    '.env': `GEOAPIFY_API_KEY=${BROWSER_KEY}\n`,
    'apps/api/.env': API_WITH_KEY,
  });
  const r2 = run(diff, ['--app', 'api']);
  assert.equal(r2.status, 1);
  assert.match(r2.stdout, /GEOAPIFY_API_KEY has CONFLICTING values/);
});

test('Git protection, template hygiene, guards and empty values are enforced', () => {
  const dir = fixture({
    'apps/api/.env': `${API_OK}MIGRATION_CONFIRMATION=yes\nSENTRY_DSN=\n`,
    'apps/web/.env.example': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
  });
  spawnSync('git', ['-C', dir, 'add', '-f', 'apps/api/.env']);
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /apps\/api\/\.env is tracked by Git/);
  assert.match(
    r.stdout,
    /MIGRATION_CONFIRMATION \(apps\/api\/\.env\) is a per-command migration guard/,
  );
  assert.match(
    r.stdout,
    /SENTRY_DSN \(apps\/api\/\.env\) is empty; an empty value overrides the default/,
  );
  assert.match(r.stdout, /apps\/web\/\.env\.example lacks VITE_SUPPORTED_AREA_RADIUS_KM/);
});

test('rejects unknown arguments with exit code 2', () => {
  assert.equal(run(REPO, ['--bogus']).status, 2);
  assert.equal(run(REPO, ['--app', 'nope']).status, 2);
});

// ---------------------------------------------------------------------------------------------
// Differential tests: the checker's verdicts must agree with the applications' actual installed
// loaders. Ground truth is computed here, independently of the checker, through the loaders' own
// load paths: Vite `loadEnv`, Expo `loadProjectEnv` (which applies its real precedence to a copy
// of the system environment) and python-dotenv `dotenv_values` with process precedence, as
// pydantic-settings applies it. Assertions compare names and booleans only, never values.
// ---------------------------------------------------------------------------------------------
const vite = await import(
  pathToFileURL(createRequire(path.join(REPO, 'apps/web/package.json')).resolve('vite')).href
);
const expoEnv = createRequire(path.join(REPO, 'apps/mobile/package.json'))('@expo/env');
const API_PYTHON = path.join(REPO, 'apps/api/.venv/bin/python');
const MODES = ['development', 'production'];
const usableValue = (v) =>
  typeof v === 'string' && v.trim() !== '' && !PLACEHOLDER_RE.test(v.trim());

function underProcessEnv(env, fn) {
  const saved = process.env;
  process.env = { ...env };
  try {
    return fn();
  } finally {
    process.env = saved;
  }
}

function loaderTruth(dir, env) {
  const clients = {};
  for (const mode of MODES) {
    clients[`web:${mode}`] = underProcessEnv(env, () =>
      vite.loadEnv(mode, path.join(dir, 'apps/web'), 'VITE_'),
    );
    const system = { ...env };
    underProcessEnv(env, () =>
      expoEnv.loadProjectEnv(path.join(dir, 'apps/mobile'), {
        mode,
        silent: true,
        force: true,
        systemEnv: system,
      }),
    );
    clients[`mobile:${mode}`] = Object.fromEntries(
      Object.entries(system).filter(([k]) => k.startsWith('EXPO_PUBLIC_')),
    );
  }
  const py = spawnSync(
    API_PYTHON,
    [
      '-I',
      '-c',
      'import json, sys\nfrom dotenv import dotenv_values\nprint(json.dumps(dotenv_values(sys.argv[1])))',
      path.join(dir, 'apps/api/.env'),
    ],
    { encoding: 'utf8', env },
  );
  assert.equal(py.status, 0, 'python-dotenv ground truth unavailable');
  const api = { ...JSON.parse(py.stdout), ...env }; // pydantic-settings: process beats dotenv
  return { clients, api };
}

/** Asserts the checker's reuse errors and readiness agree with the loaders' effective values. */
function assertAgreesWithLoaders(dir, env, output) {
  const truth = loaderTruth(dir, env);
  const secret = usableValue(truth.api.GEOAPIFY_API_KEY) ? truth.api.GEOAPIFY_API_KEY.trim() : null;
  const leaking = new Set();
  for (const values of Object.values(truth.clients)) {
    for (const [name, value] of Object.entries(values)) {
      const v = String(value).trim();
      if (secret && v && (v === secret || v.includes(secret))) leaking.add(name);
    }
  }
  const reported = new Set(
    [...output.matchAll(/^\s*ERROR: (\w+) \([^)]*\) reuses the private credential/gm)].map(
      (m) => m[1],
    ),
  );
  assert.deepEqual([...reported].sort(), [...leaking].sort(), 'reuse verdicts differ from loaders');
  // Readiness of the Web map and API geocoding on the loaders' effective values.
  const mapModes = MODES.filter((m) =>
    usableValue(truth.clients[`web:${m}`].VITE_GEOAPIFY_MAP_KEY),
  );
  const map =
    mapModes.length === 2
      ? /Feature Interactive map: configured\n/
      : mapModes.length === 1
        ? new RegExp(`Feature Interactive map: configured for ${mapModes[0]} only`)
        : /Feature Interactive map: not configured/;
  assert.match(output, map, 'map readiness differs from Vite');
  assert.match(
    output,
    usableValue(truth.api.GEOAPIFY_API_KEY)
      ? /Feature Geocoding: configured\n/
      : /Feature Geocoding: not configured/,
    'geocoding readiness differs from python-dotenv',
  );
  return { truth, leaking };
}

const API_BASE = `APP_ENV=development\nDATABASE_URL=${DB_URL}\nFRONTEND_ORIGIN=http://localhost:5173\n`;

const DIFFERENTIAL_CASES = [
  {
    name: 'quoted private credential with a trailing inline comment, reused unquoted',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY="${SERVER_KEY}" # server key\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${SERVER_KEY}\n`,
    },
    leaks: ['VITE_GEOAPIFY_MAP_KEY'],
  },
  {
    name: 'quoted public copy with a trailing inline comment',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=${SERVER_KEY}\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY='${SERVER_KEY}' # copied\n`,
    },
    leaks: ['VITE_GEOAPIFY_MAP_KEY'],
  },
  {
    name: 'direct private credential reuse (Mobile)',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=${SERVER_KEY}\n`,
      'apps/mobile/.env.local': `EXPO_PUBLIC_SENTRY_DSN="${SERVER_KEY}" # dsn\n`,
    },
    leaks: ['EXPO_PUBLIC_SENTRY_DSN'],
  },
  {
    name: 'production override reuse',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY="${SERVER_KEY}" # server\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
      'apps/web/.env.production': `VITE_GEOAPIFY_MAP_KEY="${SERVER_KEY}" # prod\n`,
    },
    leaks: ['VITE_GEOAPIFY_MAP_KEY'],
  },
  {
    name: 'process override reuse over a safe file value',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY="${SERVER_KEY}" # server\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
    },
    env: { VITE_GEOAPIFY_MAP_KEY: SERVER_KEY },
    leaks: ['VITE_GEOAPIFY_MAP_KEY'],
  },
  {
    name: 'public reference resolving to a private credential (process and file)',
    files: {
      'apps/api/.env': API_BASE,
      'apps/web/.env.local': 'VITE_GEOAPIFY_MAP_KEY=${GEOAPIFY_API_KEY}\n',
      'apps/mobile/.env.local': 'EXPO_PUBLIC_SENTRY_DSN=pre-$GEOAPIFY_API_KEY\n',
    },
    env: { GEOAPIFY_API_KEY: SERVER_KEY },
    leaks: ['VITE_GEOAPIFY_MAP_KEY', 'EXPO_PUBLIC_SENTRY_DSN'],
    expect: [/VITE_GEOAPIFY_MAP_KEY \(apps\/web\/\.env\.local\) expands GEOAPIFY_API_KEY/],
  },
  {
    name: 'public reference to a public variable holding a private credential',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=${SERVER_KEY}\n`,
      'apps/web/.env.local': `VITE_SITE_URL="${SERVER_KEY}" # oops\nVITE_MAP_FIXTURE_STYLE_URL=\${VITE_SITE_URL}/style.json\n`,
    },
    leaks: ['VITE_SITE_URL', 'VITE_MAP_FIXTURE_STYLE_URL'],
  },
  {
    name: 'public reference resolving to an empty value',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=${SERVER_KEY}\n`,
      'apps/web/.env.local': 'VITE_GEOAPIFY_MAP_KEY=${VITE_UNSET_SYNTHETIC}\n',
    },
    leaks: [],
    expect: [/VITE_GEOAPIFY_MAP_KEY \(apps\/web\/\.env\.local\) resolves to an empty value/],
    status: 0,
  },
  {
    name: 'quoted placeholders with trailing comments are not configured',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY="changeme" # replace locally\n`,
      'apps/web/.env.local': 'VITE_GEOAPIFY_MAP_KEY="changeme" # replace locally\n',
    },
    leaks: [],
    status: 0,
  },
  {
    name: 'escaped dollar is literal; unescaped dollar text is never shown',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=${SERVER_KEY}\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\\$x\nVITE_DIAGNOSTIC_PREVIEW=ab$${DOLLAR_FRAGMENT}\n`,
    },
    leaks: [],
    expect: [
      /VITE_DIAGNOSTIC_PREVIEW \(apps\/web\/\.env\.local\) expands a non-public variable \(name not shown\)/,
    ],
    absent: [/VITE_GEOAPIFY_MAP_KEY \([^)]*\) expands/],
  },
  {
    name: 'valid independent public credentials, quoted with comments',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY="${SERVER_KEY}" # server\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY="${BROWSER_KEY}" # browser\n`,
      'apps/mobile/.env.local': 'EXPO_PUBLIC_API_BASE_URL="https://api.invalid/api/v1" # api\n',
    },
    leaks: [],
    status: 0,
  },
  {
    name: 'legitimate public variable expansion',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=${SERVER_KEY}\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\nVITE_SITE_URL=https://dormio.invalid\nVITE_MAP_FIXTURE_STYLE_URL=\${VITE_SITE_URL}/style.json\n`,
      'apps/mobile/.env.local':
        'EXPO_PUBLIC_APP_VARIANT=dev\nEXPO_PUBLIC_API_BASE_URL=https://api-${EXPO_PUBLIC_APP_VARIANT}.invalid/api/v1\n',
    },
    leaks: [],
    status: 0,
    absent: [/expands/],
  },
  {
    name: 'backend parser semantics: an unquoted hash is part of the private value',
    files: {
      'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=${SERVER_KEY}#tail\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY="${SERVER_KEY}#tail"\n`,
    },
    leaks: ['VITE_GEOAPIFY_MAP_KEY'],
  },
];

for (const c of DIFFERENTIAL_CASES) {
  test(`loader differential: ${c.name}`, () => {
    const dir = fixture(c.files);
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, ...(c.env ?? {}) };
    const r = run(dir, [], c.env ?? {});
    const { leaking } = assertAgreesWithLoaders(dir, env, r.stdout);
    // The expected leak set is stated explicitly too, so the loaders' behaviour is pinned.
    assert.deepEqual([...leaking].sort(), [...c.leaks].sort(), 'loader behaviour changed');
    if (c.leaks.length) assert.equal(r.status, 1);
    if (c.status !== undefined) assert.equal(r.status, c.status, 'unexpected exit status');
    for (const re of c.expect ?? []) assert.match(r.stdout, re);
    for (const re of c.absent ?? []) assert.doesNotMatch(r.stdout, re);
    assert.doesNotMatch(r.stdout, /backend parser .* is unavailable/);
  });
}

test('placeholder readiness uses effective values: quoted placeholders and unset references', () => {
  const dir = fixture({
    'apps/api/.env': `APP_ENV=development\nDATABASE_URL="changeme" # replace locally\nFRONTEND_ORIGIN=http://localhost:5173\n`,
    'apps/web/.env.local': 'VITE_GEOAPIFY_MAP_KEY=${VITE_NOT_SET_ANYWHERE}\n',
    'apps/mobile/.env.local':
      'EXPO_PUBLIC_API_BASE_URL="changeme" # replace locally\nEXPO_PUBLIC_SENTRY_DSN=$UNSET_SYNTHETIC_DSN\n',
  });
  const api = run(dir, ['--app', 'api']);
  assert.equal(api.status, 1);
  assert.match(api.stdout, /Required for startup: DATABASE_URL holds a placeholder value/);
  const web = run(dir, ['--app', 'web']);
  assert.equal(web.status, 0, web.stdout); // an unconfigured optional provider is nonfatal
  assert.match(web.stdout, /Feature Interactive map: not configured \(VITE_GEOAPIFY_MAP_KEY\)/);
  const mobile = run(dir, ['--app', 'mobile']);
  assert.match(mobile.stdout, /Feature API connectivity: not configured/);
  assert.match(mobile.stdout, /Feature Monitoring: not configured/);
  assert.match(mobile.stdout, /EXPO_PUBLIC_SENTRY_DSN \([^)]*\) expands a non-public variable/);
});

test('loader debug switches never make a loader print values', () => {
  const dir = fixture({
    'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=${SERVER_KEY}\n`,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
    'apps/mobile/.env.local': `EXPO_PUBLIC_SENTRY_DSN=${BROWSER_KEY}\n`,
  });
  // run() asserts that no synthetic value or fragment appears in stdout or stderr.
  const r = run(dir, [], { DEBUG: '*', EXPO_DEBUG: '1' });
  assert.equal(r.status, 0, r.stdout);
});

test('stored command inputs read on the migration path are not reported as having no effect', () => {
  const dir = fixture({
    'apps/api/.env': `${API_OK}NEON_API_KEY=Nk3Rt8Yp1Lw6Zq2V\nTEST_DATABASE_NAME=dormiostay_t03_test_x\nPGSSLROOTCERT=/etc/ssl/ca.pem\n`,
  });
  const r = run(dir, ['--app', 'api']);
  assert.match(
    r.stdout,
    /NEON_API_KEY \(apps\/api\/\.env\) is command-scoped .* Alembic loads this file/,
  );
  assert.doesNotMatch(r.stdout, /NEON_API_KEY [^\n]*has no effect/);
  assert.match(r.stdout, /TEST_DATABASE_NAME \(apps\/api\/\.env\) [^\n]*Alembic loads this file/);
  assert.match(r.stdout, /PGSSLROOTCERT \(apps\/api\/\.env\) [^\n]*Alembic loads this file/);
  // Inputs of commands that never load the file keep the accurate no-effect warning.
  const admin = fixture({ 'apps/api/.env': `${API_OK}INITIAL_ADMIN_EMAIL=a@example.invalid\n` });
  assert.match(run(admin, ['--app', 'api']).stdout, /INITIAL_ADMIN_EMAIL [^\n]*has no effect/);
});

// ---------------------------------------------------------------------------------------------
// C1: fail closed when credential separation cannot be verified. C2: no subprocess disclosure.
// Each test runs the checker under test from a temporary "checker repository": a copy of
// scripts/env-check.mjs with the real node_modules linked in and a chosen apps/api/.venv (absent,
// a failing interpreter, an invalid-output interpreter, or the real one). No test hook exists in
// the checker; these are its real prerequisite paths.
// ---------------------------------------------------------------------------------------------
const REAL_VENV = path.join(REPO, 'apps/api/.venv');

function checkerRepo({ venv = 'real', clientLoaders = true, parent = null } = {}) {
  const dir = parent
    ? path.join(parent, 'checker')
    : mkdtempSync(path.join(tmpdir(), 'env-checker-'));
  if (!parent) fixtures.push(dir);
  mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  cpSync(SCRIPT, path.join(dir, 'scripts', 'env-check.mjs'));
  for (const app of ['web', 'mobile']) {
    mkdirSync(path.join(dir, 'apps', app), { recursive: true });
    cpSync(
      path.join(REPO, 'apps', app, 'package.json'),
      path.join(dir, 'apps', app, 'package.json'),
    );
  }
  if (clientLoaders) {
    symlinkSync(path.join(REPO, 'node_modules'), path.join(dir, 'node_modules'));
    for (const app of ['web', 'mobile']) {
      symlinkSync(
        path.join(REPO, 'apps', app, 'node_modules'),
        path.join(dir, 'apps', app, 'node_modules'),
      );
    }
  }
  setVenv(dir, venv);
  return dir;
}

/**
 * venv: 'real' | 'missing' | 'fail' | 'garbage' | 'incomplete' | 'nonstring' | 'drop-private' |
 * 'drop-ordinary' | 'extra-key' | 'null-value' | 'drop-binding' | 'relabel-binding'.
 */
function setVenv(checker, venv) {
  const target = path.join(checker, 'apps/api/.venv');
  rmSync(target, { recursive: true, force: true });
  mkdirSync(path.join(checker, 'apps/api'), { recursive: true });
  if (venv === 'missing') return;
  if (venv === 'real') {
    symlinkSync(REAL_VENV, target);
    return;
  }
  // Tampering interpreters run the real one and alter only its output (stage `meta` or `values`,
  // argument 6). Hostile fake interpreters echo a synthetic credential to both streams.
  const realPython = path.join(REAL_VENV, 'bin', 'python');
  const tamper = (stage, code) =>
    `if [ "$6" = "${stage}" ]; then "${realPython}" "$@" | "${realPython}" -I -c '${code}'; ` +
    `else exec "${realPython}" "$@"; fi`;
  const editValues = (expr) =>
    tamper(
      'values',
      `import json, sys\nd = json.load(sys.stdin)\nfor m in d.values():\n    ${expr}\nprint(json.dumps(d))`,
    );
  const editMeta = (expr) =>
    tamper(
      'meta',
      `import json, sys\nd = json.load(sys.stdin)\nfor items in d.values():\n    ${expr}\nprint(json.dumps(d))`,
    );
  const body = {
    'drop-private': editValues('m.pop("GEOAPIFY_API_KEY", None)'),
    'drop-ordinary': editValues('m.pop("APP_ENV", None)'),
    'extra-key': editValues('m["UNEXPECTED_SYNTHETIC"] = "x"'),
    'null-value': editValues('m.update({k: None for k in m if k == "GEOAPIFY_API_KEY"})'),
    'drop-binding': editMeta('items[:] = [b for b in items if b["key"] != "GEOAPIFY_API_KEY"]'),
    'relabel-binding': editMeta(
      '[b.update(key=None, valued=False, needs=[]) for b in items if b["key"] == "GEOAPIFY_API_KEY"]',
    ),
    fail: `echo "Traceback ${SERVER_KEY}" >&2; echo "${SERVER_KEY}"; exit 1`,
    garbage: `cat >/dev/null; echo "not json ${SERVER_KEY}"; echo "${SERVER_KEY}" >&2`,
    incomplete: `cat >/dev/null; echo '{}'`,
    nonstring: `cat >/dev/null; for f; do last="$f"; done; printf '{"%s": {"GEOAPIFY_API_KEY": 1}}' "$last"`,
  }[venv];
  mkdirSync(path.join(target, 'bin'), { recursive: true });
  writeFileSync(path.join(target, 'bin', 'python'), `#!/bin/sh\n${body}\n`);
  chmodSync(path.join(target, 'bin', 'python'), 0o755);
}

function runChecker(checker, dir, args = [], env = {}, { pathVar = process.env.PATH } = {}) {
  const r = spawnSync(
    // Started through the temporary directory's (possibly symlinked) path on purpose.
    process.execPath,
    [path.join(checker, 'scripts', 'env-check.mjs'), '--root', dir, ...args],
    { encoding: 'utf8', env: { PATH: pathVar, HOME: process.env.HOME, ...env } },
  );
  assertNothingLeaked(r.stdout + r.stderr);
  // Every run must produce a report or a usage error, never a silent exit.
  assert.match(r.stdout + r.stderr, /error\(s\)|Unknown|Usage/, 'the checker did not run');
  return r;
}

const FILTERS = [[], ['--app', 'web'], ['--app', 'mobile'], ['--app', 'api']];
const REUSED = {
  'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY="${SERVER_KEY}" # server\n`,
  'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${SERVER_KEY}\n`,
  'apps/mobile/.env.local': `EXPO_PUBLIC_SENTRY_DSN=${SERVER_KEY}\n`,
};
const DISTINCT = {
  'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY="${SERVER_KEY}" # server\n`,
  'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
  'apps/mobile/.env.local': 'EXPO_PUBLIC_API_BASE_URL=https://api.invalid/api/v1\n',
};

test('C1: with the backend parser available, distinct credentials pass for every filter', () => {
  const checker = checkerRepo();
  const dir = fixture(DISTINCT);
  for (const args of FILTERS) {
    const r = runChecker(checker, dir, args);
    assert.equal(r.status, 0, `${args.join(' ')}\n${r.stdout}`);
    assert.doesNotMatch(r.stdout, /INCOMPLETE/);
  }
});

test('C1: with the backend parser available, reuse fails for Web, Mobile and all apps', () => {
  const checker = checkerRepo();
  const dir = fixture(REUSED);
  for (const [args, name] of [
    [[], /VITE_GEOAPIFY_MAP_KEY .*reuses/],
    [['--app', 'web'], /VITE_GEOAPIFY_MAP_KEY .*reuses the private credential GEOAPIFY_API_KEY/],
    [['--app', 'mobile'], /EXPO_PUBLIC_SENTRY_DSN .*reuses the private credential/],
  ]) {
    const r = runChecker(checker, dir, args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stdout, name);
  }
});

for (const venv of ['missing', 'fail', 'garbage', 'incomplete', 'nonstring']) {
  test(`C1: backend parser ${venv}: every filter fails closed, then recovers`, () => {
    const checker = checkerRepo({ venv });
    const dir = fixture(REUSED);
    const reason = {
      missing:
        /apps\/api\/\.venv\) is missing; install it as in README "Install from a fresh clone"/,
      fail: /could not run python-dotenv \(output not shown\)/,
      garbage: /returned an invalid or incomplete result/,
      incomplete: /returned an invalid or incomplete result/,
      nonstring: /returned an invalid or incomplete result/,
    }[venv];
    for (const args of FILTERS) {
      const r = runChecker(checker, dir, args);
      assert.notEqual(r.status, 0, `${venv} ${args.join(' ')} must not pass`);
      assert.match(r.stdout, /Security verification incomplete/);
      assert.match(r.stdout, reason);
      assert.match(r.stdout, /Security verification is INCOMPLETE: this result is not a pass/);
    }
    // With only incomplete verification and no configuration error the status is 3.
    const clean = fixture(DISTINCT);
    for (const args of FILTERS) {
      const r = runChecker(checker, clean, args);
      assert.equal(r.status, 3, `${venv} ${args.join(' ')}`);
      assert.doesNotMatch(r.stdout, /Feature Geocoding: (?:not )?configured/); // not assessed
    }
    const api = runChecker(checker, clean, ['--app', 'api']);
    assert.match(api.stdout, /Basic startup: NOT ASSESSED \(verification incomplete\)/);
    // Recovery: the real interpreter restores the exact verdicts.
    setVenv(checker, 'real');
    assert.equal(runChecker(checker, clean).status, 0);
    for (const args of [['--app', 'web'], ['--app', 'mobile'], []]) {
      assert.equal(runChecker(checker, dir, args).status, 1, `recovered ${args.join(' ')}`);
    }
  });
}

test('C1: without backend files the separation is verifiable and optional providers stay nonfatal', () => {
  const checker = checkerRepo({ venv: 'missing' });
  const dir = fixture({ 'apps/web/.env.local': '# VITE_GEOAPIFY_MAP_KEY=\n' });
  const r = runChecker(checker, dir, ['--app', 'web']);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /Feature Interactive map: not configured \(VITE_GEOAPIFY_MAP_KEY\)/);
  // A host-injected private credential is still compared without the backend parser.
  const hosted = runChecker(checker, dir, ['--app', 'web'], {
    GEOAPIFY_API_KEY: SERVER_KEY,
    VITE_GEOAPIFY_MAP_KEY: SERVER_KEY,
  });
  assert.equal(hosted.status, 1);
});

test('C1: a missing client loader is an incomplete verification, not a pass (isolated)', () => {
  // The negative checker repository sits below a directory whose node_modules DOES provide Vite
  // and @expo/env, so Node's ancestor search would find them; the checker must not.
  const parent = mkdtempSync(path.join(tmpdir(), 'env-ancestor-'));
  fixtures.push(parent);
  symlinkSync(path.join(REPO, 'node_modules'), path.join(parent, 'node_modules'));
  const checker = checkerRepo({ clientLoaders: false, parent });
  for (const [app, pkg] of [
    ['web', 'vite'],
    ['mobile', '@expo/env'],
  ]) {
    const appDir = path.join(checker, 'apps', app);
    const viaAncestor = createRequire(path.join(appDir, 'package.json')).resolve(pkg);
    assert.ok(viaAncestor, 'the ancestor installation is reachable by plain Node resolution');
    assert.ok(!viaAncestor.startsWith(checker), 'resolved outside the checker repository');
    // Nothing is installed inside the checker repository itself.
    assert.ok(!existsSync(path.join(appDir, 'node_modules')));
    assert.ok(!existsSync(path.join(checker, 'node_modules')));
  }
  const dir = fixture(DISTINCT);
  for (const args of [['--app', 'web'], ['--app', 'mobile'], []]) {
    const r = runChecker(checker, dir, args);
    assert.equal(r.status, 3, `${args.join(' ')}\n${r.stdout}`);
    assert.match(r.stdout, /installed (Vite|Expo) loader .* is unavailable/);
    assert.match(r.stdout, /`npm ci` at the repository root/);
  }
  // The API check does not depend on the client loaders.
  assert.equal(runChecker(checker, dir, ['--app', 'api']).status, 0);
  // Healthy resolution: the same layout with the repository's own installation passes.
  assert.equal(runChecker(checkerRepo(), dir, ['--app', 'web']).status, 0);
  assert.equal(runChecker(checkerRepo(), dir, ['--app', 'mobile']).status, 0);
});

// C2: hostile debug settings. Node caches NODE_DEBUG at startup; tracing prints every
// subprocess's environment and stdin. The synthetic credential is in the process environment
// and in the files; run()/runChecker() assert it never appears in stdout or stderr.
const HOSTILE = {
  NODE_DEBUG: 'child_process',
  DEBUG: '*',
  EXPO_DEBUG: '1',
  GEOAPIFY_API_KEY: SERVER_KEY,
  DATABASE_URL: DB_URL,
};

test('C2: successful run under NODE_DEBUG=child_process discloses nothing', () => {
  const dir = fixture(DISTINCT);
  const r = run(dir, [], HOSTILE);
  assert.match(r.stderr, /CHILD_PROCESS/); // tracing really is active
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /Feature Geocoding: configured/);
  // Reuse is still detected under tracing.
  const reused = run(fixture(REUSED), ['--app', 'web'], HOSTILE);
  assert.equal(reused.status, 1);
  assert.match(reused.stdout, /reuses the private credential GEOAPIFY_API_KEY/);
});

test('C2: a backend parser call that would carry values is refused under tracing', () => {
  const dir = fixture({
    'apps/api/.env': `${API_BASE.replace(`DATABASE_URL=${DB_URL}`, 'DATABASE_URL=${DATABASE_URL}')}`,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
  });
  const r = run(dir, ['--app', 'web'], HOSTILE);
  assert.equal(r.status, 3, r.stdout);
  assert.match(
    r.stdout,
    /Node child-process tracing is enabled \(NODE_DEBUG, read when Node starts\)/,
  );
  // Without tracing the same configuration is fully verified.
  const { NODE_DEBUG, ...calm } = HOSTILE;
  assert.ok(NODE_DEBUG);
  assert.equal(run(dir, ['--app', 'web'], calm).status, 0);
});

test('C2: loader and Git failures under tracing disclose nothing', () => {
  for (const venv of ['fail', 'garbage']) {
    const r = runChecker(checkerRepo({ venv }), fixture(REUSED), [], HOSTILE);
    assert.notEqual(r.status, 0);
  }
  // Git unavailable: PATH without git. The check fails and prints only names.
  const noGit = mkdtempSync(path.join(tmpdir(), 'env-nogit-'));
  fixtures.push(noGit);
  const r = runChecker(checkerRepo(), fixture(DISTINCT), [], HOSTILE, { pathVar: noGit });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Not a Git work tree/);
  // Not a repository (Git exits 128).
  const plain = mkdtempSync(path.join(tmpdir(), 'env-norepo-'));
  fixtures.push(plain);
  const r2 = run(plain, ['--app', 'web'], HOSTILE);
  assert.equal(r2.status, 1);
});

// Loader protocol: output completeness (C1) and input minimization (C2), final boundary.
const ALL_FILTERS = [[], ['--app', 'web'], ['--app', 'mobile'], ['--app', 'api']];

for (const venv of [
  'drop-private',
  'drop-ordinary',
  'extra-key',
  'null-value',
  'drop-binding',
  'relabel-binding',
]) {
  test(`C1 completeness: loader output tampered (${venv}) is incomplete for every filter`, () => {
    const checker = checkerRepo({ venv });
    const reused = fixture(REUSED);
    for (const args of ALL_FILTERS) {
      const r = runChecker(checker, reused, args);
      assert.notEqual(r.status, 0, `${venv} ${args.join(' ')}`);
      assert.match(r.stdout, /returned an invalid or incomplete result/);
      assert.match(r.stdout, /this result is not a pass/);
    }
    const clean = fixture(DISTINCT);
    for (const args of ALL_FILTERS) assert.equal(runChecker(checker, clean, args).status, 3);
    setVenv(checker, 'real');
    assert.equal(runChecker(checker, reused, ['--app', 'web']).status, 1);
    assert.equal(runChecker(checker, clean).status, 0);
  });
}

test('C1 completeness: empty values, valueless declarations and duplicates follow python-dotenv', () => {
  const checker = checkerRepo();
  // Valid empty value, valueless declaration and comments: complete, no incomplete result.
  const ok = fixture({
    'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY="${SERVER_KEY}"\nSENTRY_DSN=\nREQUEST_ID_HEADER\n# trailing comment\n`,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
  });
  for (const args of ALL_FILTERS) {
    const r = runChecker(checker, ok, args);
    assert.doesNotMatch(r.stdout, /INCOMPLETE|incomplete result/, args.join(' '));
    assert.equal(r.status, 0, `${args.join(' ')}\n${r.stdout}`);
  }
  // Duplicate definitions: python-dotenv keeps the last one; reuse is judged on it.
  const lastWins = fixture({
    'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=unrelated-first\nGEOAPIFY_API_KEY="${SERVER_KEY}" # last\n`,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${SERVER_KEY}\n`,
  });
  const r1 = runChecker(checker, lastWins, ['--app', 'web']);
  assert.equal(r1.status, 1);
  assert.match(r1.stdout, /reuses the private credential GEOAPIFY_API_KEY/);
  assert.doesNotMatch(r1.stdout, /INCOMPLETE/);
  // A later valueless declaration supersedes the earlier value: no credential, no reuse.
  const superseded = fixture({
    'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=${SERVER_KEY}\nGEOAPIFY_API_KEY\n`,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${SERVER_KEY}\n`,
  });
  const r2 = runChecker(checker, superseded, ['--app', 'web']);
  assert.equal(r2.status, 0, r2.stdout);
  assert.doesNotMatch(r2.stdout, /INCOMPLETE|reuses/);
  // A statement python-dotenv cannot parse is reported (the API ignores it), never silently.
  const invalid = fixture({ 'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY="${SERVER_KEY}\n` });
  const r3 = runChecker(checker, invalid, ['--app', 'api']);
  assert.equal(r3.status, 1);
  assert.match(r3.stdout, /apps\/api\/\.env line 4: python-dotenv cannot parse this statement/);
});

const PROBE = 'Pv5Rm2Xc8Lq4Tz7Nb1Wk';
SYNTHETIC.push(PROBE);
const TRACING = { NODE_DEBUG: 'child_process', PROBE_INPUT: PROBE, GEOAPIFY_SRC_SYN: SERVER_KEY };

test('C2 minimization: comment-only references send nothing and stay complete under tracing', () => {
  const dir = fixture({
    'apps/api/.env': [
      API_BASE.trimEnd(),
      '# GEOAPIFY_API_KEY=${PROBE_INPUT}',
      'SENTRY_DSN=https://dsn.invalid/1 # ${PROBE_INPUT}',
      '   # indented ${PROBE_INPUT}',
      '',
    ].join('\n'),
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
  });
  for (const args of ALL_FILTERS) {
    const r = run(dir, args, TRACING);
    assert.match(r.stderr, /CHILD_PROCESS/); // tracing active; the input shown must be empty
    assert.equal(r.status, 0, `${args.join(' ')}\n${r.stdout}`);
    assert.doesNotMatch(r.stdout, /INCOMPLETE/);
  }
});

test('C2 minimization: real references are honoured, and unused or file-bound ones send nothing', () => {
  // A quoted "#" is part of the value, so its reference is real.
  const quoted = fixture({
    'apps/api/.env': `${API_BASE}SENTRY_DSN="https://dsn.invalid/#\${PROBE_INPUT}"\n`,
  });
  const traced = run(quoted, ['--app', 'api'], TRACING);
  assert.equal(traced.status, 3);
  assert.match(traced.stdout, /child-process tracing is enabled/);
  const { NODE_DEBUG, ...calm } = TRACING;
  assert.ok(NODE_DEBUG);
  assert.equal(run(quoted, ['--app', 'api'], calm).status, 0);
  // A legitimate reference resolves exactly as python-dotenv does (process value, reuse found).
  const legit = fixture({
    'apps/api/.env': `${API_BASE}GEOAPIFY_API_KEY=\${GEOAPIFY_SRC_SYN}\n`,
    'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${SERVER_KEY}\n`,
  });
  const r = run(legit, ['--app', 'web'], calm);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /reuses the private credential GEOAPIFY_API_KEY/);
  // References bound earlier in the file, or absent from the process, need no process value.
  const bound = fixture({
    'apps/api/.env': `${API_BASE}PROBE_INPUT=local\nSENTRY_DSN=https://\${PROBE_INPUT}.invalid\nREQUEST_ID_HEADER=\${UNSET_SYNTHETIC_NAME:-X-Request-ID}\n`,
  });
  const b = run(bound, ['--app', 'api'], TRACING);
  assert.equal(b.status, 0, b.stdout);
  assert.doesNotMatch(b.stdout, /INCOMPLETE/);
});

// Single remaining C1: credential comparison uses python-dotenv's validated inventory and values
// directly, so a key form only python-dotenv understands (a single-quoted key) is never dropped.
test('C1 quoted keys: reuse of a private credential is found however the key is written', () => {
  const { NODE_DEBUG, ...calm } = TRACING;
  assert.ok(NODE_DEBUG);
  const KEY_FORMS = {
    unquoted: `GEOAPIFY_API_KEY=${SERVER_KEY}`,
    'single-quoted': `'GEOAPIFY_API_KEY'=${SERVER_KEY}`,
    'single-quoted, interpolated': `'GEOAPIFY_API_KEY'=\${GEOAPIFY_SRC_SYN}`,
    'unquoted, interpolated': `GEOAPIFY_API_KEY=\${GEOAPIFY_SRC_SYN}`,
  };
  for (const [form, line] of Object.entries(KEY_FORMS)) {
    const reused = fixture({
      'apps/api/.env': `${API_BASE}${line}\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${SERVER_KEY}\n`,
      'apps/mobile/.env.local': `EXPO_PUBLIC_SENTRY_DSN=${SERVER_KEY}\n`,
    });
    for (const args of [[], ['--app', 'web'], ['--app', 'mobile']]) {
      const r = run(reused, args, calm);
      assert.equal(r.status, 1, `${form} ${args.join(' ')}\n${r.stdout}`);
      assert.match(r.stdout, /reuses the private credential GEOAPIFY_API_KEY/, form);
      assert.doesNotMatch(r.stdout, /INCOMPLETE/, form);
    }
    // Distinct, legitimate browser credentials pass in every filter.
    const distinct = fixture({
      'apps/api/.env': `${API_BASE}${line}\n`,
      'apps/web/.env.local': `VITE_GEOAPIFY_MAP_KEY=${BROWSER_KEY}\n`,
    });
    for (const args of ALL_FILTERS) {
      const r = run(distinct, args, calm);
      assert.equal(r.status, 0, `${form} ${args.join(' ')}\n${r.stdout}`);
      assert.doesNotMatch(r.stdout, /reuses|INCOMPLETE/, form);
    }
  }
  // The quoted key is a real assignment for the API's own checks too (configured, not missing).
  const api = run(
    fixture({ 'apps/api/.env': `${API_BASE}'GEOAPIFY_API_KEY'=${SERVER_KEY}\n` }),
    ['--app', 'api'],
    calm,
  );
  assert.equal(api.status, 0, api.stdout);
  assert.match(api.stdout, /Feature Geocoding: configured/);
});

const R2_KEYS =
  'R2_ACCESS_KEY_ID=synthetic-id\nR2_SECRET_ACCESS_KEY=synthetic-key\nR2_BUCKET_PRIVATE=documents\n';
const B2_HOST = 's3.us-east-005.backblazeb2.com';

test('R2_ENDPOINT_HOST: a Backblaze B2 host replaces the Cloudflare account ID', () => {
  const check = (extra, env) =>
    run(fixture({ 'apps/api/.env': `${API_OK}${R2_KEYS}${extra}` }), ['--app', 'api'], env);
  const missing = /Feature Private documents \(R2\): not configured \(R2_ACCOUNT_ID\)/;
  const ready = /Feature Private documents \(R2\): configured/;
  for (const [extra, env, state] of [
    ['', {}, missing],
    ['R2_ENDPOINT_HOST=\n', {}, missing],
    ['R2_ACCOUNT_ID=acct\n', {}, ready],
    [`R2_ENDPOINT_HOST=${B2_HOST}\n`, {}, ready],
    ['', { R2_ENDPOINT_HOST: B2_HOST }, ready],
  ]) {
    const r = check(extra, env);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, state);
  }
});

test('R2_ENDPOINT_HOST: any other value is an error and is not printed', () => {
  for (const value of [
    `https://${B2_HOST}`,
    `${B2_HOST}:443`,
    `${B2_HOST}/documents`,
    `${B2_HOST}/`,
    `" ${B2_HOST}"`,
    'S3.us-east-005.backblazeb2.com',
    's3.*.backblazeb2.com',
    `${B2_HOST}.evil.com`,
    'acct.r2.cloudflarestorage.com',
  ]) {
    const dir = fixture({ 'apps/api/.env': `${API_OK}R2_ENDPOINT_HOST=${value}\n` });
    const r = run(dir, ['--app', 'api']);
    assert.equal(r.status, 1, value);
    assert.match(r.stdout, /R2_ENDPOINT_HOST \(apps\/api\/\.env\) is invalid: expected an exact/);
    assert.ok(!r.stdout.includes(value), 'the rejected value was printed');
  }
});
