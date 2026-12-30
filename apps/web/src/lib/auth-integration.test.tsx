import { StrictMode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuth } from './auth-store';
import { AuthProvider } from './auth-context';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../app/providers';
import { AppRoutes } from '../app/router';
import { apiClient, clearCsrfToken, getStoredCsrfToken } from './api-client';
import {
  loginApi,
  logoutApi,
  resetPasswordApi,
  extractAndScrubFragmentToken,
  getSafeReturnTo,
} from './auth-api';

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('T-14 Web Auth Security & Route Integration', () => {
  beforeEach(() => {
    clearCsrfToken();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects external or protocol-relative return URLs', () => {
    expect(getSafeReturnTo('https://evil.example/phish', '/')).toBe('/');
    expect(getSafeReturnTo('//evil.example/phish', '/')).toBe('/');
    // T-30: both Visits pages, exactly.
    expect(getSafeReturnTo('/tenant/visits', '/')).toBe('/tenant/visits');
    expect(getSafeReturnTo('/owner/visits', '/')).toBe('/owner/visits');
    expect(getSafeReturnTo('/tenant/visits?next=//evil.example', '/')).toBe('/');
    expect(getSafeReturnTo('/owner/visits/../account', '/')).toBe('/');
    expect(getSafeReturnTo('/\\evil.example', '/')).toBe('/');
    for (const unsafe of ['/login', '/signup', '/admin/mfa', '/%2f/tenant', '/tenant/../login']) {
      expect(getSafeReturnTo(unsafe)).toBe('/');
    }
    expect(getSafeReturnTo('/tenant?tab=saved', '/')).toBe('/tenant?tab=saved');
  });

  it('extracts fragment token and immediately scrubs URL history', () => {
    window.history.replaceState(null, '', '/verify-email#token=secret-frag-123');
    const tok = extractAndScrubFragmentToken();
    expect(tok).toBe('secret-frag-123');
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/verify-email');
  });

  it('redirects unauthenticated /tenant and /admin access without flashing protected content', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        jsonRes({ error: { code: 'UNAUTHORIZED', message: 'Login required', fields: {} } }, 401),
      ),
    );

    render(
      <Providers>
        <MemoryRouter initialEntries={['/tenant']}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>,
    );

    expect(
      await screen.findByRole('button', { name: 'Sign in to DormioStay' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Explore student stays' })).toBeNull();
    expect(document.querySelector('.layout-tenant')).not.toBeInTheDocument();
  });

  it('blocks pre-MFA Admin from /admin and routes to /admin/mfa', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/v1/auth/me')) {
        return Promise.resolve(
          jsonRes({
            user: {
              id: '9a5acc0c-7c13-45ac-b35b-08b9c2f93735',
              email: 'admin@dormiostay.in',
              role: 'admin',
              status: 'active',
              email_verified: true,
              created_at: '2026-12-03T00:00:00Z',
            },
            profile: null,
          }),
        );
      }
      if (url.includes('/api/v1/auth/admin/session')) {
        return Promise.resolve(
          jsonRes({ error: { code: 'MFA_REQUIRED', message: 'MFA required', fields: {} } }, 403),
        );
      }
      return Promise.resolve(jsonRes({ status: 'ok' }));
    });

    render(
      <Providers>
        <MemoryRouter initialEntries={['/admin']}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>,
    );

    expect(await screen.findByRole('heading', { name: 'Admin sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Dashboard' })).not.toBeInTheDocument();
  });

  it('completes Admin MFA verify, clears CSRF token, and grants access to /admin', async () => {
    let verified = false;
    const admin = {
      id: '9a5acc0c-7c13-45ac-b35b-08b9c2f93735',
      email: 'admin@dormiostay.in',
      role: 'admin',
      status: 'active',
      email_verified: true,
      created_at: '2026-12-03T00:00:00Z',
    };
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/admin/session') && verified) return Promise.resolve(jsonRes(admin));
      // This test covers sign-in only; the dashboard has its own tests.
      if (url.includes('/api/v1/admin/overview')) return new Promise(() => {});
      if (url.includes('/api/v1/auth/me')) {
        if (verified) return Promise.resolve(jsonRes({ user: admin, profile: null }));
        return Promise.resolve(
          jsonRes({ error: { code: 'UNAUTHORIZED', message: 'No session', fields: {} } }, 401),
        );
      }
      if (url.includes('/api/v1/auth/csrf')) {
        return Promise.resolve(jsonRes({ token: 'csrf-tok' }));
      }
      if (url.includes('/api/v1/auth/admin/login')) {
        return Promise.resolve(
          jsonRes({
            mfa_required: true,
            mfa_enrolled: true,
            challenge_expires_at: new Date(Date.now() + 60000).toISOString(),
          }),
        );
      }
      if (url.includes('/api/v1/auth/admin/mfa/verify')) {
        verified = true;
        return Promise.resolve(
          jsonRes({
            user: {
              id: '9a5acc0c-7c13-45ac-b35b-08b9c2f93735',
              email: 'admin@dormiostay.in',
              role: 'admin',
              status: 'active',
              email_verified: true,
              created_at: '2026-12-03T00:00:00Z',
            },
          }),
        );
      }
      return Promise.resolve(jsonRes({ status: 'ok' }));
    });

    render(
      <Providers>
        <MemoryRouter initialEntries={['/admin/mfa']}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>,
    );

    await user.type(await screen.findByLabelText('Admin Email'), 'admin@dormiostay.in');
    await user.type(screen.getByLabelText('Password'), 'AdminStrong#2026');
    await user.click(screen.getByRole('button', { name: 'Continue to MFA Step' }));

    const codeInput = await screen.findByLabelText('6-Digit Authenticator Code');
    await user.type(codeInput, '123456');
    await user.click(screen.getByRole('button', { name: 'Verify & Open Admin Workspace' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    await waitFor(() => {
      expect(getStoredCsrfToken()).toBeNull();
    });
  });

  it('handles disabled auth 404 safely without crashing', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        jsonRes({ error: { code: 'NOT_FOUND', message: 'Not found', fields: {} } }, 404),
      ),
    );

    render(
      <Providers>
        <MemoryRouter initialEntries={['/login']}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>,
    );

    await user.type(await screen.findByLabelText('Email address'), 'student@icfai.edu.in');
    await user.type(screen.getByLabelText('Password'), 'StrongPass#2026');
    await user.click(screen.getByRole('button', { name: 'Sign in to DormioStay' }));

    expect(
      await screen.findByText('Authentication is currently disabled on this server.'),
    ).toBeInTheDocument();
  });

  it('renders dedicated /login without prototype tabs and with public home link', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        jsonRes({ error: { code: 'UNAUTHORIZED', message: 'Login required', fields: {} } }, 401),
      ),
    );

    render(
      <Providers>
        <MemoryRouter initialEntries={['/login']}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>,
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome to DormioStay.' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Back to Home/i })[0]).toHaveAttribute('href', '/');
    expect(screen.queryByRole('button', { name: 'Verify Code' })).not.toBeInTheDocument();
  });

  it('renders separate security-focused /admin/mfa portal', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        jsonRes({ error: { code: 'UNAUTHORIZED', message: 'Login required', fields: {} } }, 401),
      ),
    );

    render(
      <Providers>
        <MemoryRouter initialEntries={['/admin/mfa']}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>,
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Admin sign in' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Web-only admin portal/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to DormioStay/i })).toHaveAttribute('href', '/');
  });
});

