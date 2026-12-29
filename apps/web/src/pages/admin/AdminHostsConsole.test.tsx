import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminLayout } from '../../layouts/AdminLayout';
import { ApiError } from '../../lib/api-client';
import type { AdminHostApplicationDetail } from '../../lib/admin-hosts-api';
import type { HostApplicationStatus } from '../../lib/host-application-api';
import { AdminHostsPage } from './AdminHostsPage';

type Call = { method?: string; body?: Record<string, unknown> };
const api = vi.fn<(path: string, init?: Call) => Promise<unknown>>();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string, init?: Call) => api(path, init),
}));
const auth = {
  user: { id: 'admin-1', role: 'admin', email: 'admin@example.test' },
  refreshSession: vi.fn(),
  logout: vi.fn(),
};
vi.mock('../../lib/auth-store', () => ({ useOptionalAuth: () => auth }));

const CITY = 'city-1';
const LINK = 'https://acct.r2.cloudflarestorage.com/private/doc?X-Amz-Signature=sig';
let hosts: AdminHostApplicationDetail[];
let linkLife: number;
let refuseCounts: boolean;
/** Submissions per day; null when the audit summary fails. */
let submitted: number[] | null;

function host(
  id: string,
  name: string,
  status: HostApplicationStatus = 'submitted',
  changes: Partial<AdminHostApplicationDetail> = {},
): AdminHostApplicationDetail {
  return {
    id,
    owner_id: `owner-${id}`,
    owner_email: `${id}@example.test`,
    owner_account_status: 'active',
    status,
    legal_name: name,
    business_name: `${name} Stays`,
    contact_phone: '+91 98000 03210',
    property_address: 'MG Marg',
    city_location_id: null,
    notes: null,
    review_notes: null,
    reviewed_by: null,
    submitted_at: status === 'draft' ? null : '2026-12-11T00:00:00Z',
    reviewed_at: null,
    created_at: '2026-12-11T00:00:00Z',
    updated_at: '2026-12-11T00:00:00Z',
    documents: [
      {
        id: `doc-${id}`,
        doc_type: 'government_id',
        content_type: 'image/png',
        size_bytes: 4096,
        status: 'uploaded',
        created_at: '2026-12-11T00:00:00Z',
      },
    ],
    ...changes,
  };
}

async function respond(path: string, init?: Call): Promise<unknown> {
  const url = new URL(path, 'http://local');
  if (url.pathname === '/admin/hosts') {
    const status = url.searchParams.get('status');
    const size = Number(url.searchParams.get('page_size'));
    if (size === 1 && refuseCounts) throw new ApiError(500, 'INTERNAL', 'Counts failed.');
    const found = hosts.filter((item) => !status || item.status === status);
    return {
      items: found
        .slice(0, size)
        .map(({ documents, ...item }) => ({ ...item, document_count: documents.length })),
      total: found.length,
      page: 1,
      page_size: size,
    };
  }
  if (url.pathname === '/locations') return { items: [{ id: CITY, name: 'Gangtok' }] };
  if (url.pathname === '/admin/overview')
    return {
      environment: 'staging',
      counts: {
        pending_hosts: hosts.filter((item) => item.status === 'submitted').length,
        pending_listings: 0,
        open_reports: 0,
        visits_this_week: 0,
        live_listings: 0,
        failed_emails: 0,
      },
    };
  if (url.pathname === '/admin/audit/summary') {
    if (!submitted) throw new ApiError(500, 'INTERNAL', 'No summary.');
    return {
      buckets: submitted.map((moderation, i) => ({
        start: new Date(Date.parse('2026-12-24T18:30:00Z') + i * 86_400_000).toISOString(),
        security: 0,
        moderation,
        system: 0,
      })),
    };
  }
  if (url.pathname === '/admin/email-status') throw new ApiError(500, 'INTERNAL', 'No email.');
  if (url.pathname.startsWith('/admin/documents/'))
    return { url: LINK, expires_in: linkLife, content_type: 'image/png' };
  const account = /^\/admin\/hosts\/owners\/owner-(.+)\/status$/.exec(url.pathname);
  const found = hosts.find((item) => item.id === (account?.[1] ?? url.pathname.split('/').at(-1)));
  if (!found) throw new Error(`Unexpected call: ${path}`);
  if (account) {
    found.owner_account_status = init?.body?.action === 'suspend' ? 'suspended' : 'active';
    return { owner_account_status: found.owner_account_status, sessions_revoked: 1 };
  }
  if (init?.method === 'PATCH') {
    const next = { approve: 'approved', needs_info: 'needs_info', reject: 'rejected' } as const;
    found.status = next[init.body?.action as keyof typeof next];
    found.review_notes = String(init.body?.review_notes);
  }
  return { ...found };
}

