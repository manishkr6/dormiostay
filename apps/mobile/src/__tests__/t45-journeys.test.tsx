/**
 * T-45 journeys across features. The whole app runs: every screen file, the real router, guards,
 * providers, API client and secure session store. Only the native modules and `fetch` are stand-ins,
 * so a real keychain, gestures, safe areas and screen readers still need the live device pass.
 */
import { AppState, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { onlineManager, timeoutManager } from '@tanstack/react-query';
import '../test-support/query-notifications';
import * as Sentry from '@sentry/react-native';
import { ExpoRoot, router } from 'expo-router';
import { getMockContext } from 'expo-router/testing-library';
import { clearWizardSessionStore } from '../lib/owner-wizard-session';
import { initTelemetry } from '../lib/telemetry';

const UPLOAD_ORIGIN = 'https://t45.r2.cloudflarestorage.com';

// Closing the app leaves the query library's five-minute cache timers; they must not hold up Jest.
timeoutManager.setTimeoutProvider({
  setTimeout: (callback, delay) => {
    const timer = setTimeout(callback, delay);
    (timer as unknown as NodeJS.Timeout).unref();
    return timer;
  },
  clearTimeout: (timer) => clearTimeout(timer as never),
  setInterval: (callback, delay) => setInterval(callback, delay),
  clearInterval: (timer) => clearInterval(timer as never),
});

// Published as untransformed ES modules; expo-router only re-exports it, and no screen uses it.
jest.mock('standard-navigation', () => ({}));
jest.mock('@sentry/react-native', () => ({ init: jest.fn() }));
jest.mock('../components/LaunchIntroOverlay', () => ({
  LaunchIntroOverlay: () => null,
}));
jest.mock('../lib/config', () => ({
  ...jest.requireActual('../lib/config'),
  configuredApiBase: () => 'https://api.dormiostay.test/api/v1',
}));
jest.mock('expo/fetch', () => ({
  fetch: (url: string, init: RequestInit) => mockFetch(url, init),
}));

const mockKeychain = new Map<string, string>();
let mockKeychainFails = false;
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  isAvailableAsync: async () => true,
  getItemAsync: async (key: string) => mockKeychain.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    if (mockKeychainFails) throw new Error('Keychain write failed');
    mockKeychain.set(key, value);
  },
  deleteItemAsync: async (key: string) => void mockKeychain.delete(key),
}));

const mockFiles = new Set<string>();
const mockPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  File: class {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('');
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    get size() {
      return mockPdf.byteLength;
    }
    create() {
      mockFiles.add(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    async bytes() {
      return mockPdf;
    }
  },
}));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () => {
    const uri = 'file:///cache/DocumentPicker/proof.pdf';
    mockFiles.add(uri);
    return { canceled: false, assets: [{ uri, mimeType: 'application/pdf', size: 8 }] };
  },
}));

/** Android's photo picker covers the app: the photo arrives before the app is active again. */
let mockPickPhoto: () => Promise<unknown>;
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: () => mockPickPhoto() }));

// ---------------------------------------------------------------------------------------------
// Server

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = '2026-12-23T06:00:00.000000Z';
const LATER = '2026-12-23T07:00:00.000000Z';
const PASSWORD = 'synthetic-only-Pass#1';
const PROPERTY = id(1);
const ROOM = id(2);
const CATEGORY = id(3);
const person = (n: number, role: 'tenant' | 'owner') => ({
  id: id(n),
  email: `${role}-${n}@example.test`,
  role,
  status: 'active',
  email_verified: true,
  created_at: NOW,
});
const STUDENT = person(11, 'tenant');
const STUDENT_2 = person(12, 'tenant');
const OWNER = person(13, 'owner');
type Person = typeof STUDENT;

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: Record<string, unknown>;
  credentials: string | undefined;
}
type Reply = [status: number, body?: unknown];

