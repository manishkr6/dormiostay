// T-28 Web: shared saved state, optimistic updates, authorization scoping and the Saved page.
// Most tests drive AuthContext directly (the real AuthProvider additionally clears the whole query
// cache on identity changes), so they show the saved-properties provider is safe on its own; the
// last group uses the real AuthProvider lifecycle for sign-out, sign-in and other-tab changes.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, useAuth, type AuthContextValue } from './auth-store';
import { AuthProvider } from './auth-context';
import { getSafeReturnTo, loginApi, type UserResponse } from './auth-api';
import { clearCsrfToken } from './api-client';
import { ToastContext, type ToastMessage } from './toast-context';
import { SavedPropertiesProvider } from './saved-properties-context';
import { PublicPropertyCard } from '../components/property/PublicPropertyCard';
import { SaveHeartButton } from '../components/property/SaveHeartButton';
import { SavedPropertiesPage } from '../pages/tenant/SavedPropertiesPage';
import type { PublicPropertySearchItem } from './public-discovery-api';
import { AppRoutes } from '../app/router';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const GONE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function card(id: string, name: string): PublicPropertySearchItem {
  return {
    id,
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    category_id: '66666666-6666-4666-8666-666666666666',
    category_name: 'PG',
    gender_policy: 'girls',
    verification_status: 'verified',
    published_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-12T00:00:00Z',
    last_availability_update_at: '2026-12-12T00:00:00Z',
    starting_monthly_rent: 6500,
    matching_available_beds: 1,
    total_available_beds: 4,
    sharing_types: ['double'],
    location: null,
    cover_image: null,
    amenities: [],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
  };
}
const ITEM_A = card(A, 'Stay Alpha');
const ITEM_B = card(B, 'Stay Bravo');
const CARDS: Record<string, PublicPropertySearchItem> = { [A]: ITEM_A, [B]: ITEM_B };

function entry(id: string, savedAt = '2026-12-15T10:00:00Z') {
  const property = CARDS[id];
  return property
    ? { property_id: id, saved_at: savedAt, available: true, property }
    : { property_id: id, saved_at: savedAt, available: false, property: null };
}
function list(ids: string[]) {
  return { items: ids.map((id) => entry(id)), total: ids.length, limit: 200 };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
const noContent = () => new Response(null, { status: 204 });
const apiError = (status: number, code: string, message = 'x') =>
  json({ error: { code, message } }, status);

// ---------------------------------------------------------------------------------------------
// A controllable server: each call can be answered immediately or held and released later.
interface Call {
  method: string;
  path: string;
  headers: Headers;
  respond: (response: Response) => void;
  answered: boolean;
}
let calls: Call[] = [];
const serverState = new Set<string>();
const stateful = () => json(list([...serverState]));
let answer: (call: Call) => Response | null = () => null;

function mockServer() {
  calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.pathname === '/api/v1/auth/csrf') return Promise.resolve(json({ token: 'sess.t28' }));
    return new Promise<Response>((resolve) => {
      const call: Call = {
        method,
        path: url.pathname,
        headers: new Headers(init?.headers),
        answered: false,
        respond: (response) => {
          call.answered = true;
          // The fake server remembers successful writes, like the real one.
          const id = url.pathname.split('/').at(-1) ?? '';
          if (response.status === 204 && method === 'POST') serverState.add(id);
          if (response.status === 204 && method === 'DELETE') serverState.delete(id);
          resolve(response);
        },
      };
      calls.push(call);
      const immediate = answer(call);
      if (immediate) call.respond(immediate);
    });
  });
}
const writes = () => calls.filter((c) => c.method !== 'GET');
const listCalls = () => calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/saved');
const held = (method: string, id?: string) =>
  calls.filter(
    (c) => !c.answered && c.method === method && (id ? c.path === `/api/v1/saved/${id}` : true),
  );
async function release(call: Call | undefined, response: Response) {
  if (!call) throw new Error('No such pending request');
  await act(async () => {
    call.respond(response);
    await Promise.resolve();
  });
}

// ---------------------------------------------------------------------------------------------
function user(id: string, role: UserResponse['role'], emailVerified = true): UserResponse {
  return {
    id,
    email: `${id}@example.test`,
    role,
    status: 'active',
    email_verified: emailVerified,
    created_at: '2026-12-01T00:00:00Z',
  };
}
const refreshSession = vi.fn(async () => {});
function authValue(
  status: AuthContextValue['status'],
  u: UserResponse | null = null,
  extra: Partial<AuthContextValue> = {},
): AuthContextValue {
  return {
    status,
    user: u,
    profile: null,
    adminMfaVerified: false,
    sessionExpired: false,
    authDisabled: false,
    errorMessage: null,
    refreshSession,
    logout: async () => {},
    clearExpiredNotice: () => {},
    ...extra,
  };
}
const TENANT_1 = authValue('authenticated', user('11111111-1111-4111-8111-111111111111', 'tenant'));
const TENANT_2 = authValue('authenticated', user('22222222-2222-4222-8222-222222222222', 'tenant'));
const GUEST = authValue('guest');

