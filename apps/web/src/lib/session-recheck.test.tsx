// Returning to the window, or closing a file picker, re-checks the session. That must never
// replace a page that is being used, whatever the role.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/router';
import { ToastProvider } from '../components/ui/toast';
import { clearCsrfToken } from './api-client';
import { AuthProvider } from './auth-context';

type Role = 'tenant' | 'owner' | 'admin';
const account = (role: Role, id = '11111111-1111-4111-8111-111111111111') => ({
  id,
  email: `${role}@example.test`,
  role,
  status: 'active',
  email_verified: true,
  created_at: '2026-12-03T00:00:00Z',
});
const json = (body: unknown, status = 200) => Response.json(body, { status });
const failure = (status: number, code: string) =>
  json({ error: { code, message: 'Refused' } }, status);

let user: ReturnType<typeof account>;
let approval: string;
let profile: Record<string, unknown>;
let applicationDown: boolean;
let sessionChecks: number;
/** Replaces the next answers of the session check. */
let onSession: (() => Response | Promise<Response>) | null;
let onAdminSession: (() => Response | Promise<Response>) | null;
/** The bodies of the profile saves, and what answers them. */
let saves: Record<string, unknown>[];
let onSave: (() => Response | Promise<Response>) | null;

beforeEach(() => {
  clearCsrfToken();
  user = account('tenant');
  approval = 'draft';
  profile = {
    full_name: 'Pema Lepcha',
    phone: null,
    avatar_url: null,
    gender: null,
    preferred_budget_min: null,
    preferred_budget_max: null,
    preferred_areas: [],
  };
  applicationDown = false;
  sessionChecks = 0;
  onSession = null;
  onAdminSession = null;
  saves = [];
  onSave = null;
  vi.restoreAllMocks();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = new URL(String(input), 'http://localhost').pathname.replace('/api/v1', '');
    if (path === '/auth/me') {
      sessionChecks += 1;
      return onSession ? onSession() : json({ user, profile: null });
    }
    if (path === '/auth/admin/session') return onAdminSession ? onAdminSession() : json(user);
    if (path === '/auth/csrf') return json({ token: 'sess.1.n.s' });
    if (path === '/users/me/profile' && init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      saves.push(body);
      if (onSave) return onSave();
      // Like the API, which trims the name.
      if (typeof body['full_name'] === 'string') body['full_name'] = body['full_name'].trim();
      profile = { ...profile, ...body };
    }
    if (path === '/users/me/profile')
      return json({ account: { ...user, owner_application_status: approval }, profile });
    if (path === '/owner/application')
      return applicationDown ? failure(503, 'UNAVAILABLE') : json({ application: null });
    if (path.startsWith('/admin/')) return json([]);
    return json({ items: [], total: 0, unread_count: 0 });
  });
});

function open(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 30_000 } },
  });
  // The listing wizard needs a data router, as in main.tsx.
  const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
    initialEntries: [path],
  });
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return client;
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
async function focusWindow() {
  const before = sessionChecks;
  act(() => void window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(sessionChecks).toBe(before + 1));
  await settle();
}

const FORMS: [string, Role, string, string, RegExp][] = [
  ['the host application', 'owner', 'draft', '/owner/application', /Legal full name/],
  ['a new listing', 'owner', 'approved', '/owner/properties/new', /Property name/i],
  ['the owner account', 'owner', 'approved', '/owner/account', /Full name/],
  ['the student profile', 'tenant', 'not_available', '/tenant/profile', /Full name/],
  ['an admin page', 'admin', 'not_available', '/admin/locations', /Search/i],
];