const room = (available_beds: number, updated_at: string) => ({
  id: ROOM,
  property_id: PROPERTY,
  sharing_type: 'double',
  description: null,
  monthly_rent: 6500,
  security_deposit: 0,
  additional_charges: null,
  total_beds: 4,
  available_beds,
  is_active: true,
  created_at: NOW,
  updated_at,
});
const listing = {
  id: PROPERTY,
  name: 'Hill View PG',
  slug: 'hill-view',
  category_id: CATEGORY,
  category_name: 'PG',
  description: null,
  gender_policy: 'coed',
  food_policy: null,
  visitor_policy: null,
  curfew_time: null,
  smoking_policy: null,
  verification_status: 'verified',
  published_at: NOW,
  last_availability_update_at: NOW,
  updated_at: NOW,
  location: null,
  images: [],
  amenities: [],
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
};
const card = {
  ...listing,
  starting_monthly_rent: 6500,
  matching_available_beds: 2,
  total_available_beds: 2,
  sharing_types: ['double'],
  cover_image: null,
};

class Server {
  sessions = new Map<string, Person>();
  issuedTokens: string[] = [];
  calls: Call[] = [];
  uploads: { headers: Headers; credentials: string | undefined }[] = [];
  offline = false;
  /** While set, session checks wait for it. */
  sessionCheck: Promise<void> | null = null;
  saved = new Map<string, Set<string>>();
  visits: Record<string, unknown>[] = [];
  approval: string | null = null;
  application: Record<string, unknown> | null = null;
  draft: Record<string, unknown> | null = null;
  beds = 2;
  version = NOW;
  private issued = 0;

  /** Exactly the shape of a real session credential: 43 URL-safe characters. */
  issue(user: Person) {
    this.issued += 1;
    const token = `synthetic${String(this.issued).padStart(34, '0')}`;
    this.sessions.set(token, user);
    this.issuedTokens.push(token);
    return token;
  }

  handle(call: Call): Reply {
    const { method, path, body } = call;
    const error = (status: number, code: string): Reply => [
      status,
      { error: { code, message: code, fields: {} } },
    ];
    if (path === '/auth/login') {
      const user = [STUDENT, STUDENT_2, OWNER].find((one) => one.email === body.email);
      if (!user || body.password !== PASSWORD) return error(401, 'INVALID_CREDENTIALS');
      return [200, { token: this.issue(user), user }];
    }
    if (path === '/properties') return [200, { items: [card], total: 1, page: 1, page_size: 12 }];
    if (path === '/properties/hill-view')
      return [200, { ...listing, rooms: [room(this.beds, this.version)], is_preview: false }];
    if (path === '/properties/hill-view/reviews')
      return [
        200,
        {
          summary: {
            review_count: 0,
            rating_avg: null,
            distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
            sub_rating_avgs: { cleanliness: null, food: null, wifi_power: null, safety: null },
          },
          items: [],
          total: 0,
          limit: 5,
          offset: 0,
          viewer_state: {
            can_review: false,
            ineligible_reason: call.headers.get('Authorization') ? 'no_completed_visit' : null,
            my_reviews: [],
            eligible_visits: [],
            is_owner: false,
          },
        },
      ];
    if (path.endsWith('/views')) return [204];
    if (path === '/property-categories') return [200, { items: [{ id: CATEGORY, name: 'PG' }] }];
    if (/^\/(locations|institutions|amenities)$/.test(path)) return [200, { items: [] }];
    if (path === '/homepage')
      return [
        200,
        { hero_title: 'Find a stay', hero_subtitle: 'Near campus', budget_threshold: 8000 },
      ];

    const token = /^Bearer (.+)$/.exec(call.headers.get('Authorization') ?? '')?.[1] ?? '';
    const user = this.sessions.get(token);
    if (!user) return error(401, 'UNAUTHORIZED');
    if (path === '/auth/me') return [200, { user, profile: null }];
    if (path === '/auth/logout') {
      this.sessions.delete(token);
      return [200, { status: 'ok' }];
    }
    if (path.startsWith('/notifications')) return [200, { items: [], total: 0, unread_count: 0 }];
    if (path === '/users/me/profile')
      return [
        200,
        {
          account: { ...user, owner_application_status: this.approval },
          profile: { full_name: 'Synthetic', phone: null, avatar_url: null, preferred_areas: [] },
        },
      ];
    if (path === '/visits' && method === 'GET') {
      const mine = this.visits.filter(
        (visit) => user.role === 'owner' || visit.tenant_id === user.id,
      );
      const status = call.query.get('status');
      const items = mine.filter((visit) => !status || visit.status === status);
      return [200, { items: items.map((visit) => this.seen(visit, user)), total: items.length }];
    }
    if (user.role === 'tenant') return this.student(call, user) ?? error(403, 'FORBIDDEN_ROLE');
    return this.owner(call, user) ?? error(404, 'NOT_FOUND');
  }

