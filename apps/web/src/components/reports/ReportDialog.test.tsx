import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/api-client';
import type { UserResponse } from '../../lib/auth-api';
import { AuthContext, type AuthContextValue } from '../../lib/auth-store';
import { ReportDialog, type ReportTarget } from './ReportDialog';

const api = vi.fn();
vi.mock('../../lib/api-client', async () => ({
  ...(await vi.importActual<typeof import('../../lib/api-client')>('../../lib/api-client')),
  apiClient: (...args: unknown[]) => api(...args),
}));

const LISTING: ReportTarget = {
  kind: 'listing',
  propertyId: 'prop-1',
  label: 'Hill View PG',
  returnTo: '/property/hill-view',
  openedBy: null,
};
const PERSON: ReportTarget = {
  kind: 'user',
  visitId: 'visit-1',
  label: 'The owner of: Hill View PG',
  returnTo: '/tenant/visits',
  openedBy: null,
};
const DETAILS = 'The photos do not match the rooms.';

function account(role: UserResponse['role'], id: string = role): UserResponse {
  return {
    id,
    email: `${id}@example.test`,
    role,
    status: 'active',
    email_verified: false,
    created_at: '2026-12-01T00:00:00Z',
  };
}
function auth(
  status: AuthContextValue['status'],
  user: UserResponse | null,
  extra: Partial<AuthContextValue> = {},
): AuthContextValue {
  return {
    status,
    user,
    profile: null,
    adminMfaVerified: false,
    sessionExpired: false,
    authDisabled: false,
    errorMessage: null,
    refreshSession: async () => {},
    logout: async () => {},
    clearExpiredNotice: () => {},
    ...extra,
  };
}
const TENANT = auth('authenticated', account('tenant'));

function open(target: ReportTarget, value: AuthContextValue | null = TENANT) {
  const onClose = vi.fn();
  const client = new QueryClient();
  const ui = (current: AuthContextValue | null) => (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={current}>
        <MemoryRouter>
          <ReportDialog target={target} onClose={onClose} />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
  const view = render(ui(value));
  return { onClose, setAuth: (next: AuthContextValue) => view.rerender(ui(next)) };
}

async function fill(reason: string, details = DETAILS) {
  await userEvent.selectOptions(screen.getByLabelText('What’s wrong?'), reason);
  fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: details } });
}
const send = () => userEvent.click(screen.getByRole('button', { name: 'Send report' }));

describe('ReportDialog', () => {
  beforeEach(() => {
    api.mockReset();
  });

  it('asks a guest to sign in and sends nothing', () => {
    open(LISTING, auth('guest', null));
    const dialog = screen.getByRole('dialog', { name: 'Sign in to continue' });
    expect(within(dialog).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(api).not.toHaveBeenCalled();
  });

  it.each([
    ['an Admin', auth('authenticated', account('admin')), /Admins don’t send reports/],
    ['disabled accounts', auth('guest', null, { authDisabled: true }), /isn’t available right now/],
    ['a failed session check', auth('error', null), /couldn’t check your session/],
  ])('shows no form for %s', (_name, value, copy) => {
    open(LISTING, value);
    expect(screen.getByRole('dialog')).toHaveTextContent(copy);
    expect(screen.queryByLabelText('What happened?')).toBeNull();
  });

  it('sends a listing report from an unverified account with trimmed details', async () => {
    api.mockResolvedValue({ id: 'r1' });
    open(LISTING);
    await fill('unsafe', `  ${DETAILS}\n `);
    await send();
    expect(await screen.findByText('Your report was sent')).toBeVisible();
    expect(api).toHaveBeenCalledExactlyOnceWith('/reports', {
      method: 'POST',
      body: { target_type: 'listing', property_id: 'prop-1', reason: 'unsafe', details: DETAILS },
    });
    expect(screen.getByRole('link', { name: 'View my reports' })).toHaveAttribute(
      'href',
      '/tenant/reports',
    );
  });

  it('names a user only by visit, with the reasons for users', async () => {
    api.mockResolvedValue({ id: 'r1' });
    open(PERSON, auth('authenticated', account('owner')));
    const options = within(screen.getByLabelText('What’s wrong?')).getAllByRole('option');
    expect(options.map((option) => option.getAttribute('value'))).toEqual([
      '',
      'harassment',
      'fraud',
      'no_show_or_misconduct',
      'other',
    ]);
    await fill('harassment');
    await send();
    await screen.findByText('Your report was sent');
    expect(api.mock.calls[0]![1].body).toEqual({
      target_type: 'user',
      visit_id: 'visit-1',
      reason: 'harassment',
      details: DETAILS,
    });
    expect(screen.getByRole('link', { name: 'View my reports' })).toHaveAttribute(
      'href',
      '/owner/reports',
    );
  });

  it('checks the reason and details before sending', async () => {
    open(LISTING);
    await send();
    expect(screen.getByText('Choose a reason.')).toBeVisible();
    await fill('unsafe', '   short   ');
    await send();
    expect(screen.getByText(/in 10–1,000 characters/)).toBeVisible();
    expect(api).not.toHaveBeenCalled();
  });

  it('explains an open duplicate (409)', async () => {
    api.mockRejectedValue(new ApiError(409, 'REPORT_ALREADY_OPEN', 'Already open.'));
    open(LISTING);
    await fill('unsafe');
    await send();
    expect(await screen.findByText('You already have an open report about this')).toBeVisible();
    expect(screen.getByRole('link', { name: 'View my reports' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Send report' })).toBeNull();
  });

  it('keeps the text and says when to retry after the daily limit (429)', async () => {
    api.mockRejectedValue(new ApiError(429, 'RATE_LIMITED', 'Slow down.', {}, 'req', '7100'));
    open(LISTING);
    await fill('unsafe');
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent(/limit.*about 2 hours/);
    expect(screen.getByLabelText('What happened?')).toHaveValue(DETAILS);
  });

  it('shows server field errors, and lets a lost connection be retried', async () => {
    api.mockRejectedValueOnce(
      new ApiError(422, 'VALIDATION_ERROR', 'Please check the highlighted fields.', {
        details: 'Details contain an unsupported character.',
      }),
    );
    open(LISTING);
    await fill('unsafe');
    await send();
    expect(await screen.findByText('Details contain an unsupported character.')).toBeVisible();
    api.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await send();
    expect(await screen.findByText(/couldn’t confirm that your report was sent/)).toBeVisible();
    api.mockResolvedValueOnce({ id: 'r1' });
    await send();
    expect(await screen.findByText('Your report was sent')).toBeVisible();
  });

  it('keeps input through a session re-check but never hands it to another account', async () => {
    const { onClose, setAuth } = open({ ...LISTING, openedBy: 'tenant' });
    await fill('unsafe');
    setAuth(auth('loading', null));
    expect(screen.getByLabelText('What happened?')).toHaveValue(DETAILS);
    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
    setAuth(auth('authenticated', account('tenant', 'someone-else')));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.queryByLabelText('What happened?')).toBeNull();
  });
});
