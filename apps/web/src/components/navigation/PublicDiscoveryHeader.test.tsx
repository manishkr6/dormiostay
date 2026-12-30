import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import type { UserRole } from '../../lib/auth-api';
import { PublicDiscoveryHeader } from './PublicDiscoveryHeader';

let mockUnreadCount = 0;

vi.mock('../../lib/notifications-context', () => ({
  useOptionalNotifications: () => ({ unreadCount: mockUnreadCount }),
}));

function renderHeader(role: UserRole | null, unreadCount = 0) {
  mockUnreadCount = unreadCount;
  const logout = vi.fn(() => Promise.resolve());
  const auth = {
    status: role ? 'authenticated' : 'guest',
    user: role
      ? {
          id: 'u-1',
          email: `${role}@dormiostay.local`,
          role,
          status: 'active',
          email_verified: true,
          created_at: '2026-12-01T00:00:00Z',
        }
      : null,
    profile:
      role === 'tenant'
        ? {
            full_name: 'Aarav Sharma',
            phone: null,
            avatar_url: null,
            gender: null,
            preferred_budget_min: null,
            preferred_budget_max: null,
            preferred_areas: [],
            institution_id: null,
          }
        : null,
    authDisabled: false,
    adminMfaVerified: role === 'admin',
    sessionExpired: false,
    errorMessage: null,
    refreshSession: vi.fn(() => Promise.resolve(null)),
    login: vi.fn(),
    signup: vi.fn(),
    verifyEmail: vi.fn(),
    adminLogin: vi.fn(),
    adminMfaSetup: vi.fn(),
    adminMfaEnable: vi.fn(),
    adminMfaVerify: vi.fn(),
    logout,
    clearExpiredNotice: vi.fn(),
  } as unknown as AuthContextValue;

  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={['/search']}>
          <PublicDiscoveryHeader />
          <button type="button">Outside target</button>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );

  return {
    header: screen.getByRole('banner'),
    nav: screen.getByRole('navigation', { name: 'Primary navigation' }),
    logout,
  };
}

describe('PublicDiscoveryHeader', () => {
  it('shows For Owners and guest actions when logged out', () => {
    const { header, nav } = renderHeader(null);
    expect(within(nav).getByRole('link', { name: 'For Owners' })).toHaveAttribute(
      'href',
      '/for-owners',
    );
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Home', 'About Us', 'Explore Stays', 'For Owners']);
    expect(within(header).getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', '/login');
    expect(within(header).getByRole('link', { name: /List Your Property/ })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('hides For Owners when logged in as a tenant and keeps it for owner/admin', () => {
    const tenant = renderHeader('tenant');
    expect(within(tenant.nav).queryByRole('link', { name: 'For Owners' })).toBeNull();
    expect(
      within(tenant.nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Home', 'About Us', 'Explore Stays']);
  });

  it.each(['owner', 'admin'] as const)('keeps For Owners visible for %s', (role) => {
    const { nav } = renderHeader(role);
    expect(within(nav).getByRole('link', { name: 'For Owners' })).toHaveAttribute(
      'href',
      '/for-owners',
    );
  });

  it('consolidates tenant actions into notification bell + accessible account dropdown', async () => {
    const user = userEvent.setup();
    const { header, logout } = renderHeader('tenant', 3);

    // Notification bell keeps unread badge.
    expect(
      within(header).getAllByRole('link', { name: 'Notifications (3 unread)' })[0],
    ).toHaveAttribute('href', '/tenant/notifications');

    // Individual buttons are hidden until the menu opens.
    expect(within(header).queryByRole('menuitem', { name: 'Saved' })).toBeNull();
    expect(within(header).queryByRole('link', { name: 'Saved' })).toBeNull();
    expect(within(header).queryByRole('link', { name: 'Visits' })).toBeNull();
    expect(within(header).queryByRole('link', { name: 'My profile' })).toBeNull();
    expect(within(header).queryByRole('button', { name: 'Sign out' })).toBeNull();

    const trigger = within(header).getByRole('button', { name: 'Account menu for Aarav Sharma' });
    expect(trigger).toHaveTextContent('AS');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const menu = within(header).getByRole('menu', { name: 'Account menu' });
    expect(within(menu).getByRole('menuitem', { name: 'Saved' })).toHaveAttribute(
      'href',
      '/tenant/saved',
    );
    expect(within(menu).getByRole('menuitem', { name: 'Visits' })).toHaveAttribute(
      'href',
      '/tenant/visits',
    );
    expect(within(menu).getByRole('menuitem', { name: 'My profile' })).toHaveAttribute(
      'href',
      '/tenant/profile',
    );
    expect(within(menu).getByRole('separator')).toBeVisible();
    const signOut = within(menu).getByRole('menuitem', { name: 'Sign out' });
    expect(signOut).toBeVisible();

    // Closes on Escape and restores focus to the trigger.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: 'Account menu' })).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();

    // Closes on outside click.
    await user.click(trigger);
    expect(screen.getByRole('menu', { name: 'Account menu' })).toBeVisible();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside target' }));
    expect(screen.queryByRole('menu', { name: 'Account menu' })).toBeNull();

    // Sign out invokes logout.
    await user.click(trigger);
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(logout).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu', { name: 'Account menu' })).toBeNull();
  });
});