  private student({ method, path, body }: Call, user: Person): Reply | undefined {
    const mine = this.saved.get(user.id) ?? new Set<string>();
    this.saved.set(user.id, mine);
    if (path === '/saved') {
      const items = [...mine].map((property_id) => ({
        property_id,
        saved_at: NOW,
        available: true,
        property: card,
      }));
      return [200, { items, total: items.length, limit: 200 }];
    }
    if (path === `/saved/${PROPERTY}`) {
      if (method === 'POST') mine.add(PROPERTY);
      else mine.delete(PROPERTY);
      return [204];
    }
    if (path === '/visits') return [201, this.seen(this.request(user, body), user)];
    return undefined;
  }

  /** Stores a visit request. */
  request(user: Person, body: Record<string, unknown>) {
    const at = body.requested_datetime;
    const visit = {
      id: id(100 + this.visits.length),
      property_id: PROPERTY,
      property_name: 'Hill View PG',
      property_slug: 'hill-view',
      room_configuration_id: body.room_configuration_id ?? null,
      room_sharing_type: body.room_configuration_id ? 'double' : null,
      tenant_id: user.id,
      requested_datetime: at,
      proposed_datetime: null,
      effective_scheduled_datetime: at,
      message: body.message ?? null,
      status: 'pending',
      owner_response_note: null,
      tenant_confirmed_completed_at: null,
      created_at: NOW,
      updated_at: NOW,
      events: [this.event(200 + this.visits.length, user, 'create', null, 'pending', at)],
    };
    this.visits.unshift(visit);
    return visit;
  }

  private event(
    n: number,
    by: Person,
    action: string,
    from: string | null,
    to: string,
    at: unknown,
  ) {
    return {
      id: id(n),
      actor_id: by.id,
      actor_role: by.role,
      action,
      from_status: from,
      to_status: to,
      note: null,
      scheduled_datetime: at,
      created_at: NOW,
    };
  }

  private seen(visit: Record<string, unknown>, user: Person) {
    const accepted = user.role === 'tenant' && visit.status === 'accepted';
    return {
      ...visit,
      tenant_name: user.role === 'owner' ? 'Asha Rai' : null,
      owner_phone: accepted ? '+91 98000 00045' : null,
    };
  }