const authControl: { set: (value: AuthContextValue) => void } = { set: () => {} };
const setAuth = (value: AuthContextValue) => authControl.set(value);
function AuthHarness({ initial, children }: { initial: AuthContextValue; children: ReactNode }) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    authControl.set = setValue;
  }, []);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function LoginEcho() {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '';
  return <p>Login page from {from}</p>;
}

/** Home cards, a similar-listings card and the details-page control for the same properties. */
function Board() {
  return (
    <>
      <section aria-label="Home">
        <PublicPropertyCard item={ITEM_A} />
        <PublicPropertyCard item={ITEM_B} />
      </section>
      <section aria-label="Similar">
        <PublicPropertyCard item={ITEM_A} />
      </section>
      <section aria-label="Detail">
        <SaveHeartButton variant="full" propertyId={A} propertyName={ITEM_A.name} />
      </section>
    </>
  );
}

const toasts: ToastMessage[] = [];
function renderSaved(initial: AuthContextValue, path = '/') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ToastContext.Provider value={(toast) => toasts.push(toast)}>
        <AuthHarness initial={initial}>
          <MemoryRouter initialEntries={[path]}>
            <SavedPropertiesProvider>
              <Routes>
                <Route path="/" element={<Board />} />
                <Route path="/tenant/saved" element={<SavedPropertiesPage />} />
                <Route path="/login" element={<LoginEcho />} />
              </Routes>
            </SavedPropertiesProvider>
          </MemoryRouter>
        </AuthHarness>
      </ToastContext.Provider>
    </QueryClientProvider>,
  );
  return client;
}

const hearts = (name: string) => screen.queryAllByRole('button', { name: `Save ${name}` });
async function expectSaved(name: string, saved: boolean, count = name === ITEM_A.name ? 3 : 1) {
  await waitFor(() => {
    const controls = hearts(name);
    expect(controls).toHaveLength(count);
    for (const control of controls) expect(control).toHaveAttribute('aria-pressed', String(saved));
  });
}
async function readyBoard() {
  await waitFor(() => expect(hearts(ITEM_B.name)[0]).toBeEnabled());
}

