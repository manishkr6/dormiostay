import fs from 'fs';
import path from 'path';
import React from 'react';
import { Share, StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import '../test-support/query-notifications';
import { ExploreHome } from '../components/explore-home';
import { BottomTabBar } from '../components/bottom-tab-bar';
import { HomeStayCard } from '../components/home-stay-card';
import { shelfSizes, StayShelf } from '../components/stay-shelf';

const mockPush = jest.fn();
const mockDismissTo = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), dismissTo: mockDismissTo }),
  useFocusEffect: () => undefined,
}));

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

  it('swaps in the compact bar only after the search has scrolled away', async () => {
    await show(<ExploreHome />);
    await screen.findByText('No stays in Tadong yet');
    await fireEvent(screen.getByTestId('home-hero'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 400, width: 320, height: 160 } },
    });
    let page = screen.getByTestId('home-hero').parent;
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
  it('orders search, shortcuts, featured, stays, banner, promise and the host card', async () => {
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
      'Featured Residences',
      'Explore Stays',
      'Browse by Student Belt',
      'How Visits Work',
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
      'Request',
      'Review',
      'Call owner',
      'Zero brokerage • 100% Free',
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

describe('Explore Stays row', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const RN = require('react-native') as typeof import('react-native');
  const many = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ ...live, id: `p${i}`, name: `Stay ${i}` }));
  const screenWidth = (width: number) =>
    jest
      .spyOn(RN, 'useWindowDimensions')
      .mockReturnValue({ width, height: 800, scale: 3, fontScale: 1 });
  const shelf = () => screen.getByTestId('stay-shelf');
  const exploreAll = () =>
    screen.getByRole('button', { name: 'Explore all stays, full list and map' });

  it('shows at most six stays, then a way to all of them with the chosen filter', async () => {
    respond(many(9));
    await show(<ExploreHome />);
    await screen.findByText('Stay 0');
    expect(within(shelf()).getAllByText(/^Stay \d$/)).toHaveLength(6);
    expect(shelf().props.horizontal).toBe(true);
    expect(within(shelf()).getByTestId('explore-all-card')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Filter: Girls' }));
    await screen.findByText('Stay 0');
    await fireEvent.press(exploreAll());
    const [target] = mockPush.mock.calls.at(-1)!;
    // No `focus`, which is what opens the keyboard on Explore.
    expect(target).toEqual({
      pathname: '/search',
      params: { location_id: TADONG, gender_policy: 'girls' },
    });
    await fireEvent.press(screen.getByRole('button', { name: 'View all stays' }));
    expect(mockPush.mock.calls.at(-1)![0]).toEqual(target);
  });

  it('goes back to the first stay when the search changes, and only then', async () => {
    const refs = jest.spyOn(React, 'useRef');
    const row = (searchKey: string) => (
      <StayShelf
        items={many(3)}
        searchKey={searchKey}
        cardActions={() => ({})}
        onExploreAll={jest.fn()}
      />
    );
    const view = await render(row('all'));
    const scroller = refs.mock.results
      .map(({ value }) => (value as { current: { scrollTo?: () => void } | null }).current)
      .find((current) => typeof current?.scrollTo === 'function')!;
    const scrollTo = jest.spyOn(scroller as { scrollTo: (to: object) => void }, 'scrollTo');
    await view.rerender(row('all'));
    expect(scrollTo).not.toHaveBeenCalled();
    await view.rerender(row('girls'));
    expect(scrollTo.mock.calls).toEqual([[{ x: 0, animated: expect.any(Boolean) }]]);
  });

  it('keeps the empty state out of the row, and always offers a next step', async () => {
    await show(<ExploreHome />);
    expect(await screen.findByText('No stays in Tadong yet')).toBeTruthy();
    expect(screen.queryByTestId('stay-shelf')).toBeNull();
    expect(screen.queryByTestId('explore-all-card')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Browse all Sikkim' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Open Explore' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/search', params: {} });
  });

  it('keeps one stay at the normal width, without a scroll cue', async () => {
    screenWidth(393);
    respond(many(1));
    const one = await show(<ExploreHome />);
    const width = () => {
      let node = screen.getByRole('button', { name: /^Stay 0\./ }).parent;
      while (node && StyleSheet.flatten(node.props.style)?.width === undefined) node = node.parent;
      return StyleSheet.flatten(node?.props.style).width;
    };
    await screen.findByText('Stay 0');
    expect(width()).toBe(244);
    expect(exploreAll()).toBeTruthy();
    expect(screen.queryByTestId('shelf-progress')).toBeNull();
    await one.unmount();
    respond(many(2));
    await show(<ExploreHome />);
    await screen.findByText('Stay 0');
    expect(width()).toBe(244);
    expect(screen.getByTestId('shelf-progress', { includeHiddenElements: true })).toBeTruthy();
  });

  it.each([320, 360, 393, 430])('leaves a clear part of the next card at %i pt', (width) => {
    const { card, end, content, max, stops } = shelfSizes(width, 3);
    const peek = (width - 20 - card - 12) / width;
    expect(peek).toBeGreaterThanOrEqual(0.25);
    expect(peek).toBeLessThanOrEqual(0.32);
    // Each stop puts a card on the margin; the last one shows the whole end card.
    expect(stops).toEqual([0, card + 12, 2 * (card + 12), max]);
    expect(content - 20 - end - max).toBeGreaterThanOrEqual(0);
    expect(content - 20 - max).toBe(width - 20);
  });

  it('makes all cards equally tall, with the price at the bottom edge', async () => {
    respond([
      live,
      {
        ...live,
        id: 'p2',
        name: 'With Wi-Fi',
        amenities: [
          { id: 'a', name: 'Wi-Fi', icon: 'wifi' },
          { id: 'b', name: 'Meals', icon: 'utensils' },
        ],
      },
    ]);
    await show(<ExploreHome />);
    await screen.findByText('Live Stay');
    expect(StyleSheet.flatten(shelf().props.contentContainerStyle)).toMatchObject({
      flexDirection: 'row',
      alignItems: 'stretch',
    });
    expect(screen.getByText('Double · Wi-Fi · Meals')).toBeTruthy();
    for (const price of screen.getAllByText('₹6,000/mo')) {
      const foot = price.parent!.parent!;
      expect(foot).toHaveStyle({ marginTop: 'auto' });
      expect(foot.parent).toHaveStyle({ flexGrow: 1 });
    }
  });

  it('holds the place of the row while stays load', async () => {
    mockApiClient.mockImplementation(async (url: string) => {
      if (url.startsWith('/properties')) return new Promise(() => undefined);
      return { items: [] };
    });
    await show(<ExploreHome />);
    expect(await screen.findByLabelText('Loading stays')).toBeTruthy();
    const skeletons = screen.getAllByTestId('stay-skeleton');
    expect(skeletons).toHaveLength(3);
    expect(skeletons[0]).toHaveStyle({ borderRadius: 16 });
  });
});