  private owner({ method, path, body }: Call, user: Person): Reply | undefined {
    if (path === '/owner/application') {
      if (method === 'GET') return [200, { application: this.application }];
      const { action, ...fields } = body;
      this.approval = action === 'submit' ? 'submitted' : 'draft';
      this.application = {
        documents: [],
        business_name: null,
        city_location_id: null,
        notes: null,
        review_notes: null,
        submitted_at: null,
        reviewed_at: null,
        created_at: NOW,
        ...this.application,
        ...fields,
        id: id(20),
        status: this.approval,
        updated_at: NOW,
      };
      return [200, this.application];
    }
    if (path === '/owner/documents/presign')
      return [
        200,
        {
          upload_url: `${UPLOAD_ORIGIN}/private/host-applications/u/k.pdf?X-Amz-Signature=synthetic-signature`,
          storage_key: 'host-applications/u/k.pdf',
          expires_in: 300,
          upload_token: 'synthetic-upload-token',
          content_type: 'application/pdf',
        },
      ];
    if (path === '/owner/documents') {
      const document = {
        id: id(21),
        doc_type: 'property_proof',
        content_type: 'application/pdf',
        size_bytes: 8,
        status: 'uploaded',
        created_at: NOW,
      };
      this.application = { ...this.application, documents: [document] };
      return [201, document];
    }
    if (this.approval !== 'approved') return [403, { error: { code: 'OWNER_NOT_APPROVED' } }];
    if (path === '/owner/properties' && method === 'POST') {
      this.draft = {
        ...listing,
        ...body,
        owner_id: user.id,
        status: 'draft',
        verification_status: 'unverified',
        review_version: 1,
        submitted_at: null,
        reviewed_at: null,
        review_notes: null,
        rejection_reason: null,
        suspension_reason: null,
        published_at: null,
        last_availability_update_at: null,
        view_count: 0,
        created_at: NOW,
        rooms: [],
        amenity_ids: [],
      };
      return [201, this.draft];
    }
    if (path === '/owner/properties') return [200, this.draft ? [this.draft] : []];
    if (path === `/owner/properties/${PROPERTY}`) return [200, this.draft];
    // No upload address is ever handed out: a request for one is what shows a photo was kept.
    if (path === `/owner/properties/${PROPERTY}/images/sign`)
      return [503, { error: { code: 'IMAGES_UNAVAILABLE' } }];
    if (path === '/owner/dashboard') return [200, this.dashboard()];
    if (path === `/owner/rooms/${ROOM}/availability`) {
      if (body.expected_updated_at !== this.version)
        return [409, { error: { code: 'STALE_AVAILABILITY_STATE' } }];
      this.beds = Number(body.available_beds);
      this.version = LATER;
      return [
        200,
        {
          room: room(this.beds, LATER),
          property_id: PROPERTY,
          last_availability_update_at: LATER,
          is_availability_stale: false,
        },
      ];
    }
    const visit = this.visits.find((one) => path === `/visits/${String(one.id)}`);
    if (!visit || body.action !== 'accept') return undefined;
    visit.status = 'accepted';
    const at = visit.requested_datetime;
    visit.events = [
      ...(visit.events as unknown[]),
      this.event(300, user, 'accept', 'pending', 'accepted', at),
    ];
    return [200, this.seen(visit, user)];
  }

  private dashboard() {
    const counts = { draft: 0, pending_review: 0, changes_requested: 0, rejected: 0 };
    return {
      listing_counts: { total: 1, approved: 1, suspended: 0, archived: 0, ...counts },
      pending_visit_requests_count: this.visits.length,
      enquiries: { supported: false, count: null, label: 'Enquiries (coming in T-40)' },
      stale_threshold_days: 14,
      needs_attention: { stale_availability: [], pending_visits: [], changes_requested: [] },
      properties: [
        {
          id: PROPERTY,
          name: 'Hill View PG',
          slug: 'hill-view',
          status: 'approved',
          verification_status: 'verified',
          public_address_text: 'Tadong',
          last_availability_update_at: this.version,
          is_availability_stale: false,
          updated_at: NOW,
          total_beds: 4,
          available_beds: this.beds,
          pending_visit_count: 0,
          review_notes: null,
          rejection_reason: null,
          suspension_reason: null,
          rooms: [room(this.beds, this.version)],
        },
      ],
      total_properties: 1,
      limit: 20,
      offset: 0,
    };
  }
}

let server: Server;
async function mockFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (server.offline) throw new TypeError('Network request failed');
  const headers = new Headers(init.headers as Record<string, string>);
  if (url.startsWith(UPLOAD_ORIGIN)) {
    server.uploads.push({ headers, credentials: init.credentials });
    return new Response(null, { status: 200 });
  }
  const { pathname, searchParams } = new URL(url);
  const call: Call = {
    method: init.method ?? 'GET',
    path: pathname.replace('/api/v1', ''),
    query: searchParams,
    headers,
    body: typeof init.body === 'string' ? JSON.parse(init.body) : {},
    credentials: init.credentials,
  };
  server.calls.push(call);
  if (call.path === '/auth/me') await server.sessionCheck;
  const [status, body] = server.handle(call);
  return new Response(body === undefined ? null : JSON.stringify(body), { status });
}

// ---------------------------------------------------------------------------------------------
// App

