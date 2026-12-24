import { render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { AppRoutes } from './router';
import { Providers } from './providers';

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
it.each(['Auth', 'Tenant'])('renders the nested %s layout', async (name) => {
  vi.restoreAllMocks();
  mockAuthenticatedFetch('tenant');
  render(
    <Providers>
      <MemoryRouter initialEntries={[`/${name.toLowerCase()}`]}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(await screen.findByRole('heading', { level: 1, name: `${name} workspace` })).toBeVisible();
  expect(document.querySelector(`.layout-${name.toLowerCase()}`)).toBeInTheDocument();
  expect(document.title).toBe(`${name} layout preview | DormioStay`);
});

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
    ['Email status', '/admin/email-status'],
    ['Audit log', '/admin/audit'],
  ];
  const linksIn = (element: HTMLElement) =>
    within(element)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
  const sidebar = document.querySelector<HTMLElement>('.sidebar')!;
  expect(linksIn(sidebar)).toEqual(expected);
  expect(within(sidebar).getByText('Dashboard')).toHaveAttribute('aria-current', 'page');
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
it('unknown routes offer a working link back to the showcase', async () => {
  const user = userEvent.setup();
  render(
    <Providers>
      <MemoryRouter initialEntries={['/does-not-exist']}>
        <AppRoutes />
      </MemoryRouter>
    </Providers>,
  );
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Back to the UI kit →' }));
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Thoughtful details.');
  expect(screen.getByRole('main')).toHaveFocus();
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
  for (const name of ['Auth', 'Tenant', 'UI kit']) {
    const header = screen.getByRole('banner');
    within(header).getByRole('link', { name }).focus();
    await user.keyboard('{Enter}');
    const main = await screen.findByRole('main');
    await waitFor(() => expect(main).toHaveFocus());
    expect(main).toHaveTextContent(name === 'UI kit' ? 'Thoughtful details.' : `${name} workspace`);
    await user.tab();
    expect(main).toContainElement(document.activeElement as HTMLElement);
  }
});

it.each(['Auth', 'Tenant', 'Owner', 'Admin', 'UI kit'])(
  'mobile drawer navigation to %s keeps focus on the destination after closing',
  async (name) => {
    const user = userEvent.setup();
    // Root → /showcase also covers navigation without a layout remount.
    if (name === 'Owner' || name === 'Admin') {
      vi.restoreAllMocks();
      mockAuthenticatedFetch(name === 'Owner' ? 'owner' : 'admin');
    }
    renderRoutes(name === 'UI kit' ? '/does-not-exist' : '/showcase');
    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    const dialog = screen.getByRole('dialog', { name: 'Layout previews' });
    within(dialog).getByRole('link', { name }).focus();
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
  renderRoutes('/showcase');
  await user.click(within(screen.getByRole('banner')).getByRole('link', { name: 'UI kit' }));
  const trigger = screen.getByRole('button', { name: 'Open navigation' });
  await user.click(trigger);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.click(trigger);
  const dialog = screen.getByRole('dialog');
  within(dialog).getByRole('link', { name: 'UI kit' }).focus();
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
      <MemoryRouter initialEntries={['/showcase', '/tenant']}>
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
  expect(screen.getByRole('main')).toHaveTextContent('Tenant workspace');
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
  const header = document.querySelector('.site-header');
  expect(header).not.toBeNull();
  // Header should only expose account/sign-out inside .desktop-nav (collapsed on mobile/tablet)
  expect(header?.querySelector('.desktop-nav')).toHaveTextContent('Sign out');
  const directChildren = Array.from(header?.querySelector('.header-inner')?.children ?? []);
  const outsideDesktopNav = directChildren.filter(
    (el) => !el.classList.contains('desktop-nav') && !el.classList.contains('mobile-menu'),
  );
  for (const el of outsideDesktopNav) {
    expect(el).not.toHaveTextContent('Sign out');
    expect(el).not.toHaveTextContent('Availability');
  }

  await user.click(screen.getByRole('button', { name: 'Open navigation' }));
  const dialog = screen.getByRole('dialog', { name: 'Layout previews' });
  const workspaceNav = within(dialog).getByRole('navigation', { name: 'Workspace navigation' });
  expect(within(workspaceNav).getByRole('link', { name: 'Overview' })).toHaveAttribute(
    'href',
    '/owner',
  );
  expect(within(workspaceNav).getByRole('link', { name: 'Availability' })).toHaveAttribute(
    'href',
    '/owner/availability',
  );
  expect(within(workspaceNav).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  expect(
    within(workspaceNav).queryByRole('link', { name: 'Host applications' }),
  ).not.toBeInTheDocument();
});
