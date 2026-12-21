import { afterEach, describe, expect, it } from 'vitest';
import {
  canVisitReach,
  couldVisitFollow,
  formatVisitTime,
  isSameInstant,
  istToInstant,
  istDateInput,
  istTimeInput,
  normalizeVisitText,
  parseVisit,
  VISIT_STATUSES,
  visitActionTarget,
  visitActions,
  visitDateBounds,
  visitTimeProblem,
  withoutListingDetails,
  type Visit,
  type VisitAction,
  type VisitEvent,
  type VisitRole,
  type VisitStatus,
} from '../../../visits';
import { OWNER, PHONE, TENANT, TENANT_2, uuid, VisitServer } from '../test-utils/visit-harness';
import { checkVisitTime, visitTextError } from './visit-form';

// Copied by hand from the accepted T-29 matrix, not derived from the code under test.
const LEGAL: Record<VisitRole, Record<VisitStatus, Partial<Record<VisitAction, VisitStatus>>>> = {
  tenant: {
    pending: { cancel: 'cancelled' },
    reschedule_requested: { 'confirm-new-time': 'confirmed', cancel: 'cancelled' },
    accepted: { 'tenant-confirm-completed': 'completed', cancel: 'cancelled' },
    confirmed: { 'tenant-confirm-completed': 'completed', cancel: 'cancelled' },
    rejected: {},
    completed: {},
    cancelled: {},
    no_show: {},
  },
  owner: {
    pending: {
      accept: 'accepted',
      reject: 'rejected',
      'propose-new-time': 'reschedule_requested',
    },
    reschedule_requested: {},
    accepted: { 'mark-no-show': 'no_show', cancel: 'cancelled' },
    confirmed: { 'mark-no-show': 'no_show', cancel: 'cancelled' },
    rejected: {},
    completed: {},
    cancelled: {},
    no_show: {},
  },
};
const ACTIONS: VisitAction[] = [
  'cancel',
  'accept',
  'reject',
  'propose-new-time',
  'confirm-new-time',
  'tenant-confirm-completed',
  'mark-no-show',
];

describe('visit state machine', () => {
  it.each(['tenant', 'owner'] as const)('offers the %s exactly the accepted actions', (role) => {
    for (const status of VISIT_STATUSES) {
      const legal = LEGAL[role][status];
      expect(visitActions(role, status).sort(), status).toEqual(Object.keys(legal).sort());
      for (const action of ACTIONS)
        expect(visitActionTarget(role, action, status), `${status} ${action}`).toBe(
          legal[action] ?? null,
        );
    }
  });

  it('never moves backwards, and keeps final statuses distinct', () => {
    const final: VisitStatus[] = ['rejected', 'completed', 'cancelled', 'no_show'];
    for (const a of final) for (const b of VISIT_STATUSES) expect(canVisitReach(a, b)).toBe(false);
    for (const status of VISIT_STATUSES) expect(canVisitReach(status, 'pending')).toBe(false);
    expect(canVisitReach('pending', 'completed')).toBe(true);
    expect(canVisitReach('accepted', 'confirmed')).toBe(false);
    expect(canVisitReach('accepted', 'rejected')).toBe(false);
    expect(canVisitReach('reschedule_requested', 'accepted')).toBe(false);
  });
});

