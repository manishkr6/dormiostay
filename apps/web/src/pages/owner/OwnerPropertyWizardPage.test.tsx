import { StrictMode } from 'react';
import { getSafeReturnTo } from '../../lib/auth-api';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import { ToastProvider } from '../../components/ui/toast';
import { clearGeoAutocompleteCache } from '../../lib/geo-api';
import type { OwnerPropertyDetail } from '../../lib/properties-api';
import { OwnerPropertiesPage } from './OwnerPropertiesPage';
import { OwnerPropertyWizardPage } from './OwnerPropertyWizardPage';

const CATEGORY_ID = '11111111-1111-1111-1111-111111111111';
const LOCATION_ID = '22222222-2222-2222-2222-222222222222';
const AMENITY_WIFI_ID = '33333333-3333-3333-3333-333333333333';
const PROPERTY_ID = '44444444-4444-4444-4444-444444444444';
const ROOM_ID = '55555555-5555-5555-5555-555555555555';

function makeAuthContext(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    status: 'authenticated',
    user: {
      id: 'owner-1',
      email: 'owner@example.com',
      role: 'owner',
      status: 'active',
      email_verified: true,
      created_at: '2026-12-01T00:00:00Z',
    },
    profile: null,
    adminMfaVerified: false,
    sessionExpired: false,
    authDisabled: false,
    errorMessage: null,
    refreshSession: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    clearExpiredNotice: vi.fn(),
    ...overrides,
  };
}

function makeServerDraft(overrides: Partial<OwnerPropertyDetail> = {}): OwnerPropertyDetail {
  return {
    id: PROPERTY_ID,
    owner_id: 'owner-1',
    name: 'Mountain View Residency',
    slug: 'mountain-view-residency',
    category_id: CATEGORY_ID,
    description: 'Calm student stay near campus.',
    gender_policy: null,
    food_policy: null,
    visitor_policy: null,
    curfew_time: null,
    smoking_policy: null,
    status: 'draft',
    verification_status: 'unverified',
    published_at: null,
    last_availability_update_at: null,
    view_count: 0,
    created_at: '2026-12-12T00:00:00Z',
    updated_at: '2026-12-12T00:00:00Z',
    location: null,
    rooms: [],
    images: [],
    amenity_ids: [],
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWizardApp(initialEntry: string, authValue = makeAuthContext()) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  const router = createMemoryRouter(
    [
      { path: '/owner/properties', element: <OwnerPropertiesPage /> },
      { path: '/owner/properties/new', element: <OwnerPropertyWizardPage /> },
      {
        path: '/owner/properties/:propertyId/edit',
        element: <OwnerPropertyWizardPage />,
      },
    ],
    { initialEntries: [initialEntry] },
  );
  const view = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </StrictMode>,
  );
  return { ...view, router };
}

