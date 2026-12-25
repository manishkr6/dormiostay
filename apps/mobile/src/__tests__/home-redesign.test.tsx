import fs from 'fs';
import path from 'path';
import React from 'react';
import { Share } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import '../test-support/query-notifications';
import { ExploreHome } from '../components/explore-home';
import { BottomTabBar } from '../components/bottom-tab-bar';
import { HomeStayCard } from '../components/home-stay-card';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }));

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

jest.mock('expo-constants', () => ({
  expoConfig: { scheme: 'dormiostay', version: '9.8.7' },
}));

jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));

let mockAuth: { status: string; user: unknown; profile: unknown } | null = null;
jest.mock('../providers/auth-context', () => ({ useOptionalAuth: () => mockAuth }));

let mockUnread: number | null = null;
jest.mock('../providers/notifications-context', () => ({
  useOptionalNotifications: () => ({ unreadCount: mockUnread }),
}));

const signIn = (role: 'tenant' | 'owner', fullName: string | null) => {
  mockAuth = {
    status: 'authenticated',
    user: { id: 'u1', role, email: 'private@example.com' },
    profile: fullName === null ? null : { full_name: fullName },
  };
};

const live: PublicPropertySearchItem = {
  id: 'p1',
  name: 'Live Stay',
  slug: 'live-stay',
  category_id: 'c1',
  category_name: 'PG',
  gender_policy: 'boys',
  verification_status: 'unverified',
  published_at: null,
  updated_at: '2026-12-01T00:00:00Z',
  last_availability_update_at: null,
  starting_monthly_rent: 6000,
  matching_available_beds: null,
  total_available_beds: 3,
  sharing_types: ['double'],
  location: null,
  cover_image: null,
  amenities: [],
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
};

const TADONG = 'b138d8f0-e5bc-46a8-a46a-37529daba78d';
const MEALS = '59daf4c5-643d-482a-93fd-0cd05ea2d17a';
const place = (id: string, name: string, type: string, parent_id: string | null) => ({
  id,
  name,
  type,
  parent_id,
  aliases: [],
  display_order: 1,
});

const respond = (items: unknown[], catalog = true) =>
  mockApiClient.mockImplementation(async (url: string) => {
    if (url.startsWith('/properties'))
      return { items, total: items.length, page: 1, page_size: 12 };
    if (!catalog) return { items: [] };
    if (url === '/locations')
      return {
        items: [place('g', 'Gangtok', 'city', null), place(TADONG, 'Tadong', 'neighbourhood', 'g')],
      };
    if (url === '/amenities') return { items: [{ id: MEALS, name: 'Meals', icon: 'utensils' }] };
    return { items: [] };
  });
const searches = () =>
  mockApiClient.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/prop'));

const show = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}
    >
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 320, height: 568 },
          insets: { top: 20, left: 0, right: 0, bottom: 0 },
        }}
      >
        {ui}
      </SafeAreaProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = null;
  mockUnread = null;
  respond([]);
});
afterEach(() => jest.restoreAllMocks());

describe('Home header', () => {
  it('gives guests a sign-in button, and no bell or menu', async () => {
    await show(<ExploreHome />);
    expect(screen.getByText('Hello there')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /menu|notification|alert/i })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(mockPush).toHaveBeenCalledWith('/auth/login');
  });

  it('shows the name and initials of a signed-in student', async () => {
    signIn('tenant', 'Aarav K. Sharma');
    await show(<ExploreHome />);
    expect(screen.getByText('Hello Aarav')).toBeTruthy();
    expect(screen.getByText('AS')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Your profile' }));
    expect(mockPush).toHaveBeenCalledWith('/tenant/profile');
  });

  it('never shows the email address in place of a missing name', async () => {
    signIn('tenant', null);
    await show(<ExploreHome />);
    expect(screen.getByText('Hello there')).toBeTruthy();
    expect(screen.queryByText(/private@example/)).toBeNull();
  });

  it('swaps in the compact bar only after the banner has scrolled away', async () => {
    await show(<ExploreHome />);
    await screen.findByText('No stays in Tadong yet');
    await fireEvent(screen.getByTestId('home-banner'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 400, width: 320, height: 160 } },
    });
    let page = screen.getByTestId('home-banner').parent;
    while (page && page.type !== 'RCTScrollView') page = page.parent;
    const scrollTo = (y: number) =>
      fireEvent.scroll(page!, { nativeEvent: { contentOffset: { x: 0, y } } });
    await scrollTo(500);
    expect(screen.queryByTestId('home-compact-bar')).toBeNull();
    await scrollTo(600);
    expect(screen.getByTestId('home-compact-bar')).toHaveTextContent(/Tadong, Gangtok/);
    expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy();
    await scrollTo(0);
    expect(screen.queryByTestId('home-compact-bar')).toBeNull();
  });
});

