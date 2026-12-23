import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import React from 'react';
import { useWindowDimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import OwnerAccountScreen from '../../app/owner/account';
import TenantProfileScreen from '../../app/tenant/profile';
import { ApiError } from '../lib/api-client';
import * as authApi from '../lib/auth-api';
import { secureAuthStore } from '../lib/secure-auth-store';
import * as profileApi from '../lib/profile-api';
import { useAuth } from '../providers/auth-context';
import { useSession } from '../providers/session-context';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 390, height: 844, scale: 3, fontScale: 1 })),
}));

jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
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
    mockedGetProfile.mockReset();
    mockedUpdateProfile.mockReset();
    mockedUseRouter.mockReturnValue({
      push: mockPush,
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

  it('remeasures Tenant header and navigation when the system text size changes', async () => {
    mockedUseSession.mockReturnValue({ isGuest: true } as never);
    const dimensions = jest.mocked(useWindowDimensions);
    const baseline = { width: 390, height: 844, scale: 3, fontScale: 1 };
    const view = () => (
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <TenantProfileScreen />
      </SafeAreaProvider>
    );
    const { rerender, getByLabelText, getByText } = await render(view());
    const subtitle = 'Manage your personal information and student preferences';
    const originalSubtitle = getByText(subtitle);
    const originalTab = getByLabelText('Profile tab');
    try {
      dimensions.mockReturnValue({ ...baseline, fontScale: 2 });
      await rerender(view());
      expect(getByText(subtitle)).not.toBe(originalSubtitle);
      expect(getByLabelText('Profile tab')).not.toBe(originalTab);
      expect(getByLabelText('Profile tab').props.accessibilityState.selected).toBe(true);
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

    const { findByText, getByLabelText, getByText, queryByText } = await renderWithProviders(
      <TenantProfileScreen />,
      trackClient(createTestQueryClient()),
    );

    expect(await findByText('aarav@dormiostay.test')).toBeTruthy();
    expect(getByLabelText('Save Changes')).toHaveStyle({ minWidth: 48, minHeight: 48 });
    expect(getByLabelText('Profile tab')).toHaveStyle({ minWidth: 48, minHeight: 48 });
    expect(getByLabelText('Main Navigation Tabs').props.horizontal).toBe(true);
    await fireEvent.press(getByLabelText('Explore tab'));
    expect(mockPush).toHaveBeenCalledWith('/tenant');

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
    await waitFor(() => expect(getByText('Profile updated successfully.')).toBeTruthy());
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

    const { findByText, queryByLabelText, getByLabelText } = await renderWithProviders(
      <OwnerAccountScreen />,
      trackClient(createTestQueryClient()),
    );

    expect(await findByText('No host application yet')).toBeTruthy();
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