function deferredResponse() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

const tenant = {
  id: '9a5acc0c-7c13-45ac-b35b-08b9c2f93735',
  email: 'tenant@example.test',
  role: 'tenant',
  status: 'active',
  email_verified: true,
  created_at: '2026-12-03T00:00:00Z',
};
const unauthorized = () => jsonRes({ error: { code: 'UNAUTHORIZED', message: 'Sign in' } }, 401);

function SessionProbe() {
  const auth = useAuth();
  return (
    <output>
      {auth.status} {auth.user?.id} {auth.errorMessage}
    </output>
  );
}

function renderSession() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <SessionProbe />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return client;
}

it('orders cookie writes, drops old account data immediately and ignores late session reads', async () => {
  const delayed = deferredResponse();
  const login = deferredResponse();
  const next = { ...tenant, id: 'b5ecce67-1933-4e06-a31b-3d558e4c5acf' };
  let reads = 0;
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (String(path).endsWith('/me')) {
      reads++;
      if (reads === 2) return delayed.promise;
      return jsonRes({ user: reads === 1 ? tenant : next, profile: null });
    }
    if (String(path).endsWith('/csrf')) return jsonRes({ token: 'csrf' });
    if (String(path).endsWith('/login')) return login.promise;
    throw new Error('Unexpected write');
  });
  const cache = renderSession();
  await screen.findByText('authenticated ' + tenant.id);
  cache.setQueryData(['private'], tenant.email);
  act(() => window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(reads).toBe(2));
  let pending!: ReturnType<typeof loginApi>;
  act(() => {
    pending = loginApi({ email: next.email, password: 'existing' });
  });
  await waitFor(() =>
    expect(fetchMock.mock.calls.some(([p]) => String(p).endsWith('/login'))).toBe(true),
  );
  expect(cache.getQueryData(['private'])).toBeUndefined();
  expect(screen.queryByText('authenticated ' + tenant.id)).toBeNull();
  await expect(logoutApi()).rejects.toMatchObject({ code: 'AUTH_BUSY' });
  await act(async () => {
    login.resolve(jsonRes({ user: next }));
    await pending;
  });
  await act(async () => {
    delayed.resolve(jsonRes({ user: tenant, profile: null }));
  });
  expect(screen.getByText('authenticated ' + next.id)).toBeVisible();
  expect(cache.getQueryData(['auth', 'me'])).toEqual({ user: next, profile: null });
  expect(fetchMock.mock.calls.filter(([p]) => String(p).endsWith('/logout'))).toHaveLength(0);
});

