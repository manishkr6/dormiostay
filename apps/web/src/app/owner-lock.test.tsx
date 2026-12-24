// The onboarding lock over the real router, auth provider and API client.
import { useLayoutEffect } from 'react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCsrfToken } from '../lib/api-client';
import { Providers } from './providers';
import { AppRoutes } from './router';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const failure = (status: number, code: string) => json({ error: { code, message: code } }, status);

const LOCKED = [null, 'not_available', 'draft', 'submitted', 'needs_info', 'rejected'] as const;
const LABELS: Record<string, string> = {
  not_available: 'Not started',
  draft: 'Draft',
  submitted: 'Submitted for review',
  needs_info: 'More information requested',
  rejected: 'Rejected',
};
const PATHS = [
  '/',
  '/search',
  '/how-it-works',
  '/properties/hill-view',
  '/welcome',
  '/login',
  '/tenant/saved',
  '/no-such-page',
  '/owner',
  '/owner/account',
  '/owner/notifications',
  '/owner/reports',
  '/owner/properties',
  '/owner/properties/new',
  '/owner/visits',
  '/owner/availability',
];

const server = {
  role: 'owner' as 'owner' | 'tenant' | null,
  verified: true,
  status: null as string | null,
  profileFails: false,
  holdProfile: null as Promise<void> | null,
  calls: [] as string[],
};

beforeEach(() => {
  clearCsrfToken();
  Object.assign(server, {
    role: 'owner',
    verified: true,
    status: null,
    profileFails: false,
    holdProfile: null,
    calls: [],
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input).replace(/^.*\/api\/v1/, '');
    server.calls.push(`${init?.method ?? 'GET'} ${path}`);
    const account = {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'account@example.com',
      role: server.role,
      status: 'active',
      email_verified: server.verified,
      created_at: '2026-12-01T00:00:00Z',
    };
    if (path === '/auth/csrf') return json({ token: 'csrf' });
    if (path === '/auth/logout') {
      server.role = null;
      return json({ status: 'ok' });
    }
    if (path === '/auth/me')
      return server.role ? json({ user: account, profile: null }) : failure(401, 'UNAUTHORIZED');
    if (path === '/users/me/profile') {
      await server.holdProfile;
      if (server.profileFails) return failure(503, 'UNAVAILABLE');
      return json({
        account: { ...account, owner_application_status: server.status },
        profile: { full_name: 'Karma Bhutia', preferred_areas: [] },
      });
    }
    if (path === '/owner/application')
      return json({
        application:
          server.status === null || server.status === 'not_available'
            ? null
            : {
                id: '22222222-2222-4222-8222-222222222222',
                legal_name: 'Karma Bhutia',
                business_name: null,
                contact_phone: '+91 98000 00045',
                property_address: '5th Mile, Tadong',
                city_location_id: null,
                notes: null,
                review_notes: 'Please upload a clearer bill.',
                status: server.status,
                submitted_at: null,
                reviewed_at: null,
                created_at: '2026-12-01T00:00:00Z',
                updated_at: '2026-12-01T00:00:00Z',
                documents: [],
              },
      });
    return failure(404, 'NOT_FOUND');
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let navigate: NavigateFunction;
let shownPath = '';
function Probe() {
  const go = useNavigate();
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    navigate = go;
    shownPath = pathname;
  });
  return null;
}
const open = (...entries: string[]) =>
  render(
    <Providers>
      <MemoryRouter initialEntries={entries}>
        <AppRoutes />
        <Probe />
      </MemoryRouter>
    </Providers>,
  );
const go = (path: string) => act(async () => navigate(path));
const check = () => userEvent.click(screen.getByRole('button', { name: 'Check approval status' }));

async function expectLocked() {
  expect(
    await screen.findByRole('heading', { name: 'Host verification application' }),
  ).toBeVisible();
  expect(shownPath).toBe('/owner/application');
  const banner = within(screen.getByRole('banner'));
  expect(banner.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/owner/application',
  ]);
  expect(banner.getAllByRole('button').map((button) => button.textContent)).toEqual(['Sign out']);
  expect(screen.queryByRole('navigation', { name: /workspace|main/i })).toBeNull();
}

