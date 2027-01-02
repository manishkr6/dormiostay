import { z } from 'zod';
import { apiClient } from './client';
import {
  propertyStatusSchema,
  roomSchema,
  type PropertyStatus,
  type PropertyVerificationStatus,
  type RoomConfiguration,
  type SharingType,
} from './owner-properties-api';
import {
  apiId,
  apiTimestamp,
  bedCounts,
  canonicalId,
  checkResponse,
  haveUniqueIds,
  isLaterInstant,
  isSameId,
  isSameInstant,
  withinCapacity,
} from './response-validation';

export interface OwnerListingCounts {
  total: number;
  draft: number;
  pending_review: number;
  changes_requested: number;
  approved: number;
  rejected: number;
  suspended: number;
  archived: number;
}

export interface StaleAvailabilityAttentionItem {
  property_id: string;
  property_name: string;
  last_availability_update_at: string | null;
}

export interface PendingVisitsAttentionItem {
  property_id: string;
  property_name: string;
  pending_count: number;
}

export interface ChangesRequestedAttentionItem {
  property_id: string;
  property_name: string;
  review_notes: string | null;
}

/** The server returns at most this many items per attention list, without saying so. */
export const ATTENTION_LIST_LIMIT = 25;

export interface OwnerNeedsAttention {
  stale_availability: StaleAvailabilityAttentionItem[];
  pending_visits: PendingVisitsAttentionItem[];
  changes_requested: ChangesRequestedAttentionItem[];
}

export interface OwnerDashboardRoomItem {
  id: string;
  property_id: string;
  sharing_type: SharingType;
  monthly_rent: number;
  total_beds: number;
  available_beds: number;
  is_active: boolean;
  /** Opaque concurrency token. A JavaScript `Date` would drop its microseconds. */
  updated_at: string;
}

export interface OwnerDashboardPropertyItem {
  id: string;
  name: string;
  slug: string;
  status: PropertyStatus;
  verification_status: PropertyVerificationStatus;
  cover_image_url?: string | null;
  public_address_text: string | null;
  last_availability_update_at: string | null;
  is_availability_stale: boolean;
  updated_at: string;
  total_beds: number;
  available_beds: number;
  pending_visit_count: number;
  review_notes: string | null;
  rejection_reason: string | null;
  suspension_reason: string | null;
  rooms: OwnerDashboardRoomItem[];
}

export interface OwnerDashboardResponse {
  listing_counts: OwnerListingCounts;
  pending_visit_requests_count: number;
  enquiries: { supported: false; count: null; label: string };
  stale_threshold_days: number;
  needs_attention: OwnerNeedsAttention;
  properties: OwnerDashboardPropertyItem[];
  total_properties: number;
  limit: number;
  offset: number;
}

export interface RoomAvailabilityUpdatePayload {
  available_beds: number;
  expected_updated_at: string;
}

export interface RoomAvailabilityUpdateResponse {
  room: RoomConfiguration;
  property_id: string;
  last_availability_update_at: string;
  is_availability_stale: boolean;
}

export const DASHBOARD_PAGE_SIZE = 20;
/** Largest `offset` the endpoint accepts. */
export const DASHBOARD_MAX_OFFSET = 5000;

export type OwnerAnalyticsRange = '30d' | '90d' | '6m';

export interface OwnerAnalyticsBucket {
  period_start: string;
  views: number;
  visits: number;
}

export interface OwnerAnalyticsProperty {
  property_id: string;
  view_count: number;
  visit_count: number;
}

export interface OwnerAnalyticsResponse {
  range: OwnerAnalyticsRange;
  bucket: 'day' | 'month';
  period_start: string;
  period_end: string;
  views_total: number;
  views_previous_period: number;
  visits_total: number;
  views_series: OwnerAnalyticsBucket[];
  properties: OwnerAnalyticsProperty[];
}

export const ownerAnalyticsQueryKeys = {
  range: (ownerId: string, sessionGeneration: number, range: OwnerAnalyticsRange) =>
    ['owner-analytics', ownerId, sessionGeneration, range] as const,
};

export const ownerDashboardQueryKeys = {
  /** Prefix of every cached page and single selected listing of one Owner session. */
  all: (ownerId: string, sessionGeneration: number) =>
    ['owner-dashboard', ownerId, sessionGeneration] as const,
  page: (ownerId: string, sessionGeneration: number, offset: number) =>
    ['owner-dashboard', ownerId, sessionGeneration, 'page', offset] as const,
  property: (ownerId: string, sessionGeneration: number, propertyId: string) =>
    ['owner-dashboard', ownerId, sessionGeneration, 'property', canonicalId(propertyId)] as const,
};

const count = z.number().int().min(0);
const attention = { property_id: apiId, property_name: z.string() };

