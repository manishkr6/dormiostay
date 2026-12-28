import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../app/router';
import { ToastProvider } from '../../components/ui/toast';
import { auditSummary } from '../../lib/audit-summary.fixture';
import { AuthProvider } from '../../lib/auth-context';

const FIRST = '11111111-1111-4111-8111-111111111111';
const SECOND = '22222222-2222-4222-8222-222222222222';
let signedIn: { id: string; name: string } | null;
const json = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
const entry = (name: string) => ({
  id: `entry-${name}`,
  created_at: '2026-12-22T06:30:00Z',
  actor: { id: `actor-${name}`, role: 'admin', display_name: name },
  action: 'property.approve',
  target_type: 'property',
  target_id: null,
  reason: null,
  before: null,
  after: null,
});

function respond(input: RequestInfo | URL): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (url.includes('/auth/csrf')) return json({ token: 'sess.1.n.s' });
  if (url.includes('/auth/logout')) {
    signedIn = null;
    return json({ status: 'ok' });
  }
  if (!signedIn) return json({ error: { code: 'NOT_AUTHENTICATED', message: 'Sign in' } }, 401);
  const user = {
    id: signedIn.id,
    email: 'admin@example.test',
    role: 'admin',
    status: 'active',
    email_verified: true,
    created_at: '2026-12-03T00:00:00Z',
  };
  if (url.includes('/auth/me')) return json({ user, profile: null });
  if (url.includes('/auth/admin/session')) return json(user);
  if (url.includes('/admin/audit/summary')) return json(auditSummary());
  if (url.includes('/admin/audit'))
    return json({
      items: [entry(signedIn.name)],
      total: 1,
      total_capped: false,
      limit: 25,
      offset: 0,
    });
  if (url.includes('/admin/overview')) {
    const counts = {
      pending_hosts: 1,
      pending_listings: 1,
      open_reports: 1,
      visits_this_week: 1,
      live_listings: 1,
      failed_emails: 1,
    };
    const week = { week_start: '2026-12-21', week_end: '2026-12-27' };
    return json({ counts, ...week, recent_activity: [entry(signedIn.name)] });
  }
  if (url.includes('/admin/email-status')) {
    const at = '2026-12-22T06:30:00Z';
    const recipient = {
      email: 'pema@example.com',
      full_name: `Email for ${signedIn.name}`,
      role: null,
      avatar_url: null,
    };
    const row = { id: 'email-1', status: 'queued', created_at: at, send_after: at, recipient };
    const items = [{ ...row, event_label: 'Email verification', category: 'auth' }];
    const counts = { queued: 1, sending: 0, accepted_by_provider: 0, delivered: 0, failed: 0 };
    const summary = { counts, stale_queued: 0, oldest_queued_at: null, hourly_sends: [0] };
    return json({ items, total: 1, limit: 20, offset: 0, summary, generated_at: at });
  }
  return json({ items: [], total: 0 });
}

/** Loads the dashboard, the audit log and then email status, so that all three are cached. */
async function openAll() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={['/admin']}>
            <AppRoutes />
          </MemoryRouter>
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('First Admin')).toBeVisible();
  await userEvent.click(screen.getByRole('link', { name: 'View audit log' }));
  expect(await screen.findByRole('list', { name: 'Audit entries' })).toHaveTextContent(
    'First Admin',
  );
  await openPage('Email status');
  expect(await screen.findByText('Email for First Admin')).toBeVisible();
  // 'audit' twice: the recent entries of the dashboard, and the list of the audit log.
  expect(cached(client)).toEqual(
    ['audit', 'audit', 'audit-summary', 'email-status', 'email-summary', 'overview'].map(
      (key) => `${FIRST}:${key}`,
    ),
  );
  return client;
}
const openPage = (name: string) => userEvent.click(screen.getAllByRole('link', { name })[0]!);
const cached = (client: QueryClient) =>
  client
    .getQueryCache()
    .findAll({ queryKey: ['admin'] })
    .map(({ queryKey }) => `${String(queryKey[1])}:${String(queryKey[2])}`)
    .sort();

beforeEach(() => {
  signedIn = { id: FIRST, name: 'First Admin' };
  vi.restoreAllMocks();
  vi.spyOn(globalThis, 'fetch').mockImplementation(respond);
});

it('removes everything from the cache at sign-out', async () => {
  const client = await openAll();
  await userEvent.click(screen.getAllByRole('button', { name: 'Sign out' })[0]!);
  await waitFor(() => expect(cached(client)).toEqual([]));
  expect(screen.queryByText(/First Admin/)).not.toBeInTheDocument();
});

it.each([
  // The header and the sidebar read the overview and the outbox summary on every page.
  ['Audit log', ['audit', 'audit-summary', 'email-summary', 'overview'], 'list'],
  ['Email status', ['email-status', 'email-summary', 'overview'], 'listitem'],
])('replaces them when another Admin is signed in on %s', async (page, keys, role) => {
  const client = await openAll();
  await openPage(page);
  expect((await screen.findAllByRole(role)).some(showsAdmin('First'))).toBe(true);
  signedIn = { id: SECOND, name: 'Second Admin' };
  act(() => void window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(screen.getAllByRole(role).some(showsAdmin('Second'))).toBe(true));
  expect(screen.queryByText(/First Admin/)).not.toBeInTheDocument();
  expect(cached(client)).toEqual(keys.map((key) => `${SECOND}:${key}`));
});
const showsAdmin = (name: string) => (element: HTMLElement) =>
  element.textContent.includes(`${name} Admin`);
