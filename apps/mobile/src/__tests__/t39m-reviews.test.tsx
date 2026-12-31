// T-39 native reviews: API client, text checks, the listing section, both sheets, links to the
// reviews, and the entry points from visits and the owner's listings.
import React from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import '../test-support/query-notifications';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FeedbackProvider } from '../providers/feedback';
import { SessionProvider } from '../providers/session-context';
import { ApiError } from '../lib/api-client';
import { propertyLinkTarget, propertyRoute, safeIncomingPath } from '../lib/linking';
import {
  containsPhoneNumber,
  formatReviewDate,
  listPropertyReviews,
  reviewTextError,
  reviewTextLength,
  viewerRecognised,
} from '../lib/reviews-api';

type Params = Record<string, string | undefined>;
let mockParams: Params = {};
const mockListeners = new Set<() => void>();
const mockPush = jest.fn();
const mockSetParams = jest.fn((next: Params) => {
  mockParams = Object.fromEntries(
    Object.entries({ ...mockParams, ...next }).filter(([, value]) => value !== undefined),
  );
  mockListeners.forEach((listener) => listener());
});
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useSyncExternalStore } = require('react');
  const subscribe = (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  };
  return {
    useRouter: () => ({
      push: mockPush,
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
      setParams: mockSetParams,
    }),
    useLocalSearchParams: () => useSyncExternalStore(subscribe, () => mockParams),
    useNavigation: () => ({ addListener: () => () => undefined, setParams: mockSetParams }),
  };
});

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));
jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    institutions: {
      data: [],
      isSuccess: true,
      isPending: false,
      isError: false,
      fetchStatus: 'idle',
      refetch: jest.fn(),
    },
  }),
}));
jest.mock('../lib/property-view', () => ({ recordNativePropertyView: async () => undefined }));
jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));

interface MockAuth {
  status: 'loading' | 'authenticated' | 'guest';
  sessionGeneration: number;
  user: { id: string; role: string; email: string; email_verified: boolean } | null;
}
let mockAuth: MockAuth;
const mockCredential = jest.fn((id: string) => `session-for-${id}`);
const mockRefreshSession = jest.fn(async () => null);
const authValue = () => ({
  ...mockAuth,
  credentialForUser: mockCredential,
  refreshSession: mockRefreshSession,
});
jest.mock('../providers/auth-context', () => ({
  useAuth: () => authValue(),
  useOptionalAuth: () => authValue(),
}));

import PropertyDetailScreen from '../../app/properties/[slug]';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SLUG = 'hilltop-residency';
const REVIEWS = `/properties/${SLUG}/reviews`;
const VISIT = uuid(501);
const OTHER_VISIT = uuid(502);

type Row = Record<string, unknown> & { id: string };
const review = (n: number, extra: Record<string, unknown> = {}): Row => ({
  id: uuid(n),
  property_id: uuid(900),
  reviewer_display_name: `Person ${n}.`,
  reviewer_initials: 'P',
  verified_visit: true,
  rating: 4,
  cleanliness_rating: null,
  food_rating: null,
  wifi_power_rating: null,
  safety_rating: null,
  comment: `Comment ${n}`,
  owner_reply: null,
  owner_replied_at: null,
  status: 'published',
  created_at: '2026-12-20T06:00:00Z',
  updated_at: '2026-12-20T06:00:00Z',
  is_mine: false,
  ...extra,
});
const own = (n: number, extra: Record<string, unknown> = {}): Row =>
  review(n, {
    is_mine: true,
    comment: 'My words',
    visit_request_id: VISIT,
    moderation_reason: null,
    ...extra,
  });

