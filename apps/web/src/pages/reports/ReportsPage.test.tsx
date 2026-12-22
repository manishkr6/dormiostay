import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnReport } from '../../lib/reports-api';
import { ReportsPage } from './ReportsPage';

const api = vi.fn();
vi.mock('../../lib/api-client', async () => ({
  ...(await vi.importActual<typeof import('../../lib/api-client')>('../../lib/api-client')),
  apiClient: (...args: unknown[]) => api(...args),
}));
vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({ user: { id: 'tenant-1', role: 'tenant' }, status: 'authenticated' }),
}));

function report(changes: Partial<OwnReport> = {}): OwnReport {
  return {
    id: 'r1',
    target_type: 'listing',
    target_label: 'Hill View PG',
    property_name: 'Hill View PG',
    reason: 'unsafe',
    status: 'pending',
    created_at: '2026-12-20T06:30:00Z',
    updated_at: '2026-12-21T06:30:00Z',
    ...changes,
  };
}
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ReportsPage', () => {
  beforeEach(() => {
    api.mockReset();
  });

  it('lists own reports with status, and generic copy for a hidden listing', async () => {
    api.mockResolvedValue({
      items: [
        report(),
        report({
          id: 'r2',
          status: 'dismissed',
          target_label: 'A listing that isn’t available right now',
          property_name: null,
        }),
      ],
      total: 2,
    });
    open();
    expect(await screen.findByRole('heading', { name: 'Hill View PG' })).toBeVisible();
    expect(screen.getByText('Received')).toBeVisible();
    expect(screen.getByText('Closed')).toBeVisible();
    expect(screen.getByRole('heading', { name: /isn’t available right now/ })).toBeVisible();
    expect(screen.getByText(/we don’t share what action was taken/)).toBeVisible();
    expect(screen.getAllByText(/Sent 20 Dec 2026, 12:00/)).toHaveLength(2);
  });

  it('renders server text as plain text', async () => {
    api.mockResolvedValue({
      items: [report({ target_label: '<img src=x onerror=alert(1)>' })],
      total: 1,
    });
    const { container } = open();
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeVisible();
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows loading, an error with retry, and the empty state', async () => {
    api.mockRejectedValueOnce(new Error('offline'));
    open();
    expect(screen.getByLabelText('Loading your reports')).toBeInTheDocument();
    expect(await screen.findByText('Couldn’t load your reports')).toBeVisible();
    api.mockResolvedValueOnce({ items: [], total: 0 });
    await userEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findByText('No reports yet')).toBeVisible();
  });

  it('pages through a long list', async () => {
    api.mockResolvedValue({ items: [report()], total: 25 });
    open();
    await screen.findByText('Page 1 of 2');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() =>
      expect(api).toHaveBeenLastCalledWith('/reports?limit=20&offset=20', expect.anything()),
    );
  });
});
