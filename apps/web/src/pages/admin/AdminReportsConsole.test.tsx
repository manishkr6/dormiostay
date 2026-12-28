import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import type { AdminReportDetail, ReportStatus } from '../../lib/reports-api';
import { AdminReportsPage } from './AdminReportsPage';

type Init = { method?: string; body?: Record<string, unknown> } | undefined;
const api = vi.fn<(path: string, init?: Init) => Promise<unknown>>();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string, init?: Init) => api(path, init),
}));
vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({ user: { id: 'admin-1', role: 'admin' }, refreshSession: vi.fn() }),
}));

const NOTE = 'Checked with both sides';
function about(
  id: string,
  label: string,
  status: ReportStatus,
  changes: Partial<AdminReportDetail> = {},
): AdminReportDetail {
  const at = '2026-12-25T04:45:00Z';
  return {
    ...{ id, status, target_type: 'listing', target_id: `target-${id}`, target_label: label },
    ...{ reason: 'inaccurate_details', review_version: 3, details: `What happened at ${label}` },
    ...{ reporter_email: `${id}@example.test`, reporter_role: 'tenant', reporter_id: `t-${id}` },
    ...{ created_at: at, updated_at: at, visit_id: null, other_open_reports: 0, history: [] },
    listing: {
      ...{ property_id: `target-${id}`, name: label, slug: `slug-${id}`, status: 'approved' },
      ...{ review_version: 7, owner_id: 'o', owner_email: 'owner@example.test' },
      owner_account_status: 'active',
    },
    user: null,
    ...changes,
  };
}
const person = (role: string, account_status = 'active'): Partial<AdminReportDetail> => ({
  ...{ target_type: 'user', reason: 'harassment', listing: null },
  user: { user_id: 'u9', email: 'karma@example.test', full_name: 'Karma', role, account_status },
});

let reports: AdminReportDetail[];
let refuse: RegExp | null;
const OPEN = ['pending', 'under_investigation', 'action_required'];
const NEXT: Record<string, ReportStatus> = {
  ...{ investigate: 'under_investigation', require_action: 'action_required' },
  ...{ resolve: 'resolved', dismiss: 'dismissed', hide_listing: 'resolved' },
  suspend_user: 'resolved',
};

async function respond(path: string, init?: Init): Promise<unknown> {
  if (refuse?.test(path)) throw new ApiError(500, 'INTERNAL', 'Not today.');
  const url = new URL(path, 'https://api.example');
  if (url.pathname === '/admin/reports') {
    const [status, target] = ['status', 'target_type'].map((key) => url.searchParams.get(key));
    const found = reports.filter(
      (item) =>
        (!status || (status === 'open' ? OPEN.includes(item.status) : item.status === status)) &&
        (!target || item.target_type === target),
    );
    const size = Number(url.searchParams.get('page_size'));
    return { items: found.slice(0, size), total: found.length, page: 1, page_size: size };
  }
  const found = reports.find((item) => url.pathname === `/admin/reports/${item.id}`);
  if (!found) throw new Error(`Unexpected call: ${path}`);
  if (init?.method === 'PATCH') {
    found.status = NEXT[String(init.body?.action)]!;
    found.review_version += 1;
  }
  return { ...found };
}

