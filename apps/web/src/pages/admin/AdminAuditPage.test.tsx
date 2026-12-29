import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditActor, AuditLogItem } from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { auditSummary } from '../../lib/audit-summary.fixture';
import { AdminAuditPage } from './AdminAuditPage';

// The list has a mock of its own, so that its calls can be counted and answered in order.
const api = vi.fn<(path: string) => Promise<unknown>>();
const summary = vi.fn<(path: string) => Promise<unknown>>();
const email = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string) =>
    (path.startsWith('/admin/audit?') ? api : path.startsWith('/admin/audit/') ? summary : email)(
      path,
    ),
}));
const auth = { user: { id: 'admin-1', role: 'admin' }, refreshSession: vi.fn() };
vi.mock('../../lib/auth-store', () => ({ useOptionalAuth: () => ({ ...auth }) }));

const ACTOR = '11111111-1111-4111-8111-111111111111';
const TARGET = '22222222-2222-4222-8222-222222222222';

const PEMA: AuditActor = {
  id: ACTOR,
  role: 'admin',
  display_name: 'Pema Lhamo',
  email: 'pema@example.com',
  phone: '+91 98000 03210',
  avatar_url: 'https://res.cloudinary.com/demo/pema.jpg',
};

function entry(changes: Partial<AuditLogItem> = {}): AuditLogItem {
  return {
    id: 'e1',
    created_at: '2026-12-22T06:30:00Z',
    actor: PEMA,
    target_user: null,
    action: 'property.approve',
    target_type: 'property',
    target_id: TARGET,
    reason: 'Photos match',
    before: { status: 'pending_review', review_version: 1, available_beds: 4 },
    after: { status: 'approved', review_version: 1, aliases: ['MG Marg'] },
    ...changes,
  };
}
const EMAIL = {
  counts: { queued: 2, sending: 1, accepted_by_provider: 3, delivered: 40, failed: 1 },
  delivered_24h: 4,
  failed_24h: 0,
  oldest_queued_at: null,
  stale_queued: 0,
  hourly_sends: Array.from({ length: 24 }, (_, hour) => (hour === 20 ? 4 : 0)),
};
const respond = (items: AuditLogItem[], total = items.length, total_capped = false) =>
  api.mockResolvedValue({ items, total, total_capped, limit: 25, offset: 0 });

function open(state?: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[{ pathname: '/admin/audit', state }]}>
        <AdminAuditPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(wrap());
  return { client, rerender: () => view.rerender(wrap()) };
}
const params = (mock: typeof api) =>
  Object.fromEntries(new URLSearchParams(mock.mock.calls.at(-1)?.[0].split('?')[1]));
