import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import { NotificationsProvider } from '../../lib/notifications-context';
import { NotificationBell } from '../../components/navigation/NotificationBell';
import { NotificationsPage } from './NotificationsPage';
import { sanitizeNotificationLink } from '../../lib/notifications-api';

const mockApiClient = vi.fn();

vi.mock('../../lib/api-client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

function makeAuthValue(role: 'tenant' | 'owner' | 'admin' = 'tenant'): AuthContextValue {
  return {
    status: 'authenticated',
    user: {
      id: 'user-1',
      email: 'asha@example.com',
      role,
      email_verified: true,
      status: 'active',
    },
    adminMfaVerified: role === 'admin',
    errorMessage: null,
    clearError: vi.fn(),
    refreshSession: vi.fn(),
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
    updateUser: vi.fn(),
  } as unknown as AuthContextValue;
}

describe('NotificationsPage & NotificationBell (T-31)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sanitizeNotificationLink only allows single-slash relative paths', () => {
    expect(sanitizeNotificationLink('/tenant/visits')).toBe('/tenant/visits');
    expect(sanitizeNotificationLink('/owner/properties?tab=live')).toBe(
      '/owner/properties?tab=live',
    );
    expect(sanitizeNotificationLink('//evil.example')).toBeNull();
    expect(sanitizeNotificationLink('https://evil.example')).toBeNull();
    expect(sanitizeNotificationLink('javascript:alert(1)')).toBeNull();
    expect(sanitizeNotificationLink('/bad\\path')).toBeNull();
    expect(sanitizeNotificationLink('relative/path')).toBeNull();
  });

  it('renders bell unread count, hides unsafe links, handles null property_name, and marks read', async () => {
    mockApiClient.mockImplementation((_path: string, opts?: { method?: string }) => {
      if (opts?.method === 'POST') return Promise.resolve(undefined);
      return Promise.resolve({
        items: [
          {
            id: 'n-1',
            type: 'visit_accepted',
            title: 'Visit request accepted',
            body: 'Your visit request was accepted.',
            link: '/tenant/visits',
            property_id: 'p-1',
            property_name: 'Kanchenjunga Nest',
            read_at: null,
            created_at: '2026-12-22T05:00:00Z',
          },
          {
            id: 'n-2',
            type: 'visit_cancelled',
            title: 'Visit cancelled',
            body: 'Your scheduled visit was cancelled.',
            link: 'https://evil.example/phish',
            property_id: 'p-2',
            property_name: null,
            read_at: '2026-12-22T04:00:00Z',
            created_at: '2026-12-22T03:00:00Z',
          },
        ],
        total: 2,
        unread_count: 1,
      });
    });

    render(
      <MemoryRouter>
        <AuthContext.Provider value={makeAuthValue('tenant')}>
          <NotificationsProvider>
            <NotificationBell />
            <NotificationsPage />
          </NotificationsProvider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Visit request accepted')).toBeInTheDocument();
    });

    expect(screen.getByLabelText('Notifications (1 unread)')).toBeInTheDocument();
    expect(screen.getByText('Kanchenjunga Nest')).toBeInTheDocument();
    // Safe relative link renders, unsafe external link is stripped
    const viewLinks = screen.getAllByRole('link', { name: 'View' });
    expect(viewLinks).toHaveLength(1);
    expect(viewLinks[0]).toHaveAttribute('href', '/tenant/visits');

    fireEvent.click(screen.getByRole('button', { name: 'Mark read' }));
    await waitFor(() => {
      expect(mockApiClient).toHaveBeenCalledWith('/notifications/n-1/read', { method: 'POST' });
      expect(screen.getByLabelText('Notifications')).toBeInTheDocument();
    });
  });

  it('refreshes on window focus and 60s visible poll, and hides bell for admin', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockApiClient.mockResolvedValue({ items: [], total: 0, unread_count: 0 });

    const { rerender } = render(
      <MemoryRouter>
        <AuthContext.Provider value={makeAuthValue('owner')}>
          <NotificationsProvider>
            <NotificationBell />
          </NotificationsProvider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(mockApiClient).toHaveBeenCalledTimes(1));

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(mockApiClient).toHaveBeenCalledTimes(2));

    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    await waitFor(() => expect(mockApiClient).toHaveBeenCalledTimes(3));

    rerender(
      <MemoryRouter>
        <AuthContext.Provider value={makeAuthValue('admin')}>
          <NotificationsProvider>
            <NotificationBell />
          </NotificationsProvider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.queryByLabelText(/Notifications/)).not.toBeInTheDocument();
  });
});