beforeEach(() => {
  clearCsrfToken();
  toasts.length = 0;
  refreshSession.mockClear();
  answer = () => null;
  serverState.clear();
  mockServer();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('T-28 shared saved state and optimistic updates', () => {
  it('shows one consistent state on cards, similar listings and the details control', async () => {
    answer = (c) => (c.method === 'GET' ? json(list([A])) : noContent());
    const u = userEvent.setup();
    renderSaved(TENANT_1);
    await readyBoard();
    await expectSaved(ITEM_A.name, true);
    await expectSaved(ITEM_B.name, false);
    const detail = within(screen.getByRole('region', { name: 'Detail' }));
    expect(detail.getByRole('button', { name: 'Save Stay Alpha' })).toHaveTextContent('Saved');

    // Un-saving from "Similar" updates Home and Detail immediately, then the server confirms.
    answer = (c) => (c.method === 'GET' ? json(list([])) : null);
    const similar = within(screen.getByRole('region', { name: 'Similar' }));
    await u.click(similar.getByRole('button', { name: 'Save Stay Alpha' }));
    await expectSaved(ITEM_A.name, false);
    expect(hearts(ITEM_A.name)[0]).toHaveAttribute('aria-busy', 'true');
    const del = held('DELETE', A)[0];
    expect(del?.headers.get('X-CSRF-Token')).toBe('sess.t28');
    const before = listCalls().length;
    await release(del, noContent());
    await waitFor(() => expect(hearts(ITEM_A.name)[0]).not.toHaveAttribute('aria-busy'));
    await waitFor(() => expect(listCalls().length).toBe(before + 1));
    await expectSaved(ITEM_A.name, false);
    expect(toasts).toEqual([]);
  });

  it('keeps controls disabled until the saved list is known and sends nothing early', async () => {
    renderSaved(TENANT_1);
    await waitFor(() => expect(listCalls()).toHaveLength(1));
    for (const control of [...hearts(ITEM_A.name), ...hearts(ITEM_B.name)])
      expect(control).toBeDisabled();
    await release(listCalls()[0], json(list([])));
    await readyBoard();
    expect(writes()).toEqual([]);
  });

  it('rolls back only the failed property while another property is still changing', async () => {
    serverState.add(A);
    answer = (c) => (c.method === 'GET' ? stateful() : null);
    const u = userEvent.setup();
    renderSaved(TENANT_1);
    await readyBoard();

    await u.click(hearts(ITEM_A.name)[0]!); // un-save A (held)
    await u.click(hearts(ITEM_B.name)[0]!); // save B (held)
    await expectSaved(ITEM_A.name, false);
    await expectSaved(ITEM_B.name, true);
    expect(held('DELETE', A)).toHaveLength(1);
    expect(held('POST', B)).toHaveLength(1);

    await release(held('POST', B)[0], apiError(500, 'INTERNAL_ERROR'));
    await expectSaved(ITEM_B.name, false);
    await expectSaved(ITEM_A.name, false); // A keeps its own pending change
    expect(hearts(ITEM_A.name)[0]).toHaveAttribute('aria-busy', 'true');
    expect(toasts).toEqual([
      {
        message: 'We couldn’t save Stay Bravo. Nothing changed — please try again.',
        tone: 'error',
      },
    ]);

    await release(held('DELETE', A)[0], noContent());
    await expectSaved(ITEM_A.name, false);
    expect(writes().filter((c) => c.path.endsWith(B))).toHaveLength(1); // never retried
  });

  it('serializes rapid taps: one request at a time, ending in the last requested state', async () => {
    answer = (c) => (c.method === 'GET' ? stateful() : null);
    const u = userEvent.setup();
    renderSaved(TENANT_1);
    await readyBoard();
    const heart = () => hearts(ITEM_B.name)[0]!;

    // Three taps while the first save is in flight: save, unsave, save → only one POST.
    await u.click(heart());
    await u.click(heart());
    await u.click(heart());
    expect(heart()).toHaveAttribute('aria-pressed', 'true');
    expect(writes()).toHaveLength(1);
    await release(held('POST', B)[0], noContent());
    await waitFor(() => expect(heart()).not.toHaveAttribute('aria-busy'));
    expect(writes().map((c) => c.method)).toEqual(['POST']);

    // Two more taps (unsave, save) during a DELETE: the DELETE then exactly one follow-up POST.
    await u.click(heart());
    await u.click(heart());
    await u.click(heart());
    expect(heart()).toHaveAttribute('aria-pressed', 'false');
    expect(held('DELETE', B)).toHaveLength(1);
    expect(held('POST', B)).toHaveLength(0);
    await release(held('DELETE', B)[0], noContent());
    await waitFor(() => expect(writes().map((c) => c.method)).toEqual(['POST', 'DELETE']));
    await expectSaved(ITEM_B.name, false);

    // Save, then unsave while that POST runs, then save again while the DELETE runs:
    // POST → DELETE → POST, strictly one after another.
    const pendingWrites = () => calls.filter((c) => !c.answered && c.method !== 'GET');
    await u.click(heart());
    await waitFor(() => expect(held('POST', B)).toHaveLength(1));
    await u.click(heart());
    expect(heart()).toHaveAttribute('aria-pressed', 'false');
    expect(pendingWrites()).toHaveLength(1);
    await release(held('POST', B)[0], noContent());
    await waitFor(() => expect(held('DELETE', B)).toHaveLength(1));
    expect(pendingWrites()).toHaveLength(1);
    await u.click(heart());
    expect(heart()).toHaveAttribute('aria-pressed', 'true');
    await release(held('DELETE', B)[0], noContent());
    await waitFor(() => expect(held('POST', B)).toHaveLength(1));
    expect(pendingWrites()).toHaveLength(1);
    await release(held('POST', B)[0], noContent());
    await waitFor(() => expect(heart()).not.toHaveAttribute('aria-busy'));
    expect(writes().map((c) => c.method)).toEqual(['POST', 'DELETE', 'POST', 'DELETE', 'POST']);
    await expectSaved(ITEM_B.name, true);
  });

  it('never lets a list fetched before a change settled override it', async () => {
    let listReply: Response | null = json(list([]));
    answer = (c) => (c.method === 'GET' ? listReply : null);
    const u = userEvent.setup();
    const client = renderSaved(TENANT_1);
    await readyBoard();

    // A refetch starts (e.g. another component), then the user saves B; the old list is late.
    listReply = null;
    await act(async () => {
      void client.refetchQueries({ queryKey: ['saved'] });
    });
    const staleGet = held('GET').at(-1);
    await u.click(hearts(ITEM_B.name)[0]!);
    await release(staleGet, json(list([]))); // arrives while the POST is in flight
    await expectSaved(ITEM_B.name, true);

    listReply = null;
    await release(held('POST', B)[0], noContent());
    await waitFor(() => expect(held('GET').length).toBeGreaterThan(0));
    // Out of order: an older snapshot without B resolves after the change settled.
    const afterSettle = held('GET').at(-1);
    await expectSaved(ITEM_B.name, true);
    await release(afterSettle, json(list([B])));
    await expectSaved(ITEM_B.name, true);

    // A list fetched after the change is authoritative again (e.g. removed in another tab).
    listReply = json(list([]));
    await act(async () => {
      await client.refetchQueries({ queryKey: ['saved'] });
    });
    await expectSaved(ITEM_B.name, false);
  });

  it('ignores late responses and rollbacks after logout or an account switch', async () => {
    let listFor: string[] = [A];
    answer = (c) => (c.method === 'GET' ? json(list(listFor)) : null);
    const u = userEvent.setup();
    renderSaved(TENANT_1);
    await readyBoard();
    await expectSaved(ITEM_A.name, true);

    await u.click(hearts(ITEM_B.name)[0]!); // save B (held)
    await u.click(hearts(ITEM_A.name)[0]!); // un-save A (held)
    act(() => setAuth(GUEST));
    await expectSaved(ITEM_A.name, false);
    await expectSaved(ITEM_B.name, false);
    for (const control of hearts(ITEM_B.name)) expect(control).not.toHaveAttribute('aria-busy');

    // Late success and a late failure from the signed-out account change nothing.
    await release(held('POST', B)[0], noContent());
    await release(held('DELETE', A)[0], apiError(500, 'INTERNAL_ERROR'));
    await expectSaved(ITEM_A.name, false);
    await expectSaved(ITEM_B.name, false);
    expect(toasts).toEqual([]);
    expect(refreshSession).not.toHaveBeenCalled();

    // Another tenant signs in: only their list is shown; tenant 1's late list never appears.
    listFor = [];
    answer = (c) => (c.method === 'GET' ? null : null);
    act(() => setAuth(TENANT_1));
    await waitFor(() => expect(held('GET')).toHaveLength(1));
    const lateTenant1 = held('GET')[0];
    act(() => setAuth(TENANT_2));
    await waitFor(() => expect(held('GET')).toHaveLength(2));
    await release(lateTenant1, json(list([A, B])));
    await release(held('GET')[0], json(list([])));
    await readyBoard();
    await expectSaved(ITEM_A.name, false);
    await expectSaved(ITEM_B.name, false);
  });

  it.each([
    [
      apiError(401, 'SESSION_EXPIRED'),
      'Your session has ended. Sign in again to manage saved properties.',
      true,
    ],
    [
      apiError(403, 'ACCOUNT_DISABLED', 'This account is not active.'),
      'This account is not active.',
      true,
    ],
    [
      apiError(403, 'FORBIDDEN_ROLE', 'Forbidden.'),
      'Only student accounts can save properties.',
      false,
    ],
    [
      apiError(403, 'CSRF_TOKEN_INVALID'),
      'Your security check expired. Nothing changed — please try again.',
      false,
    ],
    [
      apiError(404, 'PROPERTY_NOT_FOUND', 'Property not found.'),
      'Stay Bravo is no longer available to save.',
      false,
    ],
    [
      apiError(
        409,
        'SAVED_LIMIT_REACHED',
        'You can save up to 200 properties. Remove a saved property to save another.',
      ),
      'You can save up to 200 properties. Remove a saved property to save another.',
      false,
    ],
    [
      apiError(429, 'RATE_LIMITED'),
      'Too many requests. Please wait a moment and try again.',
      false,
    ],
    [
      apiError(503, 'SERVICE_UNAVAILABLE'),
      'We couldn’t save Stay Bravo. Nothing changed — please try again.',
      false,
    ],
  ])('rolls back and explains a %#th failure honestly', async (response, message, refresh) => {
    answer = (c) => (c.method === 'GET' ? json(list([])) : response.clone());
    const u = userEvent.setup();
    renderSaved(TENANT_1);
    await readyBoard();
    const before = listCalls().length;
    await u.click(hearts(ITEM_B.name)[0]!);
    await waitFor(() => expect(toasts).toEqual([{ message, tone: 'error' }]));
    await expectSaved(ITEM_B.name, false);
    expect(writes()).toHaveLength(1); // no automatic retry
    expect(refreshSession).toHaveBeenCalledTimes(refresh ? 1 : 0);
    if (message.includes('no longer available')) {
      await waitFor(() => expect(listCalls().length).toBe(before + 1));
    }
  });
});

describe('T-28 guests, other roles and disabled sign-in', () => {
  it('asks a guest to sign in, returns them to the same page and replays nothing', async () => {
    answer = (c) => (c.method === 'GET' ? json(list([])) : noContent());
    const u = userEvent.setup();
    renderSaved(GUEST, '/?location=tadong');
    await waitFor(() => expect(hearts(ITEM_B.name)[0]).toBeEnabled());
    await expectSaved(ITEM_B.name, false);
    await u.click(hearts(ITEM_B.name)[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to continue' });
    expect(dialog).toHaveTextContent('Stay Bravo');
    expect(writes()).toEqual([]);
    expect(listCalls()).toEqual([]);

    await u.click(within(dialog).getByRole('link', { name: /sign in/i }));
    expect(await screen.findByText('Login page from /?location=tadong')).toBeInTheDocument();

    // Signing in afterwards never replays the earlier tap.
    act(() => setAuth(TENANT_1));
    await waitFor(() => expect(listCalls()).toHaveLength(1));
    expect(writes()).toEqual([]);
  });

  it.each([
    ['an owner', authValue('authenticated', user('o', 'owner'))],
    ['an admin', authValue('authenticated', user('m', 'admin'), { adminMfaVerified: true })],
    ['disabled sign-in', authValue('guest', null, { authDisabled: true })],
    ['an auth error', authValue('error')],
  ])('offers no Save control to %s and reads no saved list', async (_label, value) => {
    renderSaved(value);
    expect(await screen.findAllByText('Stay Alpha')).not.toHaveLength(0);
    expect(hearts(ITEM_A.name)).toHaveLength(0);
    expect(hearts(ITEM_B.name)).toHaveLength(0);
    expect(calls).toEqual([]);
  });
});

describe('T-28 Saved page', () => {
  it('shows loading, then an error with Retry, then the saved list newest first', async () => {
    renderSaved(TENANT_1, '/tenant/saved');
    expect(screen.getByRole('heading', { level: 1, name: 'Saved Stays' })).toBeVisible();
    expect(screen.getByText('Loading your saved properties…')).toBeInTheDocument();
    await waitFor(() => expect(listCalls()).toHaveLength(1));
    await release(listCalls()[0], apiError(500, 'INTERNAL_ERROR'));
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: /retry/i }));
    await waitFor(() => expect(listCalls()).toHaveLength(2));
    await release(listCalls()[1], json(list([B, A])));
    const items = await screen.findAllByRole('listitem');
    expect(items.map((li) => within(li).getByRole('heading').textContent)).toEqual([
      'Stay Bravo',
      'Stay Alpha',
    ]);
    expect(screen.getByText('2 / 200 saved')).toBeInTheDocument();
    expect(screen.getByText('2 Verified')).toBeInTheDocument();
    await expectSaved(ITEM_A.name, true, 1);
  });

  it('shows the empty state with a way to browse', async () => {
    answer = (c) => (c.method === 'GET' ? json(list([])) : null);
    renderSaved(TENANT_1, '/tenant/saved');
    expect(await screen.findByText('No saved properties yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse stays' })).toHaveAttribute('href', '/search');
  });

  it('marks unavailable entries without details or ids and lets the tenant remove them', async () => {
    let current = [GONE, A];
    answer = (c) =>
      c.method === 'GET' ? json(list(current)) : c.method === 'DELETE' ? null : noContent();
    const u = userEvent.setup();
    renderSaved(TENANT_1, '/tenant/saved');
    const gone = await screen.findByRole('article', {
      name: 'Saved property no longer available',
    });
    expect(gone).toHaveTextContent('No longer available');
    expect(gone).toHaveTextContent('You saved it on 15 Dec 2026');
    expect(document.body.textContent).not.toContain(GONE);
    expect(document.body.innerHTML).not.toContain(GONE);

    const remove = within(gone).getByRole('button', {
      name: 'Remove the unavailable property you saved on 15 Dec 2026',
    });
    await u.click(remove);
    const del = held('DELETE', GONE)[0];
    expect(del).toBeDefined();
    current = [A];
    await waitFor(() =>
      expect(screen.queryByRole('article', { name: /no longer available/ })).toBeNull(),
    );
    await release(del, noContent());
    expect(await screen.findByText('1 / 200 saved')).toBeVisible();
    expect(screen.getByText('Removed from your saved properties.')).toBeInTheDocument();
    expect(toasts).toEqual([]);
  });

  it('restores an unavailable entry if its removal fails', async () => {
    answer = (c) =>
      c.method === 'GET' ? json(list([GONE])) : apiError(503, 'SERVICE_UNAVAILABLE');
    const u = userEvent.setup();
    renderSaved(TENANT_1, '/tenant/saved');
    const gone = await screen.findByRole('article', { name: /no longer available/ });
    await u.click(within(gone).getByRole('button', { name: /Remove the unavailable property/ }));
    await waitFor(() => expect(toasts).toHaveLength(1));
    expect(toasts[0]?.message).toBe(
      'We couldn’t remove this property from your saved list. Please try again.',
    );
    expect(await screen.findByRole('article', { name: /no longer available/ })).toBeVisible();
  });

  it('filters by verification/gender, sorts by rent, handles filtered-empty state, and updates counts on unsave', async () => {
    const idC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const richItems = [
      {
        property_id: A,
        saved_at: '2026-12-16T10:00:00Z',
        available: true,
        property: {
          ...card(A, 'Sichey Co-ed Stay'),
          gender_policy: 'coed' as const,
          verification_status: 'unverified' as const,
          starting_monthly_rent: 4800,
          amenities: [
            { id: 'am-1', name: 'Geyser', icon: 'flame' },
            { id: 'am-2', name: 'Laundry', icon: 'shirt' },
            { id: 'am-3', name: 'Parking', icon: 'car' },
            { id: 'am-4', name: 'Wi-Fi', icon: 'wifi' },
          ],
        },
      },
      {
        property_id: B,
        saved_at: '2026-12-15T10:00:00Z',
        available: true,
        property: {
          ...card(B, 'Majitar Boys PG'),
          gender_policy: 'boys' as const,
          verification_status: 'verified' as const,
          starting_monthly_rent: 6500,
          amenities: [{ id: 'am-5', name: 'Meals', icon: 'utensils' }],
        },
      },
      {
        property_id: idC,
        saved_at: '2026-12-14T10:00:00Z',
        available: true,
        property: {
          ...card(idC, 'Tadong Verified Co-ed'),
          gender_policy: 'coed' as const,
          verification_status: 'verified' as const,
          starting_monthly_rent: 5800,
          amenities: [],
        },
      },
    ];
    let serverItems = [...richItems];
    answer = (c) => {
      if (c.method === 'GET') {
        return json({ items: serverItems, total: serverItems.length, limit: 200 });
      }
      if (c.method === 'DELETE') {
        const deletedId = c.path.split('/').pop();
        serverItems = serverItems.filter((item) => item.property_id !== deletedId);
        return noContent();
      }
      return noContent();
    };

    const u = userEvent.setup();
    renderSaved(TENANT_1, '/tenant/saved');

    expect(await screen.findByText('3 / 200 saved')).toBeVisible();
    expect(screen.getByText('2 Verified')).toBeVisible();
    expect(screen.getByText('₹4,800 – ₹6,500 /mo')).toBeVisible();
    expect(screen.getByText('+1')).toBeVisible();

    const headings = () =>
      within(screen.getByRole('list', { name: 'Saved properties' }))
        .getAllByRole('listitem')
        .filter((li) => within(li).queryByRole('heading'))
        .map((li) => within(li).getByRole('heading').textContent);

    // Default preserves API order.
    expect(headings()).toEqual(['Sichey Co-ed Stay', 'Majitar Boys PG', 'Tadong Verified Co-ed']);

    // Sort low to high and high to low.
    const sortSelect = screen.getByLabelText('Sort saved stays');
    await u.selectOptions(sortSelect, 'price_asc');
    expect(headings()).toEqual(['Sichey Co-ed Stay', 'Tadong Verified Co-ed', 'Majitar Boys PG']);
    await u.selectOptions(sortSelect, 'price_desc');
    expect(headings()).toEqual(['Majitar Boys PG', 'Tadong Verified Co-ed', 'Sichey Co-ed Stay']);

    // Filter Verified.
    await u.click(screen.getByRole('button', { name: 'Verified' }));
    expect(headings()).toEqual(['Majitar Boys PG', 'Tadong Verified Co-ed']);

    // Filter Boys.
    await u.click(screen.getByRole('button', { name: 'Boys' }));
    expect(headings()).toEqual(['Majitar Boys PG']);

    // Filtered-empty state on Girls with Reset filter button.
    await u.click(screen.getByRole('button', { name: 'Girls' }));
    expect(screen.getByText('No saved stays match this filter')).toBeVisible();
    await u.click(screen.getByRole('button', { name: 'Reset filter' }));
    expect(headings()).toHaveLength(3);

    // Unsave updates live counts.
    await u.click(screen.getByRole('button', { name: 'Save Majitar Boys PG' }));
    await waitFor(() => expect(screen.getByText('2 / 200 saved')).toBeVisible());
    expect(screen.getByText('1 Verified')).toBeVisible();
  });

  it('explains the limit when 200 properties are saved', async () => {
    const ids = Array.from(
      { length: 200 },
      (_, i) => `eeeeeeee-eeee-4eee-8eee-${String(i).padStart(12, '0')}`,
    );
    answer = (c) => (c.method === 'GET' ? json(list(ids)) : null);
    renderSaved(TENANT_1, '/tenant/saved');
    expect(
      await screen.findByText(
        'You’ve reached the limit of 200 saved properties. Remove one to save another.',
      ),
    ).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(200); // never truncated
  });
});