interface Node {
  props: Record<string, unknown>;
  children?: (Node | string)[] | null;
}

describe('Home sections', () => {
  it('orders search, shortcuts, banner, featured, stays, promise and the host card', async () => {
    respond([live]);
    await show(<ExploreHome featured={[{ ...live, id: 'f1', name: 'Placement' }]} />);
    await screen.findByText('Live Stay');
    const shown: string[] = [];
    const walk = (node: Node | string) => {
      if (typeof node === 'string') return void shown.push(node);
      if (node.props.accessibilityLabel) shown.push(String(node.props.accessibilityLabel));
      node.children?.forEach(walk);
    };
    walk(screen.toJSON() as unknown as Node);
    const order = [
      'Search campus or area',
      'Near Campus',
      'How Visits Work',
      'Featured Residences',
      'Explore Stays',
      '1. Browse → 2. Request visit → 3. Phone shared',
      'Browse by Student Belt',
      'Before You Visit Checklist',
      'Our Student Promise',
      'Have a PG or hostel?',
      'About',
      'Crafted for students in Sikkim',
    ].map((text) => shown.indexOf(text));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('searches the starting area once, by its catalog id', async () => {
    respond([live]);
    await show(<ExploreHome />);
    await screen.findByText('Live Stay');
    expect(screen.getByText('Tadong, Gangtok')).toBeTruthy();
    expect(searches()).toEqual([`/properties?location_id=${TADONG}&sort=relevance&page=1`]);
  });

  it('leads from an empty filter to the area, and from there to all of Sikkim', async () => {
    await show(<ExploreHome />);
    expect(await screen.findByText('No stays in Tadong yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Filter: Girls' }));
    expect(await screen.findByText('No matching stays in Tadong yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Browse all Sikkim' }));
    expect(await screen.findByText('No stays match this filter yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Browse all Sikkim' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Clear filter' }));
    expect(await screen.findByText('No stays live yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear filter' })).toBeNull();
    expect(screen.queryByText('Featured Residences')).toBeNull();
    expect(searches().pop()).toBe('/properties?sort=relevance&page=1');
  });

  it('finds stays with meals by the catalog amenity', async () => {
    await show(<ExploreHome />);
    await screen.findByText('No stays in Tadong yet');
    await fireEvent.press(screen.getByRole('button', { name: 'Meals Incl.' }));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/search',
      params: { location_id: TADONG, amenities: MEALS },
    });
  });

  it('opens the filters when the catalog has no meals amenity', async () => {
    respond([], false);
    await show(<ExploreHome />);
    await screen.findByText('No stays in Tadong yet');
    await fireEvent.press(screen.getByRole('button', { name: 'Meals Incl.' }));
    expect(mockPush).not.toHaveBeenCalled();
    expect(await screen.findByRole('header', { name: /filter/i })).toBeTruthy();
  });

  it('states the visit, review, badge, lock and phone rules without overclaiming', async () => {
    await show(<ExploreHome />);
    for (const text of [
      'Request visit → Owner reviews → Phone shared on accept',
      'Host & stay\nreviewed',
      'Separate\nverification',
      'Locked after\nsubmit',
      'Shared after\naccept',
      'Submit listing for review',
      'Separate owner account required',
      /Verified badge is not an in-person inspection/,
    ])
      expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText(/hikes/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /^How verification works/ }));
    expect(mockPush).toHaveBeenLastCalledWith('/legal/verification');
    await fireEvent.press(screen.getByRole('button', { name: 'Learn more about visits' }));
    expect(mockPush).toHaveBeenLastCalledWith('/legal/faq');
  });

  it('shares the homepage for the chosen area, and says when that fails', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await show(<ExploreHome />);
    await screen.findByText('No stays in Tadong yet');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Know a PG in Tadong? Share DormioStay' }),
    );
    expect(share).toHaveBeenCalledWith(
      {
        title: 'DormioStay',
        message: 'Know a PG in Tadong? Owners can list it on DormioStay: https://dormiostay.com',
        url: 'https://dormiostay.com',
      },
      expect.anything(),
    );
    expect(screen.queryByRole('alert')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Browse all Sikkim' }));
    await screen.findByText('No stays live yet');
    share.mockRejectedValue(new Error('no share sheet'));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Know a PG in Sikkim? Share DormioStay' }),
    );
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  });

  it('opens search for a student belt, by id when the catalog has it, without counts', async () => {
    await show(<ExploreHome />);
    await screen.findByText('No stays in Tadong yet');
    const belts = screen.getAllByRole('button', { name: /^Browse stays in / });
    expect(belts).toHaveLength(7);
    for (const belt of belts) expect(belt).not.toHaveTextContent(/\d/);
    await fireEvent.press(belts[0]!);
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/search',
      params: { location_id: TADONG },
    });
    await fireEvent.press(
      screen.getByRole('button', { name: 'Browse stays in Majitar, near SMIT' }),
    );
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/search',
      params: { location_query: 'Majitar' },
    });
  });

  it('ticks off the visit checklist, keeps the ticks, and resets them', async () => {
    await show(<ExploreHome />);
    expect(screen.queryByText('Uphill walk')).toBeNull();
    const open = () =>
      fireEvent.press(screen.getByRole('button', { name: 'Before You Visit Checklist' }));
    await open();
    expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(6);
    expect(screen.getByText('0 of 6 checked')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reset checklist' })).toBeNull();

    await fireEvent.press(screen.getByRole('checkbox', { name: /^Hot water/ }));
    await fireEvent.press(screen.getByRole('checkbox', { name: /^Curfew/ }));
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(2);
    await fireEvent.press(screen.getByRole('checkbox', { name: /^Curfew/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close checklist' }));
    expect(screen.queryByRole('checkbox')).toBeNull();

    // The Home card shows the progress, and the ticks are still there.
    expect(screen.getByText('1 of 6 checked')).toBeTruthy();
    await open();
    for (const row of screen.getAllByRole('checkbox', { checked: false }))
      await fireEvent.press(row);
    expect(screen.getByText('All checked. You’re ready.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reset checklist' }));
    expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(6);
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText(/^Hot water, power backup/)).toBeTruthy();
  });

  it('links the footer to real pages and shows the configured version', async () => {
    await show(<ExploreHome />);
    for (const [name, href] of [
      ['About', '/legal/about'],
      ['Help', '/help'],
      ['Privacy', '/legal/privacy'],
      ['Terms', '/legal/terms'],
    ] as const) {
      await fireEvent.press(screen.getByRole('link', { name }));
      expect(mockPush).toHaveBeenLastCalledWith(href);
    }
    expect(screen.getByText('Version 9.8.7')).toBeTruthy();
  });

  it('signs off with readable copy and hides the drawing from screen readers', async () => {
    await show(<ExploreHome />);
    expect(screen.getByText(/^From campus/)).toHaveTextContent(/^From campus\s+to home\.$/);
    expect(screen.getByText('Crafted for students in Sikkim')).toBeTruthy();
    expect(screen.queryByTestId('home-skyline')).toBeNull(); // hidden elements are not found
    expect(screen.getByTestId('home-skyline', { includeHiddenElements: true })).toHaveProp(
      'importantForAccessibility',
      'no-hide-descendants',
    );
  });

  it('sends each kind of visitor to the right owner step', async () => {
    const guest = await show(<ExploreHome />);
    await fireEvent.press(screen.getByRole('button', { name: 'List Stay' }));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/auth/signup',
      params: { role: 'owner' },
    });
    await guest.unmount();

    signIn('owner', 'Karma');
    const owner = await show(<ExploreHome />);
    await fireEvent.press(screen.getByRole('button', { name: 'Workspace' }));
    expect(mockPush).toHaveBeenLastCalledWith('/owner');
    await owner.unmount();

    signIn('tenant', 'Karma');
    mockPush.mockClear();
    await show(<ExploreHome />);
    await fireEvent.press(screen.getByRole('button', { name: 'List Stay' }));
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByText(/You are signed in as a student/)).toBeTruthy();
  });
});

