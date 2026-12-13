import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import { OWNER_ACCOUNT_NOTICE, ownerEntryPath } from '../../lib/auth-api';
import { PublicDiscoveryHeader } from '../navigation/PublicDiscoveryHeader';
import { PublicFooter } from '../navigation/PublicFooter';
import { OwnerCtaSection } from './OwnerCtaSection';

type Role = 'tenant' | 'owner' | 'admin';

function authFor(role: Role | null): AuthContextValue {
  return {
    status: role ? 'authenticated' : 'guest',
    user: role
      ? {
          id: 'u-1',
          email: `${role}@example.test`,
          role,
          status: 'active',
          email_verified: true,
          created_at: '2026-12-01T00:00:00Z',
        }
      : null,
    profile: null,
    adminMfaVerified: false,
    sessionExpired: false,
    authDisabled: false,
    errorMessage: null,
    refreshSession: vi.fn(() => Promise.resolve()),
    logout: vi.fn(() => Promise.resolve()),
    clearExpiredNotice: vi.fn(),
  } as AuthContextValue;
}

function renderEntryPoints(role: Role | null) {
  render(
    <AuthContext.Provider value={authFor(role)}>
      <MemoryRouter initialEntries={['/search']}>
        <PublicDiscoveryHeader />
        <OwnerCtaSection />
        <PublicFooter />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return {
    header: screen.getByRole('banner'),
    cta: document.getElementById('owner-cta')!,
    footer: screen.getByRole('contentinfo'),
  };
}

const hrefs = (root: HTMLElement) =>
  within(root)
    .queryAllByRole('link')
    .map((link) => link.getAttribute('href'));

describe('ownerEntryPath', () => {
  it('sends Owners to their properties, guests to sign in and other roles nowhere', () => {
    expect(ownerEntryPath('owner')).toBe('/owner/properties');
    expect(ownerEntryPath(undefined)).toBe('/login');
    expect(ownerEntryPath(null)).toBe('/login');
    expect(ownerEntryPath('tenant')).toBeNull();
    expect(ownerEntryPath('admin')).toBeNull();
  });
});

describe('owner entry points', () => {
  it('guests get sign-in owner actions in the header, CTA and footer', () => {
    const { header, cta, footer } = renderEntryPoints(null);
    expect(within(header).getByRole('link', { name: 'For Owners' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(within(cta).getByRole('link', { name: /List Your Property/ })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(within(footer).getByRole('link', { name: /List Your Property/ })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(screen.queryByText(OWNER_ACCOUNT_NOTICE)).not.toBeInTheDocument();
  });

  it('Owners get their properties workspace in every entry point', () => {
    const { header, cta, footer } = renderEntryPoints('owner');
    expect(within(header).getByRole('link', { name: 'For Owners' })).toHaveAttribute(
      'href',
      '/owner/properties',
    );
    expect(within(cta).getByRole('link', { name: /Manage Your Properties/ })).toHaveAttribute(
      'href',
      '/owner/properties',
    );
    expect(within(footer).getByRole('link', { name: /Owner Workspace/ })).toHaveAttribute(
      'href',
      '/owner/properties',
    );
    expect(screen.queryByText(OWNER_ACCOUNT_NOTICE)).not.toBeInTheDocument();
  });

  it('tenants get no owner-only links and see the separate owner account instruction', () => {
    const { header, cta, footer } = renderEntryPoints('tenant');
    for (const root of [header, cta, footer]) {
      expect(hrefs(root).filter((href) => href?.startsWith('/owner'))).toEqual([]);
      expect(hrefs(root)).not.toContain('/login');
    }
    expect(within(header).queryByRole('link', { name: 'For Owners' })).not.toBeInTheDocument();
    expect(within(cta).queryByRole('link', { name: /List Your Property/ })).not.toBeInTheDocument();
    expect(within(cta).getByText(OWNER_ACCOUNT_NOTICE)).toBeInTheDocument();
    expect(within(footer).getByText(OWNER_ACCOUNT_NOTICE)).toBeInTheDocument();
    expect(within(footer).getByRole('link', { name: /Listing Verification/ })).toBeInTheDocument();
  });

  it('admins get no owner-only links and no tenant instruction', () => {
    const { header, cta, footer } = renderEntryPoints('admin');
    for (const root of [header, cta, footer]) {
      expect(hrefs(root).filter((href) => href?.startsWith('/owner'))).toEqual([]);
    }
    expect(screen.queryByText(OWNER_ACCOUNT_NOTICE)).not.toBeInTheDocument();
  });
});
