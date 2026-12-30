import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, clearCsrfToken } from '../../lib/api-client';
import { loginApi, type UserResponse } from '../../lib/auth-api';
import { AuthProvider } from '../../lib/auth-context';
import { AuthContext, useAuth, type AuthContextValue } from '../../lib/auth-store';
import * as ownerDashboardApi from '../../lib/owner-dashboard-api';
import type { OwnerDashboardResponse } from '../../lib/owner-dashboard-api';
import * as profileApi from '../../lib/profile-api';
import type { OwnProfileResponse } from '../../lib/profile-api';
import { OwnerDashboardPage } from './OwnerDashboardPage';

function makeOwner(id = 'owner-1', status = 'active'): UserResponse {
  return {
    id,
    email: 'owner@example.com',
    role: 'owner',
    status,
    email_verified: true,
    created_at: '2026-12-01T00:00:00Z',
  };
}

function makeProfile(
  userId = 'owner-1',
  applicationStatus: 'approved' | 'submitted' | null = 'approved',
): OwnProfileResponse {
  return {
    account: {
      id: userId,
      email: 'owner@example.com',
      role: 'owner',
      status: 'active',
      email_verified: true,
      created_at: '2026-12-01T00:00:00Z',
      owner_application_status: applicationStatus,
    },
    profile: {
      full_name: 'Owner One',
      phone: '9876543210',
      avatar_url: null,
      gender: null,
      preferred_budget_min: null,
      preferred_budget_max: null,
      preferred_areas: [],
      institution_id: null,
    },
  };
}

function makeDashboard(overrides: Partial<OwnerDashboardResponse> = {}): OwnerDashboardResponse {
  return {
    listing_counts: {
      total: 2,
      draft: 0,
      pending_review: 0,
      changes_requested: 1,
      approved: 1,
      rejected: 0,
      suspended: 0,
      archived: 0,
    },
    pending_visit_requests_count: 3,
    enquiries: {
      supported: false,
      count: null,
      label: 'Enquiries (coming in T-40)',
    },
    stale_threshold_days: 14,
    needs_attention: {
      stale_availability: [
        {
          property_id: 'prop-1',
          property_name: 'Pinecrest PG',
          last_availability_update_at: '2026-12-01T00:00:00Z',
        },
      ],
      pending_visits: [
        {
          property_id: 'prop-1',
          property_name: 'Pinecrest PG',
          pending_count: 3,
        },
      ],
      changes_requested: [
        {
          property_id: 'prop-2',
          property_name: 'Hilltop Hostel',
          review_notes: 'Add clearer entrance photo.',
        },
      ],
    },
    properties: [
      {
        id: 'prop-1',
        name: 'Pinecrest PG',
        slug: 'pinecrest-pg',
        status: 'approved',
        verification_status: 'verified',
        public_address_text: 'Tadong, Gangtok',
        last_availability_update_at: '2026-12-01T00:00:00Z',
        is_availability_stale: true,
        updated_at: '2026-12-01T00:00:00Z',
        total_beds: 4,
        available_beds: 2,
        pending_visit_count: 3,
        review_notes: null,
        rejection_reason: null,
        suspension_reason: null,
        rooms: [
          {
            id: 'room-1',
            property_id: 'prop-1',
            sharing_type: 'double',
            monthly_rent: 6500,
            total_beds: 4,
            available_beds: 2,
            is_active: true,
            updated_at: '2026-12-01T00:00:00.000000Z',
          },
        ],
      },
      {
        id: 'prop-2',
        name: 'Hilltop Hostel',
        slug: 'hilltop-hostel',
        status: 'changes_requested',
        verification_status: 'unverified',
        public_address_text: 'Deorali, Gangtok',
        last_availability_update_at: null,
        is_availability_stale: false,
        updated_at: '2026-12-10T00:00:00Z',
        total_beds: 2,
        available_beds: 0,
        pending_visit_count: 0,
        review_notes: 'Add clearer entrance photo.',
        rejection_reason: null,
        suspension_reason: null,
        rooms: [
          {
            id: 'room-2',
            property_id: 'prop-2',
            sharing_type: 'single',
            monthly_rent: 9000,
            total_beds: 2,
            available_beds: 0,
            is_active: true,
            updated_at: '2026-12-10T00:00:00.000000Z',
          },
        ],
      },
    ],
    total_properties: 2,
    limit: 20,
    offset: 0,
    ...overrides,
  };
}

function renderDashboard(
  authOverrides: Partial<AuthContextValue> = {},
  initialFocus: 'overview' | 'availability' = 'availability',
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const authValue: AuthContextValue = {
    status: 'authenticated',
    user: makeOwner(),
    profile: null,
    adminMfaVerified: false,
    sessionExpired: false,
    authDisabled: false,
    errorMessage: null,
    refreshSession: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    clearExpiredNotice: vi.fn(),
    ...authOverrides,
  };
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter>
            <OwnerDashboardPage initialFocus={initialFocus} />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    ),
  };
}