describe('Home stay card', () => {
  const card = (over: Partial<PublicPropertySearchItem> = {}) =>
    show(<HomeStayCard item={{ ...live, ...over }} width={134} variant="grid" />);

  it('shows only facts from the API, with an even-width price', async () => {
    await card({ amenities: [{ id: 'a', name: 'Wi-Fi', icon: 'wifi' }] });
    expect(screen.getByText('₹6,000/mo')).toHaveStyle({ fontVariant: ['tabular-nums'] });
    expect(screen.getByText('Wi-Fi')).toBeTruthy();
    expect(screen.getByText('Boys')).toBeTruthy();
    expect(screen.queryByText('Verified')).toBeNull();
    expect(screen.queryByText(/km|★|full/)).toBeNull();
  });

  it('tells apart a starting rent, an unknown rent and a full stay', async () => {
    const from = await card({
      sharing_types: ['single', 'double'],
      verification_status: 'verified',
    });
    expect(screen.getByText('From')).toBeTruthy();
    expect(screen.getByText('₹6,000/mo')).toBeTruthy();
    expect(screen.getByText('Verified')).toBeTruthy();
    await from.unmount();
    await card({ starting_monthly_rent: null, total_available_beds: 0 });
    expect(screen.getByText('Rent on request')).toBeTruthy();
    expect(screen.getByText('Currently full')).toBeTruthy();
  });
});

