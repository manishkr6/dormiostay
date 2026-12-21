import { onlineManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import {
  canVisitReach,
  canonicalVisitId,
  couldVisitFollow,
  isActiveVisitStatus,
  isSameInstant,
  normalizeVisitText,
  revealsOwnerPhone,
  VISIT_MAX_OFFSET,
  VISIT_PAGE_MAX,
  VISIT_STATUS_LABELS,
  visitActionTarget,
  withoutListingDetails,
  type Visit,
  type VisitAction,
  type VisitStatus,
} from '../../../visits';
import { ApiError } from './api-client';
import { observeSessionWrites, type UserResponse } from './auth-api';
import { captureSessionGeneration } from './authorization-generation';
import { ownerDashboardScopeKey } from './owner-dashboard-api';
import { getMyProfileApi, profileAccessDenied, type OwnProfileResponse } from './profile-api';
import {
  createVisit,
  listVisits,
  matchesRequest,
  sendVisitAction,
  visitsScopeKey,
  type VisitActionPayload,
  type VisitCreatePayload,
  type VisitViewer,
} from './visits-api';

/** Failures after which the server may or may not have applied the write. */
const UNCERTAIN_CODES = new Set(['NETWORK_ERROR', 'TIMEOUT', 'INVALID_RESPONSE', 'HTTP_ERROR']);
/** 403 answers about one request rather than about the account. */
const REQUEST_REFUSALS = new Set(['FORBIDDEN_ORIGIN', 'FORBIDDEN_ACTION', 'EMAIL_NOT_VERIFIED']);
const OFFLINE =
  'You’re offline, so nothing was sent. Your details are still here — try again once you reconnect.';

export type VisitDialog = VisitAction;
/** Unsent input. It outlives the page remount of a same-session check, never the session. */
export interface VisitDraft {
  dialog: VisitDialog | null;
  note: string;
  date: string;
  time: string;
}
export interface RequestDraft {
  date: string;
  time: string;
  roomId: string;
  message: string;
}
const EMPTY_DRAFT: VisitDraft = { dialog: null, note: '', date: '', time: '' };
const EMPTY_REQUEST: RequestDraft = { date: '', time: '', roomId: '', message: '' };

export interface WriteProblem {
  message: string;
  /** The API error code, or null when the problem did not come from an answer. */
  code: string | null;
  /** Nothing more may be sent until an explicit check, or newer server state, settles it. */
  locked: boolean;
  fields: Record<string, string>;
}
interface Write {
  /** Null while the request is in flight. */
  problem: WriteProblem | null;
  settledAt: number;
}
export interface VisitWrite extends Write {
  action: VisitAction;
  target: VisitStatus;
  base: VisitStatus;
  /** The time being suggested, shown while the suggestion is on its way. */
  proposedAt: string | null;
}
export interface VisitRequest extends Write {
  payload: VisitCreatePayload;
  /** Visits known before sending; none of them can be the result of this request. */
  before: ReadonlySet<string>;
  /** The visit this request created. */
  sentId: string | null;
}

interface KnownVisit {
  visit: Visit;
  /** When its answer arrived. A read that began before this may hold an older state. */
  arrivedAt: number;
}

/** An accepted answer that later ones are compared with. Never shown, and it names no listing. */
interface Evidence {
  visit: Visit;
  arrivedAt: number;
}

interface Snapshot {
  known: Readonly<Record<string, KnownVisit>>;
  writes: Readonly<Record<string, VisitWrite>>;
  requests: Readonly<Record<string, VisitRequest>>;
  drafts: Readonly<Record<string, VisitDraft>>;
  requestDrafts: Readonly<Record<string, RequestDraft>>;
  notices: Readonly<Record<string, string>>;
  announcement: string;
  /** The visit or property whose uncertain write is being checked; one check at a time. */
  checking: string | null;
  /** The server refused this account; protected content stays hidden until access is retried. */
  refused: ApiError | null;
}
const EMPTY: Snapshot = {
  known: {},
  writes: {},
  requests: {},
  drafts: {},
  requestDrafts: {},
  notices: {},
  announcement: '',
  checking: null,
  refused: null,
};

export interface VisitScan {
  ids: string[];
  total: number;
  /** False when some visits could not be listed, so absence from `ids` proves nothing. */
  complete: boolean;
}

class StaleVisitsError extends Error {
  constructor() {
    super('The signed-in account changed.');
    this.name = 'StaleVisitsError';
  }
}

/** 401/403 about the account itself; an unknown 403 counts, so content is hidden when unsure. */
export function isVisitAccessRefusal(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.status === 401 ||
      (error.status === 403 &&
        !error.code.startsWith('CSRF_') &&
        !REQUEST_REFUSALS.has(error.code)))
  );
}

