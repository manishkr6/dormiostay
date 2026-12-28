import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import type { EmailStatusItem, EmailStatusResponse } from '../../lib/email-status-api';
import { timeline } from '../../lib/email-status-format';
import { AdminEmailStatusPage } from './AdminEmailStatusPage';

const api = vi.fn<(path: string) => Promise<unknown>>();
const refreshSession = vi.fn();
vi.mock('../../lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api-client')>()),
  apiClient: (path: string) => api(path),
}));
vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({ user: { id: 'admin-1', role: 'admin' }, refreshSession }),
}));

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const email = (changes: Partial<EmailStatusItem> = {}): EmailStatusItem => ({
  id: 'one',
  recipient: {
    email: 'pema@example.com',
    full_name: 'Pema Lhamo',
    role: 'tenant',
    avatar_url: null,
  },
  event_type: 'email_verification',
  event_label: 'Email verification',
  category: 'auth',
  status: 'queued',
  attempts: 0,
  max_attempts: 5,
  error_code: null,
  created_at: ago(34),
  send_after: ago(34),
  sent_at: null,
  delivered_at: null,
  failed_at: null,
  ...changes,
});
const PEMA = email();
const NO_ACCOUNT = email({
  id: 'two',
  recipient: { email: 'guest@example.com', full_name: null, role: null, avatar_url: null },
  event_label: 'Password reset',
  status: 'failed',
  attempts: 5,
  error_code: 'HARD_BOUNCE',
  sent_at: ago(60),
  failed_at: ago(59),
});
const page = (
  items: EmailStatusItem[] = [PEMA, NO_ACCOUNT],
  changes: Partial<EmailStatusResponse['summary']> = {},
  total = items.length,
): EmailStatusResponse => ({
  items,
  total,
  limit: 20,
  offset: 0,
  generated_at: ago(0),
  summary: {
    counts: { queued: 4, sending: 0, accepted_by_provider: 1, delivered: 7, failed: 2 },
    delivered_24h: 3,
    failed_24h: 1,
    oldest_queued_at: ago(34),
    stale_queued: 3,
    hourly_sends: [...Array<number>(23).fill(0), 6],
    ...changes,
  },
});

