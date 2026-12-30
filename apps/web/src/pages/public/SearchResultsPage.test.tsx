import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../app/providers';
import { PublicDiscoveryLayout } from '../../layouts/PublicDiscoveryLayout';
import { SearchResultsPage } from './SearchResultsPage';

const LOC_GANGTOK = '11111111-1111-4111-8111-111111111111';
const LOC_TADONG = '22222222-2222-4222-8222-222222222222';
const LOC_DEORALI = '77777777-7777-4777-8777-777777777777';
const INST_ICFAI = '33333333-3333-4333-8333-333333333333';
const AMENITY_WIFI = '44444444-4444-4444-8444-444444444444';
const AMENITY_MEALS = '88888888-8888-4888-8888-888888888888';

function HistoryBar() {
  const navigate = useNavigate();
  return (
    <div>
      <button type="button" onClick={() => void navigate(-1)}>
        Browser Back
      </button>
      <button type="button" onClick={() => void navigate(1)}>
        Browser Forward
      </button>
    </div>
  );
}

function makeListing(id: string, name: string, rent = 6500, extra: Record<string, unknown> = {}) {
  return {
    id,
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    category_id: '66666666-6666-4666-8666-666666666666',
    category_name: 'PG',
    gender_policy: 'boys',
    verification_status: 'verified',
    published_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-12T00:00:00Z',
    last_availability_update_at: '2026-12-12T00:00:00Z',
    starting_monthly_rent: rent,
    matching_available_beds: 2,
    total_available_beds: 5,
    sharing_types: ['double'],
    location: {
      location_id: LOC_TADONG,
      location_name: 'Tadong',
      public_address_text: 'Tadong, Gangtok',
      public_latitude: 27.31,
      public_longitude: 88.6,
      landmark: null,
      is_exact_location: false,
    },
    cover_image: null,
    amenities: [{ id: AMENITY_WIFI, name: 'WiFi', icon: 'wifi' }],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
    ...extra,
  };
}

