import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';
import { onlineManager, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { ApiError } from './api-client';
import { acceptRooms, contradictsKnown } from './known-rooms';
import {
  OwnerCredentialUnavailableError,
  readOwnerData,
  refuseIfAccountDenied,
  takeOwnerCredential,
  type OwnerScope,
} from './owner-access';
import {
  ownerDashboardQueryKeys,
  updateRoomAvailability,
  type OwnerDashboardResponse,
  type OwnerDashboardRoomItem,
  type RoomAvailabilityUpdateResponse,
} from './owner-dashboard-api';
import { ownerPropertyQueryKeys, type OwnerPropertyDetail } from './owner-properties-api';
import {
  getWizardSessionState,
  isOperationOwned,
  isUncertainWriteError,
} from './owner-wizard-session';
import { canonicalId, invalidResponse, isSameId } from './response-validation';
import { onSessionEnd } from './session-end';

const OFFLINE_MESSAGE =
  'You’re offline, so nothing was sent. Your change is still here. Save it again once you reconnect.';
const UNCERTAIN_MESSAGE =
  'We couldn’t confirm whether this update was saved. Refresh to see the latest count before trying again.';

export interface AvailabilityProblem {
  message: string;
  tone: 'warning' | 'error';
  /** Editing stays locked until server state read after the write settled has been loaded. */
  locked: boolean;
}

/** The latest write of one room that is still in flight or failed. */
export interface RoomWrite {
  expectedUpdatedAt: string;
  /** Null while the request is in flight. */
  problem: AvailabilityProblem | null;
  settledAt: number;
  refreshFailed: boolean;
}

/** Identifies one room of one listing in every record below. */
export const roomKey = (room: { id: string; property_id: string }) =>
  `${canonicalId(room.property_id)}:${canonicalId(room.id)}`;

const listingOf = (key: string) => key.split(':')[0]!;

/** Every record is keyed by `roomKey`. */
interface Snapshot {
  writes: Readonly<Record<string, RoomWrite>>;
  /** Unsaved counts, each valid only for the room version it was entered against. */
  drafts: Readonly<Record<string, { beds: number; version: string }>>;
  saved: Readonly<Record<string, { text: string; version: string }>>;
}

const EMPTY: Snapshot = { writes: {}, drafts: {}, saved: {} };

function describeFailure(error: unknown): AvailabilityProblem {
  if (isUncertainWriteError(error) || !(error instanceof ApiError))
    return { message: UNCERTAIN_MESSAGE, tone: 'error', locked: true };
  // The room or listing is no longer what the editor shows.
  if (error.status === 409 || error.status === 404)
    return { message: error.message, tone: 'warning', locked: true };
  return { message: error.message, tone: 'error', locked: false };
}

/** The count shown for a room: the Owner's unsaved one for this version, else the server's. */
export function shownBeds(drafts: Snapshot['drafts'], room: OwnerDashboardRoomItem): number {
  const draft = drafts[roomKey(room)];
  return draft?.version === room.updated_at ? draft.beds : room.available_beds;
}

function without<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

/**
 * Availability writes and unsaved counts of one native Owner session: the T-23 Web session,
 * adapted to tabs that stay mounted and to the authorization shared with the wizard.
 *
 * It lives outside React, so a write that is in flight or unconfirmed keeps its room locked when
 * the screen remounts. Writes are sent once, directly, and never queued or replayed.
 */
export class OwnerAvailabilitySession {
  private snapshot = EMPTY;
  private listeners = new Set<() => void>();
  /** Orders reads against writes: only a read started after a write settled can reconcile it. */
  private clock = 0;

  constructor(
    readonly scope: OwnerScope,
    readonly accountStatus: string,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;

  private update(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }

  /** False once the Owner signed out, or another session replaced this one. */
  private isAlive() {
    return current === this;
  }

  private dashboardKey() {
    return ownerDashboardQueryKeys.all(this.scope.ownerId, this.scope.sessionGeneration);
  }

  discard() {
    this.update(EMPTY);
  }

  /**
   * Runs a dashboard read, then reconciles the writes that settled before it started. An answer
   * that contradicts a newer known room is unusable as a whole: it settles and caches nothing.
   *
   * A failure is reported only on the listings that `request` was to bring up to date: the
   * selected one, or those its page last showed.
   */
  async read(
    bearer: () => string | null,
    load: (token: string) => Promise<OwnerDashboardResponse>,
    signal: AbortSignal,
    request: { queryKey: QueryKey; propertyId?: string | undefined },
  ): Promise<OwnerDashboardResponse> {
    const startedAt = ++this.clock;
    try {
      const data = await readOwnerData(this.scope, bearer, load);
      if (this.isAlive() && !signal.aborted) {
        const rooms = data.properties.flatMap((property) => property.rooms);
        acceptRooms(this.scope, rooms);
        this.reconcile(rooms, startedAt);
      }
      return data;
    } catch (error) {
      if (this.isAlive() && !signal.aborted) this.markRefreshFailed(startedAt, request);
      throw error;
    }
  }

  private reconcile(rooms: OwnerDashboardRoomItem[], startedAt: number) {
    let { writes, saved } = this.snapshot;
    for (const room of rooms) {
      const key = roomKey(room);
      const write = writes[key];
      // Unlock even when the version is unchanged: that means the write never applied. An
      // unlocked problem only describes the version it was shown for.
      if (
        write?.problem &&
        write.settledAt < startedAt &&
        (write.problem.locked || write.expectedUpdatedAt !== room.updated_at)
      )
        writes = without(writes, key);
      const notice = saved[key];
      if (notice && notice.version !== room.updated_at) saved = without(saved, key);
    }
    if (writes !== this.snapshot.writes || saved !== this.snapshot.saved)
      this.update({ writes, saved });
  }

  private markRefreshFailed(
    startedAt: number,
    { queryKey, propertyId }: { queryKey: QueryKey; propertyId?: string | undefined },
  ) {
    const shown = this.scope.client.getQueryData<OwnerDashboardResponse>(queryKey);
    const covered = new Set(
      propertyId
        ? [canonicalId(propertyId)]
        : shown?.properties.map((property) => canonicalId(property.id)),
    );
    let { writes } = this.snapshot;
    for (const [key, write] of Object.entries(writes))
      if (covered.has(listingOf(key)) && write.problem?.locked && write.settledAt < startedAt)
        writes = { ...writes, [key]: { ...write, refreshFailed: true } };
    if (writes !== this.snapshot.writes) this.update({ writes });
  }

  private setWrite(key: string, write: RoomWrite) {
    this.update({ writes: { ...this.snapshot.writes, [key]: write } });
  }

  private isBusy(key: string) {
    const write = this.snapshot.writes[key];
    return write !== undefined && (write.problem === null || write.problem.locked);
  }

  /** Changes the shown count by `delta`, so quick repeated taps all count. */
  adjust = (room: OwnerDashboardRoomItem, delta: number) =>
    this.setDraft(room, shownBeds(this.snapshot.drafts, room) + delta);

  /** Records the count the Owner entered. Ignored while the room is saving or locked. */
  setDraft = (room: OwnerDashboardRoomItem, beds: number) => {
    const key = roomKey(room);
    if (this.isBusy(key)) return;
    const bounded = Math.max(0, Math.min(room.total_beds, beds));
    this.update({
      writes: without(this.snapshot.writes, key),
      drafts:
        bounded === room.available_beds
          ? without(this.snapshot.drafts, key)
          : {
              ...this.snapshot.drafts,
              [key]: { beds: bounded, version: room.updated_at },
            },
    });
  };

  /** Sends the shown count, or confirms the current one when nothing was changed. */
  save = async (
    propertyName: string,
    room: OwnerDashboardRoomItem,
    bearer: () => string | null,
  ) => {
    const key = roomKey(room);
    if (!this.isAlive() || this.isBusy(key)) return;
    const { ownerId, sessionGeneration, client } = this.scope;
    const epoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const isOwned = () => this.isAlive() && isOperationOwned(ownerId, sessionGeneration, epoch);
    if (!isOwned()) return;

    // What the editor shows is at least what the server had. Anything newer is kept.
    if (!contradictsKnown(this.scope, room)) acceptRooms(this.scope, [room]);
    const beds = shownBeds(this.snapshot.drafts, room);
    const write: RoomWrite = {
      expectedUpdatedAt: room.updated_at,
      problem: null,
      settledAt: 0,
      refreshFailed: false,
    };
    const fail = (problem: AvailabilityProblem) => {
      this.setWrite(key, { ...write, problem, settledAt: ++this.clock });
      AccessibilityInfo.announceForAccessibility(`${propertyName}. ${problem.message}`);
    };

    this.update({ saved: without(this.snapshot.saved, key) });
    let token: string;
    try {
      token = takeOwnerCredential(bearer);
    } catch {
      const { message } = new OwnerCredentialUnavailableError();
      fail({ message, tone: 'error', locked: false });
      return;
    }
    if (!onlineManager.isOnline()) {
      fail({ message: OFFLINE_MESSAGE, tone: 'error', locked: false });
      return;
    }

    this.setWrite(key, write);
    let response: RoomAvailabilityUpdateResponse;
    try {
      response = await updateRoomAvailability(token, room, {
        available_beds: beds,
        expected_updated_at: room.updated_at,
      });
    } catch (error) {
      if (!this.isAlive()) return;
      if (!isOwned()) this.settleObsolete(key, write);
      else if (refuseIfAccountDenied(this.scope, epoch, error))
        this.update({ writes: without(this.snapshot.writes, key) });
      else fail(describeFailure(error));
      return;
    }
    if (!this.isAlive()) return;
    const detail = {
      queryKey: ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, response.property_id),
    };
    let detailInterrupted = false;
    if (isOwned()) {
      detailInterrupted = client.isFetching(detail) > 0;
      // A read that started before this write settled may hold the old value; discard it.
      await Promise.all([
        client.cancelQueries({ queryKey: this.dashboardKey() }),
        client.cancelQueries(detail),
        client.cancelQueries({ queryKey: ownerPropertyQueryKeys.list(ownerId, sessionGeneration) }),
      ]);
      if (!this.isAlive()) return;
    }
    if (!isOwned()) {
      this.settleObsolete(key, write);
      return;
    }
    // A read may have shown a newer version while this save was out. Its answer is old by now.
    if (contradictsKnown(this.scope, response.room)) {
      fail(describeFailure(invalidResponse()));
      return;
    }
    acceptRooms(this.scope, [response.room]);
    this.applySaved(propertyName, response);
    void client.invalidateQueries({ queryKey: this.dashboardKey() });
    this.syncPropertyCaches(response);
    // The wizard was waiting for the read that was discarded, so it still needs a current one.
    if (detailInterrupted)
      void client.refetchQueries({ ...detail, type: 'active' }, { cancelRefetch: false });
  };

  /**
   * The answer to a write sent under an authorization that has since been refused. It is not
   * trusted, but the request is over: only a read started from now on may unlock the room.
   */
  private settleObsolete(key: string, write: RoomWrite) {
    if (this.snapshot.writes[key] !== write) return;
    this.setWrite(key, {
      ...write,
      problem: { message: UNCERTAIN_MESSAGE, tone: 'error', locked: true },
      settledAt: ++this.clock,
    });
    void this.scope.client.invalidateQueries({ queryKey: this.dashboardKey() });
  }

  private applySaved(propertyName: string, update: RoomAvailabilityUpdateResponse) {
    const { room } = update;
    const key = roomKey(room);
    this.scope.client.setQueriesData<OwnerDashboardResponse>(
      { queryKey: this.dashboardKey() },
      (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          needs_attention: {
            ...prev.needs_attention,
            stale_availability: prev.needs_attention.stale_availability.filter(
              (item) => !isSameId(item.property_id, update.property_id),
            ),
          },
          properties: prev.properties.map((prop) => {
            if (!isSameId(prop.id, update.property_id)) return prop;
            const rooms = prop.rooms.map((r) =>
              isSameId(r.id, room.id)
                ? { ...r, available_beds: room.available_beds, updated_at: room.updated_at }
                : r,
            );
            return {
              ...prop,
              last_availability_update_at: update.last_availability_update_at,
              is_availability_stale: update.is_availability_stale,
              available_beds: rooms.reduce((sum, r) => sum + r.available_beds, 0),
              rooms,
            };
          }),
        };
      },
    );
    const text =
      room.available_beds === 0
        ? 'Saved: currently full (0 beds available)'
        : `Saved: ${room.available_beds} of ${room.total_beds} beds available`;
    this.update({
      writes: without(this.snapshot.writes, key),
      drafts: without(this.snapshot.drafts, key),
      saved: { ...this.snapshot.saved, [key]: { text, version: room.updated_at } },
    });
    AccessibilityInfo.announceForAccessibility(`${propertyName}. ${text}`);
  }

  /** Brings the T-21M property caches up to date with a saved room. */
  private syncPropertyCaches(update: RoomAvailabilityUpdateResponse) {
    const { client, ownerId, sessionGeneration } = this.scope;
    const patch = (property: OwnerPropertyDetail): OwnerPropertyDetail =>
      isSameId(property.id, update.property_id)
        ? {
            ...property,
            last_availability_update_at: update.last_availability_update_at,
            rooms: property.rooms.map((r) => (isSameId(r.id, update.room.id) ? update.room : r)),
          }
        : property;
    client.setQueriesData<OwnerPropertyDetail | OwnerPropertyDetail[]>(
      { queryKey: ownerPropertyQueryKeys.all(ownerId, sessionGeneration) },
      (prev) => (Array.isArray(prev) ? prev.map(patch) : prev && patch(prev)),
    );
    void client.invalidateQueries({
      queryKey: ownerPropertyQueryKeys.list(ownerId, sessionGeneration),
    });
    // An open wizard re-reads its listing when it is next shown. Refetching it here, behind
    // another tab, could reset a step that holds unsaved input.
    void client.invalidateQueries({
      queryKey: ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, update.property_id),
      refetchType: 'none',
    });
  }

  /** Re-reads the dashboard; resolves to whether this room may be edited again. */
  refresh = async (propertyName: string, room: OwnerDashboardRoomItem): Promise<boolean> => {
    const key = roomKey(room);
    const write = this.snapshot.writes[key];
    if (write) this.setWrite(key, { ...write, refreshFailed: false });
    await this.scope.client.refetchQueries({ queryKey: this.dashboardKey(), type: 'active' });
    const unlocked = !this.isBusy(key);
    if (this.isAlive())
      AccessibilityInfo.announceForAccessibility(
        unlocked
          ? `${propertyName}. Latest availability loaded.`
          : `${propertyName}. The latest availability could not be loaded.`,
      );
    return unlocked;
  };
}

let current: OwnerAvailabilitySession | null = null;

/** The availability session in force, continued across remounts of the same authorization. */
function sessionFor(scope: OwnerScope, accountStatus: string): OwnerAvailabilitySession {
  if (
    current === null ||
    current.scope.client !== scope.client ||
    current.scope.ownerId !== scope.ownerId ||
    current.scope.sessionGeneration !== scope.sessionGeneration ||
    current.accountStatus !== accountStatus
  )
    current = new OwnerAvailabilitySession(scope, accountStatus);
  return current;
}

/** Ends the session at sign-out: locks and unsaved counts are dropped, late answers ignored. */
export function endOwnerAvailabilitySession(): void {
  const ended = current;
  current = null;
  ended?.discard();
}

onSessionEnd(endOwnerAvailabilitySession);

export function useOwnerAvailabilitySession(
  ownerId: string,
  sessionGeneration: number,
  accountStatus: string,
) {
  const client = useQueryClient();
  const session = sessionFor({ client, ownerId, sessionGeneration }, accountStatus);
  return [session, useSyncExternalStore(session.subscribe, session.getSnapshot)] as const;
}