describe('an owner who is not approved', () => {
  it.each(LOCKED)('with status %s sees only the application, wherever they go', async (status) => {
    server.status = status;
    open('/owner');
    await expectLocked();
    expect(
      screen.getByText(LABELS[status ?? 'not_available']!, { selector: 'span' }),
    ).toBeVisible();
    if (status === 'needs_info' || status === 'rejected')
      expect(screen.getByText('Please upload a clearer bill.')).toBeVisible();
    for (const path of PATHS) {
      await go(path);
      await expectLocked();
    }
    expect(server.calls.filter((c) => /\/(visits|owner\/(properties|dashboard))/.test(c))).toEqual(
      [],
    );
  });

  it.each(PATHS)('is redirected from a direct visit to %s', async (path) => {
    server.status = 'submitted';
    open(path);
    await expectLocked();
  });

  it('stays on the application when the logo is used', async () => {
    open('/owner/application');
    await expectLocked();
    await userEvent.click(screen.getByRole('link', { name: 'DormioStay host application' }));
    await expectLocked();
  });

  it.each(['/terms', '/privacy', '/contact'])('can read %s, without other links', async (path) => {
    open(path);
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(shownPath).toBe(path);
    expect(within(screen.getByRole('banner')).getAllByRole('link')).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'dormiostay@gmail.com' })[0]).toHaveAttribute(
      'href',
      'mailto:dormiostay@gmail.com',
    );
  });

  it('can sign out', async () => {
    open('/owner');
    await expectLocked();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(shownPath).toBe('/login'));
    expect(server.calls).toContain('POST /auth/logout');
    await go('/search');
    await waitFor(() => expect(shownPath).toBe('/search'));
  });

  it('is let in by "Check approval status" once approved', async () => {
    server.status = 'submitted';
    open('/owner');
    await expectLocked();
    await check();
    expect(await screen.findByText(/Not approved yet/)).toBeVisible();
    server.profileFails = true;
    await check();
    expect(await screen.findByText(/couldn’t check your status/)).toBeVisible();
    await expectLocked();
    server.profileFails = false;
    server.status = 'approved';
    await check();
    expect(await screen.findByRole('link', { name: 'Availability' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Check approval status' })).toBeNull();
    await go('/search');
    await waitFor(() => expect(shownPath).toBe('/search'));
  });
});

describe('while approval is not known', () => {
  it('an approved owner never sees the application', async () => {
    let release!: () => void;
    server.holdProfile = new Promise((resolve) => (release = resolve));
    server.status = 'approved';
    open('/owner/account');
    expect(await screen.findByText('Checking your host approval…')).toBeVisible();
    expect(shownPath).toBe('/owner/account');
    await act(async () => release());
    expect(await screen.findByRole('link', { name: 'Availability' })).toBeVisible();
    expect(shownPath).toBe('/owner/account');
    expect(server.calls).not.toContain('GET /owner/application');
  });

  it.each(['/', '/owner', '/owner/application'])(
    'a failed check at %s opens nothing and can be retried',
    async (path) => {
      server.status = 'draft';
      server.profileFails = true;
      open(path);
      expect(await screen.findByText('We couldn’t check your host approval')).toBeVisible();
      expect(shownPath).toBe(path);
      expect(within(screen.getByRole('banner')).getAllByRole('link')).toHaveLength(1);
      expect(server.calls).not.toContain('GET /owner/application');
      server.profileFails = false;
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await expectLocked();
    },
  );
});

it('leaves an approved owner every page', async () => {
  server.status = 'approved';
  open('/owner/account');
  await screen.findByRole('link', { name: 'Availability' });
  for (const path of ['/', '/search', '/how-it-works', '/owner/reports', '/owner/visits']) {
    await go(path);
    await waitFor(() => expect(shownPath).toBe(path));
  }
});

it('sends an unverified owner to email verification, not to the application', async () => {
  server.verified = false;
  open('/owner/application');
  await waitFor(() => expect(shownPath).toBe('/verify-email'));
  expect(server.calls).not.toContain('GET /owner/application');
});

it.each(['tenant', null] as const)('does not hold back %s visitors', async (role) => {
  server.role = role;
  open('/');
  await waitFor(() => expect(server.calls).toContain('GET /auth/me'));
  for (const path of ['/search', '/how-it-works', '/terms']) {
    await go(path);
    await waitFor(() => expect(shownPath).toBe(path));
  }
  expect(server.calls).not.toContain('GET /users/me/profile');
});