/** The last list request. The default period is checked here once, and is left out of the result. */
const last = () => {
  const sent = params(api);
  if (!sent.date_from) expect(sent.window).toBe('7d');
  delete sent.window;
  return sent;
};
const list = () => within(screen.getByRole('list', { name: 'Audit entries' }));
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const role = (name: string) =>
  userEvent.click(
    within(screen.getByRole('group', { name: 'Actor role' })).getByRole('button', { name }),
  );
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('AdminAuditPage', () => {
  beforeEach(() => {
    api.mockReset();
    auth.user = { id: 'admin-1', role: 'admin' };
    auth.refreshSession.mockReset();
    summary.mockReset().mockResolvedValue(auditSummary());
    email.mockReset().mockResolvedValue({ items: [], summary: EMAIL });
    respond([entry()]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows an entry with its changes, and offers no way to edit or delete it', async () => {
    open();
    expect(screen.getByRole('status', { name: 'Loading audit log' })).toBeInTheDocument();
    const item = within(await screen.findByRole('list', { name: 'Audit entries' }));
    expect(item.getByRole('heading', { name: /^Property approved/ })).toBeVisible();
    expect(item.getByText('Pending review')).toBeVisible();
    expect(item.getByText('Approved')).toBeVisible();
    expect(item.queryByText(/pending_review/)).not.toBeInTheDocument();
    expect(item.getByText('Property')).toBeVisible();
    expect(item.getByTitle(TARGET)).toHaveTextContent('22222222…2222');
    expect(last()).toEqual({ limit: '25', offset: '0' });
    expect(
      list()
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual([`Copy ID ${TARGET}`, 'Only this actor', 'Inspect: Property approved']);
    expect(screen.queryByRole('button', { name: /edit|delete|remove/i })).not.toBeInTheDocument();
  });

  it('renders every value as plain text', async () => {
    const html = '<img src=x onerror=alert(1)>';
    respond([
      entry({
        actor: {
          id: ACTOR,
          role: html,
          display_name: html,
          email: html,
          phone: html,
          avatar_url: null,
        },
        action: html,
        target_type: html,
        target_id: html,
        reason: html,
        before: { [html]: html },
        after: null,
      }),
      entry({ id: 'e2', actor: null, target_id: null, before: null, after: null }),
    ]);
    open();
    expect((await screen.findAllByText(html)).length).toBeGreaterThan(1);
    expect(document.querySelector('img, script')).toBeNull();
    await userEvent.click(screen.getAllByRole('heading', { level: 3 })[0]!);
    expect(await screen.findByRole('dialog')).toHaveTextContent(html);
    expect(document.querySelector('img, script')).toBeNull();
  });

  it('applies all filters together and clears them', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await click('Filters');
    await userEvent.selectOptions(screen.getByLabelText('Action'), 'property.submitted');
    await userEvent.selectOptions(screen.getByLabelText('Target type'), 'property');
    expect(api).toHaveBeenCalledTimes(1); // nothing is sent before Apply
    await click('Apply');
    expect(screen.queryByRole('form', { name: 'More filters' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Filters · 2' })).toHaveFocus();
    await role('Owner');
    await userEvent.type(screen.getByLabelText('Target ID'), ` ${TARGET} {Enter}`);
    await waitFor(() =>
      expect(last()).toEqual({
        actor_role: 'owner',
        action: 'property.submitted',
        target_type: 'property',
        target_id: TARGET,
        limit: '25',
        offset: '0',
      }),
    );
    expect(screen.getByLabelText('Target ID')).toHaveFocus();
    await click('Clear all');
    await waitFor(() => expect(last()).toEqual({ limit: '25', offset: '0' }));
    expect(screen.getByLabelText('Target ID')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Filters' })).toBeVisible();
  });

  it('filters by role on the server with one press', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    const tabs = within(screen.getByRole('group', { name: 'Actor role' }));
    expect(tabs.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    await click('Only this actor');
    await userEvent.click(tabs.getByRole('button', { name: 'Admin' }));
    await waitFor(() =>
      expect(last()).toEqual({ actor_role: 'admin', actor_id: ACTOR, limit: '25', offset: '0' }),
    );
    // Pema is not a system actor, so keeping both filters could never match.
    await userEvent.click(tabs.getByRole('button', { name: 'System' }));
    await waitFor(() => expect(last()).toEqual({ actor_role: 'system', limit: '25', offset: '0' }));
    expect(tabs.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
    expect(tabs.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(tabs.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(last()).toEqual({ limit: '25', offset: '0' }));
  });

  it('keeps more filters collapsed, and drops unapplied choices when closed', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Action')).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.selectOptions(screen.getByLabelText('Action'), 'property.approve');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByLabelText('Action')).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
    await userEvent.click(toggle);
    expect(screen.getByLabelText('Action')).toHaveValue('');
    await userEvent.click(screen.getByRole('heading', { level: 1 }));
    expect(screen.queryByLabelText('Action')).not.toBeInTheDocument();
    expect(api).toHaveBeenCalledTimes(1);

    await userEvent.click(toggle);
    await userEvent.selectOptions(screen.getByLabelText('Target type'), 'report');
    await click('Apply');
    await waitFor(() => expect(last()).toMatchObject({ target_type: 'report' }));
    await click('Filters · 1');
    await click('Reset');
    await waitFor(() => expect(last()).toEqual({ limit: '25', offset: '0' }));
  });

  it('explains an invalid ID or date range and sends nothing', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await userEvent.type(screen.getByLabelText('Target ID'), 'someone@example.com{Enter}');
    expect(screen.getByText('Enter the full ID, as copied from an entry.')).toBeVisible();
    expect(screen.getByLabelText('Target ID')).toBeInvalid();
    await click('Clear target ID');
    expect(screen.getByLabelText('Target ID')).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await click('Custom');
    fill('From', '2026-12-22');
    fill('To', '2026-12-21');
    await click('Apply');
    expect(screen.getByText('The last day cannot be before the first day.')).toBeVisible();
    fill('From', '2025-01-01');
    await click('Apply');
    expect(screen.getByText('Choose at most 366 days.')).toBeVisible();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('filters by an actor chosen from a row and can stop', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await click('Only this actor');
    await waitFor(() => expect(last()).toMatchObject({ actor_id: ACTOR, offset: '0' }));
    const chip = await screen.findByRole('button', { name: 'Remove filter Actor: Pema Lhamo' });
    expect(chip).toHaveTextContent('Actor: Pema Lhamo');
    await userEvent.click(chip);
    await waitFor(() => expect(last()).not.toHaveProperty('actor_id'));
    expect(screen.queryByText(/^Actor: /)).not.toBeInTheDocument();
  });

  it('moves between pages and starts again when a filter changes', async () => {
    respond([entry()], 60);
    open();
    expect(await screen.findByText('Page 1 of 3')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await click('Next page');
    expect(await screen.findByText('Page 2 of 3')).toBeVisible();
    await click('Next page');
    expect(await screen.findByText('Page 3 of 3')).toBeVisible();
    expect(last().offset).toBe('50');
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    await click('Previous page');
    expect(await screen.findByText('Page 2 of 3')).toBeVisible();
    await click('Only this actor');
    expect(await screen.findByText('Page 1 of 3')).toBeVisible();
    expect(last()).toMatchObject({ actor_id: ACTOR, offset: '0' });
  });

  it('stops at offset 10,000 and asks for a date range', async () => {
    respond([entry()], 10_051, true); // the server stops counting here
    open();
    const prompt = 'Choose a date range to see older entries.';
    // Every page up to the limit is opened with the real button.
    for (let page = 1; page <= 400; page += 1) {
      await screen.findByText(`Page ${page} of 403+`);
      if (page === 400) expect(screen.queryByText(prompt)).not.toBeInTheDocument();
      fireEvent.click(screen.getByTitle('Next'));
    }
    expect(await screen.findByText('Page 401 of 403+')).toBeVisible();
    expect(last()).toEqual({ limit: '25', offset: '10000' });
    expect(screen.getByText(prompt)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    const sent = api.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(api).toHaveBeenCalledTimes(sent);
  }, 30_000);

  it('distinguishes an empty log from filters without a match', async () => {
    respond([]);
    open();
    expect(await screen.findByText('No entries')).toBeVisible();
    await role('Tenant');
    expect(await screen.findByText('No audit events match your filters')).toBeVisible();
    respond([entry()]);
    await click('Reset filters');
    expect(await screen.findByRole('heading', { name: /^Property approved/ })).toBeVisible();
    expect(last()).toEqual({ limit: '25', offset: '0' });
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('recovers from an error, and checks the session after a refusal', async () => {
    api.mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Service is unavailable'));
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Service is unavailable');
    expect(auth.refreshSession).not.toHaveBeenCalled();
    api.mockRejectedValueOnce(new ApiError(401, 'SESSION_EXPIRED', 'Session expired'));
    await click('Retry');
    await waitFor(() => expect(auth.refreshSession).toHaveBeenCalled());
    await click('Retry');
    expect(await screen.findByRole('list', { name: 'Audit entries' })).toBeVisible();
  });

  it('applies one period to the counts, the charts and the list', async () => {
    open();
    const cards = within(await screen.findByRole('list', { name: 'Audit summary' }));
    await screen.findByText('+25%');
    expect(params(summary)).toEqual({ window: '7d' });
    const card = (name: string) => cards.getByRole('heading', { name }).closest('li')!;
    expect(card('Events (7d)')).toHaveTextContent('25');
    expect(card('Events (7d)')).toHaveTextContent('20 in the period before');
    expect(card('Security & MFA')).toHaveTextContent('64%16');
    expect(card('Recovery Used')).toHaveTextContent('Review1');
    await waitFor(() =>
      expect(card('Email Outbox')).toHaveTextContent('3 queued1 failed3 waiting · sends (24h)'),
    );
    expect(email).toHaveBeenCalledWith('/admin/email-status?limit=1');

    const period = within(screen.getByRole('group', { name: 'Period' }));
    await userEvent.click(period.getByRole('button', { name: '24h' }));
    await waitFor(() => expect(params(summary)).toEqual({ window: '24h' }));
    expect(params(api)).toEqual({ window: '24h', limit: '25', offset: '0' });
    await click('Custom');
    fill('From', '2026-12-01');
    fill('To', '2026-12-05');
    await click('Apply');
    const days = { date_from: '2026-12-01', date_to: '2026-12-05' };
    await waitFor(() => expect(params(summary)).toEqual(days));
    expect(params(api)).toEqual({ ...days, limit: '25', offset: '0' });
    expect(screen.getByRole('heading', { name: 'Events (custom)' })).toBeVisible();
    expect(period.getByRole('button', { name: 'Custom' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('is honest about a period without events or a period before it', async () => {
    const zero = { security: 0, moderation: 0, system: 0 };
    summary.mockResolvedValue(
      auditSummary({
        total: 0,
        previous_total: 0,
        recovery_used: 0,
        categories: zero,
        actors: { admin: 0, system: 0, owner: 0, tenant: 0 },
        buckets: auditSummary().buckets.map(({ start }) => ({ start, ...zero, recovery_used: 0 })),
      }),
    );
    open();
    expect(await screen.findByText('No events in this period')).toBeVisible();
    expect(screen.getByText('No prior')).toBeVisible();
    expect(screen.getByText('None')).toBeVisible();
    expect(screen.queryByText('Review')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/NaN|Infinity/);
  });

  it('reads the chart by keyboard and as a table', async () => {
    open();
    const chart = await screen.findByRole('group', { name: /^Event chart/ });
    chart.focus();
    await userEvent.keyboard('{End}{ArrowLeft}');
    const tooltip = screen.getByTestId('chart-tooltip');
    expect(tooltip).toHaveTextContent('Sat, 26 Dec 2026Security6Moderation5System0Total11');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('chart-tooltip')).not.toBeInTheDocument();
    await click('Table');
    expect(screen.getAllByRole('row')).toHaveLength(8);
    expect(screen.getByRole('row', { name: /^Mon, 21 Dec 2026/ })).toHaveTextContent('2013');
  });

  it('filters the list from the breakdown, and leaves the counts as they are', async () => {
    open();
    const roles = within(await screen.findByRole('list', { name: 'Events by role' }));
    const owner = roles.getByRole('button', { name: /^Owner/ });
    expect(owner).toHaveTextContent('Owner520%');
    await userEvent.click(owner);
    await waitFor(() => expect(last()).toMatchObject({ actor_role: 'owner' }));
    expect(owner).toHaveAttribute('aria-pressed', 'true');
    expect(summary).toHaveBeenCalledTimes(1);
    fireEvent.click(document.querySelector('circle[data-role="system"]')!);
    await waitFor(() => expect(last()).toMatchObject({ actor_role: 'system' }));
    fireEvent.click(document.querySelector('circle[data-role="system"]')!);
    await waitFor(() => expect(last()).not.toHaveProperty('actor_role'));
  });

  it('keeps the list when the counts fail, and never shows old counts as current', async () => {
    summary.mockRejectedValue(new ApiError(503, 'UNAVAILABLE', 'Service is unavailable'));
    email.mockRejectedValue(new ApiError(503, 'UNAVAILABLE', 'Service is unavailable'));
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the summary.');
    expect(await screen.findByRole('list', { name: 'Audit entries' })).toBeVisible();
    expect(await screen.findAllByText('Not available')).toHaveLength(4);
  });

  it('opens with the filter that the header search chose, for the last 12 months', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-27T14:10:00Z'));
    open({ audit: { target_id: TARGET } });
    await screen.findByRole('list', { name: 'Audit entries' });
    expect(last()).toEqual({
      target_id: TARGET,
      date_from: '2025-12-27',
      date_to: '2026-12-27',
      limit: '25',
      offset: '0',
    });
  });

  it('exports every page of the shown list without personal data', async () => {
    let saved: Blob | undefined;
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => {
          saved = blob;
          return 'blob:audit';
        },
        revokeObjectURL: () => {},
      }),
    );
    const link = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await role('Admin');
    await waitFor(() => expect(last()).toMatchObject({ actor_role: 'admin' }));
    const page = Array.from({ length: 50 }, (_, i) => entry({ id: `id-${i}` }));
    api.mockResolvedValueOnce({ items: page, total: 51 });
    api.mockResolvedValueOnce({ items: [page[49], entry({ id: 'id-50' })], total: 51 });
    await click('Export CSV');
    expect(await screen.findByText('Saved 51 events.')).toBeVisible();
    expect(last()).toEqual({ actor_role: 'admin', limit: '50', offset: '50' });
    expect(link).toHaveBeenCalledOnce();
    const text = await saved!.text();
    expect(text.trim().split('\r\n')).toHaveLength(52);
    expect(text).toContain(ACTOR);
    expect(text).not.toMatch(/Pema|pema@|98000|Photos match|pending_review/);
  });

  it('says how many events the file holds, and names the limit only when it was reached', async () => {
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:audit', revokeObjectURL: () => {} }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    const page = (from: number, length: number) =>
      Array.from({ length }, (_, i) => entry({ id: `id-${from + i}` }));
    // An event that was written after the first page moves the second one.
    api.mockResolvedValueOnce({ items: page(0, 50), total: 60 });
    api.mockResolvedValueOnce({ items: page(49, 11), total: 61 });
    await click('Export CSV');
    expect(await screen.findByText('Saved 60 events.')).toBeVisible();
    api.mockImplementation(async (path) => {
      const offset = Number(new URLSearchParams(path.split('?')[1]).get('offset'));
      return { items: page(offset, 50), total: 1200 };
    });
    await click('Export CSV');
    expect(
      await screen.findByText(
        'Saved 1,000 events, the most that one file holds. Choose a shorter period for the rest.',
      ),
    ).toBeVisible();
  });

  it('describes a confirmed bed count and a sanction without opening the details', async () => {
    const room = { action: 'room.availability_updated', target_type: 'room_configuration' };
    respond([
      entry({
        ...room,
        reason: null,
        before: { property_id: 'p', available_beds: 1, total_beds: 4 },
        after: { property_id: 'p', available_beds: 1 },
      }),
      entry({
        ...{ id: 'e2', action: 'report.resolved', target_type: 'report' },
        before: { status: 'pending', review_version: 1 },
        after: { status: 'resolved', review_version: 2, decision: 'hide_listing' },
      }),
    ]);
    open();
    const inspect = await screen.findByRole('button', {
      name: 'Inspect: Room availability confirmed',
    });
    const [first, second] = list()
      .getAllByRole('button', { name: /^Inspect/ })
      .map((button) => button.closest('li')!);
    expect(first).toHaveTextContent('No change: 1 bed available');
    expect(second).toHaveTextContent('DecisionHide listing');
    await userEvent.click(inspect);
    const drawer = within(
      await screen.findByRole('dialog', { name: 'Room availability confirmed' }),
    );
    // The entry records the total only next to the old count; the total itself did not change.
    expect(drawer.getByText('Total beds').parentElement).toHaveTextContent(
      'Total beds4not part of this update',
    );
    expect(drawer.getByText('Available beds').parentElement).toHaveTextContent(/^Available beds1$/);
  });

  it('drops entries and filters when the Admin changes', async () => {
    const { rerender } = open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await click('Only this actor');
    await screen.findByRole('button', { name: 'Remove filter Actor: Pema Lhamo' });
    api.mockReturnValue(new Promise(() => {}));
    auth.user = { id: 'admin-2', role: 'admin' };
    rerender();
    expect(screen.queryByText(/Pema Lhamo/)).not.toBeInTheDocument();
    expect(last()).toEqual({ limit: '25', offset: '0' });
  });

  it('shows a system entry without any blank account field', async () => {
    respond([
      entry({
        actor: null,
        action: 'location.seed',
        target_type: 'location',
        before: null,
        after: { id: TARGET, name: 'Sichey', type: 'neighbourhood', is_active: true },
      }),
    ]);
    open();
    expect(await screen.findByRole('button', { name: 'Inspect: Location seeded' })).toBeVisible();
    expect(screen.getByText('Automated')).toBeVisible();
    expect(list().getByText('Location')).toBeVisible();
    expect(screen.getByText('Sichey · Neighbourhood · Active')).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button', { name: /phone|Only this actor/ })).not.toBeInTheDocument();
  });

  it('shows who acted once, and no profile link because no such page exists', async () => {
    open();
    expect(await screen.findByText('Pema Lhamo')).toBeVisible();
    const address = screen.getByText('pema@example.com');
    expect(address).toHaveAttribute('title', 'pema@example.com');
    expect(address).toHaveClass('min-w-0', 'truncate');
    expect(screen.getByRole('button', { name: 'Only this actor' })).toHaveAccessibleDescription(
      'Pema Lhamo',
    );
    expect(
      within(screen.getByRole('list', { name: 'Audit entries' })).getAllByText('Admin'),
    ).toHaveLength(1);
    const avatar = document.querySelector('img')!;
    expect(avatar).toHaveAttribute('src', PEMA.avatar_url);
    expect(avatar).toHaveAttribute('referrerpolicy', 'no-referrer');
    fireEvent.error(avatar);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText('PL')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('leaves out a missing phone and avatar, and shows an email used as the name once', async () => {
    const actor = { ...PEMA, display_name: 'pema@example.com', phone: null, avatar_url: null };
    respond([entry({ actor })]);
    open();
    expect(await screen.findAllByText('pema@example.com')).toHaveLength(1);
    expect(screen.getByText('P')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button', { name: /phone/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/•/)).not.toBeInTheDocument();
  });

  it('shows only the name when an account has no email address', async () => {
    respond([entry({ actor: { ...PEMA, email: null } })]);
    open();
    const name = await screen.findByText('Pema Lhamo');
    expect(name.closest('div')).toHaveTextContent(/^Pema LhamoAdmin$/);
    expect(screen.getByRole('button', { name: 'Only this actor' })).toBeVisible();
  });

  it('colours a row by its target and the actor by role', async () => {
    const user = { target_type: 'user', target_user: null };
    const as = (role: string) => ({ ...PEMA, role, avatar_url: null });
    const rows: [string, string, Partial<AuditLogItem>][] = [
      ['violet', 'violet', { ...user, action: 'admin_mfa_verified', actor: as('admin') }],
      ['amber', 'violet', { ...user, action: 'admin_recovery_code_used', actor: as('admin') }],
      ['emerald', 'slate', { target_type: 'location', action: 'location.seed', actor: null }],
      ['blue', 'blue', { action: 'property.submitted', actor: as('owner') }],
      ['rose', 'violet', { action: 'property.reject', actor: as('admin') }],
      ['slate', 'emerald', { target_type: 'new_thing', action: 'x', actor: as('tenant') }],
    ];
    respond(rows.map(([, , changes], index) => entry({ id: `r${index}`, ...changes })));
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    const items = list()
      .getAllByRole('button', { name: /^Inspect/ })
      .map((button) => button.closest('li')!);
    rows.forEach(([hue, role], index) => {
      const row = items[index]!;
      expect(row).toHaveClass(`before:bg-${hue}-500`, `from-${hue}-50`);
      const soft = [`bg-${hue}-100`, `border-${hue}-200`, `text-${hue}-800`];
      expect(row.querySelector('svg')!.parentElement).toHaveClass(...soft);
      expect(row.querySelector('[title].rounded-full')).toHaveClass(...soft);
      expect(row.querySelector('h3 [aria-hidden]')).toHaveClass(`bg-${hue}-500`);
      const pill = within(row).getByText(/^(Admin|Owner|Tenant|Automated)$/);
      expect(pill).toHaveClass(`bg-${role}-100`, `text-${role}-800`);
      expect(row.querySelector('.h-7.w-7')).toHaveClass(`bg-${role}-100`, `text-${role}-800`);
    });
  });

  it('shows a phone number only in the details, masked until it is revealed', async () => {
    open();
    const inspect = await screen.findByRole('button', { name: 'Inspect: Property approved' });
    expect(screen.queryByText(/3210/)).not.toBeInTheDocument();
    await userEvent.click(inspect);
    expect(await screen.findByText('••••3210')).toBeVisible();
    expect(screen.queryByText('+91 98000 03210')).not.toBeInTheDocument();
    const reveal = screen.getByRole('button', { name: 'Reveal phone number of Pema Lhamo' });
    expect(reveal).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(reveal);
    expect(screen.getByText('+91 98000 03210')).toBeVisible();
    const hide = screen.getByRole('button', { name: 'Hide phone number of Pema Lhamo' });
    expect(hide).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(hide);
    expect(screen.getByText('••••3210')).toBeVisible();
  });

  it('copies the full target ID, and shows it when copying is refused', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    open();
    const copy = await screen.findByRole('button', { name: `Copy ID ${TARGET}` });
    fireEvent.click(copy);
    expect(await screen.findByRole('button', { name: `Copied ID ${TARGET}` })).toHaveTextContent(
      'Copied',
    );
    expect(writeText).toHaveBeenCalledWith(TARGET);
    writeText.mockRejectedValue(new Error('denied'));
    fireEvent.click(copy);
    expect(await screen.findByText(TARGET)).toBeVisible();
    expect(copy).toHaveTextContent('Copy ID');
  });

  it('names the affected account, or says that it is the own account', async () => {
    const tashi = {
      id: TARGET,
      role: 'owner',
      display_name: 'Tashi',
      email: 'tashi@example.com',
      avatar_url: null,
    };
    const user = { target_type: 'user', before: null, after: null };
    respond([
      entry({ ...user, action: 'owner.suspended', target_user: tashi }),
      entry({
        ...user,
        id: 'e2',
        action: 'admin_mfa_enabled',
        target_id: ACTOR,
        target_user: PEMA,
      }),
    ]);
    open();
    expect(await screen.findByText('User · Tashi')).toHaveAttribute(
      'title',
      'User · Tashi (tashi@example.com)',
    );
    expect(screen.getByRole('heading', { name: /^Admin MFA enabled/ })).toBeVisible();
    expect(screen.getByText('User · Own account')).toBeVisible();
  });

  it('removes one filter chip at a time, or all of them', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await click('Only this actor');
    await role('Admin');
    await click('Filters');
    await userEvent.selectOptions(screen.getByLabelText('Target type'), 'property');
    await click('Apply');
    await click('Remove filter Role: Admin');
    await waitFor(() =>
      expect(last()).toEqual({
        actor_id: ACTOR,
        target_type: 'property',
        limit: '25',
        offset: '0',
      }),
    );
    await click('Clear all');
    await waitFor(() => expect(last()).toEqual({ limit: '25', offset: '0' }));
    expect(screen.queryByRole('group', { name: 'Active filters' })).not.toBeInTheDocument();
  });

  it('refreshes the list, and keeps it on screen when a refresh fails', async () => {
    const { client } = open();
    await screen.findByRole('list', { name: 'Audit entries' });
    api.mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Service is unavailable'));
    await client.refetchQueries({ queryKey: ['admin'], type: 'active' }); // the header's button
    expect(await screen.findByRole('alert')).toHaveTextContent('Service is unavailable');
    expect(screen.getByText('Pema Lhamo')).toBeVisible();
    api.mockRejectedValueOnce(new ApiError(403, 'MFA_REQUIRED', 'MFA required'));
    await click('Retry');
    await waitFor(() => expect(screen.queryByText('Pema Lhamo')).not.toBeInTheDocument());
    expect(auth.refreshSession).toHaveBeenCalled();
  });

  it('groups entries by day in IST', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-27T14:10:00Z'));
    respond([
      entry({ created_at: '2026-12-27T13:48:00Z' }),
      entry({ id: 'e2', created_at: '2026-12-26T18:30:00Z' }), // midnight in IST
      entry({ id: 'e3', created_at: '2026-12-26T18:29:00Z' }),
      entry({ id: 'e4', created_at: '2026-12-15T06:00:00Z' }),
    ]);
    open();
    const today = await screen.findByRole('list', { name: 'Today · 27 Dec 2026' });
    expect(within(today).getAllByRole('listitem')).toHaveLength(2);
    expect(within(today).getByText('22m ago')).toBeVisible();
    expect(within(today).getByText('7:18 pm')).toBeVisible();
    expect(within(today).getByTitle('27 Dec 2026, 7:18 pm IST')).toBeVisible();
    expect(screen.getByText('2 events on this page')).toBeVisible();
    expect(screen.getAllByText('1 event on this page')).toHaveLength(2);
    expect(screen.getByRole('list', { name: 'Yesterday · 26 Dec 2026' })).toBeVisible();
    expect(screen.getByRole('list', { name: 'Tuesday · 15 Dec 2026' })).toBeVisible();
  });

  it('opens the details from the keyboard, and returns the focus on Escape', async () => {
    const id = '99999999-9999-4999-8999-999999999999';
    respond([entry({ id, created_at: '2026-12-27T13:58:00Z' })]);
    open();
    const row = await screen.findByRole('button', { name: 'Inspect: Property approved' });
    row.focus();
    await userEvent.keyboard('{Enter}');
    const drawer = within(await screen.findByRole('dialog', { name: 'Property approved' }));
    expect(drawer.getByText('27 Dec 2026, 7:28:00 pm IST')).toBeVisible();
    expect(drawer.getByText('27 Dec 2026, 1:58:00 pm UTC')).toBeVisible();
    expect(drawer.getByText('pema@example.com')).toBeVisible();
    expect(drawer.getByText('••••3210')).toBeVisible();
    expect(drawer.getByText('Photos match')).toBeVisible();
    expect(drawer.getByText('Pending review')).toBeVisible();
    expect(drawer.getByText('Approved')).toBeVisible();
    expect(drawer.getByText('v1')).toBeVisible(); // unchanged
    expect(drawer.getByText('MG Marg')).toBeVisible();
    expect(drawer.getByText('4').parentElement).toHaveTextContent('4not part of this update');
    expect(drawer.getByText(TARGET)).toBeVisible();
    expect(drawer.getByText(id)).toBeVisible();
    expect(drawer.getByRole('button', { name: `Copy event ID ${id}` })).toBeVisible();
    expect(drawer.queryByRole('link')).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Inspect: Property approved' })).toHaveFocus(),
    );
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('opens the details from anywhere on the row, but not from its own controls', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: `Copy ID ${TARGET}` }));
    expect(await screen.findByText('Copied')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Only this actor' }));
    await waitFor(() => expect(last()).toMatchObject({ actor_id: ACTOR }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByText('Photos match'));
    expect(await screen.findByRole('dialog')).toBeVisible();
  });

  it('filters by the actor from the details, and closes them', async () => {
    open();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Inspect: Property approved' }),
    );
    await click('Filter by this actor');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(last()).toMatchObject({ actor_id: ACTOR, offset: '0' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Inspect: Property approved' }),
    );
    expect(screen.queryByRole('button', { name: 'Filter by this actor' })).not.toBeInTheDocument();
  });

  it('shows the targeted account in full in the details, without a phone number', async () => {
    const email = 'a-very-long-address-without-a-name@guesthouse-example.com';
    const target_user = { id: TARGET, role: 'owner', display_name: email, email, avatar_url: null };
    respond([
      entry({
        action: 'owner.suspended',
        target_type: 'user',
        target_user,
        before: { status: 'active' },
        after: { status: 'suspended', sessions_revoked: 2 },
      }),
    ]);
    open();
    // Long text is cut with an ellipsis in the row, and is complete in its tooltip.
    const inRow = await screen.findByText(`User · ${email}`);
    expect(inRow).toHaveClass('truncate', 'min-w-0');
    expect(inRow).toHaveAttribute('title', expect.stringContaining(email));
    expect(screen.getByText('2 sessions revoked')).toBeVisible();
    await click('Inspect: Owner suspended');
    const target = within(screen.getByRole('region', { name: 'Target' }));
    expect(target.getByText(email)).not.toHaveClass('truncate');
    expect(target.getByText('Owner')).toBeVisible();
    expect(target.queryByRole('button', { name: /phone/ })).not.toBeInTheDocument();
  });
});
