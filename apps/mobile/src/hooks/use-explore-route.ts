import { useOptionalAuth } from '../providers/auth-context';

/**
 * Where Explore opens. Verified students have it as a tab, which keeps its filters and position;
 * everyone else gets the public route, which needs no account.
 */
export function useExploreRoute(): '/tenant/explore' | '/search' {
  const user = useOptionalAuth()?.user;
  return user?.role === 'tenant' && user.email_verified ? '/tenant/explore' : '/search';
}
