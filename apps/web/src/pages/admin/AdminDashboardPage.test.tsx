import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminOverview } from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { AdminDashboardPage } from './AdminDashboardPage';

const api = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string) => api(path),
}));
const auth = { user: { id: 'admin-1', role: 'admin' }, refreshSession: vi.fn() };
vi.mock('../../lib/auth-store', () => ({ useOptionalAuth: () => ({ ...auth }) }));

function overview(changes: Partial<AdminOverview> = {}): AdminOverview {
  return {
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
    recent_activity: [
      {
        id: 'a1',
        created_at: '2026-12-22T06:30:00Z',
        actor: { id: 'admin-2', role: 'admin', display_name: '<img src=x onerror=alert(1)>' },
        action: 'host_application.needs_info',
        target_type: 'host_application',
        target_id: 'h1',
        reason: null,
        before: null,
        after: null,
      },
      {
        id: 'a2',
        created_at: '2026-12-22T06:00:00Z',
        actor: null,
        action: 'location.seed',
        target_type: 'location',
        target_id: null,
        reason: null,
        before: null,
        after: null,
      },
    ],
    ...changes,
  };
}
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
      ['Live listings', '12,34,567', '/admin/properties?status=approved'],
      ['Failed emails', '0', '/admin/email-status?status=failed'],
    ] as const) {
      expect(card(label).getByText(count)).toBeVisible();
      expect(card(label).getByRole('link')).toHaveAttribute('href', href);
    }
    expect(card('Live listings').getByText(/owner is suspended or not approved/)).toBeVisible();
  });

  it('labels the visit week in IST and gives it no link', async () => {
    api.mockResolvedValue(overview());
    open();
    await screen.findByRole('list', { name: 'Counts' });
    const visits = card('Visits this week');
    expect(visits.getByText('44')).toBeVisible();
    expect(visits.getByText(/Mon, 21 Dec – Sun, 27 Dec \(IST\)/)).toBeVisible();
    expect(visits.queryByRole('link')).not.toBeInTheDocument();
  });

  it('lists recent activity as plain text, or says that there is none', async () => {
    api.mockResolvedValue(overview());
    const { client } = open();
    expect(await screen.findByText('Host application needs info')).toBeVisible();
    expect(screen.getByText(/<img src=x onerror=alert\(1\)> \(admin\)/)).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText(/by System/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'View audit log' })).toHaveAttribute(
      'href',
      '/admin/audit',
    );
    api.mockResolvedValue(overview({ recent_activity: [] }));
    await client.refetchQueries();
    expect(await screen.findByText('No activity has been recorded yet.')).toBeVisible();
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
