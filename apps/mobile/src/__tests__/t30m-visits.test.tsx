// Wraps components as on a device, where NativeWind drops a style given as a function.
import 'react-native-css-interop/dist/runtime/components';
import React from 'react';
import {
  Dimensions,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { setStatusBarStyle } from 'expo-status-bar';
import '../test-support/query-notifications';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { VISIT_STATUSES, type Visit } from '../../../visits';
import { ApiError } from '../lib/api-client';
import { clearWizardSessionStore } from '../lib/owner-wizard-session';
import { clearVisitsSessionStore, useVisitsSession } from '../lib/visits-session';
import { FeedbackProvider } from '../providers/feedback';
import { SessionProvider } from '../providers/session-context';
import { tokens as t } from '../theme';

jest.mock('expo-status-bar', () => ({ setStatusBarStyle: jest.fn() }));
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockRedirect = jest.fn();
const mockNavigationAddListener = jest.fn(() => jest.fn());

jest.mock('expo-router', () => {
  const TabsComp = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  TabsComp.Screen = () => null;
  return {
    useRouter: () => ({
      push: mockPush,
      replace: mockReplace,
      back: jest.fn(),
      canGoBack: () => true,
    }),
    usePathname: () => '/tenant/visits',
    useFocusEffect: (effect: () => void | (() => void)) => {
      const { useEffect } = jest.requireActual<typeof import('react')>('react');
      useEffect(effect, [effect]);
    },
    useNavigation: () => ({
      addListener: mockNavigationAddListener,
    }),
    Redirect: ({ href }: { href: unknown }) => {
      mockRedirect(href);
      return null;
    },
    Tabs: TabsComp,
  };
});

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

const mockResendVerificationApi = jest.fn();
jest.mock('../lib/auth-api', () => {
  const actual = jest.requireActual('../lib/auth-api');
  return {
    ...actual,
    resendVerificationApi: (...args: unknown[]) => mockResendVerificationApi(...args),
  };
});

type MockAuthState = {
  status: 'loading' | 'authenticated' | 'guest';
  user: {
    id: string;
    role: 'tenant' | 'owner' | 'admin';
    email: string;
    email_verified: boolean;
    status: string;
  } | null;
  sessionGeneration: number;
  credentialForUser: (userId: string, gen: number) => string | null;
  refreshSession: () => Promise<void>;
};

let mockAuth: MockAuthState;
const mockRefreshSession = jest.fn(async () => {});

jest.mock('../providers/auth-context', () => ({
  useAuth: () => mockAuth,
  useOptionalAuth: () => mockAuth,
}));

jest.mock('../components/bottom-tab-bar', () => ({
  BottomTabBar: () => null,
}));

import { IstDateTimePicker } from '../components/visits/IstDateTimePicker';
import { RequestVisitSheet } from '../components/visits/RequestVisitSheet';
import { VisitActionDialog } from '../components/visits/VisitActionDialog';
import { VisitCard } from '../components/visits/VisitCard';
import TenantLayout from '../../app/tenant/_layout';
import TenantVisitsScreen from '../../app/tenant/visits';
import OwnerVisitsScreen from '../../app/owner/visits';

const TENANT_ID = '44444444-4444-4444-8444-444444444444';
const OWNER_ID = '55555555-5555-4555-8555-555555555555';
const EVT_1 = '88888888-8888-4888-8888-888888888881';
const EVT_2 = '88888888-8888-4888-8888-888888888882';
const EVT_3 = '88888888-8888-4888-8888-888888888883';

function makeVisit(
  overrides: Record<string, unknown> = {},
  viewerRole: 'tenant' | 'owner' = 'tenant',
): Visit {
  const reqTime = (overrides.requested_datetime as string | undefined) ?? '2026-12-25T05:30:00Z';
  const createdAt = '2026-12-21T04:00:00Z';
  const status = (overrides.status as string | undefined) ?? 'pending';
  const message =
    'message' in overrides ? (overrides.message as string | null) : 'Looking for single room';
  const events: Record<string, unknown>[] = [
    {
      id: EVT_1,
      actor_id: TENANT_ID,
      actor_role: 'tenant',
      action: 'create',
      from_status: null,
      to_status: 'pending',
      note: message,
      scheduled_datetime: reqTime,
      created_at: createdAt,
    },
  ];
  if (status === 'accepted' || status === 'cancelled') {
    const acceptNote =
      'owner_response_note' in overrides
        ? (overrides.owner_response_note as string | null)
        : 'See you then';
    events.push({
      id: EVT_2,
      actor_id: OWNER_ID,
      actor_role: 'owner',
      action: 'accept',
      from_status: 'pending',
      to_status: 'accepted',
      note: acceptNote,
      scheduled_datetime: reqTime,
      created_at: '2026-12-21T05:00:00Z',
    });
  }
  if (status === 'cancelled') {
    events.push({
      id: EVT_3,
      actor_id: TENANT_ID,
      actor_role: 'tenant',
      action: 'cancel',
      from_status: 'accepted',
      to_status: 'cancelled',
      note: null,
      scheduled_datetime: reqTime,
      created_at: '2026-12-21T06:00:00Z',
    });
  }
  if (status === 'rejected') {
    events.push({
      id: EVT_2,
      actor_id: OWNER_ID,
      actor_role: 'owner',
      action: 'reject',
      from_status: 'pending',
      to_status: 'rejected',
      note: 'No beds left',
      scheduled_datetime: reqTime,
      created_at: '2026-12-21T05:00:00Z',
    });
  }
  return {
    id: '11111111-1111-4111-8111-111111111111',
    property_id: '22222222-2222-4222-8222-222222222222',
    property_name: 'Sunrise PG',
    property_slug: 'sunrise-pg',
    room_configuration_id: '33333333-3333-4333-8333-333333333333',
    room_sharing_type: 'single',
    tenant_id: TENANT_ID,
    tenant_name: viewerRole === 'owner' ? 'Aarav Sharma' : null,
    owner_phone: viewerRole === 'tenant' && status === 'accepted' ? '+91 9876543210' : null,
    requested_datetime: reqTime,
    proposed_datetime: null,
    effective_scheduled_datetime: reqTime,
    message,
    status,
    owner_response_note:
      status === 'accepted' || status === 'cancelled'
        ? 'See you then'
        : status === 'rejected'
          ? 'No beds left'
          : null,
    tenant_confirmed_completed_at: null,
    created_at: createdAt,
    updated_at: createdAt,
    events,
    ...overrides,
  } as unknown as Visit;
}

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        }}
      >
        <QueryClientProvider client={queryClient}>
          <FeedbackProvider>
            <SessionProvider>{children}</SessionProvider>
          </FeedbackProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    );
  };
}

function RequestSheetHarness({
  visible = true,
  onClose = jest.fn(),
  onViewMyVisits = jest.fn(),
}: {
  visible?: boolean;
  onClose?: () => void;
  onViewMyVisits?: () => void;
}) {
  const viewer = mockAuth.user
    ? {
        role: mockAuth.user.role === 'owner' ? ('owner' as const) : ('tenant' as const),
        userId: mockAuth.user.id,
      }
    : null;
  const [session, snapshot] = useVisitsSession(viewer, mockAuth.sessionGeneration);
  return (
    <RequestVisitSheet
      visible={visible}
      propertyId="22222222-2222-4222-8222-222222222222"
      propertyName="Sunrise PG"
      rooms={[
        {
          id: '33333333-3333-4333-8333-333333333333',
          sharing_type: 'single',
          monthly_rent: 12000,
          available_beds: 2,
          is_active: true,
        },
      ]}
      session={session}
      snapshot={snapshot}
      now={new Date('2026-12-21T04:00:00Z').getTime()}
      onClose={onClose}
      onViewMyVisits={onViewMyVisits}
    />
  );
}

let nextGen = 100;
beforeEach(() => {
  jest.clearAllMocks();
  mockApiClient.mockReset();
  clearVisitsSessionStore();
  onlineManager.setOnline(true);
  nextGen += 1;
  mockAuth = {
    status: 'authenticated',
    user: {
      id: TENANT_ID,
      role: 'tenant',
      email: 'student@example.com',
      email_verified: true,
      status: 'active',
    },
    sessionGeneration: nextGen,
    credentialForUser: jest.fn(() => 'bearer-token'),
    refreshSession: mockRefreshSession,
  };
});