const setDesktop = (matches: boolean) =>
  vi.stubGlobal('matchMedia', () => ({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
const open = (search = '') =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/admin/email-status${search}`]}>
        <main id="main-content" tabIndex={-1}>
          <AdminEmailStatusPage />
        </main>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const lastQuery = () => new URLSearchParams(api.mock.calls.at(-1)?.[0].split('?')[1]);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  api.mockReset();
  api.mockResolvedValue(page());
  refreshSession.mockReset();
  setDesktop(true);
});

describe('Admin email status', () => {
  it('shows the health of the whole outbox', async () => {
    open();
    const health = within(await screen.findByRole('region', { name: 'Delivery health' }));
    expect(health.getByText('Emails queued').parentElement).toHaveTextContent('4Emails queued');
    expect(health.getByText('Oldest waiting · 34m')).toBeVisible();
    expect(health.getByText(/^3 emails have waited more than 30 minutes/)).toBeVisible();
    expect(health.getByRole('list', { name: 'Emails by status' })).toHaveTextContent(
      'Queued 4Sending 0Accepted 1Delivered 7Failed 2',
    );
    expect(health.getByText('Delivered (24h)').parentElement).toHaveTextContent('3');
    expect(health.getByRole('img')).toHaveAccessibleName(
      '6 sends in the last 24 hours, at most 6 in one hour',
    );
  });

  it('hides the waiting hint and chip when nothing waits', async () => {
    api.mockResolvedValue(
      page([NO_ACCOUNT], {
        counts: { queued: 0, sending: 0, accepted_by_provider: 0, delivered: 0, failed: 1 },
        oldest_queued_at: null,
        stale_queued: 0,
      }),
    );
    open();
    await screen.findByText('Emails queued');
    expect(screen.queryByText(/Oldest waiting|waited more than/)).not.toBeInTheDocument();
    expect(button('Queued')).toBeVisible();
  });

  it('inspects the first email, then the selected one', async () => {
    open();
    const panel = within(await screen.findByRole('region', { name: 'Delivery inspector' }));
    expect(panel.getByText('pema@example.com')).toBeVisible();
    expect(panel.getByText('Tenant')).toBeVisible();
    expect(panel.getByText('0 of 5')).toBeVisible();
    expect(panel.getByText('Body, links, tokens, and raw errors hidden.')).toBeVisible();

    await userEvent.click(button(/guest@example.com/));
    expect(button(/guest@example.com/)).toHaveAttribute('aria-current', 'true');
    expect(button(/pema@example.com/)).not.toHaveAttribute('aria-current');
    expect(panel.getByText('No account')).toBeVisible();
    expect(panel.getByText('HARD_BOUNCE')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens a drawer below the desktop width and returns the focus after Escape', async () => {
    setDesktop(false);
    open();
    const row = await screen.findByRole('button', { name: /guest@example.com/ });
    expect(screen.queryByRole('region', { name: 'Delivery inspector' })).not.toBeInTheDocument();
    await userEvent.click(row);
    const drawer = screen.getByRole('dialog', { name: 'Delivery inspector' });
    expect(within(drawer).getByText('guest@example.com')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(row).toHaveFocus();
  });

  it('sends every filter to the API and starts again at page 1', async () => {
    api.mockResolvedValue(page(undefined, {}, 57));
    open('?status=queued');
    expect(await screen.findByText('Showing 1–2 of 57')).toBeVisible();
    await userEvent.click(button('Next page'));
    await waitFor(() => expect(lastQuery().get('offset')).toBe('20'));
    expect(screen.getByText('Page 2 of 3')).toBeVisible();

    await userEvent.type(screen.getByRole('textbox'), ' pema ');
    await waitFor(() => expect(lastQuery().get('q')).toBe('pema'));
    expect(lastQuery().get('offset')).toBe('0');
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'auth');
    await userEvent.click(button('Failed'));
    await waitFor(() =>
      expect(lastQuery().toString()).toBe('status=failed&category=auth&q=pema&limit=20&offset=0'),
    );
    await userEvent.click(button('Clear search'));
    await waitFor(() => expect(lastQuery().has('q')).toBe(false));
    expect(screen.getByRole('textbox')).toHaveValue('');
  });

  it('shows a skeleton, then an empty outbox', async () => {
    let answer: (value: unknown) => void = () => {};
    api.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open();
    expect(screen.getByRole('status', { name: 'Loading email status' })).toBeInTheDocument();
    answer(page([]));
    expect(await screen.findByText('No emails yet')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Reset filters' })).not.toBeInTheDocument();
  });

  it('resets the filters from the empty result', async () => {
    api.mockImplementation((path) =>
      Promise.resolve(path.includes('status=') || path.includes('q=') ? page([]) : page()),
    );
    open('?status=sending');
    await screen.findByText('No emails match your filters');
    await userEvent.type(screen.getByRole('textbox'), 'zzz');
    await waitFor(() => expect(lastQuery().get('q')).toBe('zzz'));
    await userEvent.click(await screen.findByRole('button', { name: 'Reset filters' }));
    expect(await screen.findByText('guest@example.com')).toBeVisible();
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(button('All')).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the rows when a refresh fails, and retries', async () => {
    open();
    await screen.findByText('guest@example.com');
    api.mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Try again shortly.'));
    await userEvent.click(button('Refresh'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again shortly.');
    expect(screen.getByText('guest@example.com')).toBeVisible();
    await userEvent.click(button('Retry'));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it.each([401, 403])('removes the rows when access is refused with %i', async (status) => {
    open();
    await screen.findByText('guest@example.com');
    api.mockRejectedValueOnce(new ApiError(status, 'REFUSED', 'Refused.'));
    await userEvent.click(button('Refresh'));
    await screen.findByRole('alert');
    expect(screen.queryByText('guest@example.com')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Delivery health' })).not.toBeInTheDocument();
    expect(refreshSession).toHaveBeenCalled();
  });
});

describe('timeline', () => {
  const steps = (changes: Partial<EmailStatusItem>) =>
    timeline(email(changes), Date.now()).map(({ label, state }) => `${label}: ${state}`);

  it('never claims a step that the row does not record', () => {
    expect(steps({})).toEqual([
      'Added to the outbox: done',
      'Waiting for the email worker: current',
      'Accepted by provider: pending',
      'Delivered: pending',
    ]);
    expect(steps({ status: 'failed' })).toEqual(['Added to the outbox: done', 'Failed: failed']);
    expect(timeline(email({ status: 'failed' }), Date.now()).at(-1)?.detail).toBe(
      'Time not recorded',
    );
    expect(steps({ status: 'delivered', sent_at: ago(2), delivered_at: ago(1) })).toEqual([
      'Added to the outbox: done',
      'Accepted by provider: done',
      'Delivered: done',
    ]);
  });

  it('says when the worker only simulated the send', () => {
    const item = { status: 'accepted_by_provider', error_code: 'SIMULATED_NOT_SENT' } as const;
    expect(steps({ ...item, sent_at: ago(1) })).toEqual([
      'Added to the outbox: done',
      'Simulated: done',
    ]);
  });
});