let appState: ((state: AppStateStatus) => void)[] = [];
let printed: jest.SpyInstance[] = [];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Lets answers arrive and the router's own short timers after a change of screen end. */
const settle = () =>
  act(async () => {
    for (const ms of [0, 0, 0, 20, 40]) await wait(ms);
  });
async function open(path: string) {
  await render(<ExpoRoot context={getMockContext('./app')} location={path} />);
  await settle();
}
async function go(path: string) {
  await act(async () => router.navigate(path as never));
  await settle();
}
async function press(name: string | RegExp, role: 'button' | 'radio' | 'link' | 'tab' = 'button') {
  await fireEvent.press((await screen.findAllByRole(role, { name })).at(-1)!);
  await settle();
}
const type = async (label: string, text: string) =>
  fireEvent.changeText((await screen.findAllByLabelText(label)).at(-1)!, text);
async function change(state: AppStateStatus) {
  await act(async () => appState.forEach((listener) => listener(state)));
  await settle();
}
async function signIn(user: Person, password = PASSWORD) {
  await type('Email address', user.email);
  await type('Password', password);
  await press(/^Sign in/);
}
const count = (method: string, path: string) =>
  server.calls.filter((call) => call.method === method && call.path === path).length;
const stored = () => [...mockKeychain.values()].filter((value) => server.sessions.has(value));

const PUBLIC_READ =
  /^\/(properties|locations|institutions|amenities|property-categories|homepage)(\/|$)/;

/** Credentials travel only in the Authorization header, and nothing prints them. */
function expectNothingLeaked() {
  const output = JSON.stringify(printed.flatMap((spy) => spy.mock.calls));
  const secrets = ['synthetic0', PASSWORD, 'synthetic-signature', 'synthetic-upload-token'];
  for (const secret of secrets) expect(output).not.toContain(secret);
  for (const call of server.calls) {
    expect(call.credentials).toBe('omit');
    expect(call.headers.has('Cookie')).toBe(false);
    expect(call.headers.has('X-CSRF-Token')).toBe(false);
    expect(`${call.path}?${call.query.toString()}`).not.toContain('synthetic');
    const authorization = call.headers.get('Authorization');
    // A signed-in person's own reviews and options come with the reviews of a listing (T-39).
    if (call.method === 'GET' && /^\/properties\/[^/]+\/reviews$/.test(call.path)) {
      if (authorization !== null)
        expect(server.issuedTokens).toContain(authorization.replace(/^Bearer /, ''));
    } else if (call.method === 'GET' && PUBLIC_READ.test(call.path))
      expect(authorization).toBeNull();
    // A signed-in listing view carries the session, so that an Owner's own views are not counted.
    if (call.method === 'POST' && call.path.endsWith('/views') && authorization !== null)
      expect(server.issuedTokens).toContain(authorization.replace(/^Bearer /, ''));
  }
  for (const upload of server.uploads) expect(upload.headers.has('Authorization')).toBe(false);
}

beforeEach(() => {
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  process.env.EXPO_PUBLIC_R2_UPLOAD_ORIGIN = UPLOAD_ORIGIN;
  server = new Server();
  mockKeychain.clear();
  mockFiles.clear();
  clearWizardSessionStore();
  mockKeychainFails = false;
  mockPickPhoto = async () => ({ canceled: true, assets: null });
  onlineManager.setOnline(true);
  appState = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, listener) => {
    if (event === 'change') appState.push(listener as (typeof appState)[number]);
    return {
      remove: () => void (appState = appState.filter((one) => one !== listener)),
    } as ReturnType<typeof AppState.addEventListener>;
  });
  printed = (['log', 'info', 'warn', 'error'] as const).map((level) => jest.spyOn(console, level));
});
afterEach(async () => {
  await settle();
  jest.restoreAllMocks();
});