describe('OwnerDashboardPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders focused availability metrics, stale jump bar, and property cards', async () => {
    vi.spyOn(profileApi, 'getMyProfileApi').mockResolvedValue(makeProfile());
    vi.spyOn(ownerDashboardApi, 'getOwnerDashboard').mockResolvedValue(makeDashboard());

    renderDashboard();

    expect((await screen.findAllByText('Pinecrest PG')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Total beds')).toBeInTheDocument();
    expect(screen.getAllByText('Open beds').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Full rooms')).toBeInTheDocument();
    expect(screen.getAllByText('Needs check').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('link', { name: 'Update beds for Pinecrest PG' })).toBeInTheDocument();
    expect(screen.getByText('Currently full')).toBeInTheDocument();
    expect(screen.queryByText('Pending visits')).not.toBeInTheDocument();
    expect(screen.queryByText('Changes requested: Hilltop Hostel')).not.toBeInTheDocument();
    expect(screen.queryByText('Analytics summary')).not.toBeInTheDocument();
  });

  it('renders empty state when owner has zero listings', async () => {
    vi.spyOn(profileApi, 'getMyProfileApi').mockResolvedValue(makeProfile());
    vi.spyOn(ownerDashboardApi, 'getOwnerDashboard').mockResolvedValue(
      makeDashboard({
        listing_counts: {
          total: 0,
          draft: 0,
          pending_review: 0,
          changes_requested: 0,
          approved: 0,
          rejected: 0,
          suspended: 0,
          archived: 0,
        },
        pending_visit_requests_count: 0,
        needs_attention: {
          stale_availability: [],
          pending_visits: [],
          changes_requested: [],
        },
        properties: [],
        total_properties: 0,
      }),
    );

    renderDashboard();

    expect(await screen.findByText('No listings yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Create your first property/i })).toHaveAttribute(
      'href',
      '/owner/properties/new',
    );
  });

  it('supports two-tap availability update and distinguishes unsaved vs saved values', async () => {
    const user = userEvent.setup();
    vi.spyOn(profileApi, 'getMyProfileApi').mockResolvedValue(makeProfile());
    vi.spyOn(ownerDashboardApi, 'getOwnerDashboard').mockResolvedValue(makeDashboard());
    const updateSpy = vi.spyOn(ownerDashboardApi, 'updateRoomAvailability').mockResolvedValue({
      room: {
        id: 'room-1',
        property_id: 'prop-1',
        sharing_type: 'double',
        description: null,
        monthly_rent: 6500,
        security_deposit: 6500,
        additional_charges: null,
        total_beds: 4,
        available_beds: 1,
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-19T05:00:00.000000Z',
      },
      property_id: 'prop-1',
      last_availability_update_at: '2026-12-19T05:00:00.000000Z',
      is_availability_stale: false,
    });

    renderDashboard();

    await screen.findAllByText('Pinecrest PG');
    await user.click(
      screen.getByRole('button', {
        name: 'Decrease available beds for Pinecrest PG Double sharing',
      }),
    );
    expect(screen.getByText('Unsaved: 2 → 1')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Save available beds for Pinecrest PG Double sharing' }),
    );

    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith('room-1', {
        available_beds: 1,
        expected_updated_at: '2026-12-01T00:00:00.000000Z',
      }),
    );
  });

  it('shows conflict banner and requires refresh on 409 STALE_AVAILABILITY_STATE', async () => {
    const user = userEvent.setup();
    vi.spyOn(profileApi, 'getMyProfileApi').mockResolvedValue(makeProfile());
    vi.spyOn(ownerDashboardApi, 'getOwnerDashboard').mockResolvedValue(makeDashboard());
    vi.spyOn(ownerDashboardApi, 'updateRoomAvailability').mockRejectedValue(
      new ApiError(
        409,
        'STALE_AVAILABILITY_STATE',
        'Room availability was updated elsewhere. Refresh and try again.',
        {},
        'req-409',
      ),
    );

    renderDashboard();

    await screen.findAllByText('Pinecrest PG');
    await user.click(
      screen.getByRole('button', {
        name: 'Confirm availability still accurate for Pinecrest PG Double sharing',
      }),
    );

    expect(
      await screen.findByText('Room availability was updated elsewhere. Refresh and try again.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Refresh availability for Pinecrest PG Double sharing',
      }),
    ).toBeInTheDocument();
  });

  it('gates unapproved owners to host application', async () => {
    vi.spyOn(profileApi, 'getMyProfileApi').mockResolvedValue(makeProfile('owner-1', 'submitted'));
    const dashSpy = vi.spyOn(ownerDashboardApi, 'getOwnerDashboard');

    renderDashboard();

    expect(
      await screen.findByText('Host verification required before managing listings'),
    ).toBeInTheDocument();
    expect(dashSpy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------------------------
// The real AuthProvider, query client and API client over a controllable server. The server
// keeps room state like the API does (a write needs the current token and advances it), and any
// PATCH can be held and answered later.
describe('OwnerDashboardPage over the real session and API clients', () => {
  const OWNER = makeOwner('11111111-1111-4111-8111-111111111111');
  const ROOM = 'room-1';
  const LABEL = 'Pinecrest PG Double sharing';
  const V1 = '2026-12-01T00:00:00.000001Z';

  interface Write {
    body: unknown;
    respond: (response: Response) => Promise<void>;
    /** Applies the write on the server and returns its success response. */
    commit: () => Response;
  }
  let sessionUser: UserResponse | null;
  let approval: 'approved' | 'submitted';
  let room: { beds: number; version: string };
  let writes: Write[];
  let dashboardReads: string[];
  let dashboardDown: boolean;
  /** Overrides one dashboard read; return undefined to answer it normally. */
  let onDashboardRead: (query: URLSearchParams) => Promise<Response> | Response | undefined;
  let sessionDown: boolean;
  let sessionReads: number;
  let profileReads: number;
  let onPage: boolean;
  let client: QueryClient;
  let versions: number;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  const apiError = (status: number, code: string, message = code) =>
    json({ error: { code, message, fields: {} } }, status);
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)));

  function dashboardBody(propertyId: string | null): OwnerDashboardResponse {
    const base = makeDashboard();
    const first = base.properties[0]!;
    const target = {
      ...first,
      available_beds: room.beds,
      rooms: [{ ...first.rooms[0]!, available_beds: room.beds, updated_at: room.version }],
    };
    const others = base.properties.slice(1);
    const properties = propertyId
      ? [target, ...others].filter((p) => p.id === propertyId)
      : onPage
        ? [target, ...others]
        : others;
    return {
      ...base,
      listing_counts: {
        total: 28,
        approved: 7,
        pending_review: 6,
        changes_requested: 5,
        draft: 4,
        rejected: 3,
        suspended: 2,
        archived: 1,
      },
      properties,
      total_properties: propertyId ? properties.length : 28,
    };
  }

  function commitWrite(body: unknown): Response {
    const payload = body as { available_beds?: number; expected_updated_at?: string };
    // Like FastAPI: a JSON string is not the expected object.
    if (typeof payload !== 'object' || typeof payload.available_beds !== 'number')
      return apiError(422, 'VALIDATION_ERROR');
    if (payload.expected_updated_at !== room.version)
      return apiError(409, 'STALE_AVAILABILITY_STATE', 'Updated elsewhere. Refresh and try again.');
    versions += 1;
    room = {
      beds: payload.available_beds,
      version: `2026-12-19T05:00:00.${String(versions).padStart(6, '0')}Z`,
    };
    return json({
      room: {
        ...makeDashboard().properties[0]!.rooms[0]!,
        description: null,
        security_deposit: 0,
        additional_charges: null,
        available_beds: room.beds,
        created_at: V1,
        updated_at: room.version,
      },
      property_id: 'prop-1',
      last_availability_update_at: room.version,
      is_availability_stale: false,
    });
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    clearCsrfToken();
    sessionUser = OWNER;
    approval = 'approved';
    room = { beds: 2, version: V1 };
    writes = [];
    dashboardReads = [];
    dashboardDown = false;
    onDashboardRead = () => undefined;
    sessionDown = false;
    sessionReads = 0;
    profileReads = 0;
    onPage = true;
    versions = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const raw =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const url = new URL(raw, 'http://localhost');
      const path = url.pathname.replace('/api/v1', '');
      if (!onlineManager.isOnline()) return Promise.reject(new TypeError('Failed to fetch'));
      if (path === '/auth/csrf') return Promise.resolve(json({ token: 'sess.t23' }));
      if (path === '/auth/me') {
        sessionReads += 1;
        if (sessionDown) return Promise.reject(new TypeError('Failed to fetch'));
        return Promise.resolve(
          sessionUser ? json({ user: sessionUser, profile: null }) : apiError(401, 'UNAUTHORIZED'),
        );
      }
      if (path === '/auth/logout') return Promise.resolve(json({ status: 'ok' }));
      if (path === '/auth/login') return Promise.resolve(json({ user: sessionUser }));
      if (path === '/users/me/profile') {
        profileReads += 1;
        return Promise.resolve(json(makeProfile(sessionUser?.id ?? OWNER.id, approval)));
      }
      if (path === '/owner/dashboard') {
        dashboardReads.push(url.search);
        const override = onDashboardRead(url.searchParams);
        if (override) return Promise.resolve(override);
        return Promise.resolve(
          dashboardDown
            ? apiError(503, 'UNAVAILABLE')
            : json(dashboardBody(url.searchParams.get('property_id'))),
        );
      }
      if (path === '/owner/analytics') return Promise.resolve(apiError(503, 'UNAVAILABLE'));
      if (path === `/owner/rooms/${ROOM}/availability` && init?.method === 'PATCH') {
        const body: unknown = JSON.parse(String(init.body));
        return new Promise<Response>((resolve) => {
          writes.push({
            body,
            commit: () => commitWrite(body),
            respond: async (response) => {
              await act(async () => {
                resolve(response);
                await Promise.resolve();
              });
            },
          });
        });
      }
      return Promise.resolve(apiError(404, 'NOT_FOUND'));
    });
  });

  afterEach(async () => {
    onlineManager.setOnline(true);
    cleanup();
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.restoreAllMocks();
  });

  function Session() {
    const auth = useAuth();
    const navigate = useNavigate();
    return (
      <>
        <button type="button" onClick={() => void navigate('/elsewhere')}>
          Leave page
        </button>
        <button type="button" onClick={() => void navigate(-1)}>
          Return to page
        </button>
        <p data-testid="auth-status">{auth.status}</p>
        <button type="button" onClick={() => void auth.logout()}>
          Sign out now
        </button>
        <button
          type="button"
          onClick={() =>
            void loginApi({ email: OWNER.email, password: 'synthetic-only' }).catch(() => {})
          }
        >
          Sign in now
        </button>
        <Link to="/owner/availability">Availability link</Link>
      </>
    );
  }

  function renderApp(path = '/owner/availability') {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } },
    });
    return render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <Session />
            <Routes>
              <Route path="/elsewhere" element={null} />
              <Route path="/owner" element={<OwnerDashboardPage />} />
              <Route
                path="/owner/availability"
                element={<OwnerDashboardPage initialFocus="availability" />}
              />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );
  }

  const button = (name: string) => screen.getByRole('button', { name });
  const decrease = () => button(`Decrease available beds for ${LABEL}`);
  const save = () => button(`Save available beds for ${LABEL}`);
  const refresh = () => screen.getByRole('button', { name: /^Refresh/ });
  const editor = () => screen.getByTestId(`room-availability-${ROOM}`);
  const announced = () =>
    screen
      .getAllByRole('status')
      .map((region) => region.textContent)
      .join('|');

  async function tapSave(u: ReturnType<typeof userEvent.setup>) {
    await u.click(decrease());
    await u.click(save());
    await waitFor(() => expect(writes).toHaveLength(1));
  }
  const expectStatus = (status: string) =>
    waitFor(() => expect(screen.getByTestId('auth-status')).toHaveTextContent(status));

  it('sends one JSON object and keeps and announces the saved result across refetches', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    expect(writes[0]!.body).toEqual({ available_beds: 1, expected_updated_at: V1 });
    const reads = dashboardReads.length;
    await writes[0]!.respond(writes[0]!.commit());

    // The room's timestamp has changed and the dashboard has been read again.
    await waitFor(() => expect(dashboardReads.length).toBeGreaterThan(reads));
    await settle();
    expect(within(editor()).getByText('Saved: 1 of 4 beds available')).toBeVisible();
    expect(within(editor()).getByText('1 of 4 beds available')).toBeVisible();
    expect(announced()).toContain('Saved: 1 of 4 beds available');

    // The next save uses the new token, and replaces the old feedback with its own.
    await u.click(button(`Mark ${LABEL} as full`));
    await u.click(save());
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]!.body).toEqual({ available_beds: 0, expected_updated_at: room.version });
    expect(announced()).not.toContain('Saved:');
    await writes[1]!.respond(writes[1]!.commit());
    await settle();
    expect(within(editor()).getByText('Saved: Currently full (0 beds)')).toBeVisible();
    expect(announced()).toContain('Saved: Currently full (0 beds)');
    expect(writes).toHaveLength(2);
  });

  it('keeps saved feedback when the editor itself is remounted', async () => {
    const u = userEvent.setup();
    onPage = false;
    renderApp('/owner/availability?property=prop-1');
    await screen.findByTestId(`room-availability-${ROOM}`);
    const before = editor();
    await tapSave(u);
    onPage = true; // the refetch after saving now lists this property on the page itself
    await writes[0]!.respond(writes[0]!.commit());
    await waitFor(() => expect(editor()).not.toBe(before));
    await settle();
    expect(within(editor()).getByText('Saved: 1 of 4 beds available')).toBeVisible();
    expect(announced()).toContain('Saved: 1 of 4 beds available');
  });

  it.each([
    ['server error', () => apiError(500, 'INTERNAL_SERVER_ERROR')],
    ['unreadable response', () => new Response('<html>', { status: 200 })],
  ])('recovers from an uncertain %s through refresh, then saves', async (_label, failure) => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    await writes[0]!.respond(failure()); // the write was never applied
    expect(await screen.findByText(/Could not confirm whether the update saved/)).toBeVisible();
    expect(decrease()).toBeDisabled();
    expect(save()).toBeDisabled();

    // Recovery fails: the lock stays and nothing is resent.
    dashboardDown = true;
    await u.click(refresh());
    expect(await screen.findByText(/latest state could not be loaded/)).toBeVisible();
    expect(save()).toBeDisabled();
    expect(writes).toHaveLength(1);

    // Recovery succeeds although the room's version is unchanged: editing resumes with the draft.
    dashboardDown = false;
    const reads = dashboardReads.length;
    await u.click(refresh());
    await waitFor(() => expect(save()).toBeEnabled());
    expect(dashboardReads.length).toBeGreaterThan(reads);
    expect(room.version).toBe(V1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Unsaved: 2 → 1')).toBeVisible();
    expect(writes).toHaveLength(1);

    await u.click(save());
    await waitFor(() => expect(writes).toHaveLength(2));
    await writes[1]!.respond(writes[1]!.commit());
    await settle();
    expect(within(editor()).getByText('Saved: 1 of 4 beds available')).toBeVisible();
    expect(room.beds).toBe(1);
  });

  it('treats a client timeout as uncertain and locks until refreshed', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    vi.spyOn(ownerDashboardApi, 'updateRoomAvailability').mockRejectedValueOnce(
      new ApiError(0, 'TIMEOUT', 'The server is taking longer than expected. Please try again.'),
    );
    await u.click(decrease());
    await u.click(save());
    expect(await screen.findByText(/Could not confirm whether the update saved/)).toBeVisible();
    expect(save()).toBeDisabled();
    expect(refresh()).toBeEnabled();
  });

  it('loads the newer server value after a conflict and then saves with its token', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    room = { beds: 4, version: '2026-12-18T00:00:00.000000Z' }; // changed on another device
    await tapSave(u);
    await writes[0]!.respond(writes[0]!.commit());
    expect(await screen.findByText(/Updated elsewhere/)).toBeVisible();
    await u.click(refresh());
    expect(await within(editor()).findByText('4 of 4 beds available')).toBeVisible();
    expect(screen.queryByText(/Unsaved:/)).not.toBeInTheDocument();
    await u.click(button(`Confirm availability still accurate for ${LABEL}`));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]!.body).toEqual({
      available_beds: 4,
      expected_updated_at: '2026-12-18T00:00:00.000000Z',
    });
  });

  it('never sends an offline change later, when the connection returns', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await u.click(decrease());
    act(() => onlineManager.setOnline(false));
    await u.click(save());
    await settle();
    expect(writes).toHaveLength(0);
    act(() => onlineManager.setOnline(true));
    await settle();
    expect(writes).toHaveLength(0);
    expect(
      client
        .getMutationCache()
        .getAll()
        .some((m) => m.state.isPaused),
    ).toBe(false);
    expect(screen.getByText(/You’re offline, so nothing was sent/)).toBeVisible();

    // The draft is kept; only another explicit tap sends it.
    expect(screen.getByText('Unsaved: 2 → 1')).toBeVisible();
    await u.click(save());
    await waitFor(() => expect(writes).toHaveLength(1));
  });

  it('does not queue a write when the connection drops unnoticed, and reconciles by refetch', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await u.click(decrease());
    const request = vi.mocked(globalThis.fetch).getMockImplementation()!;
    let attempts = 0;
    vi.mocked(globalThis.fetch).mockImplementation((input, init) => {
      if (init?.method !== 'PATCH') return request(input, init);
      attempts += 1;
      return Promise.reject(new TypeError('Failed to fetch'));
    });
    await u.click(save());
    expect(await screen.findByText(/Could not confirm whether the update saved/)).toBeVisible();
    act(() => onlineManager.setOnline(false));
    await u.click(refresh());
    expect(await screen.findByText(/latest state could not be loaded/)).toBeVisible();
    act(() => onlineManager.setOnline(true));
    await settle();
    expect(attempts).toBe(1);
    expect(save()).toBeDisabled();
    await u.click(refresh());
    await waitFor(() => expect(save()).toBeEnabled());
    expect(attempts).toBe(1);
  });

  // A late answer from an ended authorization must change nothing the new session shows.
  async function expectLateAnswerIgnored(answer: Response) {
    const reads = dashboardReads.length;
    const shown = editor().textContent;
    await writes[0]!.respond(answer);
    await settle();
    expect(editor().textContent).toBe(shown);
    expect(announced()).not.toContain('Saved:');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(dashboardReads).toHaveLength(reads);
    expect(writes).toHaveLength(1);
  }

  it.each(['success', 'failure'])(
    'ignores a late %s after signing back in to the same account',
    async (kind) => {
      const u = userEvent.setup();
      renderApp();
      await screen.findByTestId(`room-availability-${ROOM}`);
      await tapSave(u);
      sessionUser = null;
      await u.click(button('Sign out now'));
      await expectStatus('guest');
      sessionUser = OWNER;
      await u.click(button('Sign in now'));
      await expectStatus('authenticated');
      await screen.findByTestId(`room-availability-${ROOM}`);
      await settle();
      await expectLateAnswerIgnored(
        kind === 'success' ? writes[0]!.commit() : apiError(500, 'INTERNAL_SERVER_ERROR'),
      );
    },
  );

  it('ignores a late answer while signed out and after another tab changes the session', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    const reads = dashboardReads.length;
    const otherTab = new BroadcastChannel('dormiostay-session');
    otherTab.postMessage('/auth/login');
    otherTab.close();
    await waitFor(() => expect(dashboardReads.length).toBeGreaterThan(reads));
    await expectStatus('authenticated');
    await screen.findByTestId(`room-availability-${ROOM}`);
    await settle();
    await expectLateAnswerIgnored(writes[0]!.commit());

    sessionUser = null;
    await u.click(button('Sign out now'));
    await expectStatus('guest');
    expect(screen.queryByTestId(`room-availability-${ROOM}`)).not.toBeInTheDocument();
    expect(client.getQueryData(['owner', OWNER.id, 'dashboard', 20, 0])).toBeUndefined();
  });

  it('does not restore private data when an answer arrives after sign-out', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    sessionUser = null;
    await u.click(button('Sign out now'));
    await expectStatus('guest');
    const reads = dashboardReads.length;
    await writes[0]!.respond(writes[0]!.commit());
    await settle();
    expect(dashboardReads).toHaveLength(reads);
    expect(client.getQueryCache().findAll({ queryKey: ['owner'] })).toHaveLength(0);
  });

  it('ignores a late answer once host approval has been withdrawn', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    approval = 'submitted';
    await act(async () => client.refetchQueries({ queryKey: ['owner', OWNER.id, 'profile'] }));
    expect(
      await screen.findByText('Host verification required before managing listings'),
    ).toBeVisible();
    const reads = dashboardReads.length;
    await writes[0]!.respond(writes[0]!.commit());
    await settle();
    expect(announced()).not.toContain('Saved:');
    expect(dashboardReads).toHaveLength(reads);
  });

  it('ends the session view when a save is refused as signed out', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    sessionUser = null;
    await writes[0]!.respond(apiError(401, 'SESSION_REVOKED'));
    await expectStatus('expired');
    expect(screen.queryByText('Pinecrest PG')).not.toBeInTheDocument();
  });

  it('re-reads the dashboard when the page is opened again', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    const reads = dashboardReads.length;
    const answer = writes[0]!.commit();
    act(() => button('Leave page').click());
    act(() => button('Return to page').click());
    await waitFor(() => expect(dashboardReads.length).toBeGreaterThan(reads));
    expect(await within(editor()).findByText('1 of 4 beds available')).toBeVisible();
    await writes[0]!.respond(answer);
    expect(await within(editor()).findByText('Saved: 1 of 4 beds available')).toBeVisible();
    expect(decrease()).toBeEnabled();
  });

  // --- R-1: outstanding and uncertain writes outlive a remount of the same session ---

  /** Leaving the page and coming back in an unchanged session. */
  async function remountPage() {
    const before = editor();
    act(() => button('Leave page').click());
    expect(screen.queryByTestId(`room-availability-${ROOM}`)).not.toBeInTheDocument();
    act(() => button('Return to page').click());
    await screen.findByTestId(`room-availability-${ROOM}`);
    expect(editor()).not.toBe(before);
    await settle();
  }
  /** Every control that could change or send beds is disabled, and tapping sends nothing. */
  async function expectLocked(u: ReturnType<typeof userEvent.setup>) {
    const sent = writes.length;
    const controls = within(editor())
      .getAllByRole('button')
      .filter((control) => !/^Refresh/.test(control.getAttribute('aria-label') ?? ''));
    expect(controls.length).toBeGreaterThanOrEqual(3);
    for (const control of controls) {
      expect(control).toBeDisabled();
      await u.click(control);
    }
    expect(writes).toHaveLength(sent);
  }
  function deferred() {
    let resolve!: (response: Response) => void;
    const promise = new Promise<Response>((r) => {
      resolve = r;
    });
    return {
      promise,
      respond: (response: Response) =>
        act(async () => {
          resolve(response);
          await Promise.resolve();
        }),
    };
  }

  it('keeps an in-flight write locked across a remount until its late commit arrives', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    const reads = dashboardReads.length;
    await remountPage();
    // The replacement read has completed with the old value; it must not unlock anything.
    expect(dashboardReads.length).toBe(reads + 1);
    expect(within(editor()).getByText('2 of 4 beds available')).toBeVisible();
    expect(within(editor()).getByText('Unsaved: 2 → 1')).toBeVisible();
    await expectLocked(u);
    // Nor may another completed read.
    await act(async () => client.refetchQueries({ queryKey: ['owner', OWNER.id, 'dashboard'] }));
    await expectLocked(u);

    await writes[0]!.respond(writes[0]!.commit());
    expect(await within(editor()).findByText('Saved: 1 of 4 beds available')).toBeVisible();
    expect(within(editor()).getByText('1 of 4 beds available')).toBeVisible();
    expect(announced()).toContain('Pinecrest PG. Saved: 1 of 4 beds available');
    await settle();
    expect(writes).toHaveLength(1);

    // Editing works again, with the committed token.
    await u.click(button(`Confirm availability still accurate for ${LABEL}`));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]!.body).toEqual({ available_beds: 1, expected_updated_at: room.version });
  });

  it('does not let a read that began before the write settled unlock or overwrite it', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    const oldRead = deferred();
    const oldBody = dashboardBody(null);
    onDashboardRead = () => oldRead.promise;
    await remountPage();
    // The write fails without a clear result while that read is still travelling.
    await writes[0]!.respond(apiError(500, 'INTERNAL_SERVER_ERROR'));
    expect(await screen.findByText(/Could not confirm whether the update saved/)).toBeVisible();
    await oldRead.respond(json(oldBody));
    await settle();
    expect(screen.getByText(/Could not confirm whether the update saved/)).toBeVisible();
    await expectLocked(u);

    onDashboardRead = () => undefined;
    await u.click(refresh());
    await waitFor(() => expect(save()).toBeEnabled());
    expect(writes).toHaveLength(1);
  });

  it('discards an old read that completes after the write committed', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    const oldRead = deferred();
    const oldBody = dashboardBody(null);
    onDashboardRead = () => oldRead.promise;
    await remountPage();
    onDashboardRead = () => undefined;
    await writes[0]!.respond(writes[0]!.commit());
    await settle();
    await oldRead.respond(json(oldBody));
    await settle();
    expect(within(editor()).getByText('1 of 4 beds available')).toBeVisible();
    expect(within(editor()).getByText('Saved: 1 of 4 beds available')).toBeVisible();
  });

  it.each(['server error', 'timeout'])(
    'keeps an uncertain write (%s) locked through a remount whose read fails',
    async (kind) => {
      const u = userEvent.setup();
      renderApp();
      await screen.findByTestId(`room-availability-${ROOM}`);
      if (kind === 'timeout') {
        vi.spyOn(ownerDashboardApi, 'updateRoomAvailability').mockRejectedValueOnce(
          new ApiError(0, 'TIMEOUT', 'The server is taking longer than expected.'),
        );
        await u.click(decrease());
        await u.click(save());
      } else {
        await tapSave(u);
        await writes[0]!.respond(apiError(500, 'INTERNAL_SERVER_ERROR'));
      }
      expect(await screen.findByText(/Could not confirm whether the update saved/)).toBeVisible();
      const sent = writes.length;

      dashboardDown = true;
      await remountPage();
      expect(screen.getByText(/Could not confirm whether the update saved/)).toBeVisible();
      expect(screen.getByText(/latest state could not be loaded/)).toBeVisible();
      await expectLocked(u);
      await u.click(refresh());
      await settle();
      expect(screen.getByText(/latest state could not be loaded/)).toBeVisible();
      await expectLocked(u);

      // A successful read after settlement unlocks, although the version never changed.
      dashboardDown = false;
      await u.click(refresh());
      await waitFor(() => expect(save()).toBeEnabled());
      expect(room.version).toBe(V1);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(writes).toHaveLength(sent);
      await u.click(save());
      await waitFor(() => expect(writes).toHaveLength(sent + 1));
      expect(writes[sent]!.body).toEqual({ available_beds: 1, expected_updated_at: V1 });
    },
  );

  it('unlocks an uncertain write when the remount itself loads fresh state', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    writes[0]!.commit(); // applied, but the answer was lost
    await writes[0]!.respond(apiError(502, 'BAD_GATEWAY'));
    expect(await screen.findByText(/Could not confirm whether the update saved/)).toBeVisible();
    await remountPage();
    expect(within(editor()).getByText('1 of 4 beds available')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/Unsaved:/)).not.toBeInTheDocument();
    expect(decrease()).toBeEnabled();
    expect(writes).toHaveLength(1);
  });

  it('keeps the lock when the session check itself fails and is retried', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    const before = editor();
    for (const down of [true, false]) {
      sessionDown = down;
      const checks = sessionReads;
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await waitFor(() => expect(sessionReads).toBe(checks + 1));
      await settle();
      await expectStatus('authenticated');
      expect(editor()).toBe(before);
      await expectLocked(u);
    }
    await writes[0]!.respond(writes[0]!.commit());
    expect(await within(editor()).findByText('Saved: 1 of 4 beds available')).toBeVisible();
  });

  it('replaces a first read that is still travelling when the write commits', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    // Without a cached read, the next one has nothing to fall back on.
    act(() => button('Leave page').click());
    client.removeQueries({ queryKey: ['owner', OWNER.id, 'dashboard'] });
    const oldRead = deferred();
    const oldBody = dashboardBody(null);
    const reads = dashboardReads.length;
    onDashboardRead = () => oldRead.promise;
    act(() => button('Return to page').click());
    await waitFor(() => expect(dashboardReads).toHaveLength(reads + 1));
    onDashboardRead = () => undefined;
    await writes[0]!.respond(writes[0]!.commit());
    await settle();
    await oldRead.respond(json(oldBody));
    await settle();
    expect(dashboardReads).toHaveLength(reads + 2);
    expect(within(editor()).getByText('1 of 4 beds available')).toBeVisible();
    expect(decrease()).toBeEnabled();
  });

  it('sends one request for two taps in the same moment', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await u.click(decrease());
    const control = save();
    act(() => {
      control.click();
      control.click();
    });
    await settle();
    expect(writes).toHaveLength(1);
  });

  it('reports a definite rejection that arrives after the remount without locking', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    await remountPage();
    await writes[0]!.respond(apiError(422, 'INVALID_BED_COUNT', 'Choose a valid bed count.'));
    expect(await screen.findByText('Choose a valid bed count.')).toBeVisible();
    expect(save()).toBeEnabled();
  });

  it('locks only the room with the unresolved write', async () => {
    const u = userEvent.setup();
    const first = makeDashboard().properties[0]!;
    onDashboardRead = (query) => {
      const body = dashboardBody(query.get('property_id'));
      body.properties[0]!.rooms.push({
        ...first.rooms[0]!,
        id: 'room-2',
        sharing_type: 'triple',
        total_beds: 6,
        available_beds: 5,
      });
      return json(body);
    };
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    await remountPage();
    await expectLocked(u);
    const other = 'Pinecrest PG Triple sharing';
    await u.click(button(`Decrease available beds for ${other}`));
    expect(button(`Save available beds for ${other}`)).toBeEnabled();
    await writes[0]!.respond(apiError(500, 'INTERNAL_SERVER_ERROR'));
    await settle();
    await expectLocked(u);
    // The other room's draft and controls are untouched.
    expect(screen.getByText('Unsaved: 5 → 4')).toBeVisible();
    expect(button(`Save available beds for ${other}`)).toBeEnabled();
  });

  it('starts clean after signing back in, whatever the old write had locked', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    await writes[0]!.respond(apiError(500, 'INTERNAL_SERVER_ERROR'));
    expect(await screen.findByText(/Could not confirm whether the update saved/)).toBeVisible();
    sessionUser = null;
    await u.click(button('Sign out now'));
    await expectStatus('guest');
    sessionUser = OWNER;
    await u.click(button('Sign in now'));
    await expectStatus('authenticated');
    await screen.findByTestId(`room-availability-${ROOM}`);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(decrease()).toBeEnabled();
  });

  it('never carries a write over to another account', async () => {
    const u = userEvent.setup();
    const OTHER = makeOwner('22222222-2222-4222-8222-222222222222');
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    await tapSave(u);
    // The cookie now belongs to someone else; only the focus check finds out.
    sessionUser = OTHER;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() =>
      expect(client.getQueryData(['owner', OTHER.id, 'dashboard', 20, 0])).toBeDefined(),
    );
    await settle();
    expect(decrease()).toBeEnabled();
    await expectLateAnswerIgnored(apiError(500, 'INTERNAL_SERVER_ERROR'));
    expect(client.getQueryCache().findAll({ queryKey: ['owner', OWNER.id] })).toHaveLength(0);
  });

  // --- R-2: a refusal of either dashboard read hides everything protected ---

  async function openSelected() {
    onPage = false;
    renderApp('/owner/availability?property=prop-1');
    await screen.findByTestId(`room-availability-${ROOM}`);
    await settle();
  }
  function expectConcealed() {
    expect(screen.queryByTestId(`room-availability-${ROOM}`)).not.toBeInTheDocument();
    expect(screen.queryByText('Pinecrest PG')).not.toBeInTheDocument();
    expect(screen.queryByText('Hilltop Hostel')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /available beds|as full|accurate/ })).toBeNull();
  }
  const refetchDashboard = () =>
    act(async () => client.refetchQueries({ queryKey: ['owner', OWNER.id, 'dashboard'] }));

  it.each([
    [403, 'OWNER_NOT_APPROVED', 'selected'],
    [403, 'FORBIDDEN_ROLE', 'selected'],
    [401, 'SESSION_REVOKED', 'selected'],
    [403, 'OWNER_NOT_APPROVED', 'primary'],
    [401, 'SESSION_REVOKED', 'primary'],
  ])('conceals cached listings after %i %s on the %s read', async (status, code, which) => {
    await openSelected();
    const before = { session: sessionReads, profile: profileReads };
    onDashboardRead = (query) =>
      query.has('property_id') === (which === 'selected') ? apiError(status, code) : undefined;
    await refetchDashboard();
    await waitFor(expectConcealed);
    await settle();
    await settle();
    expectConcealed();
    const reads = dashboardReads.length;

    // What was refused is checked again exactly once, and the refused reads are not repeated.
    const approvalCheck = code === 'OWNER_NOT_APPROVED';
    expect(profileReads - before.profile).toBe(approvalCheck ? 1 : 0);
    expect(sessionReads - before.session).toBe(approvalCheck ? 0 : 1);
    await settle();
    expect(dashboardReads).toHaveLength(reads);
    expect(
      client
        .getQueryCache()
        .findAll({ queryKey: ['owner', OWNER.id, 'dashboard'] })
        .filter((query) => query.state.data !== undefined),
    ).toHaveLength(0);
  });

  it('keeps late reads and writes from restoring refused content', async () => {
    const u = userEvent.setup();
    await openSelected();
    await tapSave(u);
    const latePrimary = deferred();
    const primaryBody = dashboardBody(null);
    onDashboardRead = (query) =>
      query.has('property_id') ? apiError(403, 'OWNER_NOT_APPROVED') : latePrimary.promise;
    void act(() => {
      void client.refetchQueries({ queryKey: ['owner', OWNER.id, 'dashboard'] });
    });
    await waitFor(expectConcealed);
    const reads = dashboardReads.length;
    await latePrimary.respond(json(primaryBody));
    await writes[0]!.respond(writes[0]!.commit());
    await settle();
    expectConcealed();
    expect(announced()).not.toContain('Saved:');
    expect(dashboardReads).toHaveLength(reads);
    expect(writes).toHaveLength(1);
  });

  it('conceals listings when the save itself is refused', async () => {
    const u = userEvent.setup();
    await openSelected();
    await tapSave(u);
    approval = 'submitted';
    await writes[0]!.respond(apiError(403, 'OWNER_NOT_APPROVED'));
    await waitFor(expectConcealed);
    expect(
      await screen.findByText('Host verification required before managing listings'),
    ).toBeVisible();
  });

  it('keeps listings and the editor for a request-level CSRF refusal', async () => {
    const u = userEvent.setup();
    await openSelected();
    await tapSave(u);
    await writes[0]!.respond(apiError(403, 'CSRF_TOKEN_EXPIRED', 'Please try again.'));
    expect(await screen.findByText('Please try again.')).toBeVisible();
    expect(save()).toBeEnabled();
  });

  it('keeps the selected listing through a transient failure of its read', async () => {
    await openSelected();
    onDashboardRead = (query) =>
      query.has('property_id') ? Promise.reject(new TypeError('Failed to fetch')) : undefined;
    await refetchDashboard();
    expect(await screen.findByText(/Couldn’t refresh your dashboard/)).toBeVisible();
    expect(screen.getByText('Pinecrest PG')).toBeVisible();
    expect(decrease()).toBeEnabled();
  });

  it('loads the listing again when access is retried after a refusal', async () => {
    const u = userEvent.setup();
    await openSelected();
    onDashboardRead = (query) =>
      query.has('property_id') ? apiError(403, 'FORBIDDEN_ROLE') : undefined;
    await refetchDashboard();
    await waitFor(expectConcealed);
    onDashboardRead = () => undefined;
    await u.click(await screen.findByRole('button', { name: /try again|retry/i }));
    await screen.findByTestId(`room-availability-${ROOM}`);
    expect(decrease()).toBeEnabled();
  });

  it('shows the same account its listing again after a refusal and a new sign-in', async () => {
    const u = userEvent.setup();
    await openSelected();
    onDashboardRead = (query) =>
      query.has('property_id') ? apiError(401, 'SESSION_REVOKED') : undefined;
    sessionUser = null;
    await refetchDashboard();
    await expectStatus('expired');
    expectConcealed();
    sessionUser = OWNER;
    onDashboardRead = () => undefined;
    await u.click(button('Sign in now'));
    await expectStatus('authenticated');
    await screen.findByTestId(`room-availability-${ROOM}`);
    expect(decrease()).toBeEnabled();
  });

  it('focuses the availability section on a cold load and on later navigation', async () => {
    const u = userEvent.setup();
    const section = () => screen.getByRole('region', { name: /Your listings & bed availability/ });
    renderApp('/owner/availability');
    await screen.findByTestId(`room-availability-${ROOM}`);
    await waitFor(() => expect(section()).toHaveFocus());
    cleanup();

    renderApp('/owner');
    await screen.findByRole('heading', { name: 'Your properties' });
    // The editors live on the availability page only.
    expect(screen.queryByTestId(`room-availability-${ROOM}`)).not.toBeInTheDocument();
    await u.click(screen.getByRole('link', { name: 'Availability link' }));
    await waitFor(() => expect(section()).toHaveFocus());
    // A refetch must not steal focus back from the control in use.
    decrease().focus();
    await act(async () => client.refetchQueries({ queryKey: ['owner', OWNER.id, 'dashboard'] }));
    expect(decrease()).toHaveFocus();
  });

  it('opens an attention item on this page, or wherever it is paginated', async () => {
    const u = userEvent.setup();
    renderApp();
    await screen.findByTestId(`room-availability-${ROOM}`);
    const card = () => editor().closest('[id^="property-card-"]');
    await u.click(screen.getByRole('link', { name: /Update beds/ }));
    await waitFor(() => expect(card()).toHaveFocus());
    expect(dashboardReads.some((q) => q.includes('property_id'))).toBe(false);
    cleanup();

    onPage = false;
    renderApp();
    await screen.findAllByText('Hilltop Hostel');
    expect(screen.queryByTestId(`room-availability-${ROOM}`)).not.toBeInTheDocument();
    await u.click(screen.getByRole('link', { name: /Update beds/ }));
    await screen.findByTestId(`room-availability-${ROOM}`);
    await waitFor(() => expect(card()).toHaveFocus());
    expect(card()).toHaveAttribute('id', 'property-card-prop-1');
    expect(dashboardReads.at(-1)).toContain('property_id=prop-1');
    // The opened listing is fully editable.
    await tapSave(u);
    await writes[0]!.respond(writes[0]!.commit());
    await settle();
    expect(within(editor()).getByText('Saved: 1 of 4 beds available')).toBeVisible();
    await u.click(screen.getByRole('link', { name: 'Close selected listing' }));
    await waitFor(() => expect(screen.queryByText('Pinecrest PG')).not.toBeInTheDocument());
  });

  it('says so when a selected listing is not one of the owner’s', async () => {
    renderApp('/owner/availability?property=prop-unknown');
    expect(
      await screen.findByText('The selected listing was not found among your listings.'),
    ).toBeVisible();
  });
});