describe('India Standard Time', () => {
  const original = process.env.TZ;
  afterEach(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  it.each([
    ['Asia/Kolkata', -330],
    ['America/Los_Angeles', 480],
    ['Pacific/Kiritimati', -840],
    ['UTC', 0],
  ])('reads and shows the same time on a device in %s', (zone, offset) => {
    process.env.TZ = zone;
    expect(new Date('2026-12-20T00:00:00Z').getTimezoneOffset()).toBe(offset);
    const instant = istToInstant('2026-11-14', '18:00')!;
    expect(new Date(instant).toISOString()).toBe('2026-11-14T12:30:00.000Z');
    expect(formatVisitTime('2026-11-14T12:30:00Z', instant)).toBe('Sat, 14 Nov, 6:00 pm IST');
    // Either side of IST midnight, which is still the previous day in UTC.
    expect(new Date(istToInstant('2026-11-15', '00:00')!).toISOString()).toBe(
      '2026-11-14T18:30:00.000Z',
    );
    expect(formatVisitTime('2026-11-14T18:29:00+00:00', instant)).toBe('Sat, 14 Nov, 11:59 pm IST');
    expect(formatVisitTime('2026-11-14T18:30:00Z', instant)).toBe('Sun, 15 Nov, 12:00 am IST');
    expect(istDateInput(Date.parse('2026-12-31T18:30:00Z'))).toBe('2027-01-01');
    expect(istTimeInput(Date.parse('2026-12-31T18:30:00Z'))).toBe('00:00');
  });

  it('adds the year only when it is not the current IST year', () => {
    const now = Date.parse('2026-12-31T18:00:00Z');
    expect(formatVisitTime('2026-12-31T18:30:00Z', now)).toBe('Fri, 1 Jan 2027, 12:00 am IST');
  });

  it('refuses dates and times that do not exist', () => {
    for (const [date, time] of [
      ['2026-02-31', '10:00'],
      ['2026-13-01', '10:00'],
      ['2026-11-14', '24:00'],
      ['', '10:00'],
      ['2026-11-14', ''],
    ] as const)
      expect(istToInstant(date, time)).toBeNull();
  });

  it('allows any future time up to exactly 30 days, at any hour', () => {
    const now = Date.parse('2026-12-20T06:30:00Z'); // 12:00 IST
    expect(visitTimeProblem(now, now)).toBe('past');
    expect(visitTimeProblem(now + 1, now)).toBeNull();
    expect(visitTimeProblem(now + 30 * 86_400_000, now)).toBeNull();
    expect(visitTimeProblem(now + 30 * 86_400_000 + 1, now)).toBe('too_far');
    expect(visitDateBounds(now)).toEqual({ min: '2026-12-20', max: '2027-01-19' });
    expect(checkVisitTime('2027-01-19', '12:00', now).instant).not.toBeNull();
    expect(checkVisitTime('2027-01-19', '12:01', now).dateError).toMatch(/30 days/);
    expect(checkVisitTime('2026-12-20', '12:00', now).timeError).toMatch(/future/);
    expect(checkVisitTime('2026-12-21', '03:15', now).instant).not.toBeNull();
    expect(checkVisitTime('', '', now)).toMatchObject({
      dateError: 'Choose a date.',
      timeError: 'Choose a time.',
    });
  });
});

describe('visit text', () => {
  it('trims, drops unsafe characters and counts characters like the API', () => {
    expect(normalizeVisitText('  hello\u0000\n there \u0085 ')).toBe('hello\n there');
    expect(normalizeVisitText(' \n ')).toBeNull();
    expect(visitTextError('🏠'.repeat(500))).toBeUndefined();
    expect(visitTextError(`${'a'.repeat(501)}`)).toMatch(/500/);
  });
});

describe('visit answers', () => {
  const tenant = { role: 'tenant', userId: TENANT.id } as const;
  const owner = { role: 'owner', userId: OWNER.id } as const;
  const server = new VisitServer();
  const raw = (status: string, extra: Record<string, unknown> = {}) => ({
    ...server.view(server.add(status)),
    ...extra,
  });

  it.each(VISIT_STATUSES)('accepts a valid %s visit', (status) => {
    expect(parseVisit(raw(status), tenant)?.status).toBe(status);
  });

  it.each([
    ['an unknown status', 'pending', { status: 'archived' }],
    ['a malformed id', 'pending', { id: 'visit-1' }],
    ['a time without a zone', 'pending', { requested_datetime: '2026-12-25T10:00:00' }],
    ['another tenant', 'pending', { tenant_id: TENANT_2.id }],
    ['a tenant name shown to a tenant', 'pending', { tenant_name: 'Asha' }],
    ['a phone before agreement', 'pending', { owner_phone: PHONE }],
    ['a phone after cancelling', 'cancelled', { owner_phone: PHONE }],
    [
      'a phone for a hidden listing',
      'accepted',
      { property_name: null, property_slug: null, owner_phone: PHONE },
    ],
    ['a name without its link', 'pending', { property_slug: null }],
    ['a suggestion without a time', 'reschedule_requested', { proposed_datetime: null }],
    ['a completion nobody confirmed', 'completed', { tenant_confirmed_completed_at: null }],
    [
      'a different effective time',
      'pending',
      { effective_scheduled_datetime: '2030-01-01T00:00:00Z' },
    ],
    ['a history of another status', 'accepted', { events: raw('pending').events }],
    ['no history field', 'pending', { events: undefined }],
  ])('refuses %s', (_label, status, change) => {
    expect(parseVisit(raw(status), tenant)).not.toBeNull();
    expect(parseVisit(raw(status, change), tenant)).toBeNull();
  });

  it('never gives an owner a phone number, and drops unknown fields', () => {
    const asOwner = { ...raw('accepted'), owner_phone: null, tenant_name: 'Asha' };
    expect(parseVisit({ ...asOwner, tenant_phone: PHONE }, owner)).not.toHaveProperty(
      'tenant_phone',
    );
    expect(parseVisit({ ...asOwner, owner_phone: PHONE }, owner)).toBeNull();
  });

  it('compares identifiers in one form', () => {
    const value = raw('pending');
    const upper = { ...value, id: String(value.id).toUpperCase() };
    const a = parseVisit(value, tenant)!;
    expect(couldVisitFollow(a, parseVisit(upper, tenant)!)).toBe(true);
    expect(couldVisitFollow(a, { ...a, message: 'other' })).toBe(false);
  });
});

describe('complete visit history', () => {
  const server = new VisitServer();
  const tenant = { role: 'tenant', userId: TENANT.id } as const;
  const owner = { role: 'owner', userId: OWNER.id } as const;
  type Raw = Record<string, unknown>;
  type Step = [role: string, action: string, to: string, note?: string];
  const ACCEPT: Step = ['owner', 'accept', 'accepted', 'Ring the bell'];
  const PROPOSE: Step = ['owner', 'propose_new_time', 'reschedule_requested'];
  const CONFIRM: Step = ['tenant', 'confirm_new_time', 'confirmed'];
  const COMPLETE: Step = ['tenant', 'tenant_confirm_completed', 'completed'];
  const NO_SHOW: Step = ['owner', 'mark_no_show', 'no_show'];
  const CANCEL: Step = ['tenant', 'cancel', 'cancelled', 'Plans changed'];
  const OWNER_CANCEL: Step = ['owner', 'cancel', 'cancelled', 'Room taken'];
  function build(steps: Step[]): Raw {
    server.user = TENANT;
    const visit = server.add('pending', { message: 'Hello' });
    if (steps.includes(PROPOSE)) visit.proposed_datetime = '2027-01-02T03:04:05.000006Z';
    for (const [role, action, to, note] of steps) server.move(visit, role, action, to, note);
    return server.view(visit);
  }
  const asOwner = (raw: Raw): Raw => ({ ...raw, tenant_name: 'Asha', owner_phone: null });
  const events = (raw: Raw) => raw.events as Raw[];
  const edit = (index: number, change: Raw) => (raw: Raw) => ({
    ...raw,
    events: events(raw).map((event, i) => (i === index ? { ...event, ...change } : event)),
  });
  const extra = (raw: Raw, change: Raw) => ({
    ...raw,
    events: [...events(raw), { ...events(raw).at(-1), id: uuid(6, 9_999), ...change }],
  });

  // Every path the T-29 trigger allows.
  const PATHS: Step[][] = [
    [],
    [['owner', 'reject', 'rejected', 'Full']],
    [CANCEL],
    [ACCEPT],
    [ACCEPT, COMPLETE],
    [ACCEPT, NO_SHOW],
    [ACCEPT, CANCEL],
    [ACCEPT, OWNER_CANCEL],
    [PROPOSE],
    [PROPOSE, CANCEL],
    [PROPOSE, CONFIRM],
    [PROPOSE, CONFIRM, COMPLETE],
    [PROPOSE, CONFIRM, NO_SHOW],
    [PROPOSE, CONFIRM, CANCEL],
    [PROPOSE, CONFIRM, OWNER_CANCEL],
  ];
  it.each(
    PATHS.map(
      (path) => [['create', ...path.map(([role, a]) => `${role} ${a}`)].join(' → '), path] as const,
    ),
  )('accepts %s in any order, for both people', (_name, path) => {
    const raw = build(path);
    const reversed = { ...raw, events: [...events(raw)].reverse() };
    for (const value of [raw, reversed]) {
      expect(parseVisit(value, tenant)?.events).toHaveLength(path.length + 1);
      expect(parseVisit(asOwner(value), owner)).not.toBeNull();
    }
  });

  const rescheduled = [PROPOSE, CONFIRM];
  it.each<[string, Step[], (raw: Raw) => Raw]>([
    ['no events at all', [ACCEPT], (raw) => ({ ...raw, events: [] })],
    ['no creation', [ACCEPT], (raw) => ({ ...raw, events: events(raw).slice(1) })],
    ['a second creation', [], (raw) => extra(raw, {})],
    ['the same step twice', [ACCEPT], (raw) => extra(raw, {})],
    [
      'a missing step',
      rescheduled,
      (raw) => ({ ...raw, events: [events(raw)[0], events(raw)[2]] }),
    ],
    ['a missing last step', [ACCEPT], (raw) => ({ ...raw, events: events(raw).slice(0, 1) })],
    [
      'a step after the current status',
      [ACCEPT],
      (raw) =>
        extra(raw, { action: 'mark_no_show', from_status: 'accepted', to_status: 'no_show' }),
    ],
    [
      'two answers to one request',
      [ACCEPT],
      (raw) => extra(raw, { action: 'reject', to_status: 'rejected' }),
    ],
    [
      'a step out of a final status',
      [CANCEL],
      (raw) => extra(raw, { from_status: 'cancelled', to_status: 'cancelled' }),
    ],
    [
      'a step that is not connected to the rest',
      [ACCEPT],
      (raw) =>
        extra(raw, {
          actor_role: 'tenant',
          actor_id: TENANT.id,
          action: 'confirm_new_time',
          from_status: 'reschedule_requested',
          to_status: 'confirmed',
        }),
    ],
    ['an unknown action', [ACCEPT], edit(1, { action: 'approve' })],
    ['an action named like an object method', [ACCEPT], edit(1, { action: 'constructor' })],
    ['an action of another step', [ACCEPT], edit(1, { action: 'reject' })],
    ['an action in the request spelling', rescheduled, edit(1, { action: 'propose-new-time' })],
    [
      'an acceptance by the student',
      [ACCEPT],
      edit(1, { actor_role: 'tenant', actor_id: TENANT.id }),
    ],
    [
      'a pending request cancelled by the owner',
      [CANCEL],
      edit(1, { actor_role: 'owner', actor_id: OWNER.id }),
    ],
    ['an admin actor', [ACCEPT], edit(1, { actor_role: 'admin' })],
    ['a creation by someone else', [], edit(0, { actor_id: TENANT_2.id })],
    ['a creation by the owner', [], edit(0, { actor_role: 'owner', actor_id: OWNER.id })],
    ['a creation with another action', [], edit(0, { action: 'accept' })],
    ['a student step by another student', [CANCEL], edit(1, { actor_id: TENANT_2.id })],
    ['an owner step by the student’s account', [ACCEPT], edit(1, { actor_id: TENANT.id })],
    ['two different owners', [PROPOSE, CONFIRM, OWNER_CANCEL], edit(3, { actor_id: uuid(2, 9) })],
    ['a creation note that is not the message', [], edit(0, { note: 'Other' })],
    ['an owner note the visit does not have', [ACCEPT], edit(1, { note: 'Other' })],
    [
      'an owner note no step recorded',
      [PROPOSE],
      (raw) => ({ ...raw, owner_response_note: 'Other' }),
    ],
    ['a repeated event id', [ACCEPT], (raw) => edit(1, { id: events(raw)[0]!.id })(raw)],
    ['a creation by the student as an owner', [], edit(0, { actor_role: 'owner' })],
    ['a creation time other than the visit’s', [], edit(0, { created_at: '2026-01-01T00:00:00Z' })],
    [
      'a creation straight into a later status',
      [ACCEPT, CANCEL],
      (raw) => ({
        ...raw,
        owner_response_note: null,
        events: [
          { ...events(raw)[0], to_status: 'accepted' },
          { ...events(raw)[2], from_status: 'accepted' },
        ],
      }),
    ],
    ['no scheduled time', [ACCEPT], edit(1, { scheduled_datetime: null })],
    ['another scheduled time', [ACCEPT], edit(1, { scheduled_datetime: '2030-01-01T00:00:00Z' })],
    [
      'a scheduled time one microsecond off',
      rescheduled,
      edit(2, { scheduled_datetime: '2027-01-02T03:04:05.000007Z' }),
    ],
    [
      'the suggested time before it was suggested',
      rescheduled,
      edit(0, { scheduled_datetime: '2027-01-02T03:04:05.000006Z' }),
    ],
    [
      'a suggested time without a suggestion',
      [ACCEPT, CANCEL],
      (raw) => ({
        ...raw,
        proposed_datetime: '2027-01-02T03:04:05Z',
        effective_scheduled_datetime: '2027-01-02T03:04:05Z',
      }),
    ],
    [
      'history of a hidden stay',
      [ACCEPT],
      (raw) => ({ ...raw, property_name: null, property_slug: null, owner_phone: null }),
    ],
  ])('refuses %s', (_name, path, change) => {
    const raw = build(path);
    expect(parseVisit(raw, tenant)).not.toBeNull();
    expect(parseVisit(change(raw), tenant)).toBeNull();
  });

  it('accepts a hidden stay from a student only, and an owner step only by that owner', () => {
    const raw = build([ACCEPT]);
    const hidden = {
      ...raw,
      property_name: null,
      property_slug: null,
      owner_phone: null,
      events: [],
    };
    expect(parseVisit(hidden, tenant)).not.toBeNull();
    expect(parseVisit({ ...hidden, tenant_name: 'Asha' }, owner)).toBeNull();
    expect(parseVisit(asOwner(raw), { role: 'owner', userId: uuid(2, 9) })).toBeNull();
  });

  describe('compared with an earlier answer', () => {
    const read = (steps: Step[]) => parseVisit(build(steps), tenant)!;
    const hide = withoutListingDetails;
    const at = (visit: Visit, index: number, change: Partial<VisitEvent>): Visit => ({
      ...visit,
      events: visit.events.map((event, i) => (i === index ? { ...event, ...change } : event)),
    });

    it.each<[string, Partial<VisitEvent>]>([
      ['id', { id: uuid(6, 9_999) }],
      ['actor', { actor_id: uuid(2, 9) }],
      ['actor role', { actor_role: 'owner' }],
      ['action', { action: 'reject' }],
      ['earlier status', { from_status: 'pending' }],
      ['later status', { to_status: 'completed' }],
      ['note', { note: 'Other' }],
      ['missing note', { note: null }],
      ['scheduled time', { scheduled_datetime: '2030-01-01T00:00:00Z' }],
      ['missing scheduled time', { scheduled_datetime: null }],
      ['event time', { created_at: '2030-01-01T00:00:00Z' }],
    ])('refuses another %s for a recorded event', (_name, change) => {
      const visit = read([ACCEPT, CANCEL]);
      expect(couldVisitFollow(visit, visit)).toBe(true);
      expect(couldVisitFollow(visit, at(visit, 2, change))).toBe(false);
    });

    it('refuses more or fewer events for the same status', () => {
      const visit = read([ACCEPT]);
      const longer = { ...visit, events: [...visit.events, visit.events[1]!] };
      expect(couldVisitFollow(visit, longer)).toBe(false);
      expect(couldVisitFollow(longer, visit)).toBe(false);
    });

    it.each<[string, Step[], Partial<Visit>]>([
      [
        'a time suggested after acceptance',
        [ACCEPT],
        { proposed_datetime: '2030-01-01T00:00:00Z', status: 'cancelled' },
      ],
      ['another suggested time', [PROPOSE], { proposed_datetime: '2027-01-02T03:04:05.000007Z' }],
      ['another note for the same status', [ACCEPT], { owner_response_note: 'Other' }],
      ['a removed note', [ACCEPT], { owner_response_note: null, status: 'cancelled' }],
      [
        'a note changed by the student',
        [ACCEPT],
        {
          owner_response_note: 'Other',
          status: 'completed',
          tenant_confirmed_completed_at: '2030-01-01T00:00:00Z',
        },
      ],
    ])('refuses %s while the stay is hidden', (_name, steps, after) => {
      const visit = hide(read(steps));
      expect(couldVisitFollow(visit, visit)).toBe(true);
      expect(couldVisitFollow(visit, { ...visit, ...after })).toBe(false);
    });

    it('needs every status seen while hidden in a history shown later', () => {
      const accepted = { ...hide(read([ACCEPT])), owner_response_note: null };
      const facts = { ...accepted, status: 'cancelled' } as const;
      const note = ['owner', 'accept', 'accepted'] as Step;
      const through = { ...facts, events: read([note, CANCEL]).events };
      const around = { ...facts, events: read([CANCEL]).events };
      expect(couldVisitFollow(accepted, through)).toBe(true);
      expect(couldVisitFollow(accepted, around)).toBe(false);
    });

    it('refuses an owner note on a hidden request nobody has answered', () => {
      const raw = { ...build([]), ...hide(read([])) };
      expect(parseVisit(raw, tenant)).not.toBeNull();
      expect(parseVisit({ ...raw, owner_response_note: 'Other' }, tenant)).toBeNull();
    });
  });

  it('does not expect event times to be in order, as the trigger does not promise it', () => {
    expect(
      parseVisit(edit(1, { created_at: '2020-01-01T00:00:00Z' })(build([ACCEPT])), tenant),
    ).not.toBeNull();
  });
});

describe('timestamps', () => {
  it.each([
    ['2027-01-02T03:04:05.123456Z', '2027-01-02T08:34:05.123456+05:30'],
    ['2027-01-02T03:04:05.120000Z', '2027-01-02T03:04:05.12Z'],
    ['2027-01-02T03:04:05Z', '2027-01-02T03:04:05.000000+00:00'],
    ['2027-01-02T03:04Z', '2027-01-01T20:04:00-07:00'],
  ])('reads %s and %s as the same instant', (a, b) => {
    expect(isSameInstant(a, b)).toBe(true);
  });
  it.each([
    ['2027-01-02T03:04:05.123456Z', '2027-01-02T03:04:05.123457Z'],
    ['2027-01-02T03:04:05.999999Z', '2027-01-02T03:04:06Z'],
    ['2027-01-02T03:04:05.123456Z', '2027-01-02T03:04:05.123456+05:30'],
    ['2027-01-02T03:04:05.000001Z', '2027-01-02T03:04:05.1Z'],
  ])('keeps %s and %s apart', (a, b) => {
    expect(isSameInstant(a, b)).toBe(false);
  });
  it.each([
    '2027-02-31T00:00:00Z',
    '2027-13-01T00:00:00Z',
    '2027-01-01T24:00:00Z',
    '2027-01-01T10:60:00Z',
    '2027-01-01T10:00:00+24:00',
    '2027-01-01T10:00:00',
    '2027-01-01',
    '',
    null,
    0,
  ])('refuses %s as a timestamp', (value) => {
    const server = new VisitServer();
    const raw = server.view(server.add('pending'));
    const viewer = { role: 'tenant', userId: TENANT.id } as const;
    expect(parseVisit(raw, viewer)).not.toBeNull();
    expect(parseVisit({ ...raw, updated_at: value }, viewer)).toBeNull();
  });
});
