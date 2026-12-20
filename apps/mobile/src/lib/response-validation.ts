import { z } from 'zod';
import { strictApiTimestamp } from '../../../property-detail';
import { ApiError } from './api-client';

/** Any UUID the API can send; `z.uuid()` also insists on RFC version bits. */
export const apiId = z.guid();

/** The one form of a UUID used in keys and comparisons. The server writes lower case. */
export const canonicalId = (id: string) => id.toLowerCase();

export const isSameId = (id: string, other: string) => canonicalId(id) === canonicalId(other);

/** A real, timezone-aware API timestamp. Checked only: the original string is what gets used. */
export const apiTimestamp = z.string().refine((value) => strictApiTimestamp(value) !== null);

/**
 * Whether one API timestamp is a strictly later instant than another, in any timezones. A `Date`
 * holds milliseconds only, so the fraction is compared separately, to the nanosecond.
 */
export function isLaterInstant(value: string, than: string): boolean {
  const [seconds, fraction] = splitInstant(value);
  const [thanSeconds, thanFraction] = splitInstant(than);
  return seconds === thanSeconds ? fraction > thanFraction : seconds > thanSeconds;
}

/** Whether two API timestamps name the same instant, however each is written. */
export function isSameInstant(value: string, other: string): boolean {
  return !isLaterInstant(value, other) && !isLaterInstant(other, value);
}

function splitInstant(value: string): [wholeSeconds: number, nanoseconds: number] {
  const fraction = /\.(\d+)/.exec(value)?.[1] ?? '';
  return [Date.parse(value.replace(/\.\d+/, '')), Number(fraction.padEnd(9, '0'))];
}

export const bedCounts = {
  total_beds: z.number().int().min(1),
  available_beds: z.number().int().min(0),
};

export const withinCapacity = (room: { total_beds: number; available_beds: number }) =>
  room.available_beds <= room.total_beds;

/** No two items share an id. */
export const haveUniqueIds = (items: readonly { id: string }[]) =>
  new Set(items.map((item) => canonicalId(item.id))).size === items.length;

/** The identity, version, counts and activation of a room, as last accepted from the server. */
export interface KnownRoom {
  property_id: string;
  total_beds: number;
  available_beds: number;
  is_active: boolean;
  updated_at: string;
}

/** Whether `next` cannot follow what is known: another listing, an older version, or other values. */
export function contradictsKnownRoom(known: KnownRoom, next: KnownRoom): boolean {
  return (
    !isSameId(known.property_id, next.property_id) ||
    isLaterInstant(known.updated_at, next.updated_at) ||
    (isSameInstant(known.updated_at, next.updated_at) &&
      (known.total_beds !== next.total_beds ||
        known.available_beds !== next.available_beds ||
        known.is_active !== next.is_active))
  );
}

/** Reports a success that cannot be used like an unreadable one, so a write stays unconfirmed. */
export const invalidResponse = () =>
  new ApiError('INVALID_RESPONSE', 'The server returned an unreadable response.', 200);

/**
 * Returns `data` itself, unchanged, if it has the expected shape. Extra fields are allowed. An
 * unusable success is reported like an unreadable one, so a write that got it stays unconfirmed.
 */
export function checkResponse<T>(schema: z.ZodType, data: T): T {
  if (!schema.safeParse(data).success) throw invalidResponse();
  return data;
}
