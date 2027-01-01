// Wraps components as on a device, where NativeWind drops a style given as a function.
import 'react-native-css-interop/dist/runtime/components';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import React from 'react';
import { Alert, Platform, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import OwnerAccountScreen from '../../app/owner/account';
import TenantProfileScreen from '../../app/tenant/profile';
import { ApiError } from '../lib/api-client';
import * as authApi from '../lib/auth-api';
import { secureAuthStore } from '../lib/secure-auth-store';
import Constants from 'expo-constants';
import { setStatusBarStyle } from 'expo-status-bar';
import * as profileApi from '../lib/profile-api';
import { useAuth } from '../providers/auth-context';
import { useOptionalNotifications } from '../providers/notifications-context';
import { useSession } from '../providers/session-context';
import { tokens as t } from '../theme';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 390, height: 844, scale: 3, fontScale: 1 })),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '0.1.0' } },
}));

jest.mock('expo-status-bar', () => ({
  setStatusBarStyle: jest.fn(),
}));

jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
  useFocusEffect: jest.fn((effect: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(effect, [effect]);
  }),
}));

jest.mock('../providers/notifications-context', () => ({
  useOptionalNotifications: jest.fn(() => null),
}));

jest.mock('../providers/auth-context', () => {
  const useAuth = jest.fn();
  return {
    useAuth,
    useOptionalAuth: () => useAuth(),
  };
});

jest.mock('../providers/session-context', () => ({
  useSession: jest.fn(),
}));

jest.mock('../lib/profile-api', () => {
  const actual = jest.requireActual('../lib/profile-api');
  return {
    ...actual,
    getMyProfileApi: jest.fn(),
    updateMyProfileApi: jest.fn(),
  };
});

const mockedUseRouter = jest.mocked(useRouter);
const mockedUseAuth = jest.mocked(useAuth);
const mockedUseSession = jest.mocked(useSession);
const mockedUseOptionalNotifications = jest.mocked(useOptionalNotifications);
const mockedSetStatusBarStyle = jest.mocked(setStatusBarStyle);
const mockedGetProfile = jest.mocked(profileApi.getMyProfileApi);
const mockedUpdateProfile = jest.mocked(profileApi.updateMyProfileApi);

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
}

async function renderWithProviders(ui: React.ReactElement, client = createTestQueryClient()) {
  const rendered = await render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>{ui}</SafeAreaProvider>
    </QueryClientProvider>,
  );
  return {
    client,
    ...rendered,
  };
}

