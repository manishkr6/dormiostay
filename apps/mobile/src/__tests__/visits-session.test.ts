import { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { onlineManager } from '@tanstack/react-query';
import { ApiError } from '../lib/api-client';
import { apiClient } from '../lib/client';
import { refuseOwnerAccess } from '../lib/owner-access';
import { clearWizardSessionStore, getWizardSessionState } from '../lib/owner-wizard-session';
import { getMyProfileApi } from '../lib/profile-api';
import { endSession } from '../lib/session-end';
import {
  allowedIstDates,
  checkVisitTime,
  defaultIstDateAndTime,
  formatIstClockLabel,
  visitTextCount,
  visitTextError,
} from '../lib/visit-form';
import {
  clearVisitsSessionStore,
  getVisitsSession,
  useVisitsSession,
  visibleOwnerPhone,
} from '../lib/visits-session';

jest.mock('../lib/client', () => ({
  apiClient: jest.fn(),
}));

jest.mock('../lib/profile-api', () => ({
  getMyProfileApi: jest.fn(),
}));

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const PROP_ID = '33333333-3333-4333-8333-333333333333';
const VISIT_ID = '44444444-4444-4444-8444-444444444444';
const EVT_1 = '55555555-5555-4555-8555-555555555551';
const EVT_2 = '55555555-5555-4555-8555-555555555552';

function makeVisit(overrides: Record<string, unknown> = {}) {
  const reqTime =
    (overrides.requested_datetime as string | undefined) ?? '2026-12-25T10:30:00.123456Z';
  const createdAt = '2026-12-21T08:00:00.123456Z';
  const status = (overrides.status as string | undefined) ?? 'pending';
  const baseEvents: Array<Record<string, unknown>> = [
    {
      id: EVT_1,
      actor_id: TENANT_ID,
      actor_role: 'tenant',
      action: 'create',
      from_status: null,
      to_status: 'pending',
      note: 'Can I visit?',
      scheduled_datetime: reqTime,
      created_at: createdAt,
    },
  ];
  if (status === 'accepted') {
    baseEvents.push({
      id: EVT_2,
      actor_id: OWNER_ID,
      actor_role: 'owner',
      action: 'accept',
      from_status: 'pending',
      to_status: 'accepted',
      note: 'See you then',
      scheduled_datetime: reqTime,
      created_at: '2026-12-21T09:00:00.000000Z',
    });
  }
  return {
    id: VISIT_ID,
    property_id: PROP_ID,
    property_name: 'Himalayan Haven PG',
    property_slug: 'himalayan-haven-pg',
    room_configuration_id: null,
    room_sharing_type: null,
    tenant_id: TENANT_ID,
    tenant_name: null,
    owner_phone: status === 'accepted' ? '+91 98000 00029' : null,
    requested_datetime: reqTime,
    proposed_datetime: null,
    effective_scheduled_datetime: reqTime,
    message: 'Can I visit?',
    status,
    owner_response_note: status === 'accepted' ? 'See you then' : null,
    tenant_confirmed_completed_at: null,
    created_at: createdAt,
    updated_at: createdAt,
    events: baseEvents,
    ...overrides,
  };
}

describe('visit-form IST helpers', () => {
  it('computes 31 allowed IST dates and validates past/future/30-day boundaries', () => {
    const now = Date.parse('2026-12-21T05:00:00Z'); // 10:30 IST
    const dates = allowedIstDates(now);
    expect(dates).toHaveLength(31);
    expect(dates[0]?.value).toBe('2026-12-21');
    expect(dates[0]?.label).toContain('Today');
    expect(dates[30]?.value).toBe('2027-01-20');

    expect(formatIstClockLabel('18:30')).toBe('6:30 pm IST');
    expect(checkVisitTime('2026-12-21', '10:00', now).timeError).toMatch(/future/i);
    // Exact 30-day boundary: day 30 at 10:30 IST is allowed, 10:45 IST (> 30 days) is rejected.
    expect(checkVisitTime('2027-01-20', '10:30', now).instant).not.toBeNull();
    const past30 = checkVisitTime('2027-01-20', '10:45', now);
    expect(past30.dateError ?? past30.timeError).toMatch(/30 days/i);
    expect(checkVisitTime('2027-01-25', '10:00', now).dateError).toMatch(/30 days/i);
    expect(checkVisitTime('2026-12-22', '18:00', now).instant).toBe(
      Date.parse('2026-12-22T12:30:00Z'),
    );

    // Device timezone offset must not change IST formatting or parsing.
    const prevTz = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      expect(allowedIstDates(now)[0]?.value).toBe('2026-12-21');
      expect(checkVisitTime('2026-12-22', '18:00', now).instant).toBe(
        Date.parse('2026-12-22T12:30:00Z'),
      );
    } finally {
      if (prevTz === undefined) delete process.env.TZ;
      else process.env.TZ = prevTz;
    }

    const def = defaultIstDateAndTime(now);
    expect(checkVisitTime(def.date, def.time, now).instant).not.toBeNull();
    expect(visitTextCount('hi')).toBe('2 / 500 characters');
    expect(visitTextError('a'.repeat(501))).toMatch(/500/);
  });
});

