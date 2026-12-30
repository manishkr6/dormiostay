// T-27 property details page: deterministic local fixtures only (no provider calls).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../app/providers';
import { SavedPropertiesProvider } from '../../lib/saved-properties-context';
import { PublicDiscoveryLayout } from '../../layouts/PublicDiscoveryLayout';
import { LegacyPropertyRedirect, PropertyDetailPage } from './PropertyDetailPage';

const PROP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const LOC_TADONG = '22222222-2222-4222-8222-222222222222';
const INST_ICFAI = '33333333-3333-4333-8333-333333333333';
const INST_GONE = '99999999-9999-4999-8999-999999999999';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeDetail(extra: Record<string, unknown> = {}) {
  return {
    id: PROP_ID,
    name: 'Fixture Hill View PG',
    slug: 'fixture-hill-view-pg',
    category_id: '66666666-6666-4666-8666-666666666666',
    category_name: 'PG',
    description: 'Synthetic fixture listing for tests.',
    gender_policy: 'girls',
    food_policy: 'included',
    visitor_policy: 'allowed_daytime',
    curfew_time: '22:00:00',
    smoking_policy: null,
    verification_status: 'verified',
    published_at: '2026-12-01T00:00:00Z',
    last_availability_update_at: '2026-12-14T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
    location: {
      location_id: LOC_TADONG,
      location_name: 'Tadong',
      public_address_text: 'NH10, Tadong',
      public_latitude: 27.31,
      public_longitude: 88.6,
      landmark: 'Near the fixture landmark',
      is_exact_location: false,
    },
    rooms: [
      {
        id: 'r1',
        property_id: PROP_ID,
        sharing_type: 'double',
        description: null,
        monthly_rent: 7500,
        security_deposit: 15000,
        additional_charges: null,
        total_beds: 4,
        available_beds: 2,
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'r2',
        property_id: PROP_ID,
        sharing_type: 'single',
        description: 'Attached bathroom',
        monthly_rent: 12000,
        security_deposit: 24000,
        additional_charges: null,
        total_beds: 2,
        available_beds: 0,
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
    images: [
      {
        id: 'i2',
        url: '/dev/fixture-2.jpg',
        alt_text: 'Fixture room',
        sort_order: 1,
        is_cover: false,
      },
      {
        id: 'i1',
        url: '/dev/fixture-1.jpg',
        alt_text: 'Fixture front',
        sort_order: 0,
        is_cover: true,
      },
    ],
    amenity_ids: ['am1'],
    amenities: [{ id: 'am1', name: 'WiFi', icon: 'wifi' }],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
    is_preview: false,
    ...extra,
  };
}

function similarItem(id: string, name: string) {
  return {
    id,
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    category_id: '66666666-6666-4666-8666-666666666666',
    category_name: 'PG',
    gender_policy: 'boys',
    verification_status: 'unverified',
    published_at: null,
    updated_at: '2026-12-12T00:00:00Z',
    last_availability_update_at: null,
    starting_monthly_rent: 6000,
    matching_available_beds: 1,
    total_available_beds: 1,
    sharing_types: ['double'],
    location: null,
    cover_image: null,
    amenities: [],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
  };
}

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response> | undefined;

function mockApi(detailHandler: Handler, options: { similar?: Handler } = {}) {
  const calls: { method: string; url: URL; headers: Headers }[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, url, headers: new Headers(init?.headers) });
    const path = url.pathname;
    if (path === '/api/v1/auth/me')
      return json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401);
    if (path === '/api/v1/auth/csrf') return json({ token: 'anon.fixture-token' });
    if (path === '/api/v1/institutions')
      return json({
        items: [
          {
            id: INST_ICFAI,
            name: 'Fixture University',
            aliases: [],
            location_id: LOC_TADONG,
            latitude: 27.3,
            longitude: 88.59,
          },
        ],
      });
    if (path.endsWith('/reviews'))
      return json({
        summary: {
          review_count: 0,
          rating_avg: null,
          distribution: {},
          sub_rating_avgs: { cleanliness: null, food: null, wifi_power: null, safety: null },
        },
        viewer_state: {
          can_review: false,
          is_owner: false,
          my_reviews: [],
          eligible_visits: [],
          ineligible_reason: null,
        },
        items: [],
        total: 0,
        limit: 5,
        offset: 0,
      });
    if (path === '/api/v1/properties') {
      const res = options.similar?.(url, init);
      if (res) return res;
      return json({
        items: [
          similarItem(PROP_ID, 'Fixture Hill View PG'),
          similarItem('b1', 'Fixture Other Stay'),
        ],
        total: 2,
        page: 1,
        page_size: 12,
      });
    }
    if (/^\/api\/v1\/properties\/[^/]+\/views$/.test(path))
      return new Response(null, { status: 204 });
    if (/^\/api\/v1\/properties\/[^/]+$/.test(path)) {
      const res = await detailHandler(url, init);
      if (res) return res;
    }
    return json({ status: 'ok' });
  });
  return { calls, spy };
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderAt(path: string) {
  return render(
    <Providers>
      <MemoryRouter initialEntries={[path]}>
        <SavedPropertiesProvider>
          <Routes>
            <Route element={<PublicDiscoveryLayout />}>
              <Route path="property/:slug" element={<PropertyDetailPage />} />
              <Route path="properties/:slug" element={<LegacyPropertyRedirect />} />
              <Route path="search" element={<p>Search page</p>} />
            </Route>
          </Routes>
        </SavedPropertiesProvider>
        <LocationProbe />
      </MemoryRouter>
    </Providers>,
  );
}

