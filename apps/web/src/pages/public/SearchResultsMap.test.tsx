import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useEffect } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../app/providers';
import { SearchResultsPage, type SearchResultsPageProps } from './SearchResultsPage';
import {
  FakeAttributionControl,
  FakeMap,
  FakeMarker,
  fakeMapLibreModule,
  liveMap,
  resetFakeMapLibre,
} from '../../test-utils/fake-maplibre';

const LOC = '22222222-2222-4222-8222-222222222222';
const INST = '33333333-3333-4333-8333-333333333333';

function listing(id: string, lat: number | null, lon: number | null, rent: number | null = 6500) {
  return {
    id,
    name: `Stay ${id}`,
    slug: `stay-${id}`,
    category_id: '66666666-6666-4666-8666-666666666666',
    category_name: 'PG',
    gender_policy: 'girls',
    verification_status: 'verified',
    published_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-12T00:00:00Z',
    last_availability_update_at: '2026-12-12T00:00:00Z',
    starting_monthly_rent: rent,
    matching_available_beds: 1,
    total_available_beds: 4,
    sharing_types: ['double'],
    location:
      lat === null || lon === null
        ? null
        : {
            location_id: LOC,
            location_name: 'Tadong',
            public_address_text: 'Tadong, Gangtok',
            public_latitude: lat,
            public_longitude: lon,
            landmark: null,
            is_exact_location: id === 'a',
          },
    cover_image: null,
    amenities: [],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
  };
}

const PAGE_ONE = [
  listing('a', 27.3, 88.6, 6500),
  listing('b', 27.31, 88.61, 8200),
  listing('c', null, null, 5000),
  listing('d', 27.33, 88.63, null),
];

type Respond = (
  url: URL,
) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;

let propertyRequests: URL[] = [];
let institutionsGate: Promise<void> | null = null;
/** Simulates an API revision without T-26: `bbox` is ignored and never confirmed. */
let legacyApi = false;

function mockApis(
  respond: Respond = () => ({
    status: 200,
    body: { items: PAGE_ONE, total: 4, page: 1, page_size: 12 },
  }),
) {
  propertyRequests = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, 'http://localhost');
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    if (url.pathname.endsWith('/auth/me'))
      return json(401, { error: { code: 'UNAUTH', message: 'x' } });
    if (url.pathname.endsWith('/institutions')) {
      if (institutionsGate) await institutionsGate;
      return json(200, {
        items: [
          {
            id: INST,
            name: 'ICFAI',
            aliases: [],
            location_id: LOC,
            latitude: 27.3,
            longitude: 88.6,
          },
        ],
      });
    }
    if (url.pathname.endsWith('/locations') || url.pathname.endsWith('/amenities')) {
      return json(200, { items: [] });
    }
    if (url.pathname.endsWith('/properties')) {
      propertyRequests.push(url);
      const { status, body } = await respond(url);
      const bbox = url.searchParams.get('bbox');
      // The current API confirms an applied area; it echoes the canonical request value.
      const confirmedBody =
        !legacyApi && bbox !== null && status === 200 && body && typeof body === 'object'
          ? { applied_bbox: bbox, ...(body as object) }
          : body;
      return json(status, confirmedBody);
    }
    return json(404, { error: { code: 'NOT_FOUND', message: 'nf' } });
  });
}

function setViewport(desktop: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('min-width: 1024px') ? desktop : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

let currentSearch = '';
function LocationProbe() {
  const { search } = useLocation();
  useEffect(() => {
    currentSearch = search;
  }, [search]);
  return null;
}

function HistoryButtons() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => void navigate(-1)}>
        Browser Back
      </button>
      <button type="button" onClick={() => void navigate(1)}>
        Browser Forward
      </button>
    </>
  );
}

const loadMapLibre = vi.fn(async () => fakeMapLibreModule);
const FIXTURE_CONFIG = {
  ok: true as const,
  styleUrl: '/fixture-style.json',
  source: 'fixture' as const,
};