it.each([true, false])(
  'revalidates the ambient session after a reset (same account %s)',
  async (sameAccount) => {
    let reset = false;
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
      calls.push(String(path));
      if (String(path).endsWith('/me'))
        return reset && sameAccount ? unauthorized() : jsonRes({ user: tenant, profile: null });
      if (String(path).endsWith('/csrf')) return jsonRes({ token: 'session-bound' });
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toEqual({
        token: 'test-action',
        new_password: 'new password',
      });
      reset = true;
      return jsonRes({ status: 'ok', message: 'Updated' });
    });
    const cache = renderSession();
    await screen.findByText('authenticated ' + tenant.id);
    cache.setQueryData(['private'], 1);
    await act(async () => {
      await resetPasswordApi('test-action', 'new password');
    });
    expect(screen.getByText(sameAccount ? 'expired' : 'authenticated ' + tenant.id)).toBeVisible();
    expect(cache.getQueryData(['private'])).toBeUndefined();
    expect(calls.filter((p) => p.endsWith('/me'))).toHaveLength(2);
  },
);

it('retains a StrictMode action fragment until explicit confirmation and removes it from history', async () => {
  window.history.replaceState({}, '', '/verify-email#token=local-action');
  const posts: string[] = [];
  const mock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    if (String(path).endsWith('/csrf')) return jsonRes({ token: 'anonymous' });
    if (init?.method === 'POST') {
      posts.push(String(init.body));
      return jsonRes({ status: 'ok', message: 'Confirmed' });
    }
    return unauthorized();
  });
  const view = render(
    <StrictMode>
      <Providers>
        <MemoryRouter initialEntries={['/verify-email']}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>
    </StrictMode>,
  );
  const confirm = await screen.findByRole('button', { name: 'Verify Email Address' });
  expect(window.location.hash).toBe('');
  expect(posts).toEqual([]);
  await userEvent.click(confirm);
  await screen.findByText('Confirmed');
  expect(posts.map((p) => JSON.parse(p))).toEqual([{ token: 'local-action' }]);
  expect(mock.mock.calls.every(([p]) => !String(p).includes('local-action'))).toBe(true);
  view.unmount();
  render(
    <Providers>
      <MemoryRouter initialEntries={['/verify-email']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(screen.queryByRole('button', { name: 'Verify Email Address' })).toBeNull();
});

