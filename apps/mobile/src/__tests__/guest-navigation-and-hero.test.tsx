import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FeedbackProvider } from '../providers/feedback';
import { SessionProvider } from '../providers/session-context';

const mockCatalog = { southName: 'College Town' };
const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

jest.mock('../fixtures/mock-listings', () => {
  const data = jest.requireActual<typeof import('../fixtures/mock-listings')>(
    '../fixtures/mock-listings',
  );
  return {
    ...data,
    MOCK_LISTINGS: data.MOCK_LISTINGS.map((listing) =>
      listing.id === 'prop-pg-006'
        ? { ...listing, categoryId: '59daf4c5-643d-482a-93fd-0cd05ea2d17a' }
        : listing,
    ),
  };
});
jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    locations: {
      data: [
        { id: 'north', name: 'North District', parent_id: null, type: 'district' },
        { id: 'south', name: 'South District', parent_id: null, type: 'district' },
        {
          id: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
          name: 'College Town',
          parent_id: 'north',
          type: 'city',
        },
        {
          id: '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd',
          name: mockCatalog.southName,
          parent_id: 'south',
          type: 'city',
        },
      ],
    },
    institutions: {
      data: [
        {
          id: '0d7f3a52-0f5e-4c1b-9a43-5a1c2d3e4f50',
          name: 'Sikkim University',
          location_id: '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd',
          aliases: [],
          latitude: 27.3,
          longitude: 88.6,
        },
        {
          id: '1e8f4b63-1f6f-4d2c-8b54-6b2d3e4f5a61',
          name: 'Hill College',
          location_id: '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd',
          aliases: [],
          latitude: null,
          longitude: null,
        },
      ],
    },
    amenities: { data: [] },
    categories: {
      data: [
        { id: '59daf4c5-643d-482a-93fd-0cd05ea2d17a', name: 'Student Studios' },
        { id: 'b642c8e1-b894-45d2-9744-906c1142cc53', name: 'New Dorms' },
        { id: '2cc82ad7-5c10-4703-8ede-3d2ac1ced42a', name: 'Boys PG' },
      ],
    },
  }),
}));
// Router mock handlers
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

// Mock expo-router without loading untransformed ESM node_modules
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: (...args: unknown[]) => mockPush(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    back: (...args: unknown[]) => mockBack(...args),
  }),
  useLocalSearchParams: () => ({}),
  Redirect: ({ href }: { href: string }) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Text } = require('react-native');
    return <Text testID="redirect-target">{`Redirect:${href}`}</Text>;
  },
}));

// Mock useReducedMotion to disable timers and loops during navigation tests
jest.mock('../hooks/use-reduced-motion', () => ({
  useReducedMotion: () => true,
}));

import { BottomTabBar } from '../components/bottom-tab-bar';
import { QuickFilterCards } from '../components/quick-filter-cards';
import { AuthGateModal } from '../components/auth-gate-modal';
import ExploreScreen from '../../app/index';
import TenantSavedScreen from '../../app/tenant/saved';
import TenantVisitsScreen from '../../app/tenant/visits';
import TenantProfileScreen from '../../app/tenant/profile';
import { MOCK_LISTINGS } from '../fixtures/mock-listings';
import { ApiError } from '../lib/api-client';

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const renderWithProviders = async (ui: React.ReactElement) => {
  // A fresh QueryClient per render keeps cached discovery responses from leaking between tests.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return await render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <SessionProvider>
          <FeedbackProvider>{ui}</FeedbackProvider>
        </SessionProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
};