describe('T-45 native student journey', () => {
  it('finds a stay, signs in, saves it, asks for a visit and hides everything on sign-out', async () => {
    await open('/search');
    await press(/^Hill View PG/);
    await press('Request a visit');
    await press('Sign in');
    await signIn(STUDENT, 'wrong-password');
    expect(stored()).toHaveLength(0);
    await signIn(STUDENT);
    expect(stored()).toHaveLength(1);

    // Back on the stay, with nothing sent on the student's behalf.
    expect(screen.getAllByText('Hill View PG').length).toBeGreaterThan(0);
    expect(count('POST', '/visits')).toBe(0);
    await press(/^Save/);
    expect(server.saved.get(STUDENT.id)).toEqual(new Set([PROPERTY]));
    await press('Request a visit');
    await press('Send visit request');
    expect(server.visits).toHaveLength(1);
    await press('View my visits');
    expect(screen.getAllByText('Hill View PG').length).toBeGreaterThan(0);

    // In the background the session is unproven, and offline it cannot be proven again.
    await change('background');
    expect(screen.queryByText('Hill View PG')).toBeNull();
    server.offline = true;
    await change('active');
    expect(screen.queryByText('Hill View PG')).toBeNull();
    expect(stored()).toHaveLength(1);
    server.offline = false;
    await change('background');
    await change('active');
    await go('/tenant/visits');
    expect(screen.getAllByText('Hill View PG').length).toBeGreaterThan(0);

    // Signing out ends the session on the server and on the device.
    await go('/tenant/profile');
    await press('Sign Out');
    expect(server.sessions.size).toBe(0);
    expect(stored()).toHaveLength(0);

    // Another student on the same phone sees neither the visit nor the bookmark.
    await go('/auth/login');
    await signIn(STUDENT_2);
    for (const path of ['/tenant/visits', '/tenant/saved']) {
      await go(path);
      expect(count('GET', path.replace('/tenant', ''))).toBeGreaterThan(1);
      expect(screen.queryByText('Hill View PG')).toBeNull();
    }
    expectNothingLeaked();
  });

  it('signs nobody in when the device cannot store the session, and ends it on the server', async () => {
    await open('/auth/login');
    mockKeychainFails = true;
    await signIn(STUDENT);
    expect(screen.getByText(/Could not save your session securely/)).toBeTruthy();
    expect(count('POST', '/auth/logout')).toBe(1);
    expect(server.sessions.size).toBe(0);
    expect(mockKeychain.size).toBe(0);
    await go('/tenant/visits');
    expect(count('GET', '/visits')).toBe(0);

    mockKeychainFails = false;
    await go('/auth/login');
    await signIn(STUDENT);
    expect(stored()).toHaveLength(1);
    expectNothingLeaked();
  });

  it('signs out a session that was revoked elsewhere, and forgets it on the device', async () => {
    await open('/auth/login');
    await signIn(STUDENT);
    server.request(STUDENT, { requested_datetime: '2026-12-25T05:30:00Z' });
    await go('/tenant/visits');
    expect(screen.getAllByText('Hill View PG').length).toBeGreaterThan(0);
    server.sessions.clear();
    await change('background');
    await change('active');
    expect(screen.queryByText('Hill View PG')).toBeNull();
    expect([...mockKeychain.values()].join()).not.toContain('synthetic');
    expectNothingLeaked();
  });

  it('strips a credential, an address and a link from anything sent to telemetry', () => {
    expect(initTelemetry('https://public@o1.ingest.example.test/1')).toBe(true);
    const options = jest.mocked(Sentry.init).mock.calls[0]![0]!;
    const token = server.issue(STUDENT);
    const event = {
      event_id: 'e'.repeat(32),
      message: `Bearer ${token}`,
      user: { email: STUDENT.email },
      request: { url: `dormiostay://auth/reset-password?token=${token}` },
      exception: { values: [{ value: `rejected ${token}` }] },
      breadcrumbs: [{ message: token }],
      extra: { token },
    };
    const sent = JSON.stringify(options.beforeSend!(event as never, {}));
    expect(sent).toContain('e'.repeat(32));
    for (const secret of [token, STUDENT.email, 'reset-password'])
      expect(sent).not.toContain(secret);
    expect(options).toMatchObject({
      sendDefaultPii: false,
      maxBreadcrumbs: 0,
      tracesSampleRate: 0,
    });
  });
});

