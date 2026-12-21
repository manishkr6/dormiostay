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
import { ApiError } from './api-client';
import { apiClient } from './client';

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
  new ApiError('INVALID_RESPONSE', 'We could not read the visit information from the server.', 0);

/** Prefix of every cached visit read of one account. */
export function visitsScopeKey(userId: string, sessionGeneration: number) {
  return ['visits', userId, sessionGeneration] as const;
}
export function allVisitsQueryKey(userId: string, sessionGeneration: number) {
  return [...visitsScopeKey(userId, sessionGeneration), 'all'] as const;
}
export function pendingVisitsQueryKey(userId: string, sessionGeneration: number) {
  return [...visitsScopeKey(userId, sessionGeneration), 'pending'] as const;
}
export function visitHistoryQueryKey(userId: string, sessionGeneration: number) {
  return [...visitsScopeKey(userId, sessionGeneration), 'history'] as const;
}

export async function listVisits(
  bearer: string,
  viewer: VisitViewer,
  params: { status?: VisitStatus; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<VisitPage> {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  query.set('limit', String(params.limit));
  query.set('offset', String(params.offset));
  const data = await apiClient<unknown>(
    `/visits?${query.toString()}`,
    signal ? { bearer, signal } : { bearer },
  );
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
  bearer: string,
  viewer: VisitViewer,
  payload: VisitCreatePayload,
): Promise<Visit> {
  const visit = parseVisit(
    await apiClient<unknown>('/visits', { bearer, method: 'POST', body: payload }),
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
  bearer: string,
  viewer: VisitViewer,
  before: Visit,
  target: VisitStatus,
  payload: VisitActionPayload,
): Promise<Visit> {
  const visit = parseVisit(
    await apiClient<unknown>(`/visits/${encodeURIComponent(before.id)}`, {
      bearer,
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
