// T-27 C5: Owner preview navigation from the management list, with existing actions unchanged.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerPropertiesPage } from './OwnerPropertiesPage';
import type { OwnerPropertyDetail, PropertyStatus } from '../../lib/properties-api';

const mockApiClient = vi.fn();

vi.mock('../../lib/api-client', async () => {
  const actual =
    await vi.importActual<typeof import('../../lib/api-client')>('../../lib/api-client');
  return { ...actual, apiClient: (...args: unknown[]) => mockApiClient(...args) };
});

vi.mock('../../lib/auth-store', () => ({
  useAuth: () => ({
    user: { id: 'owner-1', email: 'owner@dormiostay.test', role: 'owner', status: 'active' },
    status: 'authenticated',
  }),
}));

function makeProperty(
  id: string,
  name: string,
  slug: string,
  status: PropertyStatus,
): OwnerPropertyDetail {
  return {
    id,
    owner_id: 'owner-1',
    name,
    slug,
    category_id: 'cat-1',
    description: null,
    gender_policy: null,
    food_policy: null,
    visitor_policy: null,
    curfew_time: null,
    smoking_policy: null,
    status,
    verification_status: 'unverified',
    published_at: null,
    last_availability_update_at: null,
    view_count: 0,
    created_at: '2026-12-12T03:00:00Z',
    updated_at: '2026-12-12T04:00:00Z',
    location: null,
    rooms: [],
    images: [],
    amenity_ids: [],
  };
}

const PROPERTIES = [
  makeProperty('prop-draft', 'Maple Draft PG', 'maple-draft-pg', 'draft'),
  makeProperty('prop-live', 'Cedar Live PG', 'cedar-live-pg', 'approved'),
];

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/owner/properties']}>
        <Routes>
          <Route path="/owner/properties" element={<OwnerPropertiesPage />} />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function card(name: string): HTMLElement {
  const heading = screen.getByRole('heading', { name });
  const element = heading.closest('.flex.flex-col') as HTMLElement | null;
  if (!element) throw new Error(`card for ${name} not found`);
  return element;
}

describe('OwnerPropertiesPage preview navigation (T-27 C5)', () => {
  beforeEach(() => {
    mockApiClient.mockReset();
    mockApiClient.mockImplementation(async (path: string) => {
      if (path === '/users/me/profile')
        return { account: { owner_application_status: 'approved' } };
      if (path === '/owner/properties') return PROPERTIES;
      throw new Error(`unexpected request ${path}`);
    });
  });

  it('offers a preview for each listing next to the unchanged management action', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Maple Draft PG' });

    const draft = within(card('Maple Draft PG'));
    expect(
      draft.getByRole('link', { name: 'Preview Maple Draft PG as students will see it' }),
    ).toHaveAttribute('href', '/property/maple-draft-pg?preview=true');
    expect(draft.getByRole('link', { name: /Resume draft/ })).toHaveAttribute(
      'href',
      '/owner/properties/prop-draft/edit',
    );

    const live = within(card('Cedar Live PG'));
    expect(
      live.getByRole('link', { name: 'Preview Cedar Live PG as students will see it' }),
    ).toHaveAttribute('href', '/property/cedar-live-pg?preview=true');
    expect(live.getByRole('link', { name: /View summary/ })).toHaveAttribute(
      'href',
      '/owner/properties/prop-live/edit',
    );
    expect(screen.getByRole('link', { name: /Add new property/ })).toHaveAttribute(
      'href',
      '/owner/properties/new',
    );
  });

  it('navigates to the private preview route with the correct slug, without any write', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(
      await screen.findByRole('link', { name: 'Preview Maple Draft PG as students will see it' }),
    );
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/property/maple-draft-pg?preview=true',
    );
    // Only the two reads were made: previewing performs no management mutation.
    const calls = mockApiClient.mock.calls as [string, { method?: string } | undefined][];
    expect(calls.map(([path]) => path).sort()).toEqual(['/owner/properties', '/users/me/profile']);
    expect(calls.every(([, init]) => !init?.method)).toBe(true);
  });
});
