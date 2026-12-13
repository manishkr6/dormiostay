import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { waitForInitialRoute } from './route-preload';
import { AppRoutes, RouteLoadError } from './router';

// The entry route chunk fails every time (e.g. removed after a deploy).
vi.mock('../pages/public/SearchResultsPage', () => {
  throw new Error('Failed to fetch dynamically imported module');
});
vi.mock('../layouts/PublicDiscoveryLayout', async () => {
  const { Outlet } = await import('react-router');
  return { PublicDiscoveryLayout: () => <Outlet /> };
});

describe('persistent route chunk failure', () => {
  it('settles the initial wait without rejecting and offers a reload action', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const started = Date.now();
    await expect(waitForInitialRoute('/search', 10_000)).resolves.toBeUndefined();
    expect(Date.now() - started).toBeLessThan(5_000);

    const reload = vi.fn();
    const router = createMemoryRouter(
      [{ path: '*', element: <AppRoutes />, errorElement: <RouteLoadError reload={reload} /> }],
      { initialEntries: ['/search'] },
    );
    render(<RouterProvider router={router} />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This page couldn’t load');
    await userEvent.click(screen.getByRole('button', { name: 'Reload page' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
