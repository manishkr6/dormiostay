import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { clearCsrfToken } from '../../lib/api-client';
import type { UserResponse } from '../../lib/auth-api';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function account(role: 'owner' | 'tenant', email_verified: boolean): UserResponse {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'account-a@example.com',
    role,
    status: 'active',
    email_verified,
    created_at: '2026-12-01T00:00:00Z',
  };
}

/** The signed-in account, and what the link and the owner's application change on the server. */
const server = {
  user: null as UserResponse | null,
  onVerify: () => {},
  onLogin: () => {},
  logoutFails: false,
  resendFails: false,
  application: 'not_available' as 'not_available' | 'draft',
  holdMe: null as Promise<void> | null,
  posts: [] as string[],
};

const APPLICATION = {
  id: '22222222-2222-4222-8222-222222222222',
  owner_id: '11111111-1111-4111-8111-111111111111',
  legal_name: 'Karma Bhutia',
  business_name: null,
  contact_phone: '+91 98000 00045',
  property_address: '5th Mile, Tadong',
  city_location_id: null,
  notes: null,
  review_notes: null,
  status: 'draft',
  submitted_at: null,
  reviewed_at: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  documents: [],
};

beforeEach(() => {
  clearCsrfToken();
  Object.assign(server, {
    user: null,
    onVerify: () => {},
    onLogin: () => {},
    logoutFails: false,
    resendFails: false,
    application: 'not_available',
    holdMe: null,
    posts: [],
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input).replace(/^.*\/api\/v1/, '');
    if (init?.method === 'POST') server.posts.push(path);
    if (path === '/auth/csrf') return json({ token: 'csrf' });
    if (path === '/auth/verify-email') {
      server.onVerify();
      return json({ status: 'ok', message: 'Email verified successfully.' });
    }
    if (path === '/auth/login') {
      server.onLogin();
      return json({ user: server.user });
    }
    if (path === '/auth/logout') {
      if (server.logoutFails)
        return json({ error: { code: 'UNAVAILABLE', message: 'Unavailable' } }, 503);
      server.user = null;
      return json({ status: 'ok' });
    }
    if (path === '/auth/resend-verification')
      return server.resendFails
        ? json({ error: { code: 'RATE_LIMITED', message: 'Slow down' } }, 429)
        : json({ status: 'ok', message: 'If that email exists, a link has been sent.' });
    if (path === '/auth/me') {
      if (server.holdMe) await server.holdMe;
      return server.user
        ? json({ user: server.user, profile: null })
        : json({ error: { code: 'UNAUTHORIZED', message: 'Sign in' } }, 401);
    }
    if (path === '/users/me/profile')
      return json({
        account: { ...server.user, owner_application_status: server.application },
        profile: { full_name: 'Karma Bhutia', preferred_areas: [] },
      });
    if (path === '/owner/application') {
      if (init?.method === 'POST') {
        server.application = 'draft';
        return json(APPLICATION);
      }
      return json({ application: server.application === 'draft' ? APPLICATION : null });
    }
    return json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

const Path = () => <output aria-label="path">{useLocation().pathname}</output>;
const path = () => screen.getByRole('status', { name: 'path' }).textContent;

function open(path: string) {
  render(
    <Providers>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <Path />
      </MemoryRouter>
    </Providers>,
  );
}

async function followLink() {
  window.history.replaceState(null, '', '/verify-email#token=single-use-token');
  open('/verify-email');
  const confirm = await screen.findByRole('button', { name: 'Verify Email Address' });
  await waitFor(() => expect(confirm).toBeEnabled());
  await userEvent.click(confirm);
  await screen.findByText('Email verified successfully.');
}

const main = () => screen.getByRole('main');
const button = (name: string) => screen.queryByRole('button', { name });
const FORM = 'Host verification application';

describe('after confirming the verification link', () => {
  it('sends a newly verified owner to the host application', async () => {
    server.user = account('owner', false);
    server.onVerify = () => (server.user = account('owner', true));
    await followLink();
    expect(button('Continue to Sign In')).toBeNull();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Continue to host application' }),
    );
    expect(await screen.findByRole('heading', { name: FORM })).toBeVisible();
  });

  it('sends a newly verified tenant to the search page', async () => {
    server.user = account('tenant', false);
    server.onVerify = () => (server.user = account('tenant', true));
    await followLink();
    await userEvent.click(await screen.findByRole('button', { name: 'Find a stay' }));
    await waitFor(() => expect(button('Find a stay')).toBeNull());
    expect(document.title).toMatch(/search|stays/i);
  });

  it.each([
    ['still unverified', false],
    ['already verified before the link', true],
  ])('reports a possible mismatch when account A is %s', async (_name, verified) => {
    server.user = account('owner', verified);
    await followLink();
    expect(await screen.findByText(/This link may belong to another account/)).toBeVisible();
    expect(screen.getByText('account-a@example.com')).toBeVisible();
    expect(button('Continue to host application')).toBeNull();
    expect(button('Continue to Sign In')).toBeNull();

    await userEvent.click(within(main()).getByRole('button', { name: 'Sign out' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Continue to Sign In' }));
    expect(await screen.findByLabelText('Email address')).toBeVisible();
    expect(server.posts).toContain('/auth/logout');
  });

  it('reports a possible mismatch when another account signed in meanwhile', async () => {
    server.user = account('owner', false);
    server.onVerify = () =>
      (server.user = {
        ...account('owner', true),
        id: '33333333-3333-4333-8333-333333333333',
        email: 'account-b@example.com',
      });
    await followLink();
    expect(await screen.findByText(/This link may belong to another account/)).toBeVisible();
    expect(screen.getByText('account-b@example.com')).toBeVisible();
  });

  it('keeps the mismatch and says so when signing out fails', async () => {
    server.user = account('owner', true);
    server.logoutFails = true;
    await followLink();
    await userEvent.click(within(main()).getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText(/Sign-out could not be confirmed/)).toBeVisible();
    expect(screen.getByText(/This link may belong to another account/)).toBeVisible();
  });

  it('waits for the first session check before the link can be used', async () => {
    let release!: () => void;
    server.holdMe = new Promise((resolve) => (release = resolve));
    window.history.replaceState(null, '', '/verify-email#token=single-use-token');
    open('/verify-email');
    expect(await screen.findByRole('button', { name: 'Verify Email Address' })).toBeDisabled();
    server.holdMe = null;
    await act(async () => release());
    await waitFor(() => expect(button('Verify Email Address')).toBeEnabled());
    expect(server.posts).toEqual([]);
  });

  it('takes a guest through sign-in to the application', async () => {
    await followLink();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to Sign In' }));
    server.onLogin = () => (server.user = account('owner', true));
    await userEvent.type(await screen.findByLabelText('Email address'), 'account-a@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'synthetic pass 45');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in to DormioStay' }));
    expect(await screen.findByRole('heading', { name: FORM })).toBeVisible();
  });
});

describe('an unverified account on the email page', () => {
  it.each([
    ['tenant', 'Sign out & use a different email'],
    ['tenant', 'Back to login'],
    ['owner', 'Sign out & use a different email'],
    ['owner', 'Back to login'],
  ] as const)('lets a signed-in %s leave with "%s"', async (role, name) => {
    server.user = account(role, false);
    open('/verify-email');
    // The address comes from the session, for example when the page was opened from the banner.
    expect(await screen.findByText('account-a@example.com')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name }));
    expect(await screen.findByRole('button', { name: 'Sign in to DormioStay' })).toBeVisible();
    expect(server.posts).toEqual(['/auth/logout']);
    // A loop would show the email page again once the session check settles.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(path()).toBe('/login');
    expect(screen.queryByText(/session has expired/)).not.toBeInTheDocument();
  });

  it('stays, and says so, when signing out fails', async () => {
    server.user = account('owner', false);
    server.logoutFails = true;
    open('/verify-email');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Sign out & use a different email' }),
    );
    expect(await screen.findByText(/Sign-out could not be confirmed/)).toBeVisible();
    expect(path()).toBe('/verify-email');
    server.logoutFails = false;
    await userEvent.click(button('Back to login')!);
    await waitFor(() => expect(path()).toBe('/login'));
  });

  it('takes a guest back to sign-in without signing out', async () => {
    open('/verify-email');
    await screen.findByLabelText('Email address');
    expect(button('Sign out & use a different email')).toBeNull();
    await userEvent.click(button('Back to login')!);
    await waitFor(() => expect(path()).toBe('/login'));
    expect(server.posts).toEqual([]);
  });

  it('does not send a signed-in tenant from sign-in back to the email page', async () => {
    server.user = account('tenant', false);
    open('/login');
    await waitFor(() => expect(path()).toBe('/tenant/profile'));
  });
});