function Where() {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="where">{`${pathname}${search} ${JSON.stringify(state)}`}</output>
      <button onClick={() => void navigate(-1)}>Browser back</button>
    </>
  );
}
function open(search = '?status=all', shell = false) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/admin/hosts${search}`]}>
        <Routes>
          <Route path="/admin" element={shell ? <AdminLayout /> : undefined}>
            <Route path="hosts" element={<AdminHostsPage />} />
            <Route path="*" element={null} />
          </Route>
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
/** Wide enough for the panel beside the list. */
const widen = () =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('1024px'),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
// The review shows the name as well, so this looks only in the list.
const row = (name: string) =>
  within(screen.getByRole('table', { hidden: true }))
    .getByText(name)
    .closest('tr')!;
const rowButton = (name: string) => within(row(name)).getByRole('button');
const card = (name: RegExp) =>
  within(screen.getByRole('list', { name: 'Host application summary' })).getByRole('button', {
    name,
  });
const tab = (name: string) =>
  within(screen.getByRole('group', { name: 'Application status filter' })).getByRole('button', {
    name,
  });
const patches = () => api.mock.calls.filter(([, init]) => init?.method === 'PATCH');

beforeEach(() => {
  hosts = [
    host('a', 'Karma Bhutia'),
    host('b', 'Dechen Lepcha', 'needs_info'),
    host('c', 'Tenzing Namgyal', 'approved', { city_location_id: CITY }),
    host('d', 'Nima Sherpa', 'draft', { documents: [] }),
  ];
  linkLife = 300;
  refuseCounts = false;
  submitted = [0, 2, 1];
  api.mockReset();
  api.mockImplementation(respond);
  auth.refreshSession.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('counts every status from the API, and each card and tab filters through the URL', async () => {
  const user = open();
  await waitFor(() => expect(card(/^Total applications: 4\./)).toBeVisible());
  expect(card(/^Total/)).toHaveAttribute('aria-pressed', 'true');
  expect(card(/^Pending review: 2\. Show submitted/)).toBeVisible();
  expect(card(/^Rejected or draft: 1\. Show draft/)).toBeVisible();
  expect(tab('All')).toHaveAccessibleDescription('4');
  expect(tab('Rejected')).toHaveAccessibleDescription('0');

  await user.click(card(/^Approved: 1\./));
  expect(screen.getByTestId('where')).toHaveTextContent('/admin/hosts?status=approved');
  expect(tab('Approved')).toHaveAttribute('aria-pressed', 'true');
  expect(await screen.findByText('Tenzing Namgyal')).toBeVisible();
  expect(screen.queryByText('Karma Bhutia')).toBeNull();
  expect(await screen.findByText('Gangtok')).toBeInTheDocument();

  await user.click(tab('Needs info'));
  expect(screen.getByTestId('where')).toHaveTextContent('?status=needs_info');
  await user.click(screen.getByRole('button', { name: 'Browser back' }));
  expect(tab('Approved')).toHaveAttribute('aria-pressed', 'true');
});

it('shows no numbers at all when the counts fail, and the list still works', async () => {
  refuseCounts = true;
  const user = open();
  expect(await screen.findByText('Karma Bhutia')).toBeVisible();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the counts.');
  expect(card(/^Pending review: not available/)).toBeVisible();
  expect(tab('All')).not.toHaveAccessibleDescription();
  refuseCounts = false;
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(card(/^Pending review: 2\./)).toBeVisible());
});

it('explains an empty status and an empty queue', async () => {
  hosts = [];
  const user = open('?status=rejected');
  expect(await screen.findByText('No host applications found')).toBeVisible();
  expect(screen.getByText('No owner applications match the selected status filter.')).toBeVisible();
  expect(screen.queryByText('New owner submissions will appear here.')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Show all' }));
  expect(screen.getByTestId('where')).toHaveTextContent('?status=all');
  expect(await screen.findByText('New owner submissions will appear here.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull();
  expect(card(/^Total applications: 0\./)).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('filters only the rows on the page, and says so', async () => {
  const user = open();
  await screen.findByRole('table');
  const before = api.mock.calls.length;
  const box = screen.getByLabelText('Filter this page by name, business or email');
  await user.type(box, 'dechen');
  expect(screen.getByText('Dechen Lepcha')).toBeVisible();
  expect(screen.queryByText('Karma Bhutia')).toBeNull();
  await user.type(box, 'zzz');
  expect(screen.getByText(/Other pages were not searched/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Clear filter' }));
  expect(screen.getByText('Karma Bhutia')).toBeVisible();
  expect(api.mock.calls).toHaveLength(before);
});

it('draws the real submissions, and the statuses when the API gives none', async () => {
  open();
  const list = screen.getByRole('list', { name: 'Host application summary' });
  await waitFor(() => expect(list.querySelector('.z-1 path')).not.toBeNull());
  expect(api.mock.calls.map(([path]) => path)).toContain(
    '/admin/audit/summary?action=host_application.submitted&window=30d',
  );
  expect(within(list).getByText('25%')).toBeVisible();
  cleanup();

  submitted = null;
  open();
  await waitFor(() => expect(card(/^Total applications: 4\./)).toBeVisible());
  const again = screen.getByRole('list', { name: 'Host application summary' });
  // Five columns in the first card and two in the second.
  await waitFor(() => expect(again.querySelectorAll('[style*="height"]')).toHaveLength(7));
});

it('shows the exact numbers at the pointer and leaves the captions alone', async () => {
  const user = open('?status=all');
  await waitFor(() =>
    expect(
      card(/^Total applications/)
        .closest('li')!
        .querySelector('.z-1 path'),
    ).not.toBeNull(),
  );
  const graph = (name: RegExp) => card(name).closest('li')!;
  const mark = (name: RegExp, i: number) => graph(name).querySelector(`[data-mark="${i}"]`)!;
  const cases: [RegExp, number, string][] = [
    [/^Total applications/, 1, 'Submitted 26 Dec · 2 (67%)'],
    [/^Pending review/, 0, 'Submitted · 1 (25%)'],
    [/^Pending review/, 1, 'Needs info · 1 (25%)'],
    [/^Approved/, 0, 'Approved · 1 (25%)'],
    [/^Approved/, 1, 'Not approved · 3 (75%)'],
    [/^Rejected or draft/, 0, 'Submitted · 1 (25%)'],
  ];
  for (const [name, i, expected] of cases) {
    const caption = graph(name).textContent;
    await user.hover(mark(name, i));
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent(expected);
    expect(tip.parentElement).toBe(document.body);
    expect(graph(name)).toHaveTextContent(caption!, { normalizeWhitespace: false });
    await user.unhover(mark(name, i));
    expect(screen.queryByRole('tooltip')).toBeNull();
  }

  const bar = mark(/^Pending review/, 0);
  for (const dismiss of [
    () => fireEvent.keyDown(document.body, { key: 'Escape' }),
    () => fireEvent.scroll(window),
    () => fireEvent(window, new Event('resize')),
  ]) {
    fireEvent.pointerMove(bar, { pointerType: 'mouse' });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    dismiss();
    expect(screen.queryByRole('tooltip')).toBeNull();
  }
  // A tap filters like the card itself, and leaves nothing behind.
  await user.pointer([{ keys: '[TouchA]', target: bar }]);
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(screen.getByTestId('where')).toHaveTextContent('status=submitted');
});

it('describes a graph to the keyboard, one part at a time', async () => {
  const user = open('?status=all');
  await waitFor(() => expect(card(/^Pending review: 2/)).toBeVisible());
  card(/^Total applications/).focus();
  await user.tab();
  expect(card(/^Pending review/)).toHaveFocus();
  expect(card(/^Pending review/)).toHaveAccessibleDescription('Submitted · 1 (25%)');
  await user.keyboard('{ArrowRight}');
  expect(card(/^Pending review/)).toHaveAccessibleDescription('Needs info · 1 (25%)');
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('tooltip')).toBeNull();
  await user.keyboard('{ArrowLeft}');
  expect(screen.getByRole('tooltip')).toBeInTheDocument();
  await user.tab();
  expect(card(/^Pending review/)).not.toHaveAccessibleDescription();
  expect(screen.getByRole('tooltip')).toHaveTextContent('Approved · 1 (25%)');
});

it('opens the first row beside the list, keeps it through a refresh, and stays closed', async () => {
  widen();
  const user = open();
  await screen.findByRole('dialog', { name: 'Review: Karma Bhutia' });
  expect(rowButton('Karma Bhutia')).toHaveTextContent('Reviewing');
  expect(screen.getByRole('dialog')).not.toHaveFocus();
  // Another application moves to the top; the open one must not change.
  hosts.reverse();
  await user.type(screen.getByLabelText(/Review notes/), 'Looks fine');
  await user.click(screen.getByRole('button', { name: 'Approve Host Application' }));
  await user.click(await screen.findByRole('button', { name: 'Confirm' }));
  await screen.findByText('Application updated to approved.');
  expect(screen.getByRole('dialog', { name: 'Review: Karma Bhutia' })).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Close review' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(row('Dechen Lepcha'));
  expect(await screen.findByRole('dialog', { name: 'Review: Dechen Lepcha' })).toBeVisible();
});

it('leads from a blocked approval to the suspended owner account', async () => {
  hosts = [host('e', 'Pema Lhamo', 'submitted', { owner_account_status: 'suspended' })];
  widen();
  const user = open();
  await screen.findByRole('dialog', { name: 'Review: Pema Lhamo' });
  await user.type(screen.getByLabelText(/Review notes/), 'All good');
  expect(screen.getByRole('button', { name: 'Approve Host Application' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Open Owner account' }));
  const tab = screen.getByRole('tab', { name: 'Owner account (suspended)' });
  expect(tab).toHaveAttribute('aria-selected', 'true');
  expect(tab).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Reactivate owner' })).toBeEnabled();
  await user.click(screen.getByRole('tab', { name: 'Decision' }));
  expect(screen.getByLabelText(/Review notes/)).toHaveValue('All good');
});

it('opens a panel beside the list and follows the arrow keys', async () => {
  widen();
  const user = open();
  await screen.findByRole('table');
  await user.click(row('Karma Bhutia'));
  const panel = await screen.findByRole('dialog', { name: 'Review: Karma Bhutia' });
  expect(panel).toHaveAttribute('aria-modal', 'false');
  expect(row('Karma Bhutia')).toHaveAttribute('aria-current', 'true');
  expect(rowButton('Karma Bhutia')).toHaveFocus();
  await user.type(within(panel).getByLabelText(/Review notes/), 'Half a note');

  rowButton('Karma Bhutia').focus();
  await user.keyboard('{ArrowDown}');
  expect(await screen.findByRole('dialog', { name: 'Review: Dechen Lepcha' })).toBeVisible();
  expect(rowButton('Dechen Lepcha')).toHaveFocus();
  expect(screen.getByLabelText(/Review notes/)).toHaveValue('');
  // What was typed belongs to its own application.
  await user.keyboard('{ArrowUp}{ArrowUp}');
  await screen.findByRole('dialog', { name: 'Review: Karma Bhutia' });
  expect(screen.getByLabelText(/Review notes/)).toHaveValue('Half a note');

  await user.keyboard('{Enter}');
  expect(screen.getByRole('dialog')).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(rowButton('Karma Bhutia')).toHaveFocus();
});

it('opens a drawer on a small screen, where arrow keys only move the focus', async () => {
  const user = open();
  await screen.findByRole('table');
  rowButton('Karma Bhutia').focus();
  await user.keyboard('{ArrowDown}');
  expect(rowButton('Dechen Lepcha')).toHaveFocus();
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('dialog', { name: 'Review: Dechen Lepcha' })).toHaveFocus();
  await user.click(document.querySelector('.overlay')!);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(rowButton('Dechen Lepcha')).toHaveFocus();
});

it('masks the phone number, and links to the history of the application and the account', async () => {
  const user = open();
  await screen.findByRole('table');
  expect(document.body).not.toHaveTextContent('3210');
  await user.click(row('Karma Bhutia'));
  expect(await screen.findByText('••••3210')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Reveal phone number of Karma Bhutia' }));
  expect(screen.getByText('+91 98000 03210')).toBeVisible();
  await user.click(screen.getByRole('tab', { name: 'Owner account' }));
  expect(screen.getByRole('link', { name: 'Account history' })).toHaveAttribute(
    'href',
    '/admin/audit',
  );
  await user.click(screen.getByRole('link', { name: 'Audit Log' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/admin/audit {"audit":{"target_id":"a"}}');
});

it('previews an image, zooms it, and keeps the link out of storage', async () => {
  const user = open();
  await screen.findByRole('table');
  await user.click(row('Karma Bhutia'));
  await user.click(await screen.findByRole('button', { name: 'View file' }));
  expect(await screen.findByRole('status', { name: 'Loading preview' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'View file' })).toHaveFocus();
  const image = screen.getByAltText('Preview of Government ID');
  expect(image).toHaveAttribute('src', LINK);
  expect(image).toHaveAttribute('referrerpolicy', 'no-referrer');
  fireEvent.load(image);
  await user.click(screen.getByRole('button', { name: 'Open zoom preview' }));
  const zoom = screen.getByRole('dialog', { name: 'Government ID' });
  await user.click(within(zoom).getByRole('button', { name: 'Zoom in' }));
  expect(within(zoom).getByRole('status')).toHaveTextContent('150%');
  // Escape closes the zoom, not the review below it.
  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: 'Review: Karma Bhutia' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Open zoom preview' })).toHaveFocus();

  fireEvent.error(screen.getByAltText('Preview of Government ID'));
  expect(screen.getByText('Preview unavailable.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Download private document' })).toBeVisible();
  expect(window.localStorage).toHaveLength(0);
  expect(window.sessionStorage).toHaveLength(0);
});

it('removes an expired document link and offers a new one', async () => {
  linkLife = 0.05;
  const user = open();
  await screen.findByRole('table');
  await user.click(row('Karma Bhutia'));
  await user.click(await screen.findByRole('button', { name: 'View file' }));
  expect(await screen.findByText('The link expired.')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Download private document' })).toBeNull();
  expect(document.querySelector(`img[src="${LINK}"]`)).toBeNull();
  expect(screen.getByRole('button', { name: 'View file' })).toBeEnabled();
});

it('opens a document from the Backblaze B2 host', async () => {
  const url = 'https://s3.us-east-005.backblazeb2.com/private/doc?X-Amz-Signature=sig';
  api.mockImplementation(async (path, init) =>
    path.endsWith('/link') ? { url, expires_in: 300 } : respond(path, init),
  );
  const user = open();
  await screen.findByRole('table');
  await user.click(row('Karma Bhutia'));
  await user.click(await screen.findByRole('button', { name: 'View file' }));
  expect(await screen.findByRole('link', { name: 'Download private document' })).toHaveAttribute(
    'href',
    url,
  );
});

it.each([
  'https://r2.cloudflarestorage.com.evil.test/doc',
  'https://s3.us-east-005.backblazeb2.com.evil.com/doc',
  'http://s3.us-east-005.backblazeb2.com/evil',
])('refuses a document link to any other host: %s', async (url) => {
  api.mockImplementation(async (path, init) =>
    path.endsWith('/link') ? { url, expires_in: 300 } : respond(path, init),
  );
  const user = open();
  await screen.findByRole('table');
  await user.click(row('Karma Bhutia'));
  await user.click(await screen.findByRole('button', { name: 'View file' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unexpected document destination.');
  expect(document.querySelector('[src*="evil"], [href*="evil"]')).toBeNull();
});

it('offers only the decisions that the API accepts in each state', async () => {
  hosts.push(host('e', 'Pema Lhamo', 'submitted', { owner_account_status: 'suspended' }));
  hosts.push(host('f', 'Sonam Tamang', 'submitted', { documents: [] }));
  widen();
  const user = open();
  await screen.findByRole('table');
  const decision = async (name: string) => {
    await user.click(row(name));
    await screen.findByRole('dialog', { name: `Review: ${name}` });
    const section = screen.getByRole('tabpanel', { name: 'Decision' });
    return {
      section,
      enabled: within(section)
        .queryAllByRole('button')
        .filter((button) => !(button as HTMLButtonElement).disabled)
        .map((button) => button.textContent),
    };
  };
  expect((await decision('Karma Bhutia')).enabled).toEqual(['Request info', 'Reject with reason']);
  expect((await decision('Dechen Lepcha')).enabled).toEqual(['Reject with reason']);
  expect((await decision('Pema Lhamo')).enabled).toEqual([
    'Open Owner account',
    'Request info',
    'Reject with reason',
  ]);
  expect((await decision('Sonam Tamang')).section).toHaveTextContent(
    'Approval needs at least one document that is not rejected.',
  );
  expect((await decision('Tenzing Namgyal')).section).toHaveTextContent('nothing left to decide');
  // Closed applications give no document link either: the API would refuse it.
  expect(screen.queryByRole('button', { name: 'View file' })).toBeNull();
  expect((await decision('Nima Sherpa')).enabled).toEqual([]);
});

it('requests info once, then refreshes the list, the counts and the badges in the shell', async () => {
  widen();
  const user = open('?status=submitted', true);
  await screen.findByRole('table');
  const hostsLink = () => screen.getByRole('link', { name: 'Hosts' });
  await waitFor(() => expect(hostsLink()).toHaveAccessibleDescription('1 waiting'));
  expect(screen.getByRole('button', { name: 'Needs attention: 1' })).toBeVisible();

  await user.click(row('Karma Bhutia'));
  await user.type(await screen.findByLabelText(/Review notes/), 'Send a clearer lease');
  await user.click(screen.getByRole('button', { name: 'Request info' }));
  const confirm = await screen.findByRole('button', { name: 'Confirm' });
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => (finish = resolve));
  api.mockImplementation(async (path, init) => {
    if (init?.method === 'PATCH') await gate;
    return respond(path, init);
  });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(await screen.findByText('Saving…')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Reject with reason' })).toBeDisabled();
  await act(async () => finish());

  expect(await screen.findByText('Application updated to needs info.')).toBeVisible();
  expect(patches()).toHaveLength(1);
  expect(patches()[0]![1]!.body).toEqual({
    action: 'needs_info',
    review_notes: 'Send a clearer lease',
    expected_updated_at: '2026-12-11T00:00:00Z',
  });
  // The row left this status, but its result stays open.
  expect(await screen.findByText('No host applications found')).toBeVisible();
  expect(screen.getByRole('dialog', { name: 'Review: Karma Bhutia' })).toBeVisible();
  expect(tab('Submitted')).toHaveAccessibleDescription('0');
  expect(tab('Needs info')).toHaveAccessibleDescription('2');
  expect(hostsLink()).not.toHaveAccessibleDescription();
  expect(screen.getByRole('button', { name: 'Needs attention: 0' })).toBeVisible();
});

it('rejects with a reason and refuses a full Aadhaar number before sending', async () => {
  const user = open();
  await screen.findByRole('table');
  await user.click(row('Karma Bhutia'));
  const notes = await screen.findByLabelText(/Review notes/);
  await user.type(notes, 'ID 1234 5678 9012 is wrong');
  await user.click(screen.getByRole('button', { name: 'Reject with reason' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Remove the 12-digit number.');
  await user.clear(notes);
  await user.type(notes, 'The documents do not match');
  await user.click(screen.getByRole('button', { name: 'Reject with reason' }));
  const dialog = await screen.findByRole('dialog', { name: /Confirm action: reject/ });
  expect(dialog).toHaveTextContent('The documents do not match');
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(patches()).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Reject with reason' }));
  await user.click(await screen.findByRole('button', { name: 'Confirm' }));
  expect(await screen.findByText('Application updated to rejected.')).toBeVisible();
  expect(patches()).toHaveLength(1);
});

it('still reports a decision when its review was closed before the answer', async () => {
  const user = open();
  await screen.findByRole('table');
  await user.click(row('Karma Bhutia'));
  await user.click(await screen.findByRole('tab', { name: /^Owner account/ }));
  await user.type(screen.getByLabelText(/Moderation reason/), 'Duplicate account');
  await user.click(screen.getByRole('button', { name: 'Suspend owner' }));
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => (finish = resolve));
  api.mockImplementation(async (path, init) => {
    if (init?.method === 'PATCH') await gate;
    return respond(path, init);
  });
  await user.click(await screen.findByRole('button', { name: 'Confirm' }));
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => finish());
  expect(await screen.findByText('Owner suspended (1 session(s) revoked).')).toBeVisible();
  expect(row('Karma Bhutia')).toHaveTextContent('Account: Suspended');

  await user.click(row('Karma Bhutia'));
  await user.click(await screen.findByRole('tab', { name: /^Owner account/ }));
  await user.type(screen.getByLabelText(/Moderation reason/), 'Checked with the owner');
  await user.click(screen.getByRole('button', { name: 'Reactivate owner' }));
  await user.click(await screen.findByRole('button', { name: 'Confirm' }));
  expect(await screen.findByText('Owner account reactivated.')).toBeVisible();
});
