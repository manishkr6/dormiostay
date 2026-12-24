import type { Page } from '@playwright/test';
import { LISTING, PASSWORD, emailedLink } from './support/accounts';
import { dateIn, expect, fillSignIn, test } from './support/fixtures';

async function signUp(page: Page, name: string, address: string) {
  await page.goto('/signup');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email address').fill(address);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  for (const consent of await page.getByRole('checkbox').all()) await consent.check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/verify-email$/);

  const link = await emailedLink(address, '/verify-email');
  await page.goto('about:blank');
  await page.goto(link);
  // The single-use token must not stay in the address bar or the browser history.
  await expect(page).toHaveURL(/\/verify-email$/);
  await page.getByRole('button', { name: 'Verify Email Address' }).click();
  await page.getByRole('button', { name: 'Continue to Sign In' }).click();
  await fillSignIn(page, address);
}

test('W1 a student signs up, finds a stay, saves it and asks for a visit in private', async ({
  page,
  visitor,
}) => {
  await signUp(page, 'Pema Synthetic', 'student.first@example.com');

  await page.goto('/search');
  await page.getByRole('combobox', { name: 'Search by area or institution' }).fill('Tadong');
  await page
    .getByRole('option', { name: /Tadong/ })
    .first()
    .click();
  await expect(page).toHaveURL(/location_id=/);
  await page.getByRole('link', { name: LISTING.search }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: LISTING.search })).toBeVisible();
  await expect(page.getByText('Private address of')).toHaveCount(0);

  const save = page.getByRole('button', { name: `Save ${LISTING.search}` }).first();
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Request a visit' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Date').fill(dateIn(3));
  await dialog.getByLabel('Time (IST)').fill('11:30');
  await dialog.getByLabel('Message to the owner (optional)').fill('Is the study room quiet?');
  await dialog.getByRole('button', { name: 'Send request' }).click();
  await dialog.getByRole('link', { name: 'View my visits' }).click();
  const visit = page.getByRole('article', { name: LISTING.search });
  await expect(visit).toContainText('Is the study room quiet?');

  // The save survives a full reload, so it reached the server.
  await page.goto('/tenant/saved');
  await expect(page.getByRole('list', { name: 'Saved properties' })).toContainText(LISTING.search);
  const mine = await page.evaluate(async () => {
    const visits = await (await fetch('/api/v1/visits')).json();
    return (visits as { items: { id: string }[] }).items.map((item) => item.id);
  });
  expect(mine).toHaveLength(1);

  const second = await visitor();
  await signUp(second, 'Karma Synthetic', 'student.second@example.com');
  await second.goto('/tenant/saved');
  await expect(second.getByRole('heading', { level: 1, name: 'Saved properties' })).toBeVisible();
  await expect(second.getByRole('link', { name: 'Browse stays' })).toBeVisible();
  await expect(second.getByText(LISTING.search)).toHaveCount(0);
  await second.goto('/tenant/visits');
  await expect(second.getByRole('link', { name: 'Browse stays' })).toBeVisible();
  await expect(second.getByRole('article')).toHaveCount(0);
  const theirs = await second.evaluate(async () => {
    const [saved, visits] = await Promise.all(
      ['/api/v1/saved', '/api/v1/visits'].map(async (path) => (await fetch(path)).json()),
    );
    return [(saved as { items: unknown[] }).items, (visits as { items: unknown[] }).items];
  });
  expect(theirs).toEqual([[], []]);
});
