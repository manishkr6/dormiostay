import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { LISTING } from './support/accounts';
import { expect, signIn, test } from './support/fixtures';
import { png } from './support/png';

test('W4 the pages carry exactly the six headers of render.yaml', async ({ page }) => {
  const blueprint = parseYaml(
    readFileSync(path.resolve(import.meta.dirname, '../../../render.yaml'), 'utf8'),
  ) as { services: { name: string; headers?: { name: string; value: string }[] }[] };
  const expected = blueprint.services.find((s) => s.name === 'dormiostay-web')?.headers ?? [];
  expect(expected).toHaveLength(6);
  for (const url of ['/', '/search', '/font-loader.js']) {
    const headers = (await page.request.get(url)).headers();
    for (const { name, value } of expected) expect(headers[name.toLowerCase()]).toBe(value);
  }
});

test('W4 deliberate violations are caught, so a silent run means a clean page', async ({
  page,
  watch,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  watch.assertClean();

  await page.evaluate(() => {
    const image = document.createElement('img');
    image.src = 'https://violation.example/pixel.png'; // only reported: img-src
    const plugin = document.createElement('object');
    plugin.data = '/deliberate-violation'; // really blocked: object-src 'none'
    document.body.append(image, plugin);
  });
  const seen = () =>
    watch.violations.map((v) => `${v.disposition} ${v.directive} ${v.blocked}`).sort();
  await expect
    .poll(seen)
    .toEqual([
      expect.stringMatching(/^enforce object-src .*\/deliberate-violation$/),
      expect.stringMatching(/^report img-src https:\/\/violation\.example/),
      expect.stringMatching(/^report object-src .*\/deliberate-violation$/),
    ]);
  // The console listener is independent of the page event. Chromium logs the enforced one as an error.
  await expect
    .poll(() => watch.errors.filter((e) => e.includes('Content Security Policy')))
    .toEqual([expect.stringMatching(/deliberate-violation.*object-src 'none'/)]);
  // This is the check that ends every test. It must fail now.
  expect(() => watch.assertClean()).toThrow();
  test.info().annotations.push({ type: 'caught', description: seen().join('; ') });
  watch.violations = [];
  watch.errors = [];
  watch.unknownHosts = [];
});

test('W4 the public map, fonts and photos stay within the policy', async ({ page, watch }) => {
  await page.goto('/search');
  await expect(page.getByRole('link', { name: LISTING.search }).first()).toBeVisible();
  const photo = page.getByAltText(`Front view of ${LISTING.search}`).first();
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  // The stylesheet is applied only after it loads, by a script the policy has to allow.
  await expect
    .poll(() => page.evaluate(() => [...document.fonts].some((f) => f.status === 'loaded')))
    .toBe(true);

  await page
    .getByRole('group', { name: 'Results view' })
    .getByRole('button', { name: /map/i })
    .click();
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await expect(page.locator('.dormio-map-pin, .dormio-map-cluster').first()).toBeVisible();

  await page.goto('/property/kanchenjunga-student-house');
  const map = page.getByRole('region', {
    name: `Map showing the approximate area of ${LISTING.search}`,
  });
  await map.scrollIntoViewIfNeeded();
  await expect(map.locator('.dormio-map-pin')).toBeVisible();
  expect([...watch.providers].sort()).toEqual([
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'maps.geoapify.com',
    'res.cloudinary.com',
  ]);
});

test('W4 private document and listing photo uploads stay within the policy', async ({
  page,
  visitor,
  watch,
}) => {
  await signIn(page, 'owner', 'documents');
  await page.goto('/owner/application');
  await page.getByLabel('Choose & upload file').setInputFiles({
    name: 'permit.png',
    mimeType: 'image/png',
    buffer: png(40, 40, [49, 46, 129]),
  });
  await expect(page.getByRole('list', { name: 'Uploaded verification documents' })).toContainText(
    'image/png',
  );
  expect(watch.providers).toContain('dormiostay-e2e.r2.cloudflarestorage.com');

  const owner = await visitor();
  await signIn(owner, 'owner', 'photos');
  await owner.goto('/owner/properties');
  await owner
    .getByRole('heading', { name: LISTING.draft })
    .locator('xpath=ancestor::*[.//a[contains(@href,"/edit")]][1]')
    .locator('a[href*="/edit"]')
    .click();
  await owner
    .getByRole('navigation', { name: 'Property wizard steps' })
    .getByRole('button', { name: /Address & map/ })
    .click();
  await expect(owner.locator('.maplibregl-canvas')).toBeVisible();
  await owner
    .getByRole('navigation', { name: 'Property wizard steps' })
    .getByRole('button', { name: /Photos/ })
    .click();
  await owner.getByLabel('Select property photos').setInputFiles({
    name: 'front.png',
    mimeType: 'image/png',
    buffer: png(1200, 900, [49, 46, 129]),
  });
  await expect(
    owner.getByRole('list', { name: 'Saved property photos' }).getByRole('listitem'),
  ).toHaveCount(1);
  expect(watch.providers).toContain('api.cloudinary.com');
});