/** What the API holds. `handle` answers like it, so a retry meets whatever was really saved. */
const server = {
  items: [] as Row[],
  mine: [] as Row[],
  visits: [] as { visit_request_id: string; confirmed_at: string }[],
  isOwner: false,
  /** Answers every reader as a guest, as the API does for an expired session. */
  asGuest: false,
  application: 'approved',
  next: 700,
};
const reason = () => {
  if (server.asGuest || !mockAuth.user) return null;
  if (server.isOwner) return 'is_owner';
  if (mockAuth.user.role !== 'tenant') return 'role_not_allowed';
  if (!mockAuth.user.email_verified) return 'email_unverified';
  if (server.visits.length) return null;
  return server.mine.length ? 'already_reviewed' : 'no_completed_visit';
};
function reviewsPage(path: string) {
  const query = new URLSearchParams(path.split('?')[1]);
  const limit = Number(query.get('limit'));
  const offset = Number(query.get('offset'));
  const tenant = !server.asGuest && mockAuth.user?.role === 'tenant';
  const visits = tenant && mockAuth.user?.email_verified ? server.visits : [];
  const distribution = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 } as Record<string, number>;
  server.items.forEach((item) => (distribution[String(item.rating)]! += 1));
  const total = server.items.length;
  const sum = server.items.reduce((all, item) => all + Number(item.rating), 0);
  return {
    summary: {
      review_count: total,
      rating_avg: total ? sum / total : null,
      distribution,
      sub_rating_avgs: {
        cleanliness: total ? 4.5 : null,
        food: null,
        wifi_power: null,
        safety: null,
      },
    },
    items: server.items.slice(offset, offset + limit),
    total,
    limit,
    offset,
    viewer_state: {
      can_review: visits.length > 0,
      ineligible_reason: reason(),
      my_reviews: tenant ? server.mine : [],
      eligible_visits: visits,
      is_owner: !server.asGuest && server.isOwner,
    },
  };
}
type Options = { method?: string; body?: Record<string, unknown>; bearer?: string };
function handle(path: string, options: Options = {}): unknown {
  const { method = 'GET', body = {} } = options;
  if (path.startsWith(REVIEWS)) {
    if (method === 'GET') return reviewsPage(path);
    if (server.mine.some((mine) => mine.visit_request_id === body.visit_request_id))
      throw new ApiError('REVIEW_ALREADY_EXISTS', 'x', 409);
    const saved = own(server.next++, body);
    server.mine = [saved, ...server.mine];
    server.items = [saved, ...server.items];
    server.visits = server.visits.filter((v) => v.visit_request_id !== body.visit_request_id);
    return saved;
  }
  const target = /^\/reviews\/([^/]+)(\/reply)?$/.exec(path);
  if (target) {
    const update = (row: Row): Row =>
      row.id !== target[1]
        ? row
        : target[2]
          ? {
              ...row,
              owner_reply: method === 'DELETE' ? null : (body.reply as string),
              owner_replied_at: method === 'DELETE' ? null : '2026-12-21T06:00:00Z',
            }
          : { ...row, ...body };
    if (method === 'DELETE' && !target[2]) {
      server.mine = server.mine.filter((row) => row.id !== target[1]);
      server.items = server.items.filter((row) => row.id !== target[1]);
      return undefined;
    }
    server.mine = server.mine.map(update);
    server.items = server.items.map(update);
    return server.items.find((row) => row.id === target[1]);
  }
  if (path === '/users/me/profile')
    return {
      account: { id: mockAuth.user?.id, owner_application_status: server.application },
      profile: {},
    };
  if (path === '/reports') return { ...options.body };
  if (path.startsWith(`/properties/${SLUG}`))
    return {
      id: uuid(900),
      name: 'Hilltop Residency',
      slug: SLUG,
      category_id: 'c1',
      category_name: 'PG',
      description: null,
      gender_policy: null,
      food_policy: null,
      visitor_policy: null,
      curfew_time: null,
      smoking_policy: null,
      verification_status: 'verified',
      published_at: null,
      last_availability_update_at: null,
      location: null,
      rooms: [],
      images: [],
      rating_avg: server.items.length ? 4.25 : null,
      rating_count: server.items.length,
    };
  throw new Error(`unexpected request ${method} ${path}`);
}

const calls = (method: string, path: string | RegExp) =>
  mockApiClient.mock.calls.filter(
    ([p, o]) =>
      (typeof path === 'string' ? p === path : path.test(p as string)) &&
      ((o as Options)?.method ?? 'GET') === method,
  );
const reads = () => calls('GET', /\/reviews\?/).length;

function signIn(role: string, extra: object = {}, generation = 1) {
  mockAuth = {
    status: 'authenticated',
    sessionGeneration: generation,
    user: { id: `${role}-a`, role, email: 'a@example.com', email_verified: true, ...extra },
  };
}

const clients: QueryClient[] = [];
const tree = (client: QueryClient) => (
  <QueryClientProvider client={client}>
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <SessionProvider>
        <FeedbackProvider>
          <PropertyDetailScreen />
        </FeedbackProvider>
      </SessionProvider>
    </SafeAreaProvider>
  </QueryClientProvider>
);
const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
async function open(params: Params = { slug: SLUG }, client?: QueryClient) {
  mockParams = params;
  const used = client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (!client) clients.push(used);
  const view = await render(tree(used));
  await settle();
  return view;
}
/** Draws again with the current `mockAuth`. */
async function redraw() {
  await screen.rerender(tree(clients.at(-1)!));
  await settle();
}
const press = async (name: string | RegExp, role = 'button') => {
  await fireEvent.press(screen.getByRole(role, { name }));
  await settle();
};

const setOnline = (online: boolean) => act(async () => onlineManager.setOnline(online));