describe('V5 Guest Navigation & Authentication Gates', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('BottomTabBar Persistence', () => {
    it('renders all 5 consumer tabs with proper accessibility attributes', async () => {
      const { getByLabelText } = await render(
        <SafeAreaProvider initialMetrics={safeAreaMetrics}>
          <BottomTabBar activeTab="explore" />
        </SafeAreaProvider>,
      );

      expect(getByLabelText('Main Navigation Tabs')).toBeTruthy();
      expect(getByLabelText('Explore tab')).toBeTruthy();
      expect(getByLabelText('Saved tab')).toBeTruthy();
      expect(getByLabelText('Visits tab')).toBeTruthy();
      expect(getByLabelText('Notifications tab')).toBeTruthy();
      expect(getByLabelText('Profile tab')).toBeTruthy();
    });

    it('navigates to the corresponding consumer destination on tab press', async () => {
      const { getByRole } = await render(
        <SafeAreaProvider initialMetrics={safeAreaMetrics}>
          <BottomTabBar activeTab="explore" />
        </SafeAreaProvider>,
      );

      fireEvent.press(getByRole('tab', { name: 'Saved tab' }));
      expect(mockPush).toHaveBeenCalledWith('/tenant/saved');
    });
  });

  describe('Enlarged system text (Astra T-25M)', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const RN = require('react-native') as typeof import('react-native');
    const scaled = (fontScale: number) =>
      jest
        .spyOn(RN, 'useWindowDimensions')
        .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
    afterEach(() => jest.restoreAllMocks());

    const shrinkingProps = (texts: { props: Record<string, unknown> }[]) =>
      texts.filter(
        (node) =>
          node.props.adjustsFontSizeToFit !== undefined ||
          node.props.minimumFontScale !== undefined ||
          node.props.numberOfLines !== undefined,
      );

    it.each([1, 2])(
      'tab labels and quick-filter labels never shrink text (fontScale %s)',
      async (fs) => {
        scaled(fs);
        const view = await render(
          <SafeAreaProvider initialMetrics={safeAreaMetrics}>
            <QuickFilterCards onSelectFilter={jest.fn()} />
            <BottomTabBar activeTab="explore" />
          </SafeAreaProvider>,
        );
        const labels = ['Near Campus', 'Girls PG', 'Boys PG', 'Explore', 'Saved', 'Profile'].map(
          (label) => view.getByText(label),
        );
        expect(shrinkingProps(labels)).toEqual([]);
        for (const name of ['Explore', 'Saved', 'Visits', 'Notifications', 'Profile'])
          expect(view.getByRole('tab', { name: `${name} tab` })).toBeTruthy();
      },
    );

    it('lets quick-filter cards wrap into two columns and grow at large text sizes', async () => {
      scaled(2);
      const view = await render(<QuickFilterCards onSelectFilter={jest.fn()} />);
      const card = view.getByRole('button', { name: 'Filter: Near Campus' });
      expect(card).toHaveStyle({ flexBasis: '45%' });
      expect(card.parent?.props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ flexWrap: 'wrap' })]),
      );
      const inner = view.getByText('Near Campus').parent!;
      expect(inner).not.toHaveStyle({ height: 84 });
      expect(inner).toHaveStyle({ minHeight: 84 });
    });

    it('keeps the default single-row V6 layout at normal text size', async () => {
      scaled(1);
      const view = await render(<QuickFilterCards onSelectFilter={jest.fn()} />);
      expect(view.getByRole('button', { name: 'Filter: Near Campus' })).not.toHaveStyle({
        flexBasis: '45%',
      });
    });
  });

  describe('Guest Explore Screen', () => {
    const LOC = '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd';
    const INST = '0d7f3a52-0f5e-4c1b-9a43-5a1c2d3e4f50';
    const railItem = (n: number) => ({
      id: `p${n}`,
      name: `Stay ${n}`,
      slug: `stay-${n}`,
      category_id: 'c1',
      category_name: 'PG',
      gender_policy: 'girls',
      verification_status: 'verified',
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
    });
    const respond = (
      homepage: unknown = {
        hero_title: 'Find a place that feels like home.',
        hero_subtitle: 'Discover verified PGs, hostels and student stays near your campus.',
        budget_threshold: 9000,
        sections: [],
      },
    ) =>
      mockApiClient.mockImplementation(async (path: string) => {
        if (path === '/homepage') return homepage;
        if (path.includes('verified_only=true'))
          return { items: [railItem(1)], total: 1, page: 1, page_size: 12 };
        return { items: [railItem(2)], total: 1, page: 1, page_size: 12 };
      });

    beforeEach(() => mockApiClient.mockReset());

    it('renders the hero, quick filters and API-backed rails without login or sample data', async () => {
      respond();
      const page = await renderWithProviders(<ExploreScreen />);
      expect(page.getByText(/Find a place that/)).toBeTruthy();
      expect(page.getByText('home.')).toBeTruthy();
      expect(
        page.getByText('Discover verified PGs, hostels and student stays near your campus.'),
      ).toBeTruthy();
      expect(page.getByLabelText('Filter: Near Campus')).toBeTruthy();
      expect(await page.findByLabelText('Filter: Up to ₹9,000')).toBeTruthy();
      expect(page.getByLabelText('Filter: Girls PG')).toBeTruthy();
      expect(page.getByLabelText('Filter: Boys PG')).toBeTruthy();
      expect(page.getByText('Verified stays')).toBeTruthy();
      expect(page.getByText('Budget-friendly stays')).toBeTruthy();
      expect(await page.findByText('Stay 1')).toBeTruthy();
      expect(await page.findByText('Stay 2')).toBeTruthy();
      // No sponsorship, editorial or sample listings on the production home.
      expect(page.queryByText('Featured Stay')).toBeNull();
      expect(page.queryByText(/Editor/)).toBeNull();
      expect(page.queryByText('Handpicked for you')).toBeNull();
      expect(page.queryByText('Pine Ridge Student Residency')).toBeNull();
      const paths = mockApiClient.mock.calls.map(([path]) => path as string);
      expect(paths).toEqual(
        expect.arrayContaining([
          '/homepage',
          '/properties?verified_only=true&sort=recent&page=1',
          '/properties?max_rent=9000&sort=price_asc&page=1',
        ]),
      );
      for (const call of mockApiClient.mock.calls)
        expect(call[1]).toMatchObject({ skipAuth: true });
    });

    it('routes every discovery entry point to supported search filters', async () => {
      respond();
      const page = await renderWithProviders(<ExploreScreen />);
      const press = async (name: string | RegExp) => {
        await fireEvent.press(await page.findByRole('button', { name }));
      };
      const lastPush = () => mockPush.mock.calls[mockPush.mock.calls.length - 1]?.[0];
      await press('Filter: Up to ₹9,000');
      expect(lastPush()).toEqual({ pathname: '/search', params: { max_rent: '9000' } });
      await press('Filter: Girls PG');
      expect(lastPush()).toEqual({ pathname: '/search', params: { gender_policy: 'girls' } });
      await press('Browse Co-ed stays');
      expect(lastPush()).toEqual({ pathname: '/search', params: { gender_policy: 'coed' } });
      await press('Browse Beds available');
      expect(lastPush()).toEqual({ pathname: '/search', params: { available_only: 'true' } });
      expect(page.queryByRole('button', { name: /co-living/i })).toBeNull();
      await press('Stays in College Town · South District');
      expect(lastPush()).toEqual({ pathname: '/search', params: { location_id: LOC } });
      await press('See all verified stays');
      expect(lastPush()).toEqual({ pathname: '/search', params: { verified_only: 'true' } });
      await press('Explore all stays');
      expect(lastPush()).toEqual({ pathname: '/search', params: {} });
      await press(/^Stay 1\./);
      expect(lastPush()).toEqual({ pathname: '/properties/[slug]', params: { slug: 'stay-1' } });
    });

    it('selects a campus or free-text area from the selector, never a property name', async () => {
      respond();
      const page = await renderWithProviders(<ExploreScreen />);
      await fireEvent.press(page.getByRole('button', { name: 'Filter: Near Campus' }));
      await fireEvent.press(
        await page.findByRole('button', { name: /^Stays near Sikkim University/ }),
      );
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/search',
        params: { institution_id: INST, sort: 'distance' },
      });
      // A campus without public coordinates is searched without the distance sort the API refuses.
      await fireEvent.press(page.getByRole('button', { name: 'Filter: Near Campus' }));
      await fireEvent.press(await page.findByRole('button', { name: /^Stays near Hill College/ }));
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/search',
        params: { institution_id: '1e8f4b63-1f6f-4d2c-8b54-6b2d3e4f5a61' },
      });
      await fireEvent.press(page.getByRole('button', { name: /^Search stays/ }));
      await fireEvent.changeText(page.getByLabelText('Search areas and campuses'), '  Deorali  ');
      await fireEvent.press(
        page.getByRole('button', { name: 'Search stays matching the area “Deorali”' }),
      );
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/search',
        params: { location_query: 'Deorali' },
      });
    });

    it('shows rail failures and disabled discovery instead of empty or sample results', async () => {
      mockApiClient.mockImplementation(async (path: string) => {
        if (path === '/homepage') throw new ApiError('NOT_FOUND', 'x', 404);
        if (path.includes('verified_only')) throw new ApiError('NOT_FOUND', 'x', 404);
        throw new ApiError('SERVER', 'x', 503);
      });
      const page = await renderWithProviders(<ExploreScreen />);
      expect(await page.findByText('Public search is not enabled yet')).toBeTruthy();
      expect(await page.findByText('Could not load properties')).toBeTruthy();
      expect(page.getByRole('button', { name: 'Retry Budget-friendly stays' })).toBeTruthy();
      expect(page.queryByText('No stays here yet')).toBeNull();
      // Homepage fallback keeps the default budget.
      expect(page.getByLabelText('Filter: Up to ₹8,000')).toBeTruthy();
    });

    it('opens AuthGateModal when a guest taps save, without simulating a save', async () => {
      respond();
      const page = await renderWithProviders(<ExploreScreen />);
      await fireEvent.press(await page.findByRole('button', { name: 'Save Stay 1' }));
      await waitFor(() => {
        expect(page.getByText(/Sign in to save Stay 1/i)).toBeTruthy();
      });
      expect(page.getByText('Create student account')).toBeTruthy();
      expect(page.queryByText('Saved to your favorites')).toBeNull();
    });
  });

  describe('Guest Saved Stays Screen', () => {
    it('shows welcoming sign-in required presentation without fictional account data', async () => {
      const { getByText, getByLabelText } = await renderWithProviders(<TenantSavedScreen />);

      expect(getByText('Save your favourite stays')).toBeTruthy();
      expect(
        getByText(
          'Sign in to keep track of student PGs near your campus, compare room sharing options, and receive live availability alerts.',
        ),
      ).toBeTruthy();

      expect(getByText('Sign in to your account')).toBeTruthy();
      expect(getByText('Create student account')).toBeTruthy();
      expect(getByText('Continue exploring')).toBeTruthy();

      // Docked bottom tab bar remains visible
      expect(getByLabelText('Saved tab')).toBeTruthy();
    });

    it('navigates to login when tapping sign in from Saved screen', async () => {
      const { getByText } = await renderWithProviders(<TenantSavedScreen />);

      fireEvent.press(getByText('Sign in to your account'));
      expect(mockPush).toHaveBeenCalledWith('/auth/login');
    });
  });

  describe('Guest Visits Screen', () => {
    it('shows contextual sign-in required presentation for visit management', async () => {
      const { getByText, getByLabelText } = await renderWithProviders(<TenantVisitsScreen />);

      expect(getByText('Schedule & manage campus visits')).toBeTruthy();
      expect(
        getByText(
          'Sign in to book in-person room inspections, verify accommodation amenities, and track confirmation status directly with property owners.',
        ),
      ).toBeTruthy();

      expect(getByText('Sign in to your account')).toBeTruthy();
      expect(getByText('Create student account')).toBeTruthy();
      expect(getByText('Browse available stays')).toBeTruthy();

      // Docked bottom tab bar remains visible
      expect(getByLabelText('Visits tab')).toBeTruthy();
    });
  });

  describe('Guest Profile Screen', () => {
    it('shows genuine guest state with auth actions and public Sikkim guides', async () => {
      const { getByText, getByLabelText } = await renderWithProviders(<TenantProfileScreen />);

      expect(getByText('Guest Session')).toBeTruthy();
      expect(getByText('Welcome to DormioStay')).toBeTruthy();
      expect(getByText('Sign in')).toBeTruthy();
      expect(getByText('Create student account')).toBeTruthy();

      // Public guides
      expect(getByText('How DormioStay Works')).toBeTruthy();
      expect(getByText('Help & Support')).toBeTruthy();
      expect(getByText('Safety & Student Support')).toBeTruthy();
      expect(getByText('Frequently Asked Questions')).toBeTruthy();

      // Docked bottom tab bar remains visible
      expect(getByLabelText('Profile tab')).toBeTruthy();
    });
  });

  describe('Retired mock property preview (T-27M)', () => {
    it('no longer ships the mock preview route', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fs = require('fs') as typeof import('fs');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const path = require('path') as typeof import('path');
      expect(fs.existsSync(path.join(__dirname, '../../app/property-preview.tsx'))).toBe(false);
    });
  });

  describe('AuthGateModal In-Context Behavior', () => {
    const sampleProperty = MOCK_LISTINGS[0]!;

    it('renders property preview inside modal when property is provided', async () => {
      const { getByText } = await renderWithProviders(
        <AuthGateModal
          visible={true}
          onClose={jest.fn()}
          title="Sign in to save this stay"
          property={sampleProperty}
        />,
      );

      expect(getByText('Sign in to save this stay')).toBeTruthy();
      expect(getByText(sampleProperty.name)).toBeTruthy();
      expect(getByText(/Tadong/)).toBeTruthy();
      expect(getByText('Continue exploring')).toBeTruthy();
    });

    it('exposes the title and every action on its own, with no element around them (M1)', async () => {
      const onClose = jest.fn();
      const view = await renderWithProviders(
        <AuthGateModal visible onClose={onClose} title="Sign in to save this stay" />,
      );

      expect(view.getByRole('header', { name: 'Sign in to save this stay' })).toBeTruthy();
      const actions = [
        'Close sign in dialog',
        'Sign in',
        'Create student account',
        'Continue exploring without signing in',
      ];
      expect(view.getAllByRole('button').map((one) => one.props.accessibilityLabel)).toEqual(
        actions,
      );
      // iOS hides everything inside an accessible element, so no ancestor may be one.
      for (const name of actions) {
        let parent = view.getByRole('button', { name }).parent;
        for (; parent; parent = parent.parent) expect(parent.props.accessible).not.toBe(true);
      }

      // Screen readers stay inside the dialog; the backdrop is for touch only.
      expect(view.getByTestId('auth-gate-dialog').props.accessibilityViewIsModal).toBe(true);
      await fireEvent.press(view.getByText('Sign in to save this stay'));
      expect(onClose).not.toHaveBeenCalled();
      await fireEvent.press(
        view.getByTestId('auth-gate-backdrop', { includeHiddenElements: true }),
      );
      expect(onClose).toHaveBeenCalledTimes(1);

      await fireEvent.press(view.getByRole('button', { name: 'Sign in' }));
      expect(mockPush).toHaveBeenCalledWith('/auth/login');
    });
  });
});
