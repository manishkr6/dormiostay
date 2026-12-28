import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminOverview, AuditLogItem } from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { auditSummary } from '../../lib/audit-summary.fixture';
import { AdminDashboardPage } from './AdminDashboardPage';

// The overview has a mock of its own, so that its calls can be counted and answered in order.
const api = vi.fn<(path: string) => Promise<unknown>>();
const audit = vi.fn<(path: string) => Promise<unknown>>();
const summary = vi.fn<(path: string) => Promise<unknown>>();
const email = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string) =>
    (path === '/admin/overview'
      ? api
      : path.startsWith('/admin/audit?')
        ? audit
        : path.startsWith('/admin/audit/')
          ? summary
          : email)(path),
}));
const auth = { user: { id: 'admin-1', role: 'admin' }, refreshSession: vi.fn() };
vi.mock('../../lib/auth-store', () => ({ useOptionalAuth: () => ({ ...auth }) }));

function overview(changes: Partial<AdminOverview> = {}): AdminOverview {
  return {
    environment: 'staging',
    counts: {
      pending_hosts: 11,
      pending_listings: 22,
      open_reports: 33,
      visits_this_week: 44,
      live_listings: 1234567,
      failed_emails: 0,
    },
    week_start: '2026-12-21',
    week_end: '2026-12-27',
    recent_activity: [],
    ...changes,
  };
}
const HTML = '<img src=x onerror=alert(1)>';
const PEMA = {
  id: 'admin-2',
  role: 'admin',
  display_name: 'Pema Lhamo',
  email: 'pema@example.com',
  phone: '+91 98000 03210',
  avatar_url: null,
};
function entry(changes: Partial<AuditLogItem> = {}): AuditLogItem {
  return {
    id: 'a1',
    created_at: '2026-12-22T06:30:00Z',
    actor: PEMA,
    target_user: null,
    action: 'host_application.needs_info',
    target_type: 'host_application',
    target_id: 'h1',
    reason: null,
    before: null,
    after: null,
    ...changes,
  };
}
const SENDS = {
  counts: { queued: 0, sending: 0, accepted_by_provider: 9, delivered: 0, failed: 0 },
  delivered_24h: 0,
  failed_24h: 0,
  oldest_queued_at: null,
  stale_queued: 0,
  hourly_sends: Array.from({ length: 24 }, (_, i) => (i === 20 ? 9 : 0)),
};
const NO_WORK = {
  pending_hosts: 0,
  pending_listings: 0,
  open_reports: 0,
  visits_this_week: 0,
  live_listings: 0,
  failed_emails: 0,
};
function page() {
  return (
    <MemoryRouter>
      <AdminDashboardPage />
    </MemoryRouter>
  );
}
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = () => <QueryClientProvider client={client}>{page()}</QueryClientProvider>;
  const view = render(wrap());
  return { client, rerender: () => view.rerender(wrap()) };
}
const card = (label: string) => within(screen.getByRole('heading', { name: label }).closest('li')!);

