import { useQuery } from '@tanstack/react-query';
import { LEGAL_DOCUMENTS } from '../../../legal-content';
import { useOptionalAuth } from './auth-store';
import { getMyProfileApi } from './profile-api';
import { ownerProfileQueryKey } from './visits-session';

export const OWNER_APPLICATION_PATH = '/owner/application';

/** Pages a locked owner may open: policies, and recovery links that arrive by email. */
const EXEMPT_PATHS = new Set<string>([
  '/verify-email',
  '/forgot-password',
  '/reset-password',
  ...Object.values(LEGAL_DOCUMENTS).map((doc) => doc.path),
]);

/** React Router ignores letter case and a trailing slash, so this does too. */
const normalize = (pathname: string) => pathname.toLowerCase().replace(/\/+$/, '') || '/';
export const isLockExempt = (pathname: string) => EXEMPT_PATHS.has(normalize(pathname));
export const isOwnerApplicationPath = (pathname: string) =>
  normalize(pathname) === OWNER_APPLICATION_PATH;

/**
 * The onboarding lock of the signed-in account:
 * - `open`: nothing to hold back. Guests, students, admins, approved owners, and owners whose
 *   unverified or restricted account is handled by the route guards.
 * - `checking` and `error`: an owner whose approval is not known. Nothing opens on a guess.
 * - `locked`: an owner without approval, whatever the state of the application.
 */
export type OwnerLockState = 'open' | 'checking' | 'error' | 'locked';

export function useOwnerLock(): { state: OwnerLockState; retry: () => void } {
  const auth = useOptionalAuth();
  const user = auth?.status === 'authenticated' ? auth.user : null;
  const applies = user?.role === 'owner' && user.status === 'active' && user.email_verified;
  // The same cached profile as the owner pages, which keep their own approval checks.
  const profile = useQuery({
    queryKey: ownerProfileQueryKey(user?.id ?? ''),
    queryFn: ({ signal }) => getMyProfileApi(signal),
    enabled: applies,
    retry: false,
    networkMode: 'always',
  });

  let state: OwnerLockState = 'open';
  if (applies) {
    // A failed re-read keeps the last known answer.
    if (profile.data)
      state = profile.data.account?.owner_application_status === 'approved' ? 'open' : 'locked';
    else state = profile.isError && !profile.isFetching ? 'error' : 'checking';
  }
  return { state, retry: () => void profile.refetch() };
}
