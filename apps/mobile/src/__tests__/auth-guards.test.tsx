import React from 'react';
import { render } from '@testing-library/react-native';
import { usePathname } from 'expo-router';
import OwnerLayout from '../../app/owner/_layout';
import TenantLayout from '../../app/tenant/_layout';
import { useAuth } from '../providers/auth-context';

jest.mock('../providers/auth-context', () => ({ useAuth: jest.fn() }));
// The tabs themselves are covered in owner-onboarding.test.tsx, over the real router.
jest.mock('../hooks/use-owner-access', () => ({
  useOwnerAccess: () => ({ approved: true, refused: false, profileQuery: { isError: false } }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  const React = jest.requireActual('react');
  return {
    usePathname: jest.fn(),
    useRouter: jest.fn(),
    Redirect: ({ href }: { href: unknown }) =>
      React.createElement(Text, null, JSON.stringify(href)),
    Tabs: Object.assign(() => React.createElement(Text, null, 'Protected tabs'), {
      Screen: () => null,
    }),
  };
});

it.each([
  ['owner', 'loading', null, false, 'loading'],
  ['tenant', 'guest', null, false, 'login'],
  ['tenant', 'authenticated', 'admin', true, 'login'],
  ['tenant', 'authenticated', 'owner', true, '/owner'],
  ['owner', 'authenticated', 'tenant', true, '/tenant'],
  ['tenant', 'authenticated', 'tenant', false, '/auth/verify-email'],
  ['owner', 'authenticated', 'owner', true, 'Protected tabs'],
  ['tenant', 'authenticated', 'tenant', true, 'Protected tabs'],
] as const)(
  'guards %s for %s %s verified=%s',
  async (layout, status, role, email_verified, expected) => {
    jest
      .mocked(usePathname)
      .mockReturnValue(layout === 'owner' ? '/owner/properties' : '/tenant/profile');
    jest
      .mocked(useAuth)
      .mockReturnValue({ status, user: role ? { role, email_verified } : null } as ReturnType<
        typeof useAuth
      >);
    const ui = await render(layout === 'owner' ? <OwnerLayout /> : <TenantLayout />);
    if (expected === 'loading') expect(ui.getByLabelText('Checking session')).toBeTruthy();
    else expect(ui.getByText(new RegExp(expected))).toBeTruthy();
    if (expected !== 'Protected tabs') expect(ui.queryByText('Protected tabs')).toBeNull();
  },
);

it.each([
  ['owner', '/owner/account'],
  ['tenant', '/tenant/profile'],
] as const)(
  'keeps %s tabs mounted behind loading overlay during foreground revalidation',
  async (layout, pathname) => {
    jest.mocked(usePathname).mockReturnValue(pathname);
    jest.mocked(useAuth).mockReturnValue({
      status: 'loading',
      user: { role: layout, email_verified: true },
    } as ReturnType<typeof useAuth>);
    const ui = await render(layout === 'owner' ? <OwnerLayout /> : <TenantLayout />);
    expect(ui.getByLabelText('Checking session')).toBeTruthy();
    expect(ui.queryByText('Protected tabs')).toBeNull();
    const hiddenTabs = ui.getByText('Protected tabs', { includeHiddenElements: true });
    expect(hiddenTabs).toBeTruthy();
    const container = hiddenTabs.parent;
    expect(container?.props.pointerEvents).toBe('none');
    expect(container?.props.accessibilityElementsHidden).toBe(true);
    expect(container?.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(container?.props.style).toEqual(expect.objectContaining({ display: 'none' }));
  },
);

it('opens the availability tab to a signed-in owner (T-23M)', async () => {
  jest.mocked(usePathname).mockReturnValue('/owner/availability');
  jest.mocked(useAuth).mockReturnValue({
    status: 'authenticated',
    user: { role: 'owner', email_verified: true },
  } as ReturnType<typeof useAuth>);
  const ui = await render(<OwnerLayout />);
  expect(ui.getByText('Protected tabs')).toBeTruthy();
});

it.each([
  ['tenant', '/tenant/reports', 'Protected tabs'],
  ['tenant', '/tenant/profile', '/auth/verify-email'],
  ['owner', '/owner/reports', 'Protected tabs'],
  ['owner', '/owner/notifications', '/auth/verify-email'],
] as const)('sends an unverified %s at %s to %s (T-32M D3)', async (role, pathname, expected) => {
  jest.mocked(usePathname).mockReturnValue(pathname);
  jest.mocked(useAuth).mockReturnValue({
    status: 'authenticated',
    user: { role, email_verified: false },
  } as ReturnType<typeof useAuth>);
  const ui = await render(role === 'owner' ? <OwnerLayout /> : <TenantLayout />);
  expect(ui.getByText(new RegExp(expected))).toBeTruthy();
});

it('allows verified owner to access the owner visits route', async () => {
  jest.mocked(usePathname).mockReturnValue('/owner/visits');
  jest.mocked(useAuth).mockReturnValue({
    status: 'authenticated',
    user: { role: 'owner', email_verified: true },
  } as ReturnType<typeof useAuth>);
  const ui = await render(<OwnerLayout />);
  expect(ui.getByText('Protected tabs')).toBeTruthy();
  expect(ui.queryByText(/\/owner\/account/)).toBeNull();
});