describe('AdminDashboardPage', () => {
  beforeEach(() => {
    api.mockReset();
    auth.user = { id: 'admin-1', role: 'admin' };
    auth.refreshSession.mockReset();
    audit.mockReset().mockResolvedValue({ items: [entry()], total: 1, limit: 8, offset: 0 });
    summary.mockReset().mockResolvedValue(auditSummary());
    email.mockReset().mockResolvedValue({ items: [], summary: SENDS });
  });

  it('shows every count from the API and links each queue to its filter', async () => {
    api.mockResolvedValue(overview());
    open();
    expect(screen.getByRole('status', { name: 'Loading dashboard' })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Counts' })).toBeVisible();
    expect(api.mock.calls).toEqual([['/admin/overview']]);
    for (const [label, count, href] of [
      ['Pending hosts', '11', '/admin/hosts?status=submitted'],
      ['Pending listings', '22', '/admin/properties?status=pending_review'],
      ['Open reports', '33', '/admin/reports?status=open'],
      ['Failed emails', '0', '/admin/email-status'],
    ] as const) {
      expect(card(label).getByText(count)).toBeVisible();
      expect(card(label).getByRole('link')).toHaveAttribute('href', href);
    }
    expect(card('Pending listings').getByText('22 to review')).toBeVisible();
    expect(await screen.findByText('Healthy')).toBeVisible();
    const inventory = within(screen.getByRole('region', { name: 'Stay inventory & visits' }));
    expect(inventory.getByRole('link', { name: 'Live listings' })).toHaveAttribute(
      'href',
      '/admin/properties?status=approved',
    );
    expect(inventory.getAllByText('12,34,567')).toHaveLength(2);
    expect(inventory.getByText(/owner is suspended or not approved/)).toBeVisible();
    // 11 + 22 + 33, and the first queue with work.
    expect(screen.getByText(/^66 items need review · Mon, 21 Dec – Sun, 27 Dec/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Review pending (66)' })).toHaveAttribute(
      'href',
      '/admin/hosts?status=submitted',
    );
  });

  it('leads to the first queue that has work, and warns about failed emails', async () => {
    api.mockResolvedValue(overview({ counts: { ...NO_WORK, pending_listings: 1 } }));
    const failed = { ...SENDS.counts, failed: 2 };
    email.mockResolvedValue({ items: [], summary: { ...SENDS, counts: failed } });
    open();
    expect(await screen.findByText(/^1 item needs review/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Review pending (1)' })).toHaveAttribute(
      'href',
      '/admin/properties?status=pending_review',
    );
    expect(
      card('Pending listings').getByRole('link', { name: 'Review now: pending listings' }),
    ).toBeVisible();
    expect(await screen.findByText('2 failed')).toBeVisible();
    expect(card('Failed emails').getByRole('link')).toHaveAttribute(
      'href',
      '/admin/email-status?status=failed',
    );
  });

  it('is calm and honest when nothing waits', async () => {
    api.mockResolvedValue(overview({ counts: NO_WORK }));
    open();
    expect(await screen.findByText(/^All queues clear/)).toBeVisible();
    expect(screen.getByText('Nothing to review')).toBeVisible();
    expect(screen.queryByRole('link', { name: /^Review/ })).not.toBeInTheDocument();
    for (const label of ['Pending hosts', 'Pending listings', 'Open reports'])
      expect(card(label).getByText('Clear')).toBeVisible();
    const visits = screen.getByText('Visits this week').closest('div')!;
    expect(within(visits).getByText('0')).toBeVisible();
    // Without listings the gauge is only its empty track.
    const region = screen.getByRole('region', { name: 'Stay inventory & visits' });
    expect(region.querySelectorAll('svg[viewBox="0 0 144 144"] circle')).toHaveLength(1);
    expect(document.body).not.toHaveTextContent(/NaN|Infinity/);
  });

  it('labels the visit week in IST and gives it no link', async () => {
    api.mockResolvedValue(overview());
    open();
    const visits = within((await screen.findByText('Visits this week')).closest('div')!);
    expect(visits.getByText('44')).toBeVisible();
    expect(visits.getByText('Accepted, confirmed or completed')).toBeVisible();
    expect(visits.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(/scheduled Mon, 21 Dec – Sun, 27 Dec \(IST\)/)).toBeVisible();
  });

  it('draws the real events of the last seven days', async () => {
    api.mockResolvedValue(overview());
    open();
    const chart = await screen.findByRole('group', { name: /^Event chart/ });
    expect(screen.getByRole('heading', { name: 'Activity overview' })).toBeVisible();
    expect(summary).toHaveBeenCalledWith('/admin/audit/summary?window=7d');
    chart.focus();
    await userEvent.keyboard('{End}{ArrowLeft}');
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent(
      'Sat, 26 Dec 2026Security6Moderation5System0Total11',
    );
    expect(screen.queryByRole('button', { name: /^(Listings|Visits)$/ })).not.toBeInTheDocument();
  });

  it('lists recent activity as plain text with details, or says that there is none', async () => {
    api.mockResolvedValue(overview());
    audit.mockResolvedValue({
      items: [
        entry(),
        entry({ id: 'a2', actor: { ...PEMA, display_name: HTML, email: null } }),
        entry({ id: 'a3', actor: null, action: 'location.seed', target_type: 'location' }),
      ],
    });
    const { client } = open();
    const list = within(await screen.findByRole('list', { name: 'Recent audit entries' }));
    expect(audit).toHaveBeenCalledWith('/admin/audit?limit=8&offset=0');
    expect(list.getAllByText('Host application info requested')).toHaveLength(2);
    expect(list.getByText('pema@example.com')).toHaveAttribute('title', 'pema@example.com');
    expect(list.getByText(HTML)).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
    expect(list.getByText('Automated')).toBeVisible();
    expect(list.queryByText(/3210/)).not.toBeInTheDocument();
    expect(list.queryByRole('button', { name: 'Only this actor' })).not.toBeInTheDocument();
    const inspect = list.getAllByRole('button', { name: /^Inspect/ })[0]!;
    await userEvent.click(inspect);
    expect(await screen.findByRole('dialog')).toHaveTextContent('••••3210');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(inspect).toHaveFocus());
    expect(screen.getByRole('link', { name: 'View audit log' })).toHaveAttribute(
      'href',
      '/admin/audit',
    );
    audit.mockResolvedValue({ items: [] });
    await client.refetchQueries();
    expect(await screen.findByText('No activity has been recorded yet.')).toBeVisible();
  });

  it('keeps the counts when the other parts cannot be loaded', async () => {
    api.mockResolvedValue(overview());
    const down = new ApiError(503, 'UNAVAILABLE', 'Service is unavailable');
    for (const mock of [audit, summary, email]) mock.mockRejectedValue(down);
    open();
    expect(await screen.findByText('Could not load the activity.')).toBeVisible();
    expect(await screen.findByText('Could not load recent activity.')).toBeVisible();
    expect(card('Failed emails').getByText('Unknown')).toBeVisible();
    expect(card('Failed emails').getByText('Send history is not available')).toBeVisible();
    expect(card('Pending hosts').getByText('11')).toBeVisible();
  });

  it('shows an error without any number, and recovers on retry', async () => {
    api.mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Service is unavailable'));
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Service is unavailable');
    expect(screen.queryByRole('list', { name: 'Counts' })).not.toBeInTheDocument();
    expect(auth.refreshSession).not.toHaveBeenCalled();
    api.mockResolvedValue(overview());
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('11')).toBeVisible();
  });

  it('checks the session again after a refused request', async () => {
    api.mockRejectedValue(new ApiError(403, 'MFA_REQUIRED', 'MFA is required'));
    open();
    await waitFor(() => expect(auth.refreshSession).toHaveBeenCalled());
  });

  it('never shows one Admin the numbers loaded for another', async () => {
    api.mockResolvedValueOnce(overview());
    const { rerender } = open();
    expect(await screen.findByText('11')).toBeVisible();
    api.mockReturnValueOnce(new Promise(() => {}));
    auth.user = { id: 'admin-2', role: 'admin' };
    rerender();
    expect(screen.queryByText('11')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading dashboard' })).toBeInTheDocument();
  });
});