function mockSearchApis(options?: {
  propertyStatus?: number;
  empty?: boolean;
  total?: number;
  listing?: Record<string, unknown>;
}) {
  const requests: string[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/api/v1/auth/me')) {
      return Promise.resolve(new Response(JSON.stringify({ detail: 'unauth' }), { status: 401 }));
    }
    if (url.includes('/api/v1/locations')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              {
                id: LOC_GANGTOK,
                name: 'Gangtok',
                type: 'city',
                parent_id: null,
                latitude: 27.33,
                longitude: 88.61,
                aliases: [],
                display_order: 1,
              },
              {
                id: LOC_TADONG,
                name: 'Tadong',
                type: 'neighbourhood',
                parent_id: LOC_GANGTOK,
                latitude: 27.31,
                longitude: 88.6,
                aliases: [],
                display_order: 2,
              },
              {
                id: LOC_DEORALI,
                name: 'Deorali',
                type: 'neighbourhood',
                parent_id: LOC_GANGTOK,
                latitude: 27.32,
                longitude: 88.6,
                aliases: [],
                display_order: 3,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    if (url.includes('/api/v1/institutions')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              {
                id: INST_ICFAI,
                name: 'ICFAI University Sikkim',
                aliases: ['ICFAI'],
                location_id: LOC_TADONG,
                latitude: 27.31,
                longitude: 88.6,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    if (url.includes('/api/v1/amenities')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              { id: AMENITY_WIFI, name: 'WiFi', icon: 'wifi' },
              { id: AMENITY_MEALS, name: 'Meals', icon: 'utensils' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    if (url.includes('/api/v1/properties')) {
      requests.push(url);
      if (options?.propertyStatus === 404) {
        return Promise.resolve(
          new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 }),
        );
      }
      if (options?.propertyStatus === 500) {
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Server error' }), { status: 500 }),
        );
      }
      if (options?.empty) {
        return Promise.resolve(
          new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 12 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      const sp = new URL(url, 'http://localhost').searchParams;
      const page = Number(sp.get('page') ?? '1');
      const inst = sp.get('institution_id');
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              makeListing(
                `id-${page}`,
                page === 2 ? 'Page Two Residence' : 'Pine Ridge Hostel',
                6500,
                {
                  ...(inst
                    ? {
                        distance_km: 1.4,
                        distance_is_approximate: true,
                        distance_label: '1.4 km',
                      }
                    : {}),
                  ...options?.listing,
                },
              ),
            ],
            total: options?.total ?? 15,
            page,
            page_size: 12,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    return Promise.resolve(new Response(JSON.stringify({ items: [] }), { status: 200 }));
  });
  return { spy, requests };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SearchResultsPage', () => {
  it('renders URL-restored filters, repeated amenities, distance sort, and pagination', async () => {
    const user = userEvent.setup();
    const { requests } = mockSearchApis({ total: 15 });

    render(
      <Providers>
        <MemoryRouter
          initialEntries={[
            `/search?location_id=${LOC_TADONG}&institution_id=${INST_ICFAI}&amenities=${AMENITY_WIFI}&amenities=${AMENITY_MEALS}&sort=distance`,
          ]}
        >
          <Routes>
            <Route element={<PublicDiscoveryLayout />}>
              <Route path="search" element={<SearchResultsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Providers>,
    );

    expect(await screen.findByRole('link', { name: 'Pine Ridge Hostel' })).toBeInTheDocument();
    expect(screen.getByText('1.4 km, straight-line (approximate)')).toBeInTheDocument();
    expect(
      requests.some((u) => u.includes(`amenities=${AMENITY_WIFI}&amenities=${AMENITY_MEALS}`)),
    ).toBe(true);

    // Removable filter chips
    const chipsRegion = screen.getByLabelText('Active search filters');
    expect(within(chipsRegion).getByRole('button', { name: /Area: Tadong/ })).toBeInTheDocument();
    expect(within(chipsRegion).getByRole('button', { name: /WiFi/ })).toBeInTheDocument();
    expect(within(chipsRegion).getByRole('button', { name: /Meals/ })).toBeInTheDocument();

    // Pagination next page
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('link', { name: 'Page Two Residence' })).toBeInTheDocument();
  });

  it('applies preference filters from the URL and lets each one, or all, be cleared', async () => {
    const user = userEvent.setup();
    const { requests } = mockSearchApis({ total: 1 });
    const last = () => new URL(requests.at(-1)!, 'http://localhost').searchParams;

    render(
      <Providers>
        <MemoryRouter
          initialEntries={[
            '/search?areas=Tadong&areas=Deorali&min_rent=5000&max_rent=10000&gender_policy=girls',
          ]}
        >
          <Routes>
            <Route path="search" element={<SearchResultsPage />} />
          </Routes>
        </MemoryRouter>
      </Providers>,
    );

    const chips = await screen.findByLabelText('Active search filters');
    await waitFor(() => expect(last().getAll('areas')).toEqual(['Tadong', 'Deorali']));
    expect(last().get('min_rent')).toBe('5000');
    expect(last().get('max_rent')).toBe('10000');
    expect(last().get('gender_policy')).toBe('girls');

    await user.click(within(chips).getByRole('button', { name: /Area: Tadong/ }));
    await waitFor(() => expect(last().getAll('areas')).toEqual(['Deorali']));
    expect(last().get('min_rent')).toBe('5000');
    expect(last().get('gender_policy')).toBe('girls');

    await user.click(within(chips).getByRole('button', { name: /Clear all/i }));
    await waitFor(() => expect(last().has('areas')).toBe(false));
    expect(last().has('min_rent')).toBe(false);
    expect(last().has('max_rent')).toBe(false);
    expect(last().has('gender_policy')).toBe(false);
    expect(screen.queryByLabelText('Active search filters')).not.toBeInTheDocument();
  });

  it('supports browser back/forward navigation preserving filter state', async () => {
    const user = userEvent.setup();
    mockSearchApis({ total: 1 });

    render(
      <Providers>
        <MemoryRouter
          initialEntries={[`/search?max_rent=8000`, `/search?max_rent=8000&verified_only=true`]}
        >
          <HistoryBar />
          <Routes>
            <Route element={<PublicDiscoveryLayout />}>
              <Route path="search" element={<SearchResultsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Providers>,
    );

    const verified = () => screen.getByRole('button', { name: 'Verified' });
    await screen.findByRole('button', { name: /Max: ₹8,000/ });
    expect(verified()).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Browser Back' }));
    await waitFor(() => expect(verified()).toHaveAttribute('aria-pressed', 'false'));
    expect(screen.getByRole('button', { name: /Max: ₹8,000/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Browser Forward' }));
    await waitFor(() => expect(verified()).toHaveAttribute('aria-pressed', 'true'));
  });

  it('supports mobile bottom sheet draft Cancel vs Apply', async () => {
    const user = userEvent.setup();
    mockSearchApis({ total: 1 });

    render(
      <Providers>
        <MemoryRouter initialEntries={['/search']}>
          <Routes>
            <Route element={<PublicDiscoveryLayout />}>
              <Route path="search" element={<SearchResultsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Providers>,
    );

    await screen.findByRole('link', { name: 'Pine Ridge Hostel' });
    await user.click(screen.getByRole('button', { name: /Filters/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Filter stays' });
    expect(
      within(dialog).getByText('The Verified badge is not an in-person inspection.'),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Girls' }));
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    const girls = () => screen.getByRole('button', { name: 'Girls' });
    expect(girls()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument(); // no count of 0

    await user.click(screen.getByRole('button', { name: /Filters/ }));
    const dialog2 = await screen.findByRole('dialog', { name: 'Filter stays' });
    await user.click(within(dialog2).getByRole('button', { name: 'Girls' }));
    await user.click(within(dialog2).getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(girls()).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('button', { name: 'Filters 1' })).toBeInTheDocument();
  });

  it('shows nearby suggestions on empty results, honest 404 disabled state, and retry on 500', async () => {
    const user = userEvent.setup();
    mockSearchApis({ empty: true });

    const { unmount } = render(
      <Providers>
        <MemoryRouter initialEntries={[`/search?location_id=${LOC_TADONG}`]}>
          <Routes>
            <Route element={<PublicDiscoveryLayout />}>
              <Route path="search" element={<SearchResultsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Providers>,
    );

    expect(
      await screen.findByRole('heading', { name: 'No stays match these filters' }),
    ).toBeInTheDocument();
    // The footer links to the same area, so look at the page itself.
    expect(
      within(screen.getByRole('main')).getByRole('link', { name: 'Deorali' }),
    ).toBeInTheDocument();
    unmount();

    // 404 disabled feature
    mockSearchApis({ propertyStatus: 404 });
    const { unmount: unmount404 } = render(
      <Providers>
        <MemoryRouter initialEntries={['/search']}>
          <Routes>
            <Route element={<PublicDiscoveryLayout />}>
              <Route path="search" element={<SearchResultsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Providers>,
    );
    expect(
      await screen.findByRole('heading', { name: 'Public search is not enabled yet' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('No stays match these filters')).not.toBeInTheDocument();
    unmount404();

    // 500 error & retry
    mockSearchApis({ propertyStatus: 500 });
    render(
      <Providers>
        <MemoryRouter initialEntries={['/search']}>
          <Routes>
            <Route element={<PublicDiscoveryLayout />}>
              <Route path="search" element={<SearchResultsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Providers>,
    );
    expect(
      await screen.findByRole('heading', { name: 'Could not load properties' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
  });

  it('distinguishes no matching beds from a full property on room-filtered results', async () => {
    mockSearchApis({ listing: { matching_available_beds: 0, total_available_beds: 2 } });
    render(
      <Providers>
        <MemoryRouter initialEntries={['/search?sharing_type=double']}>
          <Routes>
            <Route element={<PublicDiscoveryLayout />}>
              <Route path="search" element={<SearchResultsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Providers>,
    );
    expect(await screen.findByText('No matching beds available')).toBeInTheDocument();
    expect(screen.queryByText('Currently full')).not.toBeInTheDocument();
  });
});
