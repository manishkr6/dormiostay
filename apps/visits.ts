// Platform-neutral visit rules for the T-29 API, written for Web (T-30) and reusable by Native
// Mobile (T-30M). Pure functions and constants only: no DOM, React, network or storage access.
// The server decides every permission and due time; these rules only shape what a client offers
// and reject answers that contradict the contract.
import { isValidPropertySlug } from './property-detail';

export const VISIT_STATUSES = [
  'pending',
  'accepted',
  'rejected',
  'reschedule_requested',
  'confirmed',
  'completed',
  'cancelled',
  'no_show',
] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export type VisitRole = 'tenant' | 'owner';
export type VisitAction =
  | 'cancel'
  | 'accept'
  | 'reject'
  | 'propose-new-time'
  | 'confirm-new-time'
  | 'tenant-confirm-completed'
  | 'mark-no-show';
export type VisitSharingType = 'single' | 'double' | 'triple' | 'four';

export const VISIT_STATUS_LABELS: Record<VisitStatus, string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  rejected: 'Rejected',
  reschedule_requested: 'New time suggested',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};
export const VISIT_SHARING_LABELS: Record<VisitSharingType, string> = {
  single: 'Single sharing',
  double: 'Double sharing',
  triple: 'Triple sharing',
  four: 'Four sharing',
};

/** Message and note limit, counted in characters (code points) like the API. */
export const VISIT_TEXT_LIMIT = 500;
export const VISIT_MAX_ADVANCE_DAYS = 30;
export const VISIT_PAGE_MAX = 100;
/** The API refuses a larger `offset`. */
export const VISIT_MAX_OFFSET = 5000;

export interface VisitEvent {
  id: string;
  actor_id: string;
  actor_role: 'tenant' | 'owner' | 'admin' | 'system';
  action: string;
  from_status: VisitStatus | null;
  to_status: VisitStatus;
  note: string | null;
  scheduled_datetime: string | null;
  created_at: string;
}

export interface Visit {
  id: string;
  property_id: string;
  /** Null, with the slug, room type and phone, while the listing is hidden from the caller. */
  property_name: string | null;
  property_slug: string | null;
  room_configuration_id: string | null;
  room_sharing_type: VisitSharingType | null;
  tenant_id: string;
  tenant_name: string | null;
  owner_phone: string | null;
  requested_datetime: string;
  proposed_datetime: string | null;
  effective_scheduled_datetime: string;
  message: string | null;
  status: VisitStatus;
  owner_response_note: string | null;
  tenant_confirmed_completed_at: string | null;
  created_at: string;
  updated_at: string;
  /** Empty means "history not available": every visit has at least one event. */
  events: VisitEvent[];
}

// ---------------------------------------------------------------------------------------------
// State machine (T-29)
// ---------------------------------------------------------------------------------------------

interface Transition {
  from: readonly VisitStatus[];
  to: VisitStatus;
  /** Only at or after the effective scheduled time. */
  whenDue?: true;
}

const TRANSITIONS: Record<VisitRole, Partial<Record<VisitAction, Transition>>> = {
  tenant: {
    'confirm-new-time': { from: ['reschedule_requested'], to: 'confirmed' },
    'tenant-confirm-completed': {
      from: ['accepted', 'confirmed'],
      to: 'completed',
      whenDue: true,
    },
    cancel: { from: ['pending', 'reschedule_requested', 'accepted', 'confirmed'], to: 'cancelled' },
  },
  owner: {
    accept: { from: ['pending'], to: 'accepted' },
    'propose-new-time': { from: ['pending'], to: 'reschedule_requested' },
    reject: { from: ['pending'], to: 'rejected' },
    'mark-no-show': { from: ['accepted', 'confirmed'], to: 'no_show', whenDue: true },
    cancel: { from: ['accepted', 'confirmed'], to: 'cancelled' },
  },
};

const NEXT: Record<VisitStatus, readonly VisitStatus[]> = {
  pending: ['accepted', 'rejected', 'reschedule_requested', 'cancelled'],
  reschedule_requested: ['confirmed', 'cancelled'],
  accepted: ['completed', 'cancelled', 'no_show'],
  confirmed: ['completed', 'cancelled', 'no_show'],
  rejected: [],
  completed: [],
  cancelled: [],
  no_show: [],
};

