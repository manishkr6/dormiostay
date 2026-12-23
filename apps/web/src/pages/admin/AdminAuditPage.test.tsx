import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditEntry } from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { AdminAuditPage } from './AdminAuditPage';

const api = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string) => api(path),
}));
const auth = { user: { id: 'admin-1', role: 'admin' }, refreshSession: vi.fn() };
vi.mock('../../lib/auth-store', () => ({ useOptionalAuth: () => ({ ...auth }) }));

const ACTOR = '11111111-1111-4111-8111-111111111111';
const TARGET = '22222222-2222-4222-8222-222222222222';

function entry(changes: Partial<AuditEntry> = {}): AuditEntry {
  return {
    id: 'e1',
    created_at: '2026-12-22T06:30:00Z',
    actor: { id: ACTOR, role: 'admin', display_name: 'Pema Lhamo' },
    action: 'property.approve',
    target_type: 'property',
    target_id: TARGET,
    reason: 'Photos match',
    before: { status: 'pending_review', review_version: 1, available_beds: 4 },
    after: { status: 'approved', review_version: 1, aliases: ['MG Marg'] },
    ...changes,
  };
}
const respond = (items: AuditEntry[], total = items.length, total_capped = false) =>
  api.mockResolvedValue({ items, total, total_capped, limit: 25, offset: 0 });

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminAuditPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(wrap());
  return () => view.rerender(wrap());
}
const last = () =>
  Object.fromEntries(new URLSearchParams(api.mock.calls.at(-1)?.[0].split('?')[1]));
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('AdminAuditPage', () => {
  beforeEach(() => {
    api.mockReset();
    auth.user = { id: 'admin-1', role: 'admin' };
    auth.refreshSession.mockReset();
    respond([entry()]);
  });

  it('shows an entry with its changes, and offers no way to edit or delete it', async () => {
    open();
    expect(screen.getByRole('status', { name: 'Loading audit log' })).toBeInTheDocument();
    const item = within(await screen.findByRole('list', { name: 'Audit entries' }));
    expect(item.getByRole('heading', { name: 'Property approve' })).toBeVisible();
    expect(item.getByText('pending_review → approved')).toBeVisible();
    expect(item.getByText('1')).toBeVisible(); // unchanged
    expect(item.getByText('4 (before)')).toBeVisible(); // not in the later snapshot
    expect(item.getByText('["MG Marg"]')).toBeVisible();
    expect(item.getByText(`Property: ${TARGET}`)).toBeVisible();
    expect(last()).toEqual({ limit: '25', offset: '0' });
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Apply filters',
      'Clear filters',
      'Only this actor',
    ]);
  });

  it('renders every value as plain text', async () => {
    const html = '<img src=x onerror=alert(1)>';
    respond([
      entry({
        actor: { id: ACTOR, role: html, display_name: html },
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
    expect(await screen.findByText(`Reason: ${html}`)).toBeVisible();
    expect(document.querySelector('img, script')).toBeNull();
    expect(screen.getByText('System', { selector: 'span' })).toBeVisible();
    expect(screen.getByText('Property: no ID')).toBeVisible();
  });

  it('applies all filters together and clears them', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await userEvent.selectOptions(screen.getByLabelText('Actor role'), 'owner');
    await userEvent.selectOptions(screen.getByLabelText('Action'), 'property.submitted');
    await userEvent.selectOptions(screen.getByLabelText('Target type'), 'property');
    fill('Target ID', ` ${TARGET} `);
    fill('From', '2026-12-01');
    fill('To', '2026-12-22');
    expect(api).toHaveBeenCalledTimes(1); // nothing is sent before Apply
    await click('Apply filters');
    await waitFor(() =>
      expect(last()).toEqual({
        actor_role: 'owner',
        action: 'property.submitted',
        target_type: 'property',
        target_id: TARGET,
        date_from: '2026-12-01',
        date_to: '2026-12-22',
        limit: '25',
        offset: '0',
      }),
    );
    await click('Clear filters');
    await waitFor(() => expect(last()).toEqual({ limit: '25', offset: '0' }));
    expect(screen.getByLabelText('Target ID')).toHaveValue('');
  });

  it('explains an invalid ID or date range and sends nothing', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    fill('Target ID', 'someone@example.com');
    fill('From', '2026-12-22');
    fill('To', '2026-12-21');
    await click('Apply filters');
    expect(screen.getByText('Enter the full ID, as shown on an entry.')).toBeVisible();
    expect(screen.getByText('The last day cannot be before the first day.')).toBeVisible();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('filters by an actor chosen from a row and can stop', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await click('Show only entries by Pema Lhamo');
    await waitFor(() => expect(last()).toMatchObject({ actor_id: ACTOR, offset: '0' }));
    const chip = await screen.findByRole('button', { name: 'Stop filtering by Pema Lhamo' });
    expect(chip).toHaveTextContent('Actor: Pema Lhamo (admin)');
    await userEvent.click(chip);
    await waitFor(() => expect(last()).not.toHaveProperty('actor_id'));
    expect(screen.queryByText(/^Actor: /)).not.toBeInTheDocument();
  });

  it('moves between pages and starts again when a filter changes', async () => {
    respond([entry()], 60);
    open();
    expect(await screen.findByText('Page 1 of 3')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await click('Next');
    expect(await screen.findByText('Page 2 of 3')).toBeVisible();
    await click('Next');
    expect(await screen.findByText('Page 3 of 3')).toBeVisible();
    expect(last().offset).toBe('50');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await click('Previous');
    expect(await screen.findByText('Page 2 of 3')).toBeVisible();
    await click('Show only entries by Pema Lhamo');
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
      fireEvent.click(screen.getByText('Next'));
    }
    expect(await screen.findByText('Page 401 of 403+')).toBeVisible();
    expect(last()).toEqual({ limit: '25', offset: '10000' });
    expect(screen.getByText(prompt)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
    const sent = api.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api).toHaveBeenCalledTimes(sent);
  }, 30_000);

  it('distinguishes an empty log from filters without a match', async () => {
    respond([]);
    open();
    expect(await screen.findByText('No activity has been recorded yet.')).toBeVisible();
    await userEvent.selectOptions(screen.getByLabelText('Actor role'), 'tenant');
    await click('Apply filters');
    expect(await screen.findByText('No entries match these filters.')).toBeVisible();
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

  it('drops entries and filters when the Admin changes', async () => {
    const rerender = open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await click('Show only entries by Pema Lhamo');
    await screen.findByRole('button', { name: 'Stop filtering by Pema Lhamo' });
    api.mockReturnValue(new Promise(() => {}));
    auth.user = { id: 'admin-2', role: 'admin' };
    rerender();
    expect(screen.queryByText(/Pema Lhamo/)).not.toBeInTheDocument();
    expect(last()).toEqual({ limit: '25', offset: '0' });
  });
});
