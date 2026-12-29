import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/api-client';
import { outboxHealth } from '../lib/admin-console';
import { AdminLayout } from './AdminLayout';

const api = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api-client')>()),
  apiClient: (path: string) => api(path),
}));
const auth = {
  user: { id: 'admin-1', role: 'admin', email: 'dawa@example.test' },
  refreshSession: vi.fn(),
  logout: vi.fn(),
};
vi.mock('../lib/auth-store', () => ({ useOptionalAuth: () => auth }));

const TARGET = '22222222-2222-4222-8222-222222222222';
const counts = {
  pending_hosts: 8,
  pending_listings: 1,
  open_reports: 0,
  visits_this_week: 0,
  live_listings: 5,
  failed_emails: 2,
};
const email = {
  counts: { queued: 0, sending: 0, accepted_by_provider: 0, delivered: 9, failed: 2 },
  delivered_24h: 0,
  failed_24h: 0,
  oldest_queued_at: null,
  stale_queued: 0,
  hourly_sends: [],
};
let overview: unknown;
let summary: typeof email;

function Where() {
  const { pathname, state } = useLocation();
  return <output data-testid="where">{`${pathname} ${JSON.stringify(state)}`}</output>;
}
function open(path = '/admin') {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin" element={<AdminLayout />}>
            <Route path="*" element={<Where />} />
            <Route index element={<Where />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const sidebar = () => within(document.querySelector<HTMLElement>('.admin-sidebar')!);
const banner = () => within(screen.getByRole('banner'));
const where = () => screen.getByTestId('where').textContent;
const search = () => screen.getByRole('combobox', { name: 'Search the Admin console' });

beforeEach(() => {
  localStorage.clear();
  overview = { environment: 'staging', counts };
  summary = email;
  api.mockReset().mockImplementation((path) => {
    if (path === '/admin/overview')
      return overview instanceof Error ? Promise.reject(overview) : Promise.resolve(overview);
    return Promise.resolve({ items: [], summary });
  });
  auth.refreshSession.mockReset();
  auth.logout.mockReset();
});
afterEach(() => vi.restoreAllMocks());

it('shows only counts that the API returned', async () => {
  open();
  await waitFor(() =>
    expect(sidebar().getByRole('link', { name: 'Hosts' })).toHaveAccessibleDescription('8 waiting'),
  );
  expect(sidebar().getByRole('link', { name: 'Listings' })).toHaveAccessibleDescription(
    '1 waiting',
  );
  // Zero has no badge, and the API has no count of locations.
  for (const name of ['Reports', 'Locations'])
    expect(sidebar().getByRole('link', { name })).not.toHaveAccessibleDescription();
  await userEvent.click(banner().getByRole('button', { name: 'Needs attention: 11' }));
  const items = banner().getAllByRole('link', { name: /waiting for review|email$|emails$/ });
  expect(items.map((item) => [item.textContent, item.getAttribute('href')])).toEqual([
    ['8hosts waiting for review', '/admin/hosts'],
    ['1listing waiting for review', '/admin/properties'],
    ['2failed emails', '/admin/email-status'],
  ]);
  await userEvent.keyboard('{Escape}');
  expect(banner().getByRole('button', { name: 'Needs attention: 11' })).toHaveFocus();
});

it('claims nothing when the API cannot be read', async () => {
  overview = new ApiError(403, 'MFA_REQUIRED', 'MFA required');
  open();
  await waitFor(() => expect(auth.refreshSession).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: /^Needs attention/ })).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/Staging|Live|Local/);
});

it.each([
  ['development', 'Local · IST'],
  ['staging', 'Staging · IST'],
  ['production', 'Live · IST'],
])('names the environment %s from the API', async (environment, label) => {
  overview = { environment, counts };
  open();
  expect(await sidebar().findByText(label)).toBeVisible();
});

