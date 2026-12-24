import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Suspense } from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { preloadInitialRoute, routePreloadForTesting } from './route-preload';
import { AppRoutes as Routes } from './router';

const AppRoutes = () => (
  <QueryClientProvider client={new QueryClient()}>
    <Routes />
  </QueryClientProvider>
);

vi.mock('../pages/public/SearchResultsPage', () => ({
  SearchResultsPage: () => <h1>Search page loaded</h1>,
}));
vi.mock('../pages/public/HomePage', () => ({
  HomePage: () => <h1>Home page loaded</h1>,
}));
vi.mock('../layouts/PublicDiscoveryLayout', async () => {
  const { Outlet } = await import('react-router');
  return { PublicDiscoveryLayout: () => <Outlet /> };
});

describe('preloadInitialRoute', () => {
  it('ignores routes without a preloadable chunk', async () => {
    await expect(preloadInitialRoute('/login')).resolves.toBeUndefined();
  });

  it('renders a preloaded route in the first commit without the route fallback', async () => {
    await preloadInitialRoute('/search/');
    // Synchronous render: a suspended route would leave the fallback in this commit.
    render(
      <MemoryRouter initialEntries={['/search']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Search page loaded' })).toBeInTheDocument();
    expect(screen.queryByText('Loading DormioStay…')).not.toBeInTheDocument();
  });

  it('keeps lazy navigation working from a preloaded route', async () => {
    await preloadInitialRoute('/search');
    const router = createMemoryRouter([{ path: '*', element: <AppRoutes /> }], {
      initialEntries: ['/search'],
    });
    render(<RouterProvider router={router} />);
    expect(screen.getByRole('heading', { name: 'Search page loaded' })).toBeInTheDocument();
    await router.navigate('/');
    expect(await screen.findByRole('heading', { name: 'Home page loaded' })).toBeInTheDocument();
  });

  it('requests a chunk once across preload and lazy render', async () => {
    const load = vi.fn(() => Promise.resolve({ default: () => <p>Loaded once</p> }));
    const route = routePreloadForTesting.preloadableRoute(load);
    const first = route.preload();
    expect(route.preload()).toBe(first);
    render(
      <Suspense fallback={<p>Waiting</p>}>
        <route.Component />
      </Suspense>,
    );
    expect(await screen.findByText('Loaded once')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
