import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import type { AdminReportDetail } from '../../lib/reports-api';
import { AdminReportsPage } from './AdminReportsPage';

type Options = { method?: string; body?: Record<string, unknown> };
const api = vi.fn<(path: string, options?: Options) => Promise<unknown>>();
vi.mock('../../lib/api-client', async () => ({
  ...(await vi.importActual<typeof import('../../lib/api-client')>('../../lib/api-client')),
  apiClient: (path: string, options?: Options) => api(path, options),
}));
vi.mock('../../lib/auth-store', () => ({
  useOptionalAuth: () => ({ user: { id: 'admin-1', role: 'admin' }, status: 'authenticated' }),
}));

const NOTE = 'Checked the photos with the owner';
const REASON = 'Your photos are misleading';

function makeReport(changes: Partial<AdminReportDetail> = {}): AdminReportDetail {
  return {
    id: 'r1',
    target_type: 'listing',
    target_id: 'prop-1',
    target_label: 'Hill View PG',
    reason: 'inaccurate_details',
    status: 'pending',
    review_version: 3,
    reporter_email: 'asha@example.test',
    reporter_role: 'tenant',
    created_at: '2026-12-20T06:30:00Z',
    updated_at: '2026-12-20T06:30:00Z',
    details: '<b>Rooms</b> are not as shown',
    visit_id: null,
    reporter_id: 'tenant-1',
    listing: {
      property_id: 'prop-1',
      name: 'Hill View PG',
      slug: 'hill-view',
      status: 'approved',
      review_version: 7,
      owner_id: 'owner-1',
      owner_email: 'owner@example.test',
      owner_account_status: 'active',
    },
    user: null,
    other_open_reports: 2,
    history: [],
    ...changes,
  };
}
const aboutUser = (role: string, account_status: string, changes = {}) =>
  makeReport({
    target_type: 'user',
    reason: 'harassment',
    listing: null,
    user: { user_id: 'user-9', email: 'x@example.test', full_name: 'Rohan', role, account_status },
    ...changes,
  });

let current: AdminReportDetail;
let onWrite: (path: string, body: Record<string, unknown>) => Promise<unknown>;
const writes = () => api.mock.calls.filter(([, options]) => options?.method === 'PATCH');

