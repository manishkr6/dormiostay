// T-32M native reporting: API client, report sheet, own reports, links and route access.
import React from 'react';
import { Dimensions, KeyboardAvoidingView, Platform, ScrollView, TextInput } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, createApiClient } from '../lib/api-client';
import { safeIncomingPath } from '../lib/linking';
import { mapNotificationLinkForRole } from '../lib/notifications-api';
import {
  createReportApi,
  describeSubmitFailure,
  listOwnReportsApi,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  reportDetailsLength,
  retryAfterSeconds,
  type OwnReport,
} from '../lib/reports-api';

const mockPush = jest.fn();
const mockRedirect = jest.fn();
let mockPathname = '/tenant/reports';
const mockFocusListeners = new Set<() => void>();
const mockTabScreens: Record<string, { href?: unknown }> = {};
const mockNavigation = {
  addListener: (_event: string, listener: () => void) => {
    mockFocusListeners.add(listener);
    return () => mockFocusListeners.delete(listener);
  },
};
jest.mock('expo-router', () => {
  const Tabs = ({ children }: { children: React.ReactNode }) => children;
  Tabs.Screen = ({ name, options }: { name: string; options?: { href?: unknown } }) => {
    mockTabScreens[name] = options ?? {};
    return null;
  };
  return {
    useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
    useFocusEffect: jest.fn(),
    usePathname: () => mockPathname,
    useNavigation: () => mockNavigation,
    Redirect: ({ href }: { href: unknown }) => {
      mockRedirect(href);
      return null;
    },
    Tabs,
  };
});

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

interface MockAuth {
  status: 'loading' | 'authenticated' | 'guest';
  sessionGeneration: number;
  user: { id: string; role: string; status: string; email_verified: boolean } | null;
  credentialForUser: (id: string) => string;
}
let mockAuth: MockAuth;
jest.mock('../providers/auth-context', () => ({
  useAuth: () => mockAuth,
  useOptionalAuth: () => mockAuth,
}));
jest.mock('../components/own-profile-section', () => ({ OwnProfileSection: () => null }));
jest.mock('../components/bottom-tab-bar', () => ({ BottomTabBar: () => null }));
let mockIsGuest = false;
jest.mock('../providers/session-context', () => ({
  useSession: () => ({ isGuest: mockIsGuest, setIntendedDestination: jest.fn() }),
}));

import OwnerAccountScreen from '../../app/owner/account';
import OwnerLayout from '../../app/owner/_layout';
import OwnerReportsScreen from '../../app/owner/reports';
import TenantLayout from '../../app/tenant/_layout';
import TenantProfileScreen from '../../app/tenant/profile';
import TenantReportsScreen from '../../app/tenant/reports';
import { ReportSheet, type ReportTarget } from '../components/reports/ReportSheet';
import { tokens as t } from '../theme';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LISTING: ReportTarget = {
  kind: 'listing',
  propertyId: uuid(900),
  label: 'Hilltop Residency',
};
const VISIT: ReportTarget = { kind: 'user', visitId: uuid(901), label: 'Aarav Sharma' };
const TEXT = 'The rent shown here is wrong.';
const UNCONFIRMED = /couldn’t confirm that your report was sent.*safely send it again/;

function report(n: number, extra: Partial<Record<keyof OwnReport, unknown>> = {}) {
  return {
    id: uuid(n),
    target_type: 'listing',
    target_label: `Stay ${n}`,
    property_name: `Stay ${n}`,
    reason: 'unsafe',
    status: 'pending',
    created_at: '2026-12-22T06:00:00Z',
    updated_at: '2026-12-22T06:00:00Z',
    ...extra,
  };
}
const page = (items: unknown[], total = items.length) => ({ items, total });
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => report(from + i));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function signIn(role: string, id = `${role}-a`, extra: object = {}, generation = 1) {
  mockAuth = {
    status: 'authenticated',
    sessionGeneration: generation,
    user: { id, role, status: 'active', email_verified: true, ...extra },
    credentialForUser: mockAuth.credentialForUser,
  };
}
const signOut = () => {
  mockAuth = { ...mockAuth, status: 'guest', user: null };
};

const clients: QueryClient[] = [];
function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </SafeAreaProvider>
    );
  };
}
const show = (ui: React.ReactElement) => render(ui, { wrapper: wrapper() });
const focusScreen = () => act(async () => mockFocusListeners.forEach((listener) => listener()));
const button = (name: string | RegExp) => screen.getByRole('button', { name });

