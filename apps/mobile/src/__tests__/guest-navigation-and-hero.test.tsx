import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FeedbackProvider } from '../providers/feedback';
import { SessionProvider } from '../providers/session-context';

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
import { AuthGateModal } from '../components/auth-gate-modal';
import ExploreScreen from '../../app/index';
import TenantSavedScreen from '../../app/tenant/saved';
import TenantVisitsScreen from '../../app/tenant/visits';
import TenantProfileScreen from '../../app/tenant/profile';
import PropertyPreviewScreen from '../../app/property-preview';
import { MOCK_LISTINGS } from '../fixtures/mock-listings';

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const renderWithProviders = async (ui: React.ReactElement) => {
  return await render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <SessionProvider>
        <FeedbackProvider>{ui}</FeedbackProvider>
      </SessionProvider>
    </SafeAreaProvider>,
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

  describe('Guest Explore Screen', () => {
    it('renders hero, approved quick filter cards, and accommodations without login', async () => {
      const { getByText, getByLabelText, getAllByText } = await render(
        <SafeAreaProvider initialMetrics={safeAreaMetrics}>
          <ExploreScreen />
        </SafeAreaProvider>,
      );

      // Hero headline & subtitle
      expect(getByText(/Find a place that/)).toBeTruthy();
      expect(getByText('home.')).toBeTruthy();
      expect(
        getByText('Discover verified PGs, hostels and student stays near your campus.'),
      ).toBeTruthy();

      // Quick discovery pastel cards
      expect(getByLabelText('Filter: Near Campus')).toBeTruthy();
      expect(getByLabelText('Filter: Under ₹8,000')).toBeTruthy();
      expect(getByLabelText('Filter: Girls PG')).toBeTruthy();
      expect(getByLabelText('Filter: Boys PG')).toBeTruthy();

      // Featured stay & categories
      expect(getByText('Featured Stay')).toBeTruthy();
      expect(getByText('Mountain View Residency')).toBeTruthy();
      expect(getByText('Explore your kind of stay')).toBeTruthy();
      expect(getByText('Handpicked for you')).toBeTruthy();

      // Standard listing cards are visible
      expect(getAllByText('Pine Ridge Student Residency').length).toBeGreaterThan(0);
    });

    it('opens AuthGateModal when a guest taps save on a property card', async () => {
      const { getAllByLabelText, getByText } = await renderWithProviders(<ExploreScreen />);

      const saveButtons = getAllByLabelText(/Save .* to favorites|Save Mountain View Residency/i);
      expect(saveButtons.length).toBeGreaterThan(0);
      fireEvent.press(saveButtons[0]!);

      // Auth gate modal appears with explanation
      await waitFor(() => {
        expect(getByText(/Sign in to save this stay/i)).toBeTruthy();
      });
      expect(getByText('Sign in')).toBeTruthy();
      expect(getByText('Create student account')).toBeTruthy();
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
      expect(getByText('Campus Guides')).toBeTruthy();
      expect(getByText('Safety & Student Support')).toBeTruthy();
      expect(getByText('Frequently Asked Questions')).toBeTruthy();

      // Docked bottom tab bar remains visible
      expect(getByLabelText('Profile tab')).toBeTruthy();
    });
  });

  describe('Property Preview Screen Navigation & Auth Gates', () => {
    it('renders custom Explore return navigation button and bottom navigation', async () => {
      const { getByRole, getAllByText, getByLabelText } = await renderWithProviders(
        <PropertyPreviewScreen />,
      );

      expect(getByRole('button', { name: 'Back to Explore' })).toBeTruthy();
      expect(getAllByText('Explore').length).toBeGreaterThan(0);
      expect(getByLabelText('Explore tab')).toBeTruthy();
    });

    it('triggers AuthGateModal when guest attempts to request a visit', async () => {
      const { getByRole, getByText } = await renderWithProviders(<PropertyPreviewScreen />);

      const requestVisitBtn = getByRole('button', { name: 'Request a Free Visit' });
      fireEvent.press(requestVisitBtn);

      await waitFor(() => {
        expect(getByText('Sign in to request a visit')).toBeTruthy();
      });
      expect(getByText('Sign in')).toBeTruthy();
      expect(getByText('Create student account')).toBeTruthy();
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
  });
});
