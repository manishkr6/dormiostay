import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useOptionalAuth, type AuthContextValue } from '../../lib/auth-store';
import { endOtherVisitsSession } from '../../lib/visits-session';

/**
 * Drops visit data and unsent input as soon as the sign-in is known to be over or different. A
 * check in progress, or one that failed to reach the server, decides nothing.
 */
export function VisitsSessionGuard() {
  const auth = useOptionalAuth();
  return auth ? <Guard auth={auth} /> : null;
}

function Guard({ auth: { status, user } }: { auth: AuthContextValue }) {
  const client = useQueryClient();
  useEffect(() => {
    if (status === 'authenticated') endOtherVisitsSession(client, user);
    else if (status === 'guest' || status === 'expired') endOtherVisitsSession(client, null);
  }, [client, status, user]);
  return null;
}
