import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { PublicDiscoveryHeader } from '../../components/navigation/PublicDiscoveryHeader';
import { OWNER_ACCOUNT_NOTICE } from '../../lib/auth-api';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import { AboutPage } from './AboutPage';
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
    expect(within(main).getByText('Student stays across Sikkim')).toBeInTheDocument();
    expect(document.title).toBe('About Us | DormioStay');
  });

  it('is honest about the badge and offers both paths', async () => {
    open('/about');
    await screen.findByRole('heading', { level: 1, name: /feel like home/ });
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent('it cannot be bought');
    expect(main).toHaveTextContent('The Verified badge is not an in-person inspection.');
    expect(main).toHaveTextContent('shares only the owner’s phone number');
    expect(main).not.toHaveTextContent(/\d+\+|\d+%|rating|trusted by|founded|guaranteed|KYC/i);
    const closing = within(screen.getByRole('region', { name: 'Ready to look around?' }));
    expect(closing.getByRole('link', { name: 'Explore Stays' })).toHaveAttribute('href', '/search');
    expect(closing.getByRole('link', { name: 'List Your Property' })).toHaveAttribute(
      'href',
      '/login',
    );
    const places = within(screen.getByRole('region', { name: 'Where we help you look' }));
    expect(places.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(
      ['Tadong', 'Majitar', 'Gangtok', 'MG+Marg', 'Deorali', 'Ranipool', 'Sichey', 'Rangpo'].map(
        (name) => `/search?location_query=${name}`,
      ),
    );
  });

  it('keeps every fact and link in the expectations grid', async () => {
    open('/about');
    const section = await screen.findByRole('region', { name: 'What you can expect from us' });
    expect(
      within(section)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual([
      'An Honest Verified Badge',
      'Reviewed Listings',
      'Campus-Focused',
      'Private Documents',
      'Visit Before You Pay',
      'Support by Email',
    ]);
    for (const fact of [
      'it cannot be purchased',
      'The Verified badge is not an in-person inspection.',
      'Host documents are kept in private storage.',
      'before you pay anyone',
      'DormioStay does not collect rent or deposits.',
    ])
      expect(section).toHaveTextContent(fact);
    expect(hrefs(section)).toEqual([
      '/verification',
      'mailto:dormiostay@gmail.com',
      '/terms',
      '/privacy',
    ]);
  });

  it('keeps every privacy fact and link in the three cards', async () => {
    open('/about');
    const section = await screen.findByRole('region', { name: 'Private things stay private' });
    for (const fact of [
      'Host documents are kept in private storage.',
      'shares only the owner’s phone number, and only with that student.',
      'it cannot be bought',
      'The Verified badge is not an in-person inspection.',
    ])
      expect(section).toHaveTextContent(fact);
    expect(hrefs(section)).toEqual([
      '/verification',
      'mailto:dormiostay@gmail.com',
      '/terms',
      '/privacy',
    ]);
  });

  it('shows both journeys, or only the one chosen', async () => {
    open('/about');
    const section = within(
      await screen.findByRole('region', { name: 'One platform, two simple journeys' }),
    );
    const list = section.getByRole('tablist', { name: 'Choose a journey' });
    const tabs = within(list).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Split View',
      'For Students',
      'For Owners',
    ]);
    const state = () => ({
      selected: tabs.map((tab) => tab.getAttribute('aria-selected')),
      shown: section.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
      links: hrefs(section.getByRole('tabpanel')),
    });
    expect(state()).toEqual({
      selected: ['true', 'false', 'false'],
      shown: ['For Students', 'For Owners'],
      links: ['/search', '/for-owners'],
    });
    await userEvent.click(tabs[1]!);
    expect(state()).toEqual({
      selected: ['false', 'true', 'false'],
      shown: ['For Students'],
      links: ['/search'],
    });
    await userEvent.keyboard('{ArrowRight}');
    expect(state()).toEqual({
      selected: ['false', 'false', 'true'],
      shown: ['For Owners'],
      links: ['/for-owners'],
    });
  });

  it('opens the search for the area of the chosen card', async () => {
    function Where() {
      const { pathname, search } = useLocation();
      return <output>{pathname + search}</output>;
    }
    render(
      <Providers>
        <MemoryRouter initialEntries={['/about']}>
          <Routes>
            <Route path="/about" element={<AboutPage />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </Providers>,
    );
    await userEvent.click(screen.getByRole('link', { name: /Majitar \(SMIT\)/ }));
    expect(screen.getByRole('status')).toHaveTextContent('/search?location_query=Majitar');
  });

  it.each([
    ['guest', '/login'],
    ['owner', '/owner/properties'],
    ['tenant', '/for-owners'],
  ] as const)('sends a %s who lists a property to %s', (role, path) => {
    const auth =
      role === 'guest'
        ? { status: 'guest', user: null }
        : { status: 'authenticated', user: { role } };
    render(
      <Providers>
        <AuthContext.Provider value={auth as unknown as AuthContextValue}>
          <MemoryRouter>
            <AboutPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </Providers>,
    );
    expect(screen.getByRole('link', { name: 'List Your Property' })).toHaveAttribute('href', path);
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
    expect(within(main).getByText('Clear room details upfront')).toBeInTheDocument();
  });

  it('switches the stage in Your Path to Hosting and opens its part of the guide', async () => {
    open('/for-owners');
    const stage = await screen.findByRole('button', { name: /^Welcome Students/ });
    expect(screen.getByRole('button', { name: /^Sign In/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(stage);
    expect(stage).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^Sign In/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText('You decide which visits to accept.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Full guide' }));
    expect(screen.getByRole('tab', { name: /Publish & Accept Visits/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('scores the five things the application needs, without storing them', async () => {
    const store = vi.spyOn(Storage.prototype, 'setItem');
    open('/for-owners');
    const bar = await screen.findByRole('progressbar', { name: 'Readiness Score' });
    const list = screen.getByRole('list', { name: 'What to keep ready' });
    const items = within(list).getAllByRole('button', { pressed: false });
    const score = within(bar.parentElement!);
    expect(items).toHaveLength(5);
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    expect(score.queryByRole('button', { name: 'Reset ticks' })).toBeNull();
    store.mockClear();
    items[0]!.focus();
    await userEvent.keyboard(' ');
    expect(items[0]).toHaveAttribute('aria-pressed', 'true');
    for (const [index, item] of items.entries()) {
      if (index > 0) await userEvent.click(item);
      expect(bar).toHaveAttribute('aria-valuenow', String((index + 1) * 20));
      expect(screen.getByText(`${index + 1} of 5 ready`)).toBeVisible();
      expect(score.queryAllByRole('link')).toHaveLength(index === 4 ? 1 : 0);
    }
    expect(screen.getByText('100%')).toBeVisible();
    expect(score.getByRole('link', { name: 'Start Host Application' })).toHaveAttribute(
      'href',
      '/signup?role=owner',
    );
    await userEvent.click(items[0]!);
    expect(bar).toHaveAttribute('aria-valuenow', '80');
    expect(score.queryByRole('link')).toBeNull();
    await userEvent.click(score.getByRole('button', { name: 'Reset ticks' }));
    expect(bar).toHaveAttribute('aria-valuenow', '0');
    expect(within(list).queryAllByRole('button', { pressed: true })).toEqual([]);
    expect(bar.parentElement).toHaveFocus();
    expect(store).not.toHaveBeenCalled();
    expect(screen.getByRole('main')).toHaveTextContent('PDF, JPG or PNG, up to 5 MB');
  });

  it('says what the badge is not, and has no sign-in dialog of its own', async () => {
    open('/for-owners');
    await screen.findByRole('heading', { level: 1, name: /List your PG or hostel/ });
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent('The Verified badge is not an in-person inspection.');
    expect(hrefs(main)).toContain('mailto:dormiostay@gmail.com');
    expect(within(main).getByRole('link', { name: 'Create Owner Account' })).toHaveAttribute(
      'href',
      '/signup?role=owner',
    );
    expect(within(main).getByRole('link', { name: 'Go to Owner Sign In' })).toHaveAttribute(
      'href',
      '/login',
    );
    const portal = within(screen.getByRole('complementary', { name: 'Returning owner' }));
    expect(portal.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Resume a saved draft',
      'Track review & approval status',
      'Update open bed counts anytime',
    ]);
    expect(portal.getByRole('link', { name: 'dormiostay@gmail.com' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: /Team Review/ }));
    expect(within(main).getByRole('link', { name: 'Check Status' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the exact facts of all six benefits', async () => {
    open('/for-owners');
    const section = await screen.findByRole('region', {
      name: 'Made for owners who host students',
    });
    expect(
      within(section)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual([
      'Direct Student Visit Requests',
      'Verified Host Trust',
      'Campus-Targeted Reach',
      'Transparent Room Presentation',
      'Availability in Your Hands',
      'Private Document Handling',
    ]);
    expect(section).toHaveTextContent('The Verified badge is not an in-person inspection.');
    expect(section).toHaveTextContent('near SMIT, Sikkim University, ICFAI and Gangtok.');
    expect(section).toHaveTextContent('opened only by you and our reviewers.');
    expect(
      within(within(section).getByRole('list', { name: 'How a visit request works' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Request', 'Accept', 'Share phone']);
  });

  it('shows one step at a time', async () => {
    open('/for-owners');
    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('email address and a password');
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
      'false',
    ]);
    await userEvent.click(tabs[2]!);
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Check approval status');
  });

  it('opens and closes an answer, and does not promise rent changes on a live listing', async () => {
    open('/for-owners');
    const question = await screen.findByRole('button', { name: /update rent or room/ });
    const faq = within(screen.getByRole('region', { name: 'Questions owners ask' }));
    const answer = faq.getByText(/Rent and other details are locked/);
    expect(question).toHaveAttribute('aria-expanded', 'false');
    expect(answer).not.toBeVisible();
    expect(faq.getAllByRole('button')).toHaveLength(7);
    expect(faq.getByRole('link', { name: 'dormiostay@gmail.com' })).toHaveAttribute(
      'href',
      'mailto:dormiostay@gmail.com',
    );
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

describe('visit flow', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const show = () => {
    render(
      <MemoryRouter>
        <ForOwnersPage />
      </MemoryRouter>,
    );
    return within(screen.getByRole('list', { name: 'How a visit request works' }));
  };
  const active = () =>
    screen.getByRole('list', { name: 'How a visit request works' }).querySelector('[data-active]')
      ?.textContent;
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it('brings each step forward in turn', () => {
    show();
    const seen = [active()];
    for (let i = 0; i < 3; i += 1) {
      wait(1500);
      seen.push(active());
    }
    expect(seen).toEqual(['Request', 'Accept', 'Share phone', 'Request']);
  });

  it('waits for the keyboard, and holds a chosen step until it is chosen again', () => {
    const flow = show();
    const accept = flow.getByRole('button', { name: 'Accept' });
    act(() => accept.focus());
    wait(6000);
    expect(active()).toBe('Accept');
    act(() => accept.blur());
    wait(1500);
    expect(active()).toBe('Share phone');
    fireEvent.click(accept);
    expect(accept).toHaveAttribute('aria-pressed', 'true');
    wait(6000);
    expect(active()).toBe('Accept');
    fireEvent.click(accept);
    wait(1500);
    expect(active()).toBe('Share phone');
  });

  it('stands still, and flat, with reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const flow = show();
    const before = active();
    wait(6000);
    expect(active()).toBe(before);
    for (const pill of flow.getAllByRole('button'))
      expect(pill.querySelector<HTMLElement>('[data-pill]')?.style.transform).toBe('');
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
    const expectedNav =
      role === 'tenant'
        ? NAV.filter(([, path]) => path !== '/for-owners').map(([, path]) => path)
        : NAV.map(([, path]) => path);
    expect(hrefs(menu)).toEqual([
      ...expectedNav,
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