type Call = { method: string; url: URL; headers: Headers };
const detailCalls = (calls: Call[]) =>
  calls.filter((c) => c.method === 'GET' && /^\/api\/v1\/properties\/[^/]+$/.test(c.url.pathname));
const viewCalls = (calls: Call[]) =>
  calls.filter((c) => c.method === 'POST' && c.url.pathname.endsWith('/views'));

beforeEach(() => {
  document.head
    .querySelectorAll('link[rel="canonical"], script[type="application/ld+json"]')
    .forEach((n) => n.remove());
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('PropertyDetailPage', () => {
  it('renders real public data, honest fallbacks and SEO, and records one view', async () => {
    const { calls } = mockApi(() => json(makeDetail()));
    renderAt('/property/fixture-hill-view-pg');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Fixture Hill View PG' }),
    ).toBeInTheDocument();
    expect(document.title).toBe('Fixture Hill View PG | DormioStay');
    // Rent range, rooms and deposits use the integer-rupee formatter.
    expect(screen.getAllByText('₹7,500 – ₹12,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('₹15,000').length).toBeGreaterThan(0);
    expect(screen.getByText('2 of 6')).toBeInTheDocument();
    expect(screen.getAllByText('Full').length).toBeGreaterThan(0);
    // House rules use the wizard's labels; missing values are stated honestly.
    expect(screen.getAllByText('Girls only').length).toBeGreaterThan(0);
    expect(screen.getByText('Meals included')).toBeInTheDocument();
    expect(screen.getByText('Allowed (daytime)')).toBeInTheDocument();
    expect(screen.getByText('10:00 PM')).toBeInTheDocument();
    expect(screen.getByText('Not specified by the owner')).toBeInTheDocument();
    expect(screen.queryByText(/allowed_daytime|not_provided/)).toBeNull();
    expect(screen.getByText('WiFi')).toBeInTheDocument();
    // Approximate public location with the non-map alternative; no map key in tests.
    expect(screen.getByText('Approximate area')).toBeInTheDocument();
    expect(screen.getByText('Near the fixture landmark')).toBeInTheDocument();
    expect(screen.getByText('Map unavailable')).toBeInTheDocument();
    expect(
      screen.getByText('Choose a campus to see the straight-line distance.'),
    ).toBeInTheDocument();
    // No booking, offers or ratings. Save (T-28) is real: a guest is asked to sign in first.
    expect(screen.queryByRole('button', { name: /book|buy|pay/i })).toBeNull();
    const saveControls = screen.getAllByRole('button', { name: /^Save Fixture Hill View PG$/ });
    expect(saveControls.length).toBeGreaterThanOrEqual(1);
    for (const control of saveControls) expect(control).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(saveControls[0]!);
    expect(await screen.findByRole('dialog', { name: 'Sign in to continue' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Similar properties exclude the current listing.
    const similar = screen.getByRole('region', { name: /More stays in Tadong/ });
    expect(
      await within(similar).findByRole('link', { name: 'Fixture Other Stay' }),
    ).toBeInTheDocument();
    expect(within(similar).queryByText('Fixture Hill View PG')).toBeNull();

    const canonical = document.head.querySelector('link[rel="canonical"]');
    expect(canonical?.getAttribute('href')).toBe(
      'http://localhost:3000/property/fixture-hill-view-pg'.replace(
        'http://localhost:3000',
        window.location.origin,
      ),
    );
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'index, follow',
    );
    const ld = JSON.parse(
      document.head.querySelector('script[type="application/ld+json"]')?.textContent ?? '{}',
    );
    expect(ld['@type']).toBe('LodgingBusiness');
    expect(ld.geo).toBeUndefined();
    expect(ld).not.toHaveProperty('aggregateRating');
    expect(ld).not.toHaveProperty('offers');

    await waitFor(() => expect(viewCalls(calls)).toHaveLength(1));
    const view = viewCalls(calls)[0]!;
    expect(view.url.pathname).toBe('/api/v1/properties/fixture-hill-view-pg/views');
    expect(view.headers.get('X-CSRF-Token')).toBe('anon.fixture-token');
    expect(detailCalls(calls).length).toBeGreaterThan(0);
  });

  it('shows the uniform not-found state only for PROPERTY_NOT_FOUND, noindex and uncounted', async () => {
    const { calls } = mockApi(() =>
      json({ error: { code: 'PROPERTY_NOT_FOUND', message: 'Property not found.' } }, 404),
    );
    renderAt('/property/hidden-or-unknown');
    expect(await screen.findByText('We couldn’t find this stay')).toBeInTheDocument();
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex, nofollow',
    );
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    expect(viewCalls(calls)).toHaveLength(0);
  });

  it('never presents a bare 404 or a network failure as not-found, and retries', async () => {
    let phase: 'bare-404' | 'offline' | 'ok' = 'bare-404';
    const { calls } = mockApi(() => {
      if (phase === 'bare-404') return json({ error: { code: 'NOT_FOUND', message: 'x' } }, 404);
      if (phase === 'offline') throw new TypeError('Failed to fetch');
      return json(makeDetail());
    });
    renderAt('/property/fixture-hill-view-pg');
    expect(await screen.findByText(/unavailable right now/)).toBeInTheDocument();
    expect(screen.getByText('We couldn’t load this stay')).toBeInTheDocument();
    expect(screen.queryByText('We couldn’t find this stay')).toBeNull();

    phase = 'offline';
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/couldn’t reach DormioStay/)).toBeInTheDocument();
    expect(screen.queryByText('We couldn’t find this stay')).toBeNull();
    phase = 'ok';
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Fixture Hill View PG' }),
    ).toBeInTheDocument();
    expect(viewCalls(calls)).toHaveLength(1);
  });

  it('marks an authorised preview, keeps it out of indexing, sharing and counting', async () => {
    const { calls } = mockApi(() => json(makeDetail({ is_preview: true })));
    renderAt('/property/fixture-hill-view-pg?preview=true');
    expect(await screen.findByText(/Preview — not public/)).toBeInTheDocument();
    expect(detailCalls(calls)[0]!.url.searchParams.get('preview')).toBe('true');
    expect(document.title).toBe('Preview: Fixture Hill View PG | DormioStay');
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex, nofollow',
    );
    expect(document.head.querySelector('script[type="application/ld+json"]')).toBeNull();
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /share/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Report this listing/ })).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(viewCalls(calls)).toHaveLength(0);
  });

  it('redirects legacy /properties/:slug links to the canonical route with their query', async () => {
    const { calls } = mockApi(() =>
      json(
        makeDetail({
          distance_km: 1.4,
          distance_is_approximate: true,
          distance_label: '1.4 km from Fixture University (straight-line, approximate)',
        }),
      ),
    );
    renderAt(`/properties/fixture-hill-view-pg?institution_id=${INST_ICFAI}`);
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        `/property/fixture-hill-view-pg?institution_id=${INST_ICFAI}`,
      ),
    );
    expect(
      await screen.findByText('1.4 km from Fixture University (straight-line, approximate)'),
    ).toBeInTheDocument();
    expect(screen.getByText(/not travel or road distance/)).toBeInTheDocument();
    expect(detailCalls(calls)[0]!.url.searchParams.get('institution_id')).toBe(INST_ICFAI);
  });

  it('changes the campus through the catalog and drops a campus the API rejects', async () => {
    const { calls } = mockApi((url) => {
      const inst = url.searchParams.get('institution_id');
      if (inst === INST_GONE)
        return json({ error: { code: 'INVALID_INSTITUTION', message: 'x', fields: {} } }, 422);
      if (inst === INST_ICFAI)
        return json(
          makeDetail({
            distance_km: 2.1,
            distance_is_approximate: true,
            distance_label: '2.1 km from Fixture University (straight-line, approximate)',
          }),
        );
      return json(makeDetail());
    });
    renderAt(`/property/fixture-hill-view-pg?institution_id=${INST_GONE}`);
    expect(
      await screen.findByText('That campus is no longer listed, so no distance is shown.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/property/fixture-hill-view-pg');
    expect(screen.getByTestId('location')).not.toHaveTextContent('institution_id');

    const select = await screen.findByLabelText(/Distance to your campus/);
    await waitFor(() =>
      expect(
        within(select).getByRole('option', { name: 'Fixture University' }),
      ).toBeInTheDocument(),
    );
    await userEvent.selectOptions(select, INST_ICFAI);
    expect(
      await screen.findByText('2.1 km from Fixture University (straight-line, approximate)'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(`institution_id=${INST_ICFAI}`);
    expect(calls.some((c) => c.url.searchParams.get('institution_id') === INST_ICFAI)).toBe(true);
    // The page never blanked while the new distance loaded.
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('gates Request visit and Report for guests without any fake submission', async () => {
    const { calls } = mockApi(() => json(makeDetail()));
    renderAt('/property/fixture-hill-view-pg');
    await screen.findByRole('heading', { level: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Request a visit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to continue' });
    expect(within(dialog).getByText(/request a visit/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep browsing' }));
    await userEvent.click(screen.getByRole('button', { name: /Report this listing/ }));
    expect(await screen.findByRole('dialog', { name: 'Sign in to continue' })).toHaveTextContent(
      /send a report.*nothing is sent until you submit it/i,
    );
    const writes = calls.filter((c) => c.method !== 'GET' && !c.url.pathname.endsWith('/views'));
    expect(writes).toHaveLength(0);
  });

  it('handles no rooms, no photos, no amenities and a similar-properties failure', async () => {
    let similarFails = true;
    mockApi(
      () =>
        json(
          makeDetail({
            rooms: [],
            images: [],
            amenities: [],
            amenity_ids: [],
            description: null,
            curfew_time: null,
          }),
        ),
      {
        similar: () =>
          similarFails ? json({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 500) : undefined,
      },
    );
    renderAt('/property/fixture-hill-view-pg');
    expect(await screen.findByText('No photos yet')).toBeInTheDocument();
    expect(screen.getByText(/hasn’t listed room options yet/)).toBeInTheDocument();
    expect(screen.getByText('The owner hasn’t listed amenities yet.')).toBeInTheDocument();
    expect(screen.getByText('The owner hasn’t added a description yet.')).toBeInTheDocument();
    expect(screen.getByText('No curfew listed')).toBeInTheDocument();
    expect(screen.getAllByText('Rent not listed yet').length).toBeGreaterThan(0);
    expect(await screen.findByText(/Similar stays couldn’t load/)).toBeInTheDocument();
    similarFails = false;
    const similar = screen.getByRole('region', { name: /More stays in Tadong/ });
    await userEvent.click(within(similar).getByRole('button', { name: 'Retry' }));
    expect(
      await within(similar).findByRole('link', { name: 'Fixture Other Stay' }),
    ).toBeInTheDocument();
  });

  it('offers a manual copy fallback when the clipboard is unavailable', async () => {
    mockApi(() => json(makeDetail()));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    renderAt('/property/fixture-hill-view-pg');
    await screen.findByRole('heading', { level: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Share Fixture Hill View PG' }));
    const dialog = await screen.findByRole('dialog', { name: 'Copy this link' });
    expect(within(dialog).getByRole('textbox', { name: 'Link to this stay' })).toHaveValue(
      `${window.location.origin}/property/fixture-hill-view-pg`,
    );
  });
});