describe('T-28 Saved route protection (D1)', () => {
  function renderApp(value: AuthContextValue) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const raw =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const url = new URL(raw, 'http://localhost');
      if (url.pathname === '/api/v1/saved') return json(list([]));
      if (url.pathname === '/api/v1/users/me/profile')
        return json({ account: { owner_application_status: 'approved' } });
      return json({ error: { code: 'NOT_FOUND', message: 'nf' } }, 404);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ToastContext.Provider value={() => {}}>
          <AuthContext.Provider value={value}>
            <MemoryRouter initialEntries={['/tenant/saved']}>
              <AppRoutes />
              <PathProbe />
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastContext.Provider>
      </QueryClientProvider>,
    );
  }
  function PathProbe() {
    const location = useLocation();
    const from = (location.state as { from?: string } | null)?.from;
    return <output aria-label="path">{`${location.pathname}|${from ?? ''}`}</output>;
  }

  it('accepts only the Saved page and search results as new return destinations', () => {
    expect(getSafeReturnTo('/tenant/saved')).toBe('/tenant/saved');
    expect(getSafeReturnTo('/search?location_id=x&page=2')).toBe('/search?location_id=x&page=2');
    for (const unsafe of [
      '/tenant/saved/extra',
      '/tenant/saved?next=//evil.example',
      '/search#x',
      '/search?q=a b',
      '/search\\evil',
      '/searchx',
      '//search',
    ])
      expect(getSafeReturnTo(unsafe)).toBe('/');
  });

  it('sends a guest to sign in and back to Saved', async () => {
    renderApp(GUEST);
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(
        '/login|/tenant/saved',
      ),
    );
  });

  it('lets an active tenant without a verified email open Saved', async () => {
    renderApp(authValue('authenticated', user('u', 'tenant', false)));
    expect(await screen.findByRole('heading', { level: 1, name: 'Saved Stays' })).toBeVisible();
    expect(await screen.findByText('No saved properties yet')).toBeVisible();
    expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent('/tenant/saved|');
  });

  it('redirects an owner to their own home', async () => {
    renderApp(authValue('authenticated', user('o', 'owner')));
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'path' })).toHaveTextContent(/^\/owner/),
    );
  });
});

