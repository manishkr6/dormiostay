import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPropertiesPage } from './AdminPropertiesPage';
import { ApiError } from '../../lib/api-client';
import type {
  AdminPropertyDetail,
  AdminPropertyQueueResponse,
} from '../../lib/admin-properties-api';

const mockApiClient = vi.fn();

vi.mock('../../lib/api-client', async () => {
  const actual =
    await vi.importActual<typeof import('../../lib/api-client')>('../../lib/api-client');
  return {
    ...actual,
    apiClient: (...args: unknown[]) => mockApiClient(...args),
  };
});

vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({
    user: { id: 'admin-1', email: 'admin@dormiostay.test', role: 'admin', status: 'active' },
    status: 'authenticated',
  }),
}));

function makeDetail(overrides: Partial<AdminPropertyDetail> = {}): AdminPropertyDetail {
  return {
    id: 'prop-1',
    owner_id: 'owner-1',
    owner_email: 'owner@dormiostay.test',
    owner_account_status: 'active',
    owner_application_status: 'approved',
    name: 'Emerald Student PG',
    slug: 'emerald-student-pg',
    category_id: 'cat-1',
    description: 'Clean student PG near campus with study rooms.',
    gender_policy: 'coed',
    food_policy: 'included',
    visitor_policy: 'allowed_daytime',
    curfew_time: '22:30',
    smoking_policy: 'not_allowed',
    status: 'pending_review',
    verification_status: 'unverified',
    review_version: 2,
    submitted_at: '2026-12-12T04:00:00Z',
    reviewed_at: null,
    reviewed_by: null,
    review_notes: null,
    rejection_reason: null,
    suspension_reason: null,
    verified_by: null,
    verified_at: null,
    published_at: null,
    last_availability_update_at: null,
    view_count: 0,
    created_at: '2026-12-12T03:00:00Z',
    updated_at: '2026-12-12T04:00:00Z',
    location: {
      id: 'loc-row-1',
      property_id: 'prop-1',
      location_id: 'loc-1',
      private_full_address: 'House 42, Secret Lane, Tadong',
      public_address_text: 'Tadong area, Gangtok',
      latitude: 27.3145,
      longitude: 88.6012,
      public_latitude: 27.31,
      public_longitude: 88.6,
      show_exact_location: false,
      landmark: 'Near Main Gate',
      created_at: '2026-12-12T03:00:00Z',
      updated_at: '2026-12-12T03:00:00Z',
    },
    rooms: [
      {
        id: 'room-1',
        property_id: 'prop-1',
        sharing_type: 'single',
        description: null,
        monthly_rent: 9500,
        security_deposit: 5000,
        additional_charges: null,
        total_beds: 10,
        available_beds: 4,
        is_active: true,
        created_at: '2026-12-12T03:00:00Z',
        updated_at: '2026-12-12T03:00:00Z',
      },
    ],
    images: [],
    amenity_ids: [],
    ...overrides,
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminPropertiesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

describe('AdminPropertiesPage', () => {
  beforeEach(() => {
    mockApiClient.mockReset();
  });

  it('approves a pending listing, awards Verified badge separately, and recovers from 409 conflict', async () => {
    const user = userEvent.setup();
    let currentDetail = makeDetail();

    mockApiClient.mockImplementation(
      async (path: string, init?: { method?: string; body?: unknown }) => {
        if (path.startsWith('/admin/properties?')) {
          const res: AdminPropertyQueueResponse = {
            items: [
              {
                id: currentDetail.id,
                owner_id: currentDetail.owner_id,
                owner_email: currentDetail.owner_email,
                owner_account_status: currentDetail.owner_account_status,
                owner_application_status: currentDetail.owner_application_status,
                name: currentDetail.name,
                slug: currentDetail.slug,
                category_id: currentDetail.category_id,
                status: currentDetail.status,
                verification_status: currentDetail.verification_status,
                review_version: currentDetail.review_version,
                submitted_at: currentDetail.submitted_at,
                reviewed_at: currentDetail.reviewed_at,
                updated_at: currentDetail.updated_at,
                room_count: 1,
                image_count: 1,
              },
            ],
            total: 1,
            page: 1,
            page_size: 20,
          };
          return res;
        }
        if (path === '/admin/properties/prop-1' && !init?.method) {
          return currentDetail;
        }
        if (path === '/admin/properties/prop-1/moderation' && init?.method === 'PATCH') {
          const body = init.body as { action: string; expected_review_version: number };
          if (body.expected_review_version !== currentDetail.review_version) {
            throw new ApiError(409, 'STALE_PROPERTY_STATE', 'Stale review version');
          }
          currentDetail = makeDetail({
            status: 'approved',
            review_version: 3,
            published_at: '2026-12-12T05:00:00Z',
          });
          return currentDetail;
        }
        if (path === '/admin/properties/prop-1/verification' && init?.method === 'PATCH') {
          const body = init.body as { action: string; expected_review_version: number };
          if (body.action === 'award') {
            // Simulate another admin already bumped review_version on first click
            if (body.expected_review_version === 3) {
              currentDetail = makeDetail({
                status: 'approved',
                review_version: 4,
                published_at: '2026-12-12T05:00:00Z',
              });
              throw new ApiError(409, 'STALE_PROPERTY_STATE', 'Stale review version');
            }
            currentDetail = makeDetail({
              status: 'approved',
              verification_status: 'verified',
              review_version: 5,
              published_at: '2026-12-12T05:00:00Z',
            });
            return currentDetail;
          }
        }
        throw new Error(`Unexpected apiClient call: ${path}`);
      },
    );

    const client = renderPage();

    expect(await screen.findByText('Emerald Student PG')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review' }));

    expect(await screen.findByText(/House 42, Secret Lane, Tadong/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Approve listing/i }));
    expect(await screen.findByText(/enter at least 5/i)).toBeVisible();
    await user.type(screen.getByLabelText(/Review notes/i), 'Reviewed listing details');
    // Approve listing
    await user.click(screen.getByRole('button', { name: /Approve listing/i }));
    await user.click(await screen.findByRole('button', { name: /^Confirm$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Listing status updated to "approved"/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('tab', { name: 'Verified badge' }));
    // A background detail update after opening must preserve the reviewed v3.
    await user.click(screen.getByRole('button', { name: /Award Verified badge/i }));
    await act(async () => {
      client.setQueryData(['admin', 'admin-1', 'property-detail', 'prop-1'], {
        ...currentDetail,
        review_version: 4,
      });
    });
    await user.click(await screen.findByRole('button', { name: /^Confirm$/i }));

    expect(
      await screen.findByText(/Another administrator updated this listing first/i),
    ).toBeInTheDocument();

    // Retry Verified badge award with refreshed v4 -> succeeds
    await user.click(screen.getByRole('button', { name: /Award Verified badge/i }));
    await user.click(await screen.findByRole('button', { name: /^Confirm$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Verified badge awarded/i)).toBeInTheDocument();
    });
  });

  it('restores a suspended listing with a separate internal note (T-32)', async () => {
    const user = userEvent.setup();
    const detail = makeDetail({ status: 'suspended', review_version: 5 });
    mockApiClient.mockImplementation(
      async (path: string, init?: { method?: string; body?: unknown }) => {
        if (path.startsWith('/admin/properties?'))
          return {
            items: [{ ...detail, room_count: 1, image_count: 0 }],
            total: 1,
            page: 1,
            page_size: 20,
          };
        return init?.method === 'PATCH'
          ? makeDetail({ status: 'changes_requested', review_version: 6 })
          : detail;
      },
    );
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review' }));
    await user.type(await screen.findByLabelText('Review notes (required)'), 'Replace photos');
    await user.type(screen.getByLabelText('Internal note (optional)'), 'Owner called support');
    expect(screen.queryByRole('button', { name: 'Suspend listing' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Restore to changes requested' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText(/updated to "changes requested"/)).toBeInTheDocument();
    const patch = mockApiClient.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(patch[0]).toBe('/admin/properties/prop-1/moderation');
    expect(patch[1].body).toEqual({
      action: 'restore',
      notes: 'Replace photos',
      internal_note: 'Owner called support',
      expected_review_version: 5,
    });
  });

  it('previews a queued listing on its private route without changing review actions (C5)', async () => {
    const user = userEvent.setup();
    const detail = makeDetail();
    mockApiClient.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (init?.method) throw new Error(`Unexpected write: ${init.method} ${path}`);
      if (path.startsWith('/admin/properties?')) {
        const res: AdminPropertyQueueResponse = {
          items: [
            {
              id: detail.id,
              owner_id: detail.owner_id,
              owner_email: detail.owner_email,
              owner_account_status: detail.owner_account_status,
              owner_application_status: detail.owner_application_status,
              name: detail.name,
              slug: detail.slug,
              category_id: detail.category_id,
              status: detail.status,
              verification_status: detail.verification_status,
              review_version: detail.review_version,
              submitted_at: detail.submitted_at,
              reviewed_at: detail.reviewed_at,
              updated_at: detail.updated_at,
              room_count: 1,
              image_count: 0,
            },
          ],
          total: 1,
          page: 1,
          page_size: 20,
        };
        return res;
      }
      if (path === '/admin/properties/prop-1') return detail;
      throw new Error(`Unexpected apiClient call: ${path}`);
    });

    function LocationProbe() {
      const location = useLocation();
      return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/admin/properties']}>
          <Routes>
            <Route path="/admin/properties" element={<AdminPropertiesPage />} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const preview = await screen.findByRole('link', {
      name: 'Preview Emerald Student PG as students will see it',
    });
    expect(preview).toHaveAttribute('href', '/property/emerald-student-pg?preview=true');
    // The review action is still a button that opens the moderation detail in place.
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByText(/House 42, Secret Lane, Tadong/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve listing/i })).toBeInTheDocument();
    // The detail is modal; closing it returns to the queue, where Preview is available again.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(
      screen.getByRole('link', { name: 'Preview Emerald Student PG as students will see it' }),
    );
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/property/emerald-student-pg?preview=true',
    );
    // Previewing made no moderation or verification write.
    const calls = mockApiClient.mock.calls as [string, { method?: string } | undefined][];
    expect(calls.every(([, init]) => !init?.method)).toBe(true);
  });
});
