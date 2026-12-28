// Every browser test uses this `test`. It keeps the browser on this computer, answers provider
// requests from the local stand-ins, and fails the test on any unexpected Content Security Policy
// violation, console error, page error or unknown host.
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { SUPPORT_ORIGIN, PASSWORD, email, seededKey, totp } from './accounts';

export interface Violation {
  directive: string;
  blocked: string;
  disposition: string;
  page: string;
}

const PROVIDERS = new Set([
  'api.cloudinary.com',
  'dormiostay-e2e.r2.cloudflarestorage.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'maps.geoapify.com',
  'res.cloudinary.com',
]);

export class Watch {
  violations: Violation[] = [];
  errors: string[] = [];
  unknownHosts: string[] = [];
  /** Provider hosts that the browser asked for, so a test can prove that a flow used them. */
  providers = new Set<string>();
  private readonly allowed: RegExp[] = [
    // Every page asks who is signed in, and the browser logs the answer "nobody" as an error.
    /status of 401 .*\/api\/v1\/auth\/me$/,
  ];

  /** Accept one specific console error that the test provokes on purpose. */
  allow(error: RegExp) {
    this.allowed.push(error);
  }

  problems(): string[] {
    return [
      ...this.violations.map((v) => `CSP ${v.disposition}: ${v.directive} blocked ${v.blocked}`),
      ...this.errors.filter((error) => !this.allowed.some((pattern) => pattern.test(error))),
      ...this.unknownHosts.map((url) => `Unknown host: ${url}`),
    ];
  }

  assertClean() {
    expect(this.problems()).toEqual([]);
  }

  async attach(context: BrowserContext) {
    await context.exposeBinding('__e2eViolation', (_source, violation: Violation) => {
      this.violations.push(violation);
    });
    await context.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        const report = (window as unknown as { __e2eViolation: (v: unknown) => void })
          .__e2eViolation;
        report({
          directive: event.effectiveDirective,
          blocked: event.blockedURI,
          disposition: event.disposition,
          page: location.pathname,
        });
      });
    });
    context.on('console', (message) => {
      if (message.type() !== 'error') return;
      this.errors.push(`${message.text()} ${message.location().url}`.trim());
    });
    context.on('weberror', (error) => this.errors.push(`Page error: ${error.error().message}`));
    await context.route(
      (url) => url.hostname !== '127.0.0.1',
      async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.protocol !== 'https:' || !PROVIDERS.has(url.hostname)) {
          this.unknownHosts.push(request.url());
          await route.abort();
          return;
        }
        this.providers.add(url.hostname);
        const headers = await request.allHeaders();
        const answer = await fetch(
          `${SUPPORT_ORIGIN}/providers/${url.hostname}${url.pathname}${url.search}`,
          {
            method: request.method(),
            headers: Object.fromEntries(
              Object.entries(headers).filter(([name]) =>
                ['content-type', 'if-none-match', 'range'].includes(name),
              ),
            ),
            body:
              request.method() === 'GET' ? null : new Uint8Array(request.postDataBuffer() ?? []),
          },
        );
        await route.fulfill({
          status: answer.status,
          headers: {
            'access-control-allow-origin': '*',
            'content-type': answer.headers.get('content-type') ?? 'application/octet-stream',
          },
          body: Buffer.from(await answer.arrayBuffer()),
        });
      },
    );
  }
}

interface Fixtures {
  watch: Watch;
  /** Opens a separate browser session, for a second person in the same story. */
  visitor: () => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  // Playwright requires the destructured argument, even when nothing is taken from it.
  // eslint-disable-next-line no-empty-pattern
  watch: async ({}, provide) => {
    const watch = new Watch();
    await provide(watch);
    watch.assertClean();
  },
  context: async ({ context, watch }, provide) => {
    await watch.attach(context);
    await provide(context);
  },
  visitor: async ({ browser, watch, contextOptions }, provide) => {
    const opened: BrowserContext[] = [];
    await provide(async () => {
      const context = await browser.newContext(contextOptions);
      opened.push(context);
      await watch.attach(context);
      return context.newPage();
    });
    for (const context of opened) await context.close();
  },
});
export { expect };

/** A date `days` ahead in India, in the form that a date field takes. */
export const dateIn = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  });

export async function signIn(page: Page, role: 'owner' | 'tenant', name: string) {
  await page.goto('/login');
  await fillSignIn(page, email(role, name));
}

/** Signs in on the page where the application has already led the visitor. */
export async function fillSignIn(page: Page, address: string) {
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email address').fill(address);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in to DormioStay' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

/** `ahead` picks a later authenticator code, for a second sign-in in the same story. */
export async function signInAdmin(page: Page, name: string, ahead = 0) {
  await page.goto('/admin/mfa');
  await page.getByLabel('Admin Email').fill(email('admin', name));
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue to MFA Step' }).click();
  await page.getByLabel('6-Digit Authenticator Code').fill(totp(seededKey(name), ahead));
  await page.getByRole('button', { name: 'Verify & Open Admin Workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}