// ---------------------------------------------------------------------------------------------
// The real AuthProvider lifecycle: in-tab sign-out and sign-in, another tab's sign-out and
// sign-in, and a same-session focus check, with Save requests answered late.
describe('T-28 authorization transitions with the real auth provider', () => {
  const TENANT_1_USER = TENANT_1.user!;
  let sessionUser: UserResponse | null = null;
  const savedWrites = () => writes().filter((c) => c.path.startsWith('/api/v1/saved/'));
  const sessionCall = (path: string) => calls.find((c) => !c.answered && c.path === path);
  afterEach(async () => {
    // Never leave the module-level auth write lock held for the next test.
    for (const c of calls)
      if (!c.answered && c.path.startsWith('/api/v1/auth/')) c.respond(json({ status: 'ok' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    sessionUser = null;
  });

  function SessionControls() {
    const auth = useAuth();
    return (
      <>
        <p data-testid="auth-status">{auth.status}</p>
        <button type="button" onClick={() => void auth.logout()}>
          Sign out now
        </button>
        <button
          type="button"
          onClick={() =>
            void loginApi({ email: TENANT_1_USER.email, password: 'synthetic-only' }).catch(
              () => {},
            )
          }
        >
          Sign in now
        </button>
      </>
    );
  }

  function renderWithAuth(holdLogout: boolean) {
    answer = (c) => {
      if (c.path === '/api/v1/auth/me')
        return sessionUser
          ? json({ user: sessionUser, profile: null })
          : apiError(401, 'UNAUTHORIZED');
      if (c.path === '/api/v1/auth/logout') return holdLogout ? null : json({ status: 'ok' });
      if (c.path === '/api/v1/auth/login') return json({ user: sessionUser });
      if (c.method === 'GET' && c.path === '/api/v1/saved') return stateful();
      return null; // Save and removal responses are held until a test releases them.
    };
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <ToastContext.Provider value={(toast) => toasts.push(toast)}>
          <AuthProvider>
            <MemoryRouter initialEntries={['/']}>
              <SavedPropertiesProvider>
                <SessionControls />
                <Board />
              </SavedPropertiesProvider>
            </MemoryRouter>
          </AuthProvider>
        </ToastContext.Provider>
      </QueryClientProvider>,
    );
  }
  const expectStatus = (status: string) =>
    waitFor(() => expect(screen.getByTestId('auth-status')).toHaveTextContent(status));
  const settle = () =>
    act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

  /** Tenant 1 has A saved; B is saved then un-saved (second step queued); A un-save held. */
  async function startPendingChanges(u: ReturnType<typeof userEvent.setup>) {
    sessionUser = TENANT_1_USER;
    serverState.add(A);
    await expectStatus('authenticated');
    await readyBoard();
    await expectSaved(ITEM_A.name, true);
    await u.click(hearts(ITEM_B.name)[0]!); // POST B (held)
    await u.click(hearts(ITEM_B.name)[0]!); // un-save B, queued behind the POST
    await u.click(hearts(ITEM_A.name)[0]!); // DELETE A (held)
    await waitFor(() => expect(savedWrites()).toHaveLength(2));
  }

  async function signBackIn(u: ReturnType<typeof userEvent.setup>) {
    sessionUser = TENANT_1_USER;
    const before = listCalls().length;
    await u.click(screen.getByRole('button', { name: 'Sign in now' }));
    await expectStatus('authenticated');
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    await readyBoard();
  }

  it('drops delayed success and failure callbacks that arrive while signing out', async () => {
    const u = userEvent.setup();
    renderWithAuth(true);
    await startPendingChanges(u);

    await u.click(screen.getByRole('button', { name: 'Sign out now' }));
    await expectStatus('loading');
    await release(held('POST', B)[0], noContent());
    await release(held('DELETE', A)[0], apiError(401, 'SESSION_REVOKED'));
    await settle();
    // The queued un-save of B is never sent once sign-out has begun, and nothing is reported.
    expect(savedWrites()).toHaveLength(2);
    expect(toasts).toEqual([]);

    sessionUser = null;
    await release(sessionCall('/api/v1/auth/logout'), json({ status: 'ok' }));
    await expectStatus('guest');

    // Signing back in to the same account shows only what the server holds.
    await signBackIn(u);
    await expectSaved(ITEM_A.name, true);
    await expectSaved(ITEM_B.name, true);
    await settle();
    expect(savedWrites()).toHaveLength(2);
    expect(toasts).toEqual([]);
  });

  it('drops delayed callbacks that arrive after signing back in to the same account', async () => {
    const u = userEvent.setup();
    renderWithAuth(false);
    await startPendingChanges(u);

    sessionUser = null;
    await u.click(screen.getByRole('button', { name: 'Sign out now' }));
    await expectStatus('guest');
    await signBackIn(u);
    await expectSaved(ITEM_A.name, true);
    await expectSaved(ITEM_B.name, false);

    await release(held('POST', B)[0], noContent());
    await release(held('DELETE', A)[0], apiError(500, 'INTERNAL_ERROR'));
    await settle();
    expect(savedWrites()).toHaveLength(2);
    expect(toasts).toEqual([]);
    await expectSaved(ITEM_A.name, true);
    await expectSaved(ITEM_B.name, false);
    for (const control of hearts(ITEM_B.name)) expect(control).not.toHaveAttribute('aria-busy');
  });

  it('drops delayed callbacks when another tab signs out and back in to the same account', async () => {
    const u = userEvent.setup();
    renderWithAuth(false);
    await startPendingChanges(u);
    const before = listCalls().length;

    const otherTab = new BroadcastChannel('dormiostay-session');
    otherTab.postMessage('/auth/login');
    otherTab.close();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    await expectStatus('authenticated');
    await readyBoard();

    await release(held('POST', B)[0], noContent());
    await release(held('DELETE', A)[0], apiError(401, 'SESSION_REVOKED'));
    await settle();
    expect(savedWrites()).toHaveLength(2);
    expect(toasts).toEqual([]);
    for (const control of hearts(ITEM_B.name)) expect(control).not.toHaveAttribute('aria-busy');
  });

  it('keeps an in-flight change when a focus check confirms the same session', async () => {
    sessionUser = TENANT_1_USER;
    const u = userEvent.setup();
    renderWithAuth(false);
    await expectStatus('authenticated');
    await readyBoard();
    await u.click(hearts(ITEM_B.name)[0]!);
    await waitFor(() => expect(savedWrites()).toHaveLength(1));

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await expectStatus('authenticated');
    await release(held('POST', B)[0], noContent());
    await expectSaved(ITEM_B.name, true);
    await settle();
    expect(savedWrites()).toHaveLength(1);
    expect(toasts).toEqual([]);
  });
});
