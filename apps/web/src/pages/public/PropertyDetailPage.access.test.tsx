// T-27 C4: a definitive denial overrides cached details, and a preview is never reused across
// authorization contexts. AuthContext is driven directly so only the query scoping is under test
// (the real AuthProvider additionally clears the whole cache on identity changes).
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import type { UserResponse } from '../../lib/auth-api';
import { PropertyDetailPage } from './PropertyDetailPage';

const SLUG = 'fixture-hill-view-pg';
const NAME = 'Fixture Hill View PG';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const notFound = () =>
  json({ error: { code: 'PROPERTY_NOT_FOUND', message: 'Property not found.' } }, 404);

function detail(extra: Record<string, unknown> = {}) {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: NAME,
    slug: SLUG,
    category_id: '66666666-6666-4666-8666-666666666666',
    category_name: 'PG',
    description: 'Synthetic fixture listing for tests.',
    gender_policy: 'girls',
    food_policy: null,
    visitor_policy: null,
    curfew_time: null,
    smoking_policy: null,
    verification_status: 'verified',
    published_at: '2026-12-01T00:00:00Z',
    last_availability_update_at: null,
    updated_at: '2026-12-10T00:00:00Z',
    location: null,
    rooms: [],
    images: [],
    amenity_ids: [],
    amenities: [],
    is_preview: false,
    ...extra,
  };
}

type DetailHandler = (url: URL) => Response | Promise<Response>;

function mockApi(handler: { current: DetailHandler }) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, 'http://localhost');
    if (url.pathname === '/api/v1/institutions') return json({ items: [] });
    if (url.pathname.endsWith('/views')) return new Response(null, { status: 204 });
    if (/^\/api\/v1\/properties\/[^/]+$/.test(url.pathname)) return handler.current(url);
    return json({ items: [], total: 0, page: 1, page_size: 12 });
  });
}

function user(id: string, role: UserResponse['role']): UserResponse {
  return {
    id,
    email: `${id}@example.test`,
    role,
    status: 'active',
    email_verified: true,
    created_at: '2026-12-01T00:00:00Z',
  };
}

function authValue(
  status: AuthContextValue['status'],
  u: UserResponse | null = null,
  adminMfaVerified = false,
): AuthContextValue {
  return {
    status,
    user: u,
    profile: null,
    adminMfaVerified,
    sessionExpired: false,
    authDisabled: false,
    errorMessage: null,
    refreshSession: async () => {},
    logout: async () => {},
    clearExpiredNotice: () => {},
  };
}