describe('T-32M Report this user', () => {
  const signInAs = (role: 'tenant' | 'owner') => {
    mockAuth = {
      status: 'authenticated',
      user: {
        id: role === 'tenant' ? TENANT_ID : OWNER_ID,
        role,
        email: `${role}@example.com`,
        email_verified: true,
        status: 'active',
      },
      sessionGeneration: ++nextGen,
      credentialForUser: jest.fn(() => `${role}-bearer`),
      refreshSession: mockRefreshSession,
    };
  };

  it.each(VISIT_STATUSES)('is offered to both sides of a visit that is %s', async (status) => {
    for (const [role, extra, label] of [
      ['owner', {}, 'Aarav Sharma'],
      ['owner', { tenant_name: null }, 'Prospective student'],
      ['tenant', {}, 'The owner of: Sunrise PG'],
      ['tenant', { property_name: null }, 'The owner of: Stay not listed right now'],
    ] as const) {
      const onReport = jest.fn();
      const visit = makeVisit({ status, ...extra }, role);
      const Wrapper = createWrapper();
      const ui = await render(
        <Wrapper>
          <VisitCard
            visit={visit}
            role={role}
            now={Date.parse('2026-12-22T00:00:00Z')}
            write={undefined}
            checking={false}
            onAction={jest.fn()}
            onCheckStatus={jest.fn()}
            onReport={onReport}
          />
        </Wrapper>,
      );
      await fireEvent.press(screen.getByRole('button', { name: `Report this user: ${label}` }));
      expect(onReport).toHaveBeenCalledWith({ kind: 'user', visitId: visit.id, label });
      await ui.unmount();
    }
  });

  it.each([
    ['tenant', 'The owner of: Sunrise PG'],
    ['owner', 'Aarav Sharma'],
  ] as const)('keeps a %s’s draft through a recheck and reports by visit', async (role, label) => {
    signInAs(role);
    const visit = makeVisit({}, role);
    mockApiClient.mockImplementation(async (path: string) => {
      if (path === '/users/me/profile')
        return {
          account: {
            id: OWNER_ID,
            email: 'owner@example.com',
            role: 'owner',
            status: 'active',
            email_verified: true,
            created_at: '2026-12-21T04:00:00Z',
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One', preferred_areas: [] },
        };
      if (path.startsWith('/visits?')) return { items: [visit], total: 1 };
      if (path === '/reports') throw new ApiError('REPORT_ALREADY_OPEN', 'x', 409);
      return [];
    });
    const Wrapper = createWrapper();
    const tree = () => (
      <Wrapper>{role === 'tenant' ? <TenantVisitsScreen /> : <OwnerVisitsScreen />}</Wrapper>
    );
    const ui = await render(tree());
    await fireEvent.press(
      await screen.findByRole('button', { name: `Report this user: ${label}` }),
    );
    await fireEvent.press(screen.getByRole('radio', { name: 'Harassment or abuse' }));
    await fireEvent.changeText(screen.getByLabelText('What happened?'), 'Rude during the visit');
    for (const status of ['loading', 'authenticated'] as const) {
      mockAuth = { ...mockAuth, status };
      await ui.rerender(tree());
    }
    expect(screen.getByLabelText('What happened?').props.value).toBe('Rude during the visit');
    await fireEvent.press(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('You already have an open report about this')).toBeTruthy();
    expect(mockApiClient).toHaveBeenCalledWith(
      '/reports',
      expect.objectContaining({
        bearer: `${role}-bearer`,
        body: {
          target_type: 'user',
          visit_id: visit.id,
          reason: 'harassment',
          details: 'Rude during the visit',
        },
      }),
    );
  });
});

describe('T-39 Review this stay', () => {
  const now = Date.parse('2026-12-26T00:00:00Z');
  const show = async (visit: Visit, role: 'tenant' | 'owner' = 'tenant') => {
    const onReview = jest.fn();
    const Wrapper = createWrapper();
    await render(
      <Wrapper>
        <VisitCard
          visit={visit}
          role={role}
          now={now}
          canRequestAgain
          onAction={jest.fn()}
          onCheckStatus={jest.fn()}
          onRequestAgain={jest.fn()}
          onReview={onReview}
        />
      </Wrapper>,
    );
    return onReview;
  };
  const button = () => screen.queryByRole('button', { name: 'Review this stay: Sunrise PG' });

  it('opens the reviews of a stay whose visit the student confirmed', async () => {
    const onReview = await show(
      makeVisit({ status: 'completed', tenant_confirmed_completed_at: '2026-12-25T08:00:00Z' }),
    );
    await fireEvent.press(button()!);
    expect(onReview).toHaveBeenCalledWith('sunrise-pg');
  });

  it('explains a completed visit without the student’s confirmation', async () => {
    await show(makeVisit({ status: 'completed' }));
    expect(button()).toBeNull();
    expect(screen.getByText(/You haven’t confirmed this visit/)).toBeTruthy();
  });

  it('asks to confirm a due visit first', async () => {
    await show(makeVisit({ status: 'accepted' }));
    expect(button()).toBeNull();
    expect(screen.getByText(/Tap “I visited”, and you can then review/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I visited' })).toBeTruthy();
  });

  it.each(VISIT_STATUSES.filter((status) => status !== 'completed'))(
    'is not offered for a visit that is %s',
    async (status) => {
      await show(makeVisit({ status }));
      expect(button()).toBeNull();
    },
  );

  it.each([
    ['pending', 'Pending', t.colors.warningBg],
    ['reschedule_requested', 'New time suggested', t.colors.lavender],
    ['accepted', 'Accepted', t.colors.verifiedBg],
    ['confirmed', 'Confirmed', t.colors.verifiedBg],
    ['completed', 'Completed', t.colors.verifiedBg],
    ['cancelled', 'Cancelled', t.colors.errorBg],
    ['rejected', 'Rejected', t.colors.errorBg],
    ['no_show', 'No-show', t.colors.errorBg],
  ])('tones the Tenant pill of a %s visit', async (status, label, backgroundColor) => {
    await show(makeVisit({ status }));
    expect(screen.getByLabelText(label)).toHaveStyle({ backgroundColor });
  });

  it('keeps the shared badge and title colour on the Owner card', async () => {
    await show(makeVisit({ status: 'completed' }, 'owner'), 'owner');
    expect(screen.getByLabelText('Completed')).toHaveStyle({
      backgroundColor: t.colors.successBg,
    });
    expect(screen.getByText('Sunrise PG')).toHaveStyle({ color: t.colors.charcoal });
  });

  it('is not offered to owners, or for a listing that is hidden', async () => {
    const completed = {
      status: 'completed',
      tenant_confirmed_completed_at: '2026-12-25T08:00:00Z',
    };
    await show(makeVisit(completed, 'owner'), 'owner');
    expect(screen.queryByRole('button', { name: /^Review this stay/ })).toBeNull();
    await screen.unmount();
    await show(makeVisit({ ...completed, property_name: null, property_slug: null }));
    expect(screen.queryByRole('button', { name: /^Review this stay/ })).toBeNull();
  });
});

describe('T-30M RequestVisitSheet', () => {
  it('shows verification explanation and resend option for unverified tenants', async () => {
    mockAuth.user!.email_verified = false;
    mockResendVerificationApi.mockResolvedValueOnce({ message: 'Verification email resent.' });

    const Wrapper = createWrapper();
    const ui = await render(
      <Wrapper>
        <RequestSheetHarness />
      </Wrapper>,
    );

    expect(screen.getByText('Verify your email before requesting a visit')).toBeTruthy();
    // An email check says nothing about whether the person is a student (T-46, D6).
    expect(screen.getByText(/from student accounts with a verified email address\./)).toBeTruthy();
    expect(screen.queryByText(/verified student/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Resend verification email' }));
    expect(mockResendVerificationApi).toHaveBeenCalledWith('student@example.com');
    expect(await screen.findByText('Verification email resent.')).toBeTruthy();
    await ui.unmount();
  });

  it('hides during foreground revalidation while preserving draft input, then submits request', async () => {
    mockApiClient.mockImplementationOnce(
      async (
        _path: string,
        opts?: {
          body?: {
            property_id: string;
            room_configuration_id: string | null;
            requested_datetime: string;
            message: string | null;
          };
        },
      ) =>
        makeVisit({
          property_id: opts?.body?.property_id ?? '22222222-2222-4222-8222-222222222222',
          room_configuration_id: opts?.body?.room_configuration_id ?? null,
          room_sharing_type: null,
          requested_datetime: opts?.body?.requested_datetime ?? '2026-12-25T05:30:00Z',
          effective_scheduled_datetime: opts?.body?.requested_datetime ?? '2026-12-25T05:30:00Z',
          message: opts?.body?.message ?? null,
        }),
    );
    const onViewMyVisits = jest.fn();
    const Wrapper = createWrapper();

    const ui = await render(
      <Wrapper>
        <RequestSheetHarness onViewMyVisits={onViewMyVisits} />
      </Wrapper>,
    );

    const input = screen.getByPlaceholderText(
      'Share preferred move-in timing or questions about the room',
    );
    await fireEvent.changeText(input, 'Can I see the balcony room?');

    // Simulate foreground session recheck
    mockAuth = { ...mockAuth, status: 'loading' };
    await ui.rerender(
      <Wrapper>
        <RequestSheetHarness onViewMyVisits={onViewMyVisits} />
      </Wrapper>,
    );
    expect(screen.queryByText('Request a visit')).toBeNull();

    // Return from foreground check
    mockAuth = { ...mockAuth, status: 'authenticated' };
    await ui.rerender(
      <Wrapper>
        <RequestSheetHarness onViewMyVisits={onViewMyVisits} />
      </Wrapper>,
    );
    expect(await screen.findByDisplayValue('Can I see the balcony room?')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Send visit request' }));

    expect(await screen.findByText('Visit request sent')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'View my visits' }));
    expect(onViewMyVisits).toHaveBeenCalled();
    await ui.unmount();
  });
});

describe('T-30M TenantVisitsScreen', () => {
  it('displays accepted visit with owner phone call link and supports cancel action', async () => {
    const accepted = makeVisit({
      status: 'accepted',
      owner_phone: '+91 9876543210',
    });
    const cancelled = makeVisit({
      status: 'cancelled',
      owner_phone: null,
      owner_response_note: 'See you then',
      updated_at: '2026-12-21T06:00:00Z',
    });
    let currentVisit = accepted;
    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/owner/properties') {
        return [];
      }
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        return { items: [currentVisit], total: 1 };
      }
      if (path.startsWith('/visits/') && opts?.method === 'PATCH') {
        currentVisit = cancelled;
        return cancelled;
      }
      return {};
    });

    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(undefined);
    const Wrapper = createWrapper();
    await render(
      <Wrapper>
        <TenantVisitsScreen />
      </Wrapper>,
    );

    expect(await screen.findByText('Sunrise PG')).toBeTruthy();
    const callBtn = screen.getByRole('link', { name: /Call owner/i });
    await fireEvent.press(callBtn);
    expect(openUrlSpy).toHaveBeenCalledWith('tel:+919876543210');
    openUrlSpy.mockRestore();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel visit' }));
    expect(await screen.findByText('Reason for cancelling (optional)')).toBeTruthy();
    const cancelButtons = screen.getAllByRole('button', { name: 'Cancel visit' });
    await fireEvent.press(cancelButtons[cancelButtons.length - 1]!);

    await waitFor(() => {
      expect(screen.getByText('No upcoming visits')).toBeTruthy();
    });
  });
});