it('describes the outbox, and never the worker', () => {
  const health = (changes: object) => outboxHealth({ ...email, ...changes });
  const waiting = { ...email.counts, queued: 3, sending: 1 };
  expect(health({})).toMatchObject({ tone: 'ok', label: 'Healthy' });
  expect(health({ counts: waiting })).toMatchObject({ tone: 'info', label: '4 queued' });
  expect(health({ counts: waiting, stale_queued: 3 })).toMatchObject({
    tone: 'warn',
    label: '3 delayed',
  });
  expect(health({ failed_24h: 2, stale_queued: 3 })).toMatchObject({
    tone: 'error',
    label: '2 failed',
  });
  expect(outboxHealth(null)).toMatchObject({ tone: 'off', label: 'Unknown' });
});

it.each([{ metaKey: true }, { ctrlKey: true }])('searches after %j+K', async (modifier) => {
  open();
  const key = modifier.metaKey ? '{Meta>}k{/Meta}' : '{Control>}k{/Control}';
  await userEvent.keyboard(key);
  expect(search()).toHaveFocus();
  await userEvent.keyboard('repo{Enter}');
  expect(where()).toBe('/admin/reports null');
  await userEvent.keyboard(`${key}recovery code used{Enter}`);
  expect(where()).toBe('/admin/audit {"audit":{"action":"admin_recovery_code_used"}}');
  await userEvent.keyboard(`${key}${TARGET}{Enter}`);
  // The ID is not part of the address.
  expect(where()).toBe(`/admin/audit {"audit":{"target_id":"${TARGET}"}}`);
  await userEvent.keyboard(`${key}tenant events{Enter}`);
  expect(where()).toBe('/admin/audit {"audit":{"actor_role":"tenant"}}');
});

it('moves through the results, and says when nothing matches', async () => {
  open();
  await userEvent.click(search());
  await userEvent.keyboard('{ArrowDown}');
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Hosts');
  await userEvent.keyboard('{ArrowUp}{ArrowUp}');
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Audit log');
  await userEvent.type(search(), 'someone@example.com');
  expect(screen.getByText(/No page or action matches/)).toBeVisible();
  await userEvent.keyboard('{Enter}');
  expect(where()).toBe('/admin null');
  await userEvent.keyboard('{Escape}{Escape}');
  expect(search()).toHaveValue('');
});

it('collapses the sidebar, keeps its names, and remembers the choice', async () => {
  open('/admin/audit');
  expect(banner().getByText('Append-only')).toBeVisible();
  expect(sidebar().getByRole('link', { name: 'Audit log' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await userEvent.click(sidebar().getByRole('button', { name: 'Collapse sidebar' }));
  expect(sidebar().getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(sidebar().getByRole('link', { name: 'Audit log' })).toHaveAttribute('title', 'Audit log');
  expect({ ...localStorage }).toEqual({ 'dormiostay-admin-sidebar-collapsed': '1' });
});

it('refreshes on demand and signs out', async () => {
  open();
  await sidebar().findByText('Staging · IST');
  overview = { environment: 'staging', counts: { ...counts, pending_hosts: 9 } };
  await userEvent.click(banner().getByRole('button', { name: 'Refresh data' }));
  expect(await banner().findByRole('button', { name: 'Needs attention: 12' })).toBeVisible();
  await userEvent.click(banner().getByRole('button', { name: 'Sign out' }));
  expect(auth.logout).toHaveBeenCalledOnce();
});

it('says when the search shows only some of the matching actions', async () => {
  open();
  const options = () => screen.getAllByRole('option', { name: /Audit log$/ });
  await userEvent.type(search(), 'property');
  expect(options()).toHaveLength(6);
  expect(screen.getByText(/^Showing 6 of 13 matching actions/)).toBeVisible();
  await userEvent.clear(search());
  await userEvent.type(search(), 'suspended');
  expect(options().length).toBeLessThanOrEqual(6);
  expect(screen.queryByText(/matching actions/)).not.toBeInTheDocument();
});