const BANNER = 'Email verification';
const banner = () => screen.queryByRole('region', { name: BANNER });

describe('pages open to an unverified account', () => {
  it.each([
    ['/tenant/saved', 'Saved Stays'],
    ['/tenant/visits', 'My visits'],
    ['/tenant/reports', 'My reports'],
    ['/tenant/profile', 'Student Profile'],
  ])('opens %s to a tenant, with the banner only while unverified', async (route, name) => {
    server.user = account('tenant', false);
    open(route);
    expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
    expect(path()).toBe(route);
    expect(banner()).toBeVisible();
    server.user = account('tenant', true);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(banner()).toBeNull());
    expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
    expect(path()).toBe(route);
  });

  it('still sends an unverified owner from the workspace to the email page', async () => {
    server.user = account('owner', false);
    open('/owner/properties');
    await waitFor(() => expect(path()).toBe('/verify-email'));
  });

  it.each(['tenant', 'owner'] as const)(
    'shows the banner to an unverified %s on the homepage, with a resend and a link',
    async (role) => {
      server.user = account(role, false);
      open('/');
      const region = within(await screen.findByRole('region', { name: BANNER }));
      expect(region.getByText('Verify your email to unlock all features.')).toBeVisible();
      server.resendFails = true;
      await userEvent.click(region.getByRole('button', { name: 'Resend email' }));
      expect(await region.findByText(/Too many attempts/)).toBeVisible();
      server.resendFails = false;
      await userEvent.click(region.getByRole('button', { name: 'Resend email' }));
      expect(await region.findByText('Check your inbox for a new link.')).toBeVisible();
      expect(server.posts).toEqual(['/auth/resend-verification', '/auth/resend-verification']);

      // Coming back from the inbox checks the session again; the result must still be there.
      let release!: () => void;
      server.holdMe = new Promise((resolve) => (release = resolve));
      act(() => void window.dispatchEvent(new Event('focus')));
      expect(region.getByText('Check your inbox for a new link.')).toBeVisible();
      await act(async () => release());
      await userEvent.click(region.getByRole('link', { name: 'Verify email' }));
      await waitFor(() => expect(path()).toBe('/verify-email'));
      expect(await screen.findByText('account-a@example.com')).toBeVisible();
    },
  );

  it.each([
    ['a guest', null, 'link', /Sign In/],
    ['a verified tenant', account('tenant', true), 'button', /Account menu/],
  ] as const)('shows no banner to %s', async (_name, user, role, label) => {
    server.user = user;
    open('/');
    expect((await screen.findAllByRole(role, { name: label })).length).toBeGreaterThan(0);
    expect(banner()).toBeNull();
  });
});
