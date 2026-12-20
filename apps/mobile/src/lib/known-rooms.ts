import type { QueryClient } from '@tanstack/react-query';
import type { OwnerScope } from './owner-access';
import {
  canonicalId,
  contradictsKnownRoom,
  invalidResponse,
  isSameId,
  type KnownRoom,
} from './response-validation';
import { onSessionEnd } from './session-end';

/**
 * The newest state of each room that any Owner screen has accepted in one native session.
 *
 * Availability and the wizard read the same rooms through different endpoints. Both check their
 * answers here, so neither can replace what the other already knows with something older.
 */
interface Known {
  rooms: Map<string, KnownRoom>;
  /** Listings whose latest complete detail left out a known room. */
  incomplete: Set<string>;
}
type ApiRoom = KnownRoom & { id: string };

let sessions = new WeakMap<QueryClient, Map<string, Known>>();
const listeners = new Set<() => void>();
onSessionEnd(() => {
  sessions = new WeakMap();
});

function knownTo({ client, ownerId, sessionGeneration }: OwnerScope): Known {
  const key = `${ownerId}:${sessionGeneration}`;
  const owned = sessions.get(client) ?? new Map<string, Known>();
  sessions.set(client, owned);
  const known = owned.get(key) ?? { rooms: new Map(), incomplete: new Set() };
  owned.set(key, known);
  return known;
}

export function contradictsKnown(scope: OwnerScope, room: ApiRoom): boolean {
  const known = knownTo(scope).rooms.get(canonicalId(room.id));
  return known !== undefined && contradictsKnownRoom(known, room);
}

/** Remembers `rooms`, or rejects the whole answer if one of them contradicts what is known. */
export function acceptRooms(scope: OwnerScope, rooms: readonly ApiRoom[]): void {
  if (rooms.some((room) => contradictsKnown(scope, room))) throw invalidResponse();
  const known = knownTo(scope).rooms;
  for (const { id, property_id, total_beds, available_beds, is_active, updated_at } of rooms)
    known.set(canonicalId(id), {
      property_id,
      total_beds,
      available_beds,
      is_active,
      updated_at,
    });
}

/**
 * Accepts the complete detail of one listing. The server deactivates rooms but never deletes them,
 * and a detail lists inactive rooms too, so an answer without a known room cannot be current. It
 * is rejected, and the listing counts as incomplete until a complete detail is accepted.
 *
 * Only for complete details. The dashboard leaves out inactive rooms by contract.
 */
export function acceptListing(
  scope: OwnerScope,
  listing: { id: string; rooms: readonly ApiRoom[] },
): void {
  const { rooms, incomplete } = knownTo(scope);
  const answered = new Set(listing.rooms.map((room) => canonicalId(room.id)));
  const omits = [...rooms].some(
    ([id, room]) => isSameId(room.property_id, listing.id) && !answered.has(id),
  );
  if (omits) {
    incomplete.add(canonicalId(listing.id));
  } else {
    acceptRooms(scope, listing.rooms);
    incomplete.delete(canonicalId(listing.id));
  }
  listeners.forEach((listener) => listener());
  if (omits) throw invalidResponse();
}

export const isListingIncomplete = (scope: OwnerScope, propertyId: string | undefined) =>
  propertyId !== undefined && knownTo(scope).incomplete.has(canonicalId(propertyId));

export function subscribeToKnownRooms(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
