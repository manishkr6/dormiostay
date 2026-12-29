import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AdminPropertyDetail } from '../../lib/admin-properties-api';
import { ApiError } from '../../lib/api-client';
import { AdminPropertiesPage } from './AdminPropertiesPage';

type Init = { method?: string; body?: Record<string, unknown> } | undefined;
const api = vi.fn<(path: string, init?: Init) => Promise<unknown>>();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string, init?: Init) => api(path, init),
}));
vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({ user: { id: 'admin-1', role: 'admin' }, refreshSession: vi.fn() }),
}));

function listing(
  id: string,
  name: string,
  status: AdminPropertyDetail['status'],
  changes: Partial<AdminPropertyDetail> = {},
): AdminPropertyDetail {
  const at = '2026-12-26T08:40:00Z';
  const room = {
    ...{ property_id: id, description: null, additional_charges: null, is_active: true },
    ...{ created_at: at, updated_at: at, security_deposit: 6500, total_beds: 3, available_beds: 1 },
  };
  return {
    ...{ id, name, status, slug: `slug-${id}`, category_id: 'pg', description: 'Quiet rooms.' },
    ...{ owner_id: `owner-${id}`, owner_email: `${id}@example.com` },
    ...{ owner_account_status: 'active', owner_application_status: 'approved' },
    ...{ gender_policy: 'boys', food_policy: null, visitor_policy: null, smoking_policy: null },
    ...{ curfew_time: null, verification_status: 'unverified', review_version: 2 },
    ...{ submitted_at: at, reviewed_at: null, reviewed_by: null, review_notes: null },
    ...{ rejection_reason: null, suspension_reason: null, verified_by: null, verified_at: null },
    ...{ published_at: null, last_availability_update_at: null, view_count: 0 },
    ...{ created_at: at, updated_at: at, amenity_ids: [] },
    location: {
      ...{ id: `loc-${id}`, property_id: id, location_id: 'tadong', landmark: null },
      ...{ private_full_address: `House ${id}, Secret Lane`, public_address_text: 'Tadong area' },
      ...{ latitude: 27.3, longitude: 88.6, public_latitude: 27.3, public_longitude: 88.6 },
      ...{ show_exact_location: false, created_at: at, updated_at: at },
    },
    rooms: [
      { ...room, id: `${id}-1`, sharing_type: 'single', monthly_rent: 8200 },
      { ...room, id: `${id}-2`, sharing_type: 'double', monthly_rent: 6500 },
    ],
    images: ['Front', 'Bedroom'].map((alt_text, i) => ({
      ...{ id: `${id}-photo-${i}`, property_id: id, cloudinary_public_id: 'x', alt_text },
      ...{ url: `https://img.example/${id}-${i}.jpg`, sort_order: i, is_cover: i === 1 },
      is_active: true,
    })),
    ...changes,
  };
}

let listings: AdminPropertyDetail[];
let refuse: string | null;
const isPublic = (item: AdminPropertyDetail) => item.status === 'approved';