describe('T-45 native owner journey', () => {
  it('goes from application to a draft listing, bed counts and a visit answer', async () => {
    await open('/auth/login');
    await signIn(OWNER);
    await go('/owner/application');
    await type('Legal full name', 'Karma Bhutia');
    await type('Contact phone', '+91 98000 00045');
    await type('Property address', '5th Mile, Tadong');
    await press('Save Draft');
    expect(server.application).toMatchObject({ status: 'draft', legal_name: 'Karma Bhutia' });
    await press('Continue');
    await press('Choose & upload file');
    expect(server.uploads).toHaveLength(1);
    expect(count('POST', '/owner/documents')).toBe(1);
    // The picked copy of a private document does not stay in the app's cache.
    expect([...mockFiles].filter((uri) => uri.includes('DocumentPicker'))).toHaveLength(0);
    await press('Continue');
    await press(/^Submit/);
    expect(server.approval).toBe('submitted');

    // Until approval the listing wizard leads back to the application.
    await go('/owner/properties/new');
    expect(screen.getByText('Submitted')).toBeTruthy();
    expect(screen.queryByLabelText('Property name')).toBeNull();
    expect(count('POST', '/owner/properties')).toBe(0);

    server.approval = 'approved';
    server.request(STUDENT, { requested_datetime: '2026-12-25T05:30:00Z' });
    // The app is closed and opened again: the stored session is restored.
    await screen.unmount();
    await open('/owner');
    expect(count('POST', '/auth/login')).toBe(1);
    await go('/owner/properties/new');
    await type('Property name', 'Hill View PG');
    await press('Category: PG', 'radio');
    await press('Create draft & continue');
    expect(server.draft).toMatchObject({ name: 'Hill View PG', category_id: CATEGORY });

    await go('/owner/availability');
    await press('Decrease available beds for Hill View PG, Double room');
    await press('Save 1 available beds for Hill View PG, Double room');
    expect(server.beds).toBe(1);
    expect(server.calls.find((call) => call.path.endsWith('/availability'))!.body).toEqual({
      available_beds: 1,
      expected_updated_at: NOW,
    });

    await go('/owner/visits');
    await press('Accept');
    expect(server.visits[0]).toMatchObject({ status: 'accepted' });
    expectNothingLeaked();
  });

  it('keeps a student out of the Owner area without asking for its data', async () => {
    await open('/auth/login');
    await signIn(STUDENT);
    for (const path of ['/owner', '/owner/visits', '/owner/availability', '/owner/properties']) {
      await go(path);
    }
    expect(server.calls.filter((call) => call.path.startsWith('/owner'))).toHaveLength(0);
    expect(count('GET', '/visits')).toBe(0);
  });
});

