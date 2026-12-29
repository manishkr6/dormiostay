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
import { ownerPropertyDetailQueryKey } from './properties-api';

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

const LISTING = '44444444-4444-4444-8444-444444444444';
const CATEGORY = '55555555-5555-4555-8555-555555555555';

let user: ReturnType<typeof account>;
let approval: string;
let profile: Record<string, unknown>;
let applicationDown: boolean;
let profileDown: boolean;
/** The status and code that refuse a read of the profile. */
let profileRefusal: [number, string] | null;
let adminRefused: boolean;
let application: Record<string, unknown> | null;
/** The listing that the wizard edits, and what answers a read of it. */
let listing: Record<string, unknown>;
let onListing: (() => Response | Promise<Response>) | null;
/** Every request except the session checks. */
let requests: string[];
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
  profileDown = false;
  profileRefusal = null;
  adminRefused = false;
  application = null;
  listing = {
    id: LISTING,
    owner_id: user.id,
    name: 'Hill View',
    category_id: CATEGORY,
    description: 'Quiet rooms near the campus.',
    status: 'draft',
    location: null,
    rooms: [],
    images: [],
    amenity_ids: [],
  };
  onListing = null;
  requests = [];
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
    requests.push(path);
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
    if (path === '/users/me/profile' && profileRefusal) return failure(...profileRefusal);
    if (path === '/users/me/profile' && profileDown) return failure(503, 'UNAVAILABLE');
    if (path === '/users/me/profile')
      return json({ account: { ...user, owner_application_status: approval }, profile });
    if (path === '/owner/application')
      return applicationDown ? failure(503, 'UNAVAILABLE') : json({ application });
    if (path.startsWith(`/owner/properties/${LISTING}`)) {
      if (init?.method === 'PATCH')
        listing = {
          ...listing,
          ...(JSON.parse(String(init.body)) as { basic: Record<string, unknown> }).basic,
        };
      else if (onListing) return onListing();
      return json(listing);
    }
    if (path.startsWith('/admin/')) return adminRefused ? failure(403, 'FORBIDDEN') : json([]);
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

type Refresh = [string, Role, string, string, RegExp, () => readonly unknown[], () => void];
const REFRESHES: Refresh[] = [
  [
    'the host application',
    'owner',
    'draft',
    '/owner/application',
    /Legal full name/,
    () => ['owner', 'host-application', user.id],
    () => (applicationDown = true),
  ],
  [
    'the student profile',
    'tenant',
    'not_available',
    '/tenant/profile',
    /Full name/,
    () => ['own-profile', user.id],
    () => (profileDown = true),
  ],
  [
    'the owner account',
    'owner',
    'approved',
    '/owner/account',
    /Full name/,
    () => ['own-profile', user.id],
    () => (profileDown = true),
  ],
  [
    'a new listing, when the approval check fails',
    'owner',
    'approved',
    '/owner/properties/new',
    /Property name/i,
    () => ['owner', user.id, 'profile'],
    () => (profileDown = true),
  ],
  [
    'an existing listing, when its own read fails',
    'owner',
    'approved',
    `/owner/properties/${LISTING}/edit`,
    /Property name/i,
    () => ownerPropertyDetailQueryKey(user.id, LISTING),
    () => (onListing = () => failure(503, 'UNAVAILABLE')),
  ],
];
async function openWithUnsavedWords([, role, status, path, label]: Refresh) {
  user = account(role);
  approval = status;
  const client = open(path);
  if (path.endsWith('/edit')) await openBasics();
  const field = (await screen.findAllByLabelText(label))[0]!;
  await userEvent.clear(field);
  await userEvent.type(field, 'Unsaved words');
  return { client, field };
}
/** A saved listing resumes at its first unfinished step, so go back to the first one. */
async function openBasics() {
  await userEvent.click(await screen.findByRole('button', { name: /Basic info/i }));
}

describe.each(REFRESHES)('a failed refresh of %s', (...refresh) => {
  const [, , , , , key, fail] = refresh;
  it('keeps the page and its unsaved input', async () => {
    const { client, field } = await openWithUnsavedWords(refresh);
    fail();
    await act(() => client.refetchQueries({ queryKey: key(), exact: true }));
    // React shows the result of a read a moment after the read itself has ended.
    await settle();
    expect(client.getQueryState(key())?.status).toBe('error');
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue('Unsaved words');
  });
});