/** Statuses that count towards "one active visit per tenant and property". */
export function isActiveVisitStatus(status: VisitStatus): boolean {
  return NEXT[status].length > 0;
}

/** Actions the role may take in this status, whether or not the visit is due yet. */
export function visitActions(role: VisitRole, status: VisitStatus): VisitAction[] {
  return (Object.entries(TRANSITIONS[role]) as [VisitAction, Transition][])
    .filter(([, transition]) => transition.from.includes(status))
    .map(([action]) => action);
}

export function visitActionTarget(
  role: VisitRole,
  action: VisitAction,
  status: VisitStatus,
): VisitStatus | null {
  const transition = TRANSITIONS[role][action];
  return transition?.from.includes(status) ? transition.to : null;
}

export function visitActionNeedsDueTime(role: VisitRole, action: VisitAction): boolean {
  return TRANSITIONS[role][action]?.whenDue === true;
}

export function isVisitDue(visit: Visit, now: number): boolean {
  return Date.parse(visit.effective_scheduled_datetime) <= now;
}

/** Whether a visit in `from` can later be in `to` (one or more steps). */
export function canVisitReach(from: VisitStatus, to: VisitStatus): boolean {
  return NEXT[from].some((next) => next === to || canVisitReach(next, to));
}

/** Statuses in which the API may disclose the owner's phone to the requesting tenant (D5). */
export function revealsOwnerPhone(status: VisitStatus): boolean {
  return status === 'accepted' || status === 'confirmed' || status === 'completed';
}

/** The visit as it looks while its listing cannot be confirmed as visible to the caller. */
export function withoutListingDetails(visit: Visit): Visit {
  return {
    ...visit,
    property_name: null,
    property_slug: null,
    room_sharing_type: null,
    owner_phone: null,
    events: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

/** Trimmed text without control characters PostgreSQL or the API would refuse or trim. */
export function normalizeVisitText(value: string): string | null {
  const cleaned = Array.from(value)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      const control = code < 32 || (code >= 127 && code < 160);
      const loneSurrogate = code >= 0xd800 && code <= 0xdfff;
      return (!control || char === '\n' || char === '\r' || char === '\t') && !loneSurrogate;
    })
    .join('')
    .trim();
  return cleaned || null;
}

export function visitTextLength(value: string): number {
  return Array.from(normalizeVisitText(value) ?? '').length;
}

// ---------------------------------------------------------------------------------------------
// India Standard Time. IST is UTC+05:30 all year, so wall-clock values are plain arithmetic and
// never depend on the device's own time zone.
// ---------------------------------------------------------------------------------------------

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const istClock = (instant: number) => new Date(instant + IST_OFFSET_MS);

/** `YYYY-MM-DD` in IST. */
export function istDateInput(instant: number): string {
  return istClock(instant).toISOString().slice(0, 10);
}

/** `HH:MM` (24-hour) in IST. */
export function istTimeInput(instant: number): string {
  return istClock(instant).toISOString().slice(11, 16);
}

