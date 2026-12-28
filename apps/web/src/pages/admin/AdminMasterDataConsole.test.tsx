import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import type { MasterItem } from './master-data';
import { AdminMasterDataPage } from './AdminMasterDataPage';

type Init = { method?: string; body?: Record<string, unknown> } | undefined;
const api = vi.fn<(path: string, init?: Init) => Promise<unknown>>();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string, init?: Init) => api(path, init),
}));
vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({ user: { id: 'admin-1', role: 'admin' }, refreshSession: vi.fn() }),
}));

const place = (
  id: string,
  name: string,
  type: NonNullable<MasterItem['type']>,
  parent_id: string | null,
  changes: Partial<MasterItem> = {},
): MasterItem => ({
  ...{ id, name, type, parent_id, display_order: 1, aliases: [], is_active: true },
  ...{ latitude: null, longitude: null, created_at: '2026-01-01T00:00:00Z' },
  ...changes,
});
let data: Record<string, MasterItem[]>;
let refuse: { path: RegExp; error: Error } | null;

async function respond(path: string, init?: Init): Promise<unknown> {
  if (refuse?.path.test(`${init?.method ?? 'GET'} ${path}`)) throw refuse.error;
  const [, , kind, id] = path.split('/');
  const list = data[kind!]!;
  if (init?.method === 'POST') {
    const added = { id: 'added', created_at: '2026-12-28T00:00:00Z', ...init.body } as MasterItem;
    list.push(added);
    return added;
  }
  if (init?.method === 'PATCH')
    return Object.assign(
      list.find((item) => item.id === id)!,
      init.body,
    );
  return { items: list.map((item) => ({ ...item })) };
}

