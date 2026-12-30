import { onlineManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { ApiError } from './api-client';
import { captureSessionGeneration } from './authorization-generation';
import {
  ownerDashboardScopeKey,
  updateRoomAvailability,
  type OwnerDashboardResponse,
  type OwnerDashboardRoomItem,
  type RoomAvailabilityUpdateResponse,
} from './owner-dashboard-api';
import { ownerPropertiesQueryKey } from './properties-api';

/** Failures after which the server may or may not have applied the write. */
const UNCERTAIN_CODES = new Set(['NETWORK_ERROR', 'TIMEOUT', 'INVALID_RESPONSE', 'HTTP_ERROR']);
const OFFLINE_MESSAGE =
  'You’re offline, so nothing was sent. Your change is still here — save it again once you reconnect.';
const UNCERTAIN_MESSAGE =
  'Could not confirm whether the update saved. Refresh to check the latest server state before retrying.';

export interface AvailabilityProblem {
  message: string;
  tone: 'conflict' | 'error';
  /** Editing stays locked until server state read after the write settled has been loaded. */
  locked: boolean;
}

/** The latest write of one room that is still in flight or failed. */
export interface RoomWrite {
  beds: number;
  expectedUpdatedAt: string;
  /** Null while the request is in flight. */
  problem: AvailabilityProblem | null;
  settledAt: number;
  refreshFailed: boolean;
}

interface SavedNotice {
  text: string;
  version: string;
}

interface Snapshot {
  writes: Readonly<Record<string, RoomWrite>>;
  saved: Readonly<Record<string, SavedNotice>>;
  announcement: string;
  /** The server refused this account; protected content stays hidden until access is retried. */
  refused: ApiError | null;
}

const EMPTY: Snapshot = { writes: {}, saved: {}, announcement: '', refused: null };

/** 401/403 about the account itself, not about this request's CSRF token or origin. */
export function isAccessRefusal(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.status === 401 || error.status === 403) &&
    !error.code.startsWith('CSRF_') &&
    error.code !== 'FORBIDDEN_ORIGIN'
  );
}

function describeFailure(error: unknown): AvailabilityProblem {
  if (!(error instanceof ApiError) || error.status >= 500 || UNCERTAIN_CODES.has(error.code))
    return { message: UNCERTAIN_MESSAGE, tone: 'error', locked: true };
  // The room or listing is no longer what the editor shows.
  if (error.status === 409 || error.status === 404)
    return { message: error.message, tone: 'conflict', locked: true };
  return { message: error.message, tone: 'error', locked: false };
}

function without<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

/**
 * Availability writes and dashboard access of one Owner authorization.
 *
 * It lives outside React because the owner can leave the dashboard and return in the same session:
 * a write that is still in flight, or whose result is unknown, must keep its room locked in the
 * remounted page. Writes are sent once, directly, and never queued or replayed.
 */
export class OwnerAvailabilitySession {
  private snapshot = EMPTY;
  private listeners = new Set<() => void>();
  private readonly sessionCurrent = captureSessionGeneration();
  private generation = 0;
  /** Orders reads against writes: only a read started after a write settled can reconcile it. */
  private clock = 0;