function setup(path: string, initialAuth: AuthContextValue | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (auth: AuthContextValue | null) => (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="property/:slug" element={<PropertyDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
  const view = render(ui(initialAuth));
  return { client, rerenderWith: (auth: AuthContextValue | null) => view.rerender(ui(auth)) };
}

function deferred() {
  let resolve!: (res: Response) => void;
  const promise = new Promise<Response>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const listingName = () => screen.queryByRole('heading', { level: 1, name: NAME });
const previewBanner = () => screen.queryByText(/Preview — not public/);
const notFoundState = () => screen.findByText('We couldn’t find this stay');
const jsonLd = () => document.head.querySelector('script[type="application/ld+json"]');
const canonical = () => document.head.querySelector('link[rel="canonical"]');

beforeEach(() => {
  document.head
    .querySelectorAll('link[rel="canonical"], script[type="application/ld+json"]')
    .forEach((n) => n.remove());
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('PropertyDetailPage definitive denial (C4)', () => {
  it('removes a listing withdrawn after it loaded, with its share, canonical and JSON-LD', async () => {
    const handler = { current: (() => json(detail())) as DetailHandler };
    mockApi(handler);
    const { client } = setup(`/property/${SLUG}`, authValue('guest'));
    expect(await screen.findByRole('heading', { level: 1, name: NAME })).toBeInTheDocument();
    expect(jsonLd()).not.toBeNull();
    expect(canonical()).not.toBeNull();
    expect(screen.getAllByRole('button', { name: /share/i }).length).toBeGreaterThan(0);

    handler.current = notFound;
    await act(() => client.refetchQueries({ queryKey: ['public', 'property-detail', SLUG] }));
    expect(await notFoundState()).toBeInTheDocument();
    expect(listingName()).toBeNull();
    expect(screen.queryByRole('button', { name: /share/i })).toBeNull();
    expect(jsonLd()).toBeNull();
    expect(canonical()).toBeNull();
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex, nofollow',
    );
    // No other cached copy of the withdrawn listing survives to be reused as a placeholder.
    const cached = client
      .getQueryCache()
      .findAll({ queryKey: ['public', 'property-detail', SLUG] })
      .filter((q) => q.state.data !== undefined && q.state.status === 'success');
    expect(cached).toHaveLength(0);
  });

  it('keeps loaded details through an ordinary transient failure', async () => {
    const handler = { current: (() => json(detail())) as DetailHandler };
    mockApi(handler);
    const { client } = setup(`/property/${SLUG}`, authValue('guest'));
    expect(await screen.findByRole('heading', { level: 1, name: NAME })).toBeInTheDocument();
    for (const failure of [
      () => json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 503),
      () => Promise.reject(new TypeError('Failed to fetch')),
    ]) {
      handler.current = failure as DetailHandler;
      await act(() => client.refetchQueries({ queryKey: ['public', 'property-detail', SLUG] }));
      expect(listingName()).toBeInTheDocument();
      expect(screen.queryByText('We couldn’t find this stay')).toBeNull();
    }
  });

  it('removes a preview whose authorization is revoked server-side', async () => {
    const handler = { current: (() => json(detail({ is_preview: true }))) as DetailHandler };
    mockApi(handler);
    const owner = authValue('authenticated', user('owner-1', 'owner'));
    const { client } = setup(`/property/${SLUG}?preview=true`, owner);
    expect(await screen.findByText(/Preview — not public/)).toBeInTheDocument();
    handler.current = notFound;
    await act(() => client.refetchQueries({ queryKey: ['public', 'property-detail', SLUG] }));
    expect(await notFoundState()).toBeInTheDocument();
    expect(previewBanner()).toBeNull();
    expect(listingName()).toBeNull();
  });

  const contextChanges: [string, AuthContextValue, AuthContextValue][] = [
    ['logout', authValue('authenticated', user('owner-1', 'owner')), authValue('guest')],
    [
      'account switching',
      authValue('authenticated', user('owner-1', 'owner')),
      authValue('authenticated', user('owner-2', 'owner')),
    ],
    [
      'the same user ID with a changed role',
      authValue('authenticated', user('user-1', 'owner')),
      authValue('authenticated', user('user-1', 'tenant')),
    ],
    [
      'the same Admin with a lost MFA verification',
      authValue('authenticated', user('admin-1', 'admin'), true),
      authValue('authenticated', user('admin-1', 'admin'), false),
    ],
  ];

  it.each(contextChanges)('never reuses a preview after %s', async (_label, before, after) => {
    const held = deferred();
    const handler = { current: (() => json(detail({ is_preview: true }))) as DetailHandler };
    mockApi(handler);
    const { rerenderWith } = setup(`/property/${SLUG}?preview=true`, before);
    expect(await screen.findByText(/Preview — not public/)).toBeInTheDocument();

    // The new context's answer is still pending: the old preview must already be gone.
    handler.current = () => held.promise;
    rerenderWith(after);
    await waitFor(() => expect(previewBanner()).toBeNull());
    expect(listingName()).toBeNull();

    held.resolve(notFound());
    expect(await notFoundState()).toBeInTheDocument();
    expect(previewBanner()).toBeNull();
  });

  it('ignores a delayed preview response from the previous authorization context', async () => {
    const oldContext = deferred();
    let calls = 0;
    const handler = {
      current: (() => {
        calls += 1;
        return calls === 1 ? oldContext.promise : notFound();
      }) as DetailHandler,
    };
    mockApi(handler);
    const { rerenderWith } = setup(
      `/property/${SLUG}?preview=true`,
      authValue('authenticated', user('owner-1', 'owner')),
    );
    await waitFor(() => expect(calls).toBe(1));
    // The account changes while the first preview request is still in flight.
    rerenderWith(authValue('authenticated', user('owner-2', 'owner')));
    expect(await notFoundState()).toBeInTheDocument();
    // The previous context's response now arrives late; it must not restore the preview.
    await act(async () => {
      oldContext.resolve(json(detail({ is_preview: true })));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(previewBanner()).toBeNull();
    expect(listingName()).toBeNull();
    expect(screen.getByText('We couldn’t find this stay')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------------------------
// C4 (final): a definitive denial is durable. Only a fresh, successful response fetched after the
// denial, under the current authorization context, may show the listing again. Every assertion
// checks rendered content and document metadata, not query status.
const RICH = {
  description: 'Rich fixture description that must never outlive a denial.',
  location: {
    location_id: '22222222-2222-4222-8222-222222222222',
    location_name: 'Tadong',
    public_address_text: 'NH10 Fixture Road, Tadong',
    public_latitude: 27.31,
    public_longitude: 88.6,
    landmark: 'Near the fixture landmark',
    is_exact_location: true,
  },
  rooms: [
    {
      id: 'r1',
      property_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      sharing_type: 'double',
      description: 'Fixture room description',
      monthly_rent: 7531,
      security_deposit: 15062,
      additional_charges: null,
      total_beds: 4,
      available_beds: 2,
      is_active: true,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
  ],
  images: [
    {
      id: 'i1',
      url: '/dev/c4-fixture-cover.jpg',
      alt_text: 'C4 cover',
      sort_order: 0,
      is_cover: true,
    },
  ],
  amenity_ids: ['am1'],
  amenities: [{ id: 'am1', name: 'Fixture WiFi', icon: 'wifi' }],
};

const meta = (selector: string) => document.head.querySelector(selector)?.getAttribute('content');

/** Nothing listing-specific is rendered or published in the document head. */
function expectListingHidden() {
  expect(listingName()).toBeNull();
  expect(previewBanner()).toBeNull();
  expect(screen.queryByText(RICH.description)).toBeNull();
  expect(screen.queryByText(/NH10 Fixture Road/)).toBeNull();
  expect(screen.queryByText(/Near the fixture landmark/)).toBeNull();
  expect(screen.queryAllByText(/7,531|15,062/)).toHaveLength(0);
  expect(screen.queryByText(/Fixture room description/)).toBeNull();
  expect(screen.queryByText('Fixture WiFi')).toBeNull();
  expect(screen.queryAllByText(/beds? available|available beds?/i)).toHaveLength(0);
  expect(document.querySelectorAll('img[src*="c4-fixture"]')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: /share/i })).toBeNull();
  expect(jsonLd()).toBeNull();
  expect(canonical()).toBeNull();
  expect(document.title).not.toContain(NAME);
  expect(meta('meta[property="og:title"]') ?? '').not.toContain(NAME);
  expect(meta('meta[name="description"]') ?? '').not.toMatch(/7,531|Tadong/);
  expect(document.head.querySelector('meta[property="og:url"]')).toBeNull();
  expect(document.head.querySelector('meta[property="og:image"]')).toBeNull();
  expect(meta('meta[name="robots"]')).toBe('noindex, nofollow');
  expect(screen.getByText('We couldn’t find this stay')).toBeInTheDocument();
}

type Mode = { label: string; path: string; auth: AuthContextValue; body: () => object };
const MODES: Mode[] = [
  {
    label: 'public details',
    path: `/property/${SLUG}`,
    auth: authValue('guest'),
    body: () => detail(RICH),
  },
  {
    label: 'private preview',
    path: `/property/${SLUG}?preview=true`,
    auth: authValue('authenticated', user('owner-1', 'owner')),
    body: () => detail({ ...RICH, is_preview: true }),
  },
];

const refetchAll = (client: QueryClient) =>
  act(() => client.refetchQueries({ queryKey: ['public', 'property-detail', SLUG] }));

describe.each(MODES)('PropertyDetailPage durable denial — $label (C4)', (mode) => {
  const visible = async () =>
    expect(await screen.findByRole('heading', { level: 1, name: NAME })).toBeInTheDocument();

  it('stays hidden after a denial through network failures, server errors, pending retries and placeholders', async () => {
    const handler = { current: (() => json(mode.body())) as DetailHandler };
    mockApi(handler);
    const { client } = setup(mode.path, mode.auth);
    await visible();
    expect(screen.getByText(RICH.description)).toBeInTheDocument();

    // 1. Success → definitive denial.
    handler.current = notFound;
    await refetchAll(client);
    await notFoundState();
    expectListingHidden();

    // 2. → transient network failure.
    handler.current = () => Promise.reject(new TypeError('Failed to fetch'));
    await refetchAll(client);
    expectListingHidden();

    // 3. → server error.
    handler.current = () => json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 503);
    await refetchAll(client);
    expectListingHidden();

    // 4. → retry still pending, then failing.
    const pending = deferred();
    handler.current = () => pending.promise;
    let retry!: Promise<void>;
    act(() => {
      retry = client.refetchQueries({ queryKey: ['public', 'property-detail', SLUG] });
    });
    await waitFor(() =>
      expect(client.isFetching({ queryKey: ['public', 'property-detail', SLUG] })).toBe(1),
    );
    expectListingHidden();
    await act(async () => {
      pending.resolve(json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 502));
      await retry;
    });
    expectListingHidden();
  });

  it('never reuses the denied listing as placeholder data for another campus', async () => {
    const handler = { current: (() => json(mode.body())) as DetailHandler };
    mockApi(handler);
    const institution = '33333333-3333-4333-8333-333333333333';
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const navigate: { to: ((path: string) => void) | null } = { to: null };
    function Navigator() {
      const go = useNavigate();
      navigate.to = (p) => void go(p);
      return null;
    }
    render(
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={mode.auth}>
          <MemoryRouter initialEntries={[mode.path]}>
            <Navigator />
            <Routes>
              <Route path="property/:slug" element={<PropertyDetailPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );
    await visible();
    handler.current = notFound;
    await refetchAll(client);
    handler.current = () => Promise.reject(new TypeError('Failed to fetch'));
    await refetchAll(client);
    expectListingHidden();
    // The campus changes while the new answer is pending: the old details must not be shown as
    // a placeholder.
    const held = deferred();
    handler.current = () => held.promise;
    const sep = mode.path.includes('?') ? '&' : '?';
    act(() => navigate.to?.(`${mode.path}${sep}institution_id=${institution}`));
    await waitFor(() =>
      expect(client.isFetching({ queryKey: ['public', 'property-detail', SLUG] })).toBe(1),
    );
    expect(listingName()).toBeNull();
    expect(screen.queryByText(RICH.description)).toBeNull();
    expect(jsonLd()).toBeNull();
    expect(canonical()).toBeNull();
    await act(async () => {
      held.resolve(notFound());
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expectListingHidden();
  });

  it('restores the listing only after a fresh, successful, authorized response', async () => {
    const handler = { current: (() => json(mode.body())) as DetailHandler };
    mockApi(handler);
    const { client } = setup(mode.path, mode.auth);
    await visible();
    handler.current = notFound;
    await refetchAll(client);
    handler.current = () => Promise.reject(new TypeError('Failed to fetch'));
    await refetchAll(client);
    expectListingHidden();

    // 5. A fresh success requested after the denial restores it, with its metadata.
    handler.current = () => json(mode.body());
    await refetchAll(client);
    await visible();
    expect(screen.getByText(RICH.description)).toBeInTheDocument();
    if (mode.label === 'public details') {
      expect(jsonLd()).not.toBeNull();
      expect(canonical()).not.toBeNull();
    } else {
      expect(previewBanner()).not.toBeNull();
      expect(jsonLd()).toBeNull();
    }
    // After a genuine restoration an ordinary transient failure keeps the fresh details.
    handler.current = () => Promise.reject(new TypeError('Failed to fetch'));
    await refetchAll(client);
    await visible();
  });

  it('ignores a success that was requested before the denial but arrives after it', async () => {
    // Two views of the same listing share one cache (for example two campuses): the request for
    // the second began before the first observed the withdrawal, and its answer arrives late.
    const institution = '33333333-3333-4333-8333-333333333333';
    const early = deferred();
    let requests = 0;
    const handler = {
      current: ((url: URL) => {
        requests += 1;
        if (url.searchParams.get('institution_id') && requests > 2) return early.promise;
        return json(mode.body());
      }) as DetailHandler,
    };
    mockApi(handler);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sep = mode.path.includes('?') ? '&' : '?';
    const page = (path: string) => (
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="property/:slug" element={<PropertyDetailPage />} />
        </Routes>
      </MemoryRouter>
    );
    render(
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={mode.auth}>
          <div data-testid="first">{page(mode.path)}</div>
          <div data-testid="second">{page(`${mode.path}${sep}institution_id=${institution}`)}</div>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { level: 1, name: NAME })).toHaveLength(2),
    );
    const campusKey = client
      .getQueryCache()
      .findAll({ queryKey: ['public', 'property-detail', SLUG] })
      .find((q) => q.queryKey[3] === institution)!.queryKey;
    const baseKey = client
      .getQueryCache()
      .findAll({ queryKey: ['public', 'property-detail', SLUG] })
      .find((q) => q.queryKey[3] === null)!.queryKey;
    // 6. The campus request starts (held), then the base view observes the denial.
    let late!: Promise<void>;
    act(() => {
      late = client.refetchQueries({ queryKey: campusKey, exact: true });
    });
    await waitFor(() => expect(requests).toBe(3));
    handler.current = notFound;
    await act(() => client.refetchQueries({ queryKey: baseKey, exact: true }));
    await waitFor(() => expect(screen.getAllByText('We couldn’t find this stay').length).toBe(2));
    // The pre-denial success now arrives.
    await act(async () => {
      early.resolve(json(mode.body()));
      await late;
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(screen.queryAllByRole('heading', { level: 1, name: NAME })).toHaveLength(0);
    expect(screen.queryAllByText(RICH.description)).toHaveLength(0);
    expect(jsonLd()).toBeNull();
    expect(canonical()).toBeNull();
  });

  it('never shows another context’s late success after a denial and a context change', async () => {
    // 7. Denied under one context; a request under that context is pending when the context
    // changes; the new context is denied; the old context's late success must not appear.
    const handler = { current: (() => json(mode.body())) as DetailHandler };
    mockApi(handler);
    const before =
      mode.label === 'public details'
        ? authValue('authenticated', user('tenant-1', 'tenant'))
        : authValue('authenticated', user('owner-1', 'owner'));
    const after =
      mode.label === 'public details'
        ? authValue('guest')
        : authValue('authenticated', user('owner-2', 'owner'));
    const { client, rerenderWith } = setup(mode.path, before);
    await visible();
    handler.current = notFound;
    await refetchAll(client);
    expectListingHidden();
    const held = deferred();
    handler.current = () => held.promise;
    act(() => void client.refetchQueries({ queryKey: ['public', 'property-detail', SLUG] }));
    await waitFor(() =>
      expect(client.isFetching({ queryKey: ['public', 'property-detail', SLUG] })).toBe(1),
    );
    handler.current = notFound;
    rerenderWith(after);
    await notFoundState();
    await act(async () => {
      held.resolve(json(mode.body()));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expectListingHidden();
  });

  it('keeps ordinary transient-error handling when no denial was ever received', async () => {
    // 8. Ordinary network failure without a preceding denial.
    const handler = { current: (() => json(mode.body())) as DetailHandler };
    mockApi(handler);
    const { client } = setup(mode.path, mode.auth);
    await visible();
    handler.current = () => Promise.reject(new TypeError('Failed to fetch'));
    await refetchAll(client);
    await visible();
    expect(screen.getByText(RICH.description)).toBeInTheDocument();
    expect(screen.queryByText('We couldn’t find this stay')).toBeNull();
  });
});

describe('PropertyDetailPage freshness labels (C6)', () => {
  const cases: [string, Record<string, unknown>, RegExp, RegExp][] = [
    [
      'a genuine availability confirmation',
      { last_availability_update_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
      /^Availability updated /,
      /^Listing updated |^Last update not available$/,
    ],
    [
      'only the listing edit time',
      { last_availability_update_at: null, updated_at: '2026-12-10T00:00:00Z' },
      /^Listing updated /,
      /^Availability updated |^Updated /,
    ],
    [
      'neither timestamp',
      { last_availability_update_at: null, updated_at: null },
      /^Last update not available$/,
      /^Availability updated |^Listing updated |^Updated |^Recently updated$/,
    ],
    [
      'an impossible availability date with a valid listing edit time',
      { last_availability_update_at: '2026-02-30T12:00:00Z', updated_at: '2026-12-10T00:00:00Z' },
      /^Listing updated /,
      /^Availability updated |^Updated |^Recently updated$/,
    ],
    [
      'impossible dates for both timestamps',
      { last_availability_update_at: '2026-04-31T08:00:00Z', updated_at: '2026-13-01T00:00:00Z' },
      /^Last update not available$/,
      /^Availability updated |^Listing updated |^Updated |^Recently updated$/,
    ],
  ];

  it.each(cases)('labels %s honestly', async (_label, extra, expected, forbidden) => {
    mockApi({ current: () => json(detail(extra)) });
    setup(`/property/${SLUG}`, authValue('guest'));
    expect(await screen.findByRole('heading', { level: 1, name: NAME })).toBeInTheDocument();
    expect(screen.getAllByText(expected).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(forbidden)).toHaveLength(0);
  });
});
