import { useCallback, useState } from 'react';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import { AuthGateModal } from '../components/auth-gate-modal';
import { useFeedback } from '../providers/feedback';
import { useSession } from '../providers/session-context';

/**
 * Save action for public discovery. Saved properties arrive in T-28M, so nothing is stored or
 * reported as saved: guests get the sign-in gate, signed-in users an honest "coming soon".
 */
export function useSaveAttempt() {
  const { isGuest } = useSession();
  const showFeedback = useFeedback();
  const [gateFor, setGateFor] = useState<string | null>(null);

  const onSaveAttempt = useCallback(
    (item: PublicPropertySearchItem) => {
      if (isGuest) {
        setGateFor(item.name);
        return;
      }
      showFeedback({ message: 'Saved properties are coming soon in T-28M.', tone: 'info' });
    },
    [isGuest, showFeedback],
  );

  const gate = (
    <AuthGateModal
      visible={gateFor !== null}
      property={null}
      intendedAction={gateFor ? `save ${gateFor}` : 'save stays'}
      onClose={() => setGateFor(null)}
    />
  );

  return { onSaveAttempt, gate };
}
