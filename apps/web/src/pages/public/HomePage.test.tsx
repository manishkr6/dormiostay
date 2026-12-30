import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../app/providers';
import { SavedPropertiesProvider } from '../../lib/saved-properties-context';
import { PublicDiscoveryLayout } from '../../layouts/PublicDiscoveryLayout';
import { HomePage } from './HomePage';

const LOC_GANGTOK = '11111111-1111-4111-8111-111111111111';
const LOC_TADONG = '22222222-2222-4222-8222-222222222222';
const INST_ICFAI = '33333333-3333-4333-8333-333333333333';
const AMENITY_WIFI = '44444444-4444-4444-8444-444444444444';

function SearchEcho() {
  const loc = useLocation();
  return <div data-testid="search-destination">{`${loc.pathname}${loc.search}`}</div>;
}

function makeItem(overrides: Record<string, unknown> = {}) {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    name: 'Kanchenjunga View PG',
    slug: 'kanchenjunga-view-pg',
    category_id: '66666666-6666-4666-8666-666666666666',
    category_name: 'PG',
    gender_policy: 'girls',
    verification_status: 'verified',
    published_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-12T00:00:00Z',
    last_availability_update_at: '2026-12-12T00:00:00Z',
    starting_monthly_rent: 6500,
    matching_available_beds: 2,
    total_available_beds: 4,
    sharing_types: ['double'],
    location: {
      location_id: LOC_TADONG,
      location_name: 'Tadong',
      public_address_text: 'Lower Tadong, Gangtok',
      public_latitude: 27.31,
      public_longitude: 88.6,
      landmark: 'Near Tadong College',
      is_exact_location: false,
    },
    cover_image: {
      url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
      alt_text: 'Front view of Kanchenjunga View PG',
    },
    amenities: [{ id: AMENITY_WIFI, name: 'WiFi', icon: 'wifi' }],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
    ...overrides,
  };
}

