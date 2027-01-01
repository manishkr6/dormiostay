import { auditSummary } from '../lib/audit-summary.fixture';
import { render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { AppRoutes } from './router';
import { Providers } from './providers';

const SEARCH_HEADING = 'Explore student stays';

function CurrentPath() {
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="path">{useLocation().pathname}</output>
      <button onClick={() => void navigate(-1)}>Go back</button>
    </>
  );
}

function mockAuthenticatedFetch(role: 'tenant' | 'owner' | 'admin' = 'tenant') {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/api/v1/auth/me')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            user: {
              id: '9a5acc0c-7c13-45ac-b35b-08b9c2f93735',
              email: `${role}@dormiostay.in`,
              role,
              status: 'active',
              email_verified: true,
              created_at: '2026-12-03T00:00:00Z',
            },
            profile: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    if (url.includes('/api/v1/users/me/profile') && role === 'owner') {
      return Promise.resolve(
        new Response(JSON.stringify({ account: { owner_application_status: 'approved' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (url.includes('/api/v1/users/me/profile') && role === 'tenant') {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            account: {
              id: '9a5acc0c-7c13-45ac-b35b-08b9c2f93735',
              email: 'tenant@dormiostay.in',
              role: 'tenant',
              status: 'active',
              email_verified: true,
              created_at: '2026-12-03T00:00:00Z',
            },
            profile: {
              full_name: 'Student Tester',
              phone: null,
              avatar_url: null,
              gender: null,
              preferred_budget_min: null,
              preferred_budget_max: null,
              preferred_areas: [],
              institution_id: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    if (url.includes('/api/v1/admin/overview')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            counts: {
              pending_hosts: 0,
              pending_listings: 0,
              open_reports: 0,
              visits_this_week: 0,
              live_listings: 0,
              failed_emails: 0,
            },
            week_start: '2026-12-21',
            week_end: '2026-12-27',
            recent_activity: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    if (url.includes('/api/v1/admin/audit/summary')) {
      return Promise.resolve(
        new Response(JSON.stringify(auditSummary()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (url.includes('/api/v1/admin/audit')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({ items: [], total: 0, total_capped: false, limit: 25, offset: 0 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    if (url.includes('/api/v1/auth/admin/session')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: '9a5acc0c-7c13-45ac-b35b-08b9c2f93735',
            email: 'admin@dormiostay.in',
            role: 'admin',
            status: 'active',
            email_verified: true,
            created_at: '2026-12-03T00:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    }
    if (
      url.includes('/api/v1/locations') ||
      url.includes('/api/v1/institutions') ||
      url.includes('/api/v1/amenities') ||
      url.includes('/api/v1/property-categories')
    ) {
      return Promise.resolve(
        new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    if (url.includes('/api/v1/properties')) {
      return Promise.resolve(
        new Response(JSON.stringify({ items: [], total: 0, page: 1, page_size: 12 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }
    return Promise.resolve(
      new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
}

beforeEach(() => {
  mockAuthenticatedFetch('tenant');
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('renders the public homepage at /', async () => {
  render(<App />);
  expect(
    await screen.findByRole('heading', { name: /Find a place that feels like home/i }),
  ).toBeInTheDocument();
  expect(screen.getByText('Skip to content')).toHaveAttribute('href', '#main-content');
});

it('renders the component showcase with all button variants and states', () => {
  render(
    <Providers>
      <MemoryRouter initialEntries={['/showcase']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(screen.getByRole('main')).toHaveTextContent('Thoughtful details.');
  expect(screen.getByRole('navigation', { name: 'Component sections' })).toBeInTheDocument();
  expect(document.querySelectorAll('.button-matrix-row')).toHaveLength(6);
  expect(document.querySelectorAll('.button-matrix-row button')).toHaveLength(36);
  expect(screen.getByText('Skip to content')).toHaveAttribute('href', '#main-content');
});
it('sends a signed-in student from /tenant to their profile, with no placeholder page', async () => {
  const user = userEvent.setup();
  render(
    <Providers>
      <MemoryRouter initialEntries={['/', '/tenant']}>
        <AppRoutes />
        <CurrentPath />
      </MemoryRouter>
    </Providers>,
  );
  await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/tenant\/profile$/));
  expect(await screen.findByRole('heading', { level: 1, name: 'Student Profile' })).toBeVisible();
  expect(screen.queryByText(/tenant workspace|layout preview|foundation/i)).not.toBeInTheDocument();
  // The redirect replaced /tenant, so Back leaves the profile instead of returning to it.
  await user.click(screen.getByRole('button', { name: 'Go back' }));
  await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/));
  // The site header opens the student's account menu containing their profile link.
  await user.click(await screen.findByRole('button', { name: /Account menu/ }));
  expect(screen.getByRole('menuitem', { name: 'My profile' })).toHaveAttribute(
    'href',
    '/tenant/profile',
  );
});

it('keeps the student pages in the tenant layout, with real links only', async () => {
  const user = userEvent.setup();
  renderRoutes('/tenant/profile');
  await waitFor(() => expect(document.querySelector('.layout-tenant')).toBeInTheDocument());
  const header = screen.getByRole('banner');
  expect(
    within(within(header).getByRole('navigation', { name: 'Primary navigation' }))
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]),
  ).toEqual([
    ['Home', '/'],
    ['About Us', '/about'],
    ['Explore Stays', '/search'],
  ]);
  await user.click(within(header).getByRole('button', { name: /Account menu/ }));
  const menu = within(header).getByRole('menu', { name: 'Account menu' });
  for (const name of ['Saved', 'Visits', 'My profile'])
    expect(within(menu).getByRole('menuitem', { name })).toBeVisible();
  expect(within(menu).getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  expect(within(header).queryByRole('link', { name: 'My workspace' })).toBeNull();
  expect(screen.queryByText(/UI kit|layout preview|foundation/i)).not.toBeInTheDocument();
});

it.each(['/showcase', '/prototype', '/auth'])(
  'answers %s with "Page not found" in a production build',
  async (path) => {
    vi.stubEnv('DEV', false);
    renderRoutes(path);
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    vi.unstubAllEnvs();
  },
);

it('renders the Admin console with its own routes and no developer previews', async () => {
  vi.restoreAllMocks();
  mockAuthenticatedFetch('admin');
  render(
    <Providers>
      <MemoryRouter initialEntries={['/admin']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  expect(document.title).toBe('Admin dashboard | DormioStay');
  const expected = [
    ['Dashboard', '/admin'],
    ['Hosts', '/admin/hosts'],
    ['Listings', '/admin/properties'],
    ['Reports', '/admin/reports'],
    ['Locations', '/admin/locations'],
    ['Home Hero', '/admin/home-hero'],
    ['Email status', '/admin/email-status'],
    ['Audit log', '/admin/audit'],
  ];
  const linksIn = (element: HTMLElement) =>
    within(within(element).getByRole('navigation', { name: 'Admin management' }))
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
  const sidebar = document.querySelector<HTMLElement>('.admin-sidebar')!;
  expect(linksIn(sidebar)).toEqual(expected);
  expect(within(sidebar).getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.queryByText(/preview|foundation|workspace/i)).not.toBeInTheDocument();
  expect(within(screen.getByRole('banner')).getByText('admin@dormiostay.in')).toBeInTheDocument();

  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Open navigation' }));
  const drawer = screen.getByRole('dialog', { name: 'Admin console' });
  expect(linksIn(drawer)).toEqual(expected);
  await user.click(within(drawer).getByRole('link', { name: 'Audit log' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Audit log' })).toBeVisible();
  expect(await screen.findByText('No entries')).toBeVisible();
});

it('renders the nested Owner layout with OwnerDashboardPage', async () => {
  vi.restoreAllMocks();
  mockAuthenticatedFetch('owner');
  render(
    <Providers>
      <MemoryRouter initialEntries={['/owner']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(await screen.findByRole('heading', { level: 1, name: 'Owner overview' })).toBeVisible();
  expect(document.querySelector('.layout-owner')).toBeInTheDocument();
  expect(document.title).toBe('Owner Dashboard | DormioStay');
});
it('unknown routes offer a working link back to the home page', async () => {
  const user = userEvent.setup();
  render(
    <Providers>
      <MemoryRouter initialEntries={['/does-not-exist']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Back to home →' }));
  expect(
    await screen.findByRole('heading', { level: 1, name: /Find a place that feels like home/i }),
  ).toBeVisible();
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
});
it('showcase opens overlay and toast examples', async () => {
  const user = userEvent.setup();
  renderRoutes('/showcase');
  await user.click(screen.getByRole('tab', { name: 'Overlays' }));
  await user.click(screen.getByRole('button', { name: 'Open modal' }));
  expect(screen.getByRole('dialog', { name: 'A moment to confirm' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Confirm example' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await user.click(screen.getByRole('tab', { name: 'Toasts' }));
  await user.click(screen.getByRole('button', { name: 'Success toast' }));
  expect(screen.getByText('Example saved successfully')).toBeVisible();
});

function renderRoutes(path = '/showcase') {
  return render(
    <StrictMode>
      <Providers>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </Providers>
    </StrictMode>,
  );
}

it('preserves initial keyboard access and focuses each destination across all layouts', async () => {
  const user = userEvent.setup();
  renderRoutes();
  await user.tab();
  expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveFocus();

  // Navigate to Saved via the keyboard-accessible Account menu dropdown.
  const accountTrigger = await within(screen.getByRole('banner')).findByRole('button', {
    name: /Account menu/,
  });
  accountTrigger.focus();
  await user.keyboard('{Enter}');
  const savedItem = await screen.findByRole('menuitem', { name: 'Saved' });
  savedItem.focus();
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('heading', { level: 1, name: /saved/i })).toBeVisible();
  let main = screen.getByRole('main');
  await waitFor(() => expect(main).toHaveFocus());
  await user.tab();
  expect(main).toContainElement(document.activeElement as HTMLElement);

  for (const [name, heading] of [
    ['Explore Stays', SEARCH_HEADING],
    ['DormioStay home', /Find a place that feels like home/i],
  ] as const) {
    const header = screen.getByRole('banner');
    (await within(header).findByRole('link', { name })).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeVisible();
    main = screen.getByRole('main');
    await waitFor(() => expect(main).toHaveFocus());
    await user.tab();
    expect(main).toContainElement(document.activeElement as HTMLElement);
  }
});

it.each([
  ['Home', 'tenant'],
  ['Explore Stays', 'tenant'],
  ['Saved Stays', 'tenant'],
  ['My Workspace', 'owner'],
  ['My Workspace', 'admin'],
] as const)(
  'mobile drawer navigation to %s keeps focus on the destination after closing',
  async (name, role) => {
    const user = userEvent.setup();
    vi.restoreAllMocks();
    mockAuthenticatedFetch(role);
    renderRoutes('/showcase');
    // An owner's pages open once the approval is known.
    if (role === 'owner') await screen.findAllByRole('link', { name: /My workspace/i });
    await user.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    const dialog = screen.getByRole('dialog', { name: 'DormioStay menu' });
    (await within(dialog).findByRole('link', { name: new RegExp(`^${name}`, 'i') })).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const main = await screen.findByRole('main');
    await waitFor(() => expect(main).toHaveFocus());
    await user.tab();
    expect(main).toContainElement(document.activeElement as HTMLElement);
  },
);

it('navigation drawer Escape and same-page links restore trigger focus', async () => {
  const user = userEvent.setup();
  renderRoutes('/tenant/saved');
  const trigger = await screen.findByRole('button', { name: 'Open navigation menu' });
  await user.click(trigger);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'DormioStay menu' });
  within(dialog)
    .getByRole('link', { name: /Saved Stays/i })
    .focus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('back and forward navigation focus the destination layout', async () => {
  const user = userEvent.setup();
  function HistoryControls() {
    const navigate = useNavigate();
    return (
      <>
        <button onClick={() => void navigate(-1)}>Back</button>
        <button onClick={() => void navigate(1)}>Forward</button>
      </>
    );
  }
  render(
    <Providers>
      <MemoryRouter initialEntries={['/showcase', '/search']}>
        <HistoryControls />
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('main')).toHaveFocus();
  expect(screen.getByRole('main')).toHaveTextContent('Thoughtful details.');
  await user.click(screen.getByRole('button', { name: 'Forward' }));
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  expect(await screen.findByRole('heading', { level: 1, name: SEARCH_HEADING })).toBeVisible();
});

it('showcases labelled Select and Textarea success states with editable values', async () => {
  const user = userEvent.setup();
  renderRoutes();
  const selection = screen.getByRole('combobox', { name: 'Successful selection' });
  const note = screen.getByRole('textbox', { name: 'Successful note' });
  expect(selection).toHaveAccessibleDescription('Selection looks good.');
  expect(note).toHaveAccessibleDescription('Your note looks good.');
  expect(selection).not.toHaveAttribute('aria-invalid', 'true');
  expect(note).not.toHaveAttribute('aria-invalid', 'true');
  expect(selection).toHaveValue('one');
  expect(note).toHaveValue('A shared foundation.');
  await user.selectOptions(selection, 'two');
  expect(selection).toHaveValue('two');
  await user.clear(note);
  await user.type(note, 'Looks good');
  expect(screen.getByText('10 / 200 characters')).toBeVisible();
  for (const message of ['Selection looks good.', 'Your note looks good.']) {
    expect(screen.getByText(message)).toHaveClass('field-success');
    expect(screen.getByText(message).querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  }
});

it('keeps header account actions inside desktop-nav and exposes role-scoped links in the mobile drawer', async () => {
  const user = userEvent.setup();
  vi.restoreAllMocks();
  mockAuthenticatedFetch('owner');
  render(
    <Providers>
      <MemoryRouter initialEntries={['/owner']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Owner overview' });
  const header = screen.getByRole('banner');
  expect(within(header).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
  expect(within(header).getByRole('link', { name: 'Explore Stays' })).toHaveAttribute(
    'href',
    '/search',
  );
  expect(within(header).getByRole('link', { name: 'My workspace' })).toHaveAttribute(
    'href',
    '/owner',
  );
  expect(within(header).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();

  const ownerNav = screen.getByRole('navigation', {
    name: /Owner (management|workspace navigation)/i,
  });
  expect(within(ownerNav).getByRole('link', { name: 'Overview' })).toHaveAttribute(
    'href',
    '/owner',
  );
  expect(within(ownerNav).getByRole('link', { name: 'Availability' })).toHaveAttribute(
    'href',
    '/owner/availability',
  );
  expect(within(ownerNav).getByRole('link', { name: 'Host application' })).toHaveAttribute(
    'href',
    '/owner/application',
  );
  expect(within(ownerNav).getByRole('link', { name: 'Account' })).toHaveAttribute(
    'href',
    '/owner/account',
  );

  await user.click(screen.getByRole('button', { name: 'Open navigation menu' }));
  const dialog = screen.getByRole('dialog', { name: 'DormioStay menu' });
  expect(within(dialog).getByRole('button', { name: 'Sign Out' })).toBeInTheDocument();
});