it.each([
  'login',
  'logout',
  'reset-password',
  'admin/login',
  'admin/mfa/enable',
  'admin/mfa/verify',
  'admin/mfa/recovery-codes/regenerate',
])('discards CSRF at the successful %s response headers even with malformed JSON', async (path) => {
  clearCsrfToken();
  const fetchMock = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(jsonRes({ token: 'before' }))
    .mockResolvedValueOnce(new Response('{', { status: 200 }));
  await expect(apiClient('/auth/' + path, { method: 'POST' })).rejects.toMatchObject({
    code: 'INVALID_RESPONSE',
  });
  expect(new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get('X-CSRF-Token')).toBe('before');
  expect(getStoredCsrfToken()).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it.each([
  [
    'unverified owner',
    'owner',
    { ...tenant, role: 'owner', email_verified: false },
    'Check your inbox.',
  ],
  ['wrong role', 'owner', tenant, 'Student Profile'],
  ['disabled account', 'tenant', { ...tenant, status: 'suspended' }, 'Welcome to DormioStay.'],
  ['malformed flag', 'tenant', { ...tenant, email_verified: 'false' }, 'Welcome to DormioStay.'],
])('guards the workspace for %s', async (_name, route, account, heading) => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/users/me/profile') || url.endsWith('/profile'))
      return jsonRes({
        account: {
          id: account.id,
          email: account.email,
          role: account.role,
          status: account.status,
          email_verified: account.email_verified,
          created_at: account.created_at,
        },
        profile: {
          full_name: 'Student Tester',
          phone: null,
          avatar_url: null,
          gender: null,
          preferred_budget_min: null,
          preferred_budget_max: null,
          preferred_areas: [],
          institution_id: null,
        },
      });
    return jsonRes({ user: account, profile: null });
  });
  render(
    <Providers>
      <MemoryRouter initialEntries={['/' + route]}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(await screen.findByRole('heading', { name: String(heading) })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Owner workspace' })).toBeNull();
});

it('shows failed logout while the authoritative session is still valid', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (String(path).endsWith('/csrf')) return jsonRes({ token: 'session' });
    if (String(path).endsWith('/logout'))
      return jsonRes({ error: { code: 'UNAVAILABLE', message: 'Unavailable' } }, 503);
    if (String(path).endsWith('/profile'))
      return jsonRes({
        account: tenant,
        profile: {
          full_name: 'Student Tester',
          phone: null,
          avatar_url: null,
          gender: null,
          preferred_budget_min: null,
          preferred_budget_max: null,
          preferred_areas: [],
          institution_id: null,
        },
      });
    return jsonRes({ user: tenant, profile: null });
  });
  render(
    <Providers>
      <MemoryRouter initialEntries={['/tenant']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  await screen.findByRole('heading', { name: 'Student Profile' });
  await userEvent.click(
    within(screen.getByRole('banner')).getByRole('button', { name: /Account menu/ }),
  );
  await userEvent.click(
    within(screen.getByRole('banner')).getByRole('menuitem', { name: 'Sign out' }),
  );
  expect(await screen.findByText(/^Sign-out could not be confirmed/)).toHaveAttribute(
    'role',
    'alert',
  );
  expect(
    within(screen.getByRole('banner')).getByRole('button', { name: /Account menu/ }),
  ).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Student Profile' })).toBeVisible();
  expect(fetchMock.mock.calls.filter(([p]) => String(p).endsWith('/logout'))).toHaveLength(1);
});