describe('Tenant Visits redesign', () => {
  const PROPOSED = '2099-01-03T05:30:00Z';
  const PHONE = '+91 98000 00029';
  const event = (over: Record<string, unknown>) => ({
    id: EVT_2,
    actor_id: OWNER_ID,
    actor_role: 'owner',
    from_status: 'pending',
    note: null,
    scheduled_datetime: PROPOSED,
    created_at: '2026-12-21T05:00:00Z',
    ...over,
  });
  const CREATED = makeVisit().events[0]!;
  const PROPOSAL = event({
    action: 'propose_new_time',
    to_status: 'reschedule_requested',
    note: 'Sunday is better',
  });

  const pending = makeVisit({
    id: '66666666-6666-4666-8666-666666666621',
    room_sharing_type: 'double',
  });
  const suggested = makeVisit({
    id: '66666666-6666-4666-8666-666666666622',
    property_name: 'Hill View PG',
    property_slug: 'hill-view-pg',
    status: 'reschedule_requested',
    proposed_datetime: PROPOSED,
    effective_scheduled_datetime: PROPOSED,
    owner_response_note: 'Sunday is better',
    events: [CREATED, PROPOSAL],
  });
  const confirmed = makeVisit({
    id: '66666666-6666-4666-8666-666666666623',
    property_name: 'Lake House',
    property_slug: 'lake-house',
    status: 'confirmed',
    proposed_datetime: PROPOSED,
    effective_scheduled_datetime: PROPOSED,
    owner_phone: PHONE,
    owner_response_note: 'Sunday is better',
    events: [
      CREATED,
      PROPOSAL,
      event({
        id: EVT_3,
        actor_id: TENANT_ID,
        actor_role: 'tenant',
        action: 'confirm_new_time',
        from_status: 'reschedule_requested',
        to_status: 'confirmed',
        created_at: '2026-12-21T06:31:00Z',
      }),
    ],
  });
  const rejected = makeVisit({
    id: '66666666-6666-4666-8666-666666666624',
    property_name: 'Old Mill',
    property_slug: 'old-mill',
    status: 'rejected',
  });

  const serve = (items: Visit[]) =>
    mockApiClient.mockImplementation(async (path: string) =>
      path.startsWith('/visits?') ? { items, total: items.length } : {},
    );
  const reads = () => mockApiClient.mock.calls.filter(([path]) => path.startsWith('/visits?'));
  const show = async () => {
    const Wrapper = createWrapper();
    return render(
      <Wrapper>
        <TenantVisitsScreen />
      </Wrapper>,
    );
  };
  const flat = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;
  const cardOf = (name: string) =>
    screen.getAllByTestId('tenant-visit-card').find((card) => within(card).queryByText(name))!;
  const hidden = { includeHiddenElements: true };

  // React Native's Jest setup reports a font scale of 2.
  const phone = (fontScale: number) =>
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 800, scale: 3, fontScale });
  beforeEach(() => {
    phone(1);
  });
  afterEach(() => jest.restoreAllMocks());

  it('has a white header with the open count, and splits the tabs by status', async () => {
    serve([pending, suggested, confirmed, rejected]);
    await show();
    expect(await screen.findByText('3 open')).toBeTruthy();
    expect(setStatusBarStyle).toHaveBeenLastCalledWith('dark', true);
    expect(screen.getByTestId('visits-header')).toHaveStyle({
      backgroundColor: '#ffffff',
      borderBottomWidth: 1,
      flexDirection: 'row',
      paddingTop: 55,
    });
    expect(screen.getByText('Visits')).toHaveStyle({ fontFamily: t.fonts.bold });
    expect(screen.queryByText('Old Mill')).toBeNull();

    const open = screen.getByRole('tab', { name: 'Upcoming and open' });
    const past = screen.getByRole('tab', { name: 'Past' });
    expect(open).toBeSelected();
    expect(open).toHaveStyle({ backgroundColor: t.colors.navy });
    expect(flat(open.parent!)).toMatchObject({
      flexDirection: 'row',
      padding: 4,
      backgroundColor: '#ffffff',
    });

    await fireEvent.press(past);
    expect(past).toBeSelected();
    expect(past).toHaveStyle({ backgroundColor: t.colors.navy });
    expect(flat(open).backgroundColor).toBeUndefined();
    expect(screen.getByText('Old Mill')).toBeTruthy();
    expect(screen.getAllByTestId('tenant-visit-card')).toHaveLength(1);
    // The number of open visits does not depend on the tab.
    expect(screen.getByText('3 open')).toBeTruthy();
  });

  it('leaves room for the floating tab bar under the last card', async () => {
    serve([pending]);
    await show();
    await screen.findByText('Sunrise PG');
    const { paddingBottom } = StyleSheet.flatten(
      screen.getByTestId('visits-scroll').props.contentContainerStyle,
    );
    expect(paddingBottom).toBeGreaterThanOrEqual(48 + 34 + 16);
  });

  it('shows the date rail, joined by a line up to the last visit', async () => {
    serve([pending, suggested]);
    await show();
    await screen.findByText('Sunrise PG');
    const rails = screen.getAllByTestId('visit-date-rail', hidden);
    expect(rails).toHaveLength(2);
    expect(flat(rails[0]!).width).toBe(34);
    for (const text of ['FRI', '25', 'DEC'])
      expect(within(rails[0]!).getByText(text, hidden)).toBeTruthy();
    for (const text of ['SAT', '3', 'JAN'])
      expect(within(rails[1]!).getByText(text, hidden)).toBeTruthy();
    const dots = screen.getAllByTestId('visit-rail-dot', hidden);
    expect(dots.map((dot) => flat(dot).backgroundColor)).toEqual([t.colors.amber, t.colors.violet]);
    expect(screen.getAllByTestId('visit-rail-line', hidden)).toHaveLength(1);
  });

  it('moves the date into the card at a font scale of 2', async () => {
    phone(2);
    serve([pending]);
    await show();
    await screen.findByText('Sunrise PG');
    expect(screen.queryByTestId('visit-date-rail', hidden)).toBeNull();
    expect(screen.getByText('FRI 25 DEC · 11:00 am IST')).toBeTruthy();
  });

  it('shows a pending visit with its room, slot, message and actions', async () => {
    serve([pending]);
    await show();
    await screen.findByText('Sunrise PG');
    for (const text of [
      'Pending',
      '11:00 am IST',
      'Double sharing',
      'Your message',
      'Looking for single room',
      'Waiting for the owner to reply.',
    ])
      expect(screen.getByText(text)).toBeTruthy();
    expect(within(screen.getByTestId('visit-slot')).getByText(/^Fri, 25 Dec/)).toBeTruthy();
    expect(screen.queryByText(/Originally requested/)).toBeNull();
    expect(screen.queryByText('Owner’s note')).toBeNull();
    expect(screen.queryByRole('link', { name: /Call owner/ })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'View Sunrise PG' }));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockPush.mock.calls[0])).toContain('sunrise-pg');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Report this user: The owner of: Sunrise PG' }),
    );
    expect(screen.getByLabelText('What happened?')).toBeTruthy();
  });

  it('shows a suggested time next to the original one, and opens the dialog to confirm it', async () => {
    serve([suggested]);
    await show();
    await screen.findByText('Hill View PG');
    expect(screen.getByText('New time suggested')).toBeTruthy();
    expect(within(screen.getByTestId('visit-slot')).getByText(/^Sat, 3 Jan 2099/)).toBeTruthy();
    expect(screen.getByText(/^Originally requested: Fri, 25 Dec/)).toBeTruthy();
    const note = screen.getByTestId('visit-note-owner');
    expect(within(note).getByText('Owner’s note')).toBeTruthy();
    expect(within(note).getByText('Sunday is better')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel visit' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Confirm new time' }));
    expect(screen.getByRole('button', { name: 'Close dialog' })).toBeTruthy();
  });

  it('puts the call above cancelling on a confirmed visit', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    serve([confirmed]);
    await show();
    await screen.findByText('Lake House');
    expect(screen.getByText('Confirmed')).toBeTruthy();
    expect(screen.getByText(/once the visit time has passed/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I visited' })).toBeNull();
    expect(screen.getByText(/^Originally requested: /)).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: `Call owner ${PHONE}` }));
    expect(openURL).toHaveBeenCalledWith('tel:+919800000029');

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel visit' }));
    expect(screen.getByText('Reason for cancelling (optional)')).toBeTruthy();
  });

  it('offers a closed visit again, without calling or cancelling', async () => {
    serve([rejected]);
    await show();
    await fireEvent.press(await screen.findByRole('tab', { name: 'Past' }));
    expect(screen.getByText('Rejected')).toBeTruthy();
    expect(screen.getByText('No beds left')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Request again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel visit' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Call owner/ })).toBeNull();
  });

  it('keeps the status log closed until it is opened, and open across tabs', async () => {
    serve([pending, confirmed]);
    await show();
    await screen.findByText('Lake House');
    expect(screen.queryByTestId('visit-status-log')).toBeNull();
    const toggle = () =>
      within(cardOf('Lake House')).getByRole('button', { name: 'Status log (3)' });
    expect(toggle()).toBeCollapsed();

    await fireEvent.press(toggle());
    expect(toggle()).toBeExpanded();
    // Only this visit's log opened.
    const log = within(screen.getByTestId('visit-status-log'));
    expect(
      log.getByText('Notes are attached when you or the owner update a visit status.'),
    ).toBeTruthy();
    expect(log.getAllByText(/ · (Tenant|Owner)$/).map((node) => node.props.children)).toEqual([
      'Requested · Tenant',
      'New time suggested · Owner',
      'Confirmed · Tenant',
    ]);
    expect(log.getByText(/^Mon, 21 Dec.*, 12:01 pm IST$/)).toBeTruthy();
    expect(log.getByText('Note: Sunday is better')).toBeTruthy();
    expect(log.queryByText(/“/)).toBeNull();

    await fireEvent.press(screen.getByRole('tab', { name: 'Past' }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Upcoming and open' }));
    expect(toggle()).toBeExpanded();
    await fireEvent.press(toggle());
    expect(screen.queryByTestId('visit-status-log')).toBeNull();
  });

  it('has no status log, link or call for a stay whose details are hidden', async () => {
    serve([
      makeVisit({
        property_name: null,
        property_slug: null,
        room_sharing_type: null,
        events: [],
      }),
    ]);
    await show();
    expect(await screen.findByText('Stay not listed right now')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Status log/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^View / })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel visit' })).toBeTruthy();
  });

  it('gives every pill and button its own fill and direction', async () => {
    serve([confirmed]);
    await show();
    await screen.findByText('Lake House');
    const row = { flexDirection: 'row', alignItems: 'center' };
    expect(flat(screen.getByLabelText('Confirmed'))).toMatchObject({
      ...row,
      backgroundColor: t.colors.verifiedBg,
    });
    expect(flat(screen.getByRole('link', { name: /Call owner/ }))).toMatchObject({
      ...row,
      backgroundColor: t.colors.violet,
      minHeight: 48,
    });
    expect(flat(screen.getByRole('button', { name: 'Cancel visit' }))).toMatchObject({
      ...row,
      backgroundColor: '#fef2f2',
      borderWidth: 1,
      minHeight: 48,
    });
    expect(flat(screen.getByTestId('visit-log-pill'))).toMatchObject({
      ...row,
      backgroundColor: t.colors.pastelPurple,
      borderWidth: 1,
    });
    expect(flat(screen.getByTestId('visit-report-pill'))).toMatchObject({
      ...row,
      backgroundColor: '#ffffff',
      borderWidth: 1,
    });
    expect(flat(screen.getByRole('button', { name: /^Report this user/ })).minHeight).toBe(48);
    expect(flat(screen.getByTestId('tenant-visit-card'))).toMatchObject({
      backgroundColor: '#ffffff',
      borderRadius: 18,
      elevation: 2,
    });
    expect(flat(screen.getByTestId('visit-slot'))).toMatchObject(row);
    expect(flat(screen.getByTestId('visit-icon-well')).backgroundColor).toBe(t.colors.successBg);
  });

  it('refreshes when pulled down', async () => {
    serve([pending]);
    await show();
    await screen.findByText('Sunrise PG');
    const before = reads().length;
    serve([pending, suggested]);
    await act(async () => {
      screen.getByTestId('visits-scroll').props.refreshControl.props.onRefresh();
    });
    expect(await screen.findByText('Hill View PG')).toBeTruthy();
    expect(reads()).toHaveLength(before + 1);
  });

  it('shows loading, then an error that can be retried', async () => {
    let fail!: (error: Error) => void;
    mockApiClient.mockImplementation(
      () => new Promise((_, reject) => (fail = reject as (error: Error) => void)),
    );
    await show();
    expect(screen.getByText('Loading your visits…')).toBeTruthy();
    expect(screen.queryByTestId('visits-open-count')).toBeNull();
    await act(async () => fail(new ApiError('SERVER_ERROR', 'Try later.', 500)));
    expect(await screen.findByTestId('visits-error')).toBeTruthy();
    serve([pending]);
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Sunrise PG')).toBeTruthy();
  });

  it('has an empty state for each tab that leads to Explore', async () => {
    serve([]);
    await show();
    expect(await screen.findByText('No upcoming visits')).toHaveStyle({
      fontFamily: t.fonts.bold,
    });
    expect(screen.getByText('0 open')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Past' }));
    expect(screen.getByText('No past visits yet')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Explore stays' }));
    expect(mockPush).toHaveBeenCalledWith('/search');
  });

  it('asks a guest to sign in, without reading any visits', async () => {
    mockAuth = { ...mockAuth, status: 'guest', user: null };
    jest
      .spyOn(
        jest.requireMock<typeof import('../providers/auth-context')>('../providers/auth-context'),
        'useOptionalAuth',
      )
      .mockReturnValue(null);
    await show();
    expect(within(screen.getByTestId('visits-guest')).getByRole('header')).toHaveStyle({
      fontFamily: t.fonts.bold,
    });
    expect(screen.getByRole('button', { name: 'Browse available stays' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in to your account' }));
    expect(mockPush).toHaveBeenCalledWith('/auth/login');
    expect(reads()).toHaveLength(0);
  });
});

describe('T-30M OwnerVisitsScreen', () => {
  beforeEach(() => {
    mockAuth = {
      status: 'authenticated',
      user: {
        id: OWNER_ID,
        role: 'owner',
        email: 'owner@example.com',
        email_verified: true,
        status: 'active',
      },
      sessionGeneration: ++nextGen,
      credentialForUser: jest.fn(() => 'owner-bearer'),
      refreshSession: mockRefreshSession,
    };
  });

  it('lists pending visits first, accepts one-tap, and paginates other visits in pages of 50', async () => {
    const pending = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666600',
        status: 'pending',
        tenant_name: 'Riya Verma',
      },
      'owner',
    );
    const accepted = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666600',
        status: 'accepted',
        tenant_name: 'Riya Verma',
        owner_response_note: null,
        updated_at: '2026-12-21T05:00:00Z',
      },
      'owner',
    );
    const others = Array.from({ length: 55 }, (_, i) =>
      makeVisit(
        {
          id: `77777777-7777-4777-8777-${String(i).padStart(12, '0')}`,
          status: 'rejected',
          tenant_name: `Student ${i + 1}`,
        },
        'owner',
      ),
    );

    let currentPending: Visit | null = pending;
    const seenVisitsUrls: string[] = [];
    const callOrder: string[] = [];
    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/users/me/profile') {
        callOrder.push('profile');
        return {
          account: {
            id: OWNER_ID,
            email: 'owner@example.com',
            role: 'owner',
            status: 'active',
            email_verified: true,
            created_at: '2026-12-21T04:00:00Z',
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One', preferred_areas: [] },
        };
      }
      if (path === '/owner/properties') {
        return [];
      }
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        seenVisitsUrls.push(path);
        callOrder.push(path);
        const query = new URLSearchParams(path.split('?')[1] ?? '');
        const status = query.get('status');
        const limit = Number(query.get('limit') ?? '50');
        const offset = Number(query.get('offset') ?? '0');
        if (status === 'pending') {
          return currentPending ? { items: [currentPending], total: 1 } : { items: [], total: 0 };
        }
        const all = [currentPending ?? accepted, ...others];
        return { items: all.slice(offset, offset + limit), total: all.length };
      }
      if (path === '/visits/66666666-6666-4666-8666-666666666600' && opts?.method === 'PATCH') {
        currentPending = null;
        return accepted;
      }
      return {};
    });

    const Wrapper = createWrapper();
    await render(
      <Wrapper>
        <OwnerVisitsScreen />
      </Wrapper>,
    );

    expect(await screen.findByText('Pending requests (1)')).toBeTruthy();
    expect(seenVisitsUrls).toContain('/visits?limit=50&offset=0');
    // While more server pages remain, misleading exact count is suppressed.
    expect(screen.getByText('Other visits')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Load more' })).toBeTruthy();

    const preLoadCount = callOrder.length;
    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Student 55')).toBeTruthy();
    expect(seenVisitsUrls).toContain('/visits?limit=50&offset=50');
    // Owner approval check precedes page 2 fetch.
    const loadSlice = callOrder.slice(preLoadCount);
    expect(loadSlice.indexOf('profile')).toBeGreaterThanOrEqual(0);
    expect(loadSlice.indexOf('profile')).toBeLessThan(
      loadSlice.indexOf('/visits?limit=50&offset=50'),
    );
    expect(screen.getByText('Other visits (55)')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Accept' }));

    await waitFor(() => {
      expect(screen.getByText('Pending requests (0)')).toBeTruthy();
    });
  });

  it('B7: renders Load more on an all-pending first page and handles incomplete 2-page pending scan', async () => {
    const allPendingPage1 = Array.from({ length: 100 }, (_, i) =>
      makeVisit(
        {
          id: `77777777-7777-4777-8777-${String(i).padStart(12, '0')}`,
          status: 'pending',
          tenant_name: `Pending Student ${i + 1}`,
        },
        'owner',
      ),
    );
    const page2Rejected = makeVisit(
      {
        id: '77777777-7777-4777-8777-000000000199',
        status: 'rejected',
        tenant_name: 'Older Rejected Student',
      },
      'owner',
    );

    const seenPendingUrls: string[] = [];
    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/users/me/profile') {
        return {
          account: {
            id: OWNER_ID,
            email: 'owner@example.com',
            role: 'owner',
            status: 'active',
            email_verified: true,
            created_at: '2026-12-21T04:00:00Z',
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One', preferred_areas: [] },
        };
      }
      if (path === '/owner/properties') {
        return [];
      }
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        const query = new URLSearchParams(path.split('?')[1] ?? '');
        const status = query.get('status');
        const offset = Number(query.get('offset') ?? '0');
        if (status === 'pending') {
          seenPendingUrls.push(path);
          // Page 1 returns 100 items matching limit=100 (total=101); page 2 reports changed total=100.
          if (offset === 0) return { items: allPendingPage1, total: 101 };
          return { items: [], total: 100 };
        }
        if (offset === 0) return { items: allPendingPage1.slice(0, 50), total: 101 };
        if (offset === 50) return { items: allPendingPage1.slice(50, 100), total: 101 };
        return { items: [page2Rejected], total: 101 };
      }
      return {};
    });

    const Wrapper = createWrapper();
    await render(
      <Wrapper>
        <OwnerVisitsScreen />
      </Wrapper>,
    );

    // Page 2 of pending scan was actually fetched and triggered incomplete-list handling.
    expect(await screen.findByRole('button', { name: 'Load more' })).toBeTruthy();
    expect(seenPendingUrls).toContain('/visits?status=pending&limit=100&offset=100');
    expect(
      screen.getByText('Some older visits could not be loaded right now. Pull down to refresh.'),
    ).toBeTruthy();
    expect(screen.queryByText(/Pending requests \(/)).toBeNull();
    expect(screen.queryByText('No pending visit requests right now.')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Older Rejected Student')).toBeTruthy();
  });

  it('B6: clears dialog on definitive refusal and preserves drafts/locks on transient approval failure', async () => {
    const pending = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666600',
        status: 'pending',
        tenant_name: 'Riya Verma',
      },
      'owner',
    );
    const others = Array.from({ length: 55 }, (_, i) =>
      makeVisit(
        {
          id: `77777777-7777-4777-8777-${String(i).padStart(12, '0')}`,
          status: 'rejected',
          tenant_name: `History Student ${i + 1}`,
        },
        'owner',
      ),
    );
    let profileMode: 'approved' | 'refused' | 'transient_error' | 'delayed_approved' = 'approved';
    const delayedProfile: { resolve: ((value: unknown) => void) | null } = { resolve: null };
    let rejectTimeout = false;

    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/users/me/profile') {
        if (profileMode === 'refused') {
          throw new ApiError('OWNER_APPROVAL_REQUIRED', 'Owner approval is required.', 403);
        }
        if (profileMode === 'transient_error') {
          profileMode = 'delayed_approved';
          throw new ApiError('INTERNAL_SERVER_ERROR', 'Temporary profile outage.', 500);
        }
        if (profileMode === 'delayed_approved') {
          return new Promise((resolve) => {
            delayedProfile.resolve = resolve;
          });
        }
        return {
          account: {
            id: OWNER_ID,
            email: 'owner@example.com',
            role: 'owner',
            status: 'active',
            email_verified: true,
            created_at: '2026-12-21T04:00:00Z',
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One', preferred_areas: [] },
        };
      }
      if (path === '/owner/properties') {
        return [];
      }
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        const query = new URLSearchParams(path.split('?')[1] ?? '');
        const status = query.get('status');
        const limit = Number(query.get('limit') ?? '50');
        const offset = Number(query.get('offset') ?? '0');
        if (status === 'pending') return { items: [pending], total: 1 };
        const all = [pending, ...others];
        return { items: all.slice(offset, offset + limit), total: all.length };
      }
      if (path === '/visits/66666666-6666-4666-8666-666666666600' && opts?.method === 'PATCH') {
        if (rejectTimeout) throw new ApiError('TIMEOUT', 'Timed out', 0);
      }
      return {};
    });

    // Part 1: Transient approval-check failure conceals visits while preserving draft/lock until Retry succeeds.
    const Wrapper1 = createWrapper();
    await render(
      <Wrapper1>
        <OwnerVisitsScreen />
      </Wrapper1>,
    );
    expect(await screen.findByText('Riya Verma')).toBeTruthy();

    // Trigger an uncertain lock on `pending` so we can verify it survives transient approval failure.
    rejectTimeout = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    await fireEvent.changeText(
      screen.getByLabelText('Reason for rejecting (optional)'),
      'Draft note kept',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Reject visit' }));
    expect(
      await screen.findByText(
        'We couldn’t confirm whether this was saved. Check before trying again.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close dialog' }));

    // Press Load more: first /users/me/profile fails transiently and follow-up refetch stays pending.
    // Protected visits and actions must be concealed IMMEDIATELY before the second response settles.
    profileMode = 'transient_error';
    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Temporary profile outage.')).toBeTruthy();
    expect(screen.queryByText('Riya Verma')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check status' })).toBeNull();

    // Resolve the delayed second profile response -> visits return with both the uncertainty
    // lock and the entered draft (`Draft note kept`) preserved.
    profileMode = 'approved';
    delayedProfile.resolve?.({
      account: {
        id: OWNER_ID,
        email: 'owner@example.com',
        role: 'owner',
        status: 'active',
        email_verified: true,
        created_at: '2026-12-21T04:00:00Z',
        owner_application_status: 'approved',
      },
      profile: { full_name: 'Owner One', preferred_areas: [] },
    });
    expect(await screen.findByText('Riya Verma')).toBeTruthy();
    expect(
      screen.getByText('We couldn’t confirm whether this was saved. Check before trying again.'),
    ).toBeTruthy();

    // Unlock via Check status and reopen Reject to verify `Draft note kept` survived recovery.
    await fireEvent.press(screen.getByRole('button', { name: 'Check status' }));
    expect(
      screen.queryByText('We couldn’t confirm whether this was saved. Check before trying again.'),
    ).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByDisplayValue('Draft note kept')).toBeTruthy();
  });

  it('B6: stale pre-failure profile and overlapping confirm/recovery callbacks cannot clear approvalError', async () => {
    const pending = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666600',
        status: 'pending',
        tenant_name: 'Riya Verma',
      },
      'owner',
    );
    const others = Array.from({ length: 55 }, (_, i) =>
      makeVisit(
        {
          id: `77777777-7777-4777-8777-${String(i).padStart(12, '0')}`,
          status: 'rejected',
          tenant_name: `History Student ${i + 1}`,
        },
        'owner',
      ),
    );
    const approvedProfile = {
      account: {
        id: OWNER_ID,
        email: 'owner@example.com',
        role: 'owner',
        status: 'active',
        email_verified: true,
        created_at: '2026-12-21T04:00:00Z',
        owner_application_status: 'approved',
      },
      profile: { full_name: 'Owner One', preferred_areas: [] },
    };

    let profileMode:
      | 'approved'
      | 'pre_failure_pending'
      | 'confirm_a_pending'
      | 'confirm_b_outage_then_pending'
      | 'recovery_b_pending' = 'approved';
    let preFailureCalls = 0;
    let postFailureCalls = 0;
    let nextPageVisitCalls = 0;
    const pendingCallbacks: {
      resolvePreFailure: ((v: unknown) => void) | null;
      resolveConfirmA: ((v: unknown) => void) | null;
      resolveRecoveryB: ((v: unknown) => void) | null;
      preFailureSettled: boolean;
      confirmASettled: boolean;
    } = {
      resolvePreFailure: null,
      resolveConfirmA: null,
      resolveRecoveryB: null,
      preFailureSettled: false,
      confirmASettled: false,
    };
    const flushAsync = () => new Promise<void>((resolve) => setImmediate(resolve));

    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/users/me/profile') {
        if (profileMode === 'approved') return approvedProfile;
        if (profileMode === 'pre_failure_pending') {
          preFailureCalls += 1;
          return new Promise((resolve) => {
            pendingCallbacks.resolvePreFailure = (v) => {
              resolve(v);
            };
          }).finally(() => {
            pendingCallbacks.preFailureSettled = true;
          });
        }
        if (profileMode === 'confirm_a_pending') {
          return new Promise((resolve) => {
            pendingCallbacks.resolveConfirmA = (v) => {
              resolve(v);
            };
          }).finally(() => {
            pendingCallbacks.confirmASettled = true;
          });
        }
        if (profileMode === 'confirm_b_outage_then_pending') {
          profileMode = 'recovery_b_pending';
          throw new ApiError('INTERNAL_SERVER_ERROR', 'First outage.', 500);
        }
        if (profileMode === 'recovery_b_pending') {
          postFailureCalls += 1;
          return new Promise((resolve) => {
            pendingCallbacks.resolveRecoveryB = resolve;
          });
        }
        return approvedProfile;
      }
      if (path === '/owner/properties') return [];
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        const query = new URLSearchParams(path.split('?')[1] ?? '');
        const status = query.get('status');
        const limit = Number(query.get('limit') ?? '50');
        const offset = Number(query.get('offset') ?? '0');
        if (status === 'pending') return { items: [pending], total: 1 };
        if (offset > 0) nextPageVisitCalls += 1;
        const all = [pending, ...others];
        return { items: all.slice(offset, offset + limit), total: all.length };
      }
      return {};
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
    });
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        }}
      >
        <QueryClientProvider client={queryClient}>
          <FeedbackProvider>
            <SessionProvider>
              <OwnerVisitsScreen />
            </SessionProvider>
          </FeedbackProvider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    expect(await screen.findByText('Riya Verma')).toBeTruthy();

    // Start pre-failure profile request and leave it pending.
    profileMode = 'pre_failure_pending';
    await act(async () => {
      void queryClient.refetchQueries({ queryKey: ['owner-profile'] });
    });
    expect(preFailureCalls).toBe(1);

    // Start overlapping confirmOwnerApproval() A and hold it pending.
    profileMode = 'confirm_a_pending';
    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    expect(pendingCallbacks.resolveConfirmA).not.toBeNull();

    // Supersede A with newer confirmOwnerApproval() B that fails transiently and starts recovery B1.
    profileMode = 'confirm_b_outage_then_pending';
    await fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('First outage.')).toBeTruthy();
    expect(postFailureCalls).toBe(1);
    expect(screen.queryByText('Riya Verma')).toBeNull();

    // Deliver A's approved resolution while recovery B1 is still pending and drain full async chain:
    // approvalError must stay set, visits remain concealed, and Load more must NOT dispatch.
    await act(async () => {
      pendingCallbacks.resolveConfirmA?.(approvedProfile);
      await flushAsync();
      await flushAsync();
    });
    expect(pendingCallbacks.confirmASettled).toBe(true);
    expect(screen.getByText('First outage.')).toBeTruthy();
    expect(screen.queryByText('Riya Verma')).toBeNull();
    expect(nextPageVisitCalls).toBe(0);

    // Deliver pre-failure profile resolution and drain full async chain:
    // must NOT clear approvalError or restore visits.
    await act(async () => {
      pendingCallbacks.resolvePreFailure?.(approvedProfile);
      await flushAsync();
      await flushAsync();
    });
    expect(pendingCallbacks.preFailureSettled).toBe(true);
    expect(screen.getByText('First outage.')).toBeTruthy();
    expect(screen.queryByText('Riya Verma')).toBeNull();

    // Finally resolve newest recovery B1 with approved -> visits return cleanly.
    profileMode = 'approved';
    await act(async () => pendingCallbacks.resolveRecoveryB?.(approvedProfile));
    expect(await screen.findByText('Riya Verma')).toBeTruthy();
  });

  it('B6: confirmed non-approved follow-up clears transient error, closes dialog, ignores stale callback, and stays clean on re-approval', async () => {
    const pending = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666600',
        status: 'pending',
        tenant_name: 'Riya Verma',
      },
      'owner',
    );
    const others = Array.from({ length: 55 }, (_, i) =>
      makeVisit(
        {
          id: `77777777-7777-4777-8777-${String(i).padStart(12, '0')}`,
          status: 'rejected',
          tenant_name: `History Student ${i + 1}`,
        },
        'owner',
      ),
    );
    const approvedProfile = {
      account: {
        id: OWNER_ID,
        email: 'owner@example.com',
        role: 'owner',
        status: 'active',
        email_verified: true,
        created_at: '2026-12-21T04:00:00Z',
        owner_application_status: 'approved',
      },
      profile: { full_name: 'Owner One', preferred_areas: [] },
    };
    let profileMode: 'approved' | 'stale_pending' | 'transient_then_submitted' | 'submitted' =
      'approved';
    const staleHolder: { resolve: ((v: unknown) => void) | null; settled: boolean } = {
      resolve: null,
      settled: false,
    };
    const flushAsync = () => new Promise<void>((resolve) => setImmediate(resolve));
    let rejectTimeout = false;

    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/users/me/profile') {
        if (profileMode === 'approved') return approvedProfile;
        if (profileMode === 'stale_pending') {
          return new Promise((resolve) => {
            staleHolder.resolve = resolve;
          }).finally(() => {
            staleHolder.settled = true;
          });
        }
        if (profileMode === 'transient_then_submitted') {
          profileMode = 'submitted';
          throw new ApiError('INTERNAL_SERVER_ERROR', 'Temporary profile outage.', 500);
        }
        return {
          account: {
            id: OWNER_ID,
            email: 'owner@example.com',
            role: 'owner',
            status: 'active',
            email_verified: true,
            created_at: '2026-12-21T04:00:00Z',
            owner_application_status: 'submitted',
          },
          profile: { full_name: 'Owner One', preferred_areas: [] },
        };
      }
      if (path === '/owner/properties') return [];
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        const query = new URLSearchParams(path.split('?')[1] ?? '');
        const status = query.get('status');
        const limit = Number(query.get('limit') ?? '50');
        const offset = Number(query.get('offset') ?? '0');
        if (status === 'pending') return { items: [pending], total: 1 };
        const all = [pending, ...others];
        return { items: all.slice(offset, offset + limit), total: all.length };
      }
      if (path === '/visits/66666666-6666-4666-8666-666666666600' && opts?.method === 'PATCH') {
        if (rejectTimeout) throw new ApiError('TIMEOUT', 'Timed out', 0);
      }
      return {};
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
    });
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        }}
      >
        <QueryClientProvider client={queryClient}>
          <FeedbackProvider>
            <SessionProvider>
              <OwnerVisitsScreen />
            </SessionProvider>
          </FeedbackProvider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    expect(await screen.findByText('Riya Verma')).toBeTruthy();

    // Open Reject dialog, trigger TIMEOUT so Check status is inside the open dialog.
    rejectTimeout = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByText('Reject visit request')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reject visit' }));
    expect(
      await screen.findByText(
        'We couldn’t confirm whether this was saved. Check before trying again.',
      ),
    ).toBeTruthy();

    // Start a stale pending profile callback A, then press Check status inside the open dialog:
    // transient failure triggers follow-up returning confirmed non-approved ('submitted').
    profileMode = 'stale_pending';
    await act(async () => {
      void queryClient.refetchQueries({ queryKey: ['owner-profile'] });
    });
    profileMode = 'transient_then_submitted';
    await fireEvent.press(screen.getByRole('button', { name: 'Check status' }));

    expect(await screen.findByText('Owner approval required')).toBeTruthy();
    expect(screen.queryByText('Could not verify owner status')).toBeNull();
    expect(screen.queryByText('Temporary profile outage.')).toBeNull();
    expect(screen.queryByText('Riya Verma')).toBeNull();
    expect(screen.queryByText('Reject visit request')).toBeNull();

    // Stale callback A resolving approved afterward must complete deterministically and must NOT
    // restore visits, dialog, or error before re-authorization.
    await act(async () => {
      staleHolder.resolve?.(approvedProfile);
      await flushAsync();
      await flushAsync();
    });
    expect(staleHolder.settled).toBe(true);
    expect(screen.getByText('Owner approval required')).toBeTruthy();
    expect(screen.queryByText('Riya Verma')).toBeNull();
    expect(screen.queryByText('Reject visit request')).toBeNull();
    expect(screen.queryByText('Could not verify owner status')).toBeNull();

    // Restore authorization with a fresh approved profile response:
    // transient-error screen must NOT reappear, dialog stays closed, and visits render cleanly.
    profileMode = 'approved';
    await act(() => queryClient.refetchQueries({ queryKey: ['owner-profile'] }));
    expect(await screen.findByText('Riya Verma')).toBeTruthy();
    expect(screen.queryByText('Could not verify owner status')).toBeNull();
    expect(screen.queryByText('Temporary profile outage.')).toBeNull();
    expect(screen.queryByText('Reject visit request')).toBeNull();
  });

  function mockOwnerPagination() {
    const pending = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666600',
        status: 'pending',
        tenant_name: 'Riya Verma',
      },
      'owner',
    );
    const others = Array.from({ length: 55 }, (_, i) =>
      makeVisit(
        {
          id: `77777777-7777-4777-8777-${String(i).padStart(12, '0')}`,
          status: 'rejected',
          tenant_name: `History Student ${i + 1}`,
        },
        'owner',
      ),
    );
    const approvedProfile = {
      account: {
        id: OWNER_ID,
        email: 'owner@example.com',
        role: 'owner',
        status: 'active',
        email_verified: true,
        created_at: '2026-12-21T04:00:00Z',
        owner_application_status: 'approved',
      },
      profile: { full_name: 'Owner One', preferred_areas: [] },
    };
    const all = [pending, ...others];
    mockApiClient.mockImplementation(async (path: string) => {
      if (path === '/users/me/profile') return approvedProfile;
      if (path.startsWith('/visits?')) {
        const query = new URLSearchParams(path.split('?')[1]);
        if (query.get('status') === 'pending') return { items: [pending], total: 1 };
        const offset = Number(query.get('offset'));
        return { items: all.slice(offset, offset + 50), total: all.length };
      }
      throw new Error('Unexpected request');
    });
  }

  async function holdLoadMoreCheck() {
    const button = await screen.findByRole('button', { name: 'Load more' });
    let rejectCheck!: (error: Error) => void;
    const held = new Promise<never>((_, reject) => {
      rejectCheck = reject;
    });
    mockApiClient.mockImplementationOnce(() => held);
    await fireEvent.press(button);
    expect(mockApiClient.mock.calls.at(-1)?.[0]).toBe('/users/me/profile');
    return async () => {
      await act(async () => {
        rejectCheck(new ApiError('INTERNAL_SERVER_ERROR', 'Stale scope A outage.', 500));
        await new Promise<void>((resolve) => setImmediate(resolve));
      });
    };
  }

  it('B6: rejects a stale confirmation after auth advances but before the next layout commit', async () => {
    mockOwnerPagination();
    const generationA = mockAuth.sessionGeneration;
    // Like AuthProvider, invalidate the old credential closure before React renders B.
    const credentialA = jest.fn(() => {
      if (mockAuth.sessionGeneration !== generationA) throw new Error('Session changed');
      return 'owner-a';
    });
    mockAuth = { ...mockAuth, credentialForUser: credentialA };
    const Wrapper = createWrapper();
    const view = () => (
      <Wrapper>
        <OwnerVisitsScreen />
      </Wrapper>
    );
    const ui = await render(view());
    const failA = await holdLoadMoreCheck();
    credentialA.mockClear();
    mockAuth = { ...mockAuth, sessionGeneration: ++nextGen, credentialForUser: () => 'owner-b' };
    await failA();
    // Only the ownership check may consult A. A recovery would ask for its credential again.
    expect(credentialA).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Stale scope A outage.')).toBeNull();
    expect(screen.getByText('Riya Verma')).toBeTruthy();
    await ui.rerender(view());
    expect(await screen.findByText('Riya Verma')).toBeTruthy();
    expect(credentialA).toHaveBeenCalledTimes(1);
    expect(
      mockApiClient.mock.calls.some(
        ([path, options]) => path === '/users/me/profile' && options.bearer === 'owner-b',
      ),
    ).toBe(true);
  });

  it('B6: StrictMode remounts invalidate pending checks and keep the new instance usable', async () => {
    mockOwnerPagination();
    const Wrapper = createWrapper();
    const mount = () =>
      render(
        <React.StrictMode>
          <Wrapper>
            <OwnerVisitsScreen />
          </Wrapper>
        </React.StrictMode>,
      );
    for (let i = 0; i < 2; i++) {
      const ui = await mount();
      const fail = await holdLoadMoreCheck();
      await ui.unmount();
      mockApiClient.mockClear();
      jest.mocked(mockAuth.credentialForUser).mockClear();
      await fail();
      expect(mockAuth.credentialForUser).not.toHaveBeenCalled();
      expect(mockApiClient).not.toHaveBeenCalled();
    }
    await mount();
    await fireEvent.press(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('History Student 55')).toBeTruthy();
  });

  it('B6: clears session and dialog on definitive refusal, and re-auth keeps old dialog closed', async () => {
    const pending = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666600',
        status: 'pending',
        tenant_name: 'Riya Verma',
      },
      'owner',
    );
    let profileMode: 'approved' | 'refused' = 'approved';

    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/users/me/profile') {
        if (profileMode === 'refused') {
          throw new ApiError('OWNER_APPROVAL_REQUIRED', 'Owner approval is required.', 403);
        }
        return {
          account: {
            id: OWNER_ID,
            email: 'owner@example.com',
            role: 'owner',
            status: 'active',
            email_verified: true,
            created_at: '2026-12-21T04:00:00Z',
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One', preferred_areas: [] },
        };
      }
      if (path === '/owner/properties') return [];
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        return { items: [pending], total: 1 };
      }
      if (path === '/visits/66666666-6666-4666-8666-666666666600' && opts?.method === 'PATCH') {
        throw new ApiError('TIMEOUT', 'Timed out', 0);
      }
      return {};
    });

    const Wrapper2 = createWrapper();
    await render(
      <Wrapper2>
        <OwnerVisitsScreen />
      </Wrapper2>,
    );
    expect(await screen.findByText('Riya Verma')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('Reject visit request')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Reject visit' }));
    expect(await screen.findByRole('button', { name: 'Check status' })).toBeTruthy();

    profileMode = 'refused';
    await fireEvent.press(screen.getByRole('button', { name: 'Check status' }));
    await waitFor(() => {
      expect(screen.queryByText('Reject visit request')).toBeNull();
      expect(screen.queryByText('Riya Verma')).toBeNull();
      expect(screen.getByText('Owner approval is required.')).toBeTruthy();
    });

    // Re-authorize via Check access again -> visits return, and the old Reject dialog stays closed.
    profileMode = 'approved';
    await fireEvent.press(screen.getByRole('button', { name: 'Check access again' }));
    expect(await screen.findByText('Riya Verma')).toBeTruthy();
    expect(screen.queryByText('Reject visit request')).toBeNull();
  });

  it('conceals loaded owner visits and shows access notice when OWNER_APPROVAL_REQUIRED is returned', async () => {
    const pending = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666600',
        status: 'pending',
        tenant_name: 'Riya Verma',
        owner_response_note: null,
        updated_at: '2026-12-21T05:00:00Z',
      },
      'owner',
    );
    let profileApproved = true;
    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/users/me/profile') {
        if (!profileApproved) {
          throw new ApiError('OWNER_APPROVAL_REQUIRED', 'Owner approval is required.', 403);
        }
        return {
          account: {
            id: OWNER_ID,
            email: 'owner@example.com',
            role: 'owner',
            status: 'active',
            email_verified: true,
            created_at: '2026-12-21T04:00:00Z',
            owner_application_status: 'approved',
          },
          profile: { full_name: 'Owner One', preferred_areas: [] },
        };
      }
      if (path === '/owner/properties') {
        return [];
      }
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        const query = new URLSearchParams(path.split('?')[1] ?? '');
        return query.get('status') === 'pending'
          ? { items: [pending], total: 1 }
          : { items: [pending], total: 1 };
      }
      if (path === '/visits/66666666-6666-4666-8666-666666666600' && opts?.method === 'PATCH') {
        profileApproved = false;
        throw new ApiError('OWNER_APPROVAL_REQUIRED', 'Owner approval is required.', 403);
      }
      return {};
    });

    const Wrapper = createWrapper();
    await render(
      <Wrapper>
        <OwnerVisitsScreen />
      </Wrapper>,
    );

    expect(await screen.findByText('Riya Verma')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Accept' }));

    await waitFor(() => {
      expect(screen.queryByText('Riya Verma')).toBeNull();
      expect(screen.getByText('Owner approval is required.')).toBeTruthy();
    });
  });

  it('B5: allows unverified tenant on /tenant/visits through TenantLayout without redirecting or calling /visits', async () => {
    mockAuth = {
      status: 'authenticated',
      user: {
        id: TENANT_ID,
        role: 'tenant',
        email: 'unverified@example.com',
        email_verified: false,
        status: 'active',
      },
      sessionGeneration: 1,
      credentialForUser: () => 'tok-unverified',
      refreshSession: mockRefreshSession,
    };

    mockRedirect.mockClear();
    const Wrapper = createWrapper();
    await render(
      <Wrapper>
        <TenantLayout />
        <TenantVisitsScreen />
      </Wrapper>,
    );

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.getByText('Verify your email to view and book visits')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resend verification email' })).toBeTruthy();
    expect(
      mockApiClient.mock.calls.some(([p]) => typeof p === 'string' && p.startsWith('/visits')),
    ).toBe(false);
  });

  it('B2: renders immediate rollback of status and owner phone on definite rejection', async () => {
    mockAuth = {
      status: 'authenticated',
      user: {
        id: TENANT_ID,
        role: 'tenant',
        email: 'tenant@example.com',
        email_verified: true,
        status: 'active',
      },
      sessionGeneration: 1,
      credentialForUser: () => 'tok-tenant',
      refreshSession: mockRefreshSession,
    };
    const accepted = makeVisit({
      id: '66666666-6666-4666-8666-666666666600',
      status: 'accepted',
      owner_phone: '+91 98000 00029',
    });
    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/owner/properties') {
        return [];
      }
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        return { items: [accepted], total: 1 };
      }
      if (path === '/visits/66666666-6666-4666-8666-666666666600' && opts?.method === 'PATCH') {
        throw new ApiError('INVALID_TRANSITION', 'Cannot cancel right now.', 409);
      }
      return {};
    });

    const Wrapper = createWrapper();
    await render(
      <Wrapper>
        <TenantVisitsScreen />
      </Wrapper>,
    );

    expect(await screen.findByText('Accepted')).toBeTruthy();
    expect(screen.getByText('Call owner: +91 98000 00029')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel visit' }));
    const cancelBtns = screen.getAllByRole('button', { name: 'Cancel visit' });
    await fireEvent.press(cancelBtns[cancelBtns.length - 1]!);

    await waitFor(() => {
      expect(screen.getByText('Cannot cancel right now.')).toBeTruthy();
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => {
      expect(screen.getByText('Accepted')).toBeTruthy();
      expect(screen.getByText('Call owner: +91 98000 00029')).toBeTruthy();
    });
  });

  it('B9: enforces >= 48dp / t.target touch targets on date/time chips, steppers, call owner, and status log', async () => {
    const accepted = makeVisit({
      id: '66666666-6666-4666-8666-666666666600',
      status: 'accepted',
      owner_phone: '+91 98000 00029',
    });

    const Wrapper = createWrapper();
    await render(
      <Wrapper>
        <IstDateTimePicker
          date="2026-12-22"
          time="10:00"
          onChangeDate={jest.fn()}
          onChangeTime={jest.fn()}
        />
        <VisitCard
          visit={accepted}
          role="tenant"
          now={Date.parse('2026-12-21T05:00:00Z')}
          onAction={jest.fn()}
          onCheckStatus={jest.fn()}
        />
      </Wrapper>,
    );

    const dateChip = screen.getAllByRole('button', { name: /Select date/i })[0]!;
    expect(StyleSheet.flatten(dateChip.props.style).minHeight).toBeGreaterThanOrEqual(t.target);

    const timeChip = screen.getAllByRole('button', { name: /Select time/i })[0]!;
    expect(StyleSheet.flatten(timeChip.props.style).minHeight).toBeGreaterThanOrEqual(t.target);

    const incHour = screen.getByRole('button', { name: 'Increase hour' });
    const incHourStyle = StyleSheet.flatten(incHour.props.style);
    expect(incHourStyle.width).toBeGreaterThanOrEqual(t.target);
    expect(incHourStyle.height).toBeGreaterThanOrEqual(t.target);

    const callLink = screen.getByRole('link', { name: 'Call owner +91 98000 00029' });
    expect(StyleSheet.flatten(callLink.props.style).minHeight).toBeGreaterThanOrEqual(t.target);

    const logBtn = screen.getByRole('button', { name: /Status log/ });
    expect(StyleSheet.flatten(logBtn.props.style).minHeight).toBeGreaterThanOrEqual(t.target);
  });

  it('B2: suppresses owner phone while a cancellation is uncertain/locked', async () => {
    mockAuth = {
      status: 'authenticated',
      user: {
        id: TENANT_ID,
        role: 'tenant',
        email: 'tenant@example.com',
        email_verified: true,
        status: 'active',
      },
      sessionGeneration: 1,
      credentialForUser: () => 'tok-tenant',
      refreshSession: mockRefreshSession,
    };
    const accepted = makeVisit({
      id: '66666666-6666-4666-8666-666666666600',
      status: 'accepted',
      owner_phone: '+91 98000 00029',
    });
    mockApiClient.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/owner/properties') {
        return [];
      }
      if (path.startsWith('/owner/dashboard')) {
        return {
          listing_counts: {
            total: 0,
            draft: 0,
            pending_review: 0,
            changes_requested: 0,
            approved: 0,
            rejected: 0,
            suspended: 0,
            archived: 0,
          },
          pending_visit_requests_count: 0,
          enquiries: { supported: false, count: null, label: 'Not available yet' },
          stale_threshold_days: 14,
          needs_attention: {
            pending_visits: [],
            stale_availability: [],
            changes_requested: [],
          },
          properties: [],
          total_properties: 0,
          limit: 20,
          offset: 0,
        };
      }
      if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
        return { items: [accepted], total: 1 };
      }
      if (path === '/visits/66666666-6666-4666-8666-666666666600' && opts?.method === 'PATCH') {
        throw new ApiError('TIMEOUT', 'Timed out', 0);
      }
      return {};
    });

    const Wrapper = createWrapper();
    await render(
      <Wrapper>
        <TenantVisitsScreen />
      </Wrapper>,
    );

    expect(await screen.findByText('Call owner: +91 98000 00029')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel visit' }));
    const cancelBtns = screen.getAllByRole('button', { name: 'Cancel visit' });
    await fireEvent.press(cancelBtns[cancelBtns.length - 1]!);

    await waitFor(() => {
      expect(
        screen.getByText('We couldn’t confirm whether this was saved. Check before trying again.'),
      ).toBeTruthy();
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => {
      expect(screen.queryByText('Call owner: +91 98000 00029')).toBeNull();
    });
  });

  it('B10: executes Owner reject, suggest another time, mark no-show and Tenant confirm new time / I visited', async () => {
    const dueTime = '2020-01-01T05:30:00Z';
    const futureTime = '2099-01-01T05:30:00Z'; // "I visited" is offered once the time has passed
    const vReject = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666611',
        status: 'pending',
        requested_datetime: dueTime,
        effective_scheduled_datetime: dueTime,
        tenant_name: 'Student Reject',
      },
      'owner',
    );
    const vPropose = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666612',
        status: 'pending',
        requested_datetime: '2026-12-25T05:30:00Z',
        effective_scheduled_datetime: '2026-12-25T05:30:00Z',
        tenant_name: 'Student Propose',
      },
      'owner',
    );
    const vNoShow = makeVisit(
      {
        id: '66666666-6666-4666-8666-666666666613',
        status: 'accepted',
        requested_datetime: dueTime,
        effective_scheduled_datetime: dueTime,
        tenant_name: 'Student NoShow',
      },
      'owner',
    );

    const ownerVisitsMap: Record<string, Visit> = {
      [vReject.id]: vReject,
      [vPropose.id]: vPropose,
      [vNoShow.id]: vNoShow,
    };

    mockAuth = {
      status: 'authenticated',
      user: {
        id: OWNER_ID,
        role: 'owner',
        email: 'owner@example.com',
        email_verified: true,
        status: 'active',
      },
      sessionGeneration: 1,
      credentialForUser: () => 'tok-owner',
      refreshSession: mockRefreshSession,
    };

    mockApiClient.mockImplementation(
      async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
        if (path === '/users/me/profile') {
          return {
            account: {
              id: OWNER_ID,
              email: 'owner@example.com',
              role: 'owner',
              status: 'active',
              email_verified: true,
              created_at: '2026-12-21T04:00:00Z',
              owner_application_status: 'approved',
            },
            profile: { full_name: 'Owner One', preferred_areas: [] },
          };
        }
        if (path === '/owner/properties') {
          return [];
        }
        if (path.startsWith('/owner/dashboard')) {
          return {
            listing_counts: {
              total: 0,
              draft: 0,
              pending_review: 0,
              changes_requested: 0,
              approved: 0,
              rejected: 0,
              suspended: 0,
              archived: 0,
            },
            pending_visit_requests_count: 0,
            enquiries: { supported: false, count: null, label: 'Not available yet' },
            stale_threshold_days: 14,
            needs_attention: {
              pending_visits: [],
              stale_availability: [],
              changes_requested: [],
            },
            properties: [],
            total_properties: 0,
            limit: 20,
            offset: 0,
          };
        }
        if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
          const query = new URLSearchParams(path.split('?')[1] ?? '');
          const all = Object.values(ownerVisitsMap);
          const filtered =
            query.get('status') === 'pending' ? all.filter((v) => v.status === 'pending') : all;
          return { items: filtered, total: filtered.length };
        }
        if (path.startsWith('/visits/') && opts?.method === 'PATCH') {
          const id = path.split('/').pop()!;
          const before = ownerVisitsMap[id]!;
          const action = opts.body?.action as string;
          if (action === 'reject') {
            const next = makeVisit(
              {
                ...before,
                status: 'rejected',
                owner_response_note: null,
                events: [
                  ...before.events,
                  {
                    id: EVT_2,
                    actor_id: OWNER_ID,
                    actor_role: 'owner',
                    action: 'reject',
                    from_status: 'pending',
                    to_status: 'rejected',
                    note: null,
                    scheduled_datetime: before.requested_datetime,
                    created_at: '2026-12-21T09:00:00Z',
                  },
                ],
              },
              'owner',
            );
            ownerVisitsMap[id] = next;
            return next;
          }
          if (action === 'propose-new-time') {
            const proposed = opts.body?.proposed_datetime as string;
            const next = makeVisit(
              {
                ...before,
                status: 'reschedule_requested',
                proposed_datetime: proposed,
                effective_scheduled_datetime: proposed,
                owner_response_note: null,
                events: [
                  ...before.events,
                  {
                    id: EVT_2,
                    actor_id: OWNER_ID,
                    actor_role: 'owner',
                    action: 'propose_new_time',
                    from_status: 'pending',
                    to_status: 'reschedule_requested',
                    note: null,
                    scheduled_datetime: proposed,
                    created_at: '2026-12-21T09:00:00Z',
                  },
                ],
              },
              'owner',
            );
            ownerVisitsMap[id] = next;
            return next;
          }
          if (action === 'mark-no-show') {
            const next = makeVisit(
              {
                ...before,
                status: 'no_show',
                events: [
                  ...before.events,
                  {
                    id: EVT_3,
                    actor_id: OWNER_ID,
                    actor_role: 'owner',
                    action: 'mark_no_show',
                    from_status: 'accepted',
                    to_status: 'no_show',
                    note: null,
                    scheduled_datetime: before.requested_datetime,
                    created_at: '2026-12-21T09:00:00Z',
                  },
                ],
              },
              'owner',
            );
            ownerVisitsMap[id] = next;
            return next;
          }
        }
        return {};
      },
    );

    const Wrapper = createWrapper();
    const ownerView = await render(
      <Wrapper>
        <OwnerVisitsScreen />
      </Wrapper>,
    );

    expect(await screen.findByText('Student Reject')).toBeTruthy();

    // 1. Owner reject
    await fireEvent.press(screen.getAllByRole('button', { name: 'Reject' })[0]!);
    expect(await screen.findByText('Reject visit request')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reject visit' }));
    await waitFor(() => expect(screen.getByText('Rejected')).toBeTruthy());

    // 2. Owner suggest another time
    await fireEvent.press(screen.getAllByRole('button', { name: 'Suggest another time' })[0]!);
    expect(await screen.findByText('Suggest another time')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Send new time' }));
    await waitFor(() => expect(screen.getByText('New time suggested')).toBeTruthy());

    // 3. Owner mark no-show
    await fireEvent.press(screen.getByRole('button', { name: 'Mark no-show' }));
    expect(await screen.findByText('Mark as no-show')).toBeTruthy();
    const noShowBtns = screen.getAllByRole('button', { name: 'Mark no-show' });
    await fireEvent.press(noShowBtns[noShowBtns.length - 1]!);
    await waitFor(() => expect(screen.getByText('No-show')).toBeTruthy());

    await ownerView.unmount();
    clearVisitsSessionStore();

    // 4 & 5. Tenant confirm new time & confirm visited (I visited)
    const tReschedule = makeVisit({
      id: '66666666-6666-4666-8666-666666666614',
      status: 'reschedule_requested',
      proposed_datetime: futureTime,
      effective_scheduled_datetime: futureTime,
      owner_phone: null,
      owner_response_note: null,
      events: [
        ...vPropose.events,
        {
          id: EVT_2,
          actor_id: OWNER_ID,
          actor_role: 'owner',
          action: 'propose_new_time',
          from_status: 'pending',
          to_status: 'reschedule_requested',
          note: null,
          scheduled_datetime: futureTime,
          created_at: '2026-12-21T09:00:00Z',
        },
      ],
    });
    const tCompletedDue = makeVisit({
      id: '66666666-6666-4666-8666-666666666615',
      status: 'accepted',
      requested_datetime: dueTime,
      effective_scheduled_datetime: dueTime,
      owner_phone: '+91 98000 00029',
    });
    const tenantVisitsMap: Record<string, Visit> = {
      [tReschedule.id]: tReschedule,
      [tCompletedDue.id]: tCompletedDue,
    };

    mockAuth = {
      status: 'authenticated',
      user: {
        id: TENANT_ID,
        role: 'tenant',
        email: 'tenant@example.com',
        email_verified: true,
        status: 'active',
      },
      sessionGeneration: 1,
      credentialForUser: () => 'tok-tenant',
      refreshSession: mockRefreshSession,
    };

    mockApiClient.mockImplementation(
      async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
        if (path === '/owner/properties') {
          return [];
        }
        if (path.startsWith('/owner/dashboard')) {
          return {
            listing_counts: {
              total: 0,
              draft: 0,
              pending_review: 0,
              changes_requested: 0,
              approved: 0,
              rejected: 0,
              suspended: 0,
              archived: 0,
            },
            pending_visit_requests_count: 0,
            enquiries: { supported: false, count: null, label: 'Not available yet' },
            stale_threshold_days: 14,
            needs_attention: {
              pending_visits: [],
              stale_availability: [],
              changes_requested: [],
            },
            properties: [],
            total_properties: 0,
            limit: 20,
            offset: 0,
          };
        }
        if (path.startsWith('/visits?') && (!opts?.method || opts.method === 'GET')) {
          const all = Object.values(tenantVisitsMap);
          return { items: all, total: all.length };
        }
        if (path.startsWith('/visits/') && opts?.method === 'PATCH') {
          const id = path.split('/').pop()!;
          const before = tenantVisitsMap[id]!;
          const action = opts.body?.action as string;
          if (action === 'confirm-new-time') {
            const next = makeVisit({
              ...before,
              status: 'confirmed',
              owner_phone: '+91 98000 00029',
              events: [
                ...before.events,
                {
                  id: EVT_3,
                  actor_id: TENANT_ID,
                  actor_role: 'tenant',
                  action: 'confirm_new_time',
                  from_status: 'reschedule_requested',
                  to_status: 'confirmed',
                  note: null,
                  scheduled_datetime: before.effective_scheduled_datetime,
                  created_at: '2026-12-21T10:00:00Z',
                },
              ],
            });
            tenantVisitsMap[id] = next;
            return next;
          }
          if (action === 'tenant-confirm-completed') {
            const next = makeVisit({
              ...before,
              status: 'completed',
              tenant_confirmed_completed_at: '2026-12-21T10:05:00Z',
              events: [
                ...before.events,
                {
                  id: EVT_3,
                  actor_id: TENANT_ID,
                  actor_role: 'tenant',
                  action: 'tenant_confirm_completed',
                  from_status: 'accepted',
                  to_status: 'completed',
                  note: null,
                  scheduled_datetime: before.effective_scheduled_datetime,
                  created_at: '2026-12-21T10:05:00Z',
                },
              ],
            });
            tenantVisitsMap[id] = next;
            return next;
          }
        }
        return {};
      },
    );

    const TenantWrapper = createWrapper();
    await render(
      <TenantWrapper>
        <TenantVisitsScreen />
      </TenantWrapper>,
    );

    await fireEvent.press(await screen.findByRole('button', { name: 'Confirm new time' }));
    const confirmNewBtns = screen.getAllByRole('button', { name: 'Confirm new time' });
    await fireEvent.press(confirmNewBtns[confirmNewBtns.length - 1]!);
    await waitFor(() => expect(screen.getByText('Confirmed')).toBeTruthy());

    await fireEvent.press(screen.getByRole('button', { name: 'I visited' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm visited' }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Past' }));
    await waitFor(() => expect(screen.getByText('Saved. Status: Completed.')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Completed')).toBeTruthy());
  });
});

