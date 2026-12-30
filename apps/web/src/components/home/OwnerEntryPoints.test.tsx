import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import { OWNER_ACCOUNT_NOTICE, ownerEntryPath } from '../../lib/auth-api';
import { PublicDiscoveryHeader } from '../navigation/PublicDiscoveryHeader';
import { PublicFooter } from '../navigation/PublicFooter';
import { FOOTER_AREAS } from '../../lib/use-locality-href';
import { OwnerCtaSection } from './OwnerCtaSection';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
});
afterEach(() => vi.restoreAllMocks());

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
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={authFor(role)}>
        <MemoryRouter initialEntries={['/search']}>
          <PublicDiscoveryHeader />
          <OwnerCtaSection />
          <PublicFooter />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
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
  it.each([null, 'owner', 'admin'] as const)(
    'the header and footer of a %s lead to the public owner page',
    (role) => {
      const { header, footer } = renderEntryPoints(role);
      for (const root of [header, footer])
        expect(within(root).getByRole('link', { name: 'For Owners' })).toHaveAttribute(
          'href',
          '/for-owners',
        );
    },
  );

  it('hides For Owners in the header for a tenant while keeping it in the footer', () => {
    const { header, footer } = renderEntryPoints('tenant');
    expect(within(header).queryByRole('link', { name: 'For Owners' })).toBeNull();
    expect(within(footer).getByRole('link', { name: 'For Owners' })).toHaveAttribute(
      'href',
      '/for-owners',
    );
  });

  it('guests get sign-in or sign-up owner actions in the header, banner and footer', () => {
    const { header, cta, footer } = renderEntryPoints(null);
    expect(within(header).getByRole('link', { name: /List Your Property/ })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(within(cta).getByRole('link', { name: 'List Your Property' })).toHaveAttribute(
      'href',
      '/signup?role=owner',
    );
    expect(within(cta).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(within(cta).getByRole('link', { name: 'Owner guide' })).toHaveAttribute(
      'href',
      '/for-owners',
    );
    expect(hrefs(cta)).toHaveLength(3);
    expect(within(footer).getByRole('link', { name: 'List Your Property' })).toHaveAttribute(
      'href',
      '/signup?role=owner',
    );
    expect(within(footer).getByRole('link', { name: 'Owner Sign In' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(screen.queryByText(OWNER_ACCOUNT_NOTICE)).not.toBeInTheDocument();
  });

  it('Owners get their properties workspace in every entry point', () => {
    const { header, cta, footer } = renderEntryPoints('owner');
    expect(within(header).getByRole('link', { name: 'My workspace' })).toHaveAttribute(
      'href',
      '/owner',
    );
    expect(within(cta).getByRole('link', { name: 'Go to Owner Workspace' })).toHaveAttribute(
      'href',
      '/owner',
    );
    expect(within(cta).getByRole('link', { name: 'View Application' })).toHaveAttribute(
      'href',
      '/owner/application',
    );
    expect(hrefs(cta)).toHaveLength(2);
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
    expect(hrefs(cta)).toEqual([]);
    expect(within(cta).getByText(OWNER_ACCOUNT_NOTICE)).toBeInTheDocument();
    expect(within(footer).getByText(OWNER_ACCOUNT_NOTICE)).toBeInTheDocument();
    expect(within(footer).getByRole('link', { name: /Listing Verification/ })).toBeInTheDocument();
  });

  it('admins get no owner-only links and no tenant instruction', () => {
    const { header, cta, footer } = renderEntryPoints('admin');
    for (const root of [header, cta, footer]) {
      expect(hrefs(root).filter((href) => href?.startsWith('/owner'))).toEqual([]);
    }
    expect(hrefs(cta)).toEqual([]);
    expect(within(cta).getByText(/^Administrator accounts can’t list a property/)).toBeVisible();
    expect(screen.queryByText(OWNER_ACCOUNT_NOTICE)).not.toBeInTheDocument();
  });

  it('uses the decorative mountain photo, loaded late, and promises no address', () => {
    const { cta, footer } = renderEntryPoints(null);
    const photo = cta.querySelector('img')!;
    expect(photo).toHaveAttribute('src', '/assets/owner-banner-bg.webp');
    expect(photo).toHaveAttribute('alt', '');
    expect(photo).toHaveAttribute('loading', 'lazy');
    expect(footer).toHaveClass('bg-white');
    expect(footer.outerHTML).not.toContain('#140B33');
    expect(footer).not.toHaveTextContent(/address/i);
  });

  it.each([null, 'owner', 'tenant', 'admin'] as const)(
    'shows a %s what owners really get, without invented claims',
    (role) => {
      const { cta } = renderEntryPoints(role);
      expect(cta).toHaveAccessibleName('Your property. Their next home.');
      expect(
        within(cta)
          .getAllByRole('heading', { level: 3 })
          .map((title) => title.textContent),
      ).toEqual([
        'Reach Student Audiences',
        'Manage Your Listings',
        'Update Room Availability',
        'Structured Listing Review',
      ]);
      expect(cta).toHaveTextContent('Verified badge is awarded separately');
      expect(within(cta).getByText('Dormio Host Hub')).toBeInTheDocument();
      expect(cta).not.toHaveTextContent(
        /thousands|on-site|majitar pg|sat 11:30|beds open|quick|fast|guarantee/i,
      );
    },
  );

  it('groups the footer links and keeps the privacy line accurate', () => {
    const { footer } = renderEntryPoints(null);
    expect(
      within(footer)
        .getAllByRole('heading')
        .map((title) => title.textContent),
    ).toEqual(['Explore', 'For Owners', 'Help & Info', 'Account', 'Popular Areas']);
    expect(footer).toHaveTextContent('Find a place that feels like home.');
    expect(footer).toHaveTextContent('shares only the owner’s phone number');
  });

  it('scrolls to the top from the footer', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const { footer } = renderEntryPoints(null);
    within(footer).getByRole('button', { name: 'Back to Top' }).click();
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  });

  it('keeps every footer route and links the shared list of areas', () => {
    const { footer } = renderEntryPoints(null);
    expect(hrefs(footer)).toEqual(
      expect.arrayContaining([
        '/',
        '/search',
        '/search?verified_only=true',
        '/search?max_rent=8000&sort=price_asc',
        '/about',
        '/#how-it-works',
        '/#dormiostay-standard',
        '/for-owners',
        '/login',
        '/signup',
        '/terms',
        '/privacy',
        '/guidelines',
        '/verification',
        '/faq',
        '/contact',
        'mailto:dormiostay@gmail.com',
      ]),
    );
    for (const { name, label } of FOOTER_AREAS)
      expect(within(footer).getByRole('link', { name: label })).toHaveAttribute(
        'href',
        `/search?location_query=${name.replace(' ', '+')}`,
      );
  });
});
