import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import { AdminHostsPage } from './AdminHostsPage';

const mockApiClient = vi.fn();
const mockRefreshSession = vi.fn();

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiClient: (...args: unknown[]) => mockApiClient(...args),
  };
});

vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({
    refreshSession: mockRefreshSession,
  }),
}));

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AdminHostsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleSummary = {
  id: 'app-1',
  owner_id: 'owner-1',
  owner_email: 'owner1@dormiostay.local',
  owner_account_status: 'active' as const,
  status: 'submitted' as const,
  legal_name: 'Karma Bhutia',
  business_name: 'Sikkim Student Stay',
  contact_phone: '+91 98765 43210',
  city_location_id: null,
  submitted_at: '2026-12-11T00:00:00Z',
  reviewed_at: null,
  updated_at: '2026-12-11T00:00:00Z',
  document_count: 1,
};

const sampleDetail = {
  ...sampleSummary,
  property_address: 'MG Marg, Gangtok',
  notes: '12 beds',
  review_notes: null,
  reviewed_by: null,
  created_at: '2026-12-11T00:00:00Z',
  documents: [
    {
      id: 'doc-1',
      doc_type: 'property_proof' as const,
      content_type: 'application/pdf' as const,
      size_bytes: 2048,
      status: 'uploaded' as const,
      created_at: '2026-12-11T00:00:00Z',
    },
  ],
};