function renderPage(path = '/search', props: SearchResultsPageProps = {}, strict = false) {
  const tree = (
    <Providers>
      <MemoryRouter initialEntries={[path]}>
        <LocationProbe />
        <HistoryButtons />
        <Routes>
          <Route
            path="/search"
            element={
              <SearchResultsPage
                mapTestOverrides={{
                  configuration: FIXTURE_CONFIG,
                  webglAvailable: true,
                  loadMapLibre,
                }}
                {...props}
              />
            }
          />
        </Routes>
      </MemoryRouter>
    </Providers>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

async function loadedMap() {
  await waitFor(() => expect(FakeMap.instances.filter((m) => !m.removed)).toHaveLength(1));
  const map = liveMap();
  act(() => map.emit('load'));
  await waitFor(() => expect(screen.queryByText('Loading map…')).not.toBeInTheDocument());
  return map;
}

const markerFor = (id: string) =>
  document.querySelector<HTMLButtonElement>(`button[data-property-id="${id}"]`);

beforeEach(() => {
  resetFakeMapLibre();
  loadMapLibre.mockClear();
  institutionsGate = null;
  legacyApi = false;
  setViewport(true);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('T-26 desktop map and list', () => {
  it('renders the split with public-coordinate markers, real prices, honest counts and attribution', async () => {
    mockApis();
    renderPage();
    expect(await screen.findByRole('link', { name: 'Stay a' })).toBeInTheDocument();
    const map = await loadedMap();
    expect(loadMapLibre).toHaveBeenCalledTimes(1);
    expect(map.options.style).toBe('/fixture-style.json');
    expect(markerFor('a')?.textContent).toBe('₹6,500');
    expect(markerFor('a')?.getAttribute('aria-label')).toBe(
      'Stay a, from ₹6,500 per month, exact location',
    );
    expect(markerFor('b')?.getAttribute('aria-label')).toContain('approximate location');
    expect(markerFor('d')?.textContent).toBe('Rent on request');
    expect(markerFor('c')).toBeNull(); // no public coordinates: listed only, never invented
    expect(screen.getByText('3 stays in this area · 4 in total')).toBeInTheDocument();
    expect(document.getElementById('property-card-c')).toBeNull();
    expect(
      screen.getByRole('button', { name: '1 no-pin stay · View in List' }),
    ).toBeInTheDocument();
    const attributions = map.controls.filter((c) => c instanceof FakeAttributionControl);
    expect(attributions).toHaveLength(1); // one attribution area
    const attribution = attributions[0] as FakeAttributionControl;
    expect(attribution.options.compact).toBe(false);
    // The fixture style carries none of the required credits, so the application adds all three.
    const custom = (attribution.options.customAttribution ?? []) as string[];
    expect(custom).toHaveLength(3);
    for (const [text, href] of [
      ['Powered by Geoapify', 'https://www.geoapify.com/'],
      ['OpenMapTiles', 'https://openmaptiles.org/'],
      ['OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'],
    ] as const) {
      expect(custom.filter((c) => c.includes(text) && c.includes(`href="${href}"`))).toHaveLength(
        1,
      );
    }
    expect(map.calls.some((c) => c.method === 'fitBounds')).toBe(true);
    expect(screen.getByRole('button', { name: /List and map/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('synchronises card hover with markers and marker selection with cards and preview', async () => {
    mockApis();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('link', { name: 'Stay a' });
    await loadedMap();

    await user.hover(document.getElementById('property-card-b')!);
    expect(markerFor('b')?.dataset.highlighted).toBe('true');
    // Hover shows the preview without taking focus or adding a second set of controls.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('map-hover-preview')).toHaveAttribute('inert');
    expect(screen.getByTestId('map-hover-preview')).toHaveTextContent('Stay b');
    await user.unhover(document.getElementById('property-card-b')!);
    expect(markerFor('b')?.dataset.highlighted).toBe('false');
    expect(screen.queryByTestId('map-hover-preview')).toBeNull();

    await user.click(markerFor('a')!);
    expect(markerFor('a')).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('property-card-a')).toHaveAttribute('data-selected', 'true');
    const preview = await screen.findByRole('dialog', { name: 'Stay a' });
    expect(preview).toHaveFocus();
    expect(within(preview).getAllByText(/₹/)).toHaveLength(1);
    expect(within(preview).getByText('₹6,500 /mo')).toBeInTheDocument();
    expect(within(preview).getAllByText('Girls')).toHaveLength(1);
    expect(within(preview).getByRole('link', { name: 'View stay: Stay a' })).toBeInTheDocument();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();

    // Harmless map movement keeps the selection.
    act(() => liveMap().emit('moveend', {}));
    expect(markerFor('a')).toHaveAttribute('aria-pressed', 'true');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(markerFor('a')).toHaveFocus(); // focus restored to the marker
    expect(markerFor('a')).toHaveAttribute('aria-pressed', 'false');

    // Keyboard/list alternative: "Show on map" commits the same single selection.
    await user.click(
      within(document.getElementById('property-card-b')!).getByRole('button', {
        name: /Show on map/,
      }),
    );
    expect(markerFor('b')).toHaveAttribute('aria-pressed', 'true');
    expect(markerFor('a')).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: 'Close preview of Stay b' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps one map across filter changes, replaces markers and clears an ineligible selection', async () => {
    mockApis((url) =>
      url.searchParams.get('verified_only') === 'true'
        ? {
            status: 200,
            body: { items: [listing('e', 27.35, 88.65, 9000)], total: 1, page: 1, page_size: 12 },
          }
        : { status: 200, body: { items: PAGE_ONE, total: 4, page: 1, page_size: 12 } },
    );
    const user = userEvent.setup();
    renderPage('/search?verified_only=false');
    await screen.findByRole('link', { name: 'Stay a' });
    const map = await loadedMap();
    await user.click(markerFor('a')!);
    expect(screen.getByRole('dialog', { name: 'Stay a' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.click(await screen.findByRole('switch', { name: /verified/i }));
    await user.click(screen.getByRole('button', { name: /^apply/i }));

    await screen.findByRole('link', { name: 'Stay e' });
    expect(liveMap()).toBe(map); // map instance reused
    expect(FakeMap.instances).toHaveLength(1);
    expect(markerFor('a')).toBeNull();
    expect(markerFor('e')?.textContent).toBe('₹9,000');
    expect(FakeMarker.live.size).toBe(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a map-specific failure with user-controlled retry while the list keeps working', async () => {
    mockApis();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('link', { name: 'Stay a' });
    await waitFor(() => expect(FakeMap.instances).toHaveLength(1));
    act(() => liveMap().emit('error', { error: new Error('style 403') }));
    expect(await screen.findByText('The map could not be loaded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Stay a' })).toBeInTheDocument();
    expect(FakeMap.instances[0]!.removed).toBe(true);
    expect(FakeMap.instances).toHaveLength(1); // no automatic retry
    expect(screen.queryByRole('button', { name: /Show on map/ })).toBeNull(); // no inert map controls
    await user.click(screen.getByRole('button', { name: 'Retry map' }));
    await waitFor(() => expect(FakeMap.instances).toHaveLength(2));
    act(() => liveMap().emit('load'));
    await waitFor(() => expect(markerFor('a')).not.toBeNull());
    expect(screen.getAllByRole('button', { name: /Show on map/ }).length).toBeGreaterThan(0);
  });

  it('reports degraded tiles after load without discarding the map', async () => {
    mockApis();
    renderPage();
    await screen.findByRole('link', { name: 'Stay a' });
    const map = await loadedMap();
    act(() => map.emit('error', { sourceId: 'openmaptiles' }));
    expect(await screen.findByText('Some map tiles could not be loaded.')).toBeInTheDocument();
    expect(map.removed).toBe(false);
    expect(markerFor('a')).not.toBeNull();
  });

  it('never loads MapLibre without a browser key or WebGL, and the list still works', async () => {
    mockApis();
    const { unmount } = renderPage('/search', {
      mapTestOverrides: {
        configuration: { ok: false, reason: 'missing-key' },
        webglAvailable: true,
        loadMapLibre,
      },
    });
    expect(await screen.findByRole('link', { name: 'Stay a' })).toBeInTheDocument();
    expect(screen.getByText(/not configured in this environment/)).toBeInTheDocument();
    unmount();
    renderPage('/search', {
      mapTestOverrides: { configuration: FIXTURE_CONFIG, webglAvailable: false, loadMapLibre },
    });
    expect(await screen.findByText(/WebGL is unavailable/)).toBeInTheDocument();
    expect(loadMapLibre).not.toHaveBeenCalled();
  });

  it('hides the map and all markers when discovery is disabled', async () => {
    mockApis(() => ({ status: 404, body: { error: { code: 'NOT_FOUND', message: 'nf' } } }));
    renderPage();
    expect(await screen.findByText('Public search is not enabled yet')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Map of stays/ })).toBeNull();
    expect(document.querySelectorAll('.dormio-map-pin')).toHaveLength(0);
  });

  it('cleans up the map, markers and listeners on unmount and survives Strict Mode', async () => {
    mockApis();
    const { unmount } = renderPage('/search', {}, true);
    await screen.findByRole('link', { name: 'Stay a' });
    const map = await loadedMap();
    await waitFor(() => expect(FakeMarker.live.size).toBe(3));
    unmount();
    expect(map.removed).toBe(true);
    expect(FakeMarker.live.size).toBe(0);
    expect(FakeMap.instances.every((m) => m.removed)).toBe(true);
  });

  it('turns coincident public coordinates into one stack with a chooser', async () => {
    mockApis(() => ({
      status: 200,
      body: {
        items: [listing('x', 27.3, 88.6, 5000), listing('y', 27.3, 88.6, 7000)],
        total: 2,
        page: 1,
        page_size: 12,
      },
    }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('link', { name: 'Stay x' });
    await loadedMap();
    const stack = screen.getByRole('button', {
      name: '2 stays share this public location. Show them as a list.',
    });
    expect(stack.textContent).toBe('2');
    await user.click(stack);
    const chooser = screen.getByRole('group', { name: 'Stays at this map location' });
    await user.click(within(chooser).getByRole('button', { name: /Stay y/ }));
    expect(screen.getByRole('dialog', { name: 'Stay y' })).toBeInTheDocument();
  });

  it('expands a separable cluster by zooming to its members', async () => {
    mockApis(() => ({
      status: 200,
      body: {
        items: [listing('p', 27.3, 88.6), listing('q', 27.302, 88.602)],
        total: 2,
        page: 1,
        page_size: 12,
      },
    }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('link', { name: 'Stay p' });
    const map = await loadedMap();
    const before = map.calls.length;
    await user.click(
      screen.getByRole('button', { name: 'Group of 2 stays. Zoom in to separate them.' }),
    );
    expect(map.calls.slice(before)).toEqual([
      {
        method: 'fitBounds',
        args: [
          [
            [88.6, 27.3],
            [88.602, 27.302],
          ],
          expect.objectContaining({ padding: 80 }),
        ],
      },
    ]);
  });
});

describe('T-26 attribution with a provider style', () => {
  it('shows the style credits once and adds only what the style lacks', async () => {
    FakeMap.styleSources = {
      openmaptiles: {
        attribution:
          '<a href="https://openmaptiles.org/" target="_blank">© OpenMapTiles</a> ' +
          '<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap contributors</a>',
      },
    };
    mockApis();
    renderPage();
    await screen.findByRole('link', { name: 'Stay a' });
    const map = await loadedMap();
    const attributions = map.controls.filter((c) => c instanceof FakeAttributionControl);
    expect(attributions).toHaveLength(1);
    const custom = (attributions[0] as FakeAttributionControl).options.customAttribution;
    expect(custom).toEqual([expect.stringContaining('Powered by Geoapify')]);

    FakeMap.styleSources = {
      openmaptiles: {
        attribution:
          '<a href="https://www.geoapify.com/" target="_blank">Powered by Geoapify</a> | ' +
          '<a href="https://openmaptiles.org/" target="_blank">© OpenMapTiles</a> ' +
          '<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap contributors</a>',
      },
    };
    cleanup();
    renderPage();
    await screen.findByRole('link', { name: 'Stay a' });
    const second = await loadedMap();
    const only = second.controls.filter((c) => c instanceof FakeAttributionControl);
    expect(only).toHaveLength(1);
    expect((only[0] as FakeAttributionControl).options.customAttribution).toBeUndefined();
  });
});

describe('T-26 Search this area', () => {
  const MOVED = { west: 88.6, south: 27.3, east: 88.7, north: 27.4 };

  it('is not offered when the kill switch is off, and a shared bbox link is ignored', async () => {
    mockApis();
    renderPage('/search?bbox=88.6,27.3,88.7,27.4&verified_only=true', {
      viewportSearchSupported: false,
    });
    await screen.findByRole('link', { name: 'Stay a' });
    const map = await loadedMap();
    act(() => map.userMoveTo(MOVED));
    expect(screen.queryByRole('button', { name: 'Search this area' })).toBeNull();
    expect(
      screen.getByText('Some invalid URL filter parameters were ignored.'),
    ).toBeInTheDocument();
    expect(propertyRequests.every((u) => !u.searchParams.has('bbox'))).toBe(true);
  });

  it('commits only user movement, preserves filters, resets the page and can be removed', async () => {
    mockApis((url) => ({
      status: 200,
      body: {
        items: PAGE_ONE,
        total: 30,
        page: Number(url.searchParams.get('page')),
        page_size: 12,
      },
    }));
    const user = userEvent.setup();
    renderPage(
      `/search?institution_id=${INST}&sort=distance&min_rent=4000&gender_policy=girls&page=2`,
      {
        viewportSearchSupported: true,
      },
    );
    await screen.findByRole('link', { name: 'Stay a' });
    const map = await loadedMap();

    act(() => map.emit('moveend', {})); // programmatic fit: draft only
    expect(screen.queryByRole('button', { name: 'Search this area' })).toBeNull();
    const requestsBefore = propertyRequests.length;
    act(() => map.userMoveTo(MOVED));
    act(() => map.userMoveTo({ ...MOVED, west: 88.61 }));
    expect(propertyRequests.length).toBe(requestsBefore); // panning never searches by itself

    const button = screen.getByRole('button', { name: 'Search this area' });
    await user.click(button);
    await waitFor(() => expect(propertyRequests.length).toBe(requestsBefore + 1));
    const sent = propertyRequests.at(-1)!;
    expect(sent.searchParams.get('bbox')).toBe('88.61,27.3,88.7,27.4');
    expect(sent.searchParams.get('page')).toBe('1');
    expect(sent.searchParams.get('sort')).toBe('distance');
    expect(sent.searchParams.get('institution_id')).toBe(INST);
    expect(sent.searchParams.get('min_rent')).toBe('4000');
    expect(sent.searchParams.get('gender_policy')).toBe('girls');
    expect(currentSearch).toContain('bbox=88.61%2C27.3%2C88.7%2C27.4');
    expect(currentSearch).not.toContain('page=');
    // Committed area equals the draft, so the action disappears (no duplicate submissions).
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Search this area' })).toBeNull(),
    );

    // Back restores the pre-area URL (page 2, no bbox); Forward restores the committed area.
    await user.click(screen.getByRole('button', { name: 'Browser Back' }));
    await waitFor(() => expect(currentSearch).not.toContain('bbox'));
    expect(currentSearch).toContain('page=2');
    await user.click(screen.getByRole('button', { name: 'Browser Forward' }));
    await waitFor(() => expect(currentSearch).toContain('bbox=88.61%2C27.3%2C88.7%2C27.4'));
    expect(screen.getByRole('button', { name: /Map area/ })).toBeInTheDocument();
    expect(propertyRequests.at(-1)!.searchParams.get('bbox')).toBe('88.61,27.3,88.7,27.4');

    await user.click(screen.getByRole('button', { name: /Map area/ }));
    await waitFor(() => expect(currentSearch).not.toContain('bbox'));
    expect(currentSearch).toContain('min_rent=4000');
  });

  it('restores a shared area on load and never requests an invalid URL area', async () => {
    mockApis();
    const user = userEvent.setup();
    renderPage('/search?bbox=88.6,27.3,88.7,27.4&verified_only=true');
    await screen.findByRole('link', { name: 'Stay a' });
    const restored = propertyRequests.at(-1)!;
    expect(restored.searchParams.get('bbox')).toBe('88.6,27.3,88.7,27.4');
    expect(restored.searchParams.get('verified_only')).toBe('true');
    expect(screen.getByRole('button', { name: /Map area/ })).toBeInTheDocument();
    const map = await loadedMap();
    expect(map.calls).toContainEqual({
      method: 'fitBounds',
      args: [
        [
          [88.6, 27.3],
          [88.7, 27.4],
        ],
        expect.anything(),
      ],
    });
    cleanup();

    propertyRequests.length = 0;
    for (const bad of ['179,0,-179,1', '80,20,86,21', '88.6,27.4,88.7,27.3', 'nan,1,2,3']) {
      renderPage(`/search?bbox=${encodeURIComponent(bad)}&min_rent=4000`);
      const remove = await screen.findByRole('button', { name: 'Remove map area' });
      expect(propertyRequests).toHaveLength(0);
      await user.click(remove);
      await screen.findByRole('link', { name: 'Stay a' });
      const plain = propertyRequests.at(-1)!;
      expect(plain.searchParams.has('bbox')).toBe(false);
      expect(plain.searchParams.get('min_rent')).toBe('4000');
      cleanup();
      propertyRequests.length = 0;
    }
  });

  it('asks to zoom in instead of committing an oversized area', async () => {
    mockApis();
    renderPage('/search', { viewportSearchSupported: true });
    await screen.findByRole('link', { name: 'Stay a' });
    const map = await loadedMap();
    act(() => map.userMoveTo({ west: 80, south: 20, east: 95, north: 30 }));
    expect(screen.getByText('Zoom in to search this area')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Search this area' })).toBeNull();
  });
});

describe('T-26 request eligibility on the page', () => {
  it('sends no distance request until campus support is known', async () => {
    let release!: () => void;
    institutionsGate = new Promise<void>((resolve) => (release = resolve));
    mockApis();
    renderPage(`/search?institution_id=${INST}&sort=distance`);
    await screen.findByLabelText('Loading campus details for distance sorting');
    await new Promise((r) => setTimeout(r, 30));
    expect(propertyRequests).toHaveLength(0);
    release();
    await screen.findByRole('link', { name: 'Stay a' });
    expect(propertyRequests).toHaveLength(1);
    expect(propertyRequests[0]!.searchParams.get('sort')).toBe('distance');
  });
});

describe('T-26 mobile web', () => {
  it('is list-first with a floating map toggle, and restores focus when returning to the list', async () => {
    setViewport(false);
    mockApis();
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('link', { name: 'Stay a' });
    expect(loadMapLibre).not.toHaveBeenCalled(); // list never waits for the map
    const showMap = screen.getByRole('button', { name: 'Show map' });
    await user.click(showMap);
    const showList = await screen.findByRole('button', { name: 'Show list' });
    expect(showList).toHaveFocus();
    expect(screen.queryByRole('link', { name: 'Stay a' })).toBeNull();
    const map = await loadedMap();
    await user.click(markerFor('b')!);
    expect(screen.getByRole('dialog', { name: 'Stay b' })).toBeInTheDocument();
    expect(map.removed).toBe(false);
    await user.click(showList);
    expect(await screen.findByRole('link', { name: 'Stay a' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show map' })).toHaveFocus();
  });

  it('hides the floating Show map button when zero stays match without a map area', async () => {
    setViewport(false);
    mockApis(() => ({
      status: 200,
      body: { items: [], total: 0, page: 1, page_size: 12, applied_bbox: null },
    }));
    renderPage('/search');
    expect(await screen.findByRole('heading', { name: 'No stays live yet' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show map' })).toBeNull();
  });

  it('hides the floating Show map button when active filters match zero stays', async () => {
    setViewport(false);
    mockApis(() => ({
      status: 200,
      body: { items: [], total: 0, page: 1, page_size: 12, applied_bbox: null },
    }));
    renderPage('/search?min_rent=99999');
    expect(
      await screen.findByRole('heading', { name: 'No stays match these filters' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show map' })).toBeNull();
  });
});

// ---- T-26 acceptance corrections ----------------------------------------------------------

describe('T-26 mixed API deployments (applied_bbox)', () => {
  const OUTSIDE = listing('zero', 0, 0, 4000);

  it('never presents an unconfirmed area response; offers Retry and Remove map area', async () => {
    legacyApi = true;
    mockApis((url) => ({
      status: 200,
      body: {
        items: [OUTSIDE, ...PAGE_ONE],
        total: 61,
        page: Number(url.searchParams.get('page')),
        page_size: 12,
      },
    }));
    const user = userEvent.setup();
    renderPage('/search?bbox=88,27,89,28&min_rent=4000');
    expect(
      await screen.findByRole('heading', { name: 'Map area search is not available' }),
    ).toBeInTheDocument();
    expect(propertyRequests.at(-1)!.searchParams.get('bbox')).toBe('88,27,89,28');
    // No rows, counts, markers, pagination or empty-result claims from the unrestricted reply.
    expect(screen.queryByRole('link', { name: 'Stay zero' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Stay a' })).toBeNull();
    expect(screen.queryByText(/61/)).toBeNull();
    expect(screen.queryByText(/No PGs|No stays/)).toBeNull();
    expect(screen.queryByRole('navigation', { name: /pagination/i })).toBeNull();
    expect(document.querySelectorAll('button[data-property-id]')).toHaveLength(0);

    const before = propertyRequests.length;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(propertyRequests.length).toBe(before + 1));
    expect(propertyRequests.at(-1)!.searchParams.get('bbox')).toBe('88,27,89,28');
    expect(
      await screen.findByRole('heading', { name: 'Map area search is not available' }),
    ).toBeInTheDocument();

    // Pagination of an area search is held to the same rule.
    cleanup();
    renderPage('/search?bbox=88,27,89,28&page=2');
    expect(
      await screen.findByRole('heading', { name: 'Map area search is not available' }),
    ).toBeInTheDocument();
    expect(propertyRequests.at(-1)!.searchParams.get('page')).toBe('2');

    await user.click(screen.getByRole('button', { name: 'Remove map area' }));
    expect(await screen.findByRole('link', { name: 'Stay zero' })).toBeInTheDocument();
    expect(propertyRequests.at(-1)!.searchParams.has('bbox')).toBe(false);
    expect(currentSearch).not.toContain('bbox');
  });

  it('shows confirmed area results from the current API', async () => {
    mockApis();
    renderPage('/search?bbox=88.600001,27,88.600002,28');
    expect(await screen.findByRole('link', { name: 'Stay a' })).toBeInTheDocument();
    expect(propertyRequests.at(-1)!.searchParams.get('bbox')).toBe('88.600001,27,88.600002,28');
  });
});

describe('T-26 rejected URL areas survive unrelated changes', () => {
  it('keeps bbox=abc blocked through sort, filters, chips and history until explicitly removed', async () => {
    mockApis();
    const user = userEvent.setup();
    renderPage(`/search?bbox=abc&min_rent=4000&institution_id=${INST}`);
    await screen.findByRole('button', { name: 'Remove map area' });
    expect(propertyRequests).toHaveLength(0);

    await user.selectOptions(screen.getByLabelText('Sort by'), 'price_asc');
    await waitFor(() => expect(currentSearch).toContain('sort=price_asc'));
    expect(currentSearch).toContain('bbox=abc');

    await user.click(screen.getByRole('button', { name: /Min: .*remove filter/ }));
    await waitFor(() => expect(currentSearch).not.toContain('min_rent'));
    expect(currentSearch).toContain('bbox=abc');

    await user.click(screen.getByRole('button', { name: /Near: .*remove filter/ }));
    await waitFor(() => expect(currentSearch).not.toContain('institution_id'));
    expect(currentSearch).toContain('bbox=abc');

    await user.click(screen.getByRole('button', { name: 'Verified' }));
    await waitFor(() => expect(currentSearch).toContain('verified_only=true'));
    expect(currentSearch).toContain('bbox=abc');

    await user.click(screen.getByRole('button', { name: 'Browser Back' }));
    await waitFor(() => expect(currentSearch).not.toContain('verified_only'));
    expect(currentSearch).toContain('bbox=abc');
    await user.click(screen.getByRole('button', { name: 'Browser Forward' }));
    await waitFor(() => expect(currentSearch).toContain('verified_only=true'));
    expect(currentSearch).toContain('bbox=abc');

    await new Promise((r) => setTimeout(r, 30));
    expect(propertyRequests).toHaveLength(0); // never an unrestricted search
    expect(screen.getByRole('button', { name: 'Remove map area' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove map area' }));
    await screen.findByRole('link', { name: 'Stay a' });
    expect(propertyRequests).toHaveLength(1);
    expect(propertyRequests[0]!.searchParams.has('bbox')).toBe(false);
    expect(propertyRequests[0]!.searchParams.get('verified_only')).toBe('true');
  });

  it('is replaced only by a valid user-selected viewport', async () => {
    mockApis();
    const user = userEvent.setup();
    renderPage('/search?bbox=88.6,27.4,88.7,27.3');
    await screen.findByRole('button', { name: 'Remove map area' });
    const map = await loadedMap();
    act(() => map.userMoveTo({ west: 88.6, south: 27.3, east: 88.7, north: 27.4 }));
    await user.click(screen.getByRole('button', { name: 'Search this area' }));
    await screen.findByRole('link', { name: 'Stay a' });
    expect(propertyRequests).toHaveLength(1);
    expect(propertyRequests[0]!.searchParams.get('bbox')).toBe('88.6,27.3,88.7,27.4');
  });
});

describe('T-26 retained markers stay current', () => {
  it('updates price, accessible name, precision and position of same-id markers in place', async () => {
    const approximateA = {
      ...listing('a', 27.305, 88.605, 7000),
      location: { ...listing('a', 27.305, 88.605).location!, is_exact_location: false },
    };
    mockApis((url) =>
      url.searchParams.get('verified_only') === 'true'
        ? {
            status: 200,
            body: {
              items: [approximateA, listing('d', 27.33, 88.63, 5500)],
              total: 2,
              page: 1,
              page_size: 12,
            },
          }
        : { status: 200, body: { items: PAGE_ONE, total: 4, page: 1, page_size: 12 } },
    );
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('link', { name: 'Stay a' });
    const map = await loadedMap();
    await user.click(screen.getByRole('button', { name: 'Verified' }));
    await waitFor(() => expect(markerFor('a')?.textContent).toBe('₹7,000'));
    expect(markerFor('b')).toBeNull();
    const markerA = markerFor('a')!;
    const markerD = markerFor('d')!;
    await user.click(markerA);
    expect(screen.getByRole('dialog', { name: 'Stay a' })).toHaveTextContent('₹7,000 /mo');

    // Back serves the cached earlier result set immediately: same ids, different public data.
    await user.click(screen.getByRole('button', { name: 'Browser Back' }));
    await waitFor(() => expect(markerFor('b')).not.toBeNull());
    expect(liveMap()).toBe(map); // no map recreation for ordinary data changes
    expect(markerFor('a')).toBe(markerA); // same marker instance kept...
    expect(markerA.textContent).toBe('₹6,500'); // ...with current presentation data
    expect(markerA.getAttribute('aria-label')).toBe(
      'Stay a, from ₹6,500 per month, exact location',
    );
    const liveA = () => [...FakeMarker.live].find((m) => m.element.contains(markerA))!;
    expect(liveA().lngLat).toEqual([88.6, 27.3]);
    expect(markerFor('d')).toBe(markerD);
    expect(markerD.textContent).toBe('Rent on request');
    expect(markerD.getAttribute('aria-label')).toBe(
      'Stay d, rent on request, approximate location',
    );
    expect(markerA.getAttribute('aria-pressed')).toBe('true');
    // Card, marker and preview agree.
    let preview = screen.getByRole('dialog', { name: 'Stay a' });
    expect(preview).toHaveTextContent('₹6,500 /mo');
    expect(preview).not.toHaveTextContent('Approximate location shown');

    await user.click(screen.getByRole('button', { name: 'Browser Forward' }));
    await waitFor(() => expect(markerFor('b')).toBeNull()); // ineligible marker removed
    expect(markerFor('a')).toBe(markerA);
    expect(markerA.textContent).toBe('₹7,000');
    expect(markerA.getAttribute('aria-label')).toBe(
      'Stay a, from ₹7,000 per month, approximate location',
    );
    expect(liveA().lngLat).toEqual([88.605, 27.305]);
    expect(markerD.textContent).toBe('₹5,500');
    preview = screen.getByRole('dialog', { name: 'Stay a' });
    expect(preview).toHaveTextContent('₹7,000 /mo');
    expect(preview).toHaveTextContent('Approximate location shown');
    expect(FakeMarker.live.size).toBe(2);
  });
});

describe('T-26 mobile map failures keep the list reachable', () => {
  const brokenModule = (error: 'constructor' | 'none') =>
    ({
      ...fakeMapLibreModule,
      Map:
        error === 'constructor'
          ? class {
              constructor() {
                throw new Error('WebGL context lost');
              }
            }
          : FakeMap,
    }) as unknown as typeof fakeMapLibreModule;

  const scenarios: Array<{
    name: string;
    overrides: NonNullable<SearchResultsPageProps['mapTestOverrides']>;
    fail?: () => void;
  }> = [
    {
      name: 'missing browser map key',
      overrides: {
        configuration: { ok: false, reason: 'missing-key' },
        webglAvailable: true,
        loadMapLibre,
      },
    },
    {
      name: 'missing WebGL',
      overrides: { configuration: FIXTURE_CONFIG, webglAvailable: false, loadMapLibre },
    },
    {
      name: 'MapLibre lazy-load rejection',
      overrides: {
        configuration: FIXTURE_CONFIG,
        webglAvailable: true,
        loadMapLibre: () => Promise.reject(new Error('chunk failed')),
      },
    },
    {
      name: 'map initialization failure',
      overrides: {
        configuration: FIXTURE_CONFIG,
        webglAvailable: true,
        loadMapLibre: async () => brokenModule('constructor'),
      },
    },
    {
      name: 'style loading failure',
      overrides: { configuration: FIXTURE_CONFIG, webglAvailable: true, loadMapLibre },
      fail: () => liveMap().emit('error', { error: new Error('style 403') }),
    },
    {
      name: 'worker failure',
      overrides: { configuration: FIXTURE_CONFIG, webglAvailable: true, loadMapLibre },
      fail: () => liveMap().emit('error', { error: new Error('Worker failed to start') }),
    },
    {
      name: 'fatal tile failure before the first render',
      overrides: { configuration: FIXTURE_CONFIG, webglAvailable: true, loadMapLibre },
      fail: () => liveMap().emit('error', { sourceId: 'openmaptiles', error: new Error('401') }),
    },
  ];

  it.each(scenarios)('$name: Show list stays available and restores the list', async (scenario) => {
    setViewport(false);
    mockApis((url) => ({
      status: 200,
      body: {
        items: PAGE_ONE,
        total: 30,
        page: Number(url.searchParams.get('page') ?? 1),
        page_size: 12,
      },
    }));
    const user = userEvent.setup();
    renderPage('/search?min_rent=4000&page=2', { mapTestOverrides: scenario.overrides });
    await screen.findByRole('link', { name: 'Stay a' });
    const searchBefore = currentSearch;
    const requestsBefore = propertyRequests.length;
    await user.click(screen.getByRole('button', { name: 'Show map' }));
    const showList = await screen.findByRole('button', { name: 'Show list' });
    if (scenario.fail) {
      await waitFor(() => expect(FakeMap.instances.length).toBeGreaterThan(0));
      act(() => scenario.fail!());
    }
    await screen.findByText(/Map unavailable|The map could not be loaded/);
    expect(screen.getByRole('button', { name: 'Show list' })).toBe(showList);
    expect(showList).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('link', { name: 'Stay a' })).toBeInTheDocument();
    expect(currentSearch).toBe(searchBefore); // filters and page preserved
    expect(propertyRequests.length).toBe(requestsBefore); // cached list, no new search
  });
});

describe('T-26 accepted optional and nullable fields render through the real components', () => {
  /** A legitimate older-API item: the three defaulted distance fields are absent. */
  const withoutDistance = (id: string, lat: number, lon: number) => {
    const item: Record<string, unknown> = listing(id, lat, lon);
    delete item.distance_km;
    delete item.distance_is_approximate;
    delete item.distance_label;
    return item;
  };
  const ITEMS = [
    withoutDistance('a', 27.3, 88.6),
    { ...listing('b', 27.31, 88.61), distance_km: 0, distance_is_approximate: false },
    { ...listing('c', null, null), distance_km: 1.24, distance_is_approximate: true },
    {
      ...listing('d', 27.33, 88.63, null),
      distance_km: 2.05,
      distance_is_approximate: true,
      distance_label: '2.1 km',
      // Additive fields from a newer API are ignored, never rejected.
      future_field: { nested: true },
    },
  ];
  const BODY = { items: ITEMS, total: 4, page: 1, page_size: 12 };

  it('accepts the response and renders cards, markers and every selected preview', async () => {
    const { isValidSearchResponse } = await import('../../lib/map/search-response');
    expect(isValidSearchResponse(BODY, 1)).toBe(true);
    mockApis(() => ({ status: 200, body: BODY }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('link', { name: 'Stay a' });
    await loadedMap();

    // The list view holds every stay, with or without a pin.
    await user.click(screen.getByRole('button', { name: 'List' }));
    const card = (id: string) => within(document.getElementById(`property-card-${id}`)!);
    // Omitted behaves as null: no distance text; zero stays displayable; numeric formatting kept.
    expect(card('a').queryByText(/straight-line/)).toBeNull();
    expect(card('b').getByText('0.0 km, straight-line')).toBeInTheDocument();
    expect(card('c').getByText('1.2 km, straight-line (approximate)')).toBeInTheDocument();
    expect(card('d').getByText('2.1 km, straight-line (approximate)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'List and map' }));
    await loadedMap();
    expect(markerFor('a')?.getAttribute('aria-label')).toBe(
      'Stay a, from ₹6,500 per month, exact location',
    );
    expect(markerFor('c')).toBeNull();

    await user.click(markerFor('a')!);
    const previewA = await screen.findByRole('dialog', { name: 'Stay a' });
    expect(within(previewA).queryByText(/straight-line/)).toBeNull();
    expect(within(previewA).getByText('₹6,500 /mo')).toBeInTheDocument();

    await user.click(markerFor('b')!);
    const previewB = await screen.findByRole('dialog', { name: 'Stay b' });
    expect(within(previewB).getByText('0.0 km, straight-line')).toBeInTheDocument();

    await user.click(markerFor('d')!);
    const previewD = await screen.findByRole('dialog', { name: 'Stay d' });
    expect(within(previewD).getByText('2.1 km, straight-line (approximate)')).toBeInTheDocument();
    expect(within(previewD).getByText('Rent on request')).toBeInTheDocument();
  });

  it('never throws on non-finite or mistyped distances reaching the card directly', async () => {
    const { PublicPropertyCard } = await import('../../components/property/PublicPropertyCard');
    const { formatStraightLineDistance } = await import('../../lib/distance-text');
    for (const distance_km of [Number.NaN, Number.POSITIVE_INFINITY, '1.5', undefined, null]) {
      const item = {
        ...listing('z', 27.3, 88.6),
        distance_km,
        distance_label: 'stale label',
      } as unknown as Parameters<typeof PublicPropertyCard>[0]['item'];
      expect(formatStraightLineDistance(item)).toBeNull();
      render(
        <MemoryRouter>
          <PublicPropertyCard item={item} />
        </MemoryRouter>,
      );
      expect(screen.getByRole('link', { name: 'Stay z' })).toBeInTheDocument();
      expect(screen.queryByText(/straight-line|stale label/)).toBeNull();
      cleanup();
    }
  });
});

describe('the list follows the part of the map in view', () => {
  // Stay a is at 88.6, 27.3; b at 88.61, 27.31; c has no pin; d is at 88.63, 27.33.
  const ONLY_B = { west: 88.605, south: 27.305, east: 88.615, north: 27.315 };
  const NOWHERE = { west: 88.7, south: 27.4, east: 88.8, north: 27.5 };
  const EVERYWHERE = { west: 88.55, south: 27.28, east: 88.68, north: 27.38 };
  const rest = (ms = 360) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
  const names = () =>
    screen.queryAllByRole('link', { name: /^Stay [a-z]$/ }).map((link) => link.textContent);
  const inArea = 'No PGs in this area';

  async function openMap(path = '/search', respond?: Respond) {
    mockApis(respond);
    renderPage(path);
    await waitFor(() => expect(propertyRequests.length).toBeGreaterThan(0));
    const map = await loadedMap();
    await rest();
    return map;
  }

  it('lists only the stays in view after the map rests, without asking the API', async () => {
    const map = await openMap();
    expect(names()).toEqual(['Stay a', 'Stay b', 'Stay d']);
    const before = propertyRequests.length;
    act(() => map.userMoveTo(ONLY_B));
    await rest(120);
    expect(names()).toHaveLength(3); // not yet still for long enough
    act(() => map.emit('movestart'));
    await rest();
    expect(names()).toHaveLength(3); // moving again
    act(() => map.userMoveTo(ONLY_B));
    await rest();
    expect(names()).toEqual(['Stay b']);
    expect(screen.getByText('1 stay in this area · 4 in total')).toBeInTheDocument();
    expect(propertyRequests).toHaveLength(before);
  });

  it('keeps a selection that stays in view and clears one that leaves it', async () => {
    const map = await openMap();
    const user = userEvent.setup();
    await user.click(markerFor('b')!);
    act(() => map.userMoveTo(ONLY_B));
    await rest();
    expect(screen.getByRole('dialog', { name: 'Stay b' })).toBeInTheDocument();
    act(() => map.userMoveTo(NOWHERE));
    await rest();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(markerFor('b')).toHaveAttribute('aria-pressed', 'false');
  });

  it('says when an area is empty and leads back to every pin, without a request', async () => {
    const map = await openMap();
    const user = userEvent.setup();
    act(() => map.userMoveTo(NOWHERE));
    await rest();
    expect(screen.getByRole('heading', { name: inArea })).toBeInTheDocument();
    expect(screen.getByText(/1 stay has no map pin\./)).toBeInTheDocument();
    expect(screen.queryByText(/No stays/)).toBeNull();
    const before = propertyRequests.length;
    map.calls.length = 0;
    await user.click(screen.getByRole('button', { name: 'View all PGs' }));
    expect(map.calls.map((call) => call.method)).toEqual(['fitBounds']);
    expect(screen.queryByRole('button', { name: 'Search this area' })).toBeNull();
    map.bounds = EVERYWHERE;
    act(() => map.emit('moveend', {}));
    await rest();
    expect(names()).toEqual(['Stay a', 'Stay b', 'Stay d']);
    expect(propertyRequests).toHaveLength(before);
  });

  it('clears a searched area that holds nothing with View all PGs', async () => {
    await openMap('/search?bbox=88.7,27.4,88.8,27.5', (url) => ({
      status: 200,
      body: url.searchParams.has('bbox')
        ? { items: [], total: 0, page: 1, page_size: 12 }
        : { items: PAGE_ONE, total: 4, page: 1, page_size: 12 },
    }));
    const user = userEvent.setup();
    expect(screen.getByRole('heading', { name: inArea })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View all PGs' }));
    expect(await screen.findByRole('link', { name: 'Stay a' })).toBeInTheDocument();
    expect(currentSearch).not.toContain('bbox');
    expect(screen.queryByRole('button', { name: /Map area/ })).toBeNull();
  });

  it('opens the list when no stay has a pin', async () => {
    await openMap('/search', () => ({
      status: 200,
      body: { items: [listing('c', null, null)], total: 1, page: 1, page_size: 12 },
    }));
    const user = userEvent.setup();
    expect(screen.getByRole('heading', { name: inArea })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View all PGs' }));
    expect(screen.getByRole('link', { name: 'Stay c' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('leads from the no-pin note to the full list', async () => {
    await openMap();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '1 no-pin stay · View in List' }));
    expect(names()).toEqual(['Stay a', 'Stay b', 'Stay c', 'Stay d']);
    expect(screen.getByText('4 stays')).toBeInTheDocument();
    expect(screen.queryByText(/no-pin/)).toBeNull();
  });

  it.each([
    ['/search', 'No stays live yet', 'No stays match these filters'],
    ['/search?verified_only=true', 'No stays match these filters', 'No stays live yet'],
  ])('keeps the true empty message for %s', async (path, shown, other) => {
    await openMap(path, () => ({
      status: 200,
      body: { items: [], total: 0, page: 1, page_size: 12 },
    }));
    expect(screen.getByRole('heading', { name: shown })).toBeInTheDocument();
    expect(screen.queryByText(other)).toBeNull();
    expect(screen.queryByText(inArea)).toBeNull();
    expect(screen.queryByRole('button', { name: 'View all PGs' })).toBeNull();
  });

  it('offers Search this area only outside the searched area, and does not move the map', async () => {
    const map = await openMap();
    const user = userEvent.setup();
    const searchButton = () => screen.queryByRole('button', { name: 'Search this area' });
    act(() => map.userMoveTo(EVERYWHERE));
    map.calls.length = 0;
    await user.click(searchButton()!);
    await waitFor(() => expect(currentSearch).toContain('bbox='));
    await screen.findByRole('button', { name: /Map area/ });
    await rest();
    expect(map.calls).toEqual([]); // it already shows exactly that area
    act(() => map.userMoveTo(ONLY_B)); // inside it
    expect(searchButton()).toBeNull();
    act(() => map.userMoveTo(NOWHERE));
    expect(searchButton()).not.toBeNull();
    await user.click(screen.getByRole('button', { name: /Map area/ }));
    await waitFor(() => expect(currentSearch).not.toContain('bbox'));
    await waitFor(() => expect(map.calls.map((call) => call.method)).toEqual(['fitBounds']));
  });

  it('loads more stays only from its button, and keeps them in the list view', async () => {
    let failing = false;
    const map = await openMap('/search', (url) => {
      const page = Number(url.searchParams.get('page'));
      if (page === 2 && failing) return { status: 500, body: { message: 'x' } };
      return {
        status: 200,
        body: {
          items: page === 1 ? PAGE_ONE : [PAGE_ONE[0], listing('e', 27.32, 88.62, 9000)],
          total: 14,
          page,
          page_size: 12,
        },
      };
    });
    const user = userEvent.setup();
    const before = propertyRequests.length;
    act(() => map.userMoveTo(ONLY_B));
    await rest();
    expect(propertyRequests).toHaveLength(before);
    expect(screen.queryByRole('navigation', { name: /pagination/i })).toBeNull();
    failing = true;
    await user.click(screen.getByRole('button', { name: 'Load more stays' }));
    expect(await screen.findByText(/More stays could not load/)).toBeInTheDocument();
    failing = false;
    map.calls.length = 0;
    await user.click(screen.getByRole('button', { name: 'Load more stays' }));
    await waitFor(() => expect(markerFor('e')).not.toBeNull());
    expect(map.calls).toEqual([]); // the map stays where it is
    expect(names()).toEqual(['Stay b']);
    expect(propertyRequests.at(-1)!.searchParams.get('page')).toBe('2');
    expect(screen.queryByRole('button', { name: 'Load more stays' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'List' }));
    // Stay a came back on page 2 as well, and is shown once.
    expect(names()).toEqual(['Stay a', 'Stay b', 'Stay c', 'Stay d', 'Stay e']);
  });

  it('gives the map on a phone the same count, note and way back', async () => {
    setViewport(false);
    mockApis();
    renderPage();
    const user = userEvent.setup();
    await screen.findByRole('link', { name: 'Stay a' });
    await user.click(screen.getByRole('button', { name: 'Show map' }));
    const map = await loadedMap();
    await rest();
    expect(screen.getAllByText('3 stays in this area · 4 in total').length).toBeGreaterThan(0);
    act(() => map.userMoveTo(NOWHERE));
    await rest();
    map.calls.length = 0;
    await user.click(screen.getByRole('button', { name: 'View all PGs' }));
    expect(map.calls.map((call) => call.method)).toEqual(['fitBounds']);
  });
});
