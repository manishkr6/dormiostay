import {
  normalizeSavedListPayload,
  type SavedPropertyListResponse,
} from '../../../saved-properties';
import { ApiError } from './api-client';
import { apiClient } from './client';

function savedPath(propertyId: string) {
  return `/saved/${encodeURIComponent(propertyId)}`;
}

/**
 * Fetch the signed-in tenant's saved list using an explicit Bearer credential.
 */
export async function getSavedPropertiesApi(
  bearer: string,
  signal?: AbortSignal,
): Promise<SavedPropertyListResponse> {
  const data = await apiClient<unknown>('/saved', {
    bearer,
    ...(signal ? { signal } : {}),
  });
  const normalized = normalizeSavedListPayload(data);
  if (!normalized) {
    throw new ApiError('INVALID_RESPONSE', 'We could not read your saved properties.');
  }
  return normalized;
}

/** Idempotent: saving an already-saved property also succeeds (204). Never retried. */
export async function savePropertyApi(propertyId: string, bearer: string): Promise<void> {
  await apiClient<void>(savedPath(propertyId), {
    method: 'POST',
    bearer,
  });
}

/** Idempotent; also removes bookmarks whose listing is no longer available. Never retried. */
export async function unsavePropertyApi(propertyId: string, bearer: string): Promise<void> {
  await apiClient<void>(savedPath(propertyId), {
    method: 'DELETE',
    bearer,
  });
}
