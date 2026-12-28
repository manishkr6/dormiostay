import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useStatusFilter } from '../../hooks/use-status-filter';
import { AdminEmailStatusPage } from './AdminEmailStatusPage';
import { AdminHostsPage } from './AdminHostsPage';
import { AdminPropertiesPage } from './AdminPropertiesPage';
import { AdminReportsPage } from './AdminReportsPage';

const api = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string) => api(path),
}));
vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({ user: { id: 'admin-1', role: 'admin' }, refreshSession: vi.fn() }),
}));

function History() {
  const navigate = useNavigate();
  const { search } = useLocation();
  return (
    <>
      <output aria-label="Search">{search}</output>
      <button onClick={() => void navigate(-1)}>Browser back</button>
      <button onClick={() => void navigate(1)}>Browser forward</button>
    </>
  );
}

function open(Page: ComponentType, search: string) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/queue${search}`]}>
        <Page />
        <History />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
/** The status of the latest list request; null means that none was sent. */
const requestedStatus = () =>
  new URLSearchParams(api.mock.calls.at(-1)?.[0].split('?')[1]).get('status');
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));

const QUEUES = [
  {
    name: 'Hosts',
    Page: AdminHostsPage,
    linked: 'submitted',
    fallback: 'submitted',
    chosen: 'approved',
    choose: () => click('Approved'),
  },
  {
    name: 'Listings',
    Page: AdminPropertiesPage,
    linked: 'pending_review',
    fallback: 'pending_review',
    chosen: 'approved',
    choose: () => click('Approved'),
  },
  {
    name: 'Reports',
    Page: AdminReportsPage,
    linked: 'open',
    fallback: 'pending',
    chosen: 'resolved',
    choose: () => click('Resolved'),
  },
  {
    name: 'Email status',
    Page: AdminEmailStatusPage,
    linked: 'failed',
    fallback: null,
    chosen: 'delivered',
    choose: () => click(/^Delivered\b(?! \()/),
  },
];

/** Holds what any of the three paged queues shows. */
const ITEM = {
  id: 'item-1',
  name: 'Row',
  legal_name: 'Row',
  target_label: 'Row',
  slug: 'row',
  status: 'approved',
  reason: 'other',
  created_at: '2026-12-22T06:30:00Z',
};
/** The page of the latest list request. */
const requestedPage = () =>
  new URLSearchParams(api.mock.calls.at(-1)?.[0].split('?')[1]).get('page');

// The email status page names its page buttons; its own test covers them.
describe.each(QUEUES.filter(({ name }) => name !== 'Email status'))(
  '$name queue pages',
  ({ Page, linked, chosen, choose }) => {
    it('restarts at page 1 after Back and again after Forward', async () => {
      api.mockReset();
      api.mockResolvedValue({ items: [ITEM], total: 60, page: 1, page_size: 20 });
      open(Page, `?status=${linked}`);
      await screen.findByText(/^Page 1 of 3/);
      await choose();
      await waitFor(() => expect(requestedStatus()).toBe(chosen));
      await screen.findByText(/^Page 1 of 3/);
      await click('Next');
      await screen.findByText(/^Page 2 of 3/);
      expect([requestedStatus(), requestedPage()]).toEqual([chosen, '2']);

      for (const [button, status] of [
        ['Browser back', linked],
        ['Browser forward', chosen],
      ] as const) {
        api.mockClear();
        await click(button);
        await screen.findByText(/^Page 1 of 3/);
        await waitFor(() => expect(requestedStatus()).toBe(status));
        const pages = api.mock.calls.map(([path]) => new URLSearchParams(path.split('?')[1]));
        expect(pages.map((params) => params.get('page'))).toEqual(['1']);
      }
    });
  },
);

describe.each(QUEUES)('$name queue', ({ Page, linked, fallback, chosen, choose }) => {
  beforeEach(() => {
    api.mockReset();
    api.mockResolvedValue({
      ...{ items: [], total: 0, page: 1, page_size: 20 },
      // Only the email status page reads these.
      generated_at: '2026-12-22T06:30:00Z',
      summary: {
        counts: { queued: 0, sending: 0, accepted_by_provider: 0, delivered: 0, failed: 0 },
        ...{ delivered_24h: 0, failed_24h: 0, stale_queued: 0, oldest_queued_at: null },
        hourly_sends: [0],
      },
    });
  });

  it('opens the status from a dashboard link and follows Back and Forward', async () => {
    open(Page, `?status=${linked}&from=dashboard`);
    await waitFor(() => expect(requestedStatus()).toBe(linked));
    await choose();
    await waitFor(() => expect(requestedStatus()).toBe(chosen));
    expect(screen.getByLabelText('Search')).toHaveTextContent(`?status=${chosen}&from=dashboard`);
    await click('Browser back');
    await waitFor(() => expect(requestedStatus()).toBe(linked));
    await click('Browser forward');
    await waitFor(() => expect(requestedStatus()).toBe(chosen));
  });

  it.each(['?status=bogus', '?status=', '?status=%3Cscript%3E', ''])(
    'uses its default for %j without sending the value',
    async (search) => {
      open(Page, search);
      await waitFor(() => expect(api).toHaveBeenCalled());
      expect(requestedStatus()).toBe(fallback);
      expect(api.mock.calls.every(([path]) => !/bogus|script/.test(path))).toBe(true);
    },
  );
});

it('returns to the first page whenever the status changes', () => {
  const { result } = renderHook(
    () => ({ filter: useStatusFilter(['all', 'open'], 'all'), navigate: useNavigate() }),
    { wrapper: ({ children }) => <MemoryRouter>{children}</MemoryRouter> },
  );
  act(() => result.current.filter.setPage(3));
  expect(result.current.filter).toMatchObject({ status: 'all', page: 3 });
  act(() => result.current.filter.setStatus('open'));
  expect(result.current.filter).toMatchObject({ status: 'open', page: 1 });
  act(() => result.current.filter.setPage(2));
  act(() => void result.current.navigate(-1));
  expect(result.current.filter).toMatchObject({ status: 'all', page: 1 });
  act(() => void result.current.navigate(1));
  expect(result.current.filter).toMatchObject({ status: 'open', page: 1 });
  act(() => result.current.filter.setPage(2));
  act(() => result.current.filter.setStatus('open')); // the same status, chosen again
  expect(result.current.filter).toMatchObject({ status: 'open', page: 1 });
});