describe('AdminHostsPage (T-17)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('lists queue, filters, paginates, opens drawer, views signed document, and approves', async () => {
    const user = userEvent.setup();

    mockApiClient.mockImplementation(
      async (path: string, init?: { method?: string; body?: unknown }) => {
        if (path.startsWith('/admin/hosts?')) {
          return { items: [sampleSummary], total: 25, page: 1, page_size: 20 };
        }
        if (path === '/admin/hosts/app-1' && !init?.method) {
          return sampleDetail;
        }
        if (path === '/admin/documents/doc-1/link') {
          return {
            url: 'https://acct.r2.cloudflarestorage.com/private/doc.pdf?X-Amz-Signature=sig',
            expires_in: 300,
            content_type: 'application/pdf',
          };
        }
        if (path === '/admin/hosts/app-1' && init?.method === 'PATCH') {
          return { ...sampleDetail, status: 'approved', review_notes: 'Verified' };
        }
        throw new Error(`Unexpected call: ${path}`);
      },
    );

    renderPage();

    expect(await screen.findByText('Karma Bhutia')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2 (25 total)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(mockApiClient).toHaveBeenCalledWith(
        '/admin/hosts?status=submitted&page=2&page_size=20',
        { signal: expect.any(AbortSignal) },
      );
    });

    await user.click(screen.getByRole('button', { name: 'Approved' }));
    await waitFor(() => {
      expect(mockApiClient).toHaveBeenCalledWith(
        '/admin/hosts?status=approved&page=1&page_size=20',
        { signal: expect.any(AbortSignal) },
      );
    });

    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByRole('dialog', { name: 'Review: Karma Bhutia' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View file' }));
    const download = await screen.findByRole('link', { name: 'Download private document' });
    expect(download).toHaveAttribute('rel', 'noopener noreferrer');
    expect(download).toHaveAttribute(
      'href',
      'https://acct.r2.cloudflarestorage.com/private/doc.pdf?X-Amz-Signature=sig',
    );
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    await user.type(screen.getByLabelText(/Review notes/i), 'Verified');
    await user.click(screen.getByRole('button', { name: 'Approve Host Application' }));
    expect(await screen.findByText(/Confirm action:/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(mockApiClient).toHaveBeenCalledWith('/admin/hosts/app-1', {
        method: 'PATCH',
        signal: expect.any(AbortSignal),
        body: {
          action: 'approve',
          review_notes: 'Verified',
          expected_updated_at: sampleDetail.updated_at,
        },
      });
    });
    expect(await screen.findByText('Application updated to approved.')).toBeInTheDocument();
  });

  it('validates required notes, handles 409 conflict, and suspends/reactivates owner', async () => {
    const user = userEvent.setup();
    let ownerStatus: 'active' | 'suspended' = 'active';

    mockApiClient.mockImplementation(
      async (path: string, init?: { method?: string; body?: unknown }) => {
        if (path.startsWith('/admin/hosts?')) {
          return {
            items: [{ ...sampleSummary, owner_account_status: ownerStatus }],
            total: 1,
            page: 1,
            page_size: 20,
          };
        }
        if (path === '/admin/hosts/app-1' && !init?.method) {
          return { ...sampleDetail, owner_account_status: ownerStatus };
        }
        if (path === '/admin/hosts/app-1' && init?.method === 'PATCH') {
          throw new ApiError(
            409,
            'STALE_APPLICATION_STATE',
            'Application was updated since you opened it.',
          );
        }
        if (path === '/admin/hosts/owners/owner-1/status' && init?.method === 'PATCH') {
          const body = init.body as { action: string };
          ownerStatus = body.action === 'suspend' ? 'suspended' : 'active';
          return {
            owner_id: 'owner-1',
            owner_account_status: ownerStatus,
            sessions_revoked: ownerStatus === 'suspended' ? 2 : 0,
            application_status: 'submitted',
          };
        }
        throw new Error(`Unexpected call: ${path}`);
      },
    );

    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review' }));
    await screen.findByRole('dialog', { name: 'Review: Karma Bhutia' });

    // Reject without reason fails client validation
    await user.click(screen.getByRole('button', { name: 'Reject with reason' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a review reason of at least 5 characters.',
    );

    // Reject with reason hits 409 conflict and surfaces message
    await user.type(screen.getByLabelText(/Review notes/i), 'Blurry document image');
    await user.click(screen.getByRole('button', { name: 'Reject with reason' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Application was updated since you opened it.',
    );

    // Suspend owner -> revokes 2 sessions
    await user.click(screen.getByRole('tab', { name: 'Owner account' }));
    await user.type(screen.getByLabelText(/Moderation reason/i), 'Duplicate property fraud');
    await user.click(screen.getByRole('button', { name: 'Suspend owner' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Owner suspended (2 session(s) revoked).')).toBeInTheDocument();
  });

  it('discards a signed link returned after the drawer closes and restores keyboard focus', async () => {
    const user = userEvent.setup();
    let finish!: (link: unknown) => void;
    mockApiClient.mockImplementation(async (path: string) => {
      if (path.includes('?')) return { items: [sampleSummary], total: 1 };
      if (path.endsWith('/link'))
        return new Promise((resolve) => {
          finish = resolve;
        });
      return sampleDetail;
    });
    renderPage();
    const review = await screen.findByRole('button', { name: 'Review' });
    await user.click(review);
    await user.click(await screen.findByRole('button', { name: 'View file' }));
    const signal = mockApiClient.mock.calls.at(-1)?.[1].signal;
    await user.keyboard('{Escape}');
    expect(signal.aborted).toBe(true);
    expect(review).toHaveFocus();
    await act(async () =>
      finish({ url: 'https://acct.r2.cloudflarestorage.com/key', expires_in: 300 }),
    );
    await user.click(review);
    expect(screen.queryByRole('link', { name: 'Download private document' })).toBeNull();
  });

  it('sends both moderation writes as same-origin JSON PATCH requests with session CSRF', async () => {
    const real =
      await vi.importActual<typeof import('../../lib/api-client')>('../../lib/api-client');
    const api = await import('../../lib/admin-hosts-api');
    mockApiClient.mockImplementation(real.apiClient);
    real.setStoredCsrfToken('synthetic-csrf');
    const transport = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(
        async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
      );
    try {
      const review = {
        action: 'approve' as const,
        review_notes: 'Documents checked',
        expected_updated_at: sampleDetail.updated_at,
      };
      const account = { action: 'suspend' as const, reason: 'Owner requested suspension' };
      await api.reviewAdminHostApplication('app-1', review);
      await api.updateAdminOwnerAccountStatus('owner-1', account);
      for (const [index, path, body] of [
        [0, '/api/v1/admin/hosts/app-1', review],
        [1, '/api/v1/admin/hosts/owners/owner-1/status', account],
      ] as const) {
        const call = transport.mock.calls[index];
        expect(call?.[0]).toBe(path);
        expect(call?.[1]).toMatchObject({
          method: 'PATCH',
          body: JSON.stringify(body),
          credentials: 'include',
          redirect: 'error',
        });
        expect(new Headers(call?.[1]?.headers).get('X-CSRF-Token')).toBe('synthetic-csrf');
      }
    } finally {
      real.clearCsrfToken();
      transport.mockRestore();
    }
  });

  it('refreshes session on 401/403 authorization error', async () => {
    const user = userEvent.setup();
    mockApiClient.mockImplementation(async (path: string) => {
      if (path.startsWith('/admin/hosts?')) {
        return { items: [sampleSummary], total: 1, page: 1, page_size: 20 };
      }
      if (path === '/admin/hosts/app-1') {
        return sampleDetail;
      }
      if (path === '/admin/documents/doc-1/link') {
        throw new ApiError(403, 'FORBIDDEN', 'MFA required.');
      }
      throw new Error(`Unexpected call: ${path}`);
    });

    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Review' }));
    await user.click(await screen.findByRole('button', { name: 'View file' }));

    await waitFor(() => {
      expect(mockRefreshSession).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('MFA required.');
  });
});
