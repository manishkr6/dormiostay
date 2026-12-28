import { LISTING, PASSWORD, base32, email, totp } from './support/accounts';
import { expect, signIn, signInAdmin, test } from './support/fixtures';

test('W3 a new administrator must enrol an authenticator, and a used code is refused', async ({
  page,
  watch,
}) => {
  await page.goto('/admin/reports');
  await expect(page).toHaveURL(/\/admin\/mfa$/);
  const password = async () => {
    await page.getByLabel('Admin Email').fill(email('admin', 'new'));
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Continue to MFA Step' }).click();
  };
  await password();
  await expect(page.getByAltText('Administrator TOTP QR code')).toBeVisible();
  const key = base32(await page.locator('code').innerText());

  // The password alone opens nothing.
  expect(await page.evaluate(async () => (await fetch('/api/v1/admin/reports')).status)).toBe(401);
  watch.allow(/status of 401 .*\/api\/v1\/admin\/reports$/);

  const code = totp(key);
  await page.getByLabel('6-Digit Authenticator Code').fill(code);
  await page.getByRole('button', { name: 'Enable MFA & Generate Recovery Codes' }).click();
  await expect(page.getByText('Save your single-use recovery codes')).toBeVisible();
  await page.getByRole('button', { name: /Continue to Admin$/ }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page
    .getByRole('button', { name: /sign out|log out/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/admin\/mfa$/);
  await password();
  await page.getByLabel('6-Digit Authenticator Code').fill(code);
  await page.getByRole('button', { name: 'Verify & Open Admin Workspace' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  watch.allow(/status of 401 .*\/api\/v1\/auth\/admin\/mfa\/verify$/);
  await page.getByLabel('6-Digit Authenticator Code').fill(totp(key, 1));
  await page.getByRole('button', { name: 'Verify & Open Admin Workspace' }).click();
  await expect(page).toHaveURL(/\/admin$/);
});

test('W3 an administrator approves, handles a report and loses access when the session ends', async ({
  page,
  context,
  visitor,
  watch,
}) => {
  const student = await visitor();
  await signIn(student, 'tenant', 'reporter');
  await student.goto('/property/misleading-photo-lodge');
  await student.getByRole('button', { name: 'Report this listing' }).click();
  const report = student.getByRole('dialog');
  await report.getByLabel('What’s wrong?').selectOption('inaccurate_details');
  await report.getByLabel('What happened?').fill('The photos do not match the rooms at all.');
  await report.getByRole('button', { name: 'Send report' }).click();
  await expect(report.getByText('Your report was sent')).toBeVisible();

  await signInAdmin(page, 'admin-spec');
  await page.goto('/admin/properties');
  await page.getByRole('row').filter({ hasText: LISTING.awaiting }).getByRole('button').click();
  await page.getByLabel('Review notes (required)').fill('Complete and accurate.');
  await page.getByRole('button', { name: 'Approve listing' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect
    .poll(
      async () =>
        (await fetch('http://127.0.0.1:8010/api/v1/properties/awaiting-approval-house')).status,
    )
    .toBe(200);

  await page.goto('/admin/reports');
  await page.getByRole('row').filter({ hasText: LISTING.reported }).getByRole('button').click();
  await page.getByRole('tab', { name: 'Listing action' }).click();
  await page.getByLabel('Internal note').fill('Checked the photos with the reporter.');
  await page.getByLabel('Reason for the affected user').fill('The photos show another building.');
  await page.getByRole('button', { name: 'Hide listing and resolve' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Moderation history' })).toContainText(
    'Checked the photos with the reporter.',
  );
  await page.keyboard.press('Escape'); // close the report, so the navigation is reachable
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await student.goto('/property/misleading-photo-lodge');
  await expect(student.getByRole('link', { name: 'Browse all stays' })).toBeVisible();
  watch.allow(/status of 404 .*\/api\/v1\/properties\/misleading-photo-lodge/);
  await student.goto('/tenant/reports');
  await expect(student.getByText('Checked the photos with the reporter.')).toHaveCount(0);

  // End the same session from another browser. The open page must lose access at once.
  const elsewhere = await visitor();
  await elsewhere.context().addCookies(await context.cookies());
  await elsewhere.goto('/admin');
  await elsewhere
    .getByRole('button', { name: /sign out|log out/i })
    .first()
    .click();
  await expect(elsewhere).toHaveURL(/\/admin\/mfa$/);

  expect(await page.evaluate(async () => (await fetch('/api/v1/admin/reports')).status)).toBe(401);
  watch.allow(/status of 401 .*\/api\/v1\/admin\/.*$/);
  await page.getByRole('link', { name: 'Audit log' }).first().click();
  await expect(page).toHaveURL(/\/admin\/mfa$/);
  await expect(page.getByLabel('Admin Email')).toBeVisible();

  // The browser still holds the ended session's cookie. It must not block the next sign-in.
  const session = async () =>
    (await context.cookies()).find((cookie) => cookie.name === 'dormiostay_session')?.value;
  const ended = await session();
  expect(ended).toBeTruthy();
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/mfa$/);
  await expect(page.getByRole('alert')).toContainText("You've been signed out");
  await signInAdmin(page, 'admin-spec', 1); // each authenticator code works only once
  expect(await session()).not.toBe(ended);
  expect(await page.evaluate(async () => (await fetch('/api/v1/admin/reports')).status)).toBe(200);
});
