import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { waitForInitialRoute } from './route-preload';
import { AppRoutes } from './router';

// The entry route chunk never arrives (stalled network request).
vi.mock('../pages/public/SearchResultsPage', () => new Promise(() => {}));
vi.mock('../layouts/PublicDiscoveryLayout', async () => {
  const { Outlet } = await import('react-router');
  return { PublicDiscoveryLayout: () => <Outlet /> };
});

describe('waitForInitialRoute with a stalled route chunk', () => {
  it('stops waiting after the bound so the app mounts with its loading UI', async () => {
    vi.useFakeTimers();
    try {
      let settled = false;
      const wait = waitForInitialRoute('/search', 1500).then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(1499);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await wait;
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }

    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/search']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading DormioStay…');
  });
});