const dashboardShape = z.object({
  listing_counts: z.object({
    total: count,
    draft: count,
    pending_review: count,
    changes_requested: count,
    approved: count,
    rejected: count,
    suspended: count,
    archived: count,
  }),
  pending_visit_requests_count: count,
  stale_threshold_days: count,
  needs_attention: z.object({
    stale_availability: z.array(
      z.object({ ...attention, last_availability_update_at: apiTimestamp.nullable() }),
    ),
    pending_visits: z.array(z.object({ ...attention, pending_count: count })),
    changes_requested: z.array(z.object({ ...attention, review_notes: z.string().nullable() })),
  }),
  properties: z.array(
    z
      .object({
        id: apiId,
        name: z.string(),
        slug: z.string().optional(),
        status: propertyStatusSchema,
        cover_image_url: z.string().nullable().optional(),
        public_address_text: z.string().nullable(),
        last_availability_update_at: apiTimestamp.nullable(),
        is_availability_stale: z.boolean(),
        updated_at: apiTimestamp,
        total_beds: count,
        available_beds: count,
        pending_visit_count: count,
        review_notes: z.string().nullable(),
        rejection_reason: z.string().nullable(),
        suspension_reason: z.string().nullable(),
        rooms: z.array(
          z
            .object({
              id: apiId,
              property_id: apiId,
              sharing_type: z.string(),
              monthly_rent: z.number(),
              ...bedCounts,
              // The server lists active rooms only; another one would confirm nothing.
              is_active: z.literal(true),
              updated_at: apiTimestamp,
            })
            .refine(withinCapacity),
        ),
      })
      .refine(
        ({ id, rooms, total_beds, available_beds }) =>
          rooms.every((room) => isSameId(room.property_id, id)) &&
          // The server adds up exactly the active rooms it lists.
          total_beds === rooms.reduce((sum, room) => sum + room.total_beds, 0) &&
          available_beds === rooms.reduce((sum, room) => sum + room.available_beds, 0),
      ),
  ),
  total_properties: count,
  limit: count,
  offset: count,
});

/** Every listing appears once, and every room in one listing only. */
const dashboardSchema = dashboardShape.refine(
  ({ properties }) =>
    haveUniqueIds(properties) && haveUniqueIds(properties.flatMap((property) => property.rooms)),
);

/** The answer for one selected listing: that listing, or none if it is not among the Owner's. */
const selectionSchema = (propertyId: string) =>
  dashboardSchema.refine(
    ({ properties }) =>
      properties.length === 0 ||
      (properties.length === 1 && isSameId(properties[0]!.id, propertyId)),
  );

const roomUpdateSchema = z
  .object({
    room: roomSchema.and(z.object({ id: apiId, is_active: z.literal(true) })),
    property_id: apiId,
    last_availability_update_at: apiTimestamp,
    is_availability_stale: z.literal(false),
  })
  .refine(
    (update) =>
      isSameId(update.room.property_id, update.property_id) &&
      // The server writes one timestamp to both the room and its listing.
      isSameInstant(update.last_availability_update_at, update.room.updated_at),
  );

export async function getOwnerDashboard(
  bearer: string,
  params: { limit: number; offset?: number; propertyId?: string },
  signal?: AbortSignal,
): Promise<OwnerDashboardResponse> {
  const query = new URLSearchParams({ limit: String(params.limit) });
  if (params.offset) query.set('offset', String(params.offset));
  if (params.propertyId) query.set('property_id', params.propertyId);
  const data = await apiClient<OwnerDashboardResponse>(`/owner/dashboard?${query.toString()}`, {
    bearer,
    ...(signal ? { signal } : {}),
  });
  return checkResponse(
    params.propertyId ? selectionSchema(params.propertyId) : dashboardSchema,
    data,
  );
}

/**
 * Sends one availability change. Never retried. A success that is unusable, or that contradicts
 * the request, counts as unconfirmed: the server saves exactly the requested count, leaves the
 * room total alone, always advances the room version, and makes the listing up to date with it.
 */
export async function updateRoomAvailability(
  bearer: string,
  room: Pick<OwnerDashboardRoomItem, 'id' | 'property_id' | 'total_beds'>,
  payload: RoomAvailabilityUpdatePayload,
): Promise<RoomAvailabilityUpdateResponse> {
  const data = await apiClient<RoomAvailabilityUpdateResponse>(
    `/owner/rooms/${room.id}/availability`,
    { method: 'PATCH', bearer, body: payload },
  );
  return checkResponse(
    roomUpdateSchema.refine(
      (update) =>
        isSameId(update.room.id, room.id) &&
        isSameId(update.property_id, room.property_id) &&
        update.room.total_beds === room.total_beds &&
        update.room.available_beds === payload.available_beds &&
        isLaterInstant(update.room.updated_at, payload.expected_updated_at),
    ),
    data,
  );
}

const analyticsSchema = z.object({
  range: z.enum(['30d', '90d', '6m']),
  bucket: z.enum(['day', 'month']),
  period_start: z.string(),
  period_end: z.string(),
  views_total: count,
  views_previous_period: count,
  visits_total: count,
  views_series: z.array(
    z.object({
      period_start: z.string(),
      views: count,
      visits: count,
    }),
  ),
  properties: z.array(
    z.object({
      property_id: apiId,
      view_count: count,
      visit_count: count,
    }),
  ),
});

export async function getOwnerAnalytics(
  bearer: string,
  range: OwnerAnalyticsRange,
  signal?: AbortSignal,
): Promise<OwnerAnalyticsResponse> {
  const data = await apiClient<OwnerAnalyticsResponse>(`/owner/analytics?range=${range}`, {
    bearer,
    ...(signal ? { signal } : {}),
  });
  return checkResponse(analyticsSchema, data);
}