function isUncertain(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status >= 500 || UNCERTAIN_CODES.has(error.code);
}

function retryAfterText(error: ApiError): string {
  const seconds = Number(error.retryAfter);
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Please try again later.';
  if (seconds < 3600) return `Please try again in about ${Math.ceil(seconds / 60)} min.`;
  return `Please try again in about ${Math.ceil(seconds / 3600)} hours.`;
}

/** What to tell the user about a definite refusal of this request. Nothing was changed. */
function definiteMessage(error: ApiError): string {
  if (error.code.startsWith('CSRF_') || error.code === 'FORBIDDEN_ORIGIN')
    return 'Your security check expired, so nothing was sent. Please try again.';
  if (error.status === 429)
    return `You’ve reached the limit for visit requests (up to 10 a day). ${retryAfterText(error)}`;
  if (error.code === 'PROPERTY_NOT_FOUND')
    return 'This stay isn’t available any more, so no request was sent.';
  return error.message;
}

function without<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

/**
 * The visit without anything that `other`, an answer that may be newer, no longer discloses. The
 * statuses may differ: a hidden listing stays hidden through every status.
 */
function mostCautious(visit: Visit, other: Visit): Visit {
  if (other.property_name === null) visit = withoutListingDetails(visit);
  if (other.room_configuration_id === null)
    visit = { ...visit, room_configuration_id: null, room_sharing_type: null };
  return revealsOwnerPhone(other.status) && other.owner_phone === null
    ? { ...visit, owner_phone: null }
    : visit;
}

/** The profile every owner page shares. Its answer, never a visits read, establishes approval. */
export function ownerProfileQueryKey(userId: string) {
  return ['owner', userId, 'profile'] as const;
}

export function isApprovedOwner(profile: OwnProfileResponse | undefined, userId: string): boolean {
  return (
    profile?.account.id === userId &&
    profile.account.status === 'active' &&
    profile.account.owner_application_status === 'approved'
  );
}

/**
 * Visits, unsent input and outstanding writes of one signed-in authorization.
 *
 * It lives outside React because the focus check of an unchanged session unmounts protected
 * pages: drafts, writes in flight and unknown results must survive that. It ends with the
 * session. Writes are sent once, directly, and never queued or replayed.
 *
 * Order is decided by the state machine and by when requests began and answers arrived, never by
 * `updated_at`: the server stamps that before it waits for the row, so it can run backwards.
 */
export class VisitsSession {
  private snapshot = EMPTY;
  private listeners = new Set<() => void>();
  private readonly sessionCurrent = captureSessionGeneration();
  private generation = 0;
  /**
   * What accepted answers have established about each visit, kept apart from what pages show: a
   * hidden listing takes its history off the page, not out of the comparison. It holds one answer
   * for each status, with and without history and room, and ends with the authorization.
   */
  private evidence = new Map<string, Map<string, Evidence>>();
  /** The visit, status and stay name the current announcement speaks about. */
  private announced: { visitId: string; status: VisitStatus; name: string | null } | null = null;
  private clock = 0;
  private reads = new AbortController();
  private readonly stopObserving: () => void;