describe('Room under the Home content', () => {
  it.each([
    ['an iPhone home indicator', 34, 90],
    ['Android gesture navigation', 24, 80],
    ['Android buttons or no inset', 0, 76],
  ])('covers everything behind and under the bar with %s', async (_name, bottom, barTop) => {
    await render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}
      >
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 47, left: 0, right: 0, bottom },
          }}
        >
          <ExploreHome />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
    await screen.findByText('No stays in Tadong yet');
    const solid = screen.getByTestId('tab-bar-backdrop-solid');
    expect(solid).toHaveStyle({ height: barTop, backgroundColor: '#f6f6fb' });
    expect(solid.props.onStartShouldSetResponder()).toBe(true);
    const frame = StyleSheet.flatten(screen.getByTestId('tab-bar-backdrop').props.style);
    expect(frame.bottom).toBe(0);
    // The page ends in enough space to lift its last line above the fade as well.
    expect(
      StyleSheet.flatten(screen.getByTestId('home-end').props.style).height,
    ).toBeGreaterThanOrEqual(Number(frame.height));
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

  it('gives each stay type and Verified its own readable colours', async () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const c = parseInt(hex.slice(at, at + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const backgrounds = new Set<string>();
    for (const [policy, label] of [
      ['girls', 'Girls'],
      ['boys', 'Boys'],
      ['coed', 'Co-ed'],
    ] as const) {
      const view = await card({ gender_policy: policy, verification_status: 'verified' });
      for (const text of [label, 'Verified']) {
        const tag = screen.getByText(text);
        const background = StyleSheet.flatten(tag.parent!.props.style).backgroundColor as string;
        const dark = luminance(StyleSheet.flatten(tag.props.style).color as string);
        expect((luminance(background) + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
        backgrounds.add(background);
      }
      await view.unmount();
    }
    expect(backgrounds.size).toBe(4);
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

  it('gives guests and students the same five tabs, and owners their own', async () => {
    const labels = () => screen.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel);
    const student = ['Home tab', 'Explore tab', 'Saved tab', 'Visits tab', 'Alerts tab'];
    const guest = await show(<BottomTabBar />);
    expect(labels()).toEqual(student);
    await fireEvent.press(screen.getByRole('tab', { name: 'Explore tab' }));
    expect(mockPush).toHaveBeenLastCalledWith('/search');
    await guest.unmount();

    signIn('tenant', 'Karma');
    const tenant = await show(<BottomTabBar />);
    expect(labels()).toEqual(student);
    await tenant.unmount();

    signIn('owner', 'Karma');
    await show(<BottomTabBar />);
    expect(labels()).toEqual([
      'Home tab',
      'Explore tab',
      'Workspace tab',
      'Alerts tab',
      'Account tab',
    ]);
  });

  it('goes back to Home from Explore, but asks a guest to sign in on top of it', async () => {
    await show(<BottomTabBar activeTab="explore" />);
    await fireEvent.press(screen.getByRole('tab', { name: 'Home tab' }));
    expect(mockDismissTo).toHaveBeenLastCalledWith('/');
    await fireEvent.press(screen.getByRole('tab', { name: 'Saved tab' }));
    expect(mockPush).toHaveBeenLastCalledWith('/tenant/saved');
  });
});

describe('Pressable styles', () => {
  // NativeWind drops function-style Pressable styles on devices, which removes the whole layout.
  it.each([
    'bottom-tab-bar',
    'explore-home',
    'explore/explore-header',
    'explore/explore-screen',
    'explore/stay-row',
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
    'map/property-map-view',
    'map/results-sheet',
    'place-results',
    'public-property-card',
    'search-filter-sheet',
    'search-modal',
    'search-sort-sheet',
    'spring-sheet',
    'stay-shelf',
    'stay-tags',
    'stays-empty-state',
    'tab-bar-backdrop',
    'visits-banner',
    '../../app/search',
    '../../app/tenant/_layout',
    '../../app/tenant/explore',
    '../../app/tenant/profile',
  ])('%s uses plain styles only', (name) => {
    const source = fs.readFileSync(path.join(__dirname, `../components/${name}.tsx`), 'utf8');
    expect(source).not.toMatch(/[sS]tyle=\{\s*(?:\([^)]*\)|\w+)\s*=>/);
    expect(source).not.toMatch(/[sS]tyle=\{\s*function/);
  });
});
