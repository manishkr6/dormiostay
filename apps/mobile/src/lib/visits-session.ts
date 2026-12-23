import { useEffect, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';
import { onlineManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  canVisitReach,
  canonicalVisitId,
  couldVisitFollow,
  isActiveVisitStatus,
  isSameInstant,
  isVisitDue,
  normalizeVisitText,
  revealsOwnerPhone,
  VISIT_MAX_OFFSET,
  VISIT_PAGE_MAX,
  VISIT_STATUS_LABELS,
  visitActionNeedsDueTime,
  visitActionTarget,
  withoutListingDetails,
  type Visit,
  type VisitAction,
  type VisitStatus,
} from '../../../visits';
import { ApiError } from './api-client';
import { onOwnerAccessCleared, refuseOwnerAccess } from './owner-access';
import { ownerDashboardQueryKeys } from './owner-dashboard-api';
import { getMyProfileApi } from './profile-api';
import { onSessionEnd } from './session-end';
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
const UNCERTAIN_CODES = new Set([
  'NETWORK_ERROR',
  'TIMEOUT',
  'REQUEST_TIMEOUT',
  'INVALID_RESPONSE',
  'HTTP_ERROR',
]);
/** 403 answers about one request rather than about the whole account. */
const REQUEST_REFUSALS = new Set(['FORBIDDEN_ORIGIN', 'FORBIDDEN_ACTION', 'EMAIL_NOT_VERIFIED']);
const OFFLINE_MESSAGE =
  'You’re offline, so nothing was sent. Your details are still here — try again once you reconnect.';
const REFRESH_REQUIRED_MESSAGE = 'Refresh your visits after reconnecting before making changes.';

export type VisitDialog = VisitAction;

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
  code: string | null;
  locked: boolean;
  fields: Record<string, string>;
}

interface Write {
  problem: WriteProblem | null;
  settledAt: number;
}

export interface VisitWrite extends Write {
  action: VisitAction;
  target: VisitStatus;
  base: VisitStatus;
  proposedAt: string | null;
}

export interface VisitRequest extends Write {
  payload: VisitCreatePayload;
  before: ReadonlySet<string>;
  sentId: string | null;
}

interface KnownVisit {
  visit: Visit;
  arrivedAt: number;
}

interface Evidence {
  visit: Visit;
  arrivedAt: number;
}

interface AnnouncementContext {
  visitId: string;
  status: VisitStatus;
  propertyId: string | null;
  stayName: string | null;
  text: string;
}

export interface Snapshot {
  known: Readonly<Record<string, KnownVisit>>;
  writes: Readonly<Record<string, VisitWrite>>;
  requests: Readonly<Record<string, VisitRequest>>;
  drafts: Readonly<Record<string, VisitDraft>>;
  requestDrafts: Readonly<Record<string, RequestDraft>>;
  notices: Readonly<Record<string, string>>;
  activeDialog: { visitId: string; action: VisitAction } | null;
  announcement: string;
  checking: string | null;
  refused: ApiError | null;
  needsFreshRead: boolean;
}

const EMPTY: Snapshot = {
  known: {},
  writes: {},
  requests: {},
  drafts: {},
  requestDrafts: {},
  notices: {},
  activeDialog: null,
  announcement: '',
  checking: null,
  refused: null,
  needsFreshRead: false,
};

function isUncertainFailure(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  if (error.status === 0 || error.status >= 500) return true;
  return UNCERTAIN_CODES.has(error.code);
}

function isAccountRefusal(error: unknown): error is ApiError {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 401) return true;
  return error.status === 403 && !REQUEST_REFUSALS.has(error.code);
}

function describeFailure(error: unknown): WriteProblem {
  if (isUncertainFailure(error)) {
    return {
      message: 'We couldn’t confirm whether this was saved. Check before trying again.',
      code: error instanceof ApiError ? error.code : null,
      locked: true,
      fields: {},
    };
  }
  const api = error as ApiError;
  return {
    message: api.message,
    code: api.code,
    locked: false,
    fields: api.fields ?? {},
  };
}

function withoutKey<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

/** Whether `later` reveals listing details or phone that `earlier` had already concealed. */
function revealsConcealedDetails(earlier: Visit, later: Visit): boolean {
  if (earlier.property_name === null && later.property_name !== null) return true;
  if (earlier.owner_phone === null && later.owner_phone !== null && later.status === earlier.status)
    return true;
  return false;
}

