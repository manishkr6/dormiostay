import { useCallback, useState } from 'react';
import { AuthGateModal } from '../components/auth-gate-modal';
import { useSavedProperties } from '../providers/saved-properties-context';
import { useSession } from '../providers/session-context';

export interface SaveAttemptTarget {
  id: string;
  name: string;
}

export interface UseSaveAttemptOptions {
  /** Explicit validated internal route to return to after guest sign-in. */
  returnTo?: string;
}

/**
 * Shared Save hook for public discovery cards and the property-detail screen (T-28M).
 * Guests see the sign-in prompt and return to the same screen without replaying the Save tap;
 * active tenants toggle optimistically through `SavedPropertiesProvider`.
 */
export function useSaveAttempt(options: UseSaveAttemptOptions = {}) {
  const saved = useSavedProperties();
  const { isGuest } = useSession();
  const [gateFor, setGateFor] = useState<string | null>(null);

  const mode = saved ? saved.mode : isGuest ? 'guest' : 'loading';
  const canSave = mode !== 'unavailable';
  const ready = mode === 'guest' || (saved?.ready ?? false);
  const returnTo = options.returnTo ?? '/';

  const isSaved = useCallback((propertyId: string) => saved?.isSaved(propertyId) ?? false, [saved]);
  const isPending = useCallback(
    (propertyId: string) => saved?.isPending(propertyId) ?? false,
    [saved],
  );

  const onSaveAttempt = useCallback(
    (item: SaveAttemptTarget) => {
      if (mode === 'guest') {
        setGateFor(item.name);
        return;
      }
      if (mode === 'tenant' && saved) {
        saved.toggle({ id: item.id, name: item.name });
      }
    },
    [mode, saved],
  );

  const gate = (
    <AuthGateModal
      visible={gateFor !== null && mode === 'guest'}
      featureContext="saved"
      property={null}
      intendedAction={gateFor ? `save ${gateFor}` : 'save stays'}
      returnTo={returnTo}
      onClose={() => setGateFor(null)}
    />
  );

  return { canSave, ready, isSaved, isPending, onSaveAttempt, gate };
}
