import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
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

function open(path: string) {
  render(
    <Providers>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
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