describe('T-21 Owner Property Wizard', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    clearGeoAutocompleteCache();
  });

  function installFixtures(
    handle: (path: string, method: string, body: unknown) => Response | undefined,
  ) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input).split('/api/v1')[1] ?? '';
        const override = handle(
          path,
          init?.method ?? 'GET',
          init?.body ? JSON.parse(String(init.body)) : null,
        );
        if (override) return override;
        if (path === '/users/me/profile')
          return jsonResponse({ account: { id: 'owner-1', owner_application_status: 'approved' } });
        if (path === '/auth/csrf') return jsonResponse({ token: 'fixture' });
        if (path === '/property-categories')
          return jsonResponse({ items: [{ id: CATEGORY_ID, name: 'PG' }] });
        if (path === '/amenities' || path === '/locations') return jsonResponse({ items: [] });
        throw new Error('Unexpected fixture request');
      }),
    );
  }

  it('restores only concrete local wizard destinations after login', () => {
    const edit = `/owner/properties/${PROPERTY_ID}/edit`;
    expect(getSafeReturnTo(edit + '?private=unused')).toBe(edit);
    expect(getSafeReturnTo('/owner/properties/new')).toBe('/owner/properties/new');
    expect(getSafeReturnTo('/owner/properties/../admin')).toBe('/');
  });

  it.each([503, 201])(
    'keeps an ambiguous draft create (HTTP %i) separate from an older matching listing and prevents repost',
    async (status) => {
      const user = userEvent.setup();
      let creates = 0,
        updates = 0;
      const old = makeServerDraft();
      installFixtures((path, method) => {
        if (path === '/owner/properties' && method === 'POST') {
          creates++;
          return new Response(status === 201 ? '{' : '{}', { status });
        }
        if (path === '/owner/properties') {
          const created = { ...old, id: ROOM_ID };
          return jsonResponse(creates ? [created, old] : [old]);
        }
        if (method === 'PATCH') {
          updates++;
          return jsonResponse(old);
        }
      });
      renderWizardApp('/owner/properties');
      await screen.findByText(old.name);
      await user.click(screen.getByRole('link', { name: /Add new property/i }));
      await user.type(await screen.findByLabelText(/property name/i), old.name);
      await user.click(await screen.findByRole('radio', { name: 'PG' }));
      await user.dblClick(screen.getByRole('button', { name: /Save & next/i }));
      expect(await screen.findByRole('link', { name: /Open my properties/i })).toHaveAttribute(
        'href',
        '/owner/properties',
      );
      await user.click(screen.getByRole('button', { name: /Save & next/i }));
      expect(screen.getByLabelText(/property name/i)).toHaveValue(old.name);
      await user.click(screen.getByRole('link', { name: /Open my properties/i }));
      await waitFor(() => expect(screen.getAllByText(old.name)).toHaveLength(2));
      expect([creates, updates]).toEqual([1, 0]);
    },
  );

  it('reconciles an uncertain room POST with a fresh detail read and disables repeat creation', async () => {
    const user = userEvent.setup();
    let posts = 0,
      reconciled = 0;
    const draft = makeServerDraft();
    installFixtures((path, method, body) => {
      if (path.endsWith('/rooms') && method === 'POST') {
        posts++;
        draft.rooms.push({
          ...(body as OwnerPropertyDetail['rooms'][number]),
          id: ROOM_ID,
          is_active: true,
        });
        return jsonResponse({}, 503);
      }
      if (path.endsWith(PROPERTY_ID)) {
        if (posts) reconciled++;
        return jsonResponse(draft);
      }
    });
    renderWizardApp(`/owner/properties/${PROPERTY_ID}/edit`);
    await user.click(await screen.findByRole('button', { name: /3.*Rooms & pricing/i }));
    await user.type(screen.getByLabelText(/Monthly rent/i), '8500');
    await user.click(screen.getByRole('button', { name: /Save room configuration/i }));
    expect(await screen.findByText(/room may have been saved/i)).toBeVisible();
    expect(screen.getByRole('heading', { name: /Double room/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /save room configuration/i })).toBeDisabled();
    expect([posts, reconciled]).toEqual([1, 1]);
  });

  it('allows retry after a rejected room write and advances with exactly one saved room', async () => {
    const user = userEvent.setup();
    const draft = makeServerDraft();
    let writes = 0;
    installFixtures((path, method, body) => {
      if (path.endsWith('/rooms') && method === 'POST') {
        writes++;
        if (writes === 1)
          return jsonResponse({ error: { code: 'ROOM_INVALID', message: 'Room rejected' } }, 422);
        const room = {
          ...(body as OwnerPropertyDetail['rooms'][number]),
          id: ROOM_ID,
          is_active: true,
        };
        draft.rooms.push(room);
        return jsonResponse(room);
      }
      if (path.endsWith(PROPERTY_ID)) return jsonResponse(draft);
    });
    renderWizardApp(`/owner/properties/${PROPERTY_ID}/edit`);
    await user.click(await screen.findByRole('button', { name: /3.*Rooms & pricing/i }));
    await user.type(screen.getByLabelText(/Monthly rent/i), '8500');
    const saveRoom = screen.getByRole('button', { name: /save room configuration/i });
    await user.click(saveRoom);
    expect(await screen.findByText('Room rejected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save & exit/i })).toBeEnabled();
    expect(draft.rooms).toHaveLength(0);
    await user.click(saveRoom);
    expect(await screen.findByRole('heading', { name: /Double room/i })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Save & next/i }));
    expect(
      await screen.findByRole('heading', { name: /What makes your property comfortable/i }),
    ).toBeVisible();
    expect(writes).toBe(2);
    expect(draft.rooms).toHaveLength(1);
  });

  it('keeps unsaved photo edits on the photo step and resets state when switching properties', async () => {
    const user = userEvent.setup();
    const draft = makeServerDraft({
      images: [
        {
          id: 'image-1',
          property_id: PROPERTY_ID,
          cloudinary_public_id: 'fixture',
          url: '/fixture.jpg',
          alt_text: 'Saved facade',
          sort_order: 0,
          is_cover: true,
          is_active: true,
        },
      ],
    });
    const otherId = '77777777-7777-4777-8777-777777777777';
    installFixtures((path) =>
      path.endsWith(PROPERTY_ID)
        ? jsonResponse(draft)
        : path.endsWith(otherId)
          ? jsonResponse(makeServerDraft({ id: otherId, name: 'Other property' }))
          : undefined,
    );
    const { router } = renderWizardApp(`/owner/properties/${PROPERTY_ID}/edit`);
    await user.click(await screen.findByRole('button', { name: /6.*Photos/i }));
    await user.type(screen.getByLabelText('Alt text for photo 1'), ' revised');
    await user.click(screen.getByRole('button', { name: /Save & exit/i }));
    expect(await screen.findByText(/finish or dismiss/i)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Alt text for photo 1')).toHaveValue('Saved facade revised');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await act(() => router.navigate(`/owner/properties/${otherId}/edit`));
    expect(confirm).toHaveBeenCalled();
    expect(screen.getByLabelText('Alt text for photo 1')).toBeVisible();
    confirm.mockReturnValue(true);
    await act(() => router.navigate(`/owner/properties/${otherId}/edit`));
    await user.click(await screen.findByRole('button', { name: /Basic info/i }));
    expect(screen.getByLabelText(/Property name/i)).toHaveValue('Other property');
    await user.type(screen.getByLabelText(/Property name/i), ' unsaved');
    await act(() => router.navigate(`/owner/properties/${PROPERTY_ID}/edit`));
    await user.click(await screen.findByRole('button', { name: /Basic info/i }));
    expect(screen.getByLabelText(/Property name/i)).toHaveValue(draft.name);
  });

  it('blocks non-approved owners on /owner/properties with clear host application guidance', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/v1/users/me/profile')) {
          return jsonResponse({
            account: {
              id: 'owner-1',
              email: 'owner@example.com',
              role: 'owner',
              status: 'active',
              email_verified: true,
              created_at: '2026-12-01T00:00:00Z',
              owner_application_status: 'submitted',
            },
            profile: {
              full_name: 'Owner User',
              phone: null,
              avatar_url: null,
              gender: null,
              preferred_budget_min: null,
              preferred_budget_max: null,
              preferred_areas: [],
              institution_id: null,
            },
          });
        }
        return jsonResponse({});
      }),
    );

    renderWizardApp('/owner/properties');
    expect(
      await screen.findByText(/Host verification required before listing/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Add new property/i })).not.toBeInTheDocument();
  });

  it('creates draft once on Step 1, prevents advance on validation failure, and supports Step 2 autocomplete + unsupported-area warning', async () => {
    vi.stubEnv('VITE_SUPPORTED_AREA_RADIUS_KM', '20');
    const user = userEvent.setup();
    let createCalls = 0;
    let draft = makeServerDraft();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();

        if (url.endsWith('/api/v1/auth/csrf')) {
          return jsonResponse({ token: 'csrf-test-token' });
        }
        if (url.endsWith('/api/v1/users/me/profile')) {
          return jsonResponse({
            account: {
              id: 'owner-1',
              email: 'owner@example.com',
              role: 'owner',
              status: 'active',
              email_verified: true,
              created_at: '2026-12-01T00:00:00Z',
              owner_application_status: 'approved',
            },
            profile: {
              full_name: 'Approved Owner',
              phone: null,
              avatar_url: null,
              gender: null,
              preferred_budget_min: null,
              preferred_budget_max: null,
              preferred_areas: [],
              institution_id: null,
            },
          });
        }
        if (url.endsWith('/api/v1/property-categories')) {
          return jsonResponse({ items: [{ id: CATEGORY_ID, name: 'PG' }] });
        }
        if (url.endsWith('/api/v1/locations')) {
          return jsonResponse({
            items: [
              {
                id: LOCATION_ID,
                name: 'Tadong',
                type: 'neighbourhood',
                parent_id: null,
                latitude: 27.318,
                longitude: 88.602,
                aliases: ['Tadong Bazaar'],
                display_order: 1,
              },
            ],
          });
        }
        if (url.endsWith('/api/v1/amenities')) {
          return jsonResponse({ items: [{ id: AMENITY_WIFI_ID, name: 'Wi-Fi', icon: 'wifi' }] });
        }
        if (url.endsWith('/api/v1/owner/properties') && method === 'POST') {
          createCalls += 1;
          draft = makeServerDraft();
          return jsonResponse(draft, 201);
        }
        if (url.endsWith(`/api/v1/owner/properties/${PROPERTY_ID}`) && method === 'GET') {
          return jsonResponse(draft);
        }
        if (url.includes('/api/v1/geo/autocomplete')) {
          return jsonResponse({
            cached: false,
            suggestions: [
              {
                attribution: '© Geoapify · © OpenStreetMap',
                formatted: 'Connaught Place, New Delhi, India',
                address_line1: 'Connaught Place',
                suburb: 'Connaught Place',
                city: 'New Delhi',
                lat: 28.6315,
                lon: 77.2167,
                place_id: 'place-delhi',
                country_code: 'in',
              },
            ],
          });
        }
        if (url.endsWith(`/api/v1/owner/properties/${PROPERTY_ID}/location`) && method === 'PUT') {
          const body = JSON.parse(String(init?.body));
          draft = {
            ...draft,
            location: {
              id: 'loc-row-1',
              property_id: PROPERTY_ID,
              location_id: body.location_id,
              private_full_address: body.private_full_address,
              public_address_text: body.public_address_text,
              latitude: body.latitude,
              longitude: body.longitude,
              public_latitude: 27.32,
              public_longitude: 88.6,
              show_exact_location: body.show_exact_location,
              landmark: body.landmark ?? null,
              created_at: '2026-12-12T00:00:00Z',
              updated_at: '2026-12-12T00:00:00Z',
            },
          };
          return jsonResponse(draft);
        }
        return jsonResponse({});
      }),
    );

    const firstMount = renderWizardApp('/owner/properties/new');

    expect(
      await screen.findByRole('heading', { name: /Let's introduce your property\./i }),
    ).toBeInTheDocument();

    // Attempt to advance without filling required fields -> stays on Step 1 with validation error
    await user.click(screen.getByRole('button', { name: /Save & next/i }));
    expect(
      await screen.findByText(/Property name must be at least 3 characters\./i),
    ).toBeInTheDocument();
    expect(createCalls).toBe(0);

    await user.type(screen.getByLabelText(/Property name/i), 'Mountain View Residency');
    await user.click(screen.getByRole('radio', { name: /PG/i }));
    await user.click(screen.getByRole('button', { name: /Save & next/i }));

    await waitFor(() => expect(createCalls).toBe(1));
    expect(
      await screen.findByRole('heading', { name: /Where is your property located\?/i }),
    ).toBeInTheDocument();

    // Geoapify autocomplete (min 3 chars + 300ms debounce + keyboard selection)
    const searchInput = screen.getByRole('combobox', { name: /Search building address/i });
    await user.type(searchInput, 'Con');

    const option = await screen.findByRole(
      'option',
      {
        name: /Connaught Place, New Delhi, India/i,
      },
      { timeout: 4000 },
    );
    expect(option).toBeInTheDocument();

    fireEvent.keyDown(searchInput, { key: 'Enter' });

    // Outside supported area triggers contextual non-blocking warning
    expect(
      await screen.findByText(/Pin is outside our active supported area/i),
    ).toBeInTheDocument();
    await user.selectOptions(
      screen.getByLabelText(/Supported area \/ neighbourhood/i),
      LOCATION_ID,
    );
    await user.click(screen.getByRole('button', { name: /Save & next/i }));
    expect(await screen.findByRole('heading', { name: /Tell us about your rooms/i })).toBeVisible();
    expect(draft.location?.latitude).toBe(28.6315);
    firstMount.unmount();
    window.sessionStorage.clear();
    renderWizardApp(`/owner/properties/${PROPERTY_ID}/edit`);
    expect(await screen.findByRole('heading', { name: /Tell us about your rooms/i })).toBeVisible();
    expect(createCalls).toBe(1);
  });

  it('resumes saved draft deterministically and renders privacy-safe Step 7 preview with honest T-22 boundary', async () => {
    const user = userEvent.setup();
    const completeDraft = makeServerDraft({
      location: {
        id: 'loc-row-1',
        property_id: PROPERTY_ID,
        location_id: LOCATION_ID,
        private_full_address: 'House 42B Secret Lane, Tadong, Gangtok 737102',
        public_address_text: 'Tadong, near ICFAI',
        latitude: 27.3189,
        longitude: 88.6024,
        public_latitude: 27.32,
        public_longitude: 88.6,
        show_exact_location: false,
        landmark: 'NH-10 Gate',
        created_at: '2026-12-12T00:00:00Z',
        updated_at: '2026-12-12T00:00:00Z',
      },
      rooms: [
        {
          id: ROOM_ID,
          property_id: PROPERTY_ID,
          sharing_type: 'double',
          description: 'Bright corner room',
          monthly_rent: 8500,
          security_deposit: 5000,
          additional_charges: null,
          total_beds: 4,
          available_beds: 2,
          is_active: true,
          created_at: '2026-12-12T00:00:00Z',
          updated_at: '2026-12-12T00:00:00Z',
        },
      ],
      amenity_ids: [AMENITY_WIFI_ID],
      gender_policy: 'coed',
      food_policy: 'included',
      visitor_policy: 'allowed_daytime',
      smoking_policy: 'not_allowed',
      curfew_time: '22:30',
      images: [
        {
          id: 'img-1',
          property_id: PROPERTY_ID,
          cloudinary_public_id: 'dormiostay/props/1',
          url: 'https://res.cloudinary.com/demo/image/upload/v1/sample.jpg',
          alt_text: 'Front facade of Mountain View Residency',
          sort_order: 0,
          is_cover: true,
          is_active: true,
        },
      ],
    });

    let submissions = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/csrf')) return jsonResponse({ token: 'fixture' });
        if (url.endsWith('/submit')) {
          submissions++;
          completeDraft.status = 'pending_review';
          return jsonResponse({}, 503);
        }
        if (url.endsWith('/api/v1/users/me/profile')) {
          return jsonResponse({
            account: {
              id: 'owner-1',
              email: 'owner@example.com',
              role: 'owner',
              status: 'active',
              email_verified: true,
              created_at: '2026-12-01T00:00:00Z',
              owner_application_status: 'approved',
            },
            profile: {
              full_name: 'Approved Owner',
              phone: null,
              avatar_url: null,
              gender: null,
              preferred_budget_min: null,
              preferred_budget_max: null,
              preferred_areas: [],
              institution_id: null,
            },
          });
        }
        if (url.endsWith('/api/v1/property-categories')) {
          return jsonResponse({ items: [{ id: CATEGORY_ID, name: 'PG' }] });
        }
        if (url.endsWith('/api/v1/locations')) {
          return jsonResponse({
            items: [
              {
                id: LOCATION_ID,
                name: 'Tadong',
                type: 'neighbourhood',
                parent_id: null,
                latitude: 27.318,
                longitude: 88.602,
                aliases: [],
                display_order: 1,
              },
            ],
          });
        }
        if (url.endsWith('/api/v1/amenities')) {
          return jsonResponse({ items: [{ id: AMENITY_WIFI_ID, name: 'Wi-Fi', icon: 'wifi' }] });
        }
        if (url.endsWith(`/api/v1/owner/properties/${PROPERTY_ID}`)) {
          return jsonResponse(completeDraft);
        }
        return jsonResponse({});
      }),
    );

    renderWizardApp(`/owner/properties/${PROPERTY_ID}/edit`);

    expect(
      await screen.findByRole('heading', { name: /Your property is almost ready\./i }),
    ).toBeInTheDocument();

    // Public-style preview shows public area, pricing, amenities, rules, and excludes private address & exact coords
    expect(screen.getAllByText(/Tadong, near ICFAI/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/House 42B Secret Lane/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/27\.3189/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/₹8,500/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Wi-Fi')).toBeInTheDocument();

    // T-22 submission button is enabled for a complete draft
    const submitBtn = screen.getByRole('button', { name: /Submit for review/i });
    expect(submitBtn).toBeEnabled();

    await user.dblClick(submitBtn);
    expect(
      await screen.findByRole('heading', { name: /Submitted for Admin review/i }),
    ).toBeVisible();
    expect(submissions).toBe(1);
    expect(screen.queryByRole('button', { name: /Submit for review/i })).toBeNull();

    expect(screen.getByRole('button', { name: /Edit rooms/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Back$/i })).toBeDisabled();
  });

  it('handles Geoapify failure gracefully with manual-pin fallback and preserves saved amenities on catalog failure', async () => {
    const user = userEvent.setup();
    const draft = makeServerDraft({
      amenity_ids: [AMENITY_WIFI_ID],
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/v1/users/me/profile')) {
          return jsonResponse({
            account: {
              id: 'owner-1',
              email: 'owner@example.com',
              role: 'owner',
              status: 'active',
              email_verified: true,
              created_at: '2026-12-01T00:00:00Z',
              owner_application_status: 'approved',
            },
            profile: {
              full_name: 'Approved Owner',
              phone: null,
              avatar_url: null,
              gender: null,
              preferred_budget_min: null,
              preferred_budget_max: null,
              preferred_areas: [],
              institution_id: null,
            },
          });
        }
        if (url.endsWith('/api/v1/property-categories')) {
          return jsonResponse({ items: [{ id: CATEGORY_ID, name: 'PG' }] });
        }
        if (url.endsWith('/api/v1/locations')) {
          return jsonResponse({
            items: [
              {
                id: LOCATION_ID,
                name: 'Tadong',
                type: 'neighbourhood',
                parent_id: null,
                latitude: null,
                longitude: null,
                aliases: [],
                display_order: 1,
              },
            ],
          });
        }
        if (url.endsWith('/api/v1/amenities')) {
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Catalog unavailable' } },
            500,
          );
        }
        if (url.includes('/api/v1/geo/autocomplete')) {
          return jsonResponse(
            { error: { code: 'GEO_UNAVAILABLE', message: 'Geoapify offline' } },
            503,
          );
        }
        if (url.endsWith(`/api/v1/owner/properties/${PROPERTY_ID}`)) {
          return jsonResponse(draft);
        }
        return jsonResponse({});
      }),
    );

    renderWizardApp(`/owner/properties/${PROPERTY_ID}/edit`);

    expect(
      await screen.findByRole('heading', { name: /Where is your property located\?/i }),
    ).toBeInTheDocument();

    const searchInput = screen.getByRole('combobox', { name: /Search building address/i });
    await act(async () => {
      await user.type(searchInput, 'Tadong');
    });

    expect(
      await screen.findByText(
        /Address search is currently unavailable\. You can enter the address and place the pin manually\./i,
      ),
    ).toBeInTheDocument();

    // Jump to Step 4 Amenities -> catalog fails without wiping saved selections
    await user.click(screen.getByRole('button', { name: /4.*Amenities/i }));
    expect(
      await screen.findByText(/Your previously saved selections \(1\) are preserved\./i),
    ).toBeInTheDocument();
  });
});