function propagateListingConcealment(known: Record<string, KnownVisit>): void {
  const hiddenProperties = new Set<string>();
  for (const entry of Object.values(known)) {
    if (entry.visit.property_name === null) {
      hiddenProperties.add(entry.visit.property_id);
    }
  }
  if (hiddenProperties.size === 0) return;
  for (const [id, entry] of Object.entries(known)) {
    if (hiddenProperties.has(entry.visit.property_id) && entry.visit.property_name !== null) {
      known[id] = { ...entry, visit: withoutListingDetails(entry.visit) };
    }
  }
}

export class NativeVisitsSession {
  private snapshot: Snapshot = EMPTY;
  private listeners = new Set<() => void>();
  private clock = 0;
  private evidence = new Map<string, Map<VisitStatus, Evidence>>();
  private announcementCtx: AnnouncementContext | null = null;
  private readEpoch = 0;
  private authEpoch = 1;
  private needsFreshReadSince = 0;

  constructor(
    readonly viewer: VisitViewer,
    readonly sessionGeneration: number,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  private isAlive(): boolean {
    return currentSession === this;
  }

  private update(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((l) => l());
  }

  /**
   * Clears the protected state and invalidates work in flight. `notify` is false only when a new
   * session replaces this one while React renders: an update is not allowed then, and every reader
   * is about to subscribe to the new session.
   */
  discard(notify = true) {
    this.clock += 1;
    this.readEpoch += 1;
    this.authEpoch += 1;
    this.needsFreshReadSince = 0;
    this.evidence.clear();
    this.announcementCtx = null;
    if (notify) this.update(EMPTY);
    else this.snapshot = EMPTY;
  }

  /** Invalidates all in-flight operations and drops protected state on Owner access loss. */
  clearForOwnerAccessChange(
    client?: QueryClient,
    refusal?: { message: string; code: string | null },
  ) {
    this.clock += 1;
    this.readEpoch += 1;
    this.authEpoch += 1;
    this.needsFreshReadSince = 0;
    this.evidence.clear();
    this.announcementCtx = null;
    this.update({
      ...EMPTY,
      refused: refusal ? new ApiError(refusal.code ?? 'FORBIDDEN', refusal.message, 403) : null,
    });
    if (client) {
      client.removeQueries({
        queryKey: visitsScopeKey(this.viewer.userId, this.sessionGeneration),
      });
    }
  }

  openDialog(visitId: string, action: VisitAction) {
    this.setDraft(visitId, { dialog: action });
    this.update({ activeDialog: { visitId, action } });
  }

  closeDialog() {
    this.update({ activeDialog: null });
  }

  private recordEvidence(visit: Visit, arrivedAt: number) {
    let byStatus = this.evidence.get(visit.id);
    if (!byStatus) {
      byStatus = new Map();
      this.evidence.set(visit.id, byStatus);
    }
    if (!byStatus.has(visit.status)) {
      byStatus.set(visit.status, {
        visit: withoutListingDetails(visit),
        arrivedAt,
      });
    }
  }

  private fitsEvidence(visit: Visit, startedAt: number): boolean {
    const byStatus = this.evidence.get(visit.id);
    if (!byStatus) return true;
    for (const entry of byStatus.values()) {
      if (entry.arrivedAt <= startedAt) {
        if (!couldVisitFollow(entry.visit, visit)) return false;
      } else {
        if (!couldVisitFollow(visit, entry.visit) && !couldVisitFollow(entry.visit, visit)) {
          return false;
        }
      }
    }
    return true;
  }

  private reconcileAnnouncement(known: Readonly<Record<string, KnownVisit>>): string {
    const ctx = this.announcementCtx;
    if (!ctx) return '';
    const entry = known[ctx.visitId];
    if (entry && entry.visit.status !== ctx.status) {
      this.announcementCtx = null;
      return '';
    }
    if (ctx.stayName && ctx.propertyId) {
      const concealed = Object.values(known).some(
        (k) => k.visit.property_id === ctx.propertyId && k.visit.property_name === null,
      );
      if (concealed) {
        this.announcementCtx = null;
        return '';
      }
    }
    return ctx.text;
  }

  private announce(ctx: AnnouncementContext, known: Readonly<Record<string, KnownVisit>>): string {
    this.announcementCtx = ctx;
    return this.reconcileAnnouncement(known);
  }

  private applyRefusal(error: ApiError, client?: QueryClient) {
    this.clock += 1;
    this.readEpoch += 1;
    this.authEpoch += 1;
    this.evidence.clear();
    this.announcementCtx = null;
    this.update({
      ...EMPTY,
      refused: error,
    });
    if (client) {
      client.removeQueries({
        queryKey: visitsScopeKey(this.viewer.userId, this.sessionGeneration),
      });
    }
    if (this.viewer.role === 'owner') {
      refuseOwnerAccess(
        {
          client: client as QueryClient,
          ownerId: this.viewer.userId,
          sessionGeneration: this.sessionGeneration,
        },
        error.message,
        error.code,
      );
    }
  }

  private acceptVisit(
    visit: Visit,
    arrivedAt: number,
    startedAt: number,
    known: Record<string, KnownVisit>,
  ): boolean {
    if (!this.fitsEvidence(visit, startedAt)) return false;
    const prev = known[visit.id];
    if (prev && prev.arrivedAt > startedAt) {
      if (!couldVisitFollow(visit, prev.visit)) return false;
      // Older read must not overwrite newer state or reveal concealed details.
      return true;
    }
    if (prev && !couldVisitFollow(prev.visit, visit)) return false;
    let nextVisit = visit;
    if (prev && revealsConcealedDetails(prev.visit, visit) && startedAt < prev.arrivedAt) {
      nextVisit = withoutListingDetails(visit);
    }
    // Also conceal if another active/known visit for the same property is hidden (F1).
    if (nextVisit.property_name !== null) {
      const siblingHidden = Object.values(known).some(
        (k) =>
          k.visit.id !== nextVisit.id &&
          k.visit.property_id === nextVisit.property_id &&
          k.visit.property_name === null &&
          k.arrivedAt >= startedAt,
      );
      if (siblingHidden) nextVisit = withoutListingDetails(nextVisit);
    }
    known[visit.id] = { visit: nextVisit, arrivedAt };
    this.recordEvidence(nextVisit, arrivedAt);
    return true;
  }

  /**
   * Confirms Owner approval before any Owner visit read or check.
   */
  async ensureOwnerApproved(bearer: () => string | null, signal?: AbortSignal): Promise<string> {
    const token = bearer();
    if (!token) {
      throw new ApiError('UNAUTHORIZED', 'Please sign in again.', 401);
    }
    if (this.viewer.role !== 'owner') return token;
    const profile = await getMyProfileApi(token, signal);
    if (!this.isAlive() || signal?.aborted) {
      throw new Error('Request cancelled');
    }
    if (profile.account.id !== this.viewer.userId) {
      throw new ApiError('UNAUTHORIZED', 'Session account mismatch.', 401);
    }
    if (profile.account.owner_application_status !== 'approved') {
      throw new ApiError(
        'OWNER_APPROVAL_REQUIRED',
        'Owner approval is required to manage visits.',
        403,
      );
    }
    return token;
  }

  private settleAfterRead(
    items: Visit[],
    startedAt: number,
    arrivedAt: number,
    incomplete: boolean,
    allowUnlock: boolean,
    allStatusesIncluded: boolean,
  ): Visit[] {
    const nextKnown: Record<string, KnownVisit> = { ...this.snapshot.known };
    for (const v of items) {
      if (!this.acceptVisit(v, arrivedAt, startedAt, nextKnown)) {
        throw new ApiError(
          'INVALID_RESPONSE',
          'The server returned visit information that contradicted an earlier update.',
          0,
        );
      }
    }
    propagateListingConcealment(nextKnown);

    const returnedIds = new Set(items.map((v) => v.id));
    const nextWrites = { ...this.snapshot.writes };
    // B1: only an explicit recovery read (`allowUnlock === true`) that completed without `incomplete`
    // and returned the affected visit may unlock its locked write.
    if (allowUnlock && !incomplete) {
      for (const [vid, w] of Object.entries(nextWrites)) {
        if (w.problem?.locked && w.settledAt <= startedAt && returnedIds.has(vid)) {
          delete nextWrites[vid];
        }
      }
    }

    const nextRequests = { ...this.snapshot.requests };
    for (const [pid, req] of Object.entries(nextRequests)) {
      if (allowUnlock && !incomplete && req.problem?.locked && req.settledAt <= startedAt) {
        const match = items.find(
          (v) => !req.before.has(v.id) && matchesRequest(v, req.payload, true),
        );
        if (match) {
          nextRequests[pid] = { ...req, sentId: match.id, problem: null };
        } else if (allStatusesIncluded) {
          delete nextRequests[pid];
        }
      }
      // B4: clear completed request receipt once its visit becomes terminal.
      const currentReq = nextRequests[pid];
      if (currentReq && currentReq.problem === null && currentReq.sentId !== null) {
        const knownSent = nextKnown[currentReq.sentId]?.visit;
        if (knownSent && !isActiveVisitStatus(knownSent.status)) {
          delete nextRequests[pid];
        }
      }
    }

    // B3: clear `needsFreshRead` only when complete and started strictly after offline was recorded.
    const shouldClearFreshRead =
      !incomplete && this.snapshot.needsFreshRead && startedAt > this.needsFreshReadSince;
    if (shouldClearFreshRead) {
      this.needsFreshReadSince = 0;
    }

    const nextAnnouncement = this.reconcileAnnouncement(nextKnown);
    this.update({
      known: nextKnown,
      writes: nextWrites,
      requests: nextRequests,
      announcement: nextAnnouncement,
      refused: null,
      needsFreshRead: shouldClearFreshRead ? false : this.snapshot.needsFreshRead,
    });

    return items.map((v) => nextKnown[v.id]?.visit ?? v);
  }

  async readAll(
    bearer: () => string | null,
    client: QueryClient,
    signal?: AbortSignal,
    options?: { status?: VisitStatus; allowUnlock?: boolean },
  ): Promise<{
    items: Visit[];
    ids: string[];
    total: number;
    incomplete: boolean;
    startedAt: number;
  }> {
    const startedAt = ++this.clock;
    const epoch = this.readEpoch;
    const capturedAuthEpoch = this.authEpoch;
    try {
      const token = await this.ensureOwnerApproved(bearer, signal);
      if (
        !this.isAlive() ||
        signal?.aborted ||
        epoch !== this.readEpoch ||
        capturedAuthEpoch !== this.authEpoch
      ) {
        throw new Error('Request cancelled');
      }
      const first = await listVisits(
        token,
        this.viewer,
        {
          ...(options?.status ? { status: options.status } : {}),
          limit: VISIT_PAGE_MAX,
          offset: 0,
        },
        signal,
      );
      if (
        !this.isAlive() ||
        signal?.aborted ||
        epoch !== this.readEpoch ||
        capturedAuthEpoch !== this.authEpoch
      ) {
        throw new Error('Request cancelled');
      }
      const all: Visit[] = [...first.items];
      let incomplete = false;
      const seen = new Set(first.items.map((v) => v.id));
      let offset = first.items.length;
      while (offset < first.total && offset <= VISIT_MAX_OFFSET) {
        const pageToken = bearer();
        if (
          !pageToken ||
          !this.isAlive() ||
          signal?.aborted ||
          epoch !== this.readEpoch ||
          capturedAuthEpoch !== this.authEpoch
        ) {
          throw new Error('Request cancelled');
        }
        const next = await listVisits(
          pageToken,
          this.viewer,
          {
            ...(options?.status ? { status: options.status } : {}),
            limit: VISIT_PAGE_MAX,
            offset,
          },
          signal,
        );
        if (
          !this.isAlive() ||
          signal?.aborted ||
          epoch !== this.readEpoch ||
          capturedAuthEpoch !== this.authEpoch
        ) {
          throw new Error('Request cancelled');
        }
        if (next.total !== first.total) {
          incomplete = true;
          break;
        }
        for (const item of next.items) {
          if (seen.has(item.id)) {
            incomplete = true;
            break;
          }
          seen.add(item.id);
          all.push(item);
        }
        if (incomplete || next.items.length === 0) break;
        offset += next.items.length;
      }
      if (first.total > VISIT_MAX_OFFSET + VISIT_PAGE_MAX) {
        incomplete = true;
      }

      if (
        !this.isAlive() ||
        signal?.aborted ||
        epoch !== this.readEpoch ||
        capturedAuthEpoch !== this.authEpoch
      ) {
        throw new Error('Request cancelled');
      }

      const arrivedAt = ++this.clock;
      const settled = this.settleAfterRead(
        all,
        startedAt,
        arrivedAt,
        incomplete,
        options?.allowUnlock === true,
        !options?.status,
      );

      return {
        items: settled,
        ids: settled.map((v) => v.id),
        total: first.total,
        incomplete,
        startedAt,
      };
    } catch (error) {
      if (this.isAlive() && capturedAuthEpoch === this.authEpoch) {
        if (!onlineManager.isOnline()) {
          this.needsFreshReadSince = Math.max(this.needsFreshReadSince, ++this.clock);
          this.update({ needsFreshRead: true });
        }
        if (isAccountRefusal(error)) {
          this.applyRefusal(error, client);
        }
      }
      throw error;
    }
  }

  /** Fetches one server-side page (used by Owner history pagination). */
  async readPage(
    bearer: () => string | null,
    client: QueryClient,
    offset: number,
    limit = VISIT_PAGE_MAX,
    signal?: AbortSignal,
    options?: { allowUnlock?: boolean },
  ): Promise<{ items: Visit[]; ids: string[]; total: number }> {
    const startedAt = ++this.clock;
    const epoch = this.readEpoch;
    const capturedAuthEpoch = this.authEpoch;
    try {
      const token = await this.ensureOwnerApproved(bearer, signal);
      if (
        !this.isAlive() ||
        signal?.aborted ||
        epoch !== this.readEpoch ||
        capturedAuthEpoch !== this.authEpoch
      ) {
        throw new Error('Request cancelled');
      }
      const page = await listVisits(token, this.viewer, { limit, offset }, signal);
      if (
        !this.isAlive() ||
        signal?.aborted ||
        epoch !== this.readEpoch ||
        capturedAuthEpoch !== this.authEpoch
      ) {
        throw new Error('Request cancelled');
      }
      const arrivedAt = ++this.clock;
      const settled = this.settleAfterRead(
        page.items,
        startedAt,
        arrivedAt,
        false,
        options?.allowUnlock === true,
        false,
      );
      return {
        items: settled,
        ids: settled.map((v) => v.id),
        total: page.total,
      };
    } catch (error) {
      if (this.isAlive() && capturedAuthEpoch === this.authEpoch) {
        if (!onlineManager.isOnline()) {
          this.needsFreshReadSince = Math.max(this.needsFreshReadSince, ++this.clock);
          this.update({ needsFreshRead: true });
        }
        if (isAccountRefusal(error)) {
          this.applyRefusal(error, client);
        }
      }
      throw error;
    }
  }

  getDraft(visitId: string): VisitDraft {
    return this.snapshot.drafts[visitId] ?? EMPTY_DRAFT;
  }

  setDraft(visitId: string, patch: Partial<VisitDraft>) {
    const prev = this.getDraft(visitId);
    this.update({
      drafts: {
        ...this.snapshot.drafts,
        [visitId]: { ...prev, ...patch },
      },
    });
  }

  clearDraft(visitId: string) {
    this.update({ drafts: withoutKey(this.snapshot.drafts, visitId) });
  }

  getRequestDraft(propertyId: string): RequestDraft {
    return this.snapshot.requestDrafts[canonicalVisitId(propertyId) ?? propertyId] ?? EMPTY_REQUEST;
  }

  setRequestDraft(propertyId: string, patch: Partial<RequestDraft>) {
    const key = canonicalVisitId(propertyId) ?? propertyId;
    const prev = this.getRequestDraft(key);
    this.update({
      requestDrafts: {
        ...this.snapshot.requestDrafts,
        [key]: { ...prev, ...patch },
      },
    });
  }

  clearRequestDraft(propertyId: string) {
    const key = canonicalVisitId(propertyId) ?? propertyId;
    this.update({
      requestDrafts: withoutKey(this.snapshot.requestDrafts, key),
      requests: withoutKey(this.snapshot.requests, key),
    });
  }

  async sendRequest(
    bearer: () => string | null,
    client: QueryClient,
    propertyId: string,
    payload: VisitCreatePayload,
  ): Promise<Visit | null> {
    const key = canonicalVisitId(propertyId) ?? propertyId;
    const existing = this.snapshot.requests[key];
    // B4: only block when actually in-flight (sentId === null && problem === null) or locked.
    if (
      existing &&
      ((existing.problem === null && existing.sentId === null) || existing.problem?.locked)
    ) {
      return null;
    }
    if (hasActiveVisitForProperty(this.snapshot.known, key)) {
      return null;
    }

    if (!onlineManager.isOnline()) {
      const offlineAt = ++this.clock;
      this.needsFreshReadSince = offlineAt;
      this.update({
        needsFreshRead: true,
        requests: {
          ...this.snapshot.requests,
          [key]: {
            payload,
            before: new Set(Object.keys(this.snapshot.known)),
            sentId: null,
            settledAt: offlineAt,
            problem: { message: OFFLINE_MESSAGE, code: 'OFFLINE', locked: false, fields: {} },
          },
        },
      });
      return null;
    }

    if (this.snapshot.needsFreshRead) {
      this.update({
        requests: {
          ...this.snapshot.requests,
          [key]: {
            payload,
            before: new Set(Object.keys(this.snapshot.known)),
            sentId: null,
            settledAt: this.clock,
            problem: {
              message: REFRESH_REQUIRED_MESSAGE,
              code: 'REFRESH_REQUIRED',
              locked: false,
              fields: {},
            },
          },
        },
      });
      return null;
    }

    const token = bearer();
    if (!token) {
      this.applyRefusal(new ApiError('UNAUTHORIZED', 'Please sign in again.', 401), client);
      return null;
    }

    const beforeIds = new Set(Object.keys(this.snapshot.known));
    this.update({
      requests: {
        ...this.snapshot.requests,
        [key]: {
          payload,
          before: beforeIds,
          sentId: null,
          settledAt: 0,
          problem: null,
        },
      },
    });

    const startedAt = ++this.clock;
    const capturedAuthEpoch = this.authEpoch;
    try {
      const visit = await createVisit(token, this.viewer, payload);
      if (!this.isAlive() || capturedAuthEpoch !== this.authEpoch) return null;
      const arrivedAt = ++this.clock;
      const nextKnown = { ...this.snapshot.known };
      if (!this.acceptVisit(visit, arrivedAt, startedAt, nextKnown)) {
        throw new ApiError(
          'INVALID_RESPONSE',
          'We could not verify the created visit against earlier records.',
          0,
        );
      }
      propagateListingConcealment(nextKnown);
      const text = 'Visit request sent. Status: Pending.';
      const announcement = this.announce(
        {
          visitId: visit.id,
          status: visit.status,
          propertyId: null,
          stayName: null,
          text,
        },
        nextKnown,
      );
      this.update({
        known: nextKnown,
        requests: {
          ...this.snapshot.requests,
          [key]: {
            payload,
            before: beforeIds,
            sentId: visit.id,
            settledAt: arrivedAt,
            problem: null,
          },
        },
        requestDrafts: withoutKey(this.snapshot.requestDrafts, key),
        announcement,
      });
      void client.invalidateQueries({
        queryKey: visitsScopeKey(this.viewer.userId, this.sessionGeneration),
      });
      return visit;
    } catch (error) {
      if (!this.isAlive() || capturedAuthEpoch !== this.authEpoch) return null;
      if (isAccountRefusal(error)) {
        this.applyRefusal(error, client);
        return null;
      }
      const settledAt = ++this.clock;
      const problem = describeFailure(error);
      this.update({
        requests: {
          ...this.snapshot.requests,
          [key]: {
            payload,
            before: beforeIds,
            sentId: null,
            settledAt,
            problem,
          },
        },
      });
      return null;
    }
  }

  async performAction(
    bearer: () => string | null,
    client: QueryClient,
    visit: Visit,
    action: VisitAction,
    payload: VisitActionPayload,
  ): Promise<Visit | null> {
    const existing = this.snapshot.writes[visit.id];
    if (existing && (existing.problem === null || existing.problem.locked)) return null;

    const latestVisit = this.snapshot.known[visit.id]?.visit ?? visit;
    const target = visitActionTarget(this.viewer.role, action, latestVisit.status);
    if (!target) return null;
    if (visitActionNeedsDueTime(this.viewer.role, action) && !isVisitDue(latestVisit, Date.now())) {
      return null;
    }

    if (!onlineManager.isOnline()) {
      const offlineAt = ++this.clock;
      this.needsFreshReadSince = offlineAt;
      this.update({
        needsFreshRead: true,
        writes: {
          ...this.snapshot.writes,
          [visit.id]: {
            action,
            target,
            base: latestVisit.status,
            proposedAt: payload.proposed_datetime ?? null,
            settledAt: offlineAt,
            problem: { message: OFFLINE_MESSAGE, code: 'OFFLINE', locked: false, fields: {} },
          },
        },
      });
      return null;
    }

    if (this.snapshot.needsFreshRead) {
      this.update({
        writes: {
          ...this.snapshot.writes,
          [visit.id]: {
            action,
            target,
            base: latestVisit.status,
            proposedAt: payload.proposed_datetime ?? null,
            settledAt: this.clock,
            problem: {
              message: REFRESH_REQUIRED_MESSAGE,
              code: 'REFRESH_REQUIRED',
              locked: false,
              fields: {},
            },
          },
        },
      });
      return null;
    }

    const token = bearer();
    if (!token) {
      this.applyRefusal(new ApiError('UNAUTHORIZED', 'Please sign in again.', 401), client);
      return null;
    }

    this.update({
      writes: {
        ...this.snapshot.writes,
        [visit.id]: {
          action,
          target,
          base: latestVisit.status,
          proposedAt: payload.proposed_datetime ?? null,
          settledAt: 0,
          problem: null,
        },
      },
      notices: withoutKey(this.snapshot.notices, visit.id),
    });

    const startedAt = ++this.clock;
    const capturedAuthEpoch = this.authEpoch;
    try {
      const updated = await sendVisitAction(token, this.viewer, latestVisit, target, payload);
      if (!this.isAlive() || capturedAuthEpoch !== this.authEpoch) return null;
      const arrivedAt = ++this.clock;
      const nextKnown = { ...this.snapshot.known };
      if (!this.acceptVisit(updated, arrivedAt, startedAt, nextKnown)) {
        throw new ApiError(
          'INVALID_RESPONSE',
          'The server returned visit information that contradicted an earlier update.',
          0,
        );
      }
      propagateListingConcealment(nextKnown);
      const settledVisit = nextKnown[updated.id]?.visit ?? updated;
      const nextRequests = { ...this.snapshot.requests };
      if (
        !isActiveVisitStatus(settledVisit.status) &&
        nextRequests[settledVisit.property_id]?.sentId === settledVisit.id
      ) {
        delete nextRequests[settledVisit.property_id];
      }
      const stayName = settledVisit.property_name;
      const label = VISIT_STATUS_LABELS[settledVisit.status];
      const text = stayName ? `${stayName}. Saved. Status: ${label}.` : `Saved. Status: ${label}.`;
      const announcement = this.announce(
        {
          visitId: settledVisit.id,
          status: settledVisit.status,
          propertyId: settledVisit.property_id,
          stayName,
          text,
        },
        nextKnown,
      );
      this.update({
        known: nextKnown,
        writes: withoutKey(this.snapshot.writes, visit.id),
        requests: nextRequests,
        drafts: withoutKey(this.snapshot.drafts, visit.id),
        notices: {
          ...this.snapshot.notices,
          [visit.id]: `Saved. Status: ${label}.`,
        },
        announcement,
      });
      void client.invalidateQueries({
        queryKey: visitsScopeKey(this.viewer.userId, this.sessionGeneration),
      });
      if (this.viewer.role === 'owner') {
        void client.invalidateQueries({
          queryKey: ownerDashboardQueryKeys.all(this.viewer.userId, this.sessionGeneration),
        });
      }
      return settledVisit;
    } catch (error) {
      if (!this.isAlive() || capturedAuthEpoch !== this.authEpoch) return null;
      if (isAccountRefusal(error)) {
        this.applyRefusal(error, client);
        return null;
      }
      const settledAt = ++this.clock;
      const problem = describeFailure(error);
      this.update({
        writes: {
          ...this.snapshot.writes,
          [visit.id]: {
            action,
            target,
            base: latestVisit.status,
            proposedAt: payload.proposed_datetime ?? null,
            settledAt,
            problem,
          },
        },
      });
      return null;
    }
  }

  /** Explicit status check for an uncertain request or action; scans all pages. */
  async checkStatus(
    bearer: () => string | null,
    client: QueryClient,
    targetKey: { kind: 'visit'; visitId: string } | { kind: 'request'; propertyId: string },
  ): Promise<void> {
    if (this.snapshot.checking !== null) return;
    const key =
      targetKey.kind === 'visit'
        ? targetKey.visitId
        : (canonicalVisitId(targetKey.propertyId) ?? targetKey.propertyId);
    this.update({ checking: key });
    const capturedAuthEpoch = this.authEpoch;
    const pendingWrite =
      targetKey.kind === 'visit' ? this.snapshot.writes[targetKey.visitId] : undefined;
    try {
      const result = await this.readAll(bearer, client, undefined, { allowUnlock: true });
      if (!this.isAlive() || capturedAuthEpoch !== this.authEpoch) return;
      if (targetKey.kind === 'visit') {
        // B1: Only report/settle if this fresh complete read actually returned the visit.
        const latest = !result.incomplete
          ? result.items.find((v) => v.id === targetKey.visitId)
          : undefined;
        if (pendingWrite && latest && !this.snapshot.writes[targetKey.visitId]) {
          const label = VISIT_STATUS_LABELS[latest.status];
          const notice =
            latest.status === pendingWrite.target
              ? `Saved. Status: ${label}.`
              : `Checked with DormioStay. Status: ${label}.`;
          this.update({
            notices: { ...this.snapshot.notices, [targetKey.visitId]: notice },
          });
        }
      } else {
        const req = this.snapshot.requests[key];
        if (req && req.problem?.locked && !result.incomplete && req.settledAt <= result.startedAt) {
          const found = result.items.find(
            (v) => !req.before.has(v.id) && matchesRequest(v, req.payload, true),
          );
          if (found) {
            this.update({
              requests: {
                ...this.snapshot.requests,
                [key]: { ...req, sentId: found.id, problem: null },
              },
              requestDrafts: withoutKey(this.snapshot.requestDrafts, key),
            });
          } else {
            this.update({ requests: withoutKey(this.snapshot.requests, key) });
          }
        }
      }
    } catch {
      // Errors or refusals are handled in readAll.
    } finally {
      if (this.isAlive() && capturedAuthEpoch === this.authEpoch) {
        this.update({ checking: null });
      }
    }
  }
}

let currentSession: NativeVisitsSession | null = null;
onSessionEnd(() => {
  currentSession?.discard();
  currentSession = null;
});
onOwnerAccessCleared((scope, refusal) => {
  if (
    currentSession &&
    currentSession.viewer.role === 'owner' &&
    currentSession.viewer.userId === scope.ownerId &&
    currentSession.sessionGeneration === scope.sessionGeneration
  ) {
    currentSession.clearForOwnerAccessChange(scope.client, refusal);
  }
});

export function getVisitsSession(
  viewer: VisitViewer,
  sessionGeneration: number,
): NativeVisitsSession {
  if (
    !currentSession ||
    currentSession.viewer.userId !== viewer.userId ||
    currentSession.viewer.role !== viewer.role ||
    currentSession.sessionGeneration !== sessionGeneration
  ) {
    currentSession?.discard(false);
    currentSession = new NativeVisitsSession(viewer, sessionGeneration);
  }
  return currentSession;
}

export function clearVisitsSessionStore(): void {
  currentSession?.discard();
  currentSession = null;
}

export function useVisitsSession(
  viewer: VisitViewer | null,
  sessionGeneration: number,
): [NativeVisitsSession | null, Snapshot] {
  const session = viewer && viewer.userId ? getVisitsSession(viewer, sessionGeneration) : null;
  const snapshot = useSyncExternalStore(
    (listener) => (session ? session.subscribe(listener) : () => {}),
    () => (session ? session.getSnapshot() : EMPTY),
    () => (session ? session.getSnapshot() : EMPTY),
  );
  useEffect(() => {
    if (snapshot.announcement) {
      AccessibilityInfo.announceForAccessibility(snapshot.announcement);
    }
  }, [snapshot.announcement]);
  return [session, snapshot];
}

export function hasActiveVisitForProperty(
  known: Readonly<Record<string, KnownVisit>>,
  propertyId: string,
): boolean {
  const cid = canonicalVisitId(propertyId);
  if (!cid) return false;
  return Object.values(known).some(
    (k) => k.visit.property_id === cid && isActiveVisitStatus(k.visit.status),
  );
}

export function visibleOwnerPhone(visit: Visit, write: VisitWrite | undefined): string | null {
  // B2: suppress owner phone while a write is in-flight OR uncertain/locked.
  if (write && (write.problem === null || write.problem.locked)) return null;
  if (visit.property_name === null) return null;
  return revealsOwnerPhone(visit.status) ? visit.owner_phone : null;
}

export function useVisitsQueryClient() {
  return useQueryClient();
}

export { normalizeVisitText, isSameInstant, canVisitReach };