async function openReport(report: AdminReportDetail) {
  current = report;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AdminReportsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: /Review report about/ }));
  await screen.findByRole('region', { name: 'Report details' });
}
function write(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
const choose = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const tab = (name: string) => userEvent.click(screen.getByRole('tab', { name }));
const status = (name: string) =>
  within(screen.getByRole('dialog')).findByText(name, { selector: 'span' });
const confirm = () => userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

describe('AdminReportsPage', () => {
  beforeEach(() => {
    api.mockReset();
    onWrite = async () => ({});
    api.mockImplementation(async (path, options) => {
      if (options?.method === 'PATCH') return onWrite(path, options.body!);
      if (path.startsWith('/admin/reports?')) return { items: [current], total: 1 };
      return current;
    });
  });

  it('filters by status and target', async () => {
    await openReport(makeReport());
    await userEvent.keyboard('{Escape}');
    const last = () => api.mock.calls.at(-1)![0];
    const lists = api.mock.calls.map(([path]) => path).filter((path) => /page_size=20/.test(path));
    expect(lists).toEqual(['/admin/reports?page=1&page_size=20&status=pending']);
    await userEvent.selectOptions(screen.getByLabelText('Target'), 'user');
    await waitFor(() => expect(last()).toContain('status=pending&target_type=user'));
    await choose('All');
    await waitFor(() => expect(last()).toBe('/admin/reports?page=1&page_size=20&target_type=user'));
    await choose('All open');
    await waitFor(() => expect(last()).toContain('status=open&target_type=user'));
  });

  it('shows plain text and the separate notes in the history', async () => {
    await openReport(
      makeReport({
        history: [
          {
            id: 'a1',
            report_id: null,
            admin_id: 'admin-1',
            admin_email: 'admin@example.test',
            action: 'restore_listing',
            internal_note: NOTE,
            user_facing_reason: REASON,
            created_at: '2026-12-19T06:30:00Z',
          },
        ],
      }),
    );
    expect(screen.getByText('<b>Rooms</b> are not as shown')).toBeVisible();
    const history = screen.getByRole('list', { name: 'Moderation history' });
    expect(history).toHaveTextContent(`Internal: ${NOTE}`);
    expect(history).toHaveTextContent(`For the user: ${REASON}`);
    expect(history).toHaveTextContent('outside this report');
    expect(screen.getByText(/2 other open reports/)).toBeVisible();
  });

  it.each(['234567890123', '2345 6789 0123', '2345-6789-0123'])(
    'refuses a full Aadhaar number (%s) in both texts before sending',
    async (number) => {
      const warned = () => {
        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent(
          'Remove the 12-digit number. Full Aadhaar numbers must not be stored.',
        );
        expect(alert).not.toHaveTextContent(/2345|6789|0123/);
        expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
      };
      await openReport(makeReport());
      write('Internal note (required)', `They sent ${number}`);
      await choose('Dismiss');
      warned();
      write('Internal note (required)', NOTE);
      await tab('Listing action');
      write('Reason for the affected user (required)', `ID ${number}`);
      await choose('Hide listing and resolve');
      warned();
      // A plain decision does not send the reason, so the text there does not stop it.
      await tab('Decision');
      await choose('Dismiss');
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeVisible();
      expect(writes()).toHaveLength(0);
    },
  );

  it('needs an internal note, and sends no user-facing reason for a plain decision', async () => {
    await openReport(makeReport());
    await choose('Dismiss');
    expect(screen.getByRole('alert')).toHaveTextContent(/internal note of at least 5/);
    write('Internal note (required)', NOTE);
    await tab('Listing action');
    write('Reason for the affected user (required)', REASON);
    await tab('Decision');
    await choose('Dismiss');
    await confirm();
    expect(await screen.findByText(/^Report dismissed/)).toBeVisible();
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toEqual([
      '/admin/reports/r1',
      {
        method: 'PATCH',
        body: { action: 'dismiss', expected_version: 3, internal_note: NOTE },
      },
    ]);
  });

  it.each([
    [
      'published',
      'Hide review and resolve',
      /reporter receives the outcome in the app.*author sees the reason privately/i,
    ],
    ['hidden', 'Restore review', /clears the reason shown to the author/i],
  ] as const)('explains delivery for a %s review', async (status, label, outcome) => {
    await openReport(
      makeReport({
        target_type: 'review',
        target_id: 'review-1',
        reason: 'harassment',
        listing: null,
        review: {
          review_id: 'review-1',
          property_id: 'prop-1',
          property_name: 'Hill View PG',
          property_slug: 'hill-view',
          rating: 3,
          comment: 'Example review',
          status,
          author_email: 'author@example.test',
        },
      }),
    );
    await tab('Review action');
    write('Internal note (required)', NOTE);
    write('Reason for the affected user (required)', REASON);
    await choose(label);
    const dialog = screen.getByRole('dialog', { name: label + '?' });
    expect(dialog).toHaveTextContent(outcome);
    expect(dialog).toHaveTextContent('No email is sent to the author');
    expect(dialog).not.toHaveTextContent(/email .*attempted/i);
    if (status === 'hidden') expect(dialog).not.toHaveTextContent('affected user can see');
  });

  it('hides a listing with both versions after warning about the reporter’s identity', async () => {
    await openReport(makeReport());
    await tab('Listing action');
    expect(screen.getByText(/Don’t identify the reporter/)).toBeVisible();
    write('Internal note (required)', NOTE);
    await choose('Hide listing and resolve');
    expect(screen.getByRole('alert')).toHaveTextContent(/reason for the user/);
    write('Reason for the affected user (required)', REASON);
    await choose('Hide listing and resolve');
    const dialog = screen.getByRole('dialog', { name: 'Hide listing and resolve?' });
    expect(dialog).toHaveTextContent(/doesn’t reveal who reported them/);
    expect(within(dialog).getByText(REASON)).toBeVisible();
    // The listing notice has no reason in it, and the email may not arrive.
    expect(dialog).toHaveTextContent(/general in-app notice and sees the reason on their listing/);
    expect(dialog).toHaveTextContent(/email .* may not be delivered/);
    expect(document.body).not.toHaveTextContent(/by email and in-app/);
    expect(dialog).not.toHaveTextContent(NOTE);
    await confirm();
    await waitFor(() =>
      expect(writes()[0]![1]!.body).toEqual({
        action: 'hide_listing',
        expected_version: 3,
        expected_listing_version: 7,
        internal_note: NOTE,
        user_facing_reason: REASON,
      }),
    );
  });

  it('asks for a refresh after a stale 409 and keeps the notes', async () => {
    onWrite = async () => {
      throw new ApiError(409, 'STALE_REPORT_STATE', 'This report was updated.');
    };
    await openReport(makeReport());
    write('Internal note (required)', NOTE);
    await choose('Resolve');
    await confirm();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/nothing was applied/);
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeDisabled();
    current = makeReport({ status: 'under_investigation', review_version: 4 });
    await userEvent.click(within(alert).getByRole('button', { name: 'Refresh report' }));
    expect(await status('Investigating')).toBeVisible();
    expect(screen.getByLabelText('Internal note (required)')).toHaveValue(NOTE);
    expect(screen.queryByRole('button', { name: 'Start investigation' })).toBeNull();
    onWrite = async () => ({});
    await choose('Resolve');
    await confirm();
    await waitFor(() => expect(writes()[1]![1]!.body!.expected_version).toBe(4));
  });

  it('keeps the stale warning and blocks actions until a refresh succeeds', async () => {
    onWrite = async () => {
      throw new ApiError(409, 'STALE_REPORT_STATE', 'This report was updated.');
    };
    await openReport(makeReport());
    write('Internal note (required)', NOTE);
    await choose('Resolve');
    await confirm();
    await screen.findByText(/nothing was applied/);

    const answer = api.getMockImplementation()!;
    api.mockImplementation(async (path, options) => {
      if (path === '/admin/reports/r1' && !options?.method) throw new Error('offline');
      return answer(path, options);
    });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh report' }));
    expect(await screen.findByText(/latest state could not be loaded/)).toBeVisible();
    expect(screen.getByText(/nothing was applied/)).toBeVisible();
    for (const name of ['Start investigation', 'Resolve', 'Dismiss'])
      expect(screen.getByRole('button', { name })).toBeDisabled();
    await tab('Listing action');
    expect(screen.getByRole('button', { name: 'Hide listing and resolve' })).toBeDisabled();
    await tab('Decision');
    await choose('Resolve');
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
    expect(writes()).toHaveLength(1);

    api.mockImplementation(answer);
    current = makeReport({ status: 'under_investigation', review_version: 4 });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh report' }));
    expect(await status('Investigating')).toBeVisible();
    await waitFor(() => expect(screen.queryByText(/nothing was applied/)).toBeNull());
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeEnabled();
    expect(screen.getByLabelText('Internal note (required)')).toHaveValue(NOTE);
  });

  it('blocks actions on old details when the refresh after a decision fails', async () => {
    await openReport(makeReport());
    write('Internal note (required)', NOTE);
    const answer = api.getMockImplementation()!;
    api.mockImplementation(async (path, options) => {
      if (path === '/admin/reports/r1' && !options?.method) throw new Error('offline');
      return answer(path, options);
    });
    await choose('Resolve');
    await confirm();
    expect(await screen.findByText(/^Report resolved/)).toBeVisible();
    expect(await screen.findByText(/latest state could not be loaded/)).toBeVisible();
    expect(screen.queryByText(/nothing was applied/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeDisabled();
  });

  it.each(['tenant', 'owner'])('suspends and reactivates a %s account', async (role) => {
    await openReport(aboutUser(role, 'active'));
    await tab('Account action');
    write('Internal note (required)', NOTE);
    write('Reason for the affected user (required)', REASON);
    current = aboutUser(role, 'suspended', { status: 'resolved', review_version: 4 });
    await choose('Suspend account and resolve');
    await confirm();
    await screen.findByRole('button', { name: 'Reactivate account' });
    expect(writes()[0]![1]!.body).toMatchObject({ action: 'suspend_user', expected_version: 3 });
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
    write('Internal note (required)', NOTE);
    write('Reason for the affected user (required)', 'Appeal accepted');
    await choose('Reactivate account');
    await confirm();
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]).toEqual([
      '/admin/users/user-9/status',
      {
        method: 'PATCH',
        body: {
          action: 'reactivate',
          internal_note: NOTE,
          user_facing_reason: 'Appeal accepted',
        },
      },
    ]);
  });

  it('restores a hidden listing to changes requested', async () => {
    const report = makeReport({ status: 'resolved' });
    report.listing!.status = 'suspended';
    await openReport(report); // nothing left to decide, so it starts at the listing
    write('Internal note (required)', NOTE);
    write('Reason for the affected user (required)', REASON);
    await choose('Restore to changes requested');
    await confirm();
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      '/admin/properties/prop-1/moderation',
      {
        method: 'PATCH',
        body: {
          action: 'restore',
          notes: REASON,
          internal_note: NOTE,
          expected_review_version: 7,
        },
      },
    ]);
  });

  it('shows a failed queue with retry, then the empty state', async () => {
    api.mockReset();
    api.mockImplementation(async (path) => {
      if (path.includes('page_size=20')) throw new Error('offline');
      return { items: [], total: 0 };
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <AdminReportsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Could not load the reports/)).toBeVisible();
    api.mockResolvedValue({ items: [], total: 0 });
    await userEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findByText('No reports here')).toBeVisible();
  });
});