describe('NativeVisitsSession', () => {
  let qc: QueryClient;

  beforeEach(() => {
    jest.resetAllMocks();
    clearVisitsSessionStore();
    clearWizardSessionStore();
    onlineManager.setOnline(true);
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(() => {
    qc.clear();
  });

  it('refuses offline writes without queuing and rolls back definite failures', async () => {
    const session = getVisitsSession({ role: 'tenant', userId: TENANT_ID }, 1);
    const visit = makeVisit();

    jest.mocked(apiClient).mockResolvedValueOnce({ items: [visit], total: 1 });
    await session.readAll(() => 'tok', qc);

    onlineManager.setOnline(false);
    const offlineRes = await session.performAction(() => 'tok', qc, visit as never, 'cancel', {
      action: 'cancel',
    });
    expect(offlineRes).toBeNull();
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.code).toBe('OFFLINE');
    expect(jest.mocked(apiClient)).toHaveBeenCalledTimes(1);

    // Reconnect and perform a fresh read so needsFreshRead clears before testing 409 rollback.
    onlineManager.setOnline(true);
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [visit], total: 1 });
    await session.readAll(() => 'tok', qc);
    expect(jest.mocked(apiClient)).toHaveBeenCalledTimes(2);

    jest
      .mocked(apiClient)
      .mockRejectedValueOnce(new ApiError('INVALID_TRANSITION', 'Cannot cancel right now.', 409));
    const failRes = await session.performAction(() => 'tok', qc, visit as never, 'cancel', {
      action: 'cancel',
    });
    expect(failRes).toBeNull();
    expect(jest.mocked(apiClient)).toHaveBeenCalledTimes(3);
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.code).toBe('INVALID_TRANSITION');
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.locked).toBe(false);
    expect(session.getSnapshot().known[VISIT_ID]?.visit.status).toBe('pending');
  });

  it('locks uncertain writes and settles via checkStatus', async () => {
    const session = getVisitsSession({ role: 'tenant', userId: TENANT_ID }, 1);
    const visit = makeVisit();
    const cancelled = makeVisit({
      status: 'cancelled',
      events: [
        ...visit.events,
        {
          id: EVT_2,
          actor_id: TENANT_ID,
          actor_role: 'tenant',
          action: 'cancel',
          from_status: 'pending',
          to_status: 'cancelled',
          note: null,
          scheduled_datetime: visit.requested_datetime,
          created_at: '2026-12-21T09:00:00.000000Z',
        },
      ],
    });

    jest.mocked(apiClient).mockResolvedValueOnce({ items: [visit], total: 1 });
    await session.readAll(() => 'tok', qc);

    jest.mocked(apiClient).mockRejectedValueOnce(new ApiError('TIMEOUT', 'Timed out', 0));
    await session.performAction(() => 'tok', qc, visit as never, 'cancel', { action: 'cancel' });
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.locked).toBe(true);
    expect(visibleOwnerPhone(visit as never, session.getSnapshot().writes[VISIT_ID])).toBeNull();

    jest.mocked(apiClient).mockResolvedValueOnce({ items: [cancelled], total: 1 });
    await session.checkStatus(() => 'tok', qc, { kind: 'visit', visitId: VISIT_ID });
    expect(session.getSnapshot().writes[VISIT_ID]).toBeUndefined();
    expect(session.getSnapshot().known[VISIT_ID]?.visit.status).toBe('cancelled');
    expect(session.getSnapshot().notices[VISIT_ID]).toContain('Cancelled');
  });

  it('handles OWNER_APPROVAL_REQUIRED refusal and clears Owner visit state + wizard refusal', async () => {
    const session = getVisitsSession({ role: 'owner', userId: OWNER_ID }, 1);
    jest.mocked(getMyProfileApi).mockResolvedValueOnce({
      account: {
        id: OWNER_ID,
        role: 'owner',
        status: 'active',
        email_verified: true,
        owner_application_status: 'approved',
      },
      profile: { full_name: 'Owner' },
    } as never);
    const ownerVisit = makeVisit({ tenant_name: 'Asha', owner_phone: null });
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [ownerVisit], total: 1 });
    await session.readAll(() => 'tok', qc);
    expect(session.getSnapshot().known[VISIT_ID]).toBeTruthy();

    jest
      .mocked(apiClient)
      .mockRejectedValueOnce(new ApiError('OWNER_APPROVAL_REQUIRED', 'Approval required.', 403));
    await session.performAction(() => 'tok', qc, ownerVisit as never, 'accept', {
      action: 'accept',
    });
    expect(session.getSnapshot().refused?.code).toBe('OWNER_APPROVAL_REQUIRED');
    expect(session.getSnapshot().known).toEqual({});
    expect(getWizardSessionState(OWNER_ID, 1).refusedCode).toBe('OWNER_APPROVAL_REQUIRED');
  });

  it('discards all visit data and drafts on endSession and clears announcement on concealment', async () => {
    const session = getVisitsSession({ role: 'tenant', userId: TENANT_ID }, 1);
    const pending = makeVisit();
    const cancelled = makeVisit({
      status: 'cancelled',
      events: [
        ...pending.events,
        {
          id: EVT_2,
          actor_id: TENANT_ID,
          actor_role: 'tenant',
          action: 'cancel',
          from_status: 'pending',
          to_status: 'cancelled',
          note: null,
          scheduled_datetime: pending.requested_datetime,
          created_at: '2026-12-21T09:00:00.000000Z',
        },
      ],
    });

    jest.mocked(apiClient).mockResolvedValueOnce({ items: [pending], total: 1 });
    await session.readAll(() => 'tok', qc);

    jest.mocked(apiClient).mockResolvedValueOnce(cancelled);
    const res = await session.performAction(() => 'tok', qc, pending as never, 'cancel', {
      action: 'cancel',
    });
    expect(res?.status).toBe('cancelled');
    expect(session.getSnapshot().announcement).toContain('Cancelled');

    // Concealing the property clears the announcement.
    jest.mocked(apiClient).mockResolvedValueOnce({
      items: [{ ...cancelled, property_name: null, property_slug: null, events: [] }],
      total: 1,
    });
    await session.readAll(() => 'tok', qc);
    expect(session.getSnapshot().announcement).toBe('');

    session.setDraft(VISIT_ID, { note: 'Keep me until session ends' });
    expect(session.getDraft(VISIT_ID).note).toBe('Keep me until session ends');

    endSession({ interrupted: false, nextUserId: null });
    expect(session.getSnapshot().known).toEqual({});
    expect(session.getSnapshot().drafts).toEqual({});
    expect(session.getSnapshot().announcement).toBe('');
  });

  it('B1: never unlocks uncertain writes on default/automatic reads, failed reads, or incomplete reads', async () => {
    const session = getVisitsSession({ role: 'tenant', userId: TENANT_ID }, 1);
    const visit = makeVisit();
    const cancelled = makeVisit({
      status: 'cancelled',
      events: [
        ...visit.events,
        {
          id: EVT_2,
          actor_id: TENANT_ID,
          actor_role: 'tenant',
          action: 'cancel',
          from_status: 'pending',
          to_status: 'cancelled',
          note: null,
          scheduled_datetime: visit.requested_datetime,
          created_at: '2026-12-21T09:00:00.000000Z',
        },
      ],
    });

    jest.mocked(apiClient).mockResolvedValueOnce({ items: [visit], total: 1 });
    await session.readAll(() => 'tok', qc);

    jest.mocked(apiClient).mockRejectedValueOnce(new ApiError('TIMEOUT', 'Timed out', 0));
    await session.performAction(() => 'tok', qc, visit as never, 'cancel', { action: 'cancel' });
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.locked).toBe(true);

    // Default read (allowUnlock omitted -> false) returning the visit must NOT unlock.
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [visit], total: 1 });
    await session.readAll(() => 'tok', qc);
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.locked).toBe(true);

    // Failed checkStatus must NOT unlock.
    jest.mocked(apiClient).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Down', 0));
    await session.checkStatus(() => 'tok', qc, { kind: 'visit', visitId: VISIT_ID });
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.locked).toBe(true);

    // Incomplete multipage checkStatus (page 2 total changed) must retain the lock even if page 1 included the visit.
    const page1 = Array.from({ length: 100 }, (_, idx) =>
      idx === 0
        ? cancelled
        : makeVisit({ id: `44444444-4444-4444-8444-${String(idx + 10).padStart(12, '0')}` }),
    );
    jest
      .mocked(apiClient)
      .mockResolvedValueOnce({ items: page1, total: 101 })
      .mockResolvedValueOnce({ items: [], total: 100 });
    await session.checkStatus(() => 'tok', qc, { kind: 'visit', visitId: VISIT_ID });
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.locked).toBe(true);
    expect(jest.mocked(apiClient).mock.calls.map((c) => c[0])).toContain(
      '/visits?limit=100&offset=100',
    );

    // Explicit complete checkStatus returning the visit unlocks it.
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [cancelled], total: 1 });
    await session.checkStatus(() => 'tok', qc, { kind: 'visit', visitId: VISIT_ID });
    expect(jest.mocked(apiClient).mock.calls.length).toBe(7);
    expect(session.getSnapshot().writes[VISIT_ID]).toBeUndefined();
    expect(session.getSnapshot().known[VISIT_ID]?.visit.status).toBe('cancelled');
  });

  it('B1: retains request uncertainty lock when checkStatus encounters an incomplete 2-page scan', async () => {
    const session = getVisitsSession({ role: 'tenant', userId: TENANT_ID }, 1);
    const created = makeVisit({
      id: VISIT_ID,
      requested_datetime: '2026-12-25T10:30:00.000000Z',
    });

    jest.mocked(apiClient).mockRejectedValueOnce(new ApiError('TIMEOUT', 'Timed out', 0));
    await session.sendRequest(() => 'tok', qc, PROP_ID, {
      property_id: PROP_ID,
      room_configuration_id: null,
      requested_datetime: '2026-12-25T10:30:00.000Z',
      message: 'Can I visit?',
    });
    expect(session.getSnapshot().requests[PROP_ID]?.problem?.locked).toBe(true);
    expect(session.getSnapshot().requests[PROP_ID]?.sentId).toBeNull();

    // Page 1 (100 items, total=101) contains the matching visit, but page 2 reports total=100 -> incomplete.
    const page1 = Array.from({ length: 100 }, (_, idx) =>
      idx === 0
        ? created
        : makeVisit({ id: `44444444-4444-4444-8444-${String(idx + 10).padStart(12, '0')}` }),
    );
    jest
      .mocked(apiClient)
      .mockResolvedValueOnce({ items: page1, total: 101 })
      .mockResolvedValueOnce({ items: [], total: 100 });
    await session.checkStatus(() => 'tok', qc, { kind: 'request', propertyId: PROP_ID });
    expect(jest.mocked(apiClient).mock.calls.map((c) => c[0])).toContain(
      '/visits?limit=100&offset=100',
    );
    expect(session.getSnapshot().requests[PROP_ID]?.problem?.locked).toBe(true);
    expect(session.getSnapshot().requests[PROP_ID]?.sentId).toBeNull();

    // Complete checkStatus resolves and settles the request receipt.
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [created], total: 1 });
    await session.checkStatus(() => 'tok', qc, { kind: 'request', propertyId: PROP_ID });
    expect(session.getSnapshot().requests[PROP_ID]?.problem).toBeNull();
    expect(session.getSnapshot().requests[PROP_ID]?.sentId).toBe(VISIT_ID);
  });

  it('B2 & B3: suppresses phone while locked, keeps phone on definite rollback, and blocks pre-offline reads from clearing needsFreshRead', async () => {
    const session = getVisitsSession({ role: 'tenant', userId: TENANT_ID }, 1);
    const accepted = makeVisit({ status: 'accepted' });

    jest.mocked(apiClient).mockResolvedValueOnce({ items: [accepted], total: 1 });
    await session.readAll(() => 'tok', qc);

    // B2: uncertain/locked write suppresses owner phone.
    jest.mocked(apiClient).mockRejectedValueOnce(new ApiError('TIMEOUT', 'Timed out', 0));
    await session.performAction(() => 'tok', qc, accepted as never, 'cancel', { action: 'cancel' });
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.locked).toBe(true);
    expect(visibleOwnerPhone(accepted as never, session.getSnapshot().writes[VISIT_ID])).toBeNull();

    // Recover via explicit checkStatus; phone is restored.
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [accepted], total: 1 });
    await session.checkStatus(() => 'tok', qc, { kind: 'visit', visitId: VISIT_ID });
    expect(visibleOwnerPhone(accepted as never, session.getSnapshot().writes[VISIT_ID])).toBe(
      '+91 98000 00029',
    );

    // Start a pre-offline readAll and hold it in flight.
    let resolvePreOffline!: (val: unknown) => void;
    jest.mocked(apiClient).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePreOffline = resolve;
        }),
    );
    const preOfflineRead = session.readAll(() => 'tok', qc);

    // Go offline and refuse both performAction and sendRequest.
    onlineManager.setOnline(false);
    await session.performAction(() => 'tok', qc, accepted as never, 'cancel', { action: 'cancel' });
    expect(session.getSnapshot().needsFreshRead).toBe(true);
    expect(visibleOwnerPhone(accepted as never, session.getSnapshot().writes[VISIT_ID])).toBe(
      '+91 98000 00029',
    );

    const PROP_2 = '33333333-3333-4333-8333-333333333334';
    await session.sendRequest(() => 'tok', qc, PROP_2, {
      property_id: PROP_2,
      room_configuration_id: null,
      requested_datetime: '2026-12-26T10:30:00.000Z',
      message: null,
    });
    expect(session.getSnapshot().requests[PROP_2]?.problem?.code).toBe('OFFLINE');

    // Reconnect: pre-offline in-flight read resolves, but MUST NOT clear needsFreshRead.
    onlineManager.setOnline(true);
    resolvePreOffline({ items: [accepted], total: 1 });
    await preOfflineRead;
    expect(session.getSnapshot().needsFreshRead).toBe(true);

    // Both performAction and sendRequest remain blocked with REFRESH_REQUIRED.
    const blockedAction = await session.performAction(
      () => 'tok',
      qc,
      accepted as never,
      'cancel',
      {
        action: 'cancel',
      },
    );
    expect(blockedAction).toBeNull();
    expect(session.getSnapshot().writes[VISIT_ID]?.problem?.code).toBe('REFRESH_REQUIRED');

    const blockedReq = await session.sendRequest(() => 'tok', qc, PROP_2, {
      property_id: PROP_2,
      room_configuration_id: null,
      requested_datetime: '2026-12-26T10:30:00.000Z',
      message: null,
    });
    expect(blockedReq).toBeNull();
    expect(session.getSnapshot().requests[PROP_2]?.problem?.code).toBe('REFRESH_REQUIRED');

    // Failed refresh preserves needsFreshRead.
    jest.mocked(apiClient).mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Still down', 0));
    await expect(session.readAll(() => 'tok', qc)).rejects.toThrow();
    expect(session.getSnapshot().needsFreshRead).toBe(true);

    // Fresh post-reconnect read unlocks writes.
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [accepted], total: 1 });
    await session.readAll(() => 'tok', qc);
    expect(session.getSnapshot().needsFreshRead).toBe(false);
  });

  it('B4: allows a second legitimate visit request after the first visit becomes terminal', async () => {
    const session = getVisitsSession({ role: 'tenant', userId: TENANT_ID }, 1);
    const req1 = makeVisit({
      id: VISIT_ID,
      requested_datetime: '2026-12-25T10:30:00.000000Z',
    });
    const cancelled = makeVisit({
      id: VISIT_ID,
      status: 'cancelled',
      requested_datetime: '2026-12-25T10:30:00.000000Z',
      events: [
        ...req1.events,
        {
          id: EVT_2,
          actor_id: TENANT_ID,
          actor_role: 'tenant',
          action: 'cancel',
          from_status: 'pending',
          to_status: 'cancelled',
          note: null,
          scheduled_datetime: '2026-12-25T10:30:00.000000Z',
          created_at: '2026-12-21T09:00:00.000000Z',
        },
      ],
    });
    const VISIT_2 = '44444444-4444-4444-8444-444444444445';
    const req2 = makeVisit({
      id: VISIT_2,
      requested_datetime: '2026-12-26T10:30:00.000000Z',
    });

    jest.mocked(apiClient).mockResolvedValueOnce(req1);
    const first = await session.sendRequest(() => 'tok', qc, PROP_ID, {
      property_id: PROP_ID,
      room_configuration_id: null,
      requested_datetime: '2026-12-25T10:30:00.000Z',
      message: 'Can I visit?',
    });
    expect(first?.id).toBe(VISIT_ID);

    jest.mocked(apiClient).mockResolvedValueOnce(cancelled);
    await session.performAction(() => 'tok', qc, req1 as never, 'cancel', { action: 'cancel' });
    expect(session.getSnapshot().requests[PROP_ID]).toBeUndefined();

    jest.mocked(apiClient).mockResolvedValueOnce(req2);
    const second = await session.sendRequest(() => 'tok', qc, PROP_ID, {
      property_id: PROP_ID,
      room_configuration_id: null,
      requested_datetime: '2026-12-26T10:30:00.000Z',
      message: 'Can I visit?',
    });
    expect(second?.id).toBe(VISIT_2);
  });

  it('B6 & B8: discards delayed responses after Owner refusal and propagates concealment across cached visits', async () => {
    // B8: tenant concealment propagation across all cached visits on the same property.
    const tenantSession = getVisitsSession({ role: 'tenant', userId: TENANT_ID }, 1);
    const t1 = makeVisit({ id: VISIT_ID });
    const t2 = makeVisit({
      id: '44444444-4444-4444-8444-444444444449',
      status: 'accepted',
    });
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [t1, t2], total: 2 });
    await tenantSession.readAll(() => 'tok', qc);
    jest.mocked(apiClient).mockResolvedValueOnce({
      items: [{ ...t1, property_name: null, property_slug: null, events: [] }],
      total: 1,
    });
    await tenantSession.readAll(() => 'tok', qc);
    expect(tenantSession.getSnapshot().known[t2.id]?.visit.property_name).toBeNull();
    clearVisitsSessionStore();

    // B6: delayed Owner action response arriving after refuseOwnerAccess is discarded.
    const session = getVisitsSession({ role: 'owner', userId: OWNER_ID }, 1);
    const v1 = makeVisit({ id: VISIT_ID, tenant_name: 'Asha', owner_phone: null });

    jest.mocked(getMyProfileApi).mockResolvedValue({
      account: {
        id: OWNER_ID,
        role: 'owner',
        status: 'active',
        email_verified: true,
        owner_application_status: 'approved',
      },
      profile: { full_name: 'Owner' },
    } as never);
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [v1], total: 1 });
    await session.readAll(() => 'tok', qc);

    // Delayed action response arriving after refuseOwnerAccess is discarded.
    let resolveDelayed!: (val: unknown) => void;
    jest.mocked(apiClient).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDelayed = resolve;
        }),
    );
    const pendingAction = session.performAction(() => 'tok', qc, v1 as never, 'accept', {
      action: 'accept',
    });
    refuseOwnerAccess(
      { client: qc, ownerId: OWNER_ID, sessionGeneration: 1 },
      'Denied',
      'FORBIDDEN',
    );
    expect(session.getSnapshot().known).toEqual({});

    const validAccepted = makeVisit({
      id: VISIT_ID,
      status: 'accepted',
      tenant_name: 'Asha',
      owner_phone: null,
      owner_response_note: null,
      events: [
        ...v1.events,
        {
          id: EVT_2,
          actor_id: OWNER_ID,
          actor_role: 'owner',
          action: 'accept',
          from_status: 'pending',
          to_status: 'accepted',
          note: null,
          scheduled_datetime: v1.requested_datetime,
          created_at: '2026-12-21T09:00:00Z',
        },
      ],
    });
    validAccepted.owner_phone = null;
    resolveDelayed(validAccepted);
    expect(await pendingAction).toBeNull();
    expect(session.getSnapshot().known).toEqual({});
  });

  it('B10: rejects microsecond-only mismatches, contradictory history roles, and malformed responses in isolation', async () => {
    const ownerProfile = {
      account: {
        id: OWNER_ID,
        role: 'owner',
        status: 'active',
        email_verified: true,
        owner_application_status: 'approved',
      },
      profile: { full_name: 'Owner' },
    };

    // 1. Microsecond-only mismatch (1 microsecond difference) on proposed_datetime is rejected.
    jest.mocked(getMyProfileApi).mockResolvedValue(ownerProfile as never);
    const s1 = getVisitsSession({ role: 'owner', userId: OWNER_ID }, 1);
    const p1 = makeVisit({ tenant_name: 'Asha', owner_phone: null });
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [p1], total: 1 });
    await s1.readAll(() => 'tok', qc);
    const microMismatch = makeVisit({
      status: 'reschedule_requested',
      proposed_datetime: '2026-12-26T10:30:00.000001Z',
      effective_scheduled_datetime: '2026-12-26T10:30:00.000001Z',
      tenant_name: 'Asha',
      owner_phone: null,
      owner_response_note: null,
      events: [
        ...p1.events,
        {
          id: EVT_2,
          actor_id: OWNER_ID,
          actor_role: 'owner',
          action: 'propose_new_time',
          from_status: 'pending',
          to_status: 'reschedule_requested',
          note: null,
          scheduled_datetime: '2026-12-26T10:30:00.000001Z',
          created_at: '2026-12-21T09:00:00Z',
        },
      ],
    });
    jest.mocked(apiClient).mockResolvedValueOnce(microMismatch);
    await s1.performAction(() => 'tok', qc, p1 as never, 'propose-new-time', {
      action: 'propose-new-time',
      proposed_datetime: '2026-12-26T10:30:00.000Z',
    });
    expect(jest.mocked(apiClient)).toHaveBeenCalledTimes(2);
    expect(s1.getSnapshot().writes[VISIT_ID]?.problem?.code).toBe('INVALID_RESPONSE');
    clearVisitsSessionStore();

    // 2. Contradictory history actor_role is rejected.
    const s2 = getVisitsSession({ role: 'owner', userId: OWNER_ID }, 2);
    const p2 = makeVisit({ tenant_name: 'Asha', owner_phone: null });
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [p2], total: 1 });
    await s2.readAll(() => 'tok', qc);
    const badRole = makeVisit({
      status: 'rejected',
      tenant_name: 'Asha',
      owner_phone: null,
      owner_response_note: null,
      events: [
        ...p2.events,
        {
          id: EVT_2,
          actor_id: TENANT_ID,
          actor_role: 'tenant',
          action: 'reject',
          from_status: 'pending',
          to_status: 'rejected',
          note: null,
          scheduled_datetime: p2.requested_datetime,
          created_at: '2026-12-21T09:00:00Z',
        },
      ],
    });
    jest.mocked(apiClient).mockResolvedValueOnce(badRole);
    await s2.performAction(() => 'tok', qc, p2 as never, 'reject', { action: 'reject' });
    expect(jest.mocked(apiClient)).toHaveBeenCalledTimes(4);
    expect(s2.getSnapshot().writes[VISIT_ID]?.problem?.code).toBe('INVALID_RESPONSE');
    clearVisitsSessionStore();

    // 3. Malformed response payload is rejected.
    const s3 = getVisitsSession({ role: 'owner', userId: OWNER_ID }, 3);
    const p3 = makeVisit({ tenant_name: 'Asha', owner_phone: null });
    jest.mocked(apiClient).mockResolvedValueOnce({ items: [p3], total: 1 });
    await s3.readAll(() => 'tok', qc);
    jest.mocked(apiClient).mockResolvedValueOnce({ unexpected: true });
    await s3.performAction(() => 'tok', qc, p3 as never, 'reject', { action: 'reject' });
    expect(jest.mocked(apiClient)).toHaveBeenCalledTimes(6);
    expect(s3.getSnapshot().writes[VISIT_ID]?.problem?.code).toBe('INVALID_RESPONSE');
  });
});

