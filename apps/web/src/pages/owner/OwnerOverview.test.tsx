import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Visit } from '../../../../visits';
import {
  monthlyChange,
  overviewCsv,
  seriesPoints,
  shortNames,
} from '../../components/owner/overview/overview-data';
import * as csvApi from '../../lib/audit-csv';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import * as dashboardApi from '../../lib/owner-dashboard-api';
import type {
  OwnerAnalyticsRange,
  OwnerAnalyticsResponse,
  OwnerDashboardPropertyItem,
  OwnerDashboardResponse,
} from '../../lib/owner-dashboard-api';
import * as notifications from '../../lib/notifications-context';
import * as profileApi from '../../lib/profile-api';
import * as visitsApi from '../../lib/visits-api';
import { OwnerDashboardPage } from './OwnerDashboardPage';

const OWNER = 'owner-1';

function property(
  id: string,
  name: string,
  over: Partial<OwnerDashboardPropertyItem> = {},
): OwnerDashboardPropertyItem {
  return {
    id,
    name,
    slug: id,
    status: 'approved',
    verification_status: 'verified',
    public_address_text: 'Tadong, Gangtok',
    last_availability_update_at: '2026-12-20T00:00:00Z',
    is_availability_stale: false,
    updated_at: '2026-12-20T00:00:00Z',
    total_beds: 4,
    available_beds: 1,
    pending_visit_count: 0,
    review_notes: null,
    rejection_reason: null,
    suspension_reason: null,
    cover_image_url: null,
    rooms: [
      {
        id: `${id}-room`,
        property_id: id,
        sharing_type: 'double',
        monthly_rent: 6500,
        total_beds: 4,
        available_beds: 1,
        is_active: true,
        updated_at: '2026-12-20T00:00:00Z',
      },
    ],
    ...over,
  };
}

function dashboard(over: Partial<OwnerDashboardResponse> = {}): OwnerDashboardResponse {
  const properties = over.properties ?? [
    property('p1', 'Kanchenjunga View PG', { cover_image_url: 'https://img.test/p1.jpg' }),
    property('p2', 'Pine Hostel', { status: 'pending_review' }),
    property('p3', 'Teesta House', { status: 'draft' }),
  ];
  return {
    listing_counts: {
      total: properties.length,
      draft: 1,
      pending_review: 1,
      changes_requested: 0,
      approved: 1,
      rejected: 0,
      suspended: 0,
      archived: 0,
    },
    pending_visit_requests_count: 4,
    enquiries: { supported: false, count: null, label: 'Enquiries' },
    stale_threshold_days: 14,
    needs_attention: { stale_availability: [], pending_visits: [], changes_requested: [] },
    properties,
    total_properties: properties.length,
    limit: 100,
    offset: 0,
    ...over,
  };
}

/** Nothing at first, then one view a day, then two a day in the last 30 days. */
const daily = (days: number) =>
  Array.from({ length: days }, (_, i) => ({
    period_start: new Date(Date.UTC(2026, 9, 1) + i * 86_400_000).toISOString().slice(0, 10),
    views: i < days - 60 ? 0 : i < days - 30 ? 1 : 2,
    visits: i % 10 === 0 ? 1 : 0,
  }));

function analytics(
  range: OwnerAnalyticsRange,
  over: Partial<OwnerAnalyticsResponse> = {},
): OwnerAnalyticsResponse {
  if (range !== '6m')
    return {
      ...analytics('6m'),
      range,
      bucket: 'day',
      views_series: daily(range === '30d' ? 30 : 90),
      ...over,
    };
  return {
    range,
    bucket: 'month',
    period_start: '2026-07-01',
    period_end: '2026-12-29',
    views_total: 300,
    views_previous_period: 240,
    visits_total: 12,
    views_series: ['07', '08', '09', '10', '11', '12'].map((month, i) => ({
      period_start: `2026-${month}-01`,
      views: 25 + i * 10,
      visits: i,
    })),
    properties: [{ property_id: 'p1', view_count: 300, visit_count: 12 }],
    ...over,
  };
}

function visit(n: number): Visit {
  return {
    id: `v${n}`,
    tenant_id: `t${n}`,
    tenant_name: `Asha Rai ${n}`,
    property_id: 'p1',
    property_name: 'Kanchenjunga View PG',
    room_sharing_type: 'double',
    status: 'pending',
    // 10:00 in India, on descending days, so the card has to sort them.
    effective_scheduled_datetime: `2027-01-1${9 - n}T04:30:00Z`,
  } as unknown as Visit;
}