function mockHomeApis(options?: { homepageStatus?: number; item?: Record<string, unknown> }) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/api/v1/auth/me')) {
      return Promise.resolve(new Response(JSON.stringify({ detail: 'unauth' }), { status: 401 }));
    }
    if (url.includes('/api/v1/homepage')) {
      if (options?.homepageStatus === 200) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              hero_title: 'Discover trusted Sikkim student stays.',
              budget_threshold: 7500,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 }),
      );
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
    if (url.includes('/api/v1/properties')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items: [makeItem(options?.item)],
            total: 1,
            page: 1,
            page_size: 12,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    return Promise.resolve(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
}

// HomePage loads these sections lazily. Loading them here keeps a slow first import, as on a busy CI
// machine, out of the one second that the first test's findBy queries wait.
beforeAll(async () => {
  await Promise.all([
    import('../../components/home/AllPgsSection'),
    import('../../components/home/WhyTrustSection'),
    import('../../components/home/HowItWorksSection'),
    import('../../components/home/OwnerCtaSection'),
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('HomePage', () => {
  it('renders /homepage fallback sections from live catalog and search APIs without AI', async () => {
    mockHomeApis();
    render(
      <Providers>
        <MemoryRouter initialEntries={['/']}>
          <SavedPropertiesProvider>
            <Routes>
              <Route element={<PublicDiscoveryLayout />}>
                <Route index element={<HomePage />} />
                <Route path="search" element={<SearchEcho />} />
              </Route>
            </Routes>
          </SavedPropertiesProvider>
        </MemoryRouter>
      </Providers>,
    );

    expect(
      await screen.findByRole('heading', { name: /Find a place that feels like home/i }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('region', { name: 'Browse stays by location' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'All PGs in Sikkim' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Verified properties' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Budget-friendly stays' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Why Students & Owners Trust DormioStay' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'From Search to Move-In in Three Steps' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Your property. Their next home.' }),
    ).toBeInTheDocument();

    // Production mode must NOT render illustrative future-ticket sections
    expect(screen.queryByRole('heading', { name: 'Featured stays' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Coupons & Offers' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'What Our Tenants Say' })).not.toBeInTheDocument();

    // Public-safe PropertyCard fields and image fallback
    const cardLinks = await screen.findAllByRole('link', { name: 'Kanchenjunga View PG' });
    expect(cardLinks.length).toBeGreaterThan(0);
    expect(
      within(screen.getByRole('region', { name: 'All PGs in Sikkim' })).getByText('₹6,500'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/private_full_address/i)).not.toBeInTheDocument();

    // Missing/failed image falls back gracefully
    const cardImg = screen.getAllByAltText('Front view of Kanchenjunga View PG')[0]!;
    fireEvent.error(cardImg);
    expect(
      await screen.findByRole('img', { name: 'Photo unavailable for Kanchenjunga View PG' }),
    ).toBeInTheDocument();
  });

  it('uses /homepage configuration when available and opens AuthGateModal on guest save', async () => {
    const user = userEvent.setup();
    mockHomeApis({ homepageStatus: 200 });
    render(
      <Providers>
        <MemoryRouter initialEntries={['/']}>
          <SavedPropertiesProvider>
            <Routes>
              <Route element={<PublicDiscoveryLayout />}>
                <Route index element={<HomePage />} />
                <Route path="search" element={<SearchEcho />} />
              </Route>
            </Routes>
          </SavedPropertiesProvider>
        </MemoryRouter>
      </Providers>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Discover trusted Sikkim student stays.' }),
    ).toBeInTheDocument();
    // All PGs budget pill uses the configured threshold
    expect((await screen.findAllByText('Up to ₹7,500')).length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByRole('button', { name: 'Up to ₹7,500' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    const saveButtons = await screen.findAllByRole('button', {
      name: 'Save Kanchenjunga View PG',
    });
    await user.click(saveButtons[0]!);
    expect(screen.getByRole('dialog', { name: 'Sign in to continue' })).toBeVisible();
  });

  it('refetches All PGs when toggling filter capsules, changing sort, and resetting with All Stays', async () => {
    const user = userEvent.setup();
    const fetchSpy = mockHomeApis();
    render(
      <Providers>
        <MemoryRouter initialEntries={['/']}>
          <SavedPropertiesProvider>
            <Routes>
              <Route element={<PublicDiscoveryLayout />}>
                <Route index element={<HomePage />} />
                <Route path="search" element={<SearchEcho />} />
              </Route>
            </Routes>
          </SavedPropertiesProvider>
        </MemoryRouter>
      </Providers>,
    );

    await screen.findByRole('heading', { name: /All PGs in\s+Sikkim/i });
    const propertyUrls = () =>
      fetchSpy.mock.calls
        .map(([input]) =>
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
        )
        .filter((url) => url.includes('/api/v1/properties'));

    const verifiedBtn = screen.getByRole('button', { name: 'Verified' });
    await user.click(verifiedBtn);
    expect(verifiedBtn).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() =>
      expect(propertyUrls().some((u) => u.includes('verified_only=true'))).toBe(true),
    );

    const girlsBtn = screen.getByRole('button', { name: 'Girls' });
    await user.click(girlsBtn);
    expect(girlsBtn).toHaveAttribute('aria-pressed', 'true');

    const budgetBtn = screen.getByRole('button', { name: 'Up to ₹8,000' });
    await user.click(budgetBtn);
    expect(budgetBtn).toHaveAttribute('aria-pressed', 'true');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort PGs' }), 'price_asc');
    await waitFor(() =>
      expect(
        propertyUrls().some(
          (u) =>
            u.includes('verified_only=true') &&
            u.includes('gender_policy=girls') &&
            u.includes('max_rent=8000') &&
            u.includes('sort=price_asc'),
        ),
      ).toBe(true),
    );

    const allBtn = screen.getByRole('button', { name: 'All Stays' });
    await user.click(allBtn);
    expect(allBtn).toHaveAttribute('aria-pressed', 'true');
    expect(verifiedBtn).toHaveAttribute('aria-pressed', 'false');
    expect(girlsBtn).toHaveAttribute('aria-pressed', 'false');
    expect(budgetBtn).toHaveAttribute('aria-pressed', 'false');
  });

  it('navigates to /search with catalog UUIDs from hero search form', async () => {
    const user = userEvent.setup();
    mockHomeApis();
    render(
      <Providers>
        <MemoryRouter initialEntries={['/']}>
          <SavedPropertiesProvider>
            <Routes>
              <Route element={<PublicDiscoveryLayout />}>
                <Route index element={<HomePage />} />
                <Route path="search" element={<SearchEcho />} />
              </Route>
            </Routes>
          </SavedPropertiesProvider>
        </MemoryRouter>
      </Providers>,
    );

    const areaSelect = await screen.findByRole('combobox', { name: 'Campus or Area' });
    await waitFor(() =>
      expect(
        screen.getByRole('option', { name: 'Near ICFAI University Sikkim' }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(areaSelect, `inst:${INST_ICFAI}`);
    await user.click(screen.getByRole('button', { name: 'Search Stays' }));

    await waitFor(() => {
      expect(screen.getByTestId('search-destination')).toHaveTextContent(
        `/search?institution_id=${INST_ICFAI}&sort=distance`,
      );
    });
  });

  it('gives keyboards and screen readers each town of the moving strip once', async () => {
    mockHomeApis();
    render(
      <Providers>
        <MemoryRouter initialEntries={['/']}>
          <SavedPropertiesProvider>
            <HomePage />
          </SavedPropertiesProvider>
        </MemoryRouter>
      </Providers>,
    );
    const strip = screen.getByRole('region', { name: 'Browse stays by location' });
    expect(within(strip).getAllByRole('link')).toHaveLength(8);
    await waitFor(() =>
      expect(within(strip).getByRole('link', { name: 'TADONG' })).toHaveAttribute(
        'href',
        expect.stringContaining('location_id='),
      ),
    );
    const copy = strip.querySelector('ul[aria-hidden="true"]')!;
    const copies = [...copy.querySelectorAll('a')];
    expect(copies).toHaveLength(8);
    expect(copies.every((link) => link.tabIndex === -1)).toBe(true);
  });

  it('scrolls to a deferred-section anchor after the lazy sections mount', async () => {
    mockHomeApis();
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    const resized = new Set<() => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly notify: () => void) {}
        observe() {
          resized.add(this.notify);
        }
        unobserve() {}
        disconnect() {
          resized.delete(this.notify);
        }
      },
    );
    window.history.replaceState(null, '', '/#how-it-works');
    try {
      render(
        <Providers>
          <MemoryRouter initialEntries={['/']}>
            <SavedPropertiesProvider>
              <Routes>
                <Route element={<PublicDiscoveryLayout />}>
                  <Route index element={<HomePage />} />
                </Route>
              </Routes>
            </SavedPropertiesProvider>
          </MemoryRouter>
        </Providers>,
      );
      await waitFor(() => expect(scrolled).toContain('how-it-works'));
      expect(document.getElementById('how-it-works')).not.toBeNull();

      // Listings that load above the target move it, until the visitor scrolls.
      const count = scrolled.length;
      act(() => resized.forEach((notify) => notify()));
      expect(scrolled.length).toBeGreaterThan(count);
      const settled = scrolled.length;
      fireEvent.wheel(window);
      act(() => resized.forEach((notify) => notify()));
      expect(scrolled).toHaveLength(settled);
    } finally {
      vi.unstubAllGlobals();
      Element.prototype.scrollIntoView = original;
      window.history.replaceState(null, '', '/');
    }
  });

  it('ignores a malformed fragment such as /#% without crashing', async () => {
    mockHomeApis();
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    window.history.replaceState(null, '', '/#%');
    try {
      render(
        <Providers>
          <MemoryRouter initialEntries={['/']}>
            <SavedPropertiesProvider>
              <Routes>
                <Route element={<PublicDiscoveryLayout />}>
                  <Route index element={<HomePage />} />
                </Route>
              </Routes>
            </SavedPropertiesProvider>
          </MemoryRouter>
        </Providers>,
      );
      await waitFor(() => expect(document.getElementById('how-it-works')).not.toBeNull());
      expect(scrolled).toEqual([]);
    } finally {
      Element.prototype.scrollIntoView = original;
      window.history.replaceState(null, '', '/');
    }
  });

  it('shows "No matching beds" on budget-filtered cards with beds elsewhere', async () => {
    const user = userEvent.setup();
    mockHomeApis({ item: { matching_available_beds: 0, total_available_beds: 3 } });
    render(
      <Providers>
        <MemoryRouter initialEntries={['/']}>
          <SavedPropertiesProvider>
            <Routes>
              <Route element={<PublicDiscoveryLayout />}>
                <Route index element={<HomePage />} />
              </Route>
            </Routes>
          </SavedPropertiesProvider>
        </MemoryRouter>
      </Providers>,
    );
    expect(await screen.findByText('3 beds open')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Up to ₹8,000' }));
    expect(await screen.findByText('No matching beds available')).toBeInTheDocument();
    expect(screen.queryByText('Currently full')).not.toBeInTheDocument();
  });
});