function ActionDialogHarness() {
  const viewer = mockAuth.user
    ? {
        role: mockAuth.user.role === 'owner' ? ('owner' as const) : ('tenant' as const),
        userId: mockAuth.user.id,
      }
    : null;
  const [session, snapshot] = useVisitsSession(viewer, mockAuth.sessionGeneration);
  return (
    <VisitActionDialog
      visible
      visit={makeVisit()}
      action="reject"
      role="owner"
      session={session}
      snapshot={snapshot}
      now={new Date('2026-12-21T04:00:00Z').getTime()}
      onClose={jest.fn()}
      onSubmit={jest.fn(async () => undefined)}
      onCheckStatus={jest.fn(async () => undefined)}
    />
  );
}

describe('visit sheet keyboard avoidance and focused-field reveal', () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    jest.restoreAllMocks();
  });

  it.each([
    ['RequestVisitSheet', () => <RequestSheetHarness />, 'tenant' as const],
    ['VisitActionDialog', () => <ActionDialogHarness />, 'owner' as const],
  ])('%s uses padding on Android and reveals focused fields', async (_name, renderSheet, role) => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    mockAuth.user!.role = role;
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
    const scrollTo = jest
      .spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, 'scrollTo')
      .mockImplementation(() => undefined);
    const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({
      measureLayout: (_view: unknown, done: (...box: number[]) => void) => done(0, 900, 0, 68),
    } as never);

    const Wrapper = createWrapper();
    const ui = await render(<Wrapper>{renderSheet()}</Wrapper>);

    const latest = kavProps.at(-1);
    expect(latest?.behavior).toBe('padding');
    expect(latest?.keyboardVerticalOffset).toBe(0);

    const scroll = screen.getByTestId('sheet-scroll');
    await fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y: 380 } } });
    await fireEvent(scroll, 'layout', { nativeEvent: { layout: { height: 320 } } });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 844, animated: true });

    focused.mockRestore();
    await ui.unmount();
  });

  it('VisitActionDialog measures iOS sheetTop as keyboardVerticalOffset', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    mockAuth.user!.role = 'owner';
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
    const windowHeight = Dimensions.get('window').height;
    const Wrapper = createWrapper();
    const ui = await render(
      <Wrapper>
        <ActionDialogHarness />
      </Wrapper>,
    );

    expect(kavProps.at(-1)?.behavior).toBe('padding');
    await fireEvent(screen.getByTestId('sheet-safe-area'), 'layout', {
      nativeEvent: { layout: { height: windowHeight - 72 } },
    });
    expect(kavProps.at(-1)?.keyboardVerticalOffset).toBe(72);
    await ui.unmount();
  });
});

afterEach(() => {
  clearVisitsSessionStore();
  clearWizardSessionStore();
});