const Where = () => <output data-testid="where">{useLocation().search}</output>;
let client: QueryClient;
function open(search = '') {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/admin/reports${search}`]}>
        <AdminReportsPage />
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
const row = (name: string) =>
  within(screen.getByRole('table', { hidden: true }))
    .getByText(name)
    .closest('tr')!;
const rowButton = (name: string) => within(row(name)).getByRole('button', { hidden: true });
const card = (name: RegExp) =>
  within(screen.getByRole('list', { name: 'Report summary' })).getByRole('button', { name });
const tab = (name: string) =>
  within(screen.getByRole('group', { name: 'Report status filter' })).getByRole('button', { name });
const where = () => screen.getByTestId('where').textContent;
const patches = () => api.mock.calls.filter(([, init]) => init?.method === 'PATCH');

beforeEach(() => {
  refuse = null;
  reports = [
    about('a', 'Himalayan Nest', 'pending'),
    about('b', 'Karma', 'pending', person('owner')),
    about('c', 'Zest Stay', 'under_investigation'),
    about('d', 'Deorali House', 'resolved'),
    about('e', 'Ranipool Hub', 'dismissed'),
  ];
  api.mockReset();
  api.mockImplementation(respond);
});
afterEach(() => vi.unstubAllGlobals());

it('counts from the API, and filters by card, tab and target in the URL', async () => {
  const user = open();
  await waitFor(() => expect(card(/^Total reports: 5\./)).toBeVisible());
  expect(card(/^Open reports: 3\./)).toBeVisible();
  expect(screen.getByText('2 pending · 1 investigating · 0 action req.')).toBeVisible();
  expect(card(/^Resolved: 1\./)).toBeVisible();
  expect(card(/^Dismissed: 1\./)).toBeVisible();
  expect(tab('Pending')).toHaveAttribute('aria-pressed', 'true');
  expect(tab('Pending')).toHaveAccessibleDescription('2');

  await user.click(card(/^Open reports/));
  expect(where()).toBe('?status=open');
  expect(card(/^Open reports/)).toHaveAttribute('aria-pressed', 'true');
  expect(await screen.findByText('Zest Stay')).toBeVisible();

  // The target is a filter of the API. The tabs follow it; the cards cover every report.
  await user.selectOptions(screen.getByLabelText('Target'), 'user');
  expect(where()).toBe('?status=open&target=user');
  await waitFor(() => expect(tab('All')).toHaveAccessibleDescription('1'));
  expect(card(/^Total reports: 5\./)).toBeVisible();
  expect(screen.queryByText('Zest Stay')).toBeNull();
  await user.click(card(/^Dismissed/));
  expect(where()).toBe('?status=dismissed');

  await user.click(tab('All'));
  await user.type(await screen.findByLabelText(/^Filter this page by reason/), 'harass');
  expect(row('Karma')).toBeVisible();
  expect(screen.queryByText('Zest Stay')).toBeNull();
});

it('shows the exact numbers at the pointer and leaves the captions alone', async () => {
  const user = open();
  await waitFor(() => expect(card(/^Total reports: 5\./)).toBeVisible());
  for (const [name, i, expected] of [
    [/^Total reports/, 0, 'Pending · 2 (40%)'],
    [/^Open reports/, 1, 'Investigating · 1 (20%)'],
    [/^Resolved/, 1, 'Not resolved · 4 (80%)'],
    [/^Dismissed/, 3, 'Dismissed · 1 (20%)'],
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

it('keeps the list usable when the counts fail, and offers every report when none match', async () => {
  refuse = /page_size=1(&|$)/;
  const user = open('?status=action_required&target=listing');
  expect(await screen.findByText('No reports here')).toBeVisible();
  expect(await screen.findByText(/Could not load every count/)).toBeVisible();
  expect(card(/^Total reports: not available/)).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Show all' }));
  expect(where()).toBe('?status=all');
  expect(await screen.findByText('Ranipool Hub')).toBeVisible();
});

it('opens the oldest report beside the list and follows the keyboard', async () => {
  widen();
  const user = open();
  await screen.findByRole('region', { name: 'Report details' });
  expect(rowButton('Himalayan Nest')).toHaveTextContent('Reviewing');
  await user.type(screen.getByLabelText(/Internal note/), 'Half a note');
  rowButton('Himalayan Nest').focus();
  await user.keyboard('{ArrowDown}');
  await screen.findByRole('dialog', { name: 'Review: Harassment or abuse' });
  expect(rowButton('Karma')).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('dialog')).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(rowButton('Karma')).toHaveFocus();
  await user.click(row('Himalayan Nest'));
  expect(await screen.findByLabelText(/Internal note/)).toHaveValue('Half a note');
});

it('opens a drawer on a small screen, links to the target and returns the focus', async () => {
  const user = open('?status=all');
  await screen.findByText('Karma');
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(row('Himalayan Nest'));
  let drawer = await screen.findByRole('dialog', { name: /^Review: Details or photos/ });
  expect(await within(drawer).findByText('What happened at Himalayan Nest')).toBeVisible();
  expect(within(drawer).getByText(/does not hide this listing or suspend the owner/)).toBeVisible();
  expect(within(drawer).getByRole('link', { name: 'Open in Listings' })).toHaveAttribute(
    'href',
    '/admin/properties?status=approved',
  );
  expect(within(drawer).getByRole('link', { name: 'Student view' })).toHaveAttribute(
    'href',
    '/property/slug-a?preview=true',
  );
  await user.click(document.querySelector('.overlay')!);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(rowButton('Himalayan Nest')).toHaveFocus();

  await user.click(row('Karma'));
  drawer = await screen.findByRole('dialog', { name: 'Review: Harassment or abuse' });
  expect(await within(drawer).findByRole('link', { name: 'Open Hosts' })).toBeVisible();
  await user.keyboard('{Escape}');
  expect(rowButton('Karma')).toHaveFocus();
});

it('offers only the actions that the API accepts in each state', async () => {
  widen();
  reports.push(
    about('f', 'Urgent House', 'action_required'),
    about('g', 'Tenant Tashi', 'pending', person('tenant', 'suspended')),
  );
  const hidden = about('h', 'Hidden House', 'resolved');
  hidden.listing!.status = 'suspended';
  reports.push(hidden, about('i', 'Closed Karma', 'dismissed', person('owner')));
  const user = open('?status=all');
  await screen.findByRole('table');
  const offered = async (name: string) => {
    await user.click(row(name));
    const details = await screen.findByRole('region', { name: 'Report details' });
    await within(details).findByText(`What happened at ${name}`);
    const lists: (string | null)[][] = [];
    for (const label of ['Decision', /action$/]) {
      await user.click(screen.getByRole('tab', { name: label }));
      const panel = screen.getByRole('tabpanel', { name: label });
      lists.push(
        within(panel)
          .queryAllByRole('button')
          .map((button) => button.textContent),
      );
    }
    return lists;
  };
  const start = ['Start investigation', 'Mark action required', 'Resolve', 'Dismiss'];
  expect(await offered('Himalayan Nest')).toEqual([start, ['Hide listing and resolve']]);
  expect(await offered('Karma')).toEqual([start, ['Suspend account and resolve']]);
  expect(await offered('Zest Stay')).toEqual([start.slice(1), ['Hide listing and resolve']]);
  expect(await offered('Urgent House')).toEqual([start.slice(2), ['Hide listing and resolve']]);
  expect(await offered('Tenant Tashi')).toEqual([start, ['Reactivate account']]);
  expect(await offered('Deorali House')).toEqual([[], []]);
  expect(await offered('Hidden House')).toEqual([[], ['Restore to changes requested']]);
  expect(await offered('Closed Karma')).toEqual([[], ['Suspend account']]);
});

it.each([
  ['Start investigation', 'investigate', /^Investigation started/, /^Open reports: 3\./],
  ['Mark action required', 'require_action', /marked as action required/, /^Open reports: 3\./],
  ['Resolve', 'resolve', /^Report resolved/, /^Resolved: 2\./],
  ['Dismiss', 'dismiss', /^Report dismissed/, /^Dismissed: 2\./],
])('%s is sent once and refreshes the list, the counts and the shell', async (...expected) => {
  const [label, action, message, figure] = expected;
  widen();
  const user = open();
  await user.type(await screen.findByLabelText(/Internal note/), NOTE);
  const refreshed = vi.spyOn(client, 'invalidateQueries');
  await user.click(screen.getByRole('button', { name: label }));
  await user.dblClick(await screen.findByRole('button', { name: 'Confirm' }));
  expect(await screen.findByText(message)).toBeVisible();
  expect(patches()).toEqual([
    [
      '/admin/reports/a',
      { method: 'PATCH', body: { action, expected_version: 3, internal_note: NOTE } },
    ],
  ]);
  expect(card(figure)).toBeVisible();
  expect(tab('Pending')).toHaveAccessibleDescription('1');
  expect(within(screen.getByRole('table')).queryByText('Himalayan Nest')).toBeNull();
  // The badge of the sidebar and the bell read the overview.
  expect(refreshed).toHaveBeenCalledWith({ queryKey: ['admin', 'admin-1', 'overview'] });
});

it('shows what the API refuses and keeps the note', async () => {
  widen();
  const user = open();
  await user.type(await screen.findByLabelText(/Internal note/), NOTE);
  refuse = /^\/admin\/reports\/a$/;
  await user.click(screen.getByRole('button', { name: 'Resolve' }));
  await user.click(await screen.findByRole('button', { name: 'Confirm' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Not today.');
  expect(screen.getByLabelText(/Internal note/)).toHaveValue(NOTE);
  expect(screen.getByRole('button', { name: 'Resolve' })).toBeEnabled();
});

it('shows the name above a one-line email, and copies the whole address', async () => {
  widen();
  const long = 'wangdue.dorjee.bartshampa.kazi@example.com';
  reports = [
    about('n1', 'Lakeside Rooms', 'pending', { reporter_name: 'Pema Lhamo' }),
    about('n2', long, 'pending', {
      ...person('owner'),
      reporter_name: null,
      user: {
        ...{ user_id: 'u9', email: long, full_name: null },
        ...{ role: 'owner', account_status: 'active' },
      },
    }),
  ];
  reports[0]!.listing!.owner_name = 'Dawa Bhutia';
  const user = open();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText');
  const details = await screen.findByRole('region', { name: 'Report details' });
  const row = (label: string) => within(details).getByText(label).parentElement!;
  expect(row('Owner')).toHaveTextContent(/Dawa Bhutia.*owner@example\.test.*Account: active/);
  expect(row('Reporter')).toHaveTextContent(/Pema Lhamo.*n1@example\.test.*tenant/);
  expect(within(screen.getByRole('table')).getAllByText('Pema Lhamo').length).toBeGreaterThan(0);

  await user.click(screen.getByRole('button', { name: `Review report about ${long}` }));
  const target = (await screen.findByText('Open Hosts')).closest('dd')!;
  expect(target).toHaveTextContent('Name not provided');
  expect(within(target).getByText(long)).toHaveAttribute('title', long);
  expect(within(target).getByText(long)).toHaveClass('truncate');
  const copy = within(target).getByRole('button', { name: 'Copy email' });
  expect(copy).toHaveAccessibleDescription(long);
  await user.click(copy);
  expect(writeText).toHaveBeenLastCalledWith(long);
  expect(copy).toHaveTextContent('Copied');
  await waitFor(() => expect(copy).not.toHaveTextContent('Copied'), { timeout: 3000 });

  // Without clipboard access the whole address is shown, so that it can be selected.
  writeText.mockRejectedValue(new Error('denied'));
  await user.click(copy);
  expect(await within(target).findByText(/^Could not copy/)).toBeInTheDocument();
  expect(within(target).getByText(long)).not.toHaveClass('truncate');
});
