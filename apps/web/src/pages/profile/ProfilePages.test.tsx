import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import * as authStore from '../../lib/auth-store';
import * as profileApi from '../../lib/profile-api';
import { OwnerAccountPage, TenantProfilePage } from './ProfilePages';

vi.mock('../../lib/auth-store', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../../lib/profile-api', async () => {
  const actual =
    await vi.importActual<typeof import('../../lib/profile-api')>('../../lib/profile-api');
  return {
    ...actual,
    getMyProfileApi: vi.fn(),
    updateMyProfileApi: vi.fn(),
  };
});

const mockedUseAuth = vi.mocked(authStore.useAuth);
const mockedGetProfile = vi.mocked(profileApi.getMyProfileApi);
const mockedUpdateProfile = vi.mocked(profileApi.updateMyProfileApi);

function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
}

function renderWithQuery(ui: React.ReactElement, client = createClient()) {
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

describe('Profile & Account Pages (T-14P)', () => {
  const mockLogout = vi.fn().mockResolvedValue(undefined);
  const mockRefreshSession = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Tenant profile, validates budget inversion, and sends allowlisted PATCH payload', async () => {
    const user = userEvent.setup();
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
      adminMfaVerified: false,
      sessionExpired: false,
      authDisabled: false,
      errorMessage: null,
      clearExpiredNotice: vi.fn(),
      logout: mockLogout,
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
        gender: 'male',
        preferred_budget_min: 6000,
        preferred_budget_max: 12000,
        preferred_areas: ['Tadong', '5th Mile'],
        institution_id: null,
      },
    });

    renderWithQuery(<TenantProfilePage />);

    expect(await screen.findByText('aarav@dormiostay.test')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Aarav Sharma')).toBeInTheDocument();
    const browse = () => screen.getByRole('link', { name: 'Browse matching stays' });
    const savedLink = '/search?areas=Tadong&min_rent=5000&max_rent=10000&gender_policy=boys';
    expect(browse()).toHaveAttribute('href', savedLink);

    const minInput = screen.getByLabelText('Minimum monthly budget (INR, optional)');
    const maxInput = screen.getByLabelText('Maximum monthly budget (INR, optional)');
    await user.clear(minInput);
    await user.type(minInput, '15000');
    await user.clear(maxInput);
    await user.type(maxInput, '10000');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(
      await screen.findByText('Maximum budget must be greater than or equal to minimum budget.'),
    ).toBeInTheDocument();
    expect(mockedUpdateProfile).not.toHaveBeenCalled();

    const nameInput = screen.getByLabelText('Full name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Aarav K. Sharma');
    await user.clear(minInput);
    await user.type(minInput, '6000');
    await user.clear(maxInput);
    await user.type(maxInput, '12000');
    const areasInput = screen.getByLabelText(/Preferred areas/);
    await user.clear(areasInput);
    await user.type(areasInput, 'Tadong, tadong, 5th Mile');
    // Unsaved edits do not change the search.
    expect(browse()).toHaveAttribute('href', savedLink);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));
    const sentPayload = mockedUpdateProfile.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sentPayload).toEqual({
      full_name: 'Aarav K. Sharma',
      preferred_budget_min: 6000,
      preferred_budget_max: 12000,
      preferred_areas: ['Tadong', '5th Mile'],
    });
    expect(sentPayload).not.toHaveProperty('email');
    expect(sentPayload).not.toHaveProperty('role');
    expect(sentPayload).not.toHaveProperty('status');
    expect(sentPayload).not.toHaveProperty('email_verified');
    expect(await screen.findByText('Profile updated successfully.')).toBeInTheDocument();
    expect(mockRefreshSession).toHaveBeenCalled();
    expect(browse()).toHaveAttribute(
      'href',
      '/search?areas=Tadong&areas=5th+Mile&min_rent=6000&max_rent=12000&gender_policy=boys',
    );
  });

  it('renders Owner account without tenant preferences and shows honest T-16 availability note', async () => {
    const user = userEvent.setup();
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
      adminMfaVerified: false,
      sessionExpired: false,
      authDisabled: false,
      errorMessage: null,
      clearExpiredNotice: vi.fn(),
      logout: mockLogout,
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

    renderWithQuery(<OwnerAccountPage />);

    expect((await screen.findAllByText(/Not started yet/)).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByLabelText(/Minimum monthly budget/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Preferred areas/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reset password' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(screen.getByText('dormiostay@gmail.com')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Email support' })).toHaveAttribute(
      'href',
      'mailto:dormiostay@gmail.com',
    );
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    expect(screen.getByRole('link', { name: 'Contact us' })).toHaveAttribute('href', '/contact');

    const nameInput = screen.getByLabelText('Full name');
    const phoneInput = screen.getByLabelText('Phone number (optional)');
    await user.clear(nameInput);
    await user.type(nameInput, 'Karma T. Bhutia');
    await user.clear(phoneInput);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));
    expect(mockedUpdateProfile).toHaveBeenCalledWith(
      {
        full_name: 'Karma T. Bhutia',
        phone: null,
      },
      expect.anything(),
    );
  });

  it('evicts cached profile data and revalidates session on 401 and isolates cache per user id', async () => {
    const user = userEvent.setup();
    const client = createClient();
    mockedUseAuth.mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'tenant-1',
        email: 't1@dormiostay.test',
        role: 'tenant',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
      },
      profile: null,
      adminMfaVerified: false,
      sessionExpired: false,
      authDisabled: false,
      errorMessage: null,
      clearExpiredNotice: vi.fn(),
      logout: mockLogout,
      refreshSession: mockRefreshSession,
    });

    mockedGetProfile.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED', 'Expired'));
    renderWithQuery(<TenantProfilePage />, client);

    expect(
      await screen.findByText('Your session has expired. Please sign in again.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Refresh session' }));
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(['own-profile', 'tenant-1'])).toBeUndefined();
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
        adminMfaVerified: false,
        sessionExpired: false,
        errorMessage: null,
        clearExpiredNotice: vi.fn(),
      });
      mockedGetProfile.mockResolvedValue(data);
      let finish!: () => void;
      mockedUpdateProfile.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            finish = () =>
              outcome === 'success'
                ? resolve(data)
                : reject(new ApiError(401, 'UNAUTHORIZED', 'Expired'));
          }),
      );
      const client = createClient();
      const ui = renderWithQuery(<OwnerAccountPage />, client);
      const user = userEvent.setup();
      await user.type(await screen.findByLabelText('Full name'), ' Edited');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      await waitFor(() => expect(mockedUpdateProfile).toHaveBeenCalledTimes(1));
      const signal = mockedUpdateProfile.mock.calls[0]![1];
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
      adminMfaVerified: false,
      sessionExpired: false,
      errorMessage: null,
      clearExpiredNotice: vi.fn(),
    });
    let finish!: () => void;
    mockedGetProfile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(data);
        }),
    );
    const client = createClient();
    client.setQueryDefaults(['own-profile'], { gcTime: Infinity });
    const ui = renderWithQuery(<OwnerAccountPage />, client);
    await waitFor(() => expect(mockedGetProfile).toHaveBeenCalledTimes(1));
    const signal = mockedGetProfile.mock.calls[0]![0];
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
  });
});
