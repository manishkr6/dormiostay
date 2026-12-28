import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminMfaPage } from '../../pages/auth/AdminMfaPage';
import { AuthProvider } from '../../lib/auth-context';
import { clearCsrfToken } from '../../lib/api-client';
import { RequireAuth } from './RouteGuards';

const EMAIL = 'operator@example.test';
const RECOVERY = 'ABCD-EFGH-JKLM-NP23';
let answers: Record<string, () => Response>;
let sent: { path: string; body: unknown }[];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const refuse = (status: number, code: string, message: string) => () =>
  json({ error: { code, message, fields: {} } }, status);

beforeEach(() => {
  clearCsrfToken();
  sent = [];
  answers = {
    '/auth/me': refuse(401, 'UNAUTHORIZED', 'No session'),
    '/auth/csrf': () => json({ token: 'anon.1.n.s' }),
    '/auth/admin/login': () =>
      json({
        mfa_required: true,
        mfa_enrolled: true,
        challenge_expires_at: new Date(Date.now() + 60_000).toISOString(),
      }),
    '/auth/admin/mfa/verify': refuse(
      401,
      'INVALID_MFA_CODE',
      'Invalid or already used recovery code.',
    ),
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const path = String(input instanceof Request ? input.url : input).split('/api/v1')[1]!;
    if (init?.method === 'POST')
      sent.push({ path, body: typeof init.body === 'string' ? JSON.parse(init.body) : null });
    return Promise.resolve((answers[path] ?? refuse(404, 'NOT_FOUND', 'Not found'))());
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const page = () => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <AuthProvider>
        <AdminMfaPage />
      </AuthProvider>
    </MemoryRouter>
  </QueryClientProvider>
);
const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const otp = () => screen.getByLabelText<HTMLInputElement>('6-Digit Authenticator Code');
const boxes = () => [...document.querySelectorAll('[data-box]')].map((box) => box.textContent);
const verified = () => sent.filter(({ path }) => path === '/auth/admin/mfa/verify');

async function password() {
  await userEvent.type(await screen.findByLabelText('Admin Email'), EMAIL);
  await userEvent.type(screen.getByLabelText('Password'), 'AdminStrong#2026');
  await click('Continue to MFA Step');
}
async function secondStep() {
  render(page());
  await password();
  await screen.findByRole('heading', { level: 1, name: 'Verify your identity' });
}

it('types, corrects and submits one 6-digit code', async () => {
  await secondStep();
  expect(otp()).toHaveFocus();
  await userEvent.keyboard('12x34{Backspace}5{ArrowLeft}{ArrowLeft}9{End}67');
  expect(boxes()).toEqual(['1', '2', '9', '5', '6', '7']);
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(verified()).toHaveLength(1));
  expect(verified()[0]!.body).toEqual({ code: '129567' });
});

it('does not send an incomplete code', async () => {
  await secondStep();
  await userEvent.keyboard('123{Enter}');
  expect(
    await screen.findByText('Enter the 6-digit code from your authenticator app'),
  ).toBeVisible();
  expect(otp()).toBeInvalid();
  expect(verified()).toHaveLength(0);
});

it('takes a pasted, an autofilled and a clipboard code, and explains any other text', async () => {
  const readText = vi.fn().mockResolvedValue(' 654 321 ');
  await secondStep();
  vi.stubGlobal('navigator', { ...navigator, clipboard: { readText } });
  fireEvent.paste(otp(), { clipboardData: { getData: () => '482-915' } });
  expect(otp()).toHaveValue('482915');
  fireEvent.change(otp(), { target: { value: '112233' } });
  expect(boxes().join('')).toBe('112233');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Paste code' })));
  expect(otp()).toHaveValue('654321');
  readText.mockResolvedValue('hello');
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Paste code' })));
  expect(screen.getByText('That is not a 6-digit code.')).toBeVisible();
  readText.mockRejectedValue(new Error('denied'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Paste code' })));
  expect(screen.getByText(/did not allow reading the clipboard/)).toBeVisible();
  expect(otp()).toHaveValue('654321');
});

it('accepts a whole recovery code at the first try after switching', async () => {
  await secondStep();
  await click('Recovery code');
  fireEvent.change(screen.getByLabelText('Single-use recovery code'), {
    target: { value: RECOVERY },
  });
  await click('Verify & Open Admin Workspace');
  await waitFor(() => expect(verified()).toHaveLength(1));
  expect(verified()[0]!.body).toEqual({ code: RECOVERY });
});

it('sends a recovery code in its own format, and shows why it was refused', async () => {
  await secondStep();
  await userEvent.keyboard('12');
  await click('Switch to Recovery code above');
  const input = screen.getByLabelText('Single-use recovery code');
  expect(input).toHaveValue('');
  await userEvent.type(input, '123456{Enter}');
  expect(await screen.findByText(/Enter the whole recovery code/)).toBeVisible();
  expect(verified()).toHaveLength(0);
  await userEvent.clear(input);
  await userEvent.type(input, `${RECOVERY}{Enter}`);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Invalid or already used recovery code.');
  expect(alert).toHaveTextContent('INVALID_MFA_CODE');
  expect(verified()[0]!.body).toEqual({ code: RECOVERY });
  expect(input).toHaveValue('');
  expect(input).toHaveFocus();
  await click('Authenticator app');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it.each([
  [400, 'AMBIGUOUS_CREDENTIALS', 'Ambiguous authentication credentials.', /^Ambiguous/],
  [423, 'ACCOUNT_LOCKED', 'Account is temporarily locked.', /^Account is temporarily locked/],
  [429, 'RATE_LIMITED', 'Slow down', /^Too many attempts/],
  [500, 'INTERNAL_ERROR', 'Traceback', /^The request could not be completed/],
])('shows the answer %i %s of the password step', async (status, code, message, shown) => {
  answers['/auth/admin/login'] = refuse(status, code, message);
  render(page());
  await password();
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toMatch(shown);
  expect(alert).toHaveTextContent(code);
  expect(screen.getByRole('heading', { name: 'Admin sign in' })).toBeVisible();
});

it('names the submitted account, and Change starts again without any typed value', async () => {
  await secondStep();
  expect(screen.getAllByText(EMAIL)).toHaveLength(2);
  const steps = within(screen.getByRole('list', { name: 'Sign-in steps' })).getAllByRole(
    'listitem',
  );
  expect(steps[0]).toHaveTextContent('Credentials (done)');
  expect(steps[1]).toHaveAttribute('aria-current', 'step');
  await userEvent.keyboard('123456');
  await click('Change account');
  expect(screen.getByLabelText('Admin Email')).toHaveValue('');
  expect(screen.getByLabelText('Password')).toHaveValue('');
  expect(document.body).not.toHaveTextContent(EMAIL);
  await password();
  await screen.findByRole('heading', { name: 'Verify your identity' });
  expect(otp()).toHaveValue('');
  await click('Back to sign in');
  expect(screen.getByRole('heading', { name: 'Admin sign in' })).toBeVisible();
});

it('marks the address only as well formed, and stores nothing in the browser', async () => {
  const write = vi.spyOn(Storage.prototype, 'setItem');
  render(page());
  await userEvent.type(await screen.findByLabelText('Admin Email'), 'operator@');
  expect(screen.queryByTestId('email-format')).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Admin Email'), 'example.test');
  expect(screen.getByTestId('email-format')).toHaveAttribute('aria-hidden', 'true');
  await userEvent.type(screen.getByLabelText('Password'), 'AdminStrong#2026');
  await click('Show password');
  expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
  await click('Continue to MFA Step');
  await screen.findByRole('heading', { name: 'Verify your identity' });
  await userEvent.keyboard('123456{Enter}');
  await screen.findByRole('alert');
  const stored = JSON.stringify([write.mock.calls, { ...localStorage }, { ...sessionStorage }]);
  expect(stored).not.toMatch(/AdminStrong|123456|operator@/);
  expect(screen.getByText('Protected session')).toBeVisible(); // this page has no TLS
});

it('counts down to the moment when authenticator codes change', async () => {
  await secondStep();
  const now = vi.spyOn(Date, 'now');
  now.mockReturnValue(1_800_000_008_000); // 8 seconds into a period
  await waitFor(() => expect(screen.getByTestId('code-seconds')).toHaveTextContent('22s'));
  now.mockReturnValue(1_800_000_030_000);
  await waitFor(() => expect(screen.getByTestId('code-seconds')).toHaveTextContent('30s'));
});

const SIGNED_OUT = "You've been signed out. Please sign in again.";
const mfaStarted = () => ({
  mfa_required: true,
  mfa_enrolled: true,
  challenge_expires_at: new Date(Date.now() + 60_000).toISOString(),
});

it.each(['SESSION_EXPIRED', 'SESSION_REVOKED'])(
  'says that the session ended (%s) when the console sends the visitor here',
  async (code) => {
    answers['/auth/me'] = refuse(401, code, 'Session has expired.');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/admin']}>
          <AuthProvider>
            <Routes>
              <Route
                path="/admin"
                element={
                  <RequireAuth allowedRoles={['admin']} requireAdminMfa>
                    <p>Console</p>
                  </RequireAuth>
                }
              />
              <Route path="/admin/mfa" element={<AdminMfaPage />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(SIGNED_OUT);
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    await password();
    await screen.findByRole('heading', { name: 'Verify your identity' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  },
);

it('shows no message to a visitor who was never signed in', async () => {
  render(page());
  expect(await screen.findByLabelText('Admin Email')).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it.each([
  ['a live session', () => json({ status: 'ok' })],
  ['a session that expired', refuse(401, 'SESSION_EXPIRED', 'Session has expired.')],
  ['a session that was revoked', refuse(401, 'SESSION_REVOKED', 'Session has been revoked.')],
  ['a session that was deleted', refuse(401, 'SESSION_INVALID', 'Session is invalid.')],
])('signs out %s that blocks the sign-in, and tries again', async (_case, signOut) => {
  let blocked = true;
  const tokens: (string | null)[] = [];
  answers['/auth/csrf'] = () => json({ token: blocked ? 'sess.1.n.s' : 'anon.1.n.s' });
  answers['/auth/admin/login'] = () => {
    const [, init] = vi.mocked(globalThis.fetch).mock.lastCall!;
    tokens.push(new Headers(init?.headers).get('X-CSRF-Token'));
    return blocked
      ? refuse(400, 'AMBIGUOUS_CREDENTIALS', 'Sign out before starting Admin login.')()
      : json(mfaStarted());
  };
  answers['/auth/logout'] = () => {
    blocked = false;
    return signOut();
  };
  render(page());
  await password();
  expect(await screen.findByRole('alert')).toHaveTextContent('AMBIGUOUS_CREDENTIALS');
  await click('Sign out and try again');
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(screen.getByLabelText('Admin Email')).toHaveValue(EMAIL); // nothing to type again
  await click('Continue to MFA Step');
  await screen.findByRole('heading', { name: 'Verify your identity' });
  // The token of the ended session is not used again.
  expect(tokens).toEqual(['sess.1.n.s', 'anon.1.n.s']);
  expect(sent.filter(({ path }) => path === '/auth/logout')).toHaveLength(1);
});

it('keeps the sign-out button when signing out fails', async () => {
  answers['/auth/admin/login'] = refuse(400, 'AMBIGUOUS_CREDENTIALS', 'Sign out first.');
  answers['/auth/logout'] = refuse(503, 'UNAVAILABLE', 'Unavailable');
  render(page());
  await password();
  await click('Sign out and try again');
  expect(await screen.findByText(/^Sign-out could not be confirmed/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Sign out and try again' })).toBeEnabled();
});

it.each([
  ['the server fails', refuse(500, 'INTERNAL_SERVER_ERROR', 'Oops'), /^Unable to verify/],
  [
    'the network fails',
    () => {
      throw new TypeError('Failed to fetch');
    },
    /^Unable to verify/,
  ],
])('offers Retry when %s during the session check', async (_case, failure, message) => {
  answers['/auth/me'] = failure;
  render(page());
  expect((await screen.findByRole('alert')).textContent).toMatch(message);
  await click('Retry');
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeEnabled();
  answers['/auth/me'] = refuse(401, 'UNAUTHORIZED', 'No session');
  await click('Retry');
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(screen.getByLabelText('Admin Email')).toBeVisible();
});