  constructor(
    private readonly client: QueryClient,
    private readonly ownerId: string,
    private readonly userStatus: string,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;

  /** Whether a newly mounted page of this account may continue with this state. */
  continues(ownerId: string, userStatus: string) {
    return (
      this.ownerId === ownerId &&
      this.userStatus === userStatus &&
      this.sessionCurrent() &&
      this.snapshot.refused === null
    );
  }

  private update(change: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }

  private capture() {
    const captured = this.generation;
    return () =>
      this.generation === captured && this.sessionCurrent() && sessions.get(this.client) === this;
  }

  /** Ends this authorization: late answers are ignored and its private state is discarded. */
  end(refused: ApiError | null = null) {
    this.generation += 1;
    this.client.removeQueries({ queryKey: ownerDashboardScopeKey(this.ownerId) });
    this.update({ ...EMPTY, refused });
  }

  retryAccess = () => this.update({ refused: null });

  /** Runs a dashboard read, then reconciles settled writes or applies an access refusal. */
  async read(
    load: () => Promise<OwnerDashboardResponse>,
    signal: AbortSignal,
  ): Promise<OwnerDashboardResponse> {
    const isCurrent = this.capture();
    const startedAt = ++this.clock;
    try {
      const data = await load();
      if (isCurrent() && !signal.aborted) this.reconcile(data, startedAt);
      return data;
    } catch (error) {
      if (isCurrent() && !signal.aborted) {
        if (isAccessRefusal(error)) this.end(error);
        else this.markRefreshFailed(startedAt);
      }
      throw error;
    }
  }

  private reconcile(data: OwnerDashboardResponse, startedAt: number) {
    let { writes, saved } = this.snapshot;
    const properties = Array.isArray(data?.properties) ? data.properties : [];
    for (const room of properties.flatMap((property) =>
      Array.isArray(property?.rooms) ? property.rooms : [],
    )) {
      const write = writes[room.id];
      // Unlock even when the version is unchanged: that means the write never applied. An
      // unlocked problem only describes the version it was shown for.
      if (
        write?.problem &&
        write.settledAt < startedAt &&
        (write.problem.locked || write.expectedUpdatedAt !== room.updated_at)
      )
        writes = without(writes, room.id);
      const notice = saved[room.id];
      if (notice && !write && notice.version !== room.updated_at) saved = without(saved, room.id);
    }
    if (writes !== this.snapshot.writes || saved !== this.snapshot.saved)
      this.update({ writes, saved });
  }

  private markRefreshFailed(startedAt: number) {
    const writes = Object.entries(this.snapshot.writes).map(([id, write]) => [
      id,
      write.problem?.locked && write.settledAt < startedAt
        ? { ...write, refreshFailed: true }
        : write,
    ]);
    if (writes.length > 0)
      this.update({ writes: Object.fromEntries(writes) as Snapshot['writes'] });
  }

  private setWrite(roomId: string, write: RoomWrite) {
    this.update({ writes: { ...this.snapshot.writes, [roomId]: write } });
  }

  /** Clears feedback that does not lock the room, when the Owner keeps editing. */
  dismiss = (roomId: string) => {
    if (this.snapshot.writes[roomId]?.problem?.locked === false)
      this.update({ writes: without(this.snapshot.writes, roomId) });
  };

  save = async (propertyName: string, room: OwnerDashboardRoomItem, beds: number) => {
    const existing = this.snapshot.writes[room.id];
    if (existing && (existing.problem === null || existing.problem.locked)) return;
    const isCurrent = this.capture();
    const write: RoomWrite = {
      beds,
      expectedUpdatedAt: room.updated_at,
      problem: null,
      settledAt: 0,
      refreshFailed: false,
    };
    const fail = (problem: AvailabilityProblem) =>
      this.setWrite(room.id, { ...write, problem, settledAt: ++this.clock });

    this.update({ announcement: '', saved: without(this.snapshot.saved, room.id) });
    if (!onlineManager.isOnline() || !navigator.onLine) {
      fail({ message: OFFLINE_MESSAGE, tone: 'error', locked: false });
      return;
    }
    this.setWrite(room.id, write);
    let response: RoomAvailabilityUpdateResponse;
    try {
      response = await updateRoomAvailability(room.id, {
        available_beds: beds,
        expected_updated_at: room.updated_at,
      });
    } catch (error) {
      if (!isCurrent()) return;
      if (isAccessRefusal(error)) this.end(error);
      else fail(describeFailure(error));
      return;
    }
    if (!isCurrent()) return;
    // A read that started before this write settled may hold the old value; discard it.
    const queryKey = ownerDashboardScopeKey(this.ownerId);
    await this.client.cancelQueries({ queryKey });
    if (!isCurrent()) return;
    this.applySaved(propertyName, response);
    void this.client.invalidateQueries({ queryKey });
    void this.client.invalidateQueries({ queryKey: ownerPropertiesQueryKey(this.ownerId) });
  };

  private applySaved(propertyName: string, update: RoomAvailabilityUpdateResponse) {
    const { room } = update;
    this.client.setQueriesData<OwnerDashboardResponse>(
      { queryKey: ownerDashboardScopeKey(this.ownerId) },
      (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          needs_attention: {
            ...prev.needs_attention,
            stale_availability: prev.needs_attention.stale_availability.filter(
              (item) => item.property_id !== update.property_id,
            ),
          },
          properties: prev.properties.map((prop) => {
            if (prop.id !== update.property_id) return prop;
            const rooms = prop.rooms.map((r) =>
              r.id === room.id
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
        ? 'Saved: Currently full (0 beds)'
        : `Saved: ${room.available_beds} of ${room.total_beds} beds available`;
    this.update({
      writes: without(this.snapshot.writes, room.id),
      saved: { ...this.snapshot.saved, [room.id]: { text, version: room.updated_at } },
      announcement: `${propertyName}. ${text}`,
    });
  }

  /** Re-reads the dashboard; resolves to whether this room may be edited again. */
  refresh = async (roomId: string): Promise<boolean> => {
    const write = this.snapshot.writes[roomId];
    if (write) this.setWrite(roomId, { ...write, refreshFailed: false });
    await this.client.refetchQueries({
      queryKey: ownerDashboardScopeKey(this.ownerId),
      type: 'active',
    });
    return this.snapshot.writes[roomId] === undefined;
  };
}

const sessions = new WeakMap<QueryClient, OwnerAvailabilitySession>();

/** The availability session of this account, continued across remounts while it is in force. */
export function useOwnerAvailabilitySession(ownerId: string, userStatus: string) {
  const client = useQueryClient();
  const [session] = useState(() => {
    const existing = sessions.get(client);
    if (existing?.continues(ownerId, userStatus)) return existing;
    const created = new OwnerAvailabilitySession(client, ownerId, userStatus);
    sessions.set(client, created);
    return created;
  });
  return [session, useSyncExternalStore(session.subscribe, session.getSnapshot)] as const;
}