it('routes tenant login to /tenant/profile by default and respects explicit return destinations', async () => {
  const { roleHomePath } = await import('./auth-api');
  expect(roleHomePath('tenant')).toBe('/tenant/profile');
  expect(roleHomePath('owner')).toBe('/owner');
  expect(roleHomePath('admin', true)).toBe('/admin');
  expect(roleHomePath('admin', false)).toBe('/admin/mfa');

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (String(path).endsWith('/profile'))
      return jsonRes({
        account: tenant,
        profile: {
          full_name: 'Student Tester',
          phone: null,
          avatar_url: null,
          gender: null,
          preferred_budget_min: null,
          preferred_budget_max: null,
          preferred_areas: [],
          institution_id: null,
        },
      });
    return jsonRes({ user: tenant, profile: null });
  });

  const { unmount } = render(
    <Providers>
      <MemoryRouter initialEntries={['/login']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(await screen.findByRole('heading', { name: 'Student Profile' })).toBeVisible();
  unmount();

  render(
    <Providers>
      <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: '/search?q=tadong' } }]}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(await screen.findByRole('heading', { name: 'Explore student stays' })).toBeVisible();
});

it('removes regenerated codes and password when the confirmed Admin identity changes', async () => {
  let account = { ...tenant, role: 'admin' };
  const codes = Array.from({ length: 10 }, (_, i) => 'test-recovery-' + i);
  let regenerations = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, init) => {
    if (String(path).endsWith('/admin/session')) return jsonRes(account);
    if (String(path).endsWith('/csrf')) return jsonRes({ token: 'session' });
    if (String(path).endsWith('/regenerate')) {
      expect(JSON.parse(String(init?.body))).toEqual({ current_password: 'existing' });
      regenerations++;
      return jsonRes({ recovery_codes: codes });
    }
    return jsonRes({ user: account, profile: null });
  });
  render(
    <Providers>
      <MemoryRouter initialEntries={['/admin/mfa']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  await userEvent.type(await screen.findByLabelText('Current Password'), 'existing');
  await userEvent.click(screen.getByRole('button', { name: 'Regenerate 10 Recovery Codes' }));
  expect(await screen.findByText(codes[0]!)).toBeVisible();
  expect(regenerations).toBe(1);
  const old = account;
  account = { ...account, id: 'b5ecce67-1933-4e06-a31b-3d558e4c5acf' };
  act(() => window.dispatchEvent(new Event('focus')));
  expect(await screen.findByLabelText('Current Password')).toHaveValue('');
  expect(screen.queryByText(codes[0]!)).toBeNull();
  account = old;
  act(() => window.dispatchEvent(new Event('focus')));
  expect(await screen.findByLabelText('Current Password')).toHaveValue('');
  expect(screen.queryByText(codes[0]!)).toBeNull();
});

it('ignores a delayed initial restore after confirmed logout', async () => {
  const delayed = deferredResponse();
  let reads = 0,
    writes = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (String(path).endsWith('/me')) return ++reads === 1 ? delayed.promise : unauthorized();
    if (String(path).endsWith('/csrf')) return jsonRes({ token: 'csrf' });
    if (String(path).endsWith('/logout')) writes++;
    return jsonRes({ status: 'ok' });
  });
  const cache = renderSession();
  await waitFor(() => expect(reads).toBe(1));
  await act(async () => {
    await logoutApi();
  });
  await act(async () => {
    delayed.resolve(jsonRes({ user: tenant, profile: null }));
  });
  expect(reads).toBe(2);
  expect(writes).toBe(1);
  expect(screen.getByText('guest')).toBeVisible();
  expect(cache.getQueryData(['auth', 'me'])).toBeUndefined();
});

it('reports an unconfirmed Web login when the browser has no restorable session', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => {
    if (String(path).endsWith('/csrf')) return jsonRes({ token: 'anonymous' });
    if (String(path).endsWith('/login')) return jsonRes({ user: tenant });
    return unauthorized();
  });
  renderSession();
  await screen.findByText('guest');
  await act(async () => {
    await loginApi({ email: tenant.email, password: 'short' });
  });
  expect(screen.getByText('guest Sign-in could not be confirmed. Please try again.')).toBeVisible();
});