describe('Replacing the session while React renders (T-44M, D9)', () => {
  const profile = {
    account: {
      id: OWNER_ID,
      role: 'owner',
      status: 'active',
      email_verified: true,
      owner_application_status: 'approved',
    },
    profile: { full_name: 'Owner' },
  };
  const owner = { role: 'owner', userId: OWNER_ID } as const;
  let qc: QueryClient;
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    clearVisitsSessionStore();
    jest.mocked(apiClient).mockReset();
    jest
      .mocked(getMyProfileApi)
      .mockReset()
      .mockResolvedValue(profile as never);
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    consoleError = jest.spyOn(console, 'error');
  });
  afterEach(() => {
    consoleError.mockRestore();
    clearVisitsSessionStore();
    qc.clear();
  });

  it('clears the old session without notifying, ignores its late reply, and keeps the new one live', async () => {
    const first = getVisitsSession(owner, 1);
    jest
      .mocked(apiClient)
      .mockResolvedValueOnce({ items: [makeVisit({ tenant_name: 'Asha' })], total: 1 });
    await first.readAll(() => 'tok', qc);
    expect(Object.keys(first.getSnapshot().known)).toEqual([VISIT_ID]);

    let answer!: (value: unknown) => void;
    jest.mocked(apiClient).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const late = first.readAll(() => 'tok', qc);
    await waitFor(() => expect(apiClient).toHaveBeenCalledTimes(2));

    const onFirst = jest.fn();
    first.subscribe(onFirst);
    const second = getVisitsSession(owner, 2);
    expect(second).not.toBe(first);
    expect(first.getSnapshot().known).toEqual({});

    answer({ items: [makeVisit({ tenant_name: 'Asha' })], total: 1 });
    await expect(late).rejects.toThrow('Request cancelled');
    expect(first.getSnapshot().known).toEqual({});
    expect(onFirst).not.toHaveBeenCalled();

    const onSecond = jest.fn();
    second.subscribe(onSecond);
    second.closeDialog();
    expect(onSecond).toHaveBeenCalledTimes(1);
    // Sign-out does not happen during render, so it still tells every reader.
    endSession({ interrupted: false, nextUserId: null });
    expect(onSecond).toHaveBeenCalledTimes(2);
  });

  it('moves every mounted reader to the new account with no update during render', async () => {
    const seen: string[][] = [];
    const { rerender, unmount } = await renderHook(
      ({ userId, generation }: { userId: string; generation: number }) => {
        const [a, snapshotA] = useVisitsSession({ role: 'owner', userId }, generation);
        const [b, snapshotB] = useVisitsSession({ role: 'owner', userId }, generation);
        seen.push([...Object.keys(snapshotA.known), ...Object.keys(snapshotB.known)]);
        return { a, b, snapshotA, snapshotB };
      },
      { initialProps: { userId: OWNER_ID, generation: 1 } },
    );
    const first = getVisitsSession(owner, 1);
    jest
      .mocked(apiClient)
      .mockResolvedValueOnce({ items: [makeVisit({ tenant_name: 'Asha' })], total: 1 });
    await act(async () => {
      await first.readAll(() => 'tok', qc);
    });
    expect(seen.at(-1)).toEqual([VISIT_ID, VISIT_ID]);

    seen.length = 0;
    await rerender({ userId: TENANT_ID, generation: 2 });
    expect(seen.every((ids) => ids.length === 0)).toBe(true);
    // The readers now follow the new session.
    const renders = seen.length;
    const second = getVisitsSession({ role: 'owner', userId: TENANT_ID }, 2);
    expect(second).not.toBe(first);
    await act(async () => second.openDialog(VISIT_ID, 'accept'));
    expect(seen.length).toBeGreaterThan(renders);
    await unmount();
    expect(consoleError).not.toHaveBeenCalled();
  });
});
