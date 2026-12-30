// T-30 client of the accepted T-29 visit API. Every answer is checked before anyone uses it.
import { ApiError, apiClient } from './api-client';
import {
  canonicalVisitId,
  couldVisitFollow,
  isSameInstant,
  parseVisit,
  type Visit,
  type VisitAction,
  type VisitRole,
  type VisitStatus,
} from '../../../visits';

export interface VisitViewer {
  role: VisitRole;
  userId: string;
}

export interface VisitCreatePayload {
  property_id: string;
  room_configuration_id: string | null;
  /** ISO 8601 UTC instant. */
  requested_datetime: string;
  message: string | null;
}

export interface VisitActionPayload {
  action: VisitAction;
  proposed_datetime?: string;
  note?: string;
}

export interface VisitPage {
  items: Visit[];
  total: number;
}

const unusable = () =>
  new ApiError(0, 'INVALID_RESPONSE', 'We could not read the visit information from the server.');

/** Prefix of every cached visit read of one account. */
export function visitsScopeKey(userId: string) {
  return ['visits', userId] as const;
}
export function allVisitsQueryKey(userId: string) {
  return [...visitsScopeKey(userId), 'all'] as const;
}
export function pendingVisitsQueryKey(userId: string) {
  return [...visitsScopeKey(userId), 'pending'] as const;
}
export function visitHistoryQueryKey(userId: string) {
  return [...visitsScopeKey(userId), 'history'] as const;
}

export function visitCountsQueryKey(userId: string) {
  return [...visitsScopeKey(userId), 'counts'] as const;
}

/** How many visits have each of `statuses`, read from the totals without loading the visits. */
export async function countVisits(
  viewer: VisitViewer,
  statuses: readonly VisitStatus[],
  signal?: AbortSignal,
): Promise<Partial<Record<VisitStatus, number>>> {
  const totals = await Promise.all(
    statuses.map(async (status) => {
      const { total } = await listVisits(viewer, { status, limit: 1, offset: 0 }, signal);
      return [status, total] as const;
    }),
  );
  return Object.fromEntries(totals) as Partial<Record<VisitStatus, number>>;
}

export async function listVisits(
  viewer: VisitViewer,
  params: { status?: VisitStatus; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<VisitPage> {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  query.set('limit', String(params.limit));
  query.set('offset', String(params.offset));
  const data = await apiClient<unknown>(`/visits?${query.toString()}`, signal ? { signal } : {});
  const raw = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const { total } = raw;
  if (!Array.isArray(raw.items) || typeof total !== 'number' || !Number.isInteger(total))
    throw unusable();
  // One snapshot: the page must hold exactly what its own total says is there.
  if (total < 0 || raw.items.length !== Math.max(0, Math.min(params.limit, total - params.offset)))
    throw unusable();
  const items = raw.items.map((item) => {
    const visit = parseVisit(item, viewer);
    if (!visit || (params.status && visit.status !== params.status)) throw unusable();
    return visit;
  });
  if (new Set(items.map((visit) => visit.id)).size !== items.length) throw unusable();
  return { items, total };
}

/** Sent once and never retried. The answer must describe exactly the visit that was requested. */
export async function createVisit(
  viewer: VisitViewer,
  payload: VisitCreatePayload,
): Promise<Visit> {
  const visit = parseVisit(
    await apiClient<unknown>('/visits', { method: 'POST', body: payload }),
    viewer,
  );
  if (!visit || !matchesRequest(visit, payload) || visit.status !== 'pending') throw unusable();
  return visit;
}

/** `later`: the visit was read afterwards, so its room reference may have been cleared. */
export function matchesRequest(visit: Visit, payload: VisitCreatePayload, later = false): boolean {
  return (
    visit.property_id === canonicalVisitId(payload.property_id) &&
    ((later && visit.room_configuration_id === null) ||
      visit.room_configuration_id ===
        (payload.room_configuration_id && canonicalVisitId(payload.room_configuration_id))) &&
    visit.message === payload.message &&
    isSameInstant(visit.requested_datetime, payload.requested_datetime)
  );
}

/** Sent once and never retried. `target` is the only status this action can lead to. */
export async function sendVisitAction(
  viewer: VisitViewer,
  before: Visit,
  target: VisitStatus,
  payload: VisitActionPayload,
): Promise<Visit> {
  const visit = parseVisit(
    await apiClient<unknown>(`/visits/${encodeURIComponent(before.id)}`, {
      method: 'PATCH',
      body: payload,
    }),
    viewer,
  );
  if (!visit || !couldVisitFollow(before, visit) || visit.status !== target) throw unusable();
  // The last step is this one: made by this person, with the note that was sent.
  const step = visit.events.find((event) => event.to_status === target);
  if (step && (step.actor_role !== viewer.role || step.note !== (payload.note ?? null)))
    throw unusable();
  // A tenant may cancel a request the owner has answered since it was last read; only then can
  // the answer hold a suggested time or a note this client has not seen.
  if (viewer.role === 'tenant' && before.status === 'pending') return visit;
  const proposed = payload.proposed_datetime ?? before.proposed_datetime;
  const sameTime =
    proposed === null
      ? visit.proposed_datetime === null
      : visit.proposed_datetime !== null && isSameInstant(visit.proposed_datetime, proposed);
  const note = (viewer.role === 'owner' && payload.note) || before.owner_response_note;
  if (!sameTime || visit.owner_response_note !== note) throw unusable();
  return visit;
}