describe.each(FORMS)('unsaved input in %s', (_name, role, status, path, label) => {
  async function type() {
    user = account(role);
    approval = status;
    const client = open(path);
    const field = (await screen.findAllByLabelText(label))[0]!;
    await userEvent.clear(field);
    await userEvent.type(field, 'Unsaved words');
    return { client, field };
  }

  it('stays on the page during and after a check', async () => {
    const { field } = await type();
    let answer!: (response: Response) => void;
    onSession = () => new Promise((resolve) => (answer = resolve));
    await focusWindow();
    expect(screen.queryByText('Verifying your session…')).toBeNull();
    expect(field).toBeVisible();
    await act(async () => answer(json({ user, profile: null })));
    await settle();
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue('Unsaved words');
  });

  it.each([
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a server fault', () => failure(503, 'UNAVAILABLE')],
    ['too many requests', () => failure(429, 'RATE_LIMITED')],
  ])('stays when the check gets no answer: %s', async (_case, answer) => {
    const { field } = await type();
    onSession = answer;
    await focusWindow();
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue('Unsaved words');
  });

  it('is dropped, with the cache, once the server says that the session ended', async () => {
    const { client, field } = await type();
    onSession = () => failure(401, 'SESSION_REVOKED');
    await focusWindow();
    await waitFor(() => expect(field).not.toBeInTheDocument());
    expect(client.getQueryData(['auth', 'me'])).toBeUndefined();
  });

  it('is not carried over to another account of the same role', async () => {
    const { field } = await type();
    user = account(role, '22222222-2222-4222-8222-222222222222');
    await focusWindow();
    await waitFor(() => expect(field).not.toBeInTheDocument());
    const fresh = (await screen.findAllByLabelText(label))[0]!;
    expect(fresh).not.toHaveValue('Unsaved words');
  });
});

it.each([
  ['refuses the Admin session', () => failure(403, 'MFA_REQUIRED')],
  ['ends the Admin session', () => failure(401, 'SESSION_EXPIRED')],
])('closes the console when a check %s', async (_case, answer) => {
  user = account('admin');
  open('/admin/locations');
  const field = (await screen.findAllByLabelText(/Search/i))[0]!;
  onAdminSession = answer;
  await focusWindow();
  await waitFor(() => expect(field).not.toBeInTheDocument());
});

it('does not keep an Admin on screen when another Admin cannot be confirmed', async () => {
  user = account('admin');
  open('/admin/locations');
  const field = (await screen.findAllByLabelText(/Search/i))[0]!;
  user = account('admin', '22222222-2222-4222-8222-222222222222');
  onAdminSession = () => failure(503, 'UNAVAILABLE');
  await focusWindow();
  await waitFor(() => expect(field).not.toBeInTheDocument());
});

it('keeps the host application open when a refresh of it fails', async () => {
  user = account('owner');
  const client = open('/owner/application');
  const field = await screen.findByLabelText(/Legal full name/);
  await userEvent.type(field, 'Unsaved words');
  applicationDown = true;
  await act(() => client.refetchQueries({ queryKey: ['owner', 'host-application'] }));
  expect(field).toBeInTheDocument();
  expect(field).toHaveValue('Unsaved words');
});

it('fills only untouched profile fields when a newer profile arrives', async () => {
  const client = open('/tenant/profile');
  const name = await screen.findByLabelText(/Full name/);
  await userEvent.clear(name);
  await userEvent.type(name, 'Unsaved words');
  profile = { ...profile, full_name: 'Changed elsewhere', phone: '+919832012345' };
  await act(() => client.refetchQueries({ queryKey: ['own-profile'] }));
  await waitFor(() => expect(screen.getByLabelText(/Phone number/)).toHaveValue('+919832012345'));
  expect(name).toHaveValue('Unsaved words');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
});

it('shows the saved profile, as the server stored it, after a save', async () => {
  open('/tenant/profile');
  const name = await screen.findByLabelText(/Full name/);
  await userEvent.clear(name);
  await userEvent.type(name, 'Typed name');
  profile = { ...profile, full_name: 'Stored name' };
  onSave = () => json({ account: { ...user, owner_application_status: 'not_available' }, profile });
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.getByLabelText(/Full name/)).toHaveValue('Stored name'));
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

it('keeps the profile form when the email was verified in another window', async () => {
  user = { ...user, email_verified: false };
  open('/tenant/profile');
  const name = await screen.findByLabelText(/Full name/);
  await userEvent.clear(name);
  await userEvent.type(name, 'Unsaved words');
  user = { ...user, email_verified: true };
  await focusWindow();
  await waitFor(() =>
    expect(screen.queryByRole('region', { name: 'Email verification' })).toBeNull(),
  );
  expect(name).toBeInTheDocument();
  expect(name).toHaveValue('Unsaved words');
});

