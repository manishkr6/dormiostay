import type { PublicPropertySearchItem } from './discovery-search';

/** Per-tenant bookmark limit enforced by the API (T-28, owner decision D4). */
export const SAVED_PROPERTY_LIMIT = 200;

/**
 * Who is looking, for Save controls:
 * - `loading`: the session is still being checked; controls are shown disabled and unpressed.
 * - `guest`: signed out (or expired); a Save control opens the sign-in prompt.
 * - `tenant`: an active tenant (verified or not, owner decision D1) may save.
 * - `unavailable`: Owners, Admins, an unknown session or a closed auth gate; no Save controls.
 */
export type SavedMode = 'loading' | 'guest' | 'tenant' | 'unavailable';

export interface SaveTarget {
  id: string;
  /** Display name for prompts and messages; null for an unavailable saved entry. */
  name: string | null;
}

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

export interface SavedListState {
  status: 'idle' | 'loading' | 'error' | 'success';
  data: SavedPropertyListResponse | undefined;
  isFetching: boolean;
  refreshError: string | null;
  refetch: () => void;
}

/**
 * Local intent for one property while the server has not yet confirmed it.
 * `desired` is what the user last asked for (shown immediately); `confirmed` is the last state
 * the server acknowledged. Requests for one property run one at a time until they agree.
 */
export interface SavedIntent {
  desired: boolean;
  confirmed: boolean;
  inflight: boolean;
  /** Sequence number when the property last settled; a list started before then is stale. */
  settledSeq: number;
}

export const SAVED_SESSION_ERROR_CODES = new Set([
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'SESSION_INVALID',
  'UNAUTHORIZED',
  'INVALID_CREDENTIAL',
]);

function isSavedEntryShape(value: unknown): value is SavedPropertyEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.property_id === 'string' &&
    typeof entry.saved_at === 'string' &&
    typeof entry.available === 'boolean' &&
    (entry.property === null || (typeof entry.property === 'object' && entry.property !== null))
  );
}

/**
 * Validate and normalize a raw `GET /api/v1/saved` payload. Returns `null` when the shape is
 * invalid so each platform client can raise its own `ApiError`.
 */
export function normalizeSavedListPayload(data: unknown): SavedPropertyListResponse | null {
  if (typeof data !== 'object' || data === null) return null;
  const record = data as Record<string, unknown>;
  if (!Array.isArray(record.items) || !record.items.every(isSavedEntryShape)) {
    return null;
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

export interface SavedErrorShape {
  status?: number;
  code?: string;
  message?: string;
}

/**
 * User-facing message for a failed save or remove mutation. Shared semantics with Web T-28.
 */
export function formatSavedErrorMessage(
  error: SavedErrorShape | null,
  saving: boolean,
  name: string | null,
): string {
  const subject = name ?? 'this property';
  if (error) {
    const code = error.code ?? '';
    if (error.status === 401 || SAVED_SESSION_ERROR_CODES.has(code)) {
      return 'Your session has ended. Sign in again to manage saved properties.';
    }
    if (code === 'SAVED_LIMIT_REACHED' && error.message) return error.message;
    if (code === 'PROPERTY_NOT_FOUND') return `${subject} is no longer available to save.`;
    if (code === 'ACCOUNT_DISABLED' && error.message) return error.message;
    if (code === 'FORBIDDEN_ROLE') return 'Only student accounts can save properties.';
    if (code.startsWith('CSRF_')) {
      return 'Your security check expired. Nothing changed — please try again.';
    }
    if (error.status === 429) return 'Too many requests. Please wait a moment and try again.';
  }
  return saving
    ? `We couldn’t save ${subject}. Nothing changed — please try again.`
    : `We couldn’t remove ${subject} from your saved list. Please try again.`;
}
