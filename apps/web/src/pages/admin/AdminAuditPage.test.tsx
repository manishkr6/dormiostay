import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditActor, AuditLogItem } from '../../lib/admin-overview-api';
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
const respond = (items: AuditLogItem[], total = items.length, total_capped = false) =>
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
      screen
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual([
      'Refresh audit log',
      ...['All', 'Admin', 'Owner', 'Tenant', 'System'],
      'Filters',
      'Property approved',
      `Copy ID ${TARGET}`,
      'Reveal phone number of Pema Lhamo',
      'Only this actor: Pema Lhamo',
    ]);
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
    fill('From', '2026-12-01');
    fill('To', '2026-12-22');
    expect(api).toHaveBeenCalledTimes(1); // nothing is sent before Apply
    await click('Apply');
    expect(screen.queryByRole('form', { name: 'More filters' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Filters · 4' })).toHaveFocus();
    await click('Owner');
    await userEvent.type(screen.getByLabelText('Target ID'), ` ${TARGET} {Enter}`);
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
    await click('Only this actor: Pema Lhamo');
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
    await click('Filters');
    fill('From', '2026-12-22');
    fill('To', '2026-12-21');
    await click('Apply');
    expect(screen.getByText('The last day cannot be before the first day.')).toBeVisible();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('filters by an actor chosen from a row and can stop', async () => {
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await click('Only this actor: Pema Lhamo');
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
    await click('Only this actor: Pema Lhamo');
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
    expect(await screen.findByText('No activity has been recorded yet.')).toBeVisible();
    await click('Tenant');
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

  it('drops entries and filters when the Admin changes', async () => {
    const rerender = open();
    await screen.findByRole('list', { name: 'Audit entries' });
    await click('Only this actor: Pema Lhamo');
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
    expect(await screen.findByRole('button', { name: 'Location seeded' })).toBeVisible();
    expect(screen.getByText('Automated')).toBeVisible();
    expect(screen.getByText('Location')).toBeVisible();
    expect(screen.getByText('Sichey · Neighbourhood · Active')).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button', { name: /phone|Only this actor/ })).not.toBeInTheDocument();
  });

  it('shows who acted once, and no profile link because no such page exists', async () => {
    open();
    expect(await screen.findByText('Pema Lhamo')).toBeVisible();
    expect(screen.getByTitle('Pema Lhamo (pema@example.com)')).toBeVisible();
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

  it('masks the phone number until it is revealed', async () => {
    open();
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
    await click('Only this actor: Pema Lhamo');
    await click('Admin');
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
    open();
    await screen.findByRole('list', { name: 'Audit entries' });
    api.mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Service is unavailable'));
    await click('Refresh audit log');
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
    const row = await screen.findByRole('button', { name: 'Property approved' });
    row.focus();
    await userEvent.keyboard('{Enter}');
    const drawer = within(await screen.findByRole('dialog', { name: 'Property approved' }));
    expect(drawer.getByText('27 Dec 2026, 7:28 pm IST')).toBeVisible();
    expect(drawer.getByText('27 Dec 2026, 1:58 pm UTC')).toBeVisible();
    expect(drawer.getByText('pema@example.com')).toBeVisible();
    expect(drawer.getByText('••••3210')).toBeVisible();
    expect(drawer.getByText('Photos match')).toBeVisible();
    expect(drawer.getByText('Pending review')).toBeVisible();
    expect(drawer.getByText('Approved')).toBeVisible();
    expect(drawer.getByText('v1')).toBeVisible(); // unchanged
    expect(drawer.getByText('MG Marg')).toBeVisible();
    expect(drawer.getByText('4').parentElement).toHaveTextContent('4before only');
    expect(drawer.getByText(TARGET)).toBeVisible();
    expect(drawer.getByText(id)).toBeVisible();
    expect(drawer.getByRole('button', { name: `Copy event ID ${id}` })).toBeVisible();
    expect(drawer.queryByRole('link')).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Property approved' })).toHaveFocus(),
    );
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('opens the details from anywhere on the row, but not from its own controls', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: /^Reveal/ }));
    expect(screen.getByText('+91 98000 03210')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: `Copy ID ${TARGET}` }));
    expect(await screen.findByText('Copied')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Only this actor: Pema Lhamo' }));
    await waitFor(() => expect(last()).toMatchObject({ actor_id: ACTOR }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByText('Photos match'));
    expect(await screen.findByRole('dialog')).toBeVisible();
  });

  it('filters by the actor from the details, and closes them', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Property approved' }));
    await click('Filter by this actor');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(last()).toMatchObject({ actor_id: ACTOR, offset: '0' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Property approved' }));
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
    await click('Owner suspended');
    const target = within(screen.getByRole('region', { name: 'Target' }));
    expect(target.getByText(email)).not.toHaveClass('truncate');
    expect(target.getByText('Owner')).toBeVisible();
    expect(target.queryByRole('button', { name: /phone/ })).not.toBeInTheDocument();
  });
});