function renderOverview() {
  const auth = {
    status: 'authenticated',
    user: { id: OWNER, role: 'owner', status: 'active', email: 'owner@example.test' },
    profile: null,
    adminMfaVerified: false,
    sessionExpired: false,
    authDisabled: false,
    errorMessage: null,
    refreshSession: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    clearExpiredNotice: vi.fn(),
  } as unknown as AuthContextValue;
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/owner']}>
          <OwnerDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

const region = (name: string) => screen.findByRole('region', { name });

describe('Owner overview', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(profileApi, 'getMyProfileApi').mockResolvedValue({
      profile: { id: 'x', user_id: OWNER, full_name: 'Tenzing Bhutia' },
      account: { user_id: OWNER, owner_application_status: 'approved' },
    } as unknown as Awaited<ReturnType<typeof profileApi.getMyProfileApi>>);
    vi.spyOn(dashboardApi, 'getOwnerDashboard').mockResolvedValue(dashboard());
    vi.spyOn(dashboardApi, 'getOwnerAnalytics').mockImplementation(async (range) =>
      analytics(range),
    );
    vi.spyOn(visitsApi, 'listVisits').mockResolvedValue({
      items: [1, 2, 3, 4].map(visit),
      total: 4,
    } as Awaited<ReturnType<typeof visitsApi.listVisits>>);
  });

  it('shows real totals and keeps the editors and alerts on the availability page', async () => {
    renderOverview();
    const stats = await region('Dashboard statistics');
    // 60 views in the last 30 days after 30 in the 30 before; requests did not change.
    await waitFor(() => expect(stats).toHaveTextContent('+100% views'));
    expect(stats).toHaveTextContent('0% requests');
    const card = (name: RegExp) => within(stats).getByRole('link', { name });
    expect(card(/Active listings/)).toHaveTextContent('1 live · 1 in review');
    expect(card(/Active listings/)).toHaveAttribute('href', '/owner/properties');
    expect(card(/Pending visits/)).toHaveTextContent('Action needed');
    expect(card(/Open beds/)).toHaveTextContent('Across 3 rooms');
    expect(card(/Open beds/)).toHaveTextContent('of 12');
    expect(card(/Unread alerts/)).toHaveTextContent('You’re all caught up');
    expect(screen.getByRole('heading', { name: 'Welcome back, Tenzing!' })).toBeVisible();
    expect(screen.queryByText('Needs attention')).not.toBeInTheDocument();
    expect(screen.queryByText(/Your listings & bed availability/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('room-availability-p1-room')).not.toBeInTheDocument();
    expect(dashboardApi.getOwnerDashboard).toHaveBeenCalledWith(
      { limit: 100, offset: 0 },
      expect.anything(),
    );
  });

  it('claims no change and draws no trend without recorded history', async () => {
    vi.mocked(dashboardApi.getOwnerAnalytics).mockImplementation(async (range) => ({
      ...analytics(range),
      views_series: analytics(range).views_series.map((b) => ({ ...b, views: 0, visits: 0 })),
    }));
    vi.mocked(dashboardApi.getOwnerDashboard).mockResolvedValue(
      dashboard({ pending_visit_requests_count: 0 }),
    );
    renderOverview();
    const stats = await region('Dashboard statistics');
    await waitFor(() => expect(dashboardApi.getOwnerAnalytics).toHaveBeenCalledTimes(2));
    expect(stats).toHaveTextContent('All clear');
    expect(stats).not.toHaveTextContent('%');
    expect(screen.queryByTestId('sparkline-views')).not.toBeInTheDocument();
  });

  it('reads the small charts on hover', async () => {
    renderOverview();
    fireEvent.pointerMove(await screen.findByTestId('sparkline-views'), { clientX: 0 });
    expect(screen.getByTestId('kpi-tooltip')).toHaveTextContent('1 Oct – 6 Oct: 0 views');
    fireEvent.pointerLeave(screen.getByTestId('sparkline-views'));
    fireEvent.pointerMove(screen.getByTestId('bed-bars'), { clientX: 0 });
    expect(screen.getByTestId('kpi-tooltip')).toHaveTextContent(
      'Kanchenjunga View PG: 1 of 4 beds open',
    );
  });

  it('shows the newest unread alert', async () => {
    vi.spyOn(notifications, 'useOptionalNotifications').mockReturnValue({
      items: [
        { id: 'n1', title: 'Old news', read_at: '2026-12-28T00:00:00Z' },
        { id: 'n2', title: 'New visit request', read_at: null },
      ],
      unreadCount: 2,
      error: null,
    } as unknown as ReturnType<typeof notifications.useOptionalNotifications>);
    renderOverview();
    const alerts = within(await region('Dashboard statistics')).getByRole('link', {
      name: /Unread alerts/,
    });
    expect(alerts).toHaveAttribute('href', '/owner/notifications');
    expect(alerts).toHaveTextContent('New visit request');
  });

  it('reads each chart by keyboard and reloads real data for another range', async () => {
    const u = userEvent.setup();
    renderOverview();
    const chart = await screen.findByRole('group', { name: /Listing views and visit requests/ });
    fireEvent.keyDown(chart, { key: 'End' });
    expect(screen.getByTestId('overview-tooltip')).toHaveTextContent(
      'December 2026 so farListing views75Visit requests57% view-to-visit rate',
    );
    fireEvent.keyDown(chart, { key: 'Escape' });

    const bars = screen.getByRole('group', { name: /Occupied and open beds by property/ });
    fireEvent.keyDown(bars, { key: 'Home' });
    expect(screen.getByTestId('overview-tooltip')).toHaveTextContent(
      'Kanchenjunga View PGOccupied3 bedsOpen1 bedFrom ₹6,500/mo',
    );
    expect(screen.getByText('75% Occupied')).toBeVisible();
    expect(screen.getByText('25% Available')).toBeVisible();

    await u.click(screen.getByRole('button', { name: 'Last 30 days' }));
    await waitFor(() =>
      expect(dashboardApi.getOwnerAnalytics).toHaveBeenLastCalledWith('30d', expect.anything()),
    );
  });

  it('exports every listing, including those beyond the loaded page', async () => {
    const u = userEvent.setup();
    const download = vi.spyOn(csvApi, 'downloadCsv').mockImplementation(() => {});
    vi.mocked(dashboardApi.getOwnerDashboard).mockImplementation(async (params) =>
      dashboard({
        properties:
          (params?.offset ?? 0) === 0 ? [property('p1', '=Danger PG')] : [property('p9', 'Last')],
        total_properties: 2,
      }),
    );
    renderOverview();
    const button = await screen.findByRole('button', { name: 'Export CSV' });
    await waitFor(() => expect(button).toBeEnabled());
    await u.click(button);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, content] = download.mock.calls[0]!;
    expect(name).toBe('dormiostay-owner-overview-6m-2026-12-29.csv');
    const rows = content.trim().split('\r\n');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toContain('300');
    expect(rows[1]).not.toMatch(/^"?=/);
    expect(rows[2]).toContain('Last');
  });

  it('keeps the dashboard usable when analytics fail, and recovers', async () => {
    const u = userEvent.setup();
    vi.mocked(dashboardApi.getOwnerAnalytics).mockRejectedValueOnce(new Error('down'));
    renderOverview();
    const charts = await region('Performance & Analytics');
    expect(await within(charts).findByRole('alert')).toHaveTextContent('Couldn’t load views');
    expect(await region('Dashboard statistics')).toHaveTextContent('1 live');
    expect(within(charts).getByRole('button', { name: 'Export CSV' })).toBeDisabled();
    expect(await region('Your properties')).toHaveTextContent('Kanchenjunga View PG');
    await u.click(within(charts).getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('group', { name: /Listing views and visit requests/ }),
    ).toBeVisible();
  });

  it('shows the three soonest requests in India time and answers them', async () => {
    const u = userEvent.setup();
    const send = vi.spyOn(visitsApi, 'sendVisitAction').mockResolvedValue(visit(4));
    renderOverview();
    const card = await region('Incoming visit requests');
    const rows = await within(card).findAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Asha Rai 4');
    expect(rows[0]).toHaveTextContent(/15 Jan.*10:00 am IST/i);
    expect(card).toHaveTextContent('4 pending');
    expect(within(rows[0]!).getByTestId('visit-dot-pending')).toBeInTheDocument();
    send.mockResolvedValueOnce({ ...visit(4), status: 'accepted' });
    await u.click(within(rows[0]!).getByRole('button', { name: 'Accept visit from Asha Rai 4' }));
    expect(send).toHaveBeenLastCalledWith(
      { role: 'owner', userId: OWNER },
      expect.objectContaining({ id: 'v4' }),
      'accepted',
      { action: 'accept' },
    );
    await waitFor(() => expect(visitsApi.listVisits).toHaveBeenCalledTimes(2));
    // The accepted visit stays in view with a teal dot, and cannot be answered twice.
    expect(await within(card).findByText('Visit accepted')).toBeVisible();
    expect(within(card).getByTestId('visit-dot-accepted')).toBeInTheDocument();
    expect(
      within(card).queryByRole('button', { name: 'Accept visit from Asha Rai 4' }),
    ).not.toBeInTheDocument();
    expect(within(card).getAllByTestId('visit-dot-pending')).toHaveLength(3);

    send.mockRejectedValueOnce(new Error('This visit was already cancelled.'));
    await u.click(screen.getByRole('button', { name: 'Decline visit from Asha Rai 3' }));
    expect(await within(card).findByRole('alert')).toHaveTextContent('already cancelled');
    expect(send.mock.lastCall?.[3]).toEqual({ action: 'reject' });
  });

  it('links each listing to the actions it supports, with a cover photo or a tile', async () => {
    renderOverview();
    const card = await region('Your properties');
    const [live, review, draft] = within(card).getAllByRole('listitem');
    const image = live!.querySelector('img')!;
    expect(image).toHaveAttribute('src', expect.stringContaining('img.test/p1.jpg'));
    act(() => void fireEvent.error(image));
    expect(within(live!).getByTestId('property-thumbnail-fallback')).toBeInTheDocument();
    expect(live).toHaveTextContent('Live');
    expect(live).toHaveTextContent('1 bed open · ₹6,500/mo');
    expect(within(live!).getByRole('img', { name: '3 of 4 beds occupied' })).toBeVisible();
    expect(within(live!).getByRole('link', { name: /^Availability/ })).toHaveAttribute(
      'href',
      '/owner/availability?property=p1',
    );
    expect(review).toHaveTextContent('In review');
    expect(within(review!).queryByRole('link', { name: /^Availability/ })).toBeNull();
    expect(within(review!).getByRole('link', { name: /^View status/ })).toHaveAttribute(
      'href',
      '/owner/properties/p2/edit',
    );
    expect(within(draft!).getByRole('link', { name: 'Edit Teesta House' })).toBeVisible();
  });

  it('shows an empty ring and a first step when there is nothing yet', async () => {
    vi.mocked(dashboardApi.getOwnerDashboard).mockResolvedValue(dashboard({ properties: [] }));
    vi.mocked(dashboardApi.getOwnerAnalytics).mockImplementation(async (range) =>
      analytics(range, { views_total: 0, visits_total: 0, properties: [] }),
    );
    renderOverview();
    expect(await screen.findByText('Add rooms to track occupancy')).toBeVisible();
    expect(await screen.findByText(/No listing views or visit requests/)).toBeVisible();
    expect(screen.getByRole('link', { name: /Create your first property/ })).toHaveAttribute(
      'href',
      '/owner/properties/new',
    );
  });
});

