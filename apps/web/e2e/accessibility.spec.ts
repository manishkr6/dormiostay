import type { Page } from '@playwright/test';
import { LISTING, PASSWORD, email } from './support/accounts';
import { expect, fillSignIn, signIn, test } from './support/fixtures';

/** What the keyboard focus is on, named as a screen reader would name it. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement as HTMLElement | null;
    if (!at || at === document.body) return 'body';
    const label = (at as HTMLInputElement).labels?.[0]?.textContent;
    return (at.getAttribute('aria-label') ?? label ?? at.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  });

async function tabTo(page: Page, name: RegExp, limit = 60) {
  const path: string[] = [];
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press('Tab');
    path.push(await focused(page));
    if (name.test(path.at(-1)!)) return path;
  }
  throw new Error(`The keyboard never reached ${name}: ${path.join(' > ')}`);
}

const VIEWPORTS = {
  'a 320 px phone': { account: 'phone', width: 320, height: 640 },
  'a desktop': { account: 'desktop', width: 1280, height: 800 },
};

for (const [device, { account, ...viewport }] of Object.entries(VIEWPORTS)) {
  test.describe(`on ${device}`, () => {
    test.use({ viewport });

    test('W5 the session cookie is protected and routes are guarded', async ({ page, context }) => {
      for (const [route, target] of [
        ['/tenant/visits', /\/login$/],
        ['/owner/application', /\/login$/],
        ['/admin/reports', /\/admin\/mfa$/],
      ] as const) {
        await page.goto(route);
        await expect(page).toHaveURL(target);
      }
      await page.goto('/tenant/visits');
      await fillSignIn(page, email('tenant', account));
      await expect(page).toHaveURL(/\/tenant\/visits$/); // back to where the visitor was going

      const session = (await context.cookies()).filter((c) => c.name === 'dormiostay_session');
      expect(session).toHaveLength(1);
      expect(session[0]).toMatchObject({
        domain: '127.0.0.1', // host-only: a Domain attribute would add a leading dot
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
      });
      expect(await page.evaluate(() => document.cookie)).not.toContain('dormiostay_session');

      for (const route of ['/login', '/owner', '/admin']) {
        await page.goto(route);
        await expect(page).not.toHaveURL(new RegExp(`${route}$`));
        await expect(page).not.toHaveURL(/\/(owner|admin)/);
      }
    });

    test('W5 a visitor signs in and opens a visit request with the keyboard only', async ({
      page,
    }) => {
      await page.goto('/login');
      await expect(page.getByLabel('Email address')).toBeVisible();
      await tabTo(page, /^Email address/);
      await page.keyboard.type(email('tenant', account));
      const order = await tabTo(page, /^Sign in to DormioStay$/);
      // The order on screen: password, its show button, the recovery link, then the button.
      expect(order.map((name) => name.replace(/\s*\*$/, ''))).toEqual([
        'Password',
        'Show password',
        'Forgot password?',
        'Sign in to DormioStay',
      ]);
      await page.getByLabel('Password', { exact: true }).focus();
      await page.keyboard.type(PASSWORD);
      await page.keyboard.press('Enter');
      await expect(page).not.toHaveURL(/\/login$/);

      await page.goto('/search');
      await expect(page.getByRole('link', { name: LISTING.other }).first()).toBeVisible();
      await page.keyboard.press('Tab');
      expect(await focused(page)).toBe('Skip to content');
      await page.keyboard.press('Enter');
      await expect(page.locator('#main-content')).toBeFocused();
      await tabTo(page, new RegExp(`^${LISTING.other}`), 90);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { level: 1, name: LISTING.other })).toBeVisible();
      // A new page starts reading from its content, not from where the last page was left.
      await expect(page.locator('#main-content')).toBeFocused();

      await tabTo(page, /^Request a visit$/);
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      for (let i = 0; i < 20; i += 1) {
        await page.keyboard.press('Tab');
        expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => focused(page)).toBe('Request a visit');
    });

    test('W5 the main pages fit the screen without sideways scrolling', async ({ page }) => {
      const fits = async (route: string) => {
        await page.goto(route);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        const [content, screen] = await page.evaluate(() => [
          document.documentElement.scrollWidth,
          document.documentElement.clientWidth,
        ]);
        expect(content, route).toBeLessThanOrEqual(screen!);
      };
      for (const route of ['/', '/search', '/property/teesta-study-residency', '/login', '/signup'])
        await fits(route);
      await signIn(page, 'tenant', account);
      for (const route of ['/tenant/visits', '/tenant/saved', '/tenant/profile']) await fits(route);
    });
  });
}
