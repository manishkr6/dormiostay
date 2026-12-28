import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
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
const Address = () => <output data-testid="address">{useLocation().search}</output>;
const open = (search = '') =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/admin/email-status${search}`]}>
        <main id="main-content" tabIndex={-1}>
          <AdminEmailStatusPage />
        </main>
        <Address />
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

const row = (name: RegExp) => screen.findByRole('button', { name });
const inspector = (name: string) => screen.findByRole('dialog', { name: `Inspector: ${name}` });
const card = (name: RegExp) =>
  within(screen.getByRole('list', { name: 'Email summary' })).getByRole('button', { name });

describe('Admin email status', () => {
  it('shows the whole outbox in the cards, and filters by card', async () => {
    open();
    await row(/guest@example.com/);
    const cards = within(screen.getByRole('list', { name: 'Email summary' }));
    expect(cards.getByText('4 queued · 0 sending · 14 total')).toBeVisible();
    expect(cards.getByText('Handed off to provider')).toBeVisible();
    expect(cards.getByText('7 of 14 confirmed overall')).toBeVisible();
    expect(cards.getByText('50%')).toBeInTheDocument();
    expect(cards.getByText('2 failed overall')).toBeVisible();
    expect(cards.getByText('Needs attention')).toBeInTheDocument();
    expect(screen.getByText(/waited more than/)).toHaveTextContent(
      '3 emails have waited more than 30 minutes, the oldest for 34m. Check the email worker.',
    );
    for (const [name, status] of [
      [/^Queued: 4\./, 'queued'],
      [/^Accepted: 1\./, 'accepted_by_provider'],
      [/^Delivered \(24h\): 3\./, 'delivered'],
      [/^Failed \(24h\): 1\./, 'failed'],
    ] as const) {
      await userEvent.click(card(name));
      expect(screen.getByTestId('address')).toHaveTextContent(`?status=${status}`);
      await waitFor(() => expect(lastQuery().get('status')).toBe(status));
      expect(card(name)).toHaveAttribute('aria-pressed', 'true');
    }
  });

  it('stays calm when nothing waits and nothing failed', async () => {
    api.mockResolvedValue(
      page([PEMA], {
        counts: { queued: 0, sending: 0, accepted_by_provider: 0, delivered: 0, failed: 0 },
        ...{ delivered_24h: 0, failed_24h: 0, oldest_queued_at: null, stale_queued: 0 },
        hourly_sends: Array<number>(24).fill(0),
      }),
    );
    open();
    await row(/pema@example.com/);
    expect(screen.getByText('Healthy')).toBeInTheDocument();
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.queryByText('Needs attention')).toBeNull();
    expect(screen.queryByText(/waited more than/)).toBeNull();
  });

  it('shows the exact numbers at the pointer, and nothing before that', async () => {
    open();
    await row(/guest@example.com/);
    expect(screen.queryByRole('tooltip')).toBeNull();
    const list = screen.getByRole('list', { name: 'Email summary' });
    const captions = list.textContent;
    const [queued, accepted, delivered, failed] = [...list.children];
    for (const [item, mark, expected] of [
      [queued, 0, 'Queued · 4 (29%)'],
      [accepted, 23, /^Accepted .+ – .+ · 6 \(100%\)$/],
      [delivered, 0, 'Delivered overall · 7 (50%)'],
      [failed, 1, 'Failed in the last 24 hours · 1 (50%)'],
    ] as const) {
      const part = item!.querySelector(`[data-mark="${mark}"]`)!;
      fireEvent.pointerMove(part);
      expect(screen.getByRole('tooltip')).toHaveTextContent(expected);
      expect(list.textContent).toBe(captions);
      fireEvent.pointerLeave(part.closest('[aria-hidden]')!);
      expect(screen.queryByRole('tooltip')).toBeNull();
    }
  });

  it('inspects the first email, follows the arrow keys, closes and opens again', async () => {
    open();
    const first = await row(/pema@example.com/);
    const panel = within(await inspector('Email verification'));
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(panel.getByText('Tenant')).toBeVisible();
    expect(panel.getByText('0 of 5')).toBeVisible();
    expect(panel.getByText('Bodies, links, and raw provider errors stay excluded.')).toBeVisible();
    expect(panel.getByRole('link', { name: 'Audit Log' })).toHaveAttribute('href', '/admin/audit');

    first.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(await row(/guest@example.com/)).toHaveFocus();
    const second = await inspector('Password reset');
    expect(within(second).getByText('No account')).toBeVisible();
    expect(within(second).getByText('HARD_BOUNCE')).toBeVisible();

    await userEvent.click(button('Close inspector'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await row(/guest@example.com/)).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(await inspector('Password reset')).toHaveFocus();
  });

  it('shows the email alone when there is no name, and copies the whole address', async () => {
    const user = userEvent.setup();
    open();
    const nameless = await row(/guest@example.com/);
    expect(nameless).not.toHaveTextContent(/no name/i);
    expect(within(nameless).getByText('guest@example.com')).toHaveAttribute(
      'title',
      'guest@example.com',
    );
    await user.click(nameless);
    await user.click(
      within(await inspector('Password reset')).getByRole('button', { name: 'Copy email' }),
    );
    expect(await screen.findByText('Copied')).toBeVisible();
    expect(await navigator.clipboard.readText()).toBe('guest@example.com');
  });

  it('opens a drawer below the desktop width and returns the focus after Escape', async () => {
    setDesktop(false);
    open();
    const opener = await row(/guest@example.com/);
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(opener);
    expect(within(await inspector('Password reset')).getByText('guest@example.com')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
  });

  it('sends every filter to the API and starts again at page 1', async () => {
    api.mockResolvedValue(page(undefined, {}, 57));
    open('?status=queued');
    expect(await screen.findByText('Showing 1–2 of 57 emails · Page 1 of 3')).toBeVisible();
    // The API offers no other order, so the page offers no choice.
    expect(screen.getByText('Newest first')).toBeVisible();
    expect(button(/^All/)).toHaveTextContent('14');
    await userEvent.click(button(/Next/));
    await waitFor(() => expect(lastQuery().get('offset')).toBe('20'));

    await userEvent.type(screen.getByRole('textbox'), ' pema ');
    await waitFor(() => expect(lastQuery().get('q')).toBe('pema'));
    expect(lastQuery().get('offset')).toBe('0');
    // These counts would not fit a searched list.
    expect(button(/^All/)).not.toHaveTextContent('14');
    const category = screen.getByRole('combobox', { name: /category/i });
    category.focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(category).toHaveTextContent('Sign-in');
    await userEvent.click(button(/^Failed$/));
    await waitFor(() =>
      expect(lastQuery().toString()).toBe('status=failed&category=auth&q=pema&limit=20&offset=0'),
    );
    expect(screen.getByTestId('address')).toHaveTextContent(/^\?status=failed$/);
    await userEvent.click(button('Clear search'));
    await waitFor(() => expect(lastQuery().has('q')).toBe(false));
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.getByRole('textbox')).toHaveFocus();

    await userEvent.click(category);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.click(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('shows a skeleton, then an empty outbox', async () => {
    let answer: (value: unknown) => void = () => {};
    api.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open();
    expect(screen.getByRole('status', { name: 'Loading email status' })).toBeInTheDocument();
    answer(page([]));
    expect(await screen.findByText('No emails yet')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows every email again from the empty result', async () => {
    api.mockImplementation((path) =>
      Promise.resolve(path.includes('status=') || path.includes('q=') ? page([]) : page()),
    );
    open('?status=sending');
    await screen.findByText('No emails match your filters');
    await userEvent.type(screen.getByRole('textbox'), 'zzz');
    await waitFor(() => expect(lastQuery().get('q')).toBe('zzz'));
    await userEvent.click(await screen.findByRole('button', { name: 'Show all' }));
    expect(await row(/guest@example.com/)).toBeVisible();
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(button(/^All/)).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the rows when a refresh fails, and retries', async () => {
    open();
    await row(/guest@example.com/);
    api.mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Try again shortly.'));
    await userEvent.click(button('Refresh'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again shortly.');
    expect(await row(/guest@example.com/)).toBeVisible();
    await userEvent.click(button(/Retry|Try again/));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(refreshSession).not.toHaveBeenCalled();
  });

  it.each([401, 403])('removes the rows when access is refused with %i', async (status) => {
    open();
    await row(/guest@example.com/);
    api.mockRejectedValueOnce(new ApiError(status, 'REFUSED', 'Refused.'));
    await userEvent.click(button('Refresh'));
    await screen.findByRole('alert');
    expect(screen.queryByText(/@example.com/)).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card(/^Queued: not available/)).toBeInTheDocument();
    expect(refreshSession).toHaveBeenCalled();
  });

  it('colours each step of the timeline by what happened', async () => {
    const show = async (changes: Partial<EmailStatusItem>) => {
      api.mockResolvedValue(page([email(changes)]));
      const { unmount } = open();
      const list = within(await inspector('Email verification')).getByRole('list', {
        name: 'Delivery timeline',
      });
      const result = {
        text: list.textContent,
        lines: [...list.querySelectorAll('[data-line]')].map((l) => l.getAttribute('data-line')),
      };
      unmount();
      return result;
    };
    const queued = await show({});
    expect(queued.lines).toEqual(['waiting', 'waiting']);
    expect(queued.text).toContain('Not confirmed yet');
    const accepted = await show({ status: 'accepted_by_provider', sent_at: ago(2) });
    expect(accepted.lines).toEqual(['added-accepted', 'waiting']);
    expect(accepted.text).not.toContain('Confirmed');
    const delivered = await show({
      ...{ status: 'delivered', sent_at: ago(2), delivered_at: ago(1) },
    });
    expect(delivered.lines).toEqual(['added-accepted', 'accepted-delivered']);
    expect(delivered.text).toContain('Confirmed');
    const early = await show({
      status: 'failed',
      failed_at: ago(1),
      error_code: 'PROVIDER_REJECTED',
    });
    expect(early.lines).toEqual(['added-failed']);
    expect(early.text).toContain('The email provider refused this email. PROVIDER_REJECTED');
    const late = await show({ status: 'failed', sent_at: ago(2), failed_at: ago(1) });
    expect(late.lines).toEqual(['added-accepted', 'accepted-failed']);
    const retry = await show({ attempts: 1, error_code: 'PROVIDER_UNREACHABLE' });
    expect(retry.text).toContain('Last attempt: The email provider could not be reached.');
  });
});

describe('timeline', () => {
  const steps = (changes: Partial<EmailStatusItem>) =>
    timeline(email(changes), Date.now()).map(({ label, done }) => `${label}: ${done}`);

  it('never claims a step that the row does not record', () => {
    expect(steps({})).toEqual([
      'Added to the outbox: true',
      'Accepted by provider: false',
      'Delivered: false',
    ]);
    const waiting = (changes: Partial<EmailStatusItem>) =>
      timeline(email(changes), Date.now())[1]!.detail;
    expect(waiting({})).toBe('Waiting for the email worker');
    expect(waiting({ attempts: 2 })).toBe('Waiting to retry · 2 of 5 attempts used');
    expect(waiting({ attempts: 2, send_after: ago(-10) })).toMatch(/^Next attempt after .+ IST$/);
    expect(waiting({ status: 'sending' })).toBe('Sending now');
    expect(steps({ status: 'failed' })).toEqual(['Added to the outbox: true', 'Failed: true']);
    expect(timeline(email({ status: 'failed' }), Date.now()).at(-1)?.detail).toBe(
      'Time not recorded',
    );
  });

  it('says when the worker only simulated the send', () => {
    const item = { status: 'accepted_by_provider', error_code: 'SIMULATED_NOT_SENT' } as const;
    expect(steps({ ...item, sent_at: ago(1) })).toEqual([
      'Added to the outbox: true',
      'Simulated: true',
    ]);
  });
});
