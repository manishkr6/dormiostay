import { ApiError, apiClient } from './api-client';
import type { PublicPropertySearchItem } from './public-discovery-api';

/** Per-tenant bookmark limit enforced by the API (T-28, owner decision D4). */
export const SAVED_PROPERTY_LIMIT = 200;

/**
 * One bookmark (`GET /api/v1/saved`). An unavailable entry carries no listing detail: only its
 * id (used for removal, never displayed), the saved time and `available: false`.
 */
export interface SavedPropertyEntry {
  property_id: string;
  saved_at: string;
  available: boolean;
  property: PublicPropertySearchItem | null;
}

export interface SavedPropertyListResponse {
  items: SavedPropertyEntry[];
  total: number;
  limit: number;
}

function isEntry(value: unknown): value is SavedPropertyEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.property_id === 'string' &&
    typeof entry.saved_at === 'string' &&
    typeof entry.available === 'boolean' &&
    (entry.property === null || (typeof entry.property === 'object' && entry.property !== null))
  );
}

export async function getSavedProperties(signal?: AbortSignal): Promise<SavedPropertyListResponse> {
  const data = await apiClient<unknown>('/saved', signal ? { signal } : {});
  const record = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  if (!Array.isArray(record.items) || !record.items.every(isEntry)) {
    throw new ApiError(0, 'INVALID_RESPONSE', 'We could not read your saved properties.');
  }
  // An entry is only "available" with its card; never trust one without the other.
  const items = record.items.map((entry) =>
    entry.available && entry.property ? entry : { ...entry, available: false, property: null },
  );
  return {
    items,
    total: typeof record.total === 'number' ? record.total : items.length,
    limit: typeof record.limit === 'number' ? record.limit : SAVED_PROPERTY_LIMIT,
  };
}

function savedPath(propertyId: string) {
  return `/saved/${encodeURIComponent(propertyId)}`;
}

/** Idempotent: saving an already-saved property also succeeds (204). Never retried. */
export async function saveProperty(propertyId: string): Promise<void> {
  await apiClient<void>(savedPath(propertyId), { method: 'POST' });
}

/** Idempotent; also removes bookmarks whose listing is no longer available. Never retried. */
export async function unsaveProperty(propertyId: string): Promise<void> {
  await apiClient<void>(savedPath(propertyId), { method: 'DELETE' });
}