beforeEach(() => {
  jest.clearAllMocks();
  mockCredential.mockImplementation((id: string) => `session-for-${id}`);
  mockAuth = { status: 'guest', sessionGeneration: 0, user: null };
  Object.assign(server, {
    items: [],
    mine: [],
    visits: [],
    isOwner: false,
    asGuest: false,
    application: 'approved',
    next: 700,
  });
  mockApiClient.mockImplementation(async (path: string, options: Options) => handle(path, options));
});
afterEach(async () => {
  await setOnline(true);
  clients.splice(0).forEach((client) => client.clear());
});

describe('review text', () => {
  it.each([
    '9876543210',
    'call 98765 43210 now',
    '+91-98765-43210',
    '(987) 654 3210',
    '987.654.3210',
    '9 8 7 6 5 4 3 2 1 0',
    '98765/43210',
    '९८७६५४३२१०', // Devanagari
    '৯৮৭৬৫৪৩২১০', // Bengali
    '９８７６５４３２１０', // full width
    '98765\u200b43210', // zero-width space
    '98765–43210', // en dash
    '𝟗𝟖𝟕𝟔𝟓𝟒𝟑𝟐𝟏𝟎', // mathematical bold
    '9\u03018765\u030143210', // combining marks
  ])('finds the phone number in %j', (text) => {
    expect(containsPhoneNumber(text)).toBe(true);
    expect(reviewTextError(text, 'review')).toMatch(/phone number/);
  });

  it.each([
    'Rent is 12500.50 a month',
    'Stayed 2025-2026',
    'Room 204, 3rd floor, 10 minutes',
    '६ महीने रहा',
    'No numbers at all',
    '',
  ])('leaves %j alone', (text) => expect(containsPhoneNumber(text)).toBe(false));

  it('counts characters like the API: code points, without the spaces around them', () => {
    expect(reviewTextLength('  👍👍  ')).toBe(2);
    expect(reviewTextError('👍'.repeat(500), 'reply')).toBeNull();
    expect(reviewTextError('a'.repeat(501), 'reply')).toMatch(/500 characters/);
  });

  it('dates a review', () => {
    const now = Date.parse('2026-12-31T00:00:00Z');
    expect(formatReviewDate('2026-12-31T00:00:05Z', now)).toBe('Today');
    expect(formatReviewDate('2026-12-29T23:00:00Z', now)).toBe('1 day ago');
    expect(formatReviewDate('2026-12-20T00:00:00Z', now)).toBe('11 days ago');
    expect(formatReviewDate('2026-08-20T00:00:00Z', now)).toMatch(/Aug.* 2026/);
  });
});

