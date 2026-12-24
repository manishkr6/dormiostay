import path from 'node:path';
import { defineConfig } from '@playwright/test';

// T-45 browser tests W1-W5. `scripts/e2e/run.sh` prepares the disposable services first.
const api = path.resolve(import.meta.dirname, '../api');
const python = path.join(api, '.venv/bin/python');

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  // One shared database and real sign-in limits: the stories run one after another, and a retry
  // would hide an unstable test.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['json', { outputFile: './test-results/results.json' }],
    ['html', { outputFolder: './playwright-report', open: 'never' }],
  ],
  use: {
    // A missing control should fail quickly, not use up the time of the whole story.
    actionTimeout: 10_000,
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1280, height: 800 },
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: [
        // Even a request that escapes the stand-ins cannot be resolved.
        '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
        // MapLibre needs WebGL, and a CI machine has no graphics card.
        '--enable-unsafe-swiftshader',
      ],
    },
  },
  webServer: [
    {
      name: 'web',
      command: 'node e2e/support/servers.ts',
      url: 'http://127.0.0.1:4174/healthz',
      reuseExistingServer: false,
    },
    {
      name: 'api',
      command: `"${python}" -m tests.e2e serve`,
      cwd: api,
      url: 'http://127.0.0.1:8010/readyz',
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      name: 'worker',
      command: `"${python}" -m tests.e2e worker`,
      cwd: api,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
  ],
});