describe('Native Profile & Account Screens (T-14P)', () => {
  const mockPush = jest.fn();
  const mockNavigate = jest.fn();
  const mockReplace = jest.fn();
  const mockLogout = jest.fn().mockResolvedValue(undefined);
  const mockSyncProfile = jest.fn();
  const mockRefreshSession = jest.fn().mockResolvedValue(undefined);
  const mockSetIntendedDestination = jest.fn();

  const createdClients: QueryClient[] = [];
  function trackClient(client: QueryClient) {
    createdClients.push(client);
    return client;
  }

  afterEach(() => {
    cleanup();
    while (createdClients.length > 0) {
      createdClients.pop()?.clear();
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseOptionalNotifications.mockReturnValue(null);
    (Constants as { expoConfig: { version?: string } | null }).expoConfig = { version: '0.1.0' };
    mockedGetProfile.mockReset();
    mockedUpdateProfile.mockReset();
    mockedUseRouter.mockReturnValue({
      push: mockPush,
      navigate: mockNavigate,
      replace: mockReplace,
      back: jest.fn(),
    } as never);
  });

  it('renders Guest view on TenantProfileScreen without fetching protected profile API', async () => {
    mockedUseSession.mockReturnValue({
      isGuest: true,
      setIntendedDestination: mockSetIntendedDestination,
    } as never);
    mockedUseAuth.mockReturnValue({
      status: 'guest',
      user: null,
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      logout: mockLogout,
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
      refreshSession: mockRefreshSession,
    });

    const { getByText } = await renderWithProviders(<TenantProfileScreen />);

    expect(getByText('Guest Session')).toBeTruthy();
    expect(getByText('Sign in')).toBeTruthy();
    expect(mockedGetProfile).not.toHaveBeenCalled();

    await fireEvent.press(getByText('Sign in'));
    expect(mockSetIntendedDestination).toHaveBeenCalledWith('/tenant/profile');
    expect(mockPush).toHaveBeenCalledWith('/auth/login');
  });

  it('remeasures the Tenant header when the system text size changes', async () => {
    mockedUseSession.mockReturnValue({ isGuest: true } as never);
    const dimensions = jest.mocked(useWindowDimensions);
    const baseline = { width: 390, height: 844, scale: 3, fontScale: 1 };
    const view = () => (
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <TenantProfileScreen />
      </SafeAreaProvider>
    );
    const { rerender, getByText } = await render(view());
    const subtitle = 'Manage your personal information and student preferences';
    const originalSubtitle = getByText(subtitle);
    try {
      dimensions.mockReturnValue({ ...baseline, fontScale: 2 });
      await rerender(view());
      expect(getByText(subtitle)).not.toBe(originalSubtitle);
    } finally {
      dimensions.mockReturnValue(baseline);
    }
  });

  it('renders Tenant profile, validates budget inversion, and submits allowlisted PATCH', async () => {
    mockedUseSession.mockReturnValue({
      isGuest: false,
      setIntendedDestination: mockSetIntendedDestination,
    } as never);
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'tenant-1',
        email: 'aarav@dormiostay.test',
        role: 'tenant',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
      },
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      logout: mockLogout,
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
      refreshSession: mockRefreshSession,
    });

    mockedGetProfile.mockResolvedValue({
      account: {
        id: 'tenant-1',
        email: 'aarav@dormiostay.test',
        role: 'tenant',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
        owner_application_status: null,
      },
      profile: {
        full_name: 'Aarav Sharma',
        phone: '+91 98765 00001',
        avatar_url: null,
        gender: 'male',
        preferred_budget_min: 5000,
        preferred_budget_max: 10000,
        preferred_areas: ['Tadong'],
        institution_id: null,
      },
    });

    mockedUpdateProfile.mockResolvedValue({
      account: {
        id: 'tenant-1',
        email: 'aarav@dormiostay.test',
        role: 'tenant',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
        owner_application_status: null,
      },
      profile: {
        full_name: 'Aarav K. Sharma',
        phone: '+91 98765 00001',
        avatar_url: null,
        gender: 'non_binary',
        preferred_budget_min: 6000,
        preferred_budget_max: 12000,
        preferred_areas: ['Tadong', '5th Mile'],
        institution_id: null,
      },
    });

    const { findByText, getByLabelText, getByText, queryByText, queryByLabelText } =
      await renderWithProviders(<TenantProfileScreen />, trackClient(createTestQueryClient()));

    expect(await findByText('Aarav Sharma')).toBeTruthy();
    expect(getByText('aarav@dormiostay.test')).toBeTruthy();
    expect(getByLabelText('Back to Home')).toHaveStyle({ minHeight: 48 });
    // Tenant header card: name, role and verification, without the shared summary card.
    expect(getByText('Aarav Sharma')).toBeTruthy();
    expect(getByText('AS', { includeHiddenElements: true })).toBeTruthy();
    expect(getByLabelText('Student')).toBeTruthy();
    expect(getByLabelText('Email verified')).toBeTruthy();
    expect(getByLabelText('Sign Out')).toHaveStyle({ minHeight: 48 });
    expect(getByLabelText('Edit profile')).toBeTruthy();
    expect(getByLabelText('Saved stays')).toBeTruthy();
    expect(getByLabelText('My visits')).toBeTruthy();
    expect(getByLabelText('Alerts, View inbox')).toBeTruthy();
    expect(getByLabelText('Explore stays')).toBeTruthy();
    expect(getByLabelText('Personal info')).toBeTruthy();
    expect(getByLabelText('My reports')).toBeTruthy();
    expect(getByLabelText('Terms of Use')).toBeTruthy();
    expect(getByLabelText('Privacy Policy')).toBeTruthy();
    expect(getByLabelText('Verification Policy')).toBeTruthy();
    expect(getByLabelText('Contact')).toBeTruthy();
    expect(getByText('DormioStay · Version 0.1.0')).toBeTruthy();
    expect(mockedSetStatusBarStyle).toHaveBeenCalledWith('light', true);
    expect(queryByText('Account Summary')).toBeNull();
    // The editor stays closed until it is asked for.
    expect(getByText('₹5,000–₹10,000 · Tadong')).toBeTruthy();
    expect(queryByText('Contact details')).toBeNull();
    for (const field of ['Full name', 'Preferred areas', 'Save Changes'])
      expect(queryByLabelText(field)).toBeNull();
    await fireEvent.press(getByLabelText('Back to Home'));
    expect(mockNavigate).toHaveBeenCalledWith('/tenant');

    await fireEvent.press(getByLabelText('Edit profile'));
    expect(getByText('Contact details')).toBeTruthy();
    expect(getByLabelText('Save Changes')).toHaveStyle({ minWidth: 48, minHeight: 48 });
    await fireEvent.changeText(getByLabelText('Minimum monthly budget (INR)'), '15000');
    await fireEvent.changeText(getByLabelText('Maximum monthly budget (INR)'), '10000');
    await waitFor(() =>
      expect(getByLabelText('Save Changes').props.accessibilityState?.disabled).toBe(false),
    );
    await fireEvent.press(getByLabelText('Save Changes'));

    expect(
      await findByText('Maximum budget must be greater than or equal to minimum budget.'),
    ).toBeTruthy();
    expect(mockedUpdateProfile).not.toHaveBeenCalled();

    await fireEvent.changeText(getByLabelText('Full name'), 'Aarav K. Sharma');
    await fireEvent.press(getByLabelText('Gender: Non-binary'));
    await fireEvent.changeText(getByLabelText('Minimum monthly budget (INR)'), '6000');
    await fireEvent.changeText(getByLabelText('Maximum monthly budget (INR)'), '12000');
    await fireEvent.changeText(getByLabelText('Preferred areas'), 'Tadong, tadong, 5th Mile');
    await waitFor(() =>
      expect(getByLabelText('Save Changes').props.accessibilityState?.disabled).toBe(false),
    );
    await fireEvent.press(getByLabelText('Save Changes'));

    await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));
    expect(mockedUpdateProfile).toHaveBeenCalledWith(
      {
        full_name: 'Aarav K. Sharma',
        gender: 'non_binary',
        preferred_budget_min: 6000,
        preferred_budget_max: 12000,
        preferred_areas: ['Tadong', '5th Mile'],
      },
      'fixture',
      expect.anything(),
    );
    expect(await findByText('Profile updated')).toBeTruthy();
    expect(queryByLabelText('Full name')).toBeNull();
    expect(getByText('Aarav K. Sharma')).toBeTruthy();
    expect(getByText('₹6,000–₹12,000 · Tadong, 5th Mile')).toBeTruthy();
    await fireEvent.press(getByLabelText('Dismiss profile updated message'));
    expect(queryByText('Profile updated')).toBeNull();
    expect(mockSyncProfile).toHaveBeenCalledWith(
      'tenant-1',
      expect.objectContaining({ full_name: 'Aarav K. Sharma' }),
    );

    await fireEvent.press(getByLabelText('Change or Reset Password'));
    expect(mockPush).toHaveBeenCalledWith('/auth/forgot-password');

    await fireEvent.press(getByLabelText('Help & Safety Guides'));
    expect(mockPush).toHaveBeenCalledWith('/help');

    // The menu row names what is behind it: Help has no campus guides.
    mockPush.mockClear();
    expect(getByText('Common questions and how to contact DormioStay')).toBeTruthy();
    expect(queryByText(/Campus Guides|Majhitar/)).toBeNull();
    await fireEvent.press(getByLabelText('Help and support'));
    expect(mockPush).toHaveBeenCalledWith('/help');
  });

  it('shows live unread alert count, calm zero state, omits missing version, and wires bento actions', async () => {
    mockedUseSession.mockReturnValue({
      isGuest: false,
      setIntendedDestination: mockSetIntendedDestination,
    } as never);
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'tenant-1',
        email: 'aarav@dormiostay.test',
        role: 'tenant',
        status: 'active',
        email_verified: false,
        created_at: '2026-01-01T00:00:00Z',
      },
      profile: {
        full_name: 'Aarav Sharma',
        phone: null,
        avatar_url: null,
        gender: null,
        preferred_budget_min: null,
        preferred_budget_max: null,
        preferred_areas: [],
        institution_id: null,
      },
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      logout: mockLogout,
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
      refreshSession: mockRefreshSession,
    });
    mockedGetProfile.mockResolvedValue({
      account: {
        id: 'tenant-1',
        email: 'aarav@dormiostay.test',
        role: 'tenant',
        status: 'active',
        email_verified: false,
        created_at: '2026-01-01T00:00:00Z',
        owner_application_status: null,
      },
      profile: {
        full_name: 'Aarav Sharma',
        phone: null,
        avatar_url: null,
        gender: null,
        preferred_budget_min: null,
        preferred_budget_max: null,
        preferred_areas: [],
        institution_id: null,
      },
    });

    mockedUseOptionalNotifications.mockReturnValue({ unreadCount: 3 } as never);
    (Constants as { expoConfig: { version?: string } | null }).expoConfig = null;

    const first = await renderWithProviders(
      <TenantProfileScreen />,
      trackClient(createTestQueryClient()),
    );
    expect(await first.findByLabelText('Alerts, 3 unread')).toBeTruthy();
    expect(first.getByText('3')).toBeTruthy();
    expect(first.getByLabelText('Email unverified')).toBeTruthy();
    expect(first.getByText('DormioStay')).toBeTruthy();
    expect(first.queryByText(/Version/)).toBeNull();

    await fireEvent.press(first.getByLabelText('Saved stays'));
    expect(mockPush).toHaveBeenLastCalledWith('/tenant/saved');
    await fireEvent.press(first.getByLabelText('My visits'));
    expect(mockPush).toHaveBeenLastCalledWith('/tenant/visits');
    await fireEvent.press(first.getByLabelText('Alerts, 3 unread'));
    expect(mockPush).toHaveBeenLastCalledWith('/tenant/notifications');
    await fireEvent.press(first.getByLabelText('Explore stays'));
    expect(mockPush).toHaveBeenLastCalledWith('/tenant/explore');
    await fireEvent.press(first.getByLabelText('My reports'));
    expect(mockPush).toHaveBeenLastCalledWith('/tenant/reports');
    await first.unmount();

    mockedUseOptionalNotifications.mockReturnValue({ unreadCount: 0 } as never);
    const second = await renderWithProviders(
      <TenantProfileScreen />,
      trackClient(createTestQueryClient()),
    );
    expect(await second.findByLabelText('Alerts, Up to date')).toBeTruthy();
    expect(second.getByText('Up to date')).toBeTruthy();
    await second.unmount();
  });

  it.each([1, 1.6])(
    'keeps every Tenant Profile control styled on a device at text scale %s',
    async (fontScale) => {
      const dimensions = jest.mocked(useWindowDimensions);
      const baseline = { width: 390, height: 844, scale: 3, fontScale: 1 };
      dimensions.mockReturnValue({ ...baseline, fontScale });
      try {
        mockedUseSession.mockReturnValue({ isGuest: false } as never);
        const account = {
          id: 'tenant-1',
          email: 'aarav@dormiostay.test',
          role: 'tenant' as const,
          status: 'active' as const,
          email_verified: true,
          created_at: '2026-01-01T00:00:00Z',
        };
        mockedUseAuth.mockReturnValue({
          status: 'authenticated',
          user: account,
          profile: null,
          sessionGeneration: 1,
          logout: mockLogout,
          syncProfile: mockSyncProfile,
          credentialForUser: () => 'fixture',
          refreshSession: mockRefreshSession,
        } as never);
        mockedGetProfile.mockResolvedValue({
          account: { ...account, owner_application_status: null },
          profile: {
            full_name: 'Aarav Sharma',
            phone: null,
            avatar_url: null,
            gender: 'male',
            preferred_budget_min: null,
            preferred_budget_max: null,
            preferred_areas: ['Tadong'],
            institution_id: null,
          },
        });
        const view = await renderWithProviders(
          <TenantProfileScreen />,
          trackClient(createTestQueryClient()),
        );
        await view.findByText('Tadong');
        await fireEvent.press(view.getByLabelText('Personal info'));
        const styleOf = (label: string) =>
          StyleSheet.flatten(view.getByLabelText(label).props.style as never) as Record<
            string,
            unknown
          >;
        const row = { flexDirection: 'row', alignItems: 'center' };

        expect(view.getByTestId('profile-back-circle')).toHaveStyle({
          width: 40,
          backgroundColor: 'rgba(255, 255, 255, 0.18)',
        });
        expect(styleOf('Edit profile')).toMatchObject({
          ...row,
          backgroundColor: 'rgba(196, 181, 253, 0.24)',
        });
        for (const tile of ['Saved stays', 'My visits', 'Alerts, View inbox']) {
          // Side by side the tiles share the width; stacked they must keep their own height.
          expect(styleOf(tile)).toMatchObject({
            flex: fontScale === 1 ? 1 : 0,
            minWidth: 0,
            backgroundColor: t.colors.surface,
            borderWidth: 1,
          });
        }
        expect(styleOf('Explore stays')).toMatchObject({
          backgroundColor: t.colors.violet,
          minHeight: 38,
        });

        expect(styleOf('Gender: Male')).toMatchObject({
          ...row,
          backgroundColor: t.colors.violet,
        });
        expect(view.getByText('Male')).toHaveStyle({ color: t.colors.surface });
        expect(styleOf('Gender: Female')).toMatchObject({
          ...row,
          backgroundColor: t.colors.surface,
          borderWidth: 1,
        });
        expect(view.getByText('Female')).toHaveStyle({ color: t.colors.navy });
        expect(styleOf('Remove Tadong')).toMatchObject({
          ...row,
          backgroundColor: t.colors.lavender,
          borderColor: t.colors.violet,
        });
        expect(styleOf('Add Rangpo')).toMatchObject({
          ...row,
          backgroundColor: t.colors.surface,
          borderWidth: 1,
        });

        expect(styleOf('Save Changes')).toMatchObject({ backgroundColor: '#e2e8f0' });
        expect(view.getByText('Save Changes')).toHaveStyle({ color: t.colors.slate });
        expect(styleOf('Discard Unsaved Changes')).toMatchObject({
          borderWidth: 1,
          alignItems: 'center',
        });
        await fireEvent.press(view.getByLabelText('Gender: Female'));
        await waitFor(() => expect(view.getByLabelText('Save Changes')).toBeEnabled());
        expect(styleOf('Save Changes')).toMatchObject({ backgroundColor: t.colors.violet });
        expect(view.getByText('Save Changes')).toHaveStyle({ color: t.colors.surface });
        expect(view.getByText('Discard Unsaved Changes')).toHaveStyle({ color: t.colors.navy });
        await view.unmount();
      } finally {
        dimensions.mockReturnValue(baseline);
      }
    },
  );

  describe('Tenant profile editor', () => {
    const account = {
      id: 'tenant-1',
      email: 'aarav@dormiostay.test',
      role: 'tenant' as const,
      status: 'active' as const,
      email_verified: true,
      created_at: '2026-01-01T00:00:00Z',
      owner_application_status: null,
    };
    const blank = {
      full_name: 'Aarav Sharma',
      phone: null,
      avatar_url: null,
      gender: null,
      preferred_budget_min: null,
      preferred_budget_max: null,
      preferred_areas: [] as string[],
      institution_id: null,
    };
    const signIn = (sessionGeneration = 1) => {
      mockedUseSession.mockReturnValue({ isGuest: false } as never);
      mockedUseAuth.mockReturnValue({
        status: 'authenticated',
        user: account,
        profile: null,
        sessionGeneration,
        logout: mockLogout,
        syncProfile: mockSyncProfile,
        credentialForUser: () => 'fixture',
        refreshSession: mockRefreshSession,
      } as never);
    };
    const open = async (profile: Partial<typeof blank> | object = {}) => {
      signIn();
      mockedGetProfile.mockResolvedValue({ account, profile: { ...blank, ...profile } });
      const view = await renderWithProviders(
        <TenantProfileScreen />,
        trackClient(createTestQueryClient()),
      );
      await view.findByText('Aarav Sharma');
      return view;
    };
    let alert: jest.SpyInstance;
    beforeEach(() => {
      alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    });
    afterEach(() => alert.mockRestore());

    it.each([
      [{}, 'Set budget & preferred areas'],
      [{ preferred_budget_max: 11000 }, 'Up to ₹11,000'],
      [{ preferred_budget_min: 5500, preferred_areas: ['Tadong'] }, 'From ₹5,500 · Tadong'],
      [
        {
          preferred_budget_min: 5500,
          preferred_budget_max: 110000,
          preferred_areas: ['Tadong', 'Majitar', 'Deorali', 'Sichey', 'Rangpo'],
        },
        '₹5,500–₹1,10,000 · Tadong, Majitar, Deorali +2',
      ],
    ])('summarises the saved housing preferences %j', async (profile, summary) => {
      const view = await open(profile);
      expect(await view.findByText(summary)).toBeTruthy();
    });

    it.each(['Edit profile', 'Personal info', 'Housing preferences'])(
      'opens every field from %s and closes at once while clean',
      async (entry) => {
        const view = await open();
        expect(view.queryByTestId('profile-editor-modal')).toBeNull();
        await fireEvent.press(view.getByLabelText(entry));
        expect(view.getByText('Student Profile & Preferences')).toBeTruthy();
        for (const field of [
          'Full name',
          'Phone number',
          'Gender: Female',
          'Minimum monthly budget (INR)',
          'Maximum monthly budget (INR)',
          'Preferred areas',
          'Add Rangpo',
          'Save Changes',
          'Discard Unsaved Changes',
        ])
          expect(view.getByLabelText(field)).toBeTruthy();
        expect(view.queryByText('Unsaved')).toBeNull();
        expect(view.getByLabelText('Close profile editor')).toHaveStyle({
          minWidth: 48,
          minHeight: 48,
        });

        await fireEvent.press(view.getByLabelText('Close profile editor'));
        expect(alert).not.toHaveBeenCalled();
        expect(view.queryByTestId('profile-editor-modal')).toBeNull();
      },
    );

    it('asks before dropping changes, from the button and from Android Back', async () => {
      const view = await open();
      await fireEvent.press(view.getByLabelText('Edit profile'));
      await fireEvent.changeText(view.getByLabelText('Full name'), 'Typed Name');
      expect(await view.findByText('Unsaved')).toBeTruthy();

      await fireEvent.press(view.getByLabelText('Close profile editor'));
      expect(alert).toHaveBeenCalledWith(
        'Discard unsaved changes?',
        'Your changes have not been saved yet.',
        [
          { text: 'Keep editing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: expect.any(Function) },
        ],
      );
      // Nothing changes until an answer is given, and `Keep editing` does nothing.
      expect(view.getByLabelText('Full name').props.value).toBe('Typed Name');

      await fireEvent(view.getByTestId('profile-editor-modal'), 'requestClose');
      expect(alert).toHaveBeenCalledTimes(2);
      await act(async () => alert.mock.calls[1]![2][1].onPress());
      expect(view.queryByTestId('profile-editor-modal')).toBeNull();
      expect(mockedUpdateProfile).not.toHaveBeenCalled();

      await fireEvent.press(view.getByLabelText('Edit profile'));
      expect(view.getByLabelText('Full name').props.value).toBe('Aarav Sharma');
      expect(view.queryByText('Unsaved')).toBeNull();
      await fireEvent(view.getByTestId('profile-editor-modal'), 'requestClose');
      expect(alert).toHaveBeenCalledTimes(2);
      expect(view.queryByTestId('profile-editor-modal')).toBeNull();
    });

    it('stays open while saving and after a failed save, with the error and the edits', async () => {
      let fail!: () => void;
      mockedUpdateProfile.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            fail = () => reject(new ApiError('SERVER_ERROR', 'Save failed', 500));
          }),
      );
      const view = await open();
      await fireEvent.press(view.getByLabelText('Edit profile'));
      await fireEvent.changeText(view.getByLabelText('Full name'), 'Typed Name');
      await waitFor(() => expect(view.getByLabelText('Save Changes')).toBeEnabled());
      await fireEvent.press(view.getByLabelText('Save Changes'));
      await waitFor(() => expect(view.getByLabelText('Close profile editor')).toBeDisabled());
      await fireEvent(view.getByTestId('profile-editor-modal'), 'requestClose');
      expect(alert).not.toHaveBeenCalled();
      expect(view.getByTestId('profile-editor-modal')).toBeTruthy();

      await act(async () => fail());
      expect(await view.findByText('Save failed')).toBeTruthy();
      expect(view.getByLabelText('Full name').props.value).toBe('Typed Name');
      expect(view.queryByText('Profile updated')).toBeNull();
      expect(view.getByLabelText('Close profile editor')).toBeEnabled();
    });

    it('does not carry an open editor over to another session', async () => {
      const view = await open();
      await fireEvent.press(view.getByLabelText('Edit profile'));
      expect(view.getByTestId('profile-editor-modal')).toBeTruthy();
      signIn(2);
      await view.rerender(
        <QueryClientProvider client={view.client}>
          <SafeAreaProvider initialMetrics={safeAreaMetrics}>
            <TenantProfileScreen />
          </SafeAreaProvider>
        </QueryClientProvider>,
      );
      await act(async () => undefined);
      expect(view.getByText('Aarav Sharma')).toBeTruthy();
      expect(view.queryByTestId('profile-editor-modal')).toBeNull();
    });

    it('opens nothing while the profile could not be loaded', async () => {
      signIn();
      mockedGetProfile.mockRejectedValue(new ApiError('NETWORK_ERROR', 'Offline'));
      const view = await renderWithProviders(
        <TenantProfileScreen />,
        trackClient(createTestQueryClient()),
      );
      expect(await view.findByText('Could not load profile', {}, { timeout: 4000 })).toBeTruthy();
      await fireEvent.press(view.getByLabelText('Housing preferences'));
      expect(view.queryByTestId('profile-editor-modal')).toBeNull();
      expect(view.getByLabelText('Retry')).toBeTruthy();
    });

    it('gives Android dark status bar icons over the white editor header', async () => {
      const os = jest.replaceProperty(Platform, 'OS', 'android');
      try {
        const view = await open();
        expect(mockedSetStatusBarStyle).toHaveBeenLastCalledWith('light', true);
        await fireEvent.press(view.getByLabelText('Edit profile'));
        expect(mockedSetStatusBarStyle).toHaveBeenLastCalledWith('dark', true);
        // Below the status bar and above the gesture bar.
        expect(view.getByTestId('profile-editor-modal')).toHaveStyle({
          paddingTop: 47,
          paddingBottom: 34,
        });
        await fireEvent.press(view.getByLabelText('Close profile editor'));
        expect(mockedSetStatusBarStyle).toHaveBeenLastCalledWith('light', true);
      } finally {
        os.restore();
      }
    });

    it('scrolls to the measured Housing preferences card only when asked, until touched', async () => {
      const view = await open();
      const layout = (y: number) => ({
        nativeEvent: { layout: { x: 0, y, width: 366, height: 400 } },
      });
      const scrollTo = jest.mocked(ScrollView.prototype.scrollTo);
      const card = () => view.getByTestId('housing-preferences-card');

      await fireEvent.press(view.getByLabelText('Personal info'));
      scrollTo.mockClear();
      await fireEvent(card(), 'layout', layout(300));
      expect(scrollTo).not.toHaveBeenCalled();
      await fireEvent.press(view.getByLabelText('Close profile editor'));

      await fireEvent.press(view.getByLabelText('Housing preferences'));
      await fireEvent(card(), 'layout', layout(300));
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 288, animated: false });
      // The window can settle at another width, which moves the card.
      await fireEvent(card(), 'layout', layout(340));
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 328, animated: false });
      await fireEvent(card(), 'touchStart');
      await fireEvent(card(), 'layout', layout(380));
      expect(scrollTo).toHaveBeenCalledTimes(2);
    });
  });

  it('renders OwnerAccountScreen without tenant preferences, shows the host application status, and supports sign out', async () => {
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'owner-1',
        email: 'karma@dormiostay.test',
        role: 'owner',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
      },
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      logout: mockLogout,
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
      refreshSession: mockRefreshSession,
    });

    mockedGetProfile.mockResolvedValue({
      account: {
        id: 'owner-1',
        email: 'karma@dormiostay.test',
        role: 'owner',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
        owner_application_status: 'not_available',
      },
      profile: {
        full_name: 'Karma Bhutia',
        phone: '+91 98765 22222',
        avatar_url: null,
        gender: null,
        preferred_budget_min: null,
        preferred_budget_max: null,
        preferred_areas: [],
        institution_id: null,
      },
    });

    mockedUpdateProfile.mockResolvedValue({
      account: {
        id: 'owner-1',
        email: 'karma@dormiostay.test',
        role: 'owner',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
        owner_application_status: 'not_available',
      },
      profile: {
        full_name: 'Karma T. Bhutia',
        phone: null,
        avatar_url: null,
        gender: null,
        preferred_budget_min: null,
        preferred_budget_max: null,
        preferred_areas: [],
        institution_id: null,
      },
    });

    const { findByText, queryByLabelText, queryByText, getByLabelText } = await renderWithProviders(
      <OwnerAccountScreen />,
      trackClient(createTestQueryClient()),
    );

    expect(await findByText('No host application yet')).toBeTruthy();
    expect(await findByText('Account Summary')).toBeTruthy();
    expect(await findByText('Status: active')).toBeTruthy();
    expect(queryByText('Contact details')).toBeNull();
    expect(getByLabelText('Email address: karma@dormiostay.test, read-only')).toBeTruthy();
    const explanation = await findByText(
      'Account identity, role, and verification state are server-managed and read-only.',
    );
    expect(explanation).toHaveStyle({ width: '100%' });
    expect(explanation.props.allowFontScaling).not.toBe(false);
    expect(explanation.props.numberOfLines).toBeUndefined();
    expect(queryByLabelText('Minimum monthly budget (INR)')).toBeNull();
    expect(queryByLabelText('Preferred areas')).toBeNull();

    await fireEvent.changeText(getByLabelText('Full name'), 'Karma T. Bhutia');
    await fireEvent.changeText(getByLabelText('Phone number'), '');
    await waitFor(() =>
      expect(getByLabelText('Save Changes').props.accessibilityState?.disabled).toBe(false),
    );
    await fireEvent.press(getByLabelText('Save Changes'));

    await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));
    expect(mockedUpdateProfile).toHaveBeenCalledWith(
      {
        full_name: 'Karma T. Bhutia',
        phone: null,
      },
      'fixture',
      expect.anything(),
    );

    await fireEvent.press(getByLabelText('Sign Out'));
    await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1));
  });

  it('evicts cache and refreshes session on 401 error', async () => {
    const client = trackClient(createTestQueryClient());
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'owner-1',
        email: 'karma@dormiostay.test',
        role: 'owner',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
      },
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      logout: mockLogout,
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
      refreshSession: mockRefreshSession,
    });

    mockedGetProfile.mockRejectedValueOnce(new ApiError('UNAUTHORIZED', 'Expired', 401));
    await renderWithProviders(<OwnerAccountScreen />, client);

    await waitFor(() => expect(mockRefreshSession).toHaveBeenCalledTimes(1));
    expect(client.getQueryData(['own-profile', 'owner-1'])).toBeUndefined();
  });

  it('displays network error state when profile load fails with non-401 error', async () => {
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'owner-2',
        email: 'karma2@dormiostay.test',
        role: 'owner',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
      },
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      logout: mockLogout,
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
      refreshSession: mockRefreshSession,
    });

    mockedGetProfile.mockRejectedValue(new Error('Network request failed'));
    const { findByText } = await renderWithProviders(
      <OwnerAccountScreen />,
      trackClient(createTestQueryClient()),
    );

    expect(
      await findByText(
        'Network error while reaching DormioStay. Check your connection and try again.',
      ),
    ).toBeTruthy();
  });
  it.each(['success', 'unauthorized'])(
    'discards a late PATCH %s after leaving the account',
    async (outcome) => {
      const account = {
        id: 'old-owner',
        email: 'old@example.test',
        role: 'owner' as const,
        status: 'active' as const,
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
        owner_application_status: 'not_available' as const,
      };
      const data = {
        account,
        profile: {
          full_name: 'Old Owner',
          phone: null,
          avatar_url: null,
          gender: null,
          preferred_budget_min: null,
          preferred_budget_max: null,
          institution_id: null,
          preferred_areas: [],
        },
      };
      mockedUseAuth.mockReturnValue({
        status: 'authenticated',
        user: account,
        refreshSession: mockRefreshSession,
        logout: mockLogout,
        profile: null,
        authDisabled: false,
        sessionGeneration: 1,
        sessionNotice: null,
        clearSessionNotice: jest.fn(),
        login: jest.fn(),
        syncProfile: mockSyncProfile,
        credentialForUser: () => 'fixture',
      });
      mockedGetProfile.mockResolvedValue(data);
      let finish!: () => void;
      mockedUpdateProfile.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            finish = () =>
              outcome === 'success'
                ? resolve(data)
                : reject(new ApiError('UNAUTHORIZED', 'Expired', 401));
          }),
      );
      const client = trackClient(createTestQueryClient());
      const ui = await renderWithProviders(<OwnerAccountScreen />, client);
      await fireEvent.changeText(await ui.findByLabelText('Full name'), 'Edited Owner');
      await waitFor(() =>
        expect(ui.getByLabelText('Save Changes').props.accessibilityState?.disabled).toBe(false),
      );
      await fireEvent.press(ui.getByLabelText('Save Changes'));
      await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));
      const signal = mockedUpdateProfile.mock.calls[0]![2];
      await ui.unmount();
      client.clear();
      client.setQueryDefaults(['own-profile'], { gcTime: Infinity });
      client.setQueryData(['own-profile', 'new-owner'], { marker: 'current account' });
      expect(signal.aborted).toBe(true);
      await act(async () => {
        finish();
      });
      expect(client.getQueryData(['own-profile', account.id])).toBeUndefined();
      expect(client.getQueryData(['own-profile', 'new-owner'])).toEqual({
        marker: 'current account',
      });
      expect(mockRefreshSession).not.toHaveBeenCalled();
      expect(mockSyncProfile).not.toHaveBeenCalled();
    },
  );
  it('discards an outstanding profile read when the account leaves', async () => {
    const account = {
      id: 'old-owner',
      email: 'old@example.test',
      role: 'owner' as const,
      status: 'active' as const,
      email_verified: true,
      created_at: '2026-01-01T00:00:00Z',
      owner_application_status: 'not_available' as const,
    };
    const data = {
      account,
      profile: {
        full_name: 'Old Owner',
        phone: null,
        avatar_url: null,
        gender: null,
        preferred_budget_min: null,
        preferred_budget_max: null,
        institution_id: null,
        preferred_areas: [],
      },
    };
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: account,
      refreshSession: mockRefreshSession,
      logout: mockLogout,
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
    });
    let finish!: () => void;
    mockedGetProfile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(data);
        }),
    );
    const client = trackClient(createTestQueryClient());
    client.setQueryDefaults(['own-profile'], { gcTime: Infinity });
    const ui = await renderWithProviders(<OwnerAccountScreen />, client);
    await waitFor(() => expect(mockedGetProfile).toHaveBeenCalledTimes(1));
    const signal = mockedGetProfile.mock.calls[0]![1];
    await ui.unmount();
    client.clear();
    client.setQueryData(['own-profile', 'new-owner'], { marker: 'current account' });
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      finish();
    });
    expect(client.getQueryData(['own-profile', account.id])).toBeUndefined();
    expect(client.getQueryData(['own-profile', 'new-owner'])).toEqual({
      marker: 'current account',
    });
    expect(mockRefreshSession).not.toHaveBeenCalled();
    expect(mockSyncProfile).not.toHaveBeenCalled();
  });

  it('preserves unsaved profile draft across background query refetch for the same account', async () => {
    const account = {
      id: 'owner-draft-1',
      email: 'karma-draft@dormiostay.test',
      role: 'owner' as const,
      status: 'active' as const,
      email_verified: true,
      created_at: '2026-01-01T00:00:00Z',
      owner_application_status: 'not_available' as const,
    };
    const initialProfile = {
      full_name: 'Karma Bhutia',
      phone: '+919876543210',
      avatar_url: null,
      gender: null,
      preferred_budget_min: null,
      preferred_budget_max: null,
      institution_id: null,
      preferred_areas: [],
    };
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: account,
      refreshSession: mockRefreshSession,
      logout: mockLogout,
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
    });
    mockedGetProfile
      .mockResolvedValueOnce({ account, profile: initialProfile })
      .mockResolvedValueOnce({
        account,
        profile: { ...initialProfile, full_name: 'Karma Refetched' },
      });

    const client = trackClient(createTestQueryClient());
    const { findByLabelText, getByLabelText, findByText } = await renderWithProviders(
      <OwnerAccountScreen />,
      client,
    );

    const nameInput = await findByLabelText('Full name');
    expect(nameInput.props.value).toBe('Karma Bhutia');

    await fireEvent.changeText(nameInput, 'Karma Unsaved Draft');
    expect(getByLabelText('Full name').props.value).toBe('Karma Unsaved Draft');

    await act(async () => {
      await client.invalidateQueries({ queryKey: ['own-profile', account.id] });
    });

    await waitFor(() => expect(mockedGetProfile).toHaveBeenCalledTimes(2));
    expect(getByLabelText('Full name').props.value).toBe('Karma Unsaved Draft');
    expect(getByLabelText('Discard Unsaved Changes')).toBeEnabled();

    await fireEvent.press(getByLabelText('Discard Unsaved Changes'));
    await waitFor(() => expect(getByLabelText('Full name').props.value).toBe('Karma Refetched'));
    await fireEvent.changeText(getByLabelText('Full name'), 'Server Also Chose This');
    mockedGetProfile.mockRejectedValue(new ApiError('NETWORK_ERROR', 'Offline'));
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['own-profile', account.id] });
    });
    expect(await findByText('Offline')).toBeTruthy();
    expect(getByLabelText('Full name').props.value).toBe('Server Also Chose This');
    expect(getByLabelText('Save Changes')).toBeEnabled();
    await act(async () => {
      client.setQueryData(['own-profile', account.id], {
        account,
        profile: { ...initialProfile, full_name: 'Server Also Chose This' },
      });
    });
    await waitFor(() => expect(getByLabelText('Save Changes')).toBeDisabled());
    expect(getByLabelText('Full name').props.value).toBe('Server Also Chose This');
  });

  it('preserves newer edits made while PATCH is pending and updates saved baseline', async () => {
    const account = {
      id: 'owner-race-1',
      email: 'karma-race@dormiostay.test',
      role: 'owner' as const,
      status: 'active' as const,
      email_verified: true,
      created_at: '2026-01-01T00:00:00Z',
      owner_application_status: 'not_available' as const,
    };
    const initialProfile = {
      full_name: 'Karma Bhutia',
      phone: '+919876543210',
      avatar_url: null,
      gender: null,
      preferred_budget_min: null,
      preferred_budget_max: null,
      institution_id: null,
      preferred_areas: [],
    };
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: account,
      refreshSession: mockRefreshSession,
      logout: mockLogout,
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
    });
    mockedGetProfile.mockResolvedValue({ account, profile: initialProfile });

    let resolvePatch!: (value: { account: typeof account; profile: typeof initialProfile }) => void;
    mockedUpdateProfile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePatch = resolve;
        }),
    );

    const client = trackClient(createTestQueryClient());
    const { findByLabelText, getByLabelText } = await renderWithProviders(
      <OwnerAccountScreen />,
      client,
    );

    await fireEvent.changeText(await findByLabelText('Full name'), 'Karma Submitted');
    await waitFor(() =>
      expect(getByLabelText('Save Changes').props.accessibilityState?.disabled).toBe(false),
    );
    const save = getByLabelText('Save Changes');
    await act(async () => {
      // Dispatch both native press handlers before validation can settle.
      save.props.onClick({ nativeEvent: {}, target: save, currentTarget: save });
      save.props.onClick({ nativeEvent: {}, target: save, currentTarget: save });
    });
    await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));

    // Reverting to the previous baseline is a newer edit even though RHF marks it clean.
    await fireEvent.changeText(getByLabelText('Full name'), initialProfile.full_name);
    await act(async () => {
      client.setQueryData(['own-profile', account.id], {
        account,
        profile: { ...initialProfile, full_name: 'Server Refetch' },
      });
    });
    expect(getByLabelText('Full name').props.value).toBe(initialProfile.full_name);

    await act(async () => {
      resolvePatch({
        account,
        profile: { ...initialProfile, full_name: 'Karma Submitted' },
      });
    });

    expect(mockedUpdateProfile).toHaveBeenCalledTimes(1);
    // Newer unsaved edit is preserved and remains dirty
    expect(getByLabelText('Full name').props.value).toBe(initialProfile.full_name);
    await waitFor(() =>
      expect(getByLabelText('Save Changes').props.accessibilityState?.disabled).toBe(false),
    );
    expect(getByLabelText('Discard Unsaved Changes').props.accessibilityState?.disabled).toBe(
      false,
    );

    // Discarding reverts to the new saved baseline ('Karma Submitted'), not 'Karma Bhutia'
    await fireEvent.press(getByLabelText('Discard Unsaved Changes'));
    await waitFor(() => expect(getByLabelText('Full name').props.value).toBe('Karma Submitted'));
  });

  it('does not reset unsaved edits when PATCH fails', async () => {
    const account = {
      id: 'owner-fail-1',
      email: 'karma-fail@dormiostay.test',
      role: 'owner' as const,
      status: 'active' as const,
      email_verified: true,
      created_at: '2026-01-01T00:00:00Z',
      owner_application_status: 'not_available' as const,
    };
    const initialProfile = {
      full_name: 'Karma Bhutia',
      phone: '+919876543210',
      avatar_url: null,
      gender: null,
      preferred_budget_min: null,
      preferred_budget_max: null,
      institution_id: null,
      preferred_areas: [],
    };
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: account,
      refreshSession: mockRefreshSession,
      logout: mockLogout,
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
    });
    mockedGetProfile.mockResolvedValue({ account, profile: initialProfile });
    mockedUpdateProfile.mockRejectedValueOnce(new ApiError('SERVER_ERROR', 'Save failed', 500));

    const client = trackClient(createTestQueryClient());
    const { findByLabelText, findByText, getByLabelText } = await renderWithProviders(
      <OwnerAccountScreen />,
      client,
    );

    await fireEvent.changeText(await findByLabelText('Full name'), 'Karma Unsaved On Error');
    await waitFor(() =>
      expect(getByLabelText('Save Changes').props.accessibilityState?.disabled).toBe(false),
    );
    await fireEvent.press(getByLabelText('Save Changes'));

    expect(await findByText('Save failed')).toBeTruthy();
    expect(getByLabelText('Full name').props.value).toBe('Karma Unsaved On Error');
  });

  it.each([
    ['success', 'during'],
    ['unauthorized', 'during'],
    ['success', 'after'],
    ['unauthorized', 'after'],
  ] as const)(
    'isolates a pending PATCH %s settling %s same-user replacement validation',
    async (outcome, timing) => {
      const realAuth = jest.requireActual<typeof import('../providers/auth-context')>(
        '../providers/auth-context',
      );
      mockedUseAuth.mockImplementation(realAuth.useAuth);
      const account = {
        id: 'owner',
        role: 'owner',
        status: 'active',
        email: 'owner@example.test',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
        owner_application_status: 'not_available',
      } as const;
      const profile = {
        full_name: 'Original Owner',
        phone: null,
        avatar_url: null,
        gender: null,
        preferred_budget_min: null,
        preferred_budget_max: null,
        institution_id: null,
        preferred_areas: [],
      };
      const initial = { account, profile };
      const replacement = { account, profile: { ...profile, full_name: 'Replacement Baseline' } };
      jest
        .spyOn(secureAuthStore, 'getSessionToken')
        .mockResolvedValueOnce('first')
        .mockResolvedValue('second');
      let validate!: () => void;
      const me = jest
        .spyOn(authApi, 'fetchMeApi')
        .mockResolvedValueOnce({ user: account, profile })
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              validate = () => resolve({ user: account, profile: replacement.profile });
            }),
        );
      mockedGetProfile.mockResolvedValueOnce(initial).mockResolvedValue(replacement);
      let settle!: () => void;
      mockedUpdateProfile.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            settle = () =>
              outcome === 'success'
                ? resolve({ account, profile: { ...profile, full_name: 'Old PATCH' } })
                : reject(new ApiError('UNAUTHORIZED', 'Expired', 401));
          }),
      );
      let context!: ReturnType<typeof useAuth>;
      function Probe() {
        const auth = realAuth.useAuth();
        React.useLayoutEffect(() => {
          context = auth;
        }, [auth]);
        return <OwnerAccountScreen />;
      }
      try {
        const client = trackClient(createTestQueryClient());
        const ui = await renderWithProviders(
          <realAuth.AuthProvider>
            <Probe />
          </realAuth.AuthProvider>,
          client,
        );
        await fireEvent.changeText(await ui.findByLabelText('Full name'), 'Old PATCH');
        await fireEvent.press(ui.getByLabelText('Save Changes'));
        await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));
        const previous = context;
        let refresh!: Promise<unknown>;
        await act(async () => {
          refresh = context.refreshSession();
        });
        expect(me).toHaveBeenNthCalledWith(2, 'second');
        expect(context.status).toBe('loading');
        if (timing === 'during') {
          await act(async () => {
            settle();
          });
          expect(context.profile).toEqual(profile);
          expect(client.getQueryData(['own-profile', account.id])).toEqual(initial);
          expect(me).toHaveBeenCalledTimes(2);
          expect(ui.queryByText('Profile updated successfully.')).toBeNull();
          expect(ui.getByLabelText('Full name').props.value).toBe('Old PATCH');
        }
        await act(async () => {
          validate();
          await refresh;
        });
        await waitFor(() =>
          expect(ui.getByLabelText('Full name').props.value).toBe('Replacement Baseline'),
        );
        if (timing === 'after') {
          expect(mockedUpdateProfile.mock.calls[0]![2].aborted).toBe(true);
          await act(async () => {
            settle();
          });
        }
        expect(context.profile).toEqual(replacement.profile);
        expect(client.getQueryData(['own-profile', account.id])).toEqual(replacement);
        expect(me).toHaveBeenCalledTimes(2);
        expect(context.sessionGeneration).toBe(previous.sessionGeneration + 1);
        expect(() => previous.credentialForUser(account.id)).toThrow('Session changed');
        expect(mockedGetProfile).toHaveBeenLastCalledWith('second', expect.anything());
        expect(ui.getByLabelText('Save Changes')).toBeDisabled();
      } finally {
        jest.restoreAllMocks();
      }
    },
  );

  it('clears unsaved form drafts on same-user replacement, logout and account switch', async () => {
    const account = {
      id: 'owner-replace-1',
      email: 'karma-replace@dormiostay.test',
      role: 'owner' as const,
      status: 'active' as const,
      email_verified: true,
      created_at: '2026-01-01T00:00:00Z',
      owner_application_status: 'not_available' as const,
    };
    const initialProfile = {
      full_name: 'Karma Bhutia',
      phone: '+919876543210',
      avatar_url: null,
      gender: null,
      preferred_budget_min: null,
      preferred_budget_max: null,
      institution_id: null,
      preferred_areas: [],
    };
    const makeAuth = (sessionGeneration: number) => ({
      status: 'authenticated' as const,
      user: account,
      refreshSession: mockRefreshSession,
      logout: mockLogout,
      profile: null,
      authDisabled: false,
      sessionGeneration,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      syncProfile: mockSyncProfile,
      credentialForUser: () => 'fixture',
    });
    mockedUseAuth.mockReturnValue(makeAuth(1));
    mockedGetProfile.mockResolvedValue({ account, profile: initialProfile });

    const client = trackClient(createTestQueryClient());
    const ui = await renderWithProviders(<OwnerAccountScreen />, client);

    await fireEvent.changeText(await ui.findByLabelText('Full name'), 'Unsaved Before Replacement');
    expect(ui.getByLabelText('Full name').props.value).toBe('Unsaved Before Replacement');

    const rerenderAccount = () =>
      ui.rerender(
        <QueryClientProvider client={client}>
          <SafeAreaProvider initialMetrics={safeAreaMetrics}>
            <OwnerAccountScreen />
          </SafeAreaProvider>
        </QueryClientProvider>,
      );
    mockedUseAuth.mockReturnValue(makeAuth(2));
    await rerenderAccount();
    await waitFor(() => expect(ui.getByLabelText('Full name').props.value).toBe('Karma Bhutia'));
    await fireEvent.changeText(ui.getByLabelText('Full name'), 'Private Draft');
    mockedUseAuth.mockReturnValue({ ...makeAuth(2), status: 'guest', user: null });
    await rerenderAccount();
    expect(ui.queryByLabelText('Full name')).toBeNull();
    const next = { ...account, id: 'another-owner', email: 'another@example.test' };
    mockedGetProfile.mockResolvedValue({
      account: next,
      profile: { ...initialProfile, full_name: 'Another Owner' },
    });
    mockedUseAuth.mockReturnValue({ ...makeAuth(3), user: next });
    await rerenderAccount();
    expect((await ui.findByLabelText('Full name')).props.value).toBe('Another Owner');
    expect(ui.getByLabelText('Save Changes')).toBeDisabled();
  });
});