describe('Floating tab bar', () => {
  it('has an unread dot only for real unread alerts, and says so', async () => {
    signIn('tenant', 'Karma');
    mockUnread = 0;
    const none = await show(<BottomTabBar />);
    expect(screen.queryByTestId('tab-dot-notifications')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Alerts tab' })).toBeTruthy();
    await none.unmount();
    mockUnread = 2;
    await show(<BottomTabBar />);
    expect(screen.getByTestId('tab-dot-notifications')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Alerts tab, 2 unread' })).toBeTruthy();
  });
});

describe('Pressable styles', () => {
  // NativeWind drops function-style Pressable styles on devices, which removes the whole layout.
  it.each([
    'bottom-tab-bar',
    'explore-home',
    'explore-stays-section',
    'featured-residences-carousel',
    'floating-tab-bar',
    'home-chip',
    'home-footer',
    'home-footer-banner',
    'home-hero',
    'home-owner-cta',
    'home-section-header',
    'home-stay-card',
    'home-student-belts',
    'home-top-bar',
    'home-trust-section',
    'home-visit-checklist',
    'home-visit-guide',
    'public-property-card',
    'stay-tags',
    'visits-banner',
  ])('%s uses plain styles only', (name) => {
    const source = fs.readFileSync(path.join(__dirname, `../components/${name}.tsx`), 'utf8');
    expect(source).not.toMatch(/[sS]tyle=\{\s*(?:\([^)]*\)|\w+)\s*=>/);
    expect(source).not.toMatch(/[sS]tyle=\{\s*function/);
  });
});
