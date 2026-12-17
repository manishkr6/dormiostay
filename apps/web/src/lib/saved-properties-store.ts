import { createContext, useContext } from 'react';
import type { SavedPropertyListResponse } from './saved-properties-api';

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

export interface SavedListState {
  status: 'idle' | 'loading' | 'error' | 'success';
  data: SavedPropertyListResponse | undefined;
  isFetching: boolean;
  refetch: () => void;
}

export interface SavedPropertiesContextValue {
  mode: SavedMode;
  /** Save controls are usable: the tenant list loaded (or failed, leaving states unknown). */
  ready: boolean;
  isSaved: (propertyId: string) => boolean;
  /** A save or removal for this property is waiting for the server. */
  isPending: (propertyId: string) => boolean;
  /** Toggle (or, for guests, prompt to sign in). Never replayed automatically after sign-in. */
  toggle: (target: SaveTarget) => void;
  /** Remove a bookmark (used for entries whose listing is no longer available). */
  remove: (target: SaveTarget) => void;
  list: SavedListState;
}

export const SavedPropertiesContext = createContext<SavedPropertiesContextValue | null>(null);

export function useSavedProperties(): SavedPropertiesContextValue | null {
  return useContext(SavedPropertiesContext);
}

/** Query key for one sign-in's saved list. The scope is the account id; never shared. */
export function savedQueryKey(scope: string | null) {
  return ['saved', scope] as const;
}
