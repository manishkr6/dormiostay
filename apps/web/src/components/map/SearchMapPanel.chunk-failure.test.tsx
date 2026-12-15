// T-26: the lazily loaded map canvas chunk itself fails to load (network error, stale deploy).
// The mobile List/Map navigation must stay outside that failure boundary.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../app/providers';
import { SearchResultsPage } from '../../pages/public/SearchResultsPage';

vi.mock('./PropertyMapCanvas', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

afterEach(() => vi.restoreAllMocks());

describe('T-26 map chunk rejection on mobile', () => {
  it('shows the map failure notice and keeps Show list working with focus intact', async () => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    const propertyRequests: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(raw, 'http://localhost');
      const json = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      if (url.pathname.endsWith('/properties')) {
        propertyRequests.push(url.search);
        return json(200, {
          items: [
            {
              id: 'a',
              name: 'Stay a',
              slug: 'stay-a',
              category_id: 'c',
              category_name: 'PG',
              gender_policy: 'girls',
              verification_status: 'verified',
              published_at: null,
              updated_at: '2026-12-12T00:00:00Z',
              last_availability_update_at: null,
              starting_monthly_rent: 6500,
              matching_available_beds: 1,
              total_available_beds: 4,
              sharing_types: ['double'],
              location: null,
              cover_image: null,
              amenities: [],
              distance_km: null,
              distance_is_approximate: null,
              distance_label: null,
            },
          ],
          total: 1,
          page: 1,
          page_size: 12,
        });
      }
      if (url.pathname.endsWith('/auth/me')) {
        return json(401, { error: { code: 'UNAUTH', message: 'x' } });
      }
      if (url.pathname.endsWith('/locations') || url.pathname.endsWith('/amenities')) {
        return json(200, { items: [] });
      }
      if (url.pathname.endsWith('/institutions')) return json(200, { items: [] });
      return json(404, { error: { code: 'NOT_FOUND', message: 'nf' } });
    });
    const user = userEvent.setup();
    render(
      <Providers>
        <MemoryRouter initialEntries={['/search?min_rent=4000']}>
          <Routes>
            <Route
              path="/search"
              element={
                <SearchResultsPage
                  mapTestOverrides={{
                    configuration: { ok: true, styleUrl: '/fixture-style.json', source: 'fixture' },
                    webglAvailable: true,
                  }}
                />
              }
            />
          </Routes>
        </MemoryRouter>
      </Providers>,
    );
    await screen.findByRole('link', { name: 'Stay a' });
    const requestsBefore = propertyRequests.length;
    await user.click(screen.getByRole('button', { name: 'Show map' }));
    const showList = await screen.findByRole('button', { name: 'Show list' });
    expect(await screen.findByText('The map could not be loaded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show list' })).toBe(showList);
    expect(showList).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('link', { name: 'Stay a' })).toBeInTheDocument();
    // The cached list returns; neither the map failure nor going back issues a new search.
    expect(propertyRequests).toHaveLength(requestsBefore);
  });
});