describe('overview data', () => {
  it('sums 90 days into 15 points without losing any view', () => {
    const start = Date.UTC(2026, 9, 1);
    const points = seriesPoints(
      analytics('90d', {
        bucket: 'day',
        views_series: Array.from({ length: 90 }, (_, i) => ({
          period_start: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
          views: i,
          visits: 1,
        })),
      }),
    );
    expect(points).toHaveLength(15);
    expect(points[0]).toMatchObject({ title: '1 Oct – 6 Oct', views: 15, visits: 6 });
    expect(points.reduce((sum, p) => sum + p.views, 0)).toBe((89 * 90) / 2);
  });

  it('computes changes only from a real earlier period', () => {
    expect(monthlyChange(undefined, 'views')).toBeNull();
    // Monthly buckets and short ranges cannot hold two 30-day periods.
    expect(monthlyChange(analytics('6m'), 'views')).toBeNull();
    expect(monthlyChange(analytics('30d'), 'views')).toBeNull();
    expect(monthlyChange(analytics('90d'), 'views')).toBe(100);
    expect(monthlyChange(analytics('90d', { views_series: daily(60) }), 'views')).toBe(100);
    const fresh = daily(90).map((day, i) => ({ ...day, views: i < 60 ? 0 : 5 }));
    expect(monthlyChange(analytics('90d', { views_series: fresh }), 'views')).toBeNull();
  });

  it('labels bars with whole words or distinct initials, never a cut-off name', () => {
    expect(shortNames(['Kanchenjunga View PG', 'Pine Hostel'], 8)).toEqual(['KVP', 'Pine']);
    expect(shortNames(['Sunrise PG', 'Sunrise Hostel'], 8)).toEqual(['SP', 'SH']);
    expect(shortNames(['Sunrise PG', 'Snow Peak'], 3)).toEqual(['SP 1', 'SP 2']);
  });

  it('writes one row per listing, with zero for listings nobody viewed', () => {
    const rows = overviewCsv(
      [property('p1', 'A, B'), property('p2', 'C', { rooms: [] })],
      analytics('6m'),
    ).split('\r\n');
    expect(rows[1]).toContain('"A, B"');
    expect(rows[1]).toContain('2026-07-01 to 2026-12-29');
    expect(rows[2]).toMatch(/0/);
  });
});