describe.each([
  ['the student profile', 'tenant', '/tenant/profile'],
  ['the owner account', 'owner', '/owner/account'],
] as const)('saving %s', (_name, role, path) => {
  const PHONE = '+91 98320 12345';
  const name = () => screen.getByLabelText(/Full name/);
  const phone = () => screen.getByLabelText(/Phone number/);
  const button = () => screen.getByRole('button', { name: 'Save changes' });
  async function openProfile() {
    user = account(role);
    approval = role === 'owner' ? 'approved' : 'not_available';
    const client = open(path);
    await screen.findByLabelText(/Full name/);
    return client;
  }
  async function replace(field: HTMLElement, text: string) {
    await userEvent.clear(field);
    await userEvent.type(field, text);
  }
  async function save() {
    const before = saves.length;
    await userEvent.click(button());
    await waitFor(() => expect(saves).toHaveLength(before + 1));
  }
  /** The server's copy changes elsewhere, and a background read brings it. */
  async function refreshWith(change: Record<string, unknown>, client: QueryClient) {
    profile = { ...profile, ...change };
    await act(() => client.refetchQueries({ queryKey: ['own-profile'] }));
    await settle();
  }
  function holdSave() {
    let answer!: (response: Response) => void;
    onSave = () => new Promise((resolve) => (answer = resolve));
    return async (response: Response) => {
      onSave = null;
      await act(async () => answer(response));
      await settle();
    };
  }
  const saved = (change: Record<string, unknown>) => {
    profile = { ...profile, ...change };
    return json({ account: { ...user, owner_application_status: approval }, profile });
  };

  it('keeps words typed after a save that changed nothing', async () => {
    const client = await openProfile();
    await userEvent.type(name(), ' ');
    await save();
    await screen.findByText('Profile updated successfully.');
    await settle();
    expect(name()).toHaveValue('Pema Lepcha');
    expect(button()).toBeDisabled();
    await replace(name(), 'Second edit');
    await refreshWith({ phone: PHONE }, client);
    expect(phone()).toHaveValue(PHONE);
    expect(name()).toHaveValue('Second edit');
    await save();
    expect(saves[1]).toEqual({ full_name: 'Second edit' });
  });

  it('keeps the typed words when a refresh lands during a save that then fails', async () => {
    const client = await openProfile();
    await replace(name(), 'Typed name');
    const answer = holdSave();
    await save();
    await refreshWith({ phone: PHONE }, client);
    expect(phone()).toHaveValue(PHONE);
    expect(name()).toHaveValue('Typed name');
    await answer(failure(500, 'INTERNAL_SERVER_ERROR'));
    expect(screen.getByRole('alert')).toBeVisible();
    expect(name()).toHaveValue('Typed name');
    await refreshWith({ phone: null }, client);
    expect(name()).toHaveValue('Typed name');
    await save();
    expect(saves[1]).toEqual({ full_name: 'Typed name' });
  });

  it('keeps what is typed while a save is in flight as a new unsaved edit', async () => {
    await openProfile();
    await replace(name(), 'First');
    const answer = holdSave();
    await save();
    await userEvent.type(name(), ' and more');
    await userEvent.type(phone(), PHONE);
    await answer(saved({ full_name: 'First' }));
    expect(name()).toHaveValue('First and more');
    expect(phone()).toHaveValue(PHONE);
    await save();
    expect(saves[1]).toEqual({ full_name: 'First and more', phone: PHONE });
  });

  it.each([false, true])(
    'keeps a field put back to its old value during the save (refresh first: %s)',
    async (refreshFirst) => {
      const client = await openProfile();
      await replace(name(), 'Changed');
      const answer = holdSave();
      await save();
      await replace(name(), 'Pema Lepcha');
      if (refreshFirst) await refreshWith({ full_name: 'Changed' }, client);
      await answer(saved({ full_name: 'Changed' }));
      expect(name()).toHaveValue('Pema Lepcha');
      await save();
      expect(saves[1]).toEqual({ full_name: 'Pema Lepcha' });
    },
  );

  it('leaves nothing edited after a save, so later refreshes fill every field', async () => {
    const client = await openProfile();
    await replace(name(), 'Saved name');
    await save();
    await screen.findByText('Profile updated successfully.');
    await settle();
    expect(button()).toBeDisabled();
    await refreshWith({ full_name: 'Changed elsewhere', phone: PHONE }, client);
    expect(name()).toHaveValue('Changed elsewhere');
    expect(phone()).toHaveValue(PHONE);
    expect(button()).toBeDisabled();
  });

  it('starts clean for another account, which still receives refreshes', async () => {
    const client = await openProfile();
    await replace(name(), 'Private words');
    user = account(role, '22222222-2222-4222-8222-222222222222');
    profile = { ...profile, full_name: 'Someone Else' };
    await focusWindow();
    await waitFor(() => expect(name()).toHaveValue('Someone Else'));
    expect(button()).toBeDisabled();
    await refreshWith({ full_name: 'Someone New' }, client);
    expect(name()).toHaveValue('Someone New');
  });
});
