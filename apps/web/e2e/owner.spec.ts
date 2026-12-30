import { PASSWORD, emailedLink } from './support/accounts';
import { dateIn, expect, signInAdmin, fillSignIn, signIn, test } from './support/fixtures';
import { png } from './support/png';

const NAME = 'Browser Journey House';
const OWNER = 'owner.journey@example.com';

test('W2 an owner is approved, publishes a listing and answers a visit request', async ({
  page,
  visitor,
  watch,
}) => {
  test.setTimeout(120_000);
  await page.goto('/signup?role=owner');
  await page.getByLabel('Full name').fill('Dawa Synthetic');
  await page.getByLabel('Email address').fill(OWNER);
  await page.getByLabel('Phone number (optional)').fill('+91 98000 00046');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  for (const consent of await page.getByRole('checkbox').all()) await consent.check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/verify-email$/);
  await page.goto('about:blank');
  await page.goto(await emailedLink(OWNER, '/verify-email'));
  await page.getByRole('button', { name: 'Verify Email Address' }).click();
  await page.getByRole('button', { name: 'Continue to Sign In' }).click();
  await fillSignIn(page, OWNER);

  // Host application with a private document.
  await page.goto('/owner/application');
  await page.getByLabel('Legal full name').fill('Dawa Synthetic');
  await page.getByLabel('Contact phone').fill('+91 98000 00046');
  await page.getByLabel('Property address').fill('5th Mile, Tadong, Gangtok');
  await page.getByLabel('Choose & upload file').setInputFiles({
    name: 'lease.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7 synthetic lease'),
  });
  await expect(page.getByRole('list', { name: 'Uploaded verification documents' })).toContainText(
    'Property ownership / lease proof',
  );
  expect(watch.providers).toContain('dormiostay-e2e.r2.cloudflarestorage.com');
  await page.getByRole('button', { name: 'Submit application' }).click();
  await expect(page.getByText('Submitted for review', { exact: true })).toBeVisible();

  const admin = await visitor();
  await signInAdmin(admin, 'owner-spec');
  await admin.goto('/admin/hosts');
  await admin
    .getByRole('row', { name: new RegExp(OWNER) })
    .getByRole('button')
    .click();
  const review = admin.getByRole('dialog', { name: 'Review: Dawa Synthetic' });
  await review.getByRole('button', { name: 'View file' }).click();
  await expect(review.getByRole('link', { name: 'Download private document' })).toHaveAttribute(
    'href',
    /^https:\/\/dormiostay-e2e\.r2\.cloudflarestorage\.com\/.*X-Amz-Signature=/,
  );
  await review.getByLabel('Review notes (required)').fill('The lease matches the address.');
  await review.getByRole('button', { name: /^Approve/ }).click();
  await admin.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(review.getByText('Application: approved')).toBeVisible();

  // Listing wizard, all seven steps.
  await page.goto('/owner/properties/new');
  const next = page.getByRole('button', { name: 'Save & next' });
  const step = (number: number) =>
    expect(
      page.getByRole('main').getByText(`Step ${number} of 7 ·`, { exact: false }),
    ).toBeVisible();
  await page.getByLabel('Property name').fill(NAME);
  await page.getByRole('radio', { name: 'Co-living' }).check({ force: true });
  await next.click();
  await step(2);
  await page.getByRole('combobox', { name: 'Search building address' }).fill('5th Mile Tadong');
  await page.getByRole('option', { name: /House 45, 5th Mile/ }).click();
  await expect(page.getByLabel('Pin latitude')).toHaveValue('27.3174');
  await expect(
    page.getByRole('region', { name: 'Interactive property location map' }),
  ).toBeVisible();
  await next.click();
  await step(3);
  await page.getByLabel('Monthly rent (₹)').fill('8000');
  await page.getByLabel('Total beds in this room type').fill('4');
  await page.getByLabel('Currently available beds').fill('2');
  await page.getByRole('button', { name: 'Save room configuration' }).click();
  await expect(page.getByRole('button', { name: 'Add another room configuration' })).toBeVisible();
  await next.click();
  await step(4);
  await page.getByRole('checkbox', { name: 'Wi-Fi' }).check({ force: true });
  await next.click();
  await step(5);
  await page.getByRole('radio', { name: 'Co-ed / Mixed' }).check({ force: true });
  await page.getByRole('radio', { name: 'Meals included' }).check({ force: true });
  await page.getByRole('radio', { name: 'Allowed (daytime)' }).check({ force: true });
  await page
    .getByRole('group', { name: 'Smoking policy' })
    .getByRole('radio', { name: 'Not allowed' })
    .check({ force: true });
  await next.click();
  await step(6);
  await page.getByLabel('Select property photos').setInputFiles([
    { name: 'front.png', mimeType: 'image/png', buffer: png(1200, 900, [49, 46, 129]) },
    { name: 'room.png', mimeType: 'image/png', buffer: png(1000, 800, [196, 181, 253]) },
  ]);
  const photos = page.getByRole('list', { name: 'Saved property photos' });
  await expect(photos.getByRole('listitem')).toHaveCount(2);
  expect(watch.providers).toContain('api.cloudinary.com');
  await next.click();
  await step(7);
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByRole('heading', { name: 'Submitted for Admin review' })).toBeVisible();

  // Not public before the decision, public after it.
  const student = await visitor();
  await student.goto('/search');
  await expect(student.getByRole('link', { name: /Kanchenjunga/ }).first()).toBeVisible();
  await expect(student.getByText(NAME)).toHaveCount(0);

  await admin.goto('/admin/properties');
  await admin.getByRole('row').filter({ hasText: NAME }).getByRole('button').click();
  await admin.getByLabel('Review notes (required)').fill('Complete and accurate.');
  await admin.getByRole('button', { name: 'Approve listing' }).click();
  await admin.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(
    admin
      .getByRole('status')
      .filter({ hasText: /approved/i })
      .first(),
  ).toBeVisible();

  await student.reload();
  await student.getByRole('link', { name: NAME }).first().click();
  await expect(student.getByRole('heading', { level: 1, name: NAME })).toBeVisible();
  const rooms = student.getByRole('region', { name: 'Rooms and pricing' });
  await expect(rooms.getByRole('listitem').filter({ hasText: '2 of 4 available' })).toBeVisible();
  await expect(student.getByText('House 45')).toHaveCount(0);

  // The owner's new bed count reaches the public page.
  await page.goto('/owner/availability');
  await page.getByRole('button', { name: `Increase available beds for ${NAME}` }).click();
  await page.getByRole('button', { name: `Save available beds for ${NAME}` }).click();
  await expect(page.getByText('3 of 4 beds available').first()).toBeVisible();
  const listing = student.url();
  await student.reload();
  await expect(rooms.getByRole('listitem').filter({ hasText: '3 of 4 available' })).toBeVisible();

  // Visit request and answer.
  await signIn(student, 'tenant', 'visitor');
  await student.goto(listing);
  await student.getByRole('button', { name: 'Request a visit' }).first().click();
  const dialog = student.getByRole('dialog');
  await dialog.getByLabel('Date').fill(dateIn(4));
  await dialog.getByLabel('Time (IST)').fill('15:00');
  await dialog.getByRole('button', { name: 'Send request' }).click();
  await expect(dialog.getByRole('link', { name: 'View my visits' })).toBeVisible();

  await page.goto('/owner/visits');
  await page.getByRole('button', { name: /^Accept: / }).click();
  await expect(page.getByRole('article').getByText('Accepted', { exact: true })).toBeVisible();
  await student.goto('/tenant/visits');
  await expect(
    student.getByRole('article', { name: NAME }).getByText('Accepted', { exact: true }),
  ).toBeVisible();
  await expect(student.getByRole('link', { name: /Call the owner/ })).toBeVisible();
});