/** "Sat, 14 Nov, 6:00 pm IST"; the year is added when it is not the current IST year. */
export function formatVisitTime(iso: string, now: number = Date.now()): string {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) return 'Time not available';
  const at = istClock(instant);
  const hours = at.getUTCHours();
  const year = at.getUTCFullYear();
  const date = `${WEEKDAYS[at.getUTCDay()]}, ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
  const time = `${hours % 12 || 12}:${String(at.getUTCMinutes()).padStart(2, '0')} ${hours < 12 ? 'am' : 'pm'}`;
  return `${date}${year === istClock(now).getUTCFullYear() ? '' : ` ${year}`}, ${time} IST`;
}

/** The instant of an IST wall-clock date and time, or null when it is not a real one. */
export function istToInstant(date: string, time: string): number | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const clock = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!day || !clock) return null;
  const wall = Date.UTC(
    Number(day[1]),
    Number(day[2]) - 1,
    Number(day[3]),
    Number(clock[1]),
    Number(clock[2]),
  );
  // Rejects dates such as 31 February, which Date.UTC would roll over.
  if (new Date(wall).toISOString().slice(0, 10) !== date) return null;
  return wall - IST_OFFSET_MS;
}

/** First and last IST dates that can contain an allowed visit time. */
export function visitDateBounds(now: number): { min: string; max: string } {
  return { min: istDateInput(now), max: istDateInput(now + VISIT_MAX_ADVANCE_DAYS * DAY_MS) };
}

/** Why this time would be refused, or null. Same limits as the API: future, within 30 days. */
export function visitTimeProblem(instant: number, now: number): 'past' | 'too_far' | null {
  if (instant <= now) return 'past';
  return instant > now + VISIT_MAX_ADVANCE_DAYS * DAY_MS ? 'too_far' : null;
}

// ---------------------------------------------------------------------------------------------
// Strict response reading. An answer is used as a whole or not at all.
// ---------------------------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TIMESTAMP_RE =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/;
const ACTOR_ROLES = ['tenant', 'owner', 'admin', 'system'];
const SHARING_TYPES = ['single', 'double', 'triple', 'four'];

class UnusableVisit extends Error {}
const refuse = (): never => {
  throw new UnusableVisit();
};

/** The one form used to compare identifiers. */
export function canonicalVisitId(value: unknown): string | null {
  const id = typeof value === 'string' ? value.toLowerCase() : '';
  return UUID_RE.test(id) ? id : null;
}
const id = (value: unknown): string => canonicalVisitId(value) ?? refuse();
const timestamp = (value: unknown): string =>
  typeof value === 'string' && instantKey(value) !== null ? value : refuse();
const oneOf = <T extends string>(value: unknown, allowed: readonly string[]): T =>
  typeof value === 'string' && allowed.includes(value) ? (value as T) : refuse();
const text = (value: unknown): string => (typeof value === 'string' ? value : refuse());
const orNull = <T>(value: unknown, read: (value: unknown) => T): T | null =>
  value === null ? null : read(value);

/**
 * The exact instant in one comparable form, or null for an unreal date or time. `Date` keeps only
 * milliseconds while the database keeps microseconds, so the fraction is compared as written.
 */
function instantKey(value: string): string | null {
  const [, minute, second = '00', fraction = '', zone] = TIMESTAMP_RE.exec(value) ?? [];
  if (minute === undefined || zone === undefined) return null;
  const wall = `${minute}:${second}`;
  const asUtc = Date.parse(`${wall}Z`);
  // A date such as 31 February is either refused or rolled over.
  if (Number.isNaN(asUtc) || new Date(asUtc).toISOString().slice(0, 19) !== wall) return null;
  const whole = Date.parse(wall + zone);
  return Number.isNaN(whole) ? null : `${whole}.${fraction.replace(/0+$/, '')}`;
}

/** Whether two timestamps are the same instant, to the last digit and in any time zone. */
export function isSameInstant(a: string, b: string): boolean {
  const key = instantKey(a);
  return key !== null && key === instantKey(b);
}

function readEvent(value: unknown): VisitEvent {
  if (typeof value !== 'object' || value === null) return refuse();
  const raw = value as Record<string, unknown>;
  return {
    id: id(raw.id),
    actor_id: id(raw.actor_id),
    actor_role: oneOf(raw.actor_role, ACTOR_ROLES),
    action: text(raw.action),
    from_status: orNull(raw.from_status, (v) => oneOf<VisitStatus>(v, VISIT_STATUSES)),
    to_status: oneOf(raw.to_status, VISIT_STATUSES),
    note: orNull(raw.note, text),
    scheduled_datetime: orNull(raw.scheduled_datetime, timestamp),
    created_at: timestamp(raw.created_at),
  };
}

/**
 * One visit as this viewer is allowed to see it, or null when the answer is malformed, belongs
 * to someone else, contradicts itself or discloses a contact the contract does not allow.
 */
export function parseVisit(
  value: unknown,
  viewer: { role: VisitRole; userId: string },
): Visit | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  try {
    const visit: Visit = {
      id: id(raw.id),
      property_id: id(raw.property_id),
      property_name: orNull(raw.property_name, text),
      property_slug: orNull(raw.property_slug, (v) => (isValidPropertySlug(v) ? v : refuse())),
      room_configuration_id: orNull(raw.room_configuration_id, id),
      room_sharing_type: orNull(raw.room_sharing_type, (v) =>
        oneOf<VisitSharingType>(v, SHARING_TYPES),
      ),
      tenant_id: id(raw.tenant_id),
      tenant_name: orNull(raw.tenant_name, text),
      owner_phone: orNull(raw.owner_phone, text),
      requested_datetime: timestamp(raw.requested_datetime),
      proposed_datetime: orNull(raw.proposed_datetime, timestamp),
      effective_scheduled_datetime: timestamp(raw.effective_scheduled_datetime),
      message: orNull(raw.message, text),
      status: oneOf(raw.status, VISIT_STATUSES),
      owner_response_note: orNull(raw.owner_response_note, text),
      tenant_confirmed_completed_at: orNull(raw.tenant_confirmed_completed_at, timestamp),
      created_at: timestamp(raw.created_at),
      updated_at: timestamp(raw.updated_at),
      events: Array.isArray(raw.events) ? raw.events.map(readEvent) : refuse(),
    };
    return isConsistent(visit, viewer) ? visit : null;
  } catch (error) {
    if (error instanceof UnusableVisit) return null;
    throw error;
  }
}

function isConsistent(visit: Visit, viewer: { role: VisitRole; userId: string }): boolean {
  const { status, proposed_datetime: proposed } = visit;
  const hidden = visit.property_name === null;
  if (hidden !== (visit.property_slug === null)) return false;
  if (hidden && (visit.room_sharing_type !== null || visit.owner_phone !== null)) return false;
  if (visit.room_configuration_id === null && visit.room_sharing_type !== null) return false;
  if (!isSameInstant(visit.effective_scheduled_datetime, proposed ?? visit.requested_datetime))
    return false;
  // The owner can suggest a time only from `pending`, so its presence follows from the status.
  if ((status === 'reschedule_requested' || status === 'confirmed') && proposed === null)
    return false;
  if (['pending', 'accepted', 'rejected'].includes(status) && proposed !== null) return false;
  if ((status === 'completed') !== (visit.tenant_confirmed_completed_at !== null)) return false;
  if (status === 'pending' && visit.owner_response_note !== null) return false;
  // Only a tenant can lose sight of a listing, and its history goes with it.
  if (hidden ? viewer.role === 'owner' || visit.events.length > 0 : !hasWholeHistory(visit, viewer))
    return false;
  if (viewer.role === 'owner') return visit.owner_phone === null;
  return (
    visit.tenant_id === canonicalVisitId(viewer.userId) &&
    visit.tenant_name === null &&
    (visit.owner_phone === null || revealsOwnerPhone(status))
  );
}

/** The recorded steps from creation on, by status and not by time; null when they do not connect. */
function historyPath(events: readonly VisitEvent[]): VisitEvent[] | null {
  const path: VisitEvent[] = [];
  for (let from: VisitStatus | null = null; path.length < events.length;) {
    const next = events.filter((event) => event.from_status === from);
    if (next.length !== 1) return null;
    path.push(next[0]!);
    from = next[0]!.to_status;
  }
  return path;
}

/**
 * Whether the history is the one the database records for this visit: one creation, then one event
 * for each status change, made by the person who may make it, up to the current status. Event
 * times are not expected to be in order, as they are taken before the visit row is locked.
 */
function hasWholeHistory(visit: Visit, viewer: { role: VisitRole; userId: string }): boolean {
  const path = historyPath(visit.events);
  const [creation, ...steps] = path ?? [];
  if (!creation || new Set(visit.events.map((event) => event.id)).size !== visit.events.length)
    return false;
  if (
    creation.actor_role !== 'tenant' ||
    creation.actor_id !== visit.tenant_id ||
    creation.action !== 'create' ||
    creation.to_status !== 'pending' ||
    creation.note !== visit.message ||
    !isScheduledAt(creation, visit.requested_datetime) ||
    !isSameInstant(creation.created_at, visit.created_at)
  )
    return false;

  let status: VisitStatus = 'pending';
  let scheduled = visit.requested_datetime;
  let proposed = false;
  let ownerNote: string | null = null;
  let ownerId = viewer.role === 'owner' ? canonicalVisitId(viewer.userId) : null;
  for (const event of steps) {
    const { actor_role: role } = event;
    if (role !== 'tenant' && role !== 'owner') return false;
    const from = status;
    const action = visitActions(role, from).find(
      (name) => name.replaceAll('-', '_') === event.action,
    );
    if (!action || visitActionTarget(role, action, from) !== event.to_status) return false;
    if (role === 'tenant') {
      if (event.actor_id !== visit.tenant_id) return false;
    } else {
      ownerId ??= event.actor_id;
      if (event.actor_id !== ownerId || ownerId === visit.tenant_id) return false;
      ownerNote = event.note ?? ownerNote;
    }
    if (action === 'propose-new-time') {
      if (visit.proposed_datetime === null) return false;
      proposed = true;
      scheduled = visit.proposed_datetime;
    }
    if (!isScheduledAt(event, scheduled)) return false;
    status = event.to_status;
  }
  return (
    status === visit.status &&
    proposed === (visit.proposed_datetime !== null) &&
    ownerNote === visit.owner_response_note
  );
}

function isScheduledAt(event: VisitEvent, time: string): boolean {
  return event.scheduled_datetime !== null && isSameInstant(event.scheduled_datetime, time);
}

/**
 * Whether the history in `visit` passed through the status and owner note of `earlier`, an answer
 * given while the tenant could not see the listing.
 */
function passedThrough(visit: Visit, earlier: Visit): boolean {
  let note: string | null = null;
  for (const event of historyPath(visit.events) ?? []) {
    if (event.actor_role === 'owner') note = event.note ?? note;
    if (event.to_status === earlier.status) return note === earlier.owner_response_note;
  }
  return false;
}

/** Facts no transition may change. The database can clear a room reference, never set one. */
function keepsVisitFacts(earlier: Visit, later: Visit): boolean {
  return (
    earlier.id === later.id &&
    earlier.property_id === later.property_id &&
    earlier.tenant_id === later.tenant_id &&
    earlier.message === later.message &&
    isSameInstant(earlier.requested_datetime, later.requested_datetime) &&
    isSameInstant(earlier.created_at, later.created_at) &&
    (later.room_configuration_id === null ||
      later.room_configuration_id === earlier.room_configuration_id)
  );
}

/** Recorded events are never changed. Identifiers were read in one form; times are instants. */
function isSameVisitEvent(a: VisitEvent, b: VisitEvent): boolean {
  return (
    a.id === b.id &&
    a.actor_id === b.actor_id &&
    a.actor_role === b.actor_role &&
    a.action === b.action &&
    a.from_status === b.from_status &&
    a.to_status === b.to_status &&
    a.note === b.note &&
    (a.scheduled_datetime === null || b.scheduled_datetime === null
      ? a.scheduled_datetime === b.scheduled_datetime
      : isSameInstant(a.scheduled_datetime, b.scheduled_datetime)) &&
    isSameInstant(a.created_at, b.created_at)
  );
}

/**
 * Whether `later` can be a later state of the visit in `earlier`, or the same one. Every
 * comparison of two answers uses this rule, in the direction or directions their order allows.
 *
 * A time is suggested once, and only from `pending`. An owner note is never removed and changes
 * only with a step the owner takes. Each status change adds one event, so equal statuses have
 * equal histories; history is empty when the caller may not see it.
 */
export function couldVisitFollow(earlier: Visit, later: Visit): boolean {
  if (!keepsVisitFacts(earlier, later)) return false;
  const sameStatus = earlier.status === later.status;
  if (!sameStatus && !canVisitReach(earlier.status, later.status)) return false;

  const { proposed_datetime: before } = earlier;
  const { proposed_datetime: after } = later;
  if (before === null ? after !== null && earlier.status !== 'pending' : after === null)
    return false;
  if (before !== null && after !== null && !isSameInstant(before, after)) return false;

  if (
    earlier.owner_response_note !== later.owner_response_note &&
    (sameStatus ||
      later.owner_response_note === null ||
      // From any status but `pending`, only the tenant's own steps lead here.
      (earlier.status !== 'pending' && ['confirmed', 'completed'].includes(later.status)))
  )
    return false;
  const [doneEarlier, doneLater] = [earlier, later].map((v) => v.tenant_confirmed_completed_at);
  if (doneEarlier && doneLater && !isSameInstant(doneEarlier, doneLater)) return false;

  if (later.events.length === 0) return true;
  if (earlier.events.length === 0) return passedThrough(later, earlier);
  return (
    (!sameStatus || earlier.events.length === later.events.length) &&
    earlier.events.every((event) => later.events.some((other) => isSameVisitEvent(event, other)))
  );
}