let onlineSpy: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  mockApiClient.mockReset();
  mockIsGuest = false;
  mockPathname = '/tenant/reports';
  mockAuth = {
    status: 'guest',
    sessionGeneration: 1,
    user: null,
    credentialForUser: (id) => `bearer-${id}`,
  };
  onlineSpy = jest.spyOn(onlineManager, 'isOnline').mockReturnValue(true);
});
afterEach(() => {
  onlineSpy.mockRestore();
  mockFocusListeners.clear();
  clients.splice(0).forEach((client) => client.clear());
});

describe('reports API', () => {
  it('sends the native and Bearer headers through the real client', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 201, json: async () => report(1) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => page([report(1)]) });
    mockApiClient.mockImplementation(
      createApiClient('https://example.test/api/v1', { fetch: fetchMock }),
    );
    await createReportApi('token-a', {
      target_type: 'listing',
      property_id: uuid(900),
      reason: 'unsafe',
      details: TEXT,
    });
    await listOwnReportsApi('token-a', { limit: 20, offset: 40 });

    const headers = { 'X-Client-Type': 'native', Authorization: 'Bearer token-a' };
    const [[postUrl, post], [getUrl, get]] = fetchMock.mock.calls;
    expect(postUrl).toBe('https://example.test/api/v1/reports');
    expect(post).toMatchObject({ method: 'POST', credentials: 'omit', headers });
    expect(JSON.parse(post.body)).toEqual({
      target_type: 'listing',
      property_id: uuid(900),
      reason: 'unsafe',
      details: TEXT,
    });
    expect(getUrl).toBe('https://example.test/api/v1/reports?limit=20&offset=40');
    expect(get).toMatchObject({ method: 'GET', headers });
  });

  const read = (body: unknown, offset = 0) => {
    mockApiClient.mockResolvedValueOnce(body);
    return listOwnReportsApi('token', { limit: 2, offset });
  };

  it.each([
    ['a leap day', { created_at: '2024-02-29T12:00:00Z' }],
    ['an offset', { created_at: '2026-12-22T12:00:00+05:30' }],
    ['a hidden listing', { property_name: null, target_label: 'A listing that isn’t available' }],
    [
      'a review report',
      {
        target_type: 'review',
        target_label: 'A review on a stay',
        reason: 'harassment',
        property_name: null,
      },
    ],
    ['a user report', { target_type: 'user', reason: 'fraud', property_name: null }],
  ])('accepts %s', async (_name, extra) => {
    await expect(read(page([report(1, extra)]))).resolves.toEqual(page([report(1, extra)]));
  });

  it.each([
    ['a malformed id', { id: 'not-a-uuid' }],
    ['30 February', { created_at: '2026-02-30T12:00:00Z' }],
    ['a non-leap 29 February', { created_at: '2026-02-29T12:00:00Z' }],
    ['month 13', { updated_at: '2026-13-01T12:00:00Z' }],
    ['day 0', { updated_at: '2026-12-00T12:00:00Z' }],
    ['hour 24', { created_at: '2026-12-22T24:00:00Z' }],
    ['minute 60', { created_at: '2026-12-22T12:60:00Z' }],
    ['an offset of 24 hours', { created_at: '2026-12-22T12:00:00+24:00' }],
    ['a time without a zone', { created_at: '2026-12-22T12:00:00' }],
    ['an unknown target', { target_type: 'message' }],
    ['an unknown reason', { reason: 'spam' }],
    ['a reason of the other target', { reason: 'harassment' }],
    ['an unknown status', { status: 'banned' }],
    ['no label', { target_label: null }],
    ['a missing property name', { property_name: undefined }],
  ])('rejects %s', async (_name, extra) => {
    await expect(read(page([report(1, extra)]))).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it.each([
    ['repeated ids', page([report(1), report(1)])],
    ['a negative total', page([report(1)], -1)],
    ['a fractional total', page([report(1)], 1.5)],
    ['a text total', { items: [], total: '0' }],
    ['more rows than asked for', page(range(1, 3))],
    ['an empty page that hides reports', page([], 4)],
    ['no items', { total: 0 }],
    ['nothing', null],
  ])('rejects a page with %s', async (_name, body) => {
    await expect(read(body)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('drops any field that is not the reporter’s own view', async () => {
    const leaked = { ...report(1), internal_note: 'secret', admin_id: uuid(5), details: 'x' };
    await expect(read(page([leaked]))).resolves.toEqual(page([report(1)]));
  });

  it('reads Retry-After only as whole seconds', () => {
    expect(retryAfterSeconds('7201')).toBe(7201);
    for (const value of [undefined, '', '0', '-5', '1.5', 'soon', 'Tue, 22 Dec 2026 07:28:00 GMT'])
      expect(retryAfterSeconds(value)).toBeNull();
    const limited = (retryAfter?: string) =>
      describeSubmitFailure(new ApiError('RATE_LIMITED', 'x', 429, {}, undefined, retryAfter));
    expect(limited('7201')).toContain('Try again in about 3 hours.');
    expect(limited('60')).toContain('Try again in about 1 hour.');
    expect(limited('Tue, 22 Dec 2026 07:28:00 GMT')).toContain('Try again later.');
    expect(limited()).not.toMatch(/NaN|undefined/);
  });

  it('counts trimmed characters, and labels every reason of each target once', () => {
    expect(reportDetailsLength('  a b  \n')).toBe(3);
    expect(reportDetailsLength('😀'.repeat(4))).toBe(4);
    for (const reasons of Object.values(REPORT_REASONS)) {
      expect(new Set(reasons.map((reason) => REPORT_REASON_LABELS[reason])).size).toBe(
        reasons.length,
      );
    }
  });
});

describe('ReportSheet', () => {
  const onClose = jest.fn();
  const sheet = (target: ReportTarget | null = LISTING) => (
    <ReportSheet target={target} onClose={onClose} />
  );
  const details = () => screen.getByLabelText('What happened?');
  async function fill(reason = 'Unsafe stay', text = TEXT) {
    await fireEvent.press(screen.getByRole('radio', { name: reason }));
    await fireEvent.changeText(details(), text);
  }
  const send = () => fireEvent.press(button('Send report'));
  beforeEach(() => signIn('tenant'));

  it('sends a listing report with trimmed details and links to the reports', async () => {
    mockApiClient.mockResolvedValueOnce(report(1));
    await show(sheet());
    expect(screen.getByText('Report this listing')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Harassment or abuse' })).toBeNull();
    await fill('Unsafe stay', `   ${TEXT}  `);
    expect(screen.getByText(new RegExp(`^${TEXT.length} / 1000 characters`))).toBeTruthy();
    await send();
    expect(await screen.findByText('Your report was sent')).toBeTruthy();
    expect(mockApiClient).toHaveBeenCalledWith('/reports', {
      method: 'POST',
      bearer: 'bearer-tenant-a',
      headers: { 'X-Client-Type': 'native' },
      body: {
        target_type: 'listing',
        property_id: uuid(900),
        reason: 'unsafe',
        details: TEXT,
      },
    });
    await fireEvent.press(button('View my reports'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/tenant/reports');
  });

  it('names a user only by the visit, with the reasons for users', async () => {
    signIn('owner');
    mockApiClient.mockResolvedValueOnce(
      report(1, { target_type: 'user', reason: 'fraud', property_name: null }),
    );
    await show(sheet(VISIT));
    expect(screen.queryByRole('radio', { name: 'Unsafe stay' })).toBeNull();
    await fill('Fraud or a payment problem');
    await send();
    expect(await screen.findByText('Your report was sent')).toBeTruthy();
    expect(mockApiClient.mock.calls[0][1].body).toEqual({
      target_type: 'user',
      visit_id: uuid(901),
      reason: 'fraud',
      details: TEXT,
    });
    await fireEvent.press(button('View my reports'));
    expect(mockPush).toHaveBeenCalledWith('/owner/reports');
  });

  it('requires a reason and 10–1,000 trimmed characters', async () => {
    mockApiClient.mockResolvedValue(report(1));
    await show(sheet());
    await send();
    expect(screen.getByText('Choose a reason.')).toBeTruthy();
    expect(screen.getByText('Describe what happened in 10–1,000 characters.')).toBeTruthy();
    for (const text of [`  ${'a'.repeat(9)}  `, 'a'.repeat(1001)]) {
      await fill('Unsafe stay', text);
      await send();
      expect(screen.getByText('Describe what happened in 10–1,000 characters.')).toBeTruthy();
    }
    expect(mockApiClient).not.toHaveBeenCalled();
    await fill('Unsafe stay', `  ${'a'.repeat(1000)}  `);
    await send();
    expect(mockApiClient).toHaveBeenCalledTimes(1);
  });

  it('sends once when the button is tapped twice', async () => {
    const pending = deferred<unknown>();
    mockApiClient.mockReturnValue(pending.promise);
    await show(sheet());
    await fill();
    const press = button('Send report').props.onClick as () => void;
    await act(async () => {
      press();
      press();
    });
    expect(mockApiClient).toHaveBeenCalledTimes(1);
    expect(button('Sending…')).toBeDisabled();
    await act(async () => pending.resolve(report(1)));
    expect(screen.getByText('Your report was sent')).toBeTruthy();
  });

  it.each([
    ['TIMEOUT', 0],
    ['NETWORK_ERROR', 0],
    ['INVALID_RESPONSE', 200],
    ['INTERNAL_SERVER_ERROR', 500],
  ])(
    'does not claim an outcome after %s, and a retry finds the open report',
    async (code, status) => {
      mockApiClient
        .mockRejectedValueOnce(new ApiError(code, 'x', status))
        .mockRejectedValueOnce(new ApiError('REPORT_ALREADY_OPEN', 'x', 409));
      await show(sheet());
      await fill();
      await send();
      expect(await screen.findByText(UNCONFIRMED)).toBeTruthy();
      expect(details().props.value).toBe(TEXT);
      await send();
      expect(await screen.findByText('You already have an open report about this')).toBeTruthy();
      expect(button('View my reports')).toBeTruthy();
    },
  );

  it.each([
    ['SELF_REPORT_FORBIDDEN', 403, 'You can’t report your own listing.'],
    ['PROPERTY_NOT_FOUND', 404, /listing isn’t available any more/],
    ['VISIT_NOT_FOUND', 404, /visit isn’t available any more/],
    ['NOT_FOUND', 404, /Reporting isn’t available right now. Nothing has been sent/],
    ['RATE_LIMITED', 429, /reached today’s report limit/],
    ['VALIDATION_ERROR', 422, /wasn’t sent. Check the reason/],
    ['CONFLICT', 409, 'Your report wasn’t sent. Try again.'],
  ])('explains %s (%i) and keeps the text', async (code, status, copy) => {
    mockApiClient.mockRejectedValueOnce(new ApiError(code, 'raw server text', status));
    await show(sheet());
    await fill();
    await send();
    expect(await screen.findByText(copy)).toBeTruthy();
    expect(screen.queryByText('raw server text')).toBeNull();
    expect(details().props.value).toBe(TEXT);
    expect(button('Send report')).toBeEnabled();
  });

  it('marks the fields that the API refused until they change', async () => {
    mockApiClient.mockRejectedValueOnce(
      new ApiError('VALIDATION_ERROR', 'x', 422, { reason: 'raw', details: 'raw' }),
    );
    await show(sheet());
    await fill();
    await send();
    expect(await screen.findByText('Choose another reason.')).toBeTruthy();
    expect(screen.getByText('Describe what happened in 10–1,000 characters.')).toBeTruthy();
    await fill('Something else', `${TEXT}!`);
    expect(screen.queryByText('Choose another reason.')).toBeNull();
    expect(screen.queryByText('Describe what happened in 10–1,000 characters.')).toBeNull();
  });

  it.each([
    ['UNAUTHORIZED', 401, /Sign in again/],
    ['FORBIDDEN_ROLE', 403, /can’t send or view reports/],
    ['ACCOUNT_SUSPENDED', 403, /aren’t available for this account/],
  ])('clears the text after %s', async (code, status, copy) => {
    mockApiClient.mockRejectedValueOnce(new ApiError(code, 'x', status));
    await show(sheet());
    await fill();
    await send();
    expect(await screen.findByText(copy)).toBeTruthy();
    expect(screen.queryByDisplayValue(TEXT)).toBeNull();
    expect(screen.queryByLabelText('What happened?')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send report' })).toBeNull();
  });

  it('sends nothing while offline or while the session is changing', async () => {
    onlineSpy.mockReturnValue(false);
    const ui = await show(sheet());
    await fill();
    await send();
    expect(screen.getByText(/offline.*Nothing has been sent/)).toBeTruthy();
    onlineSpy.mockReturnValue(true);
    mockAuth = {
      ...mockAuth,
      credentialForUser: () => {
        throw new Error('Session changed before request');
      },
    };
    await ui.rerender(sheet());
    await send();
    expect(screen.getByText(/checking your session.*Nothing has been sent/)).toBeTruthy();
    expect(mockApiClient).not.toHaveBeenCalled();
  });

  it('keeps the text and a request in flight through a recheck of the same session', async () => {
    const pending = deferred<unknown>();
    mockApiClient.mockReturnValueOnce(pending.promise);
    const ui = await show(sheet());
    await fill();
    const recheck = async (whileHidden: () => void = () => {}) => {
      mockAuth = { ...mockAuth, status: 'loading' };
      await ui.rerender(sheet());
      expect(screen.queryByText('Report this listing')).toBeNull();
      await act(async () => whileHidden());
      mockAuth = { ...mockAuth, status: 'authenticated' };
      await ui.rerender(sheet());
    };
    await recheck();
    expect(details().props.value).toBe(TEXT);
    expect(screen.getByRole('radio', { name: 'Unsafe stay' })).toBeChecked();
    await send();
    await recheck(() => pending.resolve(report(1)));
    expect(screen.getByText('Your report was sent')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ['logout', signOut],
    ['an account switch', () => signIn('tenant', 'tenant-b', {}, 2)],
    ['a role change', () => signIn('owner', 'tenant-a')],
    ['a new session', () => signIn('tenant', 'tenant-a', {}, 2)],
    ['an Admin session', () => signIn('admin')],
  ])('closes without its text after %s', async (_name, change) => {
    const pending = deferred<unknown>();
    mockApiClient.mockReturnValueOnce(pending.promise);
    const ui = await show(sheet());
    await fill();
    await send();
    change();
    await ui.rerender(sheet());
    expect(screen.queryByText('Report this listing')).toBeNull();
    expect(onClose).toHaveBeenCalled();
    await act(async () => pending.resolve(report(1)));
    expect(screen.queryByText('Your report was sent')).toBeNull();

    // Back to the first account and reopened: a new, empty form.
    signIn('tenant');
    await ui.rerender(sheet(null));
    await ui.rerender(sheet());
    expect(details().props.value).toBe('');
  });
});

describe('own reports', () => {
  beforeEach(() => signIn('tenant'));

  it('shows only safe fields, as plain text, with no moderation controls', async () => {
    mockApiClient.mockResolvedValueOnce(
      page([
        report(1, { target_label: '<b>Hilltop</b>', status: 'action_required' }),
        report(2, {
          property_name: null,
          target_label: 'A listing that isn’t available right now',
        }),
        { ...report(3, { status: 'dismissed' }), internal_note: 'secret note', admin_id: uuid(9) },
      ]),
    );
    await show(<TenantReportsScreen />);
    expect(await screen.findByText('<b>Hilltop</b>')).toBeTruthy();
    expect(screen.getByText('A listing that isn’t available right now')).toBeTruthy();
    expect(screen.getByText('Action required')).toBeTruthy();
    expect(screen.getByText('Closed')).toBeTruthy();
    expect(screen.getAllByText(/Sent 22 Dec 2026/)).toHaveLength(3);
    expect(screen.queryByText(/secret note/)).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(mockApiClient).toHaveBeenCalledWith(
      '/reports?limit=20&offset=0',
      expect.objectContaining({ bearer: 'bearer-tenant-a' }),
    );
  });

  it.each(['tenant', 'owner'] as const)('tones report statuses for the %s', async (role) => {
    signIn(role);
    mockApiClient.mockResolvedValueOnce(
      page([
        report(1),
        report(2, { status: 'action_required' }),
        report(3, { status: 'resolved' }),
        report(4, { status: 'dismissed' }),
      ]),
    );
    await show(role === 'tenant' ? <TenantReportsScreen /> : <OwnerReportsScreen />);
    const tenant = role === 'tenant';
    expect(await screen.findByLabelText('Received')).toHaveStyle({
      backgroundColor: t.colors.infoBg,
    });
    expect(screen.getByLabelText('Action required')).toHaveStyle({
      backgroundColor: t.colors.warningBg,
    });
    expect(screen.getByLabelText('Resolved')).toHaveStyle({
      backgroundColor: tenant ? t.colors.verifiedBg : t.colors.successBg,
    });
    expect(screen.getByLabelText('Closed')).toHaveStyle({
      backgroundColor: tenant ? t.colors.cardBorder : t.colors.infoBg,
    });
    expect(screen.getByText('Stay 1')).toHaveStyle({
      color: tenant ? t.colors.navy : t.colors.indigo,
    });
  });

  it('says there are no reports only after a successful read', async () => {
    const first = deferred<unknown>();
    mockApiClient.mockReturnValueOnce(first.promise).mockResolvedValueOnce(page([]));
    await show(<TenantReportsScreen />);
    expect(screen.getByLabelText('Loading preview')).toBeTruthy();
    expect(screen.queryByText('No reports yet')).toBeNull();
    await act(async () => first.reject(new ApiError('INTERNAL_SERVER_ERROR', 'x', 500)));
    expect(screen.getByText('We couldn’t load your reports right now.')).toBeTruthy();
    expect(screen.queryByText('No reports yet')).toBeNull();
    await fireEvent.press(button('Try again'));
    expect(await screen.findByText('No reports yet')).toBeTruthy();
  });

  it('reports being offline without a request, then recovers', async () => {
    onlineSpy.mockReturnValue(false);
    await show(<TenantReportsScreen />);
    expect(await screen.findByText(/You appear to be offline/)).toBeTruthy();
    expect(mockApiClient).not.toHaveBeenCalled();
    onlineSpy.mockReturnValue(true);
    mockApiClient.mockResolvedValueOnce(page([report(1)]));
    await fireEvent.press(button('Try again'));
    expect(await screen.findByText('Stay 1')).toBeTruthy();
  });

  it('refetches on focus and on pull, and keeps the list when that fails', async () => {
    mockApiClient
      .mockResolvedValueOnce(page([report(1)]))
      .mockResolvedValueOnce(page([report(1, { status: 'resolved' })]))
      .mockRejectedValueOnce(new ApiError('TIMEOUT', 'The request took too long.'));
    await show(<TenantReportsScreen />);
    expect(await screen.findByText('Received')).toBeTruthy();
    await focusScreen();
    expect(await screen.findByText('Resolved')).toBeTruthy();
    const [scroll] = screen.container.queryAll((node) => Boolean(node.props.refreshControl));
    await act(async () => scroll!.props.refreshControl.props.onRefresh());
    expect(await screen.findByText(/took too long. Showing the last loaded reports/)).toBeTruthy();
    expect(screen.getByText('Stay 1')).toBeTruthy();
    expect(mockApiClient).toHaveBeenCalledTimes(3);
  });

  it('adds pages without repeating a report that moved down', async () => {
    mockApiClient
      .mockResolvedValueOnce(page(range(1, 20), 21))
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Could not connect.'))
      // One report was filed meanwhile, so number 20 is now also first on the second page.
      .mockResolvedValueOnce(page([report(20, { status: 'resolved' }), report(21)], 22));
    await show(<TenantReportsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Could not connect.')).toBeTruthy();
    expect(screen.getByText('Stay 20')).toBeTruthy();
    await fireEvent.press(button('Load more'));
    expect(await screen.findByText('Stay 21')).toBeTruthy();
    expect(screen.getAllByText('Stay 20')).toHaveLength(1);
    expect(screen.getByText('Resolved')).toBeTruthy();
    expect(mockApiClient.mock.calls.map(([path]) => path)).toEqual([
      '/reports?limit=20&offset=0',
      '/reports?limit=20&offset=20',
      '/reports?limit=20&offset=20',
    ]);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('lets a newer read replace one still in flight', async () => {
    const more = deferred<unknown>();
    mockApiClient
      .mockResolvedValueOnce(page(range(1, 20), 21))
      .mockReturnValueOnce(more.promise)
      .mockResolvedValueOnce(page([report(50)]));
    await show(<TenantReportsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Load more' }));
    await focusScreen();
    expect(await screen.findByText('Stay 50')).toBeTruthy();
    expect(mockApiClient.mock.calls[1][1].signal.aborted).toBe(true);
    await act(async () => more.resolve(page([report(21)], 21)));
    expect(screen.queryByText('Stay 21')).toBeNull();
    expect(screen.queryByText('Stay 1')).toBeNull();
  });

  it.each([401, 403])('removes the loaded reports after a %i', async (status) => {
    mockApiClient
      .mockResolvedValueOnce(page([report(1)]))
      .mockRejectedValueOnce(new ApiError('ACCOUNT_SUSPENDED', 'x', status));
    await show(<TenantReportsScreen />);
    await screen.findByText('Stay 1');
    await focusScreen();
    await waitFor(() => expect(screen.queryByText('Stay 1')).toBeNull());
    expect(screen.queryByText('No reports yet')).toBeNull();
    expect(button('Try again')).toBeTruthy();
  });

  it('never renders one account’s reports for another', async () => {
    const forB = deferred<unknown>();
    const staleA = deferred<unknown>();
    mockApiClient
      .mockResolvedValueOnce(page([report(1)]))
      .mockReturnValueOnce(staleA.promise)
      .mockReturnValueOnce(forB.promise);
    let mounts = 0;
    const seen: boolean[] = [];
    let ui: Awaited<ReturnType<typeof show>> | null = null;
    function Probe({ children }: { children: React.ReactNode }) {
      React.useEffect(() => {
        mounts += 1;
      }, []);
      // Runs after every commit, before any later update can correct it.
      React.useLayoutEffect(() => {
        if (ui) seen.push(ui.queryByText('Stay 1') !== null);
      });
      return children;
    }
    const tree = () => (
      <Probe>
        <TenantReportsScreen />
      </Probe>
    );
    ui = await show(tree());
    await screen.findByText('Stay 1');
    await focusScreen();
    seen.length = 0;
    signIn('tenant', 'tenant-b', {}, 2);
    await ui.rerender(tree());
    expect(seen).toEqual([false]);
    expect(screen.getByLabelText('Loading preview')).toBeTruthy();
    expect(screen.queryByText('No reports yet')).toBeNull();
    expect(mockApiClient.mock.calls[1][1].signal.aborted).toBe(true);
    expect(mockApiClient.mock.calls[2][1].bearer).toBe('bearer-tenant-b');
    await act(async () => staleA.resolve(page([report(1)])));
    expect(screen.queryByText('Stay 1')).toBeNull();
    await act(async () => forB.resolve(page([report(2)])));
    expect(screen.getByText('Stay 2')).toBeTruthy();
    expect(mounts).toBe(1);
  });

  it('stops its request when the screen goes away', async () => {
    mockApiClient.mockReturnValueOnce(new Promise(() => {}));
    const ui = await show(<TenantReportsScreen />);
    await waitFor(() => expect(mockApiClient).toHaveBeenCalledTimes(1));
    await ui.unmount();
    expect(mockApiClient.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it.each([
    ['guest', signOut],
    ['Admin', () => signIn('admin')],
  ])('makes no request for a %s', async (_name, become) => {
    become();
    await show(
      <>
        <TenantReportsScreen />
        <OwnerReportsScreen />
        <ReportSheet target={LISTING} onClose={jest.fn()} />
      </>,
    );
    await focusScreen();
    expect(screen.queryByText('My reports')).toBeNull();
    expect(screen.queryByText('Report this listing')).toBeNull();
    expect(mockApiClient).not.toHaveBeenCalled();
  });
});

describe('routes, links and entry points', () => {
  const visit = async (layout: 'tenant' | 'owner', pathname: string) => {
    mockPathname = pathname;
    mockRedirect.mockClear();
    const ui = await show(layout === 'tenant' ? <TenantLayout /> : <OwnerLayout />);
    await ui.unmount();
    return mockRedirect.mock.calls[0]?.[0] ?? null;
  };

  it('opens own reports to unverified accounts and nothing else that was closed', async () => {
    signIn('tenant', 'tenant-a', { email_verified: false });
    expect(await visit('tenant', '/tenant/reports')).toBeNull();
    expect(mockTabScreens.reports?.href).toBeNull();
    expect(await visit('tenant', '/tenant/profile')).toBe('/auth/verify-email');
    expect(await visit('owner', '/owner/reports')).toBe('/auth/verify-email');

    signIn('owner', 'owner-a', { email_verified: false });
    mockTabScreens.reports = {};
    expect(await visit('owner', '/owner/reports')).toBeNull();
    expect(mockTabScreens.reports).toMatchObject({ href: null });
    for (const path of [
      '/owner',
      '/owner/account',
      '/owner/application',
      '/owner/notifications',
      '/owner/visits',
      '/owner/properties',
      '/owner/availability',
      '/owner/reports/x',
    ])
      expect(await visit('owner', path)).toBe('/auth/verify-email');
    expect(await visit('tenant', '/tenant/reports')).toBe('/owner');
  });

  it('keeps guests, Admins and the other role out', async () => {
    signIn('owner');
    expect(await visit('owner', '/owner/reports')).toBeNull();
    signIn('tenant');
    expect(await visit('owner', '/owner/reports')).toBe('/tenant');
    for (const become of [signOut, () => signIn('admin')]) {
      become();
      expect(await visit('tenant', '/tenant/reports')).toMatchObject({ pathname: '/auth/login' });
      expect(await visit('owner', '/owner/reports')).toMatchObject({ pathname: '/auth/login' });
    }
  });

  it('shows an Owner their reports without any approval request', async () => {
    signIn('owner', 'owner-a', { email_verified: false });
    mockApiClient.mockResolvedValueOnce(page([report(1)]));
    await show(<OwnerReportsScreen />);
    expect(await screen.findByText('Stay 1')).toBeTruthy();
    expect(mockApiClient.mock.calls.map(([path]) => path)).toEqual(['/reports?limit=20&offset=0']);
  });

  it('opens a report outcome only for its own role and exact path', () => {
    for (const role of ['tenant', 'owner'] as const) {
      const own = `/${role}/reports`;
      expect(mapNotificationLinkForRole(own, role)).toBe(own);
      expect(mapNotificationLinkForRole(own, role === 'tenant' ? 'owner' : 'tenant')).toBeNull();
      for (const suffix of ['?a=1', '?', '#top', '#', '/', '/x', '/../visits', '%2f'])
        expect(mapNotificationLinkForRole(own + suffix, role)).toBeNull();
      expect(safeIncomingPath(own)).toBe(own);
      for (const suffix of ['?a=1', '?', '#top', '#', '/', '/x', '/../visits', '%2f'])
        for (const origin of ['', 'https://dormiostay.com', 'dormiostay:/'])
          expect(safeIncomingPath(origin + own + suffix)).toBe('/');
    }
    expect(mapNotificationLinkForRole('/admin/reports', 'owner')).toBeNull();
    expect(safeIncomingPath('/admin/reports')).toBe('/');
  });

  it('links to My reports from the Tenant profile and the Owner account', async () => {
    signIn('tenant');
    const profile = await show(<TenantProfileScreen />);
    await fireEvent.press(button('My reports'));
    expect(mockPush).toHaveBeenLastCalledWith('/tenant/reports');
    await profile.unmount();

    mockIsGuest = true;
    signOut();
    const guest = await show(<TenantProfileScreen />);
    expect(screen.queryByRole('button', { name: 'My reports' })).toBeNull();
    await guest.unmount();

    signIn('owner');
    await show(<OwnerAccountScreen />);
    await fireEvent.press(button('My reports'));
    expect(mockPush).toHaveBeenLastCalledWith('/owner/reports');
  });

  it('ReportSheet uses padding on Android, reveals focused fields, and offsets on iOS', async () => {
    const originalOS = Platform.OS;
    const kavProps: Array<{
      behavior?: string | undefined;
      keyboardVerticalOffset?: number | undefined;
    }> = [];
    const origRender = KeyboardAvoidingView.prototype.render;
    jest.spyOn(KeyboardAvoidingView.prototype, 'render').mockImplementation(function (
      this: KeyboardAvoidingView,
    ) {
      kavProps.push({
        behavior: this.props.behavior,
        keyboardVerticalOffset: this.props.keyboardVerticalOffset,
      });
      return origRender.call(this);
    });
    try {
      signIn('tenant');
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      const scrollTo = jest
        .spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo')
        .mockImplementation(() => undefined);
      const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({
        measureLayout: (_view: unknown, done: (...box: number[]) => void) => done(0, 900, 0, 68),
      } as never);

      const androidUi = await show(<ReportSheet target={LISTING} onClose={jest.fn()} />);
      expect(kavProps.at(-1)?.behavior).toBe('padding');
      expect(kavProps.at(-1)?.keyboardVerticalOffset).toBe(0);

      const scroll = screen.getByTestId('sheet-scroll');
      await fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y: 380 } } });
      await fireEvent(scroll, 'layout', { nativeEvent: { layout: { height: 320 } } });
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 844, animated: true });
      await androidUi.unmount();

      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      const windowHeight = Dimensions.get('window').height;
      const iosUi = await show(<ReportSheet target={LISTING} onClose={jest.fn()} />);
      expect(kavProps.at(-1)?.behavior).toBe('padding');
      await fireEvent(screen.getByTestId('sheet-safe-area'), 'layout', {
        nativeEvent: { layout: { height: windowHeight - 64 } },
      });
      expect(kavProps.at(-1)?.keyboardVerticalOffset).toBe(64);
      await iosUi.unmount();

      focused.mockRestore();
      scrollTo.mockRestore();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
      jest.restoreAllMocks();
    }
  });
});
