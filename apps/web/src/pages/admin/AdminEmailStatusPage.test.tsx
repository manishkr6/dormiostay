import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { AdminEmailStatusPage } from './AdminEmailStatusPage';

const mockApiClient = vi.fn();

vi.mock('../../lib/api-client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));
vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({ user: { id: 'admin-1', role: 'admin' } }),
}));

describe('AdminEmailStatusPage (T-31)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders status, event_category, and created_at without sensitive fields and filters by status', async () => {
    mockApiClient.mockResolvedValue({
      items: [
        {
          id: 'out-1',
          status: 'delivered',
          created_at: '2026-12-22T05:00:00Z',
          event_category: 'visit',
        },
        {
          id: 'out-2',
          status: 'failed',
          created_at: '2026-12-22T04:00:00Z',
          event_category: 'host_application',
        },
      ],
      total: 2,
    });

    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <AdminEmailStatusPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('visit')).toBeInTheDocument();
    });

    expect(screen.getByText('delivered')).toBeInTheDocument();
    expect(screen.getByText('failed')).toBeInTheDocument();
    expect(screen.getByText('host_application')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Recipient/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Subject/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Failed' }));
    await waitFor(() => {
      expect(mockApiClient).toHaveBeenCalledWith(
        '/admin/email-status?status=failed&limit=50&offset=0',
        expect.anything(),
      );
    });
  });
});
