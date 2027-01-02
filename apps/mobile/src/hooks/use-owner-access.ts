import { useCallback, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ownerProfileQueryKey,
  readOwnerData,
  readOwnerProfile,
  recheckOwnerAccess,
  removeProtectedOwnerData,
  type OwnerScope,
} from '../lib/owner-access';
import { useOwnerAvailabilitySession } from '../lib/owner-availability-session';
import {
  DASHBOARD_PAGE_SIZE,
  getOwnerAnalytics,
  getOwnerDashboard,
  ownerAnalyticsQueryKeys,
  ownerDashboardQueryKeys,
  type OwnerAnalyticsRange,
  type OwnerAnalyticsResponse,
  type OwnerDashboardResponse,
} from '../lib/owner-dashboard-api';
import { endOwnerOperations, useWizardSession } from '../lib/owner-wizard-session';
import { useAuth } from '../providers/auth-context';

/**
 * Owner approval and shared refusal state of the current session, for every Owner screen.
 *
 * `ownerId` stays set while the session is being rechecked, so screens can keep their state
 * mounted; nothing is requested until the session is authenticated again.
 */
export function useOwnerAccess() {
  const client = useQueryClient();
  const { status, user, sessionGeneration, credentialForUser, refreshSession } = useAuth();
  const ownerId = user?.role === 'owner' ? user.id : '';
  const authActive = status === 'authenticated' && ownerId !== '';
  const session = useWizardSession(ownerId, sessionGeneration);
  const refused = session.refusedMessage !== null;

  const scope = useMemo<OwnerScope>(
    () => ({ client, ownerId, sessionGeneration }),
    [client, ownerId, sessionGeneration],
  );
  const bearer = useCallback(() => credentialForUser(ownerId), [credentialForUser, ownerId]);

  const profileQuery = useQuery({
    queryKey: ownerProfileQueryKey(ownerId, sessionGeneration),
    enabled: authActive && !refused,
    retry: false,
    // Offline, fail visibly instead of pausing: a paused check looks like a missing approval.
    networkMode: 'always',
    queryFn: ({ signal }) =>
      readOwnerData(scope, bearer, (token) => readOwnerProfile(token, ownerId, signal)),
  });
  const approved = !refused && profileQuery.data?.account.owner_application_status === 'approved';

  // Approval was withdrawn or never given: a later approval must start from fresh reads. This runs
  // once the screens have stopped reading; any earlier, they would load the dropped data again.
  const notApproved = profileQuery.data !== undefined && !refused && !approved;
  useEffect(() => {
    if (!notApproved) return;
    endOwnerOperations(ownerId, sessionGeneration);
    removeProtectedOwnerData(scope);
  }, [notApproved, ownerId, scope, sessionGeneration]);

  const recheck = useCallback(
    (automatic: boolean) => recheckOwnerAccess(scope, { bearer, refreshSession }, { automatic }),
    [bearer, refreshSession, scope],
  );
  useEffect(() => {
    if (authActive && refused) void recheck(true);
  }, [authActive, recheck, refused]);
  const retryAccess = useCallback(() => void recheck(false), [recheck]);

  return {
    scope,
    ownerId,
    sessionGeneration,
    authActive,
    session,
    refused,
    retryAccess,
    profileQuery,
    approved,
    /** Protected reads may start: signed in, approved, not refused, and not in profile error. */
    canRead: authActive && approved && !profileQuery.isError,
    bearer,
  };
}

export type OwnerAccess = ReturnType<typeof useOwnerAccess>;

/** One dashboard page, or one selected listing, read through the availability session. */
export function useOwnerDashboard(
  access: OwnerAccess,
  accountStatus: string,
  { offset = 0, propertyId, enabled = true }: OwnerDashboardSelection = {},
) {
  const { ownerId, sessionGeneration, bearer } = access;
  const [session] = useOwnerAvailabilitySession(ownerId, sessionGeneration, accountStatus);
  const queryKey = propertyId
    ? ownerDashboardQueryKeys.property(ownerId, sessionGeneration, propertyId)
    : ownerDashboardQueryKeys.page(ownerId, sessionGeneration, offset);
  return useQuery<OwnerDashboardResponse>({
    enabled: access.canRead && enabled,
    queryKey,
    queryFn: ({ signal }) =>
      session.read(
        bearer,
        (token) =>
          getOwnerDashboard(
            token,
            propertyId ? { limit: 1, propertyId } : { limit: DASHBOARD_PAGE_SIZE, offset },
            signal,
          ),
        signal,
        { queryKey, propertyId },
      ),
    retry: false,
    networkMode: 'always',
    // Another client, or a write whose answer was lost, may have changed the server state.
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
}

export interface OwnerDashboardSelection {
  offset?: number;
  propertyId?: string | undefined;
  enabled?: boolean;
}

/** Listing views and visit requests over 30d, 90d, or 6m for the Overview chart. */
export function useOwnerAnalytics(access: OwnerAccess, range: OwnerAnalyticsRange) {
  const { ownerId, sessionGeneration, bearer } = access;
  return useQuery<OwnerAnalyticsResponse>({
    enabled: access.canRead,
    queryKey: ownerAnalyticsQueryKeys.range(ownerId, sessionGeneration, range),
    queryFn: ({ signal }) =>
      readOwnerData(access.scope, bearer, (token) => getOwnerAnalytics(token, range, signal)),
    retry: false,
    networkMode: 'always',
    refetchOnMount: 'always',
  });
}