  constructor(
    private readonly client: QueryClient,
    readonly viewer: VisitViewer,
    private readonly account: string,
  ) {
    const dispose = () => this.dispose();
    const unsubscribe = observeSessionWrites((phase) => {
      if (phase === 'begin') dispose();
    });
    window.addEventListener('dormiostay-session-changed', dispose);
    this.stopObserving = () => {
      unsubscribe();
      window.removeEventListener('dormiostay-session-changed', dispose);
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;

  continues(account: string) {
    return this.account === account && this.sessionCurrent() && sessions.get(this.client) === this;
  }

  private update(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    if (change.known && this.announced && !this.isAnnouncementCurrent(this.announced)) {
      this.announced = null;
      this.snapshot = { ...this.snapshot, announcement: '' };
    }
    this.listeners.forEach((listener) => listener());
  }

  /** A name is gone once its own visit, or a later answer about the same stay, conceals it. */
  private visibleName(visitId: string): string | null {
    const { known } = this.snapshot;
    const entry = known[visitId];
    if (!entry) return null;
    const concealed = Object.values(known).some(
      ({ visit, arrivedAt }) =>
        visit.property_id === entry.visit.property_id &&
        visit.property_name === null &&
        arrivedAt > entry.arrivedAt,
    );
    return concealed ? null : entry.visit.property_name;
  }

  /** The announcement stays in the page for assistive technology, so it must remain true. */
  private isAnnouncementCurrent({ visitId, status, name }: NonNullable<typeof this.announced>) {
    return (
      this.snapshot.known[visitId]?.visit.status === status &&
      (name === null || name === this.visibleName(visitId))
    );
  }

  private capture() {
    const captured = this.generation;
    return () => this.generation === captured && this.continues(this.account);
  }

  /** Ends this authorization: late answers are ignored and all its private state is dropped. */
  end(refused: ApiError | null = null) {
    this.generation += 1;
    this.reads.abort();
    this.reads = new AbortController();
    this.evidence.clear();
    this.announced = null;
    this.client.removeQueries({ queryKey: visitsScopeKey(this.viewer.userId) });
    if (refused && this.viewer.role === 'owner') {
      // The dashboard shows the same owner's listings and must check its own access again.
      this.client.removeQueries({ queryKey: ownerDashboardScopeKey(this.viewer.userId) });
      void this.client.invalidateQueries({ queryKey: ownerProfileQueryKey(this.viewer.userId) });
    }
    this.update({ ...EMPTY, refused });
  }

  /** The session itself is over; nothing may continue with this state. */
  dispose() {
    if (sessions.get(this.client) === this) sessions.delete(this.client);
    this.stopObserving();
    this.end();
  }

  retryAccess = () => this.update({ refused: null });

  /**
   * Asks for the owner's approval again before protected reads. `GET /visits` also answers owners
   * who are no longer approved, so its success proves nothing. An older check still in flight is
   * cancelled, and its answer is ignored. Throws unless approval was confirmed now.
   */
  confirmApproval = async (): Promise<void> => {
    if (this.viewer.role !== 'owner') return;
    const isCurrent = this.capture();
    const { userId } = this.viewer;
    const queryKey = ownerProfileQueryKey(userId);
    await this.client.cancelQueries({ queryKey });
    if (!isCurrent()) throw new StaleVisitsError();
    let approved: boolean;
    try {
      const profile = await this.client.fetchQuery({
        queryKey,
        queryFn: ({ signal }) => getMyProfileApi(signal),
        staleTime: 0,
        retry: false,
        networkMode: 'always',
      });
      approved = isApprovedOwner(profile, userId);
    } catch (error) {
      if (isCurrent() && profileAccessDenied(error)) this.end();
      throw error;
    }
    if (!isCurrent()) throw new StaleVisitsError();
    if (approved) return;
    this.end();
    throw new StaleVisitsError();
  };

  // ------------------------------------------------------------------------------------- reads

  private async readPage(
    params: { status?: VisitStatus; limit: number; offset: number },
    signal: AbortSignal | undefined,
  ) {
    const isCurrent = this.capture();
    const startedAt = ++this.clock;
    const both = signal ? AbortSignal.any([signal, this.reads.signal]) : this.reads.signal;
    try {
      const page = await listVisits(this.viewer, params, both);
      if (!isCurrent()) throw new StaleVisitsError();
      both.throwIfAborted();
      this.accept(page.items, startedAt);
      return page;
    } catch (error) {
      if (isCurrent() && isVisitAccessRefusal(error)) this.end(error);
      throw error;
    }
  }

  readHistoryPage(offset: number, limit: number, signal: AbortSignal) {
    return this.readPage({ offset, limit }, signal).then(({ items, total }) => ({
      ids: items.map((visit) => visit.id),
      total,
    }));
  }

  /**
   * Reads every page. Without a filter, new visits only push older ones to later offsets, so
   * nothing is skipped. With a filter, a visit leaving it can shift another past the next page.
   * A scan is complete only if every page reported the same total, no visit came twice and all
   * were listed; otherwise it starts over, once. Changes that leave every total the same cannot
   * be seen through offset pages, so this is a consistency check and not a snapshot.
   */
  async scan(status: VisitStatus | undefined, signal?: AbortSignal): Promise<VisitScan> {
    let result: VisitScan = { ids: [], total: 0, complete: false };
    for (let attempt = 0; attempt < 2 && !result.complete; attempt += 1) {
      const ids = new Set<string>();
      let total: number | null = null;
      let consistent: boolean;
      let offset = 0;
      do {
        const page = await this.readPage(
          { ...(status ? { status } : {}), limit: VISIT_PAGE_MAX, offset },
          signal,
        );
        const seen = ids.size;
        page.items.forEach((visit) => ids.add(visit.id));
        consistent =
          (total === null || total === page.total) && ids.size === seen + page.items.length;
        total = page.total;
        offset += VISIT_PAGE_MAX;
      } while (consistent && offset < total && offset <= VISIT_MAX_OFFSET);
      result = { ids: [...ids], total, complete: consistent && ids.size === total };
      // Past the API's last offset, starting over cannot list more.
      if (consistent && offset > VISIT_MAX_OFFSET) break;
    }
    return result;
  }

  /**
   * Whether an answer agrees with everything established about its visit. It must be a later state
   * of each accepted answer, or an earlier one where the two requests overlapped.
   */
  private agrees(visit: Visit, startedAt: number): boolean {
    return this.established(visit.id).every(
      (entry) =>
        couldVisitFollow(entry.visit, visit) ||
        (startedAt < entry.arrivedAt && couldVisitFollow(visit, entry.visit)),
    );
  }

  private established(visitId: string): Evidence[] {
    return [...(this.evidence.get(visitId)?.values() ?? [])];
  }

  /** The first answer of each kind is kept: it dates the state, and the others say the same. */
  private establish(visit: Visit) {
    const entries = this.evidence.get(visit.id) ?? new Map<string, Evidence>();
    const kind = [visit.status, visit.events.length > 0, visit.room_configuration_id !== null];
    const key = kind.join();
    if (!entries.has(key))
      entries.set(key, {
        visit: { ...withoutListingDetails(visit), tenant_name: null, events: visit.events },
        arrivedAt: ++this.clock,
      });
    this.evidence.set(visit.id, entries);
  }

  /** Merges one checked answer; a contradiction makes the whole answer unusable. */
  private accept(visits: Visit[], startedAt: number) {
    if (!visits.every((visit) => this.agrees(visit, startedAt)))
      throw new ApiError(
        0,
        'INVALID_RESPONSE',
        'The visit information did not match what was loaded.',
      );
    const known = { ...this.snapshot.known };
    let { notices } = this.snapshot;
    const arrivedAt = ++this.clock;
    for (const visit of visits) {
      this.establish(visit);
      const entry = known[visit.id];
      const merged = entry ? this.newer(entry, visit, startedAt) : visit;
      if (entry && merged === entry.visit) continue;
      known[visit.id] = { visit: merged, arrivedAt };
      // A confirmation describes the status it was shown for.
      if (entry && entry.visit.status !== merged.status && notices[visit.id])
        notices = without(notices, visit.id);
    }
    this.update({ known, notices });
    for (const visit of visits) this.settleFromRead(visit.id, startedAt);
  }

  private newer(entry: KnownVisit, next: Visit, startedAt: number): Visit {
    const { visit: current, arrivedAt } = entry;
    if (startedAt >= arrivedAt) return next;
    // The two requests overlapped, so either answer may be the older one.
    if (current.status === next.status) return mostCautious(current, next);
    return canVisitReach(current.status, next.status) ? mostCautious(next, current) : current;
  }

  /**
   * Stores the answer to a write. It may have been produced before a read that has since hidden
   * the listing or the phone, so it never discloses more than the known visits do, whatever its
   * status. The read that follows every settled write may disclose them again.
   */
  private remember(visit: Visit, startedAt: number) {
    const { known } = this.snapshot;
    const stayHidden = Object.values(known).some(
      (entry) =>
        entry.visit.property_id === visit.property_id &&
        entry.visit.property_name === null &&
        entry.arrivedAt > startedAt,
    );
    const latest = known[visit.id]?.visit;
    let next = latest ? mostCautious(visit, latest) : visit;
    if (stayHidden) next = withoutListingDetails(next);
    this.update({ known: { ...known, [visit.id]: { visit: next, arrivedAt: ++this.clock } } });
    this.establish(visit);
  }

  // ------------------------------------------------------------------------------------- input

  draft(visitId: string): VisitDraft {
    return this.snapshot.drafts[visitId] ?? EMPTY_DRAFT;
  }
  setDraft = (visitId: string, change: Partial<VisitDraft>) => {
    this.update({
      drafts: { ...this.snapshot.drafts, [visitId]: { ...this.draft(visitId), ...change } },
    });
  };
  openDialog = (visitId: string, dialog: VisitDialog | null) => {
    const write = this.snapshot.writes[visitId];
    // An explanation that does not lock belongs to the attempt it was shown for.
    if (write?.problem && !write.problem.locked)
      this.update({ writes: without(this.snapshot.writes, visitId) });
    this.setDraft(visitId, { dialog });
  };

  requestDraft(propertyId: string): RequestDraft {
    return this.snapshot.requestDrafts[propertyId] ?? EMPTY_REQUEST;
  }
  setRequestDraft = (propertyId: string, change: Partial<RequestDraft>) => {
    const request = this.snapshot.requests[propertyId];
    this.update({
      requestDrafts: {
        ...this.snapshot.requestDrafts,
        [propertyId]: { ...this.requestDraft(propertyId), ...change },
      },
      ...(request?.problem && !request.problem.locked
        ? { requests: without(this.snapshot.requests, propertyId) }
        : {}),
    });
  };
  /** Forgets a finished request, so the form or the active visit is shown next time. */
  closeRequest = (propertyId: string) => {
    if (this.snapshot.requests[propertyId]?.sentId)
      this.update({ requests: without(this.snapshot.requests, propertyId) });
  };

  // ------------------------------------------------------------------------------------ writes

  private setWrite(visitId: string, write: VisitWrite | null) {
    const { writes } = this.snapshot;
    this.update({ writes: write ? { ...writes, [visitId]: write } : without(writes, visitId) });
  }

  act = async (
    visitId: string,
    action: VisitAction,
    input: { note?: string; proposedAt?: number } = {},
  ): Promise<void> => {
    const before = this.snapshot.known[visitId]?.visit;
    const existing = this.snapshot.writes[visitId];
    if (!before || (existing && (existing.problem === null || existing.problem.locked))) return;
    const target = visitActionTarget(this.viewer.role, action, before.status);
    if (!target) return;
    const isCurrent = this.capture();
    const proposedAt =
      input.proposedAt === undefined ? null : new Date(input.proposedAt).toISOString();
    const write: VisitWrite = {
      action,
      target,
      base: before.status,
      proposedAt,
      problem: null,
      settledAt: 0,
    };
    const fail = (message: string, locked: boolean, error?: ApiError) =>
      this.setWrite(visitId, {
        ...write,
        problem: { message, locked, code: error?.code ?? null, fields: error?.fields ?? {} },
        settledAt: ++this.clock,
      });
    const uncertain = () =>
      fail(
        'We couldn’t confirm whether this was saved. Check the latest status before trying again.',
        true,
      );

    this.update({ announcement: '', notices: without(this.snapshot.notices, visitId) });
    if (isOffline()) return fail(OFFLINE, false);
    this.setWrite(visitId, write);
    const note = normalizeVisitText(input.note ?? '');
    const payload: VisitActionPayload = {
      action,
      ...(proposedAt ? { proposed_datetime: proposedAt } : {}),
      ...(note ? { note } : {}),
    };
    const startedAt = ++this.clock;
    let visit: Visit;
    try {
      visit = await sendVisitAction(this.viewer, before, target, payload);
    } catch (error) {
      if (!isCurrent()) return;
      if (isVisitAccessRefusal(error)) return this.end(error);
      if (isUncertain(error)) return uncertain();
      const refusal = error as ApiError;
      if (refusal.code === 'INVALID_VISIT_TRANSITION' || refusal.status === 404) {
        // Definite, but the visit is not what this page shows: look before anything else.
        fail('This visit has changed since you opened it. Nothing was saved.', true);
        void this.check(visitId);
        return;
      }
      return fail(definiteMessage(refusal), false, refusal);
    }
    if (!isCurrent()) return;
    const latest = this.snapshot.known[visitId]?.visit ?? before;
    // A newer read may already show a later step; this answer never takes the visit back.
    const passed = latest.status !== target && canVisitReach(target, latest.status);
    // The answer must also agree with everything read while it was on its way.
    if (!this.agrees(visit, startedAt)) return uncertain();
    if (passed) this.establish(visit);
    else this.remember(visit, startedAt);
    this.settle(visitId, passed ? latest.status : target);
  };

  /** The outcome is known: release the visit, its input and everything that counts it. */
  private settle(visitId: string, status: VisitStatus, text?: string) {
    const name = this.visibleName(visitId);
    const notice = text ?? `Saved. Status: ${VISIT_STATUS_LABELS[status]}.`;
    this.announced = { visitId, status, name };
    this.update({
      writes: without(this.snapshot.writes, visitId),
      drafts: without(this.snapshot.drafts, visitId),
      notices: { ...this.snapshot.notices, [visitId]: notice },
      announcement: `${name ?? 'Visit'}. ${notice}`,
    });
    this.refreshLists();
  }

  private refreshLists() {
    void this.client.invalidateQueries({ queryKey: visitsScopeKey(this.viewer.userId) });
    if (this.viewer.role !== 'owner') return;
    // Counts are never adjusted by hand: cached ones are dropped and read again.
    const queryKey = ownerDashboardScopeKey(this.viewer.userId);
    this.client.removeQueries({ queryKey, type: 'inactive' });
    void this.client.invalidateQueries({ queryKey });
  }

  /**
   * A later read settles a write of unknown result only when it can no longer change anything:
   * the visit reached the target, or a status from which the target is impossible. Otherwise the
   * write could still arrive, and only an explicit check releases the visit.
   */
  private settleFromRead(visitId: string, startedAt: number) {
    const write = this.snapshot.writes[visitId];
    const status = this.snapshot.known[visitId]?.visit.status;
    if (!write?.problem || !status || startedAt < write.settledAt) return;
    if (status === write.base || canVisitReach(status, write.target)) return;
    const label = VISIT_STATUS_LABELS[status];
    const proposed = this.snapshot.known[visitId]?.visit.proposed_datetime;
    // The same status with another time is someone else's suggestion.
    const sameTime =
      write.proposedAt === null || (!!proposed && isSameInstant(proposed, write.proposedAt));
    this.settle(
      visitId,
      status,
      status === write.target && sameTime
        ? `Checked with DormioStay. Status: ${label}.`
        : `Your change was not applied. This visit’s status is now: ${label}.`,
    );
  }

  /**
   * Looks for one visit across every page, from the newest, and settles its unknown write. Only
   * this explicit check may release a visit whose status has not changed.
   */
  check = async (visitId: string): Promise<void> => {
    if (this.snapshot.checking !== null || !this.snapshot.writes[visitId]?.problem) return;
    const isCurrent = this.capture();
    this.update({ checking: visitId });
    const report = (message: string, locked: boolean) => {
      const write = this.snapshot.writes[visitId];
      if (write?.problem)
        this.setWrite(visitId, { ...write, problem: { message, locked, code: null, fields: {} } });
    };
    try {
      await this.confirmApproval();
      const found = await this.find((visit) => visit.id === visitId);
      if (!isCurrent()) return;
      if (!found)
        report(
          'We couldn’t find this visit in your list. Refresh the page to load it again.',
          true,
        );
      else
        report(
          'This change hasn’t been applied. Your details are still here, and you can try again.',
          false,
        );
      this.refreshLists();
    } catch {
      if (isCurrent()) report('We couldn’t check the latest status. Please try again.', true);
    } finally {
      if (isCurrent()) this.update({ checking: null });
    }
  };

  private async find(matches: (visit: Visit) => boolean): Promise<boolean> {
    for (let offset = 0; offset <= VISIT_MAX_OFFSET; offset += VISIT_PAGE_MAX) {
      const page = await this.readPage({ limit: VISIT_PAGE_MAX, offset }, undefined);
      if (page.items.some(matches)) return true;
      if (offset + VISIT_PAGE_MAX >= page.total) return false;
    }
    throw new Error('Not every visit could be listed.');
  }

  // ---------------------------------------------------------------------------------- requests

  activeVisitFor(propertyId: string): Visit | null {
    const id = canonicalVisitId(propertyId);
    return (
      Object.values(this.snapshot.known).find(
        ({ visit }) => visit.property_id === id && isActiveVisitStatus(visit.status),
      )?.visit ?? null
    );
  }

  /** The caller must have listed every existing visit first, so a lost answer can be found. */
  request = async (payload: VisitCreatePayload): Promise<void> => {
    const key = payload.property_id;
    const existing = this.snapshot.requests[key];
    if (existing && (existing.problem === null || existing.problem.locked || existing.sentId))
      return;
    if (this.activeVisitFor(key)) return;
    const isCurrent = this.capture();
    const request: VisitRequest = {
      payload,
      before: new Set(Object.keys(this.snapshot.known)),
      problem: null,
      settledAt: 0,
      sentId: null,
    };
    const set = (change: Partial<VisitRequest>) =>
      this.update({
        requests: { ...this.snapshot.requests, [key]: { ...request, ...change } },
      });
    const fail = (message: string, locked: boolean, error?: ApiError) =>
      set({
        problem: { message, locked, code: error?.code ?? null, fields: error?.fields ?? {} },
        settledAt: ++this.clock,
      });

    if (isOffline()) return fail(OFFLINE, false);
    set({});
    const startedAt = ++this.clock;
    let visit: Visit;
    try {
      visit = await createVisit(this.viewer, payload);
      // Neither an earlier visit nor one that a read has meanwhile described differently.
      if (
        isCurrent() &&
        (request.before.has(visit.id) ||
          // A creation answer is the first state, so everything else must follow it.
          !this.established(visit.id).every((entry) => couldVisitFollow(visit, entry.visit)))
      )
        throw new ApiError(0, 'INVALID_RESPONSE', 'The answer contradicts the known visits.');
    } catch (error) {
      if (!isCurrent()) return;
      if (isVisitAccessRefusal(error)) return this.end(error);
      if (isUncertain(error))
        return fail(
          'We couldn’t confirm whether your request was sent. Check before sending it again.',
          true,
        );
      const refusal = error as ApiError;
      if (refusal.code === 'VISIT_ALREADY_ACTIVE') {
        fail('You already have an active visit request for this stay.', true);
        void this.checkRequest(key);
        return;
      }
      return fail(definiteMessage(refusal), false, refusal);
    }
    if (!isCurrent()) return;
    if (this.snapshot.known[visit.id]) this.establish(visit);
    else this.remember(visit, startedAt);
    this.finishRequest(key, visit);
  };

  private finishRequest(key: string, visit: Visit) {
    const request = this.snapshot.requests[key];
    if (!request) return;
    // A read may already show a later status than the answer did.
    const status = this.snapshot.known[visit.id]?.visit.status ?? visit.status;
    this.announced = { visitId: visit.id, status, name: null };
    this.update({
      requests: {
        ...this.snapshot.requests,
        [key]: { ...request, problem: null, sentId: visit.id, settledAt: ++this.clock },
      },
      requestDrafts: without(this.snapshot.requestDrafts, key),
      announcement: 'Your visit request was sent.',
    });
    this.refreshLists();
  }

  /** Settles a request of unknown result by listing every visit of this tenant. */
  checkRequest = async (propertyId: string): Promise<void> => {
    const request = this.snapshot.requests[propertyId];
    if (this.snapshot.checking !== null || !request?.problem) return;
    const isCurrent = this.capture();
    this.update({ checking: propertyId });
    const report = (message: string, locked: boolean) =>
      this.update({
        requests: {
          ...this.snapshot.requests,
          [propertyId]: { ...request, problem: { message, locked, code: null, fields: {} } },
        },
      });
    try {
      const { ids, complete } = await this.scan(undefined);
      if (!isCurrent()) return;
      const visits = ids.flatMap((id) => this.snapshot.known[id]?.visit ?? []);
      const sent = visits.find(
        (visit) => !request.before.has(visit.id) && matchesRequest(visit, request.payload, true),
      );
      if (sent) this.finishRequest(propertyId, sent);
      else if (this.activeVisitFor(propertyId))
        // The dialog shows that visit instead of the form.
        this.update({ requests: without(this.snapshot.requests, propertyId) });
      else if (!complete) report('We couldn’t check every visit. Please try again.', true);
      else
        report(
          'We found no visit request for this stay. Your details are still here, and you can send it again. DormioStay never keeps two active requests for one stay.',
          false,
        );
    } catch {
      if (isCurrent())
        report('We couldn’t check whether your request was sent. Please try again.', true);
    } finally {
      if (isCurrent()) this.update({ checking: null });
    }
  };
}

function isOffline() {
  return !onlineManager.isOnline() || !navigator.onLine;
}

const sessions = new WeakMap<QueryClient, VisitsSession>();

function accountKey(user: UserResponse) {
  return JSON.stringify([user.id, user.role, user.status, user.email_verified]);
}

function sessionFor(client: QueryClient, user: UserResponse): VisitsSession {
  const account = accountKey(user);
  const existing = sessions.get(client);
  if (existing?.continues(account)) return existing;
  existing?.dispose();
  const role = user.role === 'owner' ? 'owner' : 'tenant';
  const created = new VisitsSession(client, { role, userId: user.id }, account);
  sessions.set(client, created);
  return created;
}

/** Ends the visits session unless it still belongs to this signed-in account. */
export function endOtherVisitsSession(client: QueryClient, user: UserResponse | null) {
  const existing = sessions.get(client);
  if (existing && !(user && existing.continues(accountKey(user)))) existing.dispose();
}

/**
 * The visits session of this account, continued across remounts while it is in force. Pass
 * `verified: false` while the sign-in is being re-checked: the current session is then kept but
 * never replaced by a new one.
 */
export function useVisitsSession(user: UserResponse, verified = true) {
  const client = useQueryClient();
  const [session, setSession] = useState(() => sessionFor(client, user));
  if (verified && !session.continues(accountKey(user))) setSession(sessionFor(client, user));
  return [session, useSyncExternalStore(session.subscribe, session.getSnapshot)] as const;
}