describe('returning to the window', () => {
  /** Makes everything that was read so far older than its `staleTime`. */
  const age = (client: QueryClient) =>
    act(async () => {
      for (const query of client.getQueryCache().getAll())
        query.setState({ dataUpdatedAt: Date.now() - 120_000 });
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  const PROFILE = '/users/me/profile';
  /** The reads of the open page. The notification bell refreshes by itself. */
  const reads = () => requests.filter((path) => !path.startsWith('/notifications'));

  it('reads out-of-date data again once, and recent data not at all', async () => {
    const client = open('/tenant/profile');
    await screen.findByLabelText(/Full name/);
    await settle();
    requests = [];
    await focusWindow();
    await focusWindow();
    expect(reads()).toEqual([]);
    await age(client);
    await focusWindow();
    expect(reads().filter((path) => path === PROFILE)).toHaveLength(1);
    const after = reads().length;
    await focusWindow();
    await settle();
    expect(reads()).toHaveLength(after);
  });

  it('does not start a second read while one is in flight', async () => {
    user = account('owner');
    approval = 'approved';
    const client = open(`/owner/properties/${LISTING}/edit`);
    await openBasics();
    await age(client);
    let answer!: (response: Response) => void;
    onListing = () => new Promise((resolve) => (answer = resolve));
    requests = [];
    await focusWindow();
    await focusWindow();
    await focusWindow();
    expect(reads().filter((path) => path.endsWith(LISTING))).toHaveLength(1);
    await act(async () => answer(json(listing)));
  });

  it.each([
    ['gets no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['meets a server fault', () => failure(503, 'UNAVAILABLE')],
    ['is refused', () => failure(403, 'FORBIDDEN')],
    ['finds the session ended', () => failure(401, 'SESSION_REVOKED')],
  ])('reads nothing when the check %s', async (_case, answer) => {
    const client = open('/tenant/profile');
    await screen.findByLabelText(/Full name/);
    await age(client);
    requests = [];
    onSession = answer;
    await focusWindow();
    expect(requests).not.toContain(PROFILE);
  });

  it('reads nothing for a check that was overtaken by a newer one', async () => {
    const client = open('/tenant/profile');
    await screen.findByLabelText(/Full name/);
    await age(client);
    let answer!: (response: Response) => void;
    onSession = () => new Promise((resolve) => (answer = resolve));
    await focusWindow();
    onSession = () => failure(503, 'UNAVAILABLE');
    await focusWindow();
    requests = [];
    await act(async () => answer(json({ user, profile: null })));
    await settle();
    expect(requests).not.toContain(PROFILE);
  });

  it('does not reload pages when a page itself asks for a check', async () => {
    const client = open('/tenant/profile');
    const name = await screen.findByLabelText(/Full name/);
    await age(client);
    await userEvent.type(name, ' Two');
    // The save makes the profile recent, but the saved list stays out of date.
    const list = client.getQueryCache().find({ queryKey: ['saved'], exact: false, type: 'active' });
    expect(list?.isStale()).toBe(true);
    requests = [];
    const before = sessionChecks;
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Profile updated successfully.');
    await waitFor(() => expect(sessionChecks).toBe(before + 1));
    await settle();
    expect(list?.isStale()).toBe(true);
    expect(reads().filter((path) => path !== '/auth/csrf')).toEqual([PROFILE]);
  });

  // The listing wizard closes itself when approval is refused. These pages stay open.
  it.each([
    ['/owner/account', 401, 'SESSION_REVOKED'],
    ['/owner/account', 403, 'ACCOUNT_DISABLED'],
    ['/owner/application', 401, 'SESSION_REVOKED'],
    ['/owner/application', 403, 'FORBIDDEN_ROLE'],
  ])(
    'reads nothing more on %s when the approval read answers %i %s',
    async (path, status, code) => {
      user = account('owner');
      approval = path === '/owner/account' ? 'approved' : 'draft';
      const client = open(path);
      const name = await screen.findByLabelText(/full name/i);
      await settle();
      await age(client);
      profileRefusal = [status, code];
      requests = [];
      await focusWindow();
      await settle();
      expect(client.getQueryState(['owner', user.id, 'profile'])?.error).toMatchObject({ code });
      expect(reads()).toEqual([PROFILE]);
      expect(name).toBeInTheDocument();
    },
  );

  it('asks for the session once, not in a loop, when the server refuses the reads', async () => {
    user = account('admin');
    const client = open('/admin/locations');
    await screen.findAllByLabelText(/Search/i);
    await age(client);
    adminRefused = true;
    const before = sessionChecks;
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    const checks = sessionChecks - before;
    // The focus check, and at most one more for each group of refused reads.
    expect(checks).toBeGreaterThan(1);
    expect(checks).toBeLessThan(8);
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(sessionChecks - before).toBe(checks);
  });

  it('notices a host approval and opens the workspace', async () => {
    user = account('owner');
    approval = 'submitted';
    application = { status: 'submitted', legal_name: 'Pema Lepcha', documents: [] };
    const client = open('/owner/application');
    expect(await screen.findByText(/Owner onboarding/)).toBeVisible();
    await age(client);
    approval = 'approved';
    application = { ...application, status: 'approved' };
    await focusWindow();
    await waitFor(() => expect(screen.queryByText(/Owner onboarding/)).toBeNull());
    expect(screen.getByLabelText(/Legal full name/)).toHaveValue('Pema Lepcha');
  });

  it('notices a withdrawn approval, and asks for nothing that needs it', async () => {
    user = account('owner');
    approval = 'approved';
    const client = open(`/owner/properties/${LISTING}/edit`);
    await openBasics();
    await age(client);
    approval = 'rejected';
    requests = [];
    await focusWindow();
    expect(
      await screen.findByRole('heading', { name: 'Host verification application' }),
    ).toBeVisible();
    expect(requests.some((path) => path.startsWith('/owner/properties'))).toBe(false);
  });

  it('updates a profile around the unsaved words', async () => {
    const client = open('/tenant/profile');
    const name = await screen.findByLabelText(/Full name/);
    await userEvent.clear(name);
    await userEvent.type(name, 'Unsaved words');
    await age(client);
    profile = { ...profile, full_name: 'Changed elsewhere', phone: '+919832012345' };
    await focusWindow();
    await waitFor(() => expect(screen.getByLabelText(/Phone number/)).toHaveValue('+919832012345'));
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue('Unsaved words');
  });

  it.each(REFRESHES)('keeps unsaved words in %s, even if a read fails', async (...refresh) => {
    const [, , , , , key, fail] = refresh;
    const { client, field } = await openWithUnsavedWords(refresh);
    await age(client);
    requests = [];
    await focusWindow();
    expect(reads().length).toBeGreaterThan(0);
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue('Unsaved words');
    await age(client);
    fail();
    await focusWindow();
    expect(client.getQueryState(key())?.status).toBe('error');
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue('Unsaved words');
  });

  it('never lets a slow read replace a listing that was saved meanwhile', async () => {
    user = account('owner');
    approval = 'approved';
    const client = open(`/owner/properties/${LISTING}/edit`);
    await openBasics();
    const name = () => screen.getAllByLabelText(/Property name/i)[0]!;
    await userEvent.clear(name());
    await userEvent.type(name(), 'New name');
    await age(client);
    const old = json(listing);
    let answer!: (response: Response) => void;
    onListing = () => new Promise((resolve) => (answer = resolve));
    await focusWindow();
    await userEvent.click(screen.getByRole('button', { name: 'Save & next' }));
    await waitFor(() => expect(listing['name']).toBe('New name'));
    await settle();
    await act(async () => answer(old));
    await settle();
    expect(client.getQueryData(ownerPropertyDetailQueryKey(user.id, LISTING))).toMatchObject({
      name: 'New name',
    });
  });
});

it('keeps a validation message through a background refresh, but not past a save', async () => {
  const client = open('/tenant/profile');
  const name = await screen.findByLabelText(/Full name/);
  await userEvent.clear(name);
  await userEvent.tab();
  await waitFor(() => expect(name).toHaveAttribute('aria-invalid', 'true'));
  profile = { ...profile, phone: '+919832012345' };
  await act(() => client.refetchQueries({ queryKey: ['own-profile'] }));
  await waitFor(() => expect(screen.getByLabelText(/Phone number/)).toHaveValue('+919832012345'));
  await settle();
  expect(name).toHaveAttribute('aria-invalid', 'true');
  // The field still counts as visited, so the message goes as soon as the name is valid again.
  await userEvent.type(name, 'Typed name');
  await waitFor(() => expect(name).not.toHaveAttribute('aria-invalid'));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Profile updated successfully.');
  await settle();
  // After a save the fields start over: an empty name is reported on leaving it, not before.
  await userEvent.clear(name);
  await settle();
  expect(name).not.toHaveAttribute('aria-invalid');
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
