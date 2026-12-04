import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import OwnerAccountScreen from '../../app/owner/account';
import TenantProfileScreen from '../../app/tenant/profile';
import { ApiError } from '../lib/api-client';
import * as profileApi from '../lib/profile-api';
import { useAuth } from '../providers/auth-context';
import { useSession } from '../providers/session-context';

jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
}));

jest.mock('../providers/auth-context', () => ({
  useAuth: jest.fn(),
}));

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

    const { findByText, getByLabelText, getByText } = await renderWithProviders(
      <TenantProfileScreen />,
      trackClient(createTestQueryClient()),
    );

    expect(await findByText('aarav@dormiostay.test')).toBeTruthy();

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
  });

  it('renders OwnerAccountScreen without tenant preferences, shows T-16 notice, and supports sign out', async () => {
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

    expect(
      await findByText('Not yet available (host verification workflow opens in T-16)'),
    ).toBeTruthy();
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
});
