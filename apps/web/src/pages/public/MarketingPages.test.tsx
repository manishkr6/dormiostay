import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { PublicDiscoveryHeader } from '../../components/navigation/PublicDiscoveryHeader';
import { OWNER_ACCOUNT_NOTICE } from '../../lib/auth-api';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import { ForOwnersPage } from './ForOwnersPage';

const NAV = [
  ['Home', '/'],
  ['About Us', '/about'],
  ['Explore Stays', '/search'],
  ['For Owners', '/for-owners'],
] as const;

const json = (body: unknown, status: number) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    json({ error: { code: 'NOT_FOUND', message: 'x', fields: {} } }, 404),
  );
});

function open(path: string) {
  render(
    <Providers>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
}

function openAs(role: 'owner' | 'tenant' | 'admin') {
  render(
    <AuthContext.Provider
      value={{ status: 'authenticated', user: { role } } as unknown as AuthContextValue}
    >
      <MemoryRouter>
        <ForOwnersPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const hrefs = (root: HTMLElement) =>
  within(root)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'));

describe('header navigation', () => {
  it.each(NAV)('marks only %s as the current page at %s', async (label, path) => {
    open(path);
    const nav = await screen.findByRole('navigation', { name: 'Primary navigation' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual(NAV);
    expect(
      links
        .filter((link) => link.getAttribute('aria-current') === 'page')
        .map((l) => l.textContent),
    ).toEqual([label]);
  });

  it('has the same links in the mobile menu', async () => {
    open('/about');
    await userEvent.click(await screen.findByRole('button', { name: 'Open navigation menu' }));
    const menu = await screen.findByRole('navigation', { name: 'Mobile navigation' });
    expect(hrefs(menu)).toEqual(NAV.map(([, path]) => path));
    for (const [name, path] of NAV) {
      expect(within(menu).getByRole('link', { name })).toHaveAttribute('href', path);
    }
  });
});

it('opens a page at its top when a link leads there', async () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  open('/about');
  await screen.findByRole('heading', { level: 1, name: /feel like home/ });
  expect(scrollTo).not.toHaveBeenCalled();
  await userEvent.click(
    within(screen.getByRole('contentinfo')).getByRole('link', { name: 'For Owners' }),
  );
  await screen.findByRole('heading', { level: 1, name: /List your PG or hostel/ });
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
});

describe('About Us', () => {
  it('leads to search, the owner page, the policies and each town', async () => {
    open('/about');
    await screen.findByRole('heading', { level: 1, name: /feel like home/ });
    const main = screen.getByRole('main');
    expect(hrefs(main)).toEqual(
      expect.arrayContaining([
        '/search',
        '/for-owners',
        '/terms',
        '/privacy',
        '/verification',
        'mailto:dormiostay@gmail.com',
      ]),
    );
    expect(within(main).getByRole('link', { name: /Majitar \(SMIT\)/ })).toHaveAttribute(
      'href',
      '/search?location_query=Majitar',
    );
    expect(document.title).toBe('About Us | DormioStay');
  });
});

describe('For Owners', () => {
  it('sends guests to the real sign-up and sign-in pages', async () => {
    open('/for-owners');
    await screen.findByRole('heading', { level: 1, name: /List your PG or hostel/ });
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Start Listing' })).toHaveAttribute(
      'href',
      '/signup?role=owner',
    );
    for (const link of within(main).getAllByRole('link', { name: 'Owner Sign In' }))
      expect(link).toHaveAttribute('href', '/login');
    expect(within(main).getByText('Direct Student Visit Requests')).toBeVisible();
    expect(within(main).getByRole('heading', { name: 'What to keep ready' })).toBeVisible();
    expect(within(main).getByText('An active phone number')).toBeVisible();
  });

  it('shows one step at a time', async () => {
    open('/for-owners');
    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('email address and a password');
    await userEvent.click(tabs[2]!);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Check approval status');
  });

  it('opens and closes an answer, and does not promise rent changes on a live listing', async () => {
    open('/for-owners');
    const question = await screen.findByRole('button', { name: /update rent or room/ });
    const answer = screen.getByText(/Rent and other details are locked/);
    expect(question).toHaveAttribute('aria-expanded', 'false');
    expect(answer).not.toBeVisible();
    await userEvent.click(question);
    expect(question).toHaveAttribute('aria-expanded', 'true');
    expect(answer).toBeVisible();
    await userEvent.click(question);
    expect(answer).not.toBeVisible();
  });

  it('sends a signed-in Owner to the dashboard and the application', () => {
    openAs('owner');
    expect(hrefs(document.body)).toEqual(expect.arrayContaining(['/owner', '/owner/application']));
    expect(hrefs(document.body)).not.toContain('/login');
  });

  it.each(['tenant', 'admin'] as const)('gives a signed-in %s no owner or sign-in link', (role) => {
    openAs(role);
    const links = hrefs(document.body);
    expect(links.filter((href) => /^\/(owner|login|signup)/.test(href ?? ''))).toEqual([]);
    expect(screen.queryAllByText(OWNER_ACCOUNT_NOTICE)).toHaveLength(role === 'tenant' ? 2 : 0);
  });
});

describe('mobile menu', () => {
  const USER = {
    id: 'u1',
    email: 'asha@example.com',
    status: 'active',
    email_verified: true,
    created_at: '2026-12-01T00:00:00Z',
  };
  const openMenu = async (role?: 'owner' | 'tenant' | 'admin') => {
    const logout = vi.fn().mockResolvedValue(undefined);
    const auth = role
      ? { status: 'authenticated', user: { ...USER, role }, profile: null, logout }
      : { status: 'guest', user: null, profile: null, logout };
    render(
      <Providers>
        <AuthContext.Provider value={auth as unknown as AuthContextValue}>
          <MemoryRouter initialEntries={['/search']}>
            <PublicDiscoveryHeader />
          </MemoryRouter>
        </AuthContext.Provider>
      </Providers>,
    );
    const trigger = screen.getByRole('button', { name: 'Open navigation menu' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(trigger);
    return { menu: screen.getByRole('dialog', { name: 'DormioStay menu' }), trigger, logout };
  };

  it('gives guests areas, sign-in, listing and legal links, and marks the current page', async () => {
    const { menu, trigger } = await openMenu();
    const link = (name: string) => within(menu).getByRole('link', { name });
    expect(link('Explore Stays')).toHaveAttribute('aria-current', 'page');
    expect(link('Explore Stays')).toHaveAccessibleDescription('Browse PGs, hostels & co-living');
    expect(link('Home')).not.toHaveAttribute('aria-current');
    expect(link('Majitar (SMIT)')).toHaveAttribute('href', '/search?location_query=Majitar');
    expect(link('List Your Property')).toHaveAttribute('href', '/login');
    expect(link('Sign In')).toHaveAttribute('href', '/login');
    expect(link('Terms')).toHaveAttribute('href', '/terms');
    expect(link('Privacy')).toHaveAttribute('href', '/privacy');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it.each([
    ['tenant', ['/tenant/saved', '/tenant/visits', '/tenant/notifications'], '/tenant/profile'],
    ['owner', ['/owner/notifications'], '/owner'],
    ['admin', [], '/admin/mfa'],
  ] as const)('keeps every %s link and signs out', async (role, account, home) => {
    const { menu, logout } = await openMenu(role);
    expect(within(menu).getByText('asha@example.com')).toBeVisible();
    expect(hrefs(menu)).toEqual([
      ...NAV.map(([, path]) => path),
      ...account,
      home,
      'mailto:dormiostay@gmail.com',
      '/terms',
      '/privacy',
    ]);
    await userEvent.click(within(menu).getByRole('button', { name: 'Sign Out' }));
    expect(logout).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