async function respond(path: string, init?: Init): Promise<unknown> {
  const url = new URL(path, 'https://api.example');
  const status = url.searchParams.get('status');
  if (refuse && path.includes(refuse)) throw new ApiError(500, 'INTERNAL', 'Not today.');
  if (url.pathname === '/admin/properties') {
    const found = listings.filter((item) => !status || item.status === status);
    const size = Number(url.searchParams.get('page_size'));
    return {
      items: found.slice(0, size).map((item) => ({ ...item, room_count: 2, image_count: 2 })),
      ...{ total: found.length, page: 1, page_size: size },
    };
  }
  if (url.pathname === '/properties') {
    expect(url.searchParams.get('verified_only')).toBe('true');
    const found = listings.filter((i) => isPublic(i) && i.verification_status === 'verified');
    return { items: [], total: found.length, page: 1, page_size: 12 };
  }
  if (url.pathname === '/admin/overview')
    return { environment: 'staging', counts: { live_listings: listings.filter(isPublic).length } };
  if (url.pathname === '/admin/audit/summary')
    return {
      buckets: [1, 3].map((moderation, i) => ({
        start: `2026-12-2${i + 5}T18:30:00Z`,
        ...{ security: 0, moderation, system: 0 },
      })),
    };
  if (url.pathname === '/locations')
    return {
      items: [
        { id: 'gangtok', name: 'Gangtok', type: 'city', parent_id: null },
        { id: 'tadong', name: 'Tadong', type: 'neighbourhood', parent_id: 'gangtok' },
      ],
    };
  if (url.pathname === '/property-categories') return { items: [{ id: 'pg', name: 'PG' }] };
  const [, , , id, action] = url.pathname.split('/');
  const found = listings.find((item) => item.id === id);
  if (!found) throw new Error(`Unexpected call: ${path}`);
  if (init?.method === 'PATCH') {
    found.review_version += 1;
    if (action === 'verification')
      found.verification_status = init.body?.action === 'award' ? 'verified' : 'unverified';
    else
      found.status = (
        {
          ...{ approve: 'approved', request_changes: 'changes_requested', reject: 'rejected' },
          ...{ suspend: 'suspended', restore: 'changes_requested' },
        } as Record<string, AdminPropertyDetail['status']>
      )[String(init.body?.action)]!;
  }
  return { ...found };
}