describe('T-45 photo picked while the session is checked again (M7)', () => {
  const SIGN = `/owner/properties/${PROPERTY}/images/sign`;
  let finishPicking: () => void;
  let finishCheck: () => void;

  /** Opens the photo step and the picker, and returns with the photo while the check still runs. */
  async function pickDuringCheck() {
    server.approval = 'approved';
    await open('/auth/login');
    await signIn(OWNER);
    await go('/owner/properties/new');
    await type('Property name', 'Hill View PG');
    await press('Category: PG', 'radio');
    await press('Create draft & continue');
    await press(/^Step 6/, 'tab');
    mockPickPhoto = () =>
      new Promise((resolve) => {
        const asset = { uri: 'file:///room.jpg', fileName: 'room.jpg', mimeType: 'image/jpeg' };
        const size = { fileSize: 200_000, width: 1200, height: 900 };
        finishPicking = () => resolve({ canceled: false, assets: [{ ...asset, ...size }] });
      });
    await press(/^Select photos \(12 left\)/);
    await change('background');
    server.sessionCheck = new Promise((resolve) => (finishCheck = resolve));
    await act(async () => finishPicking());
    await change('active');
    // Nothing is sent, and nothing is shown, until the check has an answer.
    expect(count('POST', SIGN)).toBe(0);
    expect(screen.queryByText('room.jpg')).toBeNull();
  }
  async function answerCheck() {
    server.sessionCheck = null;
    await act(async () => finishCheck());
    await settle();
  }

  it('keeps the photo once the same session is confirmed', async () => {
    await pickDuringCheck();
    await answerCheck();
    expect(screen.getByText('room.jpg')).toBeTruthy();
    expect(screen.getByLabelText(/^Select photos \(11 left\)/)).toBeTruthy();
    expect(count('POST', SIGN)).toBe(1);
    const sent = server.calls.find((call) => call.path === SIGN)!;
    expect(sent.headers.get('Authorization')).toBe(`Bearer ${server.issuedTokens[0]}`);
    expectNothingLeaked();
  });

  it('discards the photo and asks for sign-in when the session was revoked', async () => {
    await pickDuringCheck();
    server.sessions.clear();
    await answerCheck();
    expect(screen.getByText('Your session has expired. Please sign in again.')).toBeTruthy();
    expect(stored()).toHaveLength(0);

    // Signing in again does not bring the photo back, and its place is free.
    await signIn(OWNER);
    server.draft = { ...server.draft, rooms: [room(server.beds, server.version)] };
    await go(`/owner/properties/${PROPERTY}/edit`);
    await press(/^Step 6/, 'tab');
    expect(screen.getByLabelText(/^Select photos \(12 left\)/)).toBeTruthy();
    expect(screen.queryByText('room.jpg')).toBeNull();
    expect(count('POST', SIGN)).toBe(0);
    expectNothingLeaked();
  });

  it('discards the photo when the check finds a different user', async () => {
    await pickDuringCheck();
    const other = person(14, 'owner');
    server.sessions.set(server.issuedTokens[0]!, other);
    server.draft = null;
    await answerCheck();
    expect(count('GET', '/auth/me')).toBeGreaterThan(0);
    expect(screen.queryByText('room.jpg')).toBeNull();
    expect(count('POST', SIGN)).toBe(0);
    expectNothingLeaked();
  });
});

describe('T-45 opening the app (M4)', () => {
  const welcome = () => screen.queryByRole('button', { name: /^Get Started/ });

  it('takes a signed-in student past Welcome, even while the session is still being checked', async () => {
    await open('/auth/login');
    await signIn(STUDENT);
    await screen.unmount();

    let finishCheck!: () => void;
    server.sessionCheck = new Promise((resolve) => (finishCheck = resolve));
    await open('/');
    expect(screen.getByLabelText('Checking session')).toBeTruthy();
    expect(welcome()).toBeNull();

    server.sessionCheck = null;
    await act(async () => finishCheck());
    await settle();
    expect(welcome()).toBeNull();
    expect(screen.queryByLabelText('Checking session')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Explore tab' })).toBeTruthy();
    expect(count('POST', '/auth/login')).toBe(1);
  });

  it('shows Welcome to a guest on the first launch, until they leave it', async () => {
    await open('/');
    expect(welcome()).toBeTruthy();
    await screen.unmount();
    await open('/'); // closed without choosing anything
    expect(welcome()).toBeTruthy();
    await press('Explore Stays');
    expect(welcome()).toBeNull();
    expect(screen.getByRole('tab', { name: 'Explore tab' })).toBeTruthy();
    await screen.unmount();

    await open('/');
    expect(welcome()).toBeNull();
    expect(screen.queryByLabelText('Checking session')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Explore tab' })).toBeTruthy();
  });

  it.each(['Get Started', 'Already have an account? Sign In'])(
    'counts "%s" as leaving Welcome',
    async (button) => {
      await open('/');
      await press(button);
      await screen.unmount();
      await open('/');
      expect(welcome()).toBeNull();
      expect(screen.getByRole('tab', { name: 'Explore tab' })).toBeTruthy();
    },
  );

  it('does not return to Welcome when a session ends, even if Welcome was never opened', async () => {
    await open('/auth/login');
    await signIn(STUDENT);
    await screen.unmount();
    server.sessions.clear();
    await open('/');
    expect(welcome()).toBeNull();
    expect(screen.getByRole('tab', { name: 'Explore tab' })).toBeTruthy();
    expect(stored()).toHaveLength(0);
    await screen.unmount();
    await open('/');
    expect(welcome()).toBeNull();
  });
});
