import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AdminMasterDataPage } from './AdminMasterDataPage';
import * as masterDataApi from '../../lib/master-data-api';

vi.mock('../../lib/master-data-api', async () => {
  const actual = await vi.importActual<typeof import('../../lib/master-data-api')>(
    '../../lib/master-data-api',
  );
  return {
    ...actual,
    listAdminLocations: vi.fn(),
    listAdminInstitutions: vi.fn(),
    listAdminAmenities: vi.fn(),
    listAdminPropertyCategories: vi.fn(),
    createAdminLocation: vi.fn(),
    updateAdminLocation: vi.fn(),
    createAdminAmenity: vi.fn(),
  };
});

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminMasterDataPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AdminMasterDataPage (T-15)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(masterDataApi.listAdminLocations).mockResolvedValue([
      {
        id: 'loc-gangtok',
        name: 'Gangtok',
        type: 'city',
        parent_id: null,
        latitude: null,
        longitude: null,
        aliases: ['Gangtok Central'],
        display_order: 1,
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(masterDataApi.listAdminInstitutions).mockResolvedValue([]);
    vi.mocked(masterDataApi.listAdminAmenities).mockResolvedValue([
      {
        id: 'am-wifi',
        name: 'Wi-Fi',
        icon: 'wifi',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ]);
    vi.mocked(masterDataApi.listAdminPropertyCategories).mockResolvedValue([]);
  });

  it('renders locations table and creates a new location via accessible drawer', async () => {
    const user = userEvent.setup();
    vi.mocked(masterDataApi.createAdminLocation).mockResolvedValueOnce({
      id: 'loc-namchi',
      name: 'Namchi',
      type: 'city',
      parent_id: null,
      latitude: 27.16,
      longitude: 88.36,
      aliases: ['South Hub'],
      display_order: 2,
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    });

    renderPage();
    expect(await screen.findByText('Gangtok')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Add location/i }));
    await user.type(screen.getByLabelText('Name'), 'Namchi');
    await user.click(screen.getByLabelText('Type'));
    await user.click(screen.getByRole('option', { name: 'City' }));
    await user.type(screen.getByLabelText('Aliases'), 'South Hub{Enter}');
    await user.clear(screen.getByLabelText('Display order'));
    await user.type(screen.getByLabelText('Display order'), '2');
    await user.type(screen.getByLabelText('Latitude'), '27.16');
    await user.type(screen.getByLabelText('Longitude'), '88.36');
    await user.click(screen.getByRole('button', { name: 'Create location' }));

    await waitFor(() =>
      expect(masterDataApi.createAdminLocation).toHaveBeenCalledWith({
        name: 'Namchi',
        type: 'city',
        parent_id: null,
        latitude: 27.16,
        longitude: 88.36,
        aliases: ['South Hub'],
        display_order: 2,
        is_active: true,
      }),
    );
    expect(await screen.findByText('Namchi was created.')).toBeInTheDocument();
  });

  it('validates half-coordinates client-side and supports soft deactivation confirmation', async () => {
    const user = userEvent.setup();
    vi.mocked(masterDataApi.updateAdminLocation).mockResolvedValueOnce({
      id: 'loc-gangtok',
      name: 'Gangtok',
      type: 'city',
      parent_id: null,
      latitude: null,
      longitude: null,
      aliases: ['Gangtok Central'],
      display_order: 1,
      is_active: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    });

    renderPage();
    expect(await screen.findByText('Gangtok')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Deactivate Gangtok' }));
    expect(masterDataApi.updateAdminLocation).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Confirm deactivation' }));
    await waitFor(() =>
      expect(masterDataApi.updateAdminLocation).toHaveBeenCalledWith('loc-gangtok', {
        is_active: false,
      }),
    );

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: /Add location/i }));
    await user.type(screen.getByLabelText('Name'), 'BadCoords');
    await user.type(screen.getByLabelText('Latitude'), '27.33');
    await user.click(screen.getByRole('button', { name: 'Create location' }));

    expect(
      await screen.findByText('Provide both latitude and longitude, or leave both blank.'),
    ).toBeInTheDocument();
  });

  it('switches tabs and displays amenities', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Amenities' }));
    expect(await screen.findByText('Wi-Fi')).toBeInTheDocument();
  });
});

it('sends catalog mutations as JSON objects with the session CSRF token', async () => {
  const api = await vi.importActual<typeof masterDataApi>('../../lib/master-data-api');
  const { clearCsrfToken } = await import('../../lib/api-client');
  clearCsrfToken();
  const bodies: unknown[] = [];
  const fetchMock = vi.fn(async (path: string, init: RequestInit) => {
    if (path === '/api/v1/auth/csrf') return Response.json({ token: 'test-csrf' });
    expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('test-csrf');
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  try {
    const location = {
      name: 'City',
      type: 'city' as const,
      parent_id: null,
      latitude: null,
      longitude: null,
      aliases: [],
      display_order: 0,
      is_active: true,
    };
    const institution = {
      name: 'University',
      location_id: 'city-id',
      latitude: null,
      longitude: null,
      aliases: [],
      is_active: true,
    };
    const amenity = { name: 'Parking', icon: null, is_active: true };
    const category = { name: 'Hostel', is_active: true };
    const update = { is_active: false };
    await api.createAdminLocation(location);
    await api.createAdminInstitution(institution);
    await api.createAdminAmenity(amenity);
    await api.createAdminPropertyCategory(category);
    await api.updateAdminLocation('id', update);
    await api.updateAdminInstitution('id', update);
    await api.updateAdminAmenity('id', update);
    await api.updateAdminPropertyCategory('id', update);
    expect(bodies).toEqual([
      location,
      institution,
      amenity,
      category,
      update,
      update,
      update,
      update,
    ]);
  } finally {
    clearCsrfToken();
    vi.unstubAllGlobals();
  }
});