const Where = () => <output data-testid="where">{useLocation().search}</output>;
function open(search = '') {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/admin/locations${search}`]}>
        <AdminMasterDataPage />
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
const names = () =>
  within(screen.getByRole('table', { hidden: true }))
    .getAllByRole('button', { name: /^Edit /, hidden: true })
    .map((button) => button.getAttribute('aria-label')!.slice(5));
const edit = (name: string) =>
  within(screen.getByRole('table', { hidden: true })).getByRole('button', {
    name: `Edit ${name}`,
    hidden: true,
  });
const card = (name: RegExp) =>
  within(screen.getByRole('list', { name: 'Master data summary' })).getByRole('button', { name });
const tab = (name: string) =>
  within(screen.getByRole('group', { name: 'Master data catalogues' })).getByRole('button', {
    name,
  });
const where = () => screen.getByTestId('where').textContent;
const choose = async (user: UserEvent, box: string, option: string) => {
  await user.click(screen.getByRole('combobox', { name: box }));
  await user.click(screen.getByRole('option', { name: option }));
};
const writes = () => api.mock.calls.filter(([, init]) => init?.method);

beforeEach(() => {
  refuse = null;
  data = {
    locations: [
      place('sichey', 'Sichey', 'neighbourhood', 'gangtok', {
        ...{ display_order: 2, created_at: '2026-03-01T00:00:00Z' },
      }),
      place('india', 'India', 'country', null),
      place('gangtok', 'Gangtok', 'city', 'sikkim', { aliases: ['Gangtok Central'] }),
      place('tadong', 'Tadong', 'neighbourhood', 'gangtok', { aliases: ['5th Mile'] }),
      place('sikkim', 'Sikkim', 'state', 'india'),
      place('old', 'Old Bazaar', 'neighbourhood', 'gangtok', {
        ...{ display_order: 3, is_active: false },
      }),
    ],
    institutions: [
      { ...place('icfai', 'ICFAI', 'city', null), location_id: 'tadong' },
      { ...place('smu', 'SMU', 'city', null), location_id: 'gangtok' },
    ],
    amenities: Array.from({ length: 12 }, (_, i) => ({
      ...{ id: `am-${i}`, name: `Amenity ${String(i).padStart(2, '0')}`, icon: 'wifi' },
      ...{ is_active: true, created_at: new Date().toISOString() },
    })),
    'property-categories': [
      { id: 'pg', name: 'PG', is_active: true, created_at: '2026-01-01T00:00:00Z' },
      { id: 'flat', name: 'Flat', is_active: false, created_at: '2026-01-02T00:00:00Z' },
    ],
  };
  api.mockReset();
  api.mockImplementation(respond);
});
afterEach(() => vi.unstubAllGlobals());

it('counts from the lists, and switches the tab by card and tab in the URL', async () => {
  const user = open();
  await waitFor(() => expect(card(/^Locations: 6\./)).toHaveAttribute('aria-pressed', 'true'));
  expect(screen.getByText('5 active · 4 levels')).toBeVisible();
  expect(screen.getByText('2 active · 2 locations')).toBeVisible();
  expect(tab('Amenities')).toHaveAccessibleDescription('12');
  await user.click(card(/^Property Categories: 2\./));
  expect(where()).toBe('?tab=categories');
  expect(names()).toEqual(['Flat', 'PG']);
  expect(screen.getByRole('button', { name: 'Add category' })).toBeVisible();
  await user.click(tab('Institutions'));
  expect(where()).toBe('?tab=institutions');
  expect(names()).toEqual(['ICFAI', 'SMU']);
});

it('shows the exact numbers at the pointer and leaves the captions alone', async () => {
  const user = open();
  await waitFor(() => expect(card(/^Locations: 6\./)).toBeVisible());
  for (const [name, i, expected] of [
    [/^Locations/, 3, 'Neighbourhood · 3 (50%)'],
    [/^Institutions/, 0, 'Tadong · 1 (50%)'],
    [/^Amenities/, 5, /^Added in .* · 12 \(100%\)/],
    [/^Property Categories/, 1, 'Inactive · 1 (50%)'],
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

it('draws one bar for each location, also when two have the same name', async () => {
  data.locations!.push(place('tadong-2', 'Tadong', 'neighbourhood', 'sikkim'));
  data.institutions![1]!.location_id = 'tadong-2';
  const user = open();
  await waitFor(() => expect(card(/^Institutions: 2\./)).toBeVisible());
  await user.click(card(/^Amenities/));
  const bars = () =>
    card(/^Institutions/)
      .closest('li')!
      .querySelectorAll('[data-mark]');
  await waitFor(() => expect(bars()).toHaveLength(2));
});

it('sorts and filters every entry, and keeps both in the URL', async () => {
  const user = open('?sort=bogus');
  await screen.findByRole('table');
  // Display order follows the hierarchy.
  const hierarchy = ['India', 'Sikkim', 'Gangtok', 'Tadong', 'Sichey', 'Old Bazaar'];
  expect(names()).toEqual(hierarchy);
  await choose(user, 'Sort by', 'Newest first');
  expect(where()).toBe('?sort=newest');
  expect(names()[0]).toBe('Sichey');
  await choose(user, 'Sort by', 'Name (A–Z)');
  expect(names().slice(0, 2)).toEqual(['Gangtok', 'India']);
  await choose(user, 'Sort by', 'Display order');
  expect(where()).toBe('');

  await choose(user, 'Filter by type', 'Neighbourhood');
  await choose(user, 'Filter by status', 'Inactive');
  expect(where()).toBe('?type=neighbourhood&status=inactive');
  expect(names()).toEqual(['Old Bazaar']);
  // In the tree a match keeps the locations above it.
  await user.click(screen.getByRole('button', { name: 'Tree' }));
  expect(names()).toEqual(['India', 'Sikkim', 'Gangtok', 'Old Bazaar']);
  await user.type(screen.getByLabelText(/^Search by name/), 'zzz');
  expect(screen.getByText('No locations found')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Show all' }));
  expect(where()).toBe('?view=tree');
  expect(names()).toEqual(hierarchy);
  await user.type(screen.getByLabelText(/^Search by name/), '5th mile');
  expect(names()).toEqual(['India', 'Sikkim', 'Gangtok', 'Tadong']);
});

it('pages, and a new sort starts at page 1; entries without an order cannot be sorted by it', async () => {
  const user = open('?tab=amenities&sort=order');
  await screen.findByText(/^Page 1 of 2 \(12 total\)/);
  expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveTextContent('Name (A–Z)');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(names()).toEqual(['Amenity 10', 'Amenity 11']);
  await user.click(screen.getByRole('combobox', { name: 'Sort by' }));
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    'Name (A–Z)',
    'Oldest first',
    'Newest first',
  ]);
  await user.click(screen.getByRole('option', { name: 'Newest first' }));
  expect(screen.getByText(/^Page 1 of 2/)).toBeVisible();
});

it('opens the first row beside the list, follows the keyboard and protects unsaved changes', async () => {
  widen();
  const user = open();
  await screen.findByRole('dialog', { name: 'Edit: India' });
  edit('India').focus();
  await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
  await screen.findByRole('dialog', { name: 'Edit: Tadong' });
  expect(screen.getByRole('list', { name: 'Place in the hierarchy' })).toHaveTextContent(
    'IndiaSikkimGangtokTadong',
  );
  await user.keyboard('{Enter}');
  expect(screen.getByRole('dialog')).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.type(screen.getByLabelText('Name'), ' Upper');

  await user.click(edit('Gangtok'));
  await user.click(
    within(screen.getByRole('dialog', { name: 'Discard your changes?' })).getByRole('button', {
      name: 'Keep editing',
    }),
  );
  expect(screen.getByLabelText('Name')).toHaveValue('Tadong Upper');
  await user.click(screen.getByRole('button', { name: 'Add location' }));
  await user.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(await screen.findByRole('dialog', { name: 'New location' })).toBeVisible();
  expect(screen.getByLabelText('Name')).toHaveValue('');
  await user.click(screen.getByRole('button', { name: 'Close edit' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(edit('Tadong'));
  expect(screen.getByLabelText('Name')).toHaveValue('Tadong');
  expect(writes()).toHaveLength(0);
});

it('saves only what changed and refreshes the lists', async () => {
  widen();
  const user = open();
  await screen.findByRole('table');
  await user.click(edit('Tadong'));
  await user.click(screen.getByRole('button', { name: 'Remove alias 5th Mile' }));
  await user.type(screen.getByLabelText('Aliases'), 'Near Campus, near campus,Mile 5');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Changes saved.')).toBeVisible();
  expect(writes()).toEqual([
    ['/admin/locations/tadong', { method: 'PATCH', body: { aliases: ['Near Campus', 'Mile 5'] } }],
  ]);
  expect(within(screen.getByRole('table')).getByText('Near Campus, Mile 5')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

it('creates an entry, offers only higher levels as its parent, and shows it', async () => {
  widen();
  const user = open();
  await user.click(await screen.findByRole('button', { name: 'Add location' }));
  await user.click(screen.getByRole('button', { name: 'Create location' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Name is required.');
  expect(screen.getByLabelText('Name')).toHaveFocus();
  await user.type(screen.getByLabelText('Name'), 'Namchi');
  await user.click(screen.getByLabelText('Parent location'));
  await user.click(screen.getByRole('option', { name: 'Gangtok (City)' }));
  await user.click(screen.getByLabelText('Type'));
  await user.click(screen.getByRole('option', { name: 'City' }));
  // A city cannot be inside a city, so that parent was dropped.
  expect(screen.getByLabelText('Parent location')).toHaveTextContent('None (top level)');
  await user.click(screen.getByLabelText('Parent location'));
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    'None (top level)',
    'Sikkim (State)',
    'India (Country)',
  ]);
  await user.click(screen.getByRole('option', { name: 'Sikkim (State)' }));
  await user.dblClick(screen.getByRole('button', { name: 'Create location' }));
  expect(await screen.findByText('Namchi was created.')).toBeVisible();
  expect(writes()).toHaveLength(1);
  expect(writes()[0]![1]!.body).toMatchObject({
    name: 'Namchi',
    type: 'city',
    parent_id: 'sikkim',
  });
  expect(screen.getByRole('dialog', { name: 'Edit: Namchi' })).toBeVisible();
  expect(card(/^Locations: 7\./)).toBeVisible();
  expect(tab('Locations')).toHaveAccessibleDescription('7');
});

it('warns about what is below a location, and changes only its status', async () => {
  widen();
  const user = open();
  await screen.findByRole('table');
  await user.click(screen.getByRole('button', { name: 'Deactivate Gangtok' }));
  const question = await screen.findByRole('group', { name: 'Deactivate Gangtok?' });
  expect(question).toHaveFocus();
  expect(question).toHaveTextContent(
    'It has 2 active locations directly below it and 1 active institution in it.',
  );
  await user.click(within(question).getByRole('button', { name: 'Back' }));
  expect(writes()).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Deactivate' }));
  await user.click(screen.getByRole('button', { name: 'Confirm deactivation' }));
  expect(await screen.findByText('Gangtok was deactivated.')).toBeVisible();
  expect(writes()[0]![1]!.body).toEqual({ is_active: false });
  expect(screen.getByText('4 active · 4 levels')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Reactivate' }));
  await user.click(screen.getByRole('button', { name: 'Confirm reactivation' }));
  expect(await screen.findByText('Gangtok was reactivated.')).toBeVisible();
});

it('shows what the API refuses and keeps the form', async () => {
  widen();
  refuse = {
    path: /^PATCH/,
    error: new ApiError(409, 'DUPLICATE_LOCATION', 'A location with this name already exists.'),
  };
  const user = open();
  await screen.findByRole('table');
  await user.click(edit('Sichey'));
  await user.clear(screen.getByLabelText('Name'));
  await user.type(screen.getByLabelText('Name'), 'Tadong');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
  expect(screen.getByLabelText('Name')).toHaveValue('Tadong');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
});

it('uses a drawer on a small screen and returns the focus', async () => {
  const user = open('?tab=institutions');
  await screen.findByRole('table');
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(edit('ICFAI'));
  const drawer = await screen.findByRole('dialog', { name: 'Edit: ICFAI' });
  // The first Escape closes the open list only.
  await user.click(within(drawer).getByLabelText('Location'));
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(drawer).toBeVisible();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(edit('ICFAI')).toHaveFocus();

  await user.click(screen.getByRole('button', { name: 'Add institution' }));
  await user.type(await screen.findByLabelText('Name'), 'NIT');
  await user.click(screen.getByRole('button', { name: 'Create institution' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a location.');
  await user.click(document.querySelector('.overlay')!);
  await user.click(await screen.findByRole('button', { name: 'Discard changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('offers the first entry of an empty list, and keeps the page when one list fails', async () => {
  data['property-categories'] = [];
  refuse = { path: /^GET \/admin\/amenities/, error: new ApiError(500, 'INTERNAL', 'Not today.') };
  const user = open('?tab=categories');
  expect(await screen.findByText('No categories yet')).toBeVisible();
  expect(await screen.findByText(/Could not load every list/)).toBeVisible();
  expect(card(/^Amenities: not available/)).toBeVisible();
  await user.click(screen.getAllByRole('button', { name: 'Add category' })[1]!);
  expect(await screen.findByRole('dialog', { name: 'New category' })).toBeVisible();
});