const Where = () => <output data-testid="where">{useLocation().search}</output>;
function open(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/admin/properties${search}`]}>
        <AdminPropertiesPage />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const widen = () =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    ...{ matches: query.includes('1024px'), media: query },
    ...{ addEventListener: vi.fn(), removeEventListener: vi.fn() },
  }));
const table = () => within(screen.getByRole('table', { hidden: true }));
const row = (name: string) => table().getByText(name).closest('tr')!;
const rowButton = (name: string) => within(row(name)).getByRole('button', { hidden: true });
const card = (name: RegExp) =>
  within(screen.getByRole('list', { name: 'Listing summary' })).getByRole('button', { name });
const tab = (name: string) =>
  within(screen.getByRole('group', { name: 'Listing status filter' })).getByRole('button', {
    name,
  });
const patches = () => api.mock.calls.filter(([, init]) => init?.method === 'PATCH');

beforeEach(() => {
  refuse = null;
  listings = [
    listing('a', 'Himalayan Nest', 'pending_review'),
    listing('b', 'Zest Stay', 'pending_review'),
    listing('c', 'Deorali Residence', 'approved', {
      verification_status: 'verified',
      verified_at: '2026-12-27T08:40:00Z',
    }),
    listing('d', 'Ranipool Hub', 'approved'),
    listing('e', 'Closed House', 'suspended'),
  ];
  api.mockReset();
  api.mockImplementation(respond);
});
afterEach(() => vi.unstubAllGlobals());

it('counts from the API, filters by card and tab, and keeps the filter in the URL', async () => {
  const user = open();
  await screen.findByText('Himalayan Nest');
  await waitFor(() => expect(card(/^Total listings: 5\./)).toBeVisible());
  expect(card(/^Pending review: 2\./)).toHaveAttribute('aria-pressed', 'true');
  expect(card(/^Approved: 2\./)).toBeVisible();
  await waitFor(() => expect(card(/^Verified badges: 1\./)).toBeVisible());
  expect(screen.getByText('1 of 2 live listings')).toBeVisible();
  expect(tab('Suspended')).toHaveAccessibleDescription('1');

  await user.click(card(/^Verified badges/));
  expect(screen.getByTestId('where')).toHaveTextContent('?status=approved&badge=verified');
  expect(await screen.findByText('Deorali Residence')).toBeVisible();
  expect(screen.queryByText('Ranipool Hub')).toBeNull();
  await user.selectOptions(screen.getByLabelText('Filter this page by badge'), 'unverified');
  expect(await screen.findByText('Ranipool Hub')).toBeVisible();

  await user.click(tab('All'));
  expect(screen.getByTestId('where')).toHaveTextContent(/^\?status=all$/);
  await user.type(await screen.findByLabelText(/^Filter this page by title/), 'nest');
  expect(screen.getByText('Himalayan Nest')).toBeVisible();
  expect(screen.queryByText('Zest Stay')).toBeNull();
});

it('shows the exact numbers at the pointer and leaves the captions alone', async () => {
  const user = open('?status=all');
  await waitFor(() => expect(card(/^Verified badges: 1\./)).toBeVisible());
  await waitFor(() =>
    expect(
      card(/^Total listings: 5/)
        .closest('li')!
        .querySelector('path[fill="none"]'),
    ).not.toBe(null),
  );
  for (const [name, i, expected] of [
    [/^Total listings/, 1, 'Submitted 27 Dec · 3 (75%)'],
    [/^Pending review/, 0, 'Pending review · 2 (40%)'],
    [/^Approved/, 1, 'Not approved · 3 (60%)'],
    [/^Verified badges/, 1, 'Live, not verified · 1 (50%)'],
  ] as const) {
    const item = card(name).closest('li')!;
    const before = item.textContent;
    const mark = item.querySelector(`[data-mark="${i}"]`)!;
    await user.hover(mark);
    expect(screen.getByRole('tooltip')).toHaveTextContent(expected);
    expect(screen.getByRole('tooltip').parentElement).toBe(document.body);
    expect(item.textContent).toBe(before);
    await user.unhover(mark);
    expect(screen.queryByRole('tooltip')).toBeNull();
  }
});

it('keeps the list usable when the counts fail, and says so when nothing matches', async () => {
  refuse = 'page_size=1';
  const user = open('?status=rejected');
  expect(await screen.findByText('No listings found')).toBeVisible();
  expect(await screen.findByText(/Could not load every count/)).toBeVisible();
  expect(card(/^Total listings: not available/)).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Show all' }));
  expect(await screen.findByText('Closed House')).toBeVisible();
});

it('opens the first row beside the list and follows the keyboard', async () => {
  widen();
  const user = open();
  await screen.findByRole('dialog', { name: 'Review: Himalayan Nest' });
  expect(rowButton('Himalayan Nest')).toHaveTextContent('Reviewing');
  await user.type(screen.getByLabelText(/Review notes/), 'Half a note');
  rowButton('Himalayan Nest').focus();
  await user.keyboard('{ArrowDown}');
  await screen.findByRole('dialog', { name: 'Review: Zest Stay' });
  expect(rowButton('Zest Stay')).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('dialog')).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(rowButton('Zest Stay')).toHaveFocus();
  await user.click(row('Himalayan Nest'));
  await screen.findByRole('dialog', { name: 'Review: Himalayan Nest' });
  expect(screen.getByLabelText(/Review notes/)).toHaveValue('Half a note');
});

it('opens a drawer on a small screen and returns the focus to the row', async () => {
  const user = open();
  await screen.findByText('Zest Stay');
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(row('Zest Stay'));
  const drawer = await screen.findByRole('dialog', { name: 'Review: Zest Stay' });
  expect(within(drawer).getByText('House b, Secret Lane')).toBeVisible();
  expect(within(drawer).getByText('PG · boys · Tadong, Gangtok')).toBeVisible();
  expect(within(drawer).getByText('₹6,500 to ₹8,200/mo')).toBeVisible();
  // The cover first, although it is not the first photo.
  expect(within(drawer).getByAltText('Bedroom')).toBeVisible();
  await user.click(within(drawer).getByRole('button', { name: 'Show photo: Front' }));
  expect(within(drawer).getByAltText('Front')).toBeVisible();
  await user.click(document.querySelector('.overlay')!);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(rowButton('Zest Stay')).toHaveFocus();
});

it('asks for the photo, rent and locality only of a row on the screen', async () => {
  const shown = new Map<Element, (visible: boolean) => void>();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(target: Element) {
        shown.set(target, (isIntersecting) => this.report([{ isIntersecting }]));
      }
      disconnect() {}
    },
  );
  open();
  await screen.findByText('Zest Stay');
  const details = () => api.mock.calls.filter(([path]) => /^\/admin\/properties\/\w+$/.test(path));
  act(() => shown.get(row('Zest Stay'))!(false));
  expect(details()).toHaveLength(0);
  act(() => shown.get(row('Zest Stay'))!(true));
  expect(await within(row('Zest Stay')).findByText('Tadong, Gangtok · PG')).toBeVisible();
  expect(row('Zest Stay')).toHaveTextContent('From ₹6,500/mo');
  expect(row('Zest Stay').querySelector('img')).toHaveAttribute(
    'src',
    'https://img.example/b-1.jpg',
  );
  expect(details()).toHaveLength(1);
});

it('offers only the decisions that the API accepts in each state', async () => {
  widen();
  listings.push(
    listing('f', 'Banned Owner House', 'pending_review', { owner_account_status: 'suspended' }),
    listing('g', 'Waiting House', 'changes_requested'),
    listing('h', 'Refused House', 'rejected'),
  );
  const user = open('?status=all');
  await screen.findByRole('table');
  const enabled = async (name: string) => {
    await user.click(row(name));
    await screen.findByRole('dialog', { name: `Review: ${name}` });
    return within(screen.getByRole('tabpanel', { name: 'Moderation' }))
      .queryAllByRole('button')
      .filter((button) => !(button as HTMLButtonElement).disabled)
      .map((button) => button.textContent);
  };
  expect(await enabled('Zest Stay')).toEqual(['Approve listing', 'Request changes', 'Reject']);
  expect(await enabled('Banned Owner House')).toEqual(['Request changes', 'Reject']);
  expect(await enabled('Waiting House')).toEqual(['Reject']);
  expect(await enabled('Ranipool Hub')).toEqual(['Request changes', 'Suspend listing']);
  expect(await enabled('Closed House')).toEqual(['Restore to changes requested']);
  expect(await enabled('Refused House')).toEqual([]);
  await user.click(screen.getByRole('tab', { name: 'Verified badge' }));
  expect(screen.getByText(/Only an approved listing can receive/)).toBeVisible();
});

it('approves once, and refreshes the list, every count and the shell', async () => {
  widen();
  const user = open();
  await user.type(await screen.findByLabelText(/Review notes/), 'Complete and accurate');
  await user.click(screen.getByRole('button', { name: 'Approve listing' }));
  api.mockClear();
  await user.dblClick(await screen.findByRole('button', { name: 'Confirm' }));
  expect(await screen.findByText('Listing status updated to "approved".')).toBeVisible();
  expect(patches()).toEqual([
    [
      '/admin/properties/a/moderation',
      expect.objectContaining({
        body: { action: 'approve', notes: 'Complete and accurate', expected_review_version: 2 },
      }),
    ],
  ]);
  expect(card(/^Pending review: 1\./)).toBeVisible();
  expect(card(/^Approved: 3\./)).toBeVisible();
  expect(screen.getByText('1 of 3 live listings')).toBeVisible();
  // The badges of the sidebar and the bell read the overview.
  expect(api.mock.calls.map(([path]) => path)).toContain('/admin/overview');
  expect(within(screen.getByRole('table')).queryByText('Himalayan Nest')).toBeNull();
});

it('removes the badge only with a reason, and shows what the API refuses', async () => {
  widen();
  const user = open('?status=approved&badge=verified');
  await user.click(await screen.findByRole('tab', { name: 'Verified badge' }));
  await user.click(screen.getByRole('button', { name: 'Remove Verified badge' }));
  expect(screen.getByRole('alert')).toHaveTextContent('at least 5 characters');
  await user.type(screen.getByLabelText(/Reason for removal/), 'Photos are out of date');
  await user.click(screen.getByRole('button', { name: 'Remove Verified badge' }));
  refuse = '/verification';
  await user.click(await screen.findByRole('button', { name: 'Confirm' }));
  expect(await screen.findByText('Not today.')).toBeVisible();
  expect(screen.getByLabelText(/Reason for removal/)).toHaveValue('Photos are out of date');

  refuse = null;
  await user.click(screen.getByRole('button', { name: 'Remove Verified badge' }));
  await user.click(await screen.findByRole('button', { name: 'Confirm' }));
  expect(await screen.findByText('Verified badge removed.')).toBeVisible();
  expect(patches().at(-1)![1]!.body).toEqual({
    ...{ action: 'remove', reason: 'Photos are out of date', expected_review_version: 2 },
  });
  expect(await screen.findByText('0 of 2 live listings')).toBeVisible();
});

it.each(['123456789012', '1234 5678 9012', '1234-5678-9012'])(
  'refuses a full Aadhaar number (%s) in every reason before sending',
  async (number) => {
    widen();
    const user = open('?status=approved&badge=verified');
    const warned = () => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Remove the 12-digit number.');
      expect(alert).not.toHaveTextContent(/1234|5678|9012/);
      expect(screen.queryByRole('dialog', { name: /Confirm action/ })).toBeNull();
    };
    const suspend = () => user.click(screen.getByRole('button', { name: 'Suspend listing' }));

    const notes = await screen.findByLabelText(/Review notes/);
    await user.type(notes, `Owner sent ${number}`);
    await suspend();
    warned();
    await user.clear(notes);
    await user.type(notes, 'Call +91 98320 12345 by 26-12-2026');
    const internal = screen.getByLabelText(/Internal note/);
    await user.type(internal, `ID ${number}`);
    await suspend();
    warned();

    await user.click(screen.getByRole('tab', { name: 'Verified badge' }));
    await user.type(screen.getByLabelText(/Reason for removal/), `Owner sent ${number}`);
    await user.click(screen.getByRole('button', { name: 'Remove Verified badge' }));
    warned();
    expect(patches()).toHaveLength(0);

    await user.click(screen.getByRole('tab', { name: /^Moderation/ }));
    await user.clear(screen.getByLabelText(/Internal note/));
    await suspend();
    await user.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]![1]!.body).toEqual({
      action: 'suspend',
      notes: 'Call +91 98320 12345 by 26-12-2026',
      expected_review_version: 2,
    });
  },
);

it('shows the owner by name and email, and finds a listing by the name of its owner', async () => {
  widen();
  listings[0]!.owner_name = 'Dawa Bhutia';
  listings[1]!.owner_name = null;
  const [named, unnamed] = [listings[0]!, listings[1]!];
  const user = open('?status=all');
  const table = await screen.findByRole('table');
  expect(within(table).getByText('Dawa Bhutia')).toHaveClass('truncate');
  expect(within(table).getByText(unnamed.owner_email)).toHaveAttribute(
    'title',
    unnamed.owner_email,
  );
  // A row without a name shows the address only; the review says that the name is missing.
  expect(within(table).queryByText('Name not provided')).toBeNull();
  await user.click(within(table).getByText(unnamed.owner_email));
  expect(await screen.findByText('Name not provided')).toBeVisible();
  await user.type(screen.getByLabelText(/^Filter this page by title/), 'bhutia');
  expect(within(table).queryByText(unnamed.owner_email)).toBeNull();
  await user.click(within(table).getByText('Dawa Bhutia'));
  const review = await screen.findByRole('dialog', { name: `Review: ${named.name}` });
  expect(within(review).getByText('Dawa Bhutia')).toBeVisible();
  expect(within(review).getByRole('button', { name: 'Copy email' })).toHaveAccessibleDescription(
    named.owner_email,
  );
});