describe('reviews client', () => {
  it('reads as a guest without a credential, and natively with one', async () => {
    await listPropertyReviews(SLUG, { limit: 5, offset: 0 }, null);
    expect(mockApiClient).toHaveBeenLastCalledWith(`${REVIEWS}?limit=5&offset=0`, {
      skipAuth: true,
    });
    await listPropertyReviews(SLUG, { limit: 5, offset: 5 }, 'token');
    expect(mockApiClient).toHaveBeenLastCalledWith(`${REVIEWS}?limit=5&offset=5`, {
      bearer: 'token',
      headers: { 'X-Client-Type': 'native' },
    });
  });

  it('refuses a public list that holds a hidden review', async () => {
    server.items = [review(1, { status: 'hidden' })];
    await expect(listPropertyReviews(SLUG, { limit: 5, offset: 0 }, null)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('drops fields that no screen should have', async () => {
    server.items = [review(1, { tenant_id: uuid(2), moderation_reason: 'secret' })];
    const page = await listPropertyReviews(SLUG, { limit: 5, offset: 0 }, null);
    expect(JSON.stringify(page)).not.toMatch(/tenant_id|secret/);
  });

  it('tells an answer for a guest from one for the signed-in person', () => {
    const viewer = { my_reviews: [], eligible_visits: [], is_owner: false };
    expect(viewerRecognised({ ...viewer, can_review: false, ineligible_reason: null })).toBe(false);
    expect(viewerRecognised({ ...viewer, can_review: true, ineligible_reason: null })).toBe(true);
    expect(
      viewerRecognised({ ...viewer, can_review: false, ineligible_reason: 'no_completed_visit' }),
    ).toBe(true);
  });
});

describe('reviews on the listing', () => {
  it('shows the summary and five reviews, then more', async () => {
    server.items = Array.from({ length: 7 }, (_, i) => review(i + 1));
    await open();
    expect(screen.getByRole('header', { name: 'Reviews' })).toBeTruthy();
    expect(screen.getByText('7 reviews from verified visits')).toBeTruthy();
    expect(screen.getByLabelText('4 stars: 7')).toBeTruthy();
    expect(screen.getByText('Cleanliness 4.5')).toBeTruthy();
    expect(screen.getAllByTestId('review-card')).toHaveLength(5);
    expect(screen.getAllByLabelText('4 out of 5 stars').length).toBeGreaterThanOrEqual(5);
    await press('Show more reviews');
    expect(screen.getAllByTestId('review-card')).toHaveLength(7);
    expect(screen.queryByRole('button', { name: 'Show more reviews' })).toBeNull();
  });

  it('shows a review once when a new one moves the pages along', async () => {
    server.items = Array.from({ length: 7 }, (_, i) => review(i + 1));
    await open();
    server.items = [review(50), ...server.items];
    await press('Show more reviews');
    expect(screen.getAllByText('Comment 5')).toHaveLength(1);
  });

  it('keeps the reviews when the next page fails', async () => {
    server.items = Array.from({ length: 7 }, (_, i) => review(i + 1));
    await open();
    mockApiClient.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'x'));
    await press('Show more reviews');
    expect(screen.getByText('More reviews couldn’t load. Try again.')).toBeTruthy();
    expect(screen.getAllByTestId('review-card')).toHaveLength(5);
    await press('Show more reviews');
    expect(screen.getAllByTestId('review-card')).toHaveLength(7);
  });

  it('shows the rating under the name only when there are reviews', async () => {
    const first = await open();
    expect(screen.getByText('No reviews yet.')).toBeTruthy();
    expect(screen.queryByTestId('title-rating')).toBeNull();
    await first.unmount();
    server.items = [review(1)];
    await open();
    expect(screen.getByLabelText('Rated 4.3 out of 5 from 1 review')).toBeTruthy();
  });

  it.each([
    [new ApiError('NETWORK_ERROR', 'x'), /Check your connection/],
    [new ApiError('NOT_FOUND', 'x', 404), /aren’t available right now/],
    [new ApiError('INTERNAL', 'x', 500), /couldn’t load right now/],
  ])('keeps the listing and offers a retry after %s', async (error, message) => {
    let fail = true;
    mockApiClient.mockImplementation(async (path: string, options: Options) => {
      if (fail && path.startsWith(REVIEWS)) throw error;
      return handle(path, options);
    });
    await open();
    expect(screen.getByRole('header', { name: 'Hilltop Residency' })).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    fail = false;
    await press('Load reviews again');
    expect(screen.getByText('No reviews yet.')).toBeTruthy();
  });

  it('sends a guest to sign in, and back to the reviews', async () => {
    server.items = [review(1)];
    await open();
    await press('Report the review by Person 1.');
    expect(screen.getByText('Sign in to report this review')).toBeTruthy();
    await press('Close sign in dialog');
    await press('Sign in to review');
    expect(screen.getByText('Sign in to write a review')).toBeTruthy();
  });

  it('never calls someone ineligible when the API did not recognise the session', async () => {
    signIn('tenant');
    server.asGuest = true;
    server.visits = [{ visit_request_id: VISIT, confirmed_at: '2026-12-20T06:00:00Z' }];
    await open();
    expect(screen.getByText(/couldn’t confirm that you’re signed in/)).toBeTruthy();
    expect(screen.queryByText(/You can review this stay after/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign in to review' })).toBeNull();
    server.asGuest = false;
    await press('Check my sign-in');
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Write a review' })).toBeTruthy();
  });

  it.each([
    ['no confirmed visit', {}, /tap “I visited”/, 'View my visits'],
    ['no verified email', { email_verified: false }, /Verify your email/, 'Verify my email'],
  ])('guides a tenant with %s to their visits', async (_, extra, text, button) => {
    signIn('tenant', extra);
    await open();
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Write a review' })).toBeNull();
    await press(button);
    expect(mockPush).toHaveBeenCalledWith('/tenant/visits');
  });

  it('shows a hidden review and its reason to the author only, without a way to change it', async () => {
    signIn('tenant');
    server.mine = [own(1, { status: 'hidden', moderation_reason: 'Names a neighbour' })];
    const view = await open();
    expect(screen.getByText(/Our team hid this review.*Reason: Names a neighbour/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit or delete your review' })).toBeNull();
    await view.unmount();
    signIn('owner');
    await open();
    expect(screen.queryByText(/Names a neighbour/)).toBeNull();
    expect(screen.queryByText('My words')).toBeNull();
  });

  it('shows an own review once, and never offers to report it', async () => {
    signIn('tenant');
    server.mine = [own(1)];
    server.items = [server.mine[0]!, review(2)];
    await open();
    expect(screen.getAllByText('My words')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Report the review/ })).toHaveLength(1);
  });

  it('reports a review by its id', async () => {
    signIn('owner');
    server.items = [review(1)];
    await open();
    await press('Report the review by Person 1.');
    expect(screen.getByRole('header', { name: 'Report this review' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Wrong price or availability' })).toBeNull();
    await press('Harassment or abuse', 'radio');
    await fireEvent.changeText(screen.getByLabelText('What happened?'), 'It insults a neighbour.');
    mockApiClient.mockRejectedValueOnce(new ApiError('SELF_REPORT_FORBIDDEN', 'x', 403));
    await press('Send report');
    expect(calls('POST', '/reports')[0]?.[1]).toMatchObject({
      body: { target_type: 'review', review_id: uuid(1), reason: 'harassment' },
    });
    expect(screen.getByText('You can’t report your own review.')).toBeTruthy();
  });
});

describe('writing a review', () => {
  beforeEach(() => {
    signIn('tenant');
    server.visits = [{ visit_request_id: VISIT, confirmed_at: '2026-12-20T06:00:00Z' }];
  });
  const COMMENT = 'Your experience (optional)';
  const startReview = async (comment = 'Clean and quiet') => {
    await open();
    await press('Write a review');
    await press('Overall rating: 5 stars', 'radio');
    await fireEvent.changeText(screen.getByLabelText(COMMENT), comment);
  };

  it('needs a rating, then posts once and shows the review', async () => {
    await open();
    await press('Write a review');
    await press('Post review');
    expect(screen.getByText('Choose an overall rating.')).toBeTruthy();
    await press('Overall rating: 5 stars', 'radio');
    expect(screen.queryByText('Choose an overall rating.')).toBeNull();
    await press('Food: 3 stars', 'radio');
    await press('Safety: 2 stars', 'radio');
    await press('Clear Safety rating');
    await fireEvent.changeText(screen.getByLabelText(COMMENT), '  Clean and quiet ');
    await press('Post review');
    expect(calls('POST', REVIEWS)).toHaveLength(1);
    expect(calls('POST', REVIEWS)[0]?.[1]).toEqual({
      method: 'POST',
      bearer: 'session-for-tenant-a',
      headers: { 'X-Client-Type': 'native' },
      body: {
        visit_request_id: VISIT,
        rating: 5,
        cleanliness_rating: null,
        food_rating: 3,
        wifi_power_rating: null,
        safety_rating: null,
        comment: 'Clean and quiet',
      },
    });
    expect(screen.queryByRole('button', { name: 'Post review' })).toBeNull();
    // In the page itself. The floating feedback box would lie over "Edit or delete" and take its taps.
    const section = within(screen.getByTestId('property-reviews'));
    expect(section.getByText('Your review was posted.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dismiss feedback' })).toBeNull();
    expect(within(screen.getByTestId('own-review')).getByText('Clean and quiet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Write a review' })).toBeNull();
    // The rating under the listing's name is read again too.
    expect(screen.getByTestId('title-rating')).toBeTruthy();
  });

  it.each([
    [2, false],
    [2.35, true],
  ])('at text size %s keeps room for the form (buttons scroll: %s)', async (fontScale, inForm) => {
    const size = jest
      .spyOn(jest.requireActual('react-native'), 'useWindowDimensions')
      .mockReturnValue({ width: 402, height: 874, scale: 3, fontScale });
    await startReview();
    const form = within(screen.getByTestId('sheet-scroll'));
    expect(form.queryAllByRole('button', { name: 'Post review' })).toHaveLength(inForm ? 1 : 0);
    await press('Post review');
    expect(calls('POST', REVIEWS)).toHaveLength(1);
    size.mockRestore();
  });

  it('sends nothing with a phone number or too much text', async () => {
    await startReview('Call 98765 43210');
    expect(screen.getByText('Remove the phone number from your review.')).toBeTruthy();
    await press('Post review');
    await fireEvent.changeText(screen.getByLabelText(COMMENT), 'a'.repeat(501));
    expect(screen.getByText('501 / 500 characters')).toBeTruthy();
    await press('Post review');
    expect(calls('POST', REVIEWS)).toHaveLength(0);
  });

  it('sends one request for two quick taps', async () => {
    await startReview();
    const tap = screen.getByRole('button', { name: 'Post review' }).props.onClick as () => void;
    await act(async () => {
      tap();
      tap();
    });
    await settle();
    expect(calls('POST', REVIEWS)).toHaveLength(1);
  });

  it('sends nothing offline and keeps the text', async () => {
    await startReview();
    await setOnline(false);
    await press('Post review');
    expect(screen.getByText(/You appear to be offline, so nothing was sent/)).toBeTruthy();
    expect(screen.getByDisplayValue('Clean and quiet')).toBeTruthy();
    expect(calls('POST', REVIEWS)).toHaveLength(0);
  });

  it('asks which visit it is about', async () => {
    server.visits.push({ visit_request_id: OTHER_VISIT, confirmed_at: '2026-12-22T06:00:00Z' });
    await startReview();
    await press(/^Visit confirmed 22 Dec/, 'radio');
    await press('Post review');
    expect(calls('POST', REVIEWS)[0]?.[1]).toMatchObject({
      body: { visit_request_id: OTHER_VISIT },
    });
    // The other visit can still be reviewed.
    expect(screen.getByRole('button', { name: 'Write a review' })).toBeTruthy();
  });

  /** Fails the next POST after (`saved`) or before the server stored it. */
  const loseAnswer = (saved: boolean) => {
    let lose = true;
    mockApiClient.mockImplementation(async (path: string, options: Options) => {
      if (lose && options.method === 'POST') {
        lose = false;
        if (saved) handle(path, options);
        throw new ApiError('TIMEOUT', 'x');
      }
      return handle(path, options);
    });
  };

  it('finds a review that was saved although the request timed out', async () => {
    await startReview();
    loseAnswer(true);
    await press('Post review');
    expect(calls('POST', REVIEWS)).toHaveLength(1);
    expect(screen.getByText('Your review was posted.')).toBeTruthy();
    expect(screen.getByTestId('own-review')).toBeTruthy();
  });

  it('offers a retry only after reading that nothing was saved', async () => {
    await startReview();
    loseAnswer(false);
    const before = reads();
    await press('Post review');
    expect(reads()).toBeGreaterThan(before);
    expect(screen.getByText(/nothing was saved. You can try again/)).toBeTruthy();
    await press('Post review');
    expect(calls('POST', REVIEWS)).toHaveLength(2);
    expect(screen.getByText('Your review was posted.')).toBeTruthy();
  });

  it.each(['the read fails', 'the session is not recognised'])(
    'stays unconfirmed, without a second send, when %s',
    async (cause) => {
      await startReview();
      let broken = true;
      mockApiClient.mockImplementation(async (path: string, options: Options) => {
        if (options.method === 'POST') {
          handle(path, options);
          throw new ApiError('TIMEOUT', 'x');
        }
        if (broken && cause === 'the read fails') throw new ApiError('NETWORK_ERROR', 'x');
        server.asGuest = broken;
        return handle(path, options);
      });
      await press('Post review');
      expect(screen.getByText(/couldn’t confirm that your review change was saved/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Post review' })).toBeNull();
      broken = false;
      await press('Check if it was saved');
      expect(calls('POST', REVIEWS)).toHaveLength(1);
      expect(screen.getByText('Your review was posted.')).toBeTruthy();
    },
  );

  it('treats a 409 for the same words as saved', async () => {
    await startReview();
    const existing = own(9, { rating: 5, comment: 'Clean and quiet' });
    server.mine = [existing];
    await press('Post review');
    expect(screen.getByText('Your review was posted.')).toBeTruthy();
  });

  it('explains a different review that already exists for the visit', async () => {
    await startReview();
    server.mine = [own(9, { comment: 'From my other phone' })];
    await press('Post review');
    expect(screen.getByText(/This review changed in the meantime/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Post review' })).toBeNull();
  });

  it.each([
    ['VISIT_REQUIRED', 403, /tap “I visited”/],
    ['EMAIL_NOT_VERIFIED', 403, /Verify your email first/],
    ['REVIEW_HIDDEN', 403, /Our team hid this review/],
    ['UNAUTHORIZED', 401, /Your session has ended/],
    ['PROPERTY_NOT_FOUND', 404, /isn’t available any more/],
  ])('ends on %s with an explanation', async (code, status, text) => {
    await startReview();
    mockApiClient.mockRejectedValueOnce(new ApiError(code, 'x', status));
    await press('Post review');
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Post review' })).toBeNull();
    expect(screen.queryByLabelText(COMMENT)).toBeNull();
  });

  it.each([
    [new ApiError('RATE_LIMITED', 'x', 429, {}, undefined, '7200'), /about 2 hours/],
    [new ApiError('VALIDATION_ERROR', 'x', 422), /no phone numbers/],
  ])('keeps the text after %s', async (error, text) => {
    await startReview();
    mockApiClient.mockRejectedValueOnce(error);
    await press('Post review');
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByDisplayValue('Clean and quiet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Post review' })).toBeTruthy();
  });

  it('keeps the draft through a session recheck and drops it for another account', async () => {
    await startReview();
    mockAuth = { ...mockAuth, status: 'loading' };
    await redraw();
    expect(screen.queryByDisplayValue('Clean and quiet')).toBeNull();
    mockAuth = { ...mockAuth, status: 'authenticated' };
    await redraw();
    expect(screen.getByDisplayValue('Clean and quiet')).toBeTruthy();
    signIn('tenant', { id: 'tenant-b' }, 2);
    await redraw();
    expect(screen.queryByDisplayValue('Clean and quiet')).toBeNull();
    signIn('tenant', {}, 3);
    await redraw();
    expect(screen.queryByDisplayValue('Clean and quiet')).toBeNull();
    expect(calls('POST', REVIEWS)).toHaveLength(0);
  });

  it('edits, and sends nothing when nothing changed', async () => {
    server.visits = [];
    server.mine = [own(1)];
    server.items = [server.mine[0]!];
    await open();
    await press('Edit or delete your review');
    await press('Save changes');
    expect(calls('PATCH', /reviews/)).toHaveLength(0);
    await press('Edit or delete your review');
    await press('Overall rating: 1 star', 'radio');
    await press('Save changes');
    expect(calls('PATCH', `/reviews/${uuid(1)}`)[0]?.[1]).toMatchObject({
      body: { rating: 1, comment: 'My words' },
    });
    expect(screen.getByText('Your review was updated.')).toBeTruthy();
  });

  it('deletes after a question, and finds a delete whose answer was lost', async () => {
    server.visits = [];
    server.mine = [own(1)];
    server.items = [server.mine[0]!];
    await open();
    await press('Edit or delete your review');
    await press('Delete review');
    await press('Keep it');
    expect(calls('DELETE', /reviews/)).toHaveLength(0);
    // The question opens at the end of a long form, so it is brought into view.
    const toEnd = jest
      .spyOn(ScrollView.prototype as unknown as { scrollToEnd: () => void }, 'scrollToEnd')
      .mockImplementation(() => undefined);
    await press('Delete review');
    await fireEvent(screen.getByTestId('sheet-scroll'), 'contentSizeChange', 300, 900);
    expect(toEnd).toHaveBeenCalledTimes(1);
    toEnd.mockRestore();
    mockApiClient.mockImplementation(async (path: string, options: Options) => {
      const answer = handle(path, options);
      if (options.method === 'DELETE') throw new ApiError('NETWORK_ERROR', 'x');
      return answer;
    });
    await press('Yes, delete my review');
    expect(calls('DELETE', `/reviews/${uuid(1)}`)).toHaveLength(1);
    expect(screen.getByText('Your review was deleted.')).toBeTruthy();
    expect(screen.queryByTestId('own-review')).toBeNull();
  });

  it('lets an author without a verified email delete, but not edit', async () => {
    signIn('tenant', { email_verified: false });
    server.mine = [own(1)];
    await open();
    await press('Edit or delete your review');
    expect(screen.getByText(/Verify your email to edit your review/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.queryByLabelText(COMMENT)).toBeNull();
    await press('Delete review');
    await press('Yes, delete my review');
    expect(calls('DELETE', `/reviews/${uuid(1)}`)).toHaveLength(1);
  });

  it('gives every star a role, a name, a state and a large enough target', async () => {
    await startReview();
    const five = screen.getByRole('radio', { name: 'Overall rating: 5 stars' });
    expect(five.props.accessibilityState).toMatchObject({ checked: true });
    expect(StyleSheet.flatten(five.props.style)).toMatchObject({ width: 48, height: 48 });
    expect(
      screen.getByRole('radio', { name: 'Overall rating: 4 stars' }).props.accessibilityState,
    ).toMatchObject({ checked: false });
  });
});

describe('replying as the owner', () => {
  const REPLY = `/reviews/${uuid(1)}/reply`;
  beforeEach(() => {
    signIn('owner');
    server.isOwner = true;
    server.items = [review(1)];
  });

  it('posts, edits and deletes one reply', async () => {
    await open();
    await press('Reply to the review by Person 1.');
    await press('Post reply');
    expect(screen.getByText('Write a reply first.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Your public reply'), 'Ring 9876543210');
    await press('Post reply');
    expect(calls('PUT', REPLY)).toHaveLength(0);
    await fireEvent.changeText(screen.getByLabelText('Your public reply'), ' Thank you ');
    await press('Post reply');
    expect(calls('PUT', REPLY)[0]?.[1]).toMatchObject({ body: { reply: 'Thank you' } });
    expect(screen.getByText('Thank you')).toBeTruthy();
    const card = within(screen.getByTestId('review-card'));
    expect(card.getByText('Your reply was posted.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dismiss feedback' })).toBeNull();
    await press('Edit your reply to the review by Person 1.');
    expect(screen.queryByText('Your reply was posted.')).toBeNull();
    await press('Delete reply');
    await press('Yes, delete my reply');
    expect(calls('DELETE', REPLY)).toHaveLength(1);
    expect(screen.queryByText('Thank you')).toBeNull();
  });

  it('finds a reply that was saved although the request timed out', async () => {
    await open();
    await press('Reply to the review by Person 1.');
    await fireEvent.changeText(screen.getByLabelText('Your public reply'), 'Thank you');
    mockApiClient.mockImplementation(async (path: string, options: Options) => {
      const answer = handle(path, options);
      if (options.method === 'PUT') throw new ApiError('TIMEOUT', 'x');
      return answer;
    });
    await press('Post reply');
    expect(calls('PUT', REPLY)).toHaveLength(1);
    expect(screen.getByText('Your reply was posted.')).toBeTruthy();
  });

  it('offers no reply before the application is approved', async () => {
    server.application = 'submitted';
    await open();
    expect(screen.getByText(/once your owner application is approved/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Reply to the review/ })).toBeNull();
  });

  it('explains a refusal that only the API knows of', async () => {
    await open();
    await press('Reply to the review by Person 1.');
    await fireEvent.changeText(screen.getByLabelText('Your public reply'), 'Thank you');
    mockApiClient.mockRejectedValueOnce(new ApiError('OWNER_NOT_APPROVED', 'x', 403));
    await press('Post reply');
    expect(screen.getByText(/application has to be approved/)).toBeTruthy();
  });

  it('asks an owner without a verified email to verify it', async () => {
    signIn('owner', { email_verified: false });
    await open();
    await press('Reply to the review by Person 1.');
    expect(screen.queryByRole('button', { name: 'Post reply' })).toBeNull();
    expect(screen.getByText('Verify your email to reply to reviews.')).toBeTruthy();
  });

  it('offers no reply on somebody else’s listing', async () => {
    server.isOwner = false;
    await open();
    expect(screen.queryByRole('button', { name: /^Reply to the review/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Write a review' })).toBeNull();
  });
});

describe('opening a listing at its reviews', () => {
  let scrollTo: jest.SpyInstance;
  beforeEach(() => {
    scrollTo = jest
      .spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo')
      .mockImplementation(() => undefined);
  });
  afterEach(() => scrollTo.mockRestore());

  const layOut = (y: number) =>
    fireEvent(screen.getByTestId('property-reviews').parent!, 'layout', {
      nativeEvent: { layout: { x: 0, y, width: 390, height: 500 } },
    });

  it.each([
    `https://dormiostay.com/property/${SLUG}?section=reviews`,
    `dormiostay://properties/${SLUG}?section=reviews`,
    `/properties/${SLUG}?section=reviews`,
  ])('accepts %s', (link) => {
    expect(safeIncomingPath(link)).toBe(`/properties/${SLUG}?section=reviews`);
    expect(propertyRoute(propertyLinkTarget(link)!)).toBe(`/properties/${SLUG}?section=reviews`);
  });

  it('keeps the campus with it', () => {
    const link = `/properties/${SLUG}?institution_id=${uuid(3)}&section=reviews`;
    expect(safeIncomingPath(link)).toBe(link);
  });

  it.each([
    '?section=photos',
    '?section=reviews&section=reviews',
    '?&section=reviews',
    '?section=reviews&preview=true',
    '?preview=true&section=reviews',
    '?xsection=reviews',
  ])('rejects %s', (query) => expect(safeIncomingPath(`/properties/${SLUG}${query}`)).toBe('/'));

  it('scrolls there from a cold start, corrects itself, and moves screen-reader focus', async () => {
    const focus = jest
      .spyOn(AccessibilityInfo, 'setAccessibilityFocus')
      .mockImplementation(() => undefined);
    await open({ slug: SLUG, section: 'reviews' });
    // Still there: a cold launch ignores a parameter cleared as the screen mounts, and the return
    // from sign-in would then look like no change.
    expect(mockSetParams).not.toHaveBeenCalled();
    await layOut(1000);
    const top = 47 + 48 + 12;
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 1000 - top, animated: false });
    await layOut(1200); // content above grew
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 1200 - top, animated: false });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(mockSetParams).toHaveBeenCalledWith({ section: undefined });
    scrollTo.mockClear();
    await layOut(1300);
    expect(scrollTo).not.toHaveBeenCalled();
    focus.mockRestore();
  });

  it('scrolls there when the listing is cached, and again on an open screen', async () => {
    const first = await open();
    await first.unmount();
    await open({ slug: SLUG, section: 'reviews' }, clients.at(-1));
    await layOut(900);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 793, animated: false });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 700)));
    scrollTo.mockClear();
    await act(async () => mockSetParams({ section: 'reviews' }));
    expect(scrollTo).toHaveBeenCalledWith({ y: 793, animated: false });
  });

  it('still scrolls there when signing in reloads the listing', async () => {
    await open();
    await layOut(900);
    let finish = () => {};
    const held = new Promise<void>((resolve) => (finish = resolve));
    mockApiClient.mockImplementation(async (path: string, options: Options) => {
      await held;
      return handle(path, options);
    });
    signIn('tenant');
    await act(async () => mockSetParams({ section: 'reviews' }));
    await redraw();
    expect(screen.queryByTestId('property-reviews')).toBeNull();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 700)));
    await act(async () => finish());
    await settle();
    scrollTo.mockClear();
    await layOut(1000);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 893, animated: false });
  });

  it('gives way as soon as the person scrolls, and stays put without the parameter', async () => {
    await open({ slug: SLUG, section: 'reviews' });
    await fireEvent(screen.getByTestId('property-detail-scroll'), 'scrollBeginDrag');
    expect(mockSetParams).toHaveBeenCalledWith({ section: undefined });
    scrollTo.mockClear();
    await layOut(1000);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
